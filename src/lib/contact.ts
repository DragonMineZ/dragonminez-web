// Partnership / inquiry form on the home page: validation and the email it sends. Pure except sendContact, so tests can import it.
// The site logs in to the Hostinger mailbox over SMTP (TLS, port 465) and mails itself, Reply-To the visitor.
// VPS: CONTACT_EMAIL, CONTACT_EMAIL_PASSWORD, and CONTACT_SMTP_HOST only for Titan mail (smtp.titan.email).
// ponytail: no mail package (the image installs from a frozen bun.lock); one message needs only this short SMTP exchange.
import type { Socket } from "node:net";
import { connect } from "node:tls";
import { z } from "zod";

export const TOPICS = ["partnership", "inquiry", "other"] as const;

export const contactSchema = z.object({
  name: z.string().trim().min(1).max(80),
  email: z.string().trim().email().max(200),
  topic: z.enum(TOPICS),
  message: z.string().trim().min(10).max(4000),
  website: z.string().max(0), // honeypot: hidden from people, bots fill it in
});
export type Contact = z.infer<typeof contactSchema>;

/** Where to send the visitor back: a path on this site only, never another host. */
export const safeBack = (back: unknown): string =>
  typeof back === "string" && /^\/[A-Za-z0-9/_-]*$/.test(back) && !back.startsWith("//") ? back : "/";

const base64 = (text: string) => Buffer.from(text, "utf8").toString("base64");
const oneLine = (text: string) => text.replace(/[\r\n]+/g, " ");

/** Plain-text email: ASCII headers (subject as a UTF-8 encoded word), body in base64, so nothing typed can break the format. */
export function buildMessage(c: Contact, mailbox: string, now = new Date()): string {
  const body = `${c.name} <${c.email}>\nTopic: ${c.topic}\n\n${c.message}\n`.replace(/\r?\n/g, "\r\n");
  return [
    `From: DragonMineZ website <${mailbox}>`,
    `To: <${mailbox}>`,
    `Reply-To: <${oneLine(c.email)}>`,
    `Subject: =?UTF-8?B?${base64(oneLine(`[dragonminez.com] ${c.topic}: ${c.name}`))}?=`,
    `Date: ${now.toUTCString()}`,
    "MIME-Version: 1.0",
    "Content-Type: text/plain; charset=utf-8",
    "Content-Transfer-Encoding: base64",
    "",
    base64(body).replace(/.{76}/g, "$&\r\n"),
  ].join("\r\n");
}

/** Sends one message from the mailbox to itself over an open connection. Throws on any reply it did not expect. */
export async function smtpSend(socket: Socket, user: string, pass: string, message: string): Promise<void> {
  let buffer = "";
  let failure = null as Error | null;
  let wake = () => {};
  socket.setEncoding("utf8");
  socket.setTimeout(15_000, () => socket.destroy(new Error("SMTP timeout")));
  socket.on("data", (chunk: string) => { buffer += chunk; wake(); });
  socket.on("error", (error) => { failure = error; wake(); });
  socket.on("close", () => { failure ??= new Error("SMTP connection closed"); wake(); });

  // Writes a command (none for the greeting) and waits for the reply: its last line is "<code> <text>".
  const step = async (command: string | null, expected: number) => {
    if (command !== null) socket.write(`${command}\r\n`);
    for (;;) {
      const reply = buffer.match(/(?:^|\n)(\d{3}) [^\n]*\n$/);
      if (reply) {
        buffer = "";
        if (Number(reply[1]) === expected) return;
        // Only the verb goes in the error, never the AUTH line with the password.
        throw new Error(`SMTP ${command?.split(" ")[0] ?? "greeting"}: ${reply[0].trim()}`);
      }
      if (failure) throw failure;
      await new Promise<void>((resolve) => (wake = resolve));
    }
  };

  try {
    await step(null, 220);
    await step("EHLO dragonminez.com", 250);
    await step(`AUTH PLAIN ${base64(`\0${user}\0${pass}`)}`, 235);
    await step(`MAIL FROM:<${user}>`, 250);
    await step(`RCPT TO:<${user}>`, 250);
    await step("DATA", 354);
    await step(`${message}\r\n.`, 250);
    await step("QUIT", 221);
  } finally {
    socket.destroy();
  }
}

export type SendResult = "sent" | "config" | "error";

export async function sendContact(c: Contact, env: Record<string, string | undefined>): Promise<SendResult> {
  const mailbox = env.CONTACT_EMAIL, password = env.CONTACT_EMAIL_PASSWORD;
  const host = env.CONTACT_SMTP_HOST || "smtp.hostinger.com"; // compose passes "" when unset
  if (!mailbox || !password) return "config";
  try {
    await smtpSend(connect({ host, port: 465, servername: host }), mailbox, password, buildMessage(c, mailbox));
    return "sent";
  } catch (error) {
    console.error("[contact] sending failed:", error instanceof Error ? error.message : error);
    return "error";
  }
}
