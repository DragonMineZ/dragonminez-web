// Pre-launch lock: until FORUM_PUBLIC=1 only staff and early access (Patreon supporters, beta testers) can use the forum.
// Pure, so tests can import it.

/** Locked unless FORUM_PUBLIC is exactly "1": a missing variable fails closed. */
export const forumLocked = (publicFlag: string | undefined): boolean => publicFlag !== "1";

// Reachable while locked: the holding page and the login page.
const OPEN = [/^\/forum\/(locked|login|dev)$/];

export const openWhenLocked = (pathname: string): boolean => OPEN.some((rule) => rule.test(pathname));

/** Work-in-progress pages (`/preview/*`) and the contact API they use: always for `mayEnter` only, whatever FORUM_PUBLIC says. */
export const isPreview = (pathname: string): boolean =>
  pathname === "/preview" || pathname.startsWith("/preview/") || pathname === "/api/contact";

/** Who may enter while locked: a logged-in, not banned moderator, admin or early access member. */
export const mayEnter = (user: { role: string; banned: boolean; earlyAccess?: boolean } | null | undefined): boolean =>
  !!user && !user.banned && (user.role === "mod" || user.role === "admin" || !!user.earlyAccess);

/**
 * Forum role from Discord: the server owner and anyone with the Administrator permission are admins, the staff roles
 * (DISCORD_MODERATOR_ROLES) are mods. `extraAdminIds` (ADMIN_DISCORD_IDS, comma list) is an optional break-glass list.
 */
export const roleOf = (
  discordId: string | null,
  level: "admin" | "mod" | null,
  extraAdminIds = "",
): "member" | "mod" | "admin" => {
  const extra = extraAdminIds.split(",").map((id) => id.trim()).filter(Boolean);
  if (level === "admin" || (discordId && extra.includes(discordId))) return "admin";
  return level === "mod" ? "mod" : "member";
};
