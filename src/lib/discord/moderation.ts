import type { APIContext } from "astro";
import type { User } from "@clerk/astro/server";

const DISCORD_API = "https://discord.com/api/v10";
const DRAGONMINEZ_GUILD_ID = "1216429657273012415";
const STAFF_ROLE = "1341596685339725885";
// Patreon Benefactor, Contributor and Supporter, and the beta tester role.
const EARLY_ACCESS_ROLES = "1287877305259130900,1287877272224665640,1287877189915906058,1286814599215317034";
const ADMINISTRATOR = 1n << 3n;
const MEMBER_TTL = 5 * 60_000;
const GUILD_TTL = 10 * 60_000;

interface GuildInfo {
    ownerId: string;
    roles: Map<string, { name: string; permissions: bigint }>;
}

const memberCache = new Map<string, { value: boolean; expires: number }>();
let guildCache: { value: GuildInfo; expires: number } | null = null;

const roleList = (value: string) => value.split(",").map((role) => role.trim().toLowerCase()).filter(Boolean);

function settings() {
    return {
        token: process.env.DISCORD_TOKEN ?? "",
        guildId: process.env.DISCORD_GUILD_ID || DRAGONMINEZ_GUILD_ID,
        roles: roleList(process.env.DISCORD_MODERATOR_ROLES || STAFF_ROLE),
        earlyRoles: roleList(process.env.DISCORD_EARLY_ACCESS_ROLES || EARLY_ACCESS_ROLES),
    };
}

async function discord(path: string, token: string): Promise<{ status: number; data: any }> {
    try {
        const res = await fetch(`${DISCORD_API}${path}`, {
            headers: {
                Authorization: `Bot ${token}`,
                "User-Agent": "DiscordBot (https://dragonminez.com, 1.0)",
            },
            signal: AbortSignal.timeout(10_000),
        });
        if (!res.ok) {
            if (res.status !== 404) {
                console.warn(`[Discord] ${res.status} on ${path.replace(/\d{5,}/g, "<id>")}`);
            }
            return { status: res.status, data: null };
        }
        return { status: res.status, data: await res.json() };
    } catch (err) {
        console.warn("[Discord] request failed:", err);
        return { status: 0, data: null };
    }
}

async function guildInfo(guildId: string, token: string): Promise<GuildInfo | null> {
    if (guildCache && guildCache.expires > Date.now()) return guildCache.value;
    const { data } = await discord(`/guilds/${guildId}`, token);
    if (!data) return null;
    const roles = new Map<string, { name: string; permissions: bigint }>();
    for (const role of data.roles ?? []) {
        roles.set(String(role.id), {
            name: String(role.name ?? "").toLowerCase(),
            permissions: BigInt(role.permissions ?? "0"),
        });
    }
    const value = { ownerId: String(data.owner_id ?? ""), roles };
    guildCache = { value, expires: Date.now() + GUILD_TTL };
    return value;
}

export function discordIdOf(user: User | null): string | null {
    const account = user?.externalAccounts.find(
        (a) => a.provider === "oauth_discord" || a.provider === "discord"
    );
    const id = account?.providerUserId ?? "";
    return /^\d+$/.test(id) ? id : null;
}

export type StaffLevel = "admin" | "mod";

/**
 * Staff level of a Discord member: "admin" for the server owner or any role with the Administrator permission,
 * "mod" for a role named in DISCORD_MODERATOR_ROLES (by name or id), else null. Pure, so tests can import it.
 */
export function levelOf(
    discordId: string,
    memberRoleIds: string[],
    guild: GuildInfo,
    modRoles: string[]
): StaffLevel | null {
    if (guild.ownerId === discordId) return "admin";
    let level: StaffLevel | null = null;
    for (const id of memberRoleIds) {
        const role = guild.roles.get(String(id));
        if (!role) continue;
        if ((role.permissions & ADMINISTRATOR) !== 0n) return "admin";
        if (modRoles.includes(role.name) || modRoles.includes(String(id))) level = "mod";
    }
    return level;
}

/** True when the member has one of `roles` (names or ids). Pure, so tests can import it. */
export function hasRole(memberRoleIds: string[], guild: GuildInfo, roles: string[]): boolean {
    return memberRoleIds.some((id) => {
        const name = guild.roles.get(String(id))?.name;
        return roles.includes(String(id)) || (!!name && roles.includes(name));
    });
}

export type DiscordAccess = { level: StaffLevel | null; early: boolean };

/** `null` when the lookup itself failed (Discord unreachable), so callers can keep what they knew. */
async function lookup(discordId: string): Promise<DiscordAccess | null> {
    const { token, guildId, roles, earlyRoles } = settings();
    if (!token || !guildId) return { level: null, early: false };
    const member = await discord(`/guilds/${guildId}/members/${discordId}`, token);
    if (member.status === 404) return { level: null, early: false };
    if (!member.data) return null;
    const guild = await guildInfo(guildId, token);
    if (!guild) return null;
    const memberRoles = (member.data.roles ?? []).map(String);
    return { level: levelOf(discordId, memberRoles, guild, roles), early: hasRole(memberRoles, guild, earlyRoles) };
}

/**
 * Staff level and early access of a Discord user (the forum uses it for admins, moderators and who may enter while it is
 * locked); `undefined` when Discord could not be asked.
 */
export async function discordAccess(discordId: string): Promise<DiscordAccess | undefined> {
    return (await lookup(discordId)) ?? undefined;
}

export async function canModerate(locals: APIContext["locals"]): Promise<boolean> {
    const { userId } = locals.auth();
    if (!userId) return false;

    const cached = memberCache.get(userId);
    if (cached && cached.expires > Date.now()) return cached.value;

    const discordId = discordIdOf(await locals.currentUser());
    const found = discordId ? await lookup(discordId) : { level: null };
    if (found === null) return false;
    const value = found.level !== null;

    if (memberCache.size > 1000) {
        const now = Date.now();
        for (const [key, entry] of memberCache) {
            if (entry.expires <= now) memberCache.delete(key);
        }
    }
    memberCache.set(userId, { value, expires: Date.now() + MEMBER_TTL });
    return value;
}
