import { clerkMiddleware, createRouteMatcher } from "@clerk/astro/server";
import { sequence } from "astro:middleware";
import type { MiddlewareHandler } from "astro";
import { tooManyRequests } from "./lib/api/response";
import { readLimiter, writeLimiter, likeLimiter } from "./lib/api/cache";
import { loadForumUser } from "./lib/forum/auth";
import { forumLocked, isPreview, mayEnter, openWhenLocked } from "./lib/forum/access";

const isProtectedRoute = createRouteMatcher(["/createhair"]);

// ── Security
const withSecurityHeaders: MiddlewareHandler = async (context, next) => {
    const response = await next();

    // The forum shows pictures members link from anywhere (announcement banners, posts), so its pages may load https images.
    const { pathname } = new URL(context.request.url);
    const forum = pathname.startsWith("/forum");

    // Clerk Production Domains
    const clerkApiUrl = "https://clerk.dragonminez.com";
    const clerkAccountsUrl = "https://accounts.dragonminez.com";

    const cspDirectives = [
        "default-src 'self'",
        `script-src 'self' 'unsafe-inline' 'unsafe-eval' ${clerkApiUrl} ${clerkAccountsUrl} https://challenges.cloudflare.com https://static.cloudflareinsights.com`,
        `style-src 'self' 'unsafe-inline' https://fonts.googleapis.com https://cdnjs.cloudflare.com`,
        `font-src 'self' data: https://fonts.gstatic.com https://cdnjs.cloudflare.com`,
        `img-src 'self' https://img.clerk.com https://images.clerk.dev https://media.discordapp.net https://cdn.discord.app https://flagcdn.com https://i.imgur.com https://i.ytimg.com${forum ? " https: data:" : ""}`,
        `frame-src 'self' https://challenges.cloudflare.com https://www.youtube.com`,
        `connect-src 'self' ${clerkApiUrl} ${clerkAccountsUrl}`,
        "worker-src 'self' blob:",
        "form-action 'self'",
    ].join("; ");

    response.headers.set("Content-Security-Policy", cspDirectives);
    response.headers.set("X-Content-Type-Options", "nosniff");
    response.headers.set("Referrer-Policy", "strict-origin-when-cross-origin");
    response.headers.set("X-Frame-Options", "SAMEORIGIN");
    return response;
};

// ── Rate Limit
const withRateLimit: MiddlewareHandler = async (context, next) => {
    const url = new URL(context.request.url);

    if (!url.pathname.startsWith("/api/")) return next();

    if (url.pathname.startsWith("/api/webhooks/")) return next();

    const ip =
        context.request.headers.get("x-forwarded-for")?.split(",")[0].trim() ||
        context.request.headers.get("x-real-ip") ||
        "unknown";

    const method = context.request.method.toUpperCase();
    const isLikeRoute = url.pathname.endsWith("/like");

    let allowed: boolean;
    let retryAfter: number;

    if (isLikeRoute && (method === "PUT" || method === "DELETE")) {
        allowed = likeLimiter.check(ip);
        retryAfter = likeLimiter.retryAfter(ip);
    } else if (["POST", "PATCH", "DELETE"].includes(method)) {
        const key = `${ip}:write`;
        allowed = writeLimiter.check(key);
        retryAfter = writeLimiter.retryAfter(key);
    } else {
        allowed = readLimiter.check(ip);
        retryAfter = readLimiter.retryAfter(ip);
    }

    if (!allowed) {
        const response = tooManyRequests(
            `Rate limit exceeded. Please wait ${retryAfter}s before retrying.`
        );
        response.headers.set("Retry-After", String(retryAfter));
        return response;
    }

    return next();
};

// ── Runtime environment for Clerk
// Clerk reads its keys with import.meta.env, which Astro fixes when the site is built. Clerk checks `locals.runtime.env`
// first (the Cloudflare convention), so giving it the server's environment makes the secret key come from the running
// container instead of being baked into the Docker image. Build-time values stay as defaults.
const withRuntimeEnv: MiddlewareHandler = (context, next) => {
    const locals = context.locals as unknown as { runtime?: { env?: Record<string, unknown> } };
    locals.runtime = { ...locals.runtime, env: { ...import.meta.env, ...process.env } };
    return next();
};

// ── Clerk Auth
const clerk = clerkMiddleware((auth, context) => {
    const { userId, redirectToSignIn } = auth();
    if (isProtectedRoute(context.request) && !userId) {
        return redirectToSignIn();
    }
});

// `astro dev` without a Clerk key: everyone is signed out, so the site can be tested locally without Clerk keys.
// import.meta.env.DEV is false in builds, so production always runs Clerk. With no key, Clerk's browser script stays unloaded.
const clerkOff = import.meta.env.DEV && !(process.env.PUBLIC_CLERK_PUBLISHABLE_KEY || import.meta.env.PUBLIC_CLERK_PUBLISHABLE_KEY);
const signedOut = () => ({
    userId: null,
    sessionId: null,
    orgId: null,
    has: () => false,
    getToken: async () => null,
    redirectToSignIn: () => new Response("Clerk is off in local dev", { status: 401 }),
});

const withClerkAuth: MiddlewareHandler = (context, next) => {
    if (clerkOff) {
        (context.locals as unknown as { auth: typeof signedOut }).auth = signedOut;
        return next();
    }
    // Saltarse Clerk Auth para webhooks (se validan internamente con su firma)
    if (context.url.pathname.startsWith("/api/webhooks/")) {
        return next();
    }
    return clerk(context, next);
};

// ── Forum (/forum)
// Who is asking (Clerk login mapped to a forum user) and, until FORUM_PUBLIC=1, the staff-only lock.
const withForum: MiddlewareHandler = async (context, next) => {
    const { pathname } = context.url;
    // Work-in-progress pages: staff and early access only, whether or not the forum is public.
    if (isPreview(pathname)) {
        context.locals.user = await loadForumUser(context);
        if (!mayEnter(context.locals.user)) {
            if (pathname.startsWith("/api/")) return new Response("Forbidden", { status: 403 });
            return context.rewrite("/forum/locked");
        }
        const response = await next();
        response.headers.set("X-Robots-Tag", "noindex, nofollow");
        return response;
    }
    if (!pathname.startsWith("/forum") && !pathname.startsWith("/api/forum/")) return next();

    context.locals.user = await loadForumUser(context);

    const locked = forumLocked(process.env.FORUM_PUBLIC);
    if (locked && !mayEnter(context.locals.user) && !openWhenLocked(pathname)) {
        if (pathname.startsWith("/api/")) return new Response("Forbidden", { status: 403 });
        return context.rewrite("/forum/locked");
    }

    const response = await next();
    if (locked) response.headers.set("X-Robots-Tag", "noindex, nofollow");
    return response;
};

export const onRequest = sequence(withSecurityHeaders, withRateLimit, withRuntimeEnv, withClerkAuth, withForum);
