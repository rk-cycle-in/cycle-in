// Story A6 (shell): asking the helper through the free sample's server (openapi.yaml), with no key.
import { problemIn, problemWords, replyFrom, type ProblemKind, type Result, type Sealed } from "../core/sample";
import { unlinked } from "../core/research";
import { HelperTrouble, NO_ANSWER, REFUSED, TOO_LONG, answerAll, type Answer, type Asks, type Looking } from "./helpertools";

/** Trouble with the sample, and which, so the page can say what's possible now. */
export class SampleTrouble extends HelperTrouble {
  readonly kind: ProblemKind;
  constructor(kind: ProblemKind) {
    super(problemWords(kind));
    this.kind = kind;
  }
}

const QUIET: RequestInit = { credentials: "omit", referrerPolicy: "no-referrer" };

/** Whether it can be used now: `closed` if the server says not, `none` if nothing sensible answers. */
export async function sampleOpen(url: string): Promise<"open" | "closed" | "none"> {
  try {
    const res = await fetch(`${url}/v1/status`, { ...QUIET, signal: AbortSignal.timeout(8_000) });
    const body: unknown = await res.json();
    const open: unknown = res.ok && typeof body === "object" && body !== null ? Reflect.get(body, "open") : undefined;
    return open === true ? "open" : open === false ? "closed" : "none";
  } catch {
    return "none";
  }
}

async function post(url: string, body: { chat?: Sealed } & ({ said: string; added: readonly string[] } | { results: readonly Result[] })) {
  let res: Response;
  let json: unknown;
  try {
    // Never sent twice by itself: each one costs.
    res = await fetch(`${url}/v1/replies`, { ...QUIET, method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body), signal: AbortSignal.timeout(120_000) });
    json = await res.json();
  } catch {
    throw new HelperTrouble("No answer from the free sample. Check the connection, and try again.");
  }
  if (!res.ok) throw new SampleTrouble(problemIn(json));
  const reply = replyFrom(json);
  if (reply === undefined) throw new SampleTrouble("broken");
  return reply;
}

/** One turn. The chat it gives back is the one to go on from; if it fails, the one before still is. */
export async function askSample(url: string, said: string, added: readonly string[], before: Sealed | undefined, asks: Asks): Promise<Answer & { readonly chat: Sealed; readonly left: number }> {
  const looking: Looking = { searched: [], studies: [] };
  const words: string[] = [];
  let reply = await post(url, { ...(before !== undefined ? { chat: before } : {}), said, added });
  // The server makes it answer after a while, so this ends.
  for (;;) {
    if (reply.stopped === "refused") throw new HelperTrouble(REFUSED);
    if (reply.stopped === "cut-off" || reply.chat === undefined) throw new HelperTrouble(TOO_LONG);
    const text = reply.parts.flatMap((p) => (p.kind === "text" ? [p.text] : [])).join("").trim();
    if (text !== "") words.push(text);
    if (reply.stopped === "done") {
      const all = words.join("\n\n");
      return { said: all || NO_ANSWER, cited: [], searched: looking.searched, unlinked: unlinked(all, looking.studies), chat: reply.chat, left: reply.messagesLeft };
    }
    const results = await answerAll(reply.parts.flatMap((p) => (p.kind === "ask" ? [p] : [])), asks, looking);
    reply = await post(url, { chat: reply.chat, results });
  }
}
