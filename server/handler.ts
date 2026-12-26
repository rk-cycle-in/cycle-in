// Story A6 (shell): answers openapi.yaml's two calls. Web standard requests and responses only, so the
// tests run it as it is.
import Anthropic from "@anthropic-ai/sdk";
import { HELPER_MODEL, MAX_WRITTEN, PROPOSE, SAMPLE_TURNS, SEE_LIST, costOf } from "../src/core/helper";
import { FINDINGS, FIND_STUDIES, RESEARCH_KIT_GUIDE } from "../src/core/research";
import { MAX_BODY, correlationOf, dayOf, mostFor, nanoOf, networkOf, nextIn, problemBody, sentFrom, turnsIn, type Chat, type ProblemKind } from "../src/core/sample";
import type { Count, Counted } from "./counter";
import { isSealed, sealOf } from "./seal";

export interface Setup {
  readonly apiKey: string;
  readonly sealKey: string;
  readonly origins: readonly string[];
  readonly system: string;
  readonly baseURL?: string;
  readonly count: (what: Count, correlationId: string) => Promise<Counted>;
}
export interface Around {
  readonly now: () => number;
  readonly newId: () => string;
  readonly log: (line: string) => void;
}
type Part = { readonly kind: "text"; readonly text: string } | { readonly kind: "ask"; readonly id: string; readonly name: string; readonly input: unknown };
type Held = Chat<Anthropic.MessageParam>;

/** A problem to tell the app about, thrown from wherever it's found. */
class Problem extends Error {
  readonly kind: ProblemKind;
  readonly retryAfter: number | undefined;
  /** For the log: what went wrong, in our words, never theirs. */
  readonly why: string;
  constructor(kind: ProblemKind, why = "", retryAfter?: number) {
    super(kind);
    this.kind = kind;
    this.why = why;
    this.retryAfter = retryAfter;
  }
}

const TOOLS = [PROPOSE, SEE_LIST, FIND_STUDIES, FINDINGS, RESEARCH_KIT_GUIDE];

const bytesOf = (t: string): number => new TextEncoder().encode(t).byteLength;

/** Reads no more than it will take, whatever the length was said to be. */
async function bodyOf(request: Request): Promise<{ body: unknown; size: number }> {
  if (!/^application\/json\s*(;|$)/i.test(request.headers.get("content-type") ?? "")) throw new Problem("not-json");
  if (Number(request.headers.get("content-length") ?? 0) > MAX_BODY) throw new Problem("too-big");
  const reader = request.body?.getReader();
  const decoder = new TextDecoder();
  let text = "";
  let size = 0;
  for (let part = await reader?.read(); part?.value !== undefined; part = await reader?.read()) {
    size += part.value.byteLength;
    if (size > MAX_BODY) {
      await reader?.cancel();
      throw new Problem("too-big");
    }
    text += decoder.decode(part.value, { stream: true });
  }
  try {
    const body: unknown = JSON.parse(text + decoder.decode());
    return { body, size };
  } catch {
    throw new Problem("bad-request");
  }
}

/** What went wrong at Anthropic, and whether it can have cost anything. */
function trouble(e: unknown): { problem: Problem; free: boolean } {
  if (e instanceof Anthropic.APIConnectionError) return { problem: new Problem("no-answer", "no connection, or too slow"), free: false };
  if (!(e instanceof Anthropic.APIError)) return { problem: new Problem("broken", e instanceof Error ? e.name : "unknown"), free: false };
  const status = String(e.status);
  if (e instanceof Anthropic.AuthenticationError || e instanceof Anthropic.PermissionDeniedError) return { problem: new Problem("not-set-up", `Anthropic said ${status}`), free: true };
  // Anthropic's own limit on the workspace came first. Its message says when; a day is a fair guess.
  if (e instanceof Anthropic.BadRequestError && /usage limits|credit balance/i.test(e.message)) return { problem: new Problem("used-up", "Anthropic's limit", 86_400), free: true };
  return { problem: new Problem("no-answer", `Anthropic said ${status}`), free: true };
}

async function reply(request: Request, setup: Setup, around: Around, id: string): Promise<{ body: unknown; cost: number }> {
  const { body, size } = await bodyOf(request);
  const sent = sentFrom(body);
  if (sent === undefined) throw new Problem("bad-request");
  const now = around.now();
  if (sent.chat !== undefined && !(await isSealed(setup.sealKey, "chat", sent.chat.state, sent.chat.seal))) throw new Problem("chat-not-valid");
  // cast (any-registry): the seal, checked above, proves this server wrote it
  const held = sent.chat === undefined ? { started: now, messages: [] } : (JSON.parse(sent.chat.state) as Held);
  const next = nextIn(held, sent, now);
  if (!next.ok) throw new Problem(next.problem);
  const messages: Anthropic.MessageParam[] = [
    ...held.messages,
    { role: "user", content: typeof next.add === "string" ? next.add : next.add.map((r) => ({ type: "tool_result" as const, tool_use_id: r.id, content: r.text, is_error: r.failed })) },
  ];

  const address = request.headers.get("cf-connecting-ip") ?? "unknown";
  const who = (await sealOf(setup.sealKey, "address", `${dayOf(now)}:${networkOf(address)}`)).slice(0, 16);
  // The chat and what's new were both in the body, so its size stands for theirs.
  const most = mostFor(size + bytesOf(setup.system) + bytesOf(JSON.stringify(TOOLS)));
  const taken = await setup.count({ do: "take", who, most }, id);
  if (taken.do !== "take") throw new Problem("broken", "the counter answered something else");
  if (!taken.ok) throw new Problem(taken.problem, "", taken.retryAfter);
  const settle = (cost: number): Promise<Counted> => setup.count({ do: "settle", month: taken.month, most, cost }, id);

  let res: Anthropic.Message;
  try {
    // No retries: each could cost again, and only one has been counted.
    const client = new Anthropic({ apiKey: setup.apiKey, maxRetries: 0, timeout: 90_000, ...(setup.baseURL !== undefined ? { baseURL: setup.baseURL } : {}) });
    res = await client.messages.create(
      { model: HELPER_MODEL, max_tokens: MAX_WRITTEN, output_config: { effort: "medium" }, cache_control: { type: "ephemeral" }, system: setup.system, tools: TOOLS, tool_choice: { type: next.mustAnswer ? "none" : "auto" }, messages },
      { headers: { "X-Correlation-Id": id } }
    );
  } catch (e) {
    const { problem, free } = trouble(e);
    if (free) await settle(0);
    throw problem;
  }
  const cost = nanoOf(costOf(res.usage));
  await settle(cost);

  const parts = res.content.flatMap((b): Part[] => (b.type === "text" ? [{ kind: "text", text: b.text }] : b.type === "tool_use" ? [{ kind: "ask", id: b.id, name: b.name, input: b.input }] : []));
  const asked = parts.some((p) => p.kind === "ask");
  const stopped = res.stop_reason === "refusal" ? "refused" : res.stop_reason === "tool_use" ? "asked" : asked ? "cut-off" : "done";
  if (stopped === "refused" || stopped === "cut-off") return { body: { parts: [], stopped, messagesLeft: SAMPLE_TURNS - turnsIn(held.messages) }, cost };
  const after: Held = { started: held.started, messages: [...messages, { role: "assistant", content: res.content }] };
  const state = JSON.stringify(after);
  return { body: { parts, stopped, messagesLeft: SAMPLE_TURNS - turnsIn(after.messages), chat: { state, seal: await sealOf(setup.sealKey, "chat", state) } }, cost };
}

/** Whether there's money and a counter to ask. A counter that fails is a fault, and says so. */
const status = async (setup: Setup | string, id: string): Promise<{ open: boolean }> => {
  if (typeof setup === "string") return { open: false };
  const looked = await setup.count({ do: "look" }, id);
  return { open: looked.do === "look" && looked.open };
};

export async function handle(request: Request, setup: Setup | string, around: Around): Promise<Response> {
  const began = around.now();
  const id = correlationOf(request.headers.get("x-correlation-id"), around.newId());
  const origin = request.headers.get("origin");
  const ours = typeof setup !== "string" && origin !== null && setup.origins.includes(origin);
  const headers = new Headers({ "Cache-Control": "no-store", Vary: "Origin", "X-Content-Type-Options": "nosniff", "X-Correlation-Id": id });
  if (ours) {
    headers.set("Access-Control-Allow-Origin", origin);
    headers.set("Access-Control-Expose-Headers", "Retry-After, X-Correlation-Id");
  }
  const { pathname } = new URL(request.url);
  const allowed = pathname === "/v1/status" ? "GET" : pathname === "/v1/replies" ? "POST" : undefined;
  let cost = 0;
  let why = "";
  let response: Response;
  try {
    if (allowed === undefined) throw new Problem("not-found");
    if (request.method === "OPTIONS") {
      headers.set("Access-Control-Allow-Methods", allowed);
      headers.set("Access-Control-Allow-Headers", "Content-Type, X-Correlation-Id");
      headers.set("Access-Control-Max-Age", "86400");
      response = new Response(null, { status: 204, headers });
    } else if (request.method !== allowed) {
      headers.set("Allow", `${allowed}, OPTIONS`);
      throw new Problem("method-not-allowed");
    } else if (allowed === "GET") {
      if (typeof setup === "string") why = `${setup} is missing`;
      response = Response.json(await status(setup, id), { headers });
    } else {
      if (typeof setup === "string") throw new Problem("not-set-up", `${setup} is missing`);
      // A page elsewhere can't spend the sample from its visitors' browsers.
      if (!ours) throw new Problem("not-from-cycle-in");
      const made = await reply(request, setup, around, id);
      cost = made.cost;
      response = Response.json(made.body, { headers });
    }
  } catch (e) {
    const problem = e instanceof Problem ? e : new Problem("broken", e instanceof Error ? e.name : "unknown");
    why = problem.why === "" ? problem.kind : `${problem.kind}: ${problem.why}`;
    const body = problemBody(problem.kind, id);
    headers.set("Content-Type", "application/problem+json");
    if (problem.retryAfter !== undefined) headers.set("Retry-After", String(problem.retryAfter));
    response = new Response(JSON.stringify(body), { status: body.status, headers });
  }
  // Never what was said, nor where from.
  around.log(JSON.stringify({ correlationId: id, status: response.status, ms: around.now() - began, ...(cost > 0 ? { nanoDollars: cost } : {}), ...(why !== "" ? { why } : {}) }));
  return response;
}
