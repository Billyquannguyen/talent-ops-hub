export type InstagramProfile = {
  username: string;
  nickname?: string;
  bio?: string;
  bioLink?: string;
  followers?: number;
  email?: string;
};

function decodeText(value: string) {
  return value.replace(/&(?:quot|amp|apos|lt|gt);|&#(?:x[0-9a-f]+|[0-9]+);/gi, (entity) => {
    const named: Record<string, string> = { "&quot;": '"', "&amp;": "&", "&apos;": "'", "&lt;": "<", "&gt;": ">" };
    if (entity in named) return named[entity];
    const hex = entity.startsWith("&#x");
    const code = parseInt(entity.slice(hex ? 3 : 2, -1), hex ? 16 : 10);
    return code >= 0 && code <= 0x10ffff ? String.fromCodePoint(code) : entity;
  });
}

export function parseInstagramProfile(html: string, username: string): InstagramProfile | null {
  const profile: InstagramProfile = { username };
  // Instagram pages may also include recommended accounts. Read only matching user records.
  for (const script of html.matchAll(/<script\b[^>]*type=["']application\/(?:ld\+)?json["'][^>]*>([\s\S]*?)<\/script>/gi)) {
    let root: unknown;
    try { root = JSON.parse(script[1]); } catch { continue; }
    const pending: unknown[] = [root];
    while (pending.length) {
      const value = pending.pop();
      if (!value || typeof value !== "object") continue;
      const obj = value as Record<string, unknown>;
      if (typeof obj.username === "string" && obj.username.toLowerCase() === username.toLowerCase()) {
        if (typeof obj.biography === "string" && obj.biography) profile.bio ||= obj.biography;
        if (typeof obj.full_name === "string" && obj.full_name) profile.nickname ||= obj.full_name;
        if (typeof obj.external_url === "string" && /^https?:\/\//i.test(obj.external_url)) profile.bioLink ||= obj.external_url;
        if (typeof obj.business_email === "string" && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(obj.business_email)) profile.email ||= obj.business_email;
        const count = obj.follower_count ?? (obj.edge_followed_by as {count?: unknown} | null)?.count;
        if (typeof count === "number" && Number.isSafeInteger(count) && count >= 0) profile.followers ??= count;
      }
      for (const child of Object.values(obj)) if (child && typeof child === "object") pending.push(child);
    }
  }
  const meta = new Map<string, string>();
  for (const tag of html.matchAll(/<meta\b[^>]*>/gi)) {
    const fields = new Map(Array.from(tag[0].matchAll(/\s([\w:-]+)\s*=\s*(["'])([\s\S]*?)\2/g), m => [m[1].toLowerCase(), decodeText(m[3])] as const));
    meta.set(fields.get("property") || fields.get("name") || "", fields.get("content") || "");
  }
  const title = meta.get("og:title") || "";
  const owner = title.match(/\(@([\w.]+)\)/)?.[1];
  if (owner?.toLowerCase() === username.toLowerCase()) {
    const description = meta.get("og:description") || meta.get("description") || "";
    const biography = description.match(/on Instagram:\s*["“]([\s\S]*)["”]\s*\.?$/i);
    if (biography) profile.bio ||= biography[1].trim();
    const count = description.match(/^([\d,.]+)([KMB]?)\s+followers\b/i);
    if (count) {
      const scale: Record<string, number> = { K: 1000, M: 1000000, B: 1000000000 };
      profile.followers ??= Math.round(Number(count[1].replace(/,/g, "")) * (scale[count[2].toUpperCase()] || 1));
    }
    profile.nickname ||= title.split("(@")[0].trim();
  }
  return Object.keys(profile).length > 1 ? profile : null;
}

export async function lookupInstagramProfile(username: string): Promise<InstagramProfile | null> {
  if (!/^[a-z0-9._]{1,30}$/i.test(username)) return null;
  try {
    const response = await fetch(`https://www.instagram.com/${username}/`, {
      redirect: "error",
      signal: AbortSignal.timeout(8000),
      headers: { Accept: "text/html", "Accept-Language": "en-US,en;q=0.9" },
    });
    if (!response.ok) return null;
    return parseInstagramProfile(await response.text(), username);
  } catch {
    return null;
  }
}
