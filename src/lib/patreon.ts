// Active Patreon supporters (the "Supporter" tier and above) for the credits, fetched on the server and cached.
// PATREON_ACCESS_TOKEN (creator access token) lives on the VPS only; without it the list is just empty.
// Names are shown as first name + last initial, since Patreon names are often real names.
import { TtlCache } from "./api/cache.ts";

const API = "https://www.patreon.com/api/oauth2/v2";
const cache = new TtlCache<string[]>(1);
const HOUR = 60 * 60_000;

interface Resource { id: string; type: string; attributes?: Record<string, unknown>; relationships?: Record<string, { data?: { id: string }[] }> }
interface Page { data: Resource[]; included?: Resource[]; links?: { next?: string } }

/** "Bruno Vargas" -> "Bruno V.", "bruno" -> "bruno". */
export const shortName = (full: string): string => {
  const [first, ...rest] = full.trim().split(/\s+/);
  const last = rest.at(-1);
  return last ? `${first} ${last[0].toUpperCase()}.` : first ?? "";
};

/**
 * Active patrons whose best current tier costs at least the tier titled "Supporter".
 * ponytail: the threshold is found by tier name; if no tier is called "Supporter", every active patron counts.
 */
export function pickSupporters(pages: Page[]): string[] {
  const tiers = new Map<string, { title: string; cents: number }>();
  for (const r of pages.flatMap((p) => p.included ?? []))
    if (r.type === "tier") tiers.set(r.id, { title: String(r.attributes?.title ?? ""), cents: Number(r.attributes?.amount_cents ?? 0) });
  const min = [...tiers.values()].find((t) => /supporter/i.test(t.title))?.cents ?? 0;
  const names = pages.flatMap((p) => p.data)
    .filter((m) => m.attributes?.patron_status === "active_patron")
    .filter((m) => Math.max(0, ...(m.relationships?.currently_entitled_tiers?.data ?? []).map((t) => tiers.get(t.id)?.cents ?? 0)) >= min)
    .map((m) => shortName(String(m.attributes?.full_name ?? "")))
    .filter(Boolean);
  return [...new Set(names)].sort((a, b) => a.localeCompare(b));
}

async function get(url: string, token: string): Promise<Page> {
  const res = await fetch(url, { headers: { Authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(5000) });
  if (!res.ok) throw new Error(`Patreon ${res.status}`);
  return res.json() as Promise<Page>;
}

export async function getSupporters(token = process.env.PATREON_ACCESS_TOKEN): Promise<string[]> {
  if (!token) return [];
  const cached = cache.get("supporters");
  if (cached) return cached;
  try {
    const campaign = (await get(`${API}/campaigns`, token)).data[0]?.id;
    if (!campaign) return [];
    const pages: Page[] = [];
    let url: string | undefined = `${API}/campaigns/${campaign}/members?include=currently_entitled_tiers`
      + "&fields%5Bmember%5D=full_name,patron_status&fields%5Btier%5D=title,amount_cents&page%5Bcount%5D=1000";
    while (url && pages.length < 20) { const page = await get(url, token); pages.push(page); url = page.links?.next; }
    const names = pickSupporters(pages);
    cache.set("supporters", names, HOUR);
    return names;
  } catch (error) {
    console.error("[patreon] supporters fetch failed", error);
    cache.set("supporters", [], 5 * 60_000); // don't hammer Patreon while it fails
    return [];
  }
}
