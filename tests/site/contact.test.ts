import { test } from "node:test";
import assert from "node:assert/strict";
import { connect, createServer, type AddressInfo } from "node:net";
import { buildMessage, contactSchema, safeBack, sendContact, smtpSend } from "../../src/lib/contact.ts";

const ok = { name: "Goku", email: "goku@example.com", topic: "partnership", message: "Let's work together on a video.", website: "" };
const mailbox = "contact@dmz.test";

test("a complete message passes, bots filling the honeypot do not", () => {
  assert.equal(contactSchema.safeParse(ok).success, true);
  assert.equal(contactSchema.safeParse({ ...ok, website: "http://spam" }).success, false);
  assert.equal(contactSchema.safeParse({ ...ok, email: "nope" }).success, false);
  assert.equal(contactSchema.safeParse({ ...ok, topic: "hack" }).success, false);
  assert.equal(contactSchema.safeParse({ ...ok, message: "hi" }).success, false);
});

test("the redirect stays on this site", () => {
  assert.equal(safeBack("/lookout"), "/lookout");
  assert.equal(safeBack("//evil.com"), "/");
  assert.equal(safeBack("https://evil.com"), "/");
  assert.equal(safeBack("/a?x=1"), "/");
  assert.equal(safeBack(null), "/");
});

test("the email cannot be bent: no injected headers, replies go to the visitor, text survives", () => {
  const message = buildMessage({ ...contactSchema.parse(ok), name: "Evil\r\nBcc: x@y.z", message: "Olá ñandú\r\n.\r\nstill here" }, mailbox);
  const [head, body] = message.split("\r\n\r\n");
  assert.equal(/^Bcc:/m.test(head), false);
  assert.match(head, /^Reply-To: <goku@example\.com>$/m);
  assert.match(head, /^From: DragonMineZ website <contact@dmz\.test>$/m);
  assert.equal(/[^\x20-\x7e\r\n]/.test(message), false); // all ASCII on the wire
  const text = Buffer.from(body.replace(/\r\n/g, ""), "base64").toString("utf8");
  assert.match(text, /Olá ñandú\r\n\.\r\nstill here/);
});

test("without the mailbox settings nothing is sent", async () => {
  assert.equal(await sendContact(contactSchema.parse(ok), {}), "config");
  assert.equal(await sendContact(contactSchema.parse(ok), { CONTACT_EMAIL: mailbox, CONTACT_EMAIL_PASSWORD: "" }), "config");
});

// A fake SMTP server: answers each command, records what it saw.
async function fakeSmtp(authReply = "235 ok") {
  const seen: string[] = [];
  let auth = "";
  const server = createServer((socket) => {
    socket.write("220-fake\r\n220 ESMTP ready\r\n");
    let buffer = "", inData = false;
    socket.on("data", (chunk) => {
      buffer += chunk;
      for (let i; (i = buffer.indexOf("\r\n")) >= 0;) {
        const line = buffer.slice(0, i);
        buffer = buffer.slice(i + 2);
        if (inData) { if (line === ".") { inData = false; socket.write("250 queued\r\n"); } continue; }
        const verb = line.split(" ")[0];
        seen.push(verb);
        if (verb === "AUTH") auth = Buffer.from(line.split(" ")[2], "base64").toString();
        if (verb === "DATA") inData = true;
        const replies: Record<string, string> = { EHLO: "250-fake\r\n250 AUTH PLAIN", AUTH: authReply, MAIL: "250 ok", RCPT: "250 ok", DATA: "354 go", QUIT: "221 bye" };
        socket.write(`${replies[verb] ?? "500 what"}\r\n`);
      }
    });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  return { seen, auth: () => auth, server, port: (server.address() as AddressInfo).port };
}

test("sends one message: greeting, login, envelope, data, quit", async () => {
  const smtp = await fakeSmtp();
  await smtpSend(connect(smtp.port, "127.0.0.1"), mailbox, "s3cret", buildMessage(contactSchema.parse(ok), mailbox));
  smtp.server.close();
  assert.deepEqual(smtp.seen, ["EHLO", "AUTH", "MAIL", "RCPT", "DATA", "QUIT"]);
  assert.equal(smtp.auth(), `\0${mailbox}\0s3cret`);
});

test("a refused login is an error without the password in it", async () => {
  const smtp = await fakeSmtp("535 bad credentials");
  await assert.rejects(
    smtpSend(connect(smtp.port, "127.0.0.1"), mailbox, "s3cret", "x"),
    (error: Error) => error.message === "SMTP AUTH: 535 bad credentials" && !error.message.includes("s3cret"),
  );
  smtp.server.close();
});
