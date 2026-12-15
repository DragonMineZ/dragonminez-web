// Contact form (plain HTML POST, then redirect back with ?contact=<result>#contact).
// Origin is checked by Astro (security.checkOrigin); the middleware rate-limits every /api POST, and this adds a tighter limit.
import type { APIRoute } from "astro";
import { RateLimiter } from "../../lib/api/cache";
import { contactSchema, safeBack, sendContact } from "../../lib/contact";

const limiter = new RateLimiter(3, 10 * 60_000); // 3 messages per visitor every 10 minutes

export const POST: APIRoute = async ({ request, redirect, clientAddress }) => {
  const form = await request.formData();
  const back = safeBack(form.get("back"));
  const go = (result: string) => redirect(`${back}?contact=${result}#contact`, 303);

  const ip = request.headers.get("x-forwarded-for")?.split(",")[0].trim() || clientAddress || "unknown";
  if (!limiter.check(ip)) return go("limit");

  const parsed = contactSchema.safeParse(Object.fromEntries(form));
  if (!parsed.success) return go("invalid");
  return go(await sendContact(parsed.data, process.env));
};
