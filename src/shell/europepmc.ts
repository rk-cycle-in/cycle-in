// Story A5 (shell): asking Europe PMC for studies. No key, and nothing sent but the words.
import { closest, studiesFrom, studiesUrl, type Study } from "../core/research";

async function get(url: string): Promise<Study[]> {
  const res = await fetch(url, { credentials: "omit", referrerPolicy: "no-referrer", headers: { Accept: "application/json" }, signal: AbortSignal.timeout(20_000) });
  if (!res.ok) throw new Error(`Europe PMC answered ${String(res.status)}`);
  const json: unknown = await res.json();
  return studiesFrom(json);
}

/** Reviews and trials first; anything else only when there are few of those. */
export async function findStudies(asked: string): Promise<Study[]> {
  const strong = await get(studiesUrl(asked, true));
  if (strong.length >= 3) return closest(strong, asked, 5);
  const rest = await get(studiesUrl(asked, false));
  return [...strong, ...closest(rest.filter((r) => !strong.some((s) => s.link === r.link)), asked, 5 - strong.length)];
}
