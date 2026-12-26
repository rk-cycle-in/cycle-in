// Story A5 (shell): research-kit's walkthrough, read where it lives (its ADR-0019), so it's never out of date.
import { GUIDE_URL, guideText } from "../core/research";

export async function researchKitGuide(): Promise<string> {
  const res = await fetch(GUIDE_URL, { credentials: "omit", referrerPolicy: "no-referrer", signal: AbortSignal.timeout(20_000) });
  if (!res.ok) throw new Error(`GitHub answered ${String(res.status)}`);
  return guideText(await res.text());
}
