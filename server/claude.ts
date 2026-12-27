// Story A6 (shell): the sample's one call to Claude, made directly. Anthropic's library is 1.3 MB of what
// Cloudflare had to read on a fresh start, which took most of the first request's computing (ADR-0090). Its
// types are still used, and they're gone once it's built.
import type Anthropic from "@anthropic-ai/sdk";

const GIVE_UP = 90_000;
/** The one the library installed here sends; a test keeps them the same. */
export const API_VERSION = "2026-10-21";

/** Claude didn't answer as hoped. `status` is 0 when nothing, or nothing sensible, came back. */
export class ClaudeError extends Error {
  readonly status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

const get = (v: unknown, key: string): unknown => {
  if (typeof v !== "object" || v === null) return undefined;
  const got: unknown = Reflect.get(v, key);
  return got;
};

/** Asked once, never again by itself: each time could cost, and only one has been counted. */
export async function askClaude(o: { readonly apiKey: string; readonly baseURL?: string; readonly id: string }, ask: Anthropic.MessageCreateParamsNonStreaming): Promise<Anthropic.Message> {
  const stop = new AbortController();
  const timer = setTimeout(() => { stop.abort(); }, GIVE_UP);
  let status: number;
  let body: unknown;
  try {
    const res = await fetch(`${o.baseURL ?? "https://api.anthropic.com"}/v1/messages`, {
      method: "POST",
      headers: { "content-type": "application/json", accept: "application/json", "anthropic-version": API_VERSION, authorization: `Bearer ${o.apiKey}`, "x-correlation-id": o.id },
      body: JSON.stringify(ask),
      signal: stop.signal,
    });
    body = await res.json().catch((e: unknown) => {
      if (res.ok) throw e; // an answer that broke off: it may have cost
      return undefined;
    });
    status = res.status;
  } catch {
    throw new ClaudeError(0, "no connection, or too slow");
  } finally {
    clearTimeout(timer);
  }
  const usage = get(body, "usage");
  if (status === 200 && Array.isArray(get(body, "content")) && typeof get(usage, "input_tokens") === "number" && typeof get(usage, "output_tokens") === "number") {
    // cast (any-registry): Anthropic's own answer, checked as far as it's read here; the rest is carried as it came
    return body as Anthropic.Message;
  }
  const said = get(get(body, "error"), "message");
  throw new ClaudeError(status === 200 ? 0 : status, typeof said === "string" ? said : "");
}
