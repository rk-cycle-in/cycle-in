// Story A6, the free sample's server: what it accepts, what it lets through, and what it counts. Pure.
// The contract is openapi.yaml. Everything that arrives is a stranger's.
import { MAX_NAME } from "./handover";
import { MAX_ROUNDS, MAX_SAID, MAX_WRITTEN, MONTH_LIMIT, SAMPLE_TURNS, addedNote, costOf } from "./helper";

/** Room for a walkthrough and a few searches. Cloudflare's free plan gives each request 10 ms of
 * computing, and reading, checking and sealing a chat takes longer the bigger it is. */
export const MAX_BODY = 128_000;
export const REQUESTS_A_DAY = 60;
const MAX_RESULT = 32_000;
const MAX_RESULTS = 8;
const MAX_ADDED = 3;
const CHAT_LASTS = 24 * 60 * 60 * 1_000;
/** Past this many addresses in a day it takes no new ones, so what's counted stays small. */
const MAX_ADDRESSES = 20_000;

// ── Problems, as the contract names them ────────────────────────────────────

export const PROBLEMS = {
  "bad-request": [400, "That isn't a request this understands."],
  "chat-not-valid": [400, "That chat can't be carried on. Start another."],
  "chat-over": [400, "That chat is full."],
  "not-from-cycle-in": [403, "This only answers cycle-in."],
  "not-found": [404, "There's nothing here."],
  "method-not-allowed": [405, "That can't be done here."],
  "too-big": [413, "That's too much at once."],
  "not-json": [415, "Send JSON."],
  "asked-too-often": [429, "That's enough from here for today."],
  "used-up": [429, "The free sample is used up until next month."],
  broken: [500, "Something went wrong here."],
  "no-answer": [502, "Claude didn't answer."],
  "not-set-up": [503, "The free sample isn't set up."],
} as const;
export type ProblemKind = keyof typeof PROBLEMS;

export const problemBody = (kind: ProblemKind, correlationId: string) => ({ type: `urn:cycle-in:problem:${kind}`, title: PROBLEMS[kind][1], status: PROBLEMS[kind][0], correlationId });

/** The one it came with, if it's safe to write in a log; otherwise a new one. */
export const correlationOf = (given: string | null, fresh: string): string => (given !== null && /^[A-Za-z0-9\-_=/+]{1,128}$/.test(given) ? given : fresh);

// ── What was sent ───────────────────────────────────────────────────────────

export interface Sealed {
  readonly state: string;
  readonly seal: string;
}
export interface Result {
  readonly id: string;
  readonly text: string;
  readonly failed: boolean;
}
export type Sent = { readonly chat?: Sealed } & ({ readonly kind: "said"; readonly said: string } | { readonly kind: "results"; readonly results: readonly Result[] });

const get = (v: unknown, key: string): unknown => {
  if (typeof v !== "object" || v === null) return undefined;
  const got: unknown = Reflect.get(v, key);
  return got;
};

/** The body, if it's as the contract says. `said` carries what they added since the last message. */
export function sentFrom(body: unknown): Sent | undefined {
  const chat = get(body, "chat");
  const state = get(chat, "state");
  const seal = get(chat, "seal");
  if (chat !== undefined && (typeof state !== "string" || typeof seal !== "string")) return undefined;
  const carried = typeof state === "string" && typeof seal === "string" ? { chat: { state, seal } } : {};
  const said = get(body, "said");
  const added = get(body, "added") ?? [];
  const results = get(body, "results");
  if (!Array.isArray(added) || added.length > MAX_ADDED) return undefined;
  const names = added.flatMap((n) => (typeof n === "string" && n.trim() !== "" && n.length <= MAX_NAME ? [n] : []));
  if (names.length !== added.length) return undefined;
  if (typeof said === "string") {
    if (results !== undefined || said.trim() === "" || said.length > MAX_SAID) return undefined;
    return { ...carried, kind: "said", said: names.length > 0 ? `${addedNote(names)}\n\n${said}` : said };
  }
  if (said !== undefined || names.length > 0 || !Array.isArray(results) || results.length === 0 || results.length > MAX_RESULTS) return undefined;
  const read = results.flatMap((r): Result[] => {
    const id = get(r, "id");
    const text = get(r, "text");
    const failed = get(r, "failed");
    return typeof id === "string" && typeof text === "string" && text.length <= MAX_RESULT && typeof failed === "boolean" ? [{ id, text, failed }] : [];
  });
  return read.length === results.length ? { ...carried, kind: "results", results: read } : undefined;
}

// ── What the app makes of an answer ─────────────────────────────────────────

export type Part = { readonly kind: "text"; readonly text: string } | { readonly kind: "ask"; readonly id: string; readonly name: string; readonly input: unknown };
export interface Reply {
  readonly parts: readonly Part[];
  readonly stopped: "done" | "asked" | "refused" | "cut-off";
  readonly messagesLeft: number;
  readonly chat?: Sealed;
}

/** The server's answer, if it's as the contract says. */
export function replyFrom(body: unknown): Reply | undefined {
  const parts = get(body, "parts");
  const stopped = get(body, "stopped");
  const left = get(body, "messagesLeft");
  const state = get(get(body, "chat"), "state");
  const seal = get(get(body, "chat"), "seal");
  if (!Array.isArray(parts) || typeof left !== "number" || !Number.isInteger(left)) return undefined;
  if (stopped !== "done" && stopped !== "asked" && stopped !== "refused" && stopped !== "cut-off") return undefined;
  const read = parts.flatMap((p): Part[] => {
    const [kind, text, id, name] = [get(p, "kind"), get(p, "text"), get(p, "id"), get(p, "name")];
    if (kind === "text" && typeof text === "string") return [{ kind, text }];
    return kind === "ask" && typeof id === "string" && typeof name === "string" ? [{ kind, id, name, input: get(p, "input") }] : [];
  });
  const chat = typeof state === "string" && typeof seal === "string" ? { chat: { state, seal } } : {};
  // There's no going on without the chat, or with nothing to answer.
  if (read.length !== parts.length || ((stopped === "done" || stopped === "asked") && chat.chat === undefined) || (stopped === "asked" && !read.some((p) => p.kind === "ask"))) return undefined;
  return { parts: read, stopped, messagesLeft: left, ...chat };
}

const isProblem = (kind: string): kind is ProblemKind => Object.hasOwn(PROBLEMS, kind);

/** Which problem it is; `broken` when it doesn't say. */
export function problemIn(body: unknown): ProblemKind {
  const type = get(body, "type");
  const kind = typeof type === "string" ? type.replace("urn:cycle-in:problem:", "") : "";
  return isProblem(kind) ? kind : "broken";
}

/** What to tell the person, and what they can do about it. */
export function problemWords(kind: ProblemKind): string {
  switch (kind) {
    case "used-up":
      return "The free sample is used up until next month.";
    case "asked-too-often":
      return "That's enough of the free sample from here for today. Try again tomorrow.";
    case "chat-over":
    case "chat-not-valid":
    case "too-big":
      return "This chat can't go any further. Start a new one.";
    case "no-answer":
      return "Claude didn't answer. Try again in a minute.";
    case "not-set-up":
      return "The free sample is closed just now.";
    case "bad-request":
    case "not-from-cycle-in":
    case "not-found":
    case "method-not-allowed":
    case "not-json":
    case "broken":
      return "Something went wrong with the free sample. Try again in a minute.";
  }
}

/** How many of the sample's messages this device has left, from what it wrote down. */
export function sampleLeft(used: string): number {
  const n = Number(used);
  return Number.isInteger(n) && n >= 0 ? Math.max(0, SAMPLE_TURNS - n) : 0;
}

// ── The chat, which the app holds and the server seals ──────────────────────

/** As much of a message as is read here. The rest is carried as it came. */
export interface Block {
  readonly type: string;
}
export interface Message {
  readonly role: string;
  readonly content: string | readonly Block[];
}
export interface Chat<M extends Message> {
  readonly started: number;
  readonly messages: readonly M[];
}

const askedFor = (m: Message | undefined): string[] =>
  m === undefined || m.role !== "assistant" || typeof m.content === "string" ? [] : m.content.flatMap((b) => {
    const id = get(b, "id");
    return b.type === "tool_use" && typeof id === "string" ? [id] : [];
  });

/** How many messages the person has sent. What a tool answered isn't one. */
export const turnsIn = (messages: readonly Message[]): number => messages.filter((m) => m.role === "user" && typeof m.content === "string").length;

/** How often it has been asked since they last said something. */
const roundsIn = (messages: readonly Message[]): number => {
  const from = messages.map((m) => m.role === "user" && typeof m.content === "string").lastIndexOf(true);
  return messages.slice(from).filter((m) => m.role === "assistant").length;
};

export type Next = { readonly ok: true; readonly add: string | readonly Result[]; readonly mustAnswer: boolean } | { readonly ok: false; readonly problem: ProblemKind };

/** What to add to a chat and send, or why not. */
export function nextIn(chat: Chat<Message>, sent: Sent, now: number): Next {
  if (now - chat.started > CHAT_LASTS || now < chat.started) return { ok: false, problem: "chat-not-valid" };
  const waiting = askedFor(chat.messages.at(-1));
  if (sent.kind === "said") {
    if (waiting.length > 0) return { ok: false, problem: "bad-request" };
    return turnsIn(chat.messages) >= SAMPLE_TURNS ? { ok: false, problem: "chat-over" } : { ok: true, add: sent.said, mustAnswer: false };
  }
  // Every question answered once, and nothing that wasn't asked.
  const ids = sent.results.map((r) => r.id);
  if (waiting.length === 0 || ids.length !== waiting.length || !waiting.every((id) => ids.includes(id))) return { ok: false, problem: "bad-request" };
  const rounds = roundsIn(chat.messages);
  return rounds > MAX_ROUNDS ? { ok: false, problem: "chat-over" } : { ok: true, add: sent.results, mustAnswer: rounds >= MAX_ROUNDS };
}

// ── What it counts: the month's money, and how often each address asked today ─

/** Money is whole billionths of a dollar, so adding never drifts. */
export const NANO = 1_000_000_000;
export const MONTH_NANO = MONTH_LIMIT * NANO;
export const nanoOf = (dollars: number): number => Math.ceil(dollars * NANO);

export interface Counts {
  readonly month: string;
  readonly spent: number;
  readonly day: string;
  readonly asked: Readonly<Record<string, number>>;
}
export const NO_COUNTS: Counts = { month: "", spent: 0, day: "", asked: {} };

export const dayOf = (now: number): string => new Date(now).toISOString().slice(0, 10);

/** The same counts, with a month or a day that's over forgotten. */
export function asOf(c: Counts, now: number): Counts {
  const day = dayOf(now);
  const month = day.slice(0, 7);
  return { month, spent: c.month === month ? c.spent : 0, day, asked: c.day === day ? c.asked : {} };
}

/** The most one request could cost: a token is at least a byte, and it writes all it may. The spare
 * is for what Anthropic and the message format add around what was sent. */
export const mostFor = (bytes: number): number => nanoOf(costOf({ input_tokens: 0, output_tokens: MAX_WRITTEN, cache_creation_input_tokens: bytes + 2_000 }));

const secondsUntil = (now: number, then: number): number => Math.max(1, Math.ceil((then - now) / 1_000));

export type Taken = { readonly ok: true; readonly counts: Counts } | { readonly ok: false; readonly problem: "asked-too-often" | "used-up"; readonly retryAfter: number };

/** Counts a request before it's made, at the most it could cost, so two at once can't both take the
 * last of the money. One that's never settled stays counted in full. */
export function take(before: Counts, who: string, most: number, now: number): Taken {
  const c = asOf(before, now);
  const t = new Date(now);
  const asked = new Map(Object.entries(c.asked));
  const times = asked.get(who) ?? 0;
  if (times >= REQUESTS_A_DAY || (times === 0 && asked.size >= MAX_ADDRESSES)) return { ok: false, problem: "asked-too-often", retryAfter: secondsUntil(now, Date.UTC(t.getUTCFullYear(), t.getUTCMonth(), t.getUTCDate() + 1)) };
  if (c.spent + most > MONTH_NANO) return { ok: false, problem: "used-up", retryAfter: secondsUntil(now, Date.UTC(t.getUTCFullYear(), t.getUTCMonth() + 1, 1)) };
  return { ok: true, counts: { ...c, spent: c.spent + most, asked: Object.fromEntries(asked.set(who, times + 1)) } };
}

/** Puts back what a request didn't use. One that began last month changes nothing now. */
export function settle(before: Counts, month: string, most: number, cost: number): Counts {
  return before.month === month ? { ...before, spent: Math.max(0, before.spent - most + cost) } : before;
}

/** Whether there's money for a first message. */
export const isOpen = (c: Counts, now: number): boolean => asOf(c, now).spent + mostFor(40_000) <= MONTH_NANO;

/** The part of an address one household has: all of an IPv4 one, and the first half of an IPv6 one,
 * since the rest changes at will. */
export function networkOf(address: string): string {
  if (!address.includes(":")) return address;
  const [head = "", tail] = address.toLowerCase().split("::");
  const left = head === "" ? [] : head.split(":");
  const right = tail === undefined || tail === "" ? [] : tail.split(":");
  const all = tail === undefined ? left : [...left, ...Array<string>(Math.max(0, 8 - left.length - right.length)).fill("0"), ...right];
  return all.slice(0, 4).map((g) => g.replace(/^0+(?=.)/, "")).join(":");
}
