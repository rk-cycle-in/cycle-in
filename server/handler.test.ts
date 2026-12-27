/// <reference types="node" />
// Story A6: the server as it runs, with a stand-in for Anthropic and the counter's storage in memory.
import { readFileSync } from "node:fs";
import * as fc from "fast-check";
import { afterEach, describe, expect, it, vi } from "vitest";
import { instructions } from "../src/core/helper";
import { MONTH_NANO, PROBLEMS, dayOf } from "../src/core/sample";
import { API_VERSION } from "./claude";
import { countIn, type Storage } from "./counter";
import { handle, type Setup } from "./handler";
import { isSealed, sealOf } from "./seal";

const ORIGIN = "https://rk-cycle-in.github.io";
const NOW = Date.UTC(2026, 11, 26, 12);
const contract = readFileSync("openapi.yaml", "utf8");

type Answer = { content: unknown[]; stop_reason: string } | { status: number; message: string } | "unreachable";
const text = (t: string): Answer => ({ content: [{ type: "text", text: t }], stop_reason: "end_turn" });
const uses = (id: string, name: string, input: unknown): Answer => ({ content: [{ type: "text", text: "Looking." }, { type: "tool_use", id, name, input }], stop_reason: "tool_use" });

interface Got {
  status: number;
  headers: Headers;
  body: { type?: string; correlationId?: string; parts?: { kind: string; text?: string; id?: string }[]; stopped?: string; messagesLeft?: number; open?: boolean; chat?: { state: string; seal: string } };
}
interface AskedFor {
  model: string;
  max_tokens: number;
  system: string;
  tools: { name: string }[];
  tool_choice: { type: string };
  messages: { role: string; content: unknown }[];
}

/** A server of its own for each test. */
function server(script: Answer[], changes: Partial<Setup> = {}) {
  const kept = new Map<string, unknown>();
  const storage: Storage = { get: (k) => Promise.resolve(kept.get(k)), put: (k, v) => Promise.resolve(void kept.set(k, structuredClone(v))) };
  const lines: string[] = [];
  const sent: AskedFor[] = [];
  const passedOn: (string | null)[] = [];
  vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
    const r = new Request(url, init);
    passedOn.push(r.headers.get("x-correlation-id"));
    // cast (any-registry): read only for what the tests compare, so a wrong shape fails them
    sent.push((await r.json()) as AskedFor);
    const next = script.shift() ?? text("Nothing more.");
    if (next === "unreachable") throw new TypeError("fetch failed");
    if ("status" in next) return Response.json({ type: "error", error: { type: "error", message: next.message } }, { status: next.status });
    return Response.json({ id: "msg_1", type: "message", role: "assistant", model: "claude-haiku-5-5", ...next, stop_sequence: null, usage: { input_tokens: 5_000, output_tokens: 300 } });
  });
  const setup: Setup = { apiKey: "not-a-real-key", sealKey: "obviously-fake-seal-key-for-tests-only", origins: [ORIGIN], system: instructions(readFileSync("docs/helper-instructions.md", "utf8"), "sample"), count: (what) => countIn(storage, what, NOW), ...changes };
  const call = async (path: string, init: RequestInit = {}, using: Setup | string = setup): Promise<Got> => {
    const headers = new Headers({ origin: ORIGIN, "cf-connecting-ip": "203.0.113.7", "content-type": "application/json" });
    new Headers(init.headers).forEach((v, k) => { headers.set(k, v); });
    const res = await handle(new Request(`https://sample.example${path}`, { ...init, headers }), using, { now: () => NOW, newId: () => "fresh-id", log: (l) => lines.push(l) });
    const raw = await res.text();
    // cast (any-registry): as above; each field is optional and compared by value
    return { status: res.status, headers: res.headers, body: (raw === "" ? {} : JSON.parse(raw)) as Got["body"] };
  };
  const post = (body: unknown, headers: Record<string, string> = {}): Promise<Got> => call("/v1/replies", { method: "POST", body: JSON.stringify(body), headers });
  return { call, post, kept, lines, sent, passedOn, setup };
}
const problem = (r: Got): string => {
  expect(r.headers.get("content-type")).toBe("application/problem+json");
  expect(r.body.correlationId).toBe(r.headers.get("x-correlation-id"));
  return `${String(r.status)} ${r.body.type?.split(":").at(-1) ?? ""}`;
};
afterEach(() => { vi.unstubAllGlobals(); });

describe("the free sample's server (A6)", () => {
  it("holds a chat it doesn't keep: a question, a lookup, an answer, and another question", async () => {
    const s = server([uses("t1", "find_studies", { words: "flossing" }), text("Little is known."), text("Good luck.")]);
    const one = await s.post({ said: "Does flossing work?" });
    expect(one).toMatchObject({ status: 200, body: { stopped: "asked", messagesLeft: 11, parts: [{ kind: "text" }, { kind: "ask", id: "t1", name: "find_studies" }] } });
    const two = await s.post({ chat: one.body.chat, results: [{ id: "t1", text: "One review.", failed: false }] });
    expect(two.body).toMatchObject({ stopped: "done", messagesLeft: 11, parts: [{ kind: "text", text: "Little is known." }] });
    const three = await s.post({ chat: two.body.chat, said: "Thanks", added: ["Floss"] });
    expect(three.body.messagesLeft).toBe(10);
    // Nothing said before is ever changed, which the model relies on.
    expect(s.sent[2]?.messages.slice(0, 3)).toEqual(s.sent[1]?.messages);
    expect(s.sent[2]?.messages.at(-1)?.content).toBe('(cycle-in: they added "Floss".)\n\nThanks');
    expect(s.sent[0]).toMatchObject({ model: "claude-haiku-5-5", tool_choice: { type: "auto" } });
    expect(s.sent[0]?.tools.map((t) => t.name)).not.toContain("web_search");
    expect(s.sent[0]?.system).toContain("free sample");
    expect(s.sent[0]?.system).not.toContain("web_search");
  });
  it("keeps and logs no words, and no address", async () => {
    const s = server([text("A very private answer")]);
    await s.post({ said: "My secret worry" });
    await s.post({ said: "My secret worry", chat: { state: "{}", seal: "0".repeat(64) } });
    const all = JSON.stringify([...s.kept]) + s.lines.join("");
    for (const never of ["secret", "private", "203.0.113", "not-a-real-key"]) expect(all).not.toContain(never);
    expect(s.lines).toHaveLength(2);
    expect(JSON.parse(s.lines[0] ?? "")).toEqual({ correlationId: "fresh-id", status: 200, ms: 0, nanoDollars: 650_000 });
    expect(s.kept.get("counts")).toMatchObject({ month: "2026-12", spent: 650_000, day: dayOf(NOW) });
  });
  it("takes back only a chat it wrote, however it's been changed", async () => {
    const s = server([text("Hello.")]);
    const { chat } = (await s.post({ said: "Hi" })).body;
    if (chat === undefined) throw new Error("no chat");
    await fc.assert(
      fc.property(fc.nat(chat.state.length - 1), fc.string({ minLength: 1, maxLength: 5 }), async (at, put) => {
        const state = chat.state.slice(0, at) + put + chat.state.slice(at + 1);
        fc.pre(state !== chat.state);
        expect(problem(await s.post({ said: "Go on", chat: { state, seal: chat.seal } }))).toBe("400 chat-not-valid");
      }),
      { numRuns: 50 }
    );
    expect(s.sent).toHaveLength(1);
    // A seal made for an address isn't one for a chat.
    expect(await isSealed("k".repeat(32), "chat", "x", await sealOf("k".repeat(32), "address", "x"))).toBe(false);
  });
  it("answers only cycle-in, and only what the contract has", async () => {
    const s = server([]);
    const post = (headers: Record<string, string>, body = "{}"): Promise<Got> => s.call("/v1/replies", { method: "POST", headers, body });
    const elsewhere = await post({ origin: "https://elsewhere.example" });
    expect(problem(elsewhere)).toBe("403 not-from-cycle-in");
    expect(elsewhere.headers.get("access-control-allow-origin")).toBeNull();
    expect(problem(await post({ "content-type": "text/plain" }))).toBe("415 not-json");
    expect(problem(await post({}, "{not json"))).toBe("400 bad-request");
    expect(problem(await post({}, "{}"))).toBe("400 bad-request");
    expect(problem(await post({}, JSON.stringify({ said: "x".repeat(1_001) })))).toBe("400 bad-request");
    expect(problem(await post({}, " ".repeat(128_001)))).toBe("413 too-big");
    expect(problem(await s.call("/v1/elsewhere"))).toBe("404 not-found");
    const get = await s.call("/v1/replies");
    expect(problem(get)).toBe("405 method-not-allowed");
    expect(get.headers.get("allow")).toBe("POST, OPTIONS");
    const before = await s.call("/v1/replies", { method: "OPTIONS" });
    expect([before.status, before.headers.get("access-control-allow-origin"), before.headers.get("access-control-allow-methods")]).toEqual([204, ORIGIN, "POST"]);
    expect(s.sent).toHaveLength(0);
    expect(s.kept.size).toBe(0);
  });
  it("stops at the month's money and at an address's share, before asking Claude", async () => {
    const s = server([]);
    s.kept.set("counts", { month: "2026-12", spent: MONTH_NANO, day: "2026-12-26", asked: {} });
    const used = await s.post({ said: "Hi" });
    expect(problem(used)).toBe("429 used-up");
    expect(used.headers.get("retry-after")).toBe(String(5.5 * 86_400));
    expect((await s.call("/v1/status")).body).toEqual({ open: false });
    s.kept.clear();
    for (let i = 0; i < 60; i++) expect((await s.post({ said: "Hi" })).status).toBe(200);
    expect(problem(await s.post({ said: "Hi" }))).toBe("429 asked-too-often");
    expect((await s.post({ said: "Hi" }, { "cf-connecting-ip": "203.0.113.8" })).status).toBe(200);
    expect((await s.call("/v1/status")).body).toEqual({ open: true });
    expect(s.sent).toHaveLength(61);
  });
  it("when Claude can't answer it says why, asks once, and counts what may have been spent", async () => {
    for (const [answer, said, free] of [
      [{ status: 500, message: "oops" }, "502 no-answer", true],
      [{ status: 401, message: "bad key" }, "503 not-set-up", true],
      [{ status: 400, message: "You have reached your specified API usage limits." }, "429 used-up", true],
      ["unreachable", "502 no-answer", false],
    ] as const) {
      const s = server([answer, text("a second try")]);
      expect(problem(await s.post({ said: "Hi" }))).toBe(said);
      expect(s.sent).toHaveLength(1);
      if (free) expect(s.kept.get("counts")).toMatchObject({ spent: 0 });
      else expect(s.kept.get("counts")).not.toMatchObject({ spent: 0 });
    }
  });
  it("a refusal, or an answer cut off half way, leaves the chat before it to carry on from", async () => {
    const s = server([{ content: [], stop_reason: "refusal" }, { content: [{ type: "tool_use", id: "t", name: "propose", input: {} }], stop_reason: "max_tokens" }]);
    expect((await s.post({ said: "Hi" })).body).toEqual({ parts: [], stopped: "refused", messagesLeft: 12 });
    expect((await s.post({ said: "Hi" })).body).toEqual({ parts: [], stopped: "cut-off", messagesLeft: 12 });
  });
  it("without its secrets it stays shut, and names what's missing only in the log", async () => {
    const s = server([]);
    const shut = await s.call("/v1/replies", { method: "POST", body: "{}" }, "SEAL_KEY");
    expect(problem(shut)).toBe("503 not-set-up");
    expect(JSON.stringify(shut.body)).not.toContain("SEAL_KEY");
    expect(s.lines[0]).toContain("SEAL_KEY is missing");
    expect((await s.call("/v1/status", {}, "SEAL_KEY")).body).toEqual({ open: false });
  });
  it("carries one correlation id all the way through", async () => {
    const s = server([]);
    const r = await s.post({ said: "Hi" }, { "x-correlation-id": "from-the-app" });
    expect([r.headers.get("x-correlation-id"), s.passedOn[0]]).toEqual(["from-the-app", "from-the-app"]);
    expect(s.lines[0]).toContain('"correlationId":"from-the-app"');
  });
  it("the contract names every problem the server can give", () => {
    const named = [...contract.matchAll(/urn:cycle-in:problem:([a-z-]+)/g)].map((m) => m[1]);
    expect(named.sort()).toEqual(Object.keys(PROBLEMS).sort());
  });

  it("asks Claude as Anthropic's library does, though it isn't in there (ADR-0090)", async () => {
    // If an update moves the library to a newer version of the API, this says to move too.
    const library = readFileSync("node_modules/@anthropic-ai/sdk/client.js", "utf8");
    expect(/'anthropic-version': '([^']+)'/.exec(library)?.[1]).toBe(API_VERSION);
    let asked: Request | undefined;
    const s = server([]);
    vi.stubGlobal("fetch", (url: string, init: RequestInit) => {
      asked = new Request(url, init);
      return Promise.resolve(Response.json({ content: [{ type: "text", text: "Hi" }], stop_reason: "end_turn", usage: { input_tokens: 5, output_tokens: 3 } }));
    });
    expect((await s.post({ said: "Hello" })).status).toBe(200);
    expect(asked?.url).toBe("https://api.anthropic.com/v1/messages");
    expect([asked?.headers.get("authorization"), asked?.headers.get("anthropic-version")]).toEqual(["Bearer not-a-real-key", API_VERSION]);
  });
  it("counts an answer that broke off, or made no sense, as if it had cost the most it could", async () => {
    for (const answer of [() => new Response('{"content":[', { status: 200 }), () => new Response("<html>", { status: 200 }), () => Response.json({ content: [] })]) {
      const s = server([]);
      vi.stubGlobal("fetch", () => Promise.resolve(answer()));
      expect(problem(await s.post({ said: "Hello" }))).toBe("502 no-answer");
      expect(JSON.stringify(s.kept.get("counts"))).toMatch(/"spent":[1-9]/);
    }
  });
});
