# Forum

The community forum lives inside the website at `/forum`. It shares the website's header, footer, theme, language switch, login (Clerk with Discord) and database. There is no separate service.

- Categories: Announcements (admins post, no comments), Community Servers, Guides (staff post, no comments), General, Feedback, Showcase, Addons. Feedback is for how the mod plays (balance, difficulty, progression), not for bug reports or new feature requests; it has no votes. Suggestions and Help were merged into Feedback on 2026-12-10 by `20261210000000_forum_feedback` (their threads moved, nothing deleted), and their status, vote and solution features were removed (the old `status`, `votes` and `solutionId` columns stay in `forum_thread` unused, so a rollback still runs; drop them later). Bug reports go to the Notion tracker form, not the forum (Bug-reports dropped 2026-12-06 by `20261206000000_forum_archive_no_bug_reports`, only if empty). Tags (General, Feedback, Showcase, Addons, Guides): multiplayer, races, transformations, skills, addons, art.
- Announcements and guides: staff get Pin, Archive (hidden from lists and search, link still works, staff still see it) and Delete instead of Lock. Only admins archive, delete or edit announcements; any moderator edits a guide (title, text, tags) at any time from its Edit button. Everyone else edits their own posts for 30 minutes.
- Community Servers: staff approve each listing. The owner edits it from the listing page; while it is not approved the change applies at once (a rejected listing goes back to the queue), once approved the change waits in the staff queue ("Listing changes") and the old text stays public. Approving a listing or a change bumps it to the top. Staff can Feature approved listings: they show in their own section above the rest.
- Members log in with the website's Discord login. Staff are decided by Discord roles (see below).
- Names: anyone can pick a display name on their own profile (Minecraft rules: 3 to 16 letters, digits or `_`; unique in any case; a few staff-like names reserved; blank goes back to the Discord name). Staff and early access members wear the colors of their highest colored Discord role, synced with the profile: plain, gradient, or holographic (animated). Everyone else gets the first community role's color or the plain one.
- Labels: staff-only marks on a thread (`LABELS` in `src/lib/forum/schemas.ts`, now just "AI generated"), toggled from the thread's staff buttons, kept in `forum_thread.labels` apart from the tags members pick.
- Likes are sent in the background (the page doesn't reload); the count shown is the server's.
- The same access rule (`mayEnter`) also locks the site's work-in-progress pages under `/preview/*` (new landing, hub, story, the hair editor's 3.0 tab) and `/api/contact`, even after `FORUM_PUBLIC=1`. Their lock page is `/forum/locked` with preview wording.
- Until `FORUM_PUBLIC=1` is set, only staff and early access (Discord roles in `DISCORD_EARLY_ACCESS_ROLES`: the Patreon Benefactor, Contributor and Supporter roles and the beta tester role) can open the forum. Everyone else sees a "The forum is in private beta" page with a Patreon link.

## Environment variables

The forum needs no new Discord app and no new login keys: it uses the ones the website already has.

| Variable | Needed for | Notes |
|---|---|---|
| `DATABASE_URL` | everything | The website's Postgres. Forum tables are prefixed `forum_`, so they sit next to the hair tables. |
| `PUBLIC_CLERK_PUBLISHABLE_KEY` | login | Already set (build argument). |
| `CLERK_SECRET_KEY` | login | Already set. |
| `PUBLIC_APP_URL` | login | Already set (`https://dragonminez.com`). |
| `DISCORD_TOKEN` | staff check | Bot token of the bot that is in the DragonMineZ server. Already used by the HairSalon moderation. Runtime variable. |
| `DISCORD_GUILD_ID` | staff check | Optional: defaults to the DragonMineZ server. |
| `DISCORD_MODERATOR_ROLES` | staff check | Comma list of Discord role names or ids that count as forum moderators, default `1341596685339725885` (the staff role). This is the same list the HairSalon uses for moderation. The beta tester role `1286814599215317034` was removed from it on 2026-12-11: testers are members. |
| `DISCORD_EARLY_ACCESS_ROLES` | early access | Comma list of role names or ids that may enter while the forum is locked, default `1287877305259130900,1287877272224665640,1287877189915906058,1286814599215317034` (Patreon Benefactor, Contributor, Supporter, beta tester). Patreon's Discord integration hands out the Patreon roles. Checked with the same bot token, refreshed with the profile (5 minutes). |
| `ADMIN_DISCORD_IDS` | break-glass | Comma list of Discord user ids that are always forum admins, even if Discord cannot be reached or `DISCORD_TOKEN` is missing. Set it to your own id for the first deploy. |
| `FORUM_PUBLIC` | opening the forum | Leave it unset (or anything but `1`) while the forum is for staff and early access only. Set it to `1` to open the forum to everyone. |
| `FORUM_DEV_LOGIN` | local development | Never set it on the server. It only works under `astro dev` and is ignored in production builds. |

Who is staff: the server owner and anyone with a role that has the Administrator permission are **forum admins** (they post, edit, archive and delete announcements and manage roles). Anyone with a role in `DISCORD_MODERATOR_ROLES` is a **moderator** (pin, lock, delete, reports, servers and listing changes, featuring, bans, Guides). Everyone else is a member. While the forum is locked, admins, moderators and early access members are the only ones who can enter.

How to get a Discord user id (only for `ADMIN_DISCORD_IDS`): Discord settings, Advanced, turn on Developer Mode, then right-click the person and choose Copy User ID.

Discord and Clerk: the Discord login is the "Discord" connection in the Clerk dashboard (SSO connections). It is already on because the website uses it. Staff roles are read with the bot token, so the bot must be in the server. A role change counts after the person's forum profile refreshes (within 5 minutes) or after they log in again.

## Database

The forum uses the website's own database, `dragonminez_web`, in the Postgres installed on the VPS host (the Discord bot's `dragonminez_ai` is in the same instance). The container reaches it over the Unix socket; the connection string and the role are described in [deploy.md](deploy.md). The forum tables are created by the migration `prisma/migrations/20261118000000_forum`. It only adds the `forum_*` tables and the five categories and never touches the hair tables. The website's container runs `prisma migrate deploy` when it starts, so deploying is enough.

See which database the website points at, without showing the password. Run on the VPS:

```bash
grep '^DATABASE_URL=' /opt/dragonminez-web/.env | sed -E 's#(://[^:]+:)[^@]+@#\1***@#'
```

Back up before a risky migration:

```bash
sudo -u postgres pg_dump -Fc dragonminez_web > dragonminez_web_$(date +%F).dump
```

## Deploy

How the site is built and deployed (GitHub Actions, the image on GHCR, the SSH deploy to the VPS, the variables, rollback) is in [deploy.md](deploy.md). For the forum:

1. Push to `main` and let the site deploy. The forum migration runs when the container starts.
2. Check, logged in as an admin: `/forum` opens, `/forum/c/announcements/new` works, `/forum/mod` shows the queue. Logged out, `/forum` shows "The forum isn't open yet".

## Opening the forum

When the forum is ready for everyone: set `FORUM_PUBLIC=1` in `/opt/dragonminez-web/.env` on the VPS and run `cd /opt/dragonminez-web && sudo -u dmzweb docker compose up -d --force-recreate`. To lock it again, remove the line and run the same command.

The news feed `/rss.xml` (newest 20 announcements, title and subtitle only) is empty until the forum is public, then it fills on its own.

## Local development

Clerk needs the Development instance keys (`pk_test_…`, `sk_test_…`) in a local `.env` (gitignored): `PUBLIC_CLERK_PUBLISHABLE_KEY` and `CLERK_SECRET_KEY`. The production keys and placeholder keys fail on localhost with `host_invalid`.

```bash
bun install
export DATABASE_URL=postgresql://user:pass@localhost:5432/dragonminez_web
bunx prisma migrate deploy
FORUM_DEV_LOGIN=1 FORUM_PUBLIC=1 bun run dev
# then open /forum/dev?as=admin (or mod, member, off) to log in as a fake user without Clerk
bun run test:forum   # forum unit tests (Node 24)
```

No local Postgres? Use pglite (already a dev dependency), kept in the gitignored `.pgdata/`. It serves one connection at a time, so cap the pool or every page waits 10 s per query:

```bash
npx pglite-server --db=./.pgdata --port=5432   # leave it running
export DATABASE_URL="postgresql://postgres:postgres@127.0.0.1:5432/postgres?sslmode=disable"
npx prisma migrate deploy
DATABASE_POOL_MAX=1 FORUM_DEV_LOGIN=1 FORUM_PUBLIC=1 npx astro dev
```
