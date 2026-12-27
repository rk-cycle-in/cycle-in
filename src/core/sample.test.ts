// Story A6: the sample's limits hold for anything that's sent, in any order.
import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import { MAX_ROUNDS, MAX_SAID, MAX_WRITTEN, SAMPLE_TURNS, costOf } from "./helper";
import { MONTH_NANO, PROBLEMS, NO_COUNTS, REQUESTS_A_DAY, asOf, correlationOf, isOpen, mostFor, nanoOf, networkOf, nextIn, problemBody, problemIn, problemWords, replyFrom, sampleLeft, sentFrom, settle, take, turnsIn, type Counts, type Message } from "./sample";

const NOW = Date.UTC(2026, 11, 26, 12);
const who = fc.constantFrom("aa", "bb", "cc");

describe("what the sample counts (A6)", () => {
  it("never lets the month's money pass $5, nor an address ask more than its share, whatever comes in whatever order", async () => {
    const step = fc.oneof(
      fc.record({ kind: fc.constant("take" as const), who, bytes: fc.integer({ min: 0, max: 300_000 }), used: fc.double({ min: 0, max: 1, noNaN: true }) }),
      fc.record({ kind: fc.constant("settle" as const), which: fc.nat() }),
      fc.record({ kind: fc.constant("wait" as const), ms: fc.integer({ min: 0, max: 40 * 86_400_000 }) })
    );
    await fc.assert(
      fc.property(fc.array(step, { maxLength: 300 }), fc.integer({ min: 0, max: MONTH_NANO }), (steps, spent) => {
        let now = NOW;
        let counts: Counts = { ...asOf(NO_COUNTS, now), spent };
        const open: { month: string; most: number; cost: number }[] = [];
        const real = new Map<string, number>([[counts.month, spent]]);
        const asked = new Map<string, number>();
        for (const s of steps) {
          if (s.kind === "wait") now += s.ms;
          else if (s.kind === "settle") {
            const [o] = open.splice(s.which % Math.max(1, open.length), 1);
            if (o !== undefined) counts = settle(counts, o.month, o.most, o.cost);
          } else {
            const most = mostFor(s.bytes);
            const t = take(counts, s.who, most, now);
            if (!t.ok) {
              expect(t.retryAfter).toBeGreaterThan(0);
              continue;
            }
            counts = t.counts;
            const cost = Math.floor(most * s.used);
            open.push({ month: counts.month, most, cost });
            real.set(counts.month, (real.get(counts.month) ?? 0) + cost);
            const key = `${counts.day} ${s.who}`;
            asked.set(key, (asked.get(key) ?? 0) + 1);
          }
          expect(counts.spent).toBeGreaterThanOrEqual(0);
          expect(counts.spent).toBeLessThanOrEqual(MONTH_NANO);
          // What was really spent is never more than what's counted.
          expect(real.get(counts.month) ?? 0).toBeLessThanOrEqual(counts.spent);
        }
        for (const n of asked.values()) expect(n).toBeLessThanOrEqual(REQUESTS_A_DAY);
        for (const n of real.values()) expect(n).toBeLessThanOrEqual(MONTH_NANO);
      })
    );
  });
  it("the most a request could cost is never less than what it did, as long as a token is at least a byte", async () => {
    await fc.assert(
      fc.property(fc.nat(300_000), fc.nat(300_000), fc.nat(300_000), fc.integer({ min: 0, max: MAX_WRITTEN }), (input, wrote, read, out) => {
        expect(nanoOf(costOf({ input_tokens: input, cache_creation_input_tokens: wrote, cache_read_input_tokens: read, output_tokens: out }))).toBeLessThanOrEqual(mostFor(input + wrote + read));
      })
    );
  });
  it("starts again with the day and the month, and says when", () => {
    const full: Counts = { month: "2026-12", spent: MONTH_NANO, day: "2026-12-26", asked: { aa: REQUESTS_A_DAY } };
    expect(isOpen(full, NOW)).toBe(false);
    expect(take(full, "bb", 1, NOW)).toEqual({ ok: false, problem: "used-up", retryAfter: 5.5 * 86_400 });
    expect(take(full, "aa", 1, NOW)).toEqual({ ok: false, problem: "asked-too-often", retryAfter: 43_200 });
    const january = Date.UTC(2027, 0, 1);
    expect(isOpen(full, january)).toBe(true);
    expect(take(full, "aa", 1, january)).toMatchObject({ ok: true, counts: { month: "2027-01", spent: 1, asked: { aa: 1 } } });
  });
  it("counts a household's changing IPv6 addresses as one", () => {
    expect(networkOf("203.0.113.7")).toBe("203.0.113.7");
    expect(networkOf("2001:db8:0:12::1")).toBe(networkOf("2001:0DB8:0000:0012:ffff:1:2:3"));
    expect(networkOf("2001:db8::1")).toBe("2001:db8:0:0");
    expect(networkOf("2001:db8:0:12::1")).not.toBe(networkOf("2001:db8:0:13::1"));
  });
});

const said = (t = "hello"): Message => ({ role: "user", content: t });
const asks = (...ids: string[]): Message => ({ role: "assistant", content: ids.map((id) => ({ type: "tool_use", id })) });
const answers = (...ids: string[]) => ({ kind: "results" as const, results: ids.map((id) => ({ id, text: "x", failed: false })) });

describe("what the app makes of the sample (A6)", () => {
  it("whatever comes back, it goes on only with a chat, and with something to answer", async () => {
    const part = fc.oneof(fc.record({ kind: fc.constant("text"), text: fc.string() }), fc.record({ kind: fc.constant("ask"), id: fc.string(), name: fc.string(), input: fc.anything() }), fc.anything());
    const near = fc.record({ parts: fc.array(part), stopped: fc.constantFrom("done", "asked", "refused", "cut-off", "else"), messagesLeft: fc.oneof(fc.integer(), fc.double()), chat: fc.oneof(fc.record({ state: fc.string(), seal: fc.string() }), fc.anything()) }, { requiredKeys: [] });
    await fc.assert(
      fc.property(fc.oneof(near, fc.anything()), (body) => {
        const r = replyFrom(body);
        if (r?.stopped === "asked") expect(r.parts.some((p) => p.kind === "ask")).toBe(true);
        if (r?.stopped === "asked" || r?.stopped === "done") expect(typeof r.chat?.seal).toBe("string");
      })
    );
  });
  it("knows every problem the server gives, and has words for it", () => {
    for (const kind of Object.keys(PROBLEMS)) {
      expect(problemIn({ type: `urn:cycle-in:problem:${kind}` })).toBe(kind);
      expect(problemWords(problemIn({ type: `urn:cycle-in:problem:${kind}` }))).not.toBe("");
    }
    expect(problemIn(problemBody("used-up", "x"))).toBe("used-up");
    for (const odd of [null, {}, { type: 7 }, { type: "urn:cycle-in:problem:toString" }]) expect(problemIn(odd)).toBe("broken");
  });
  it("counts down from what this device wrote, and never gives more than there is", () => {
    expect(["", "0", "5", "12", "40", "-1", "x", "1.5"].map(sampleLeft)).toEqual([12, 12, 7, 0, 0, 0, 0, 0]);
  });
});

describe("what the sample accepts (A6)", () => {
  it("whatever is sent, only what the contract allows is read", async () => {
    const near = fc.record({ said: fc.oneof(fc.string({ maxLength: 1_100 }), fc.anything()), added: fc.array(fc.string({ maxLength: 100 }), { maxLength: 5 }), results: fc.array(fc.record({ id: fc.string(), text: fc.string(), failed: fc.boolean() }), { maxLength: 10 }), chat: fc.oneof(fc.record({ state: fc.string(), seal: fc.string() }), fc.anything()) }, { requiredKeys: [] });
    await fc.assert(
      fc.property(fc.oneof(near, fc.anything()), (body) => {
        const s = sentFrom(body);
        if (s?.kind === "said") expect(s.said.length).toBeLessThanOrEqual(MAX_SAID + 400);
        if (s?.kind === "results") expect(s.results.length).toBeLessThanOrEqual(8);
        if (s?.chat !== undefined) expect([typeof s.chat.state, typeof s.chat.seal]).toEqual(["string", "string"]);
      })
    );
    expect(sentFrom({ said: "Thanks", added: ["Floss"] })).toEqual({ kind: "said", said: '(cycle-in: they added "Floss".)\n\nThanks' });
    expect(sentFrom({ said: "a", results: [] })).toBeUndefined();
    expect(sentFrom({})).toBeUndefined();
  });
  it("a chat is never longer than its messages or its rounds allow, whatever the model asks for", async () => {
    await fc.assert(
      fc.property(fc.array(fc.boolean(), { maxLength: 400 }), (more) => {
        const messages: Message[] = [];
        let sent: Parameters<typeof nextIn>[1] = { kind: "said", said: "hi" };
        let rounds = 0;
        for (const wantsMore of more) {
          const n = nextIn({ started: NOW, messages }, sent, NOW);
          if (!n.ok) {
            expect(n.problem).toBe("chat-over");
            expect(turnsIn(messages)).toBe(SAMPLE_TURNS);
            return;
          }
          rounds = sent.kind === "said" ? 1 : rounds + 1;
          expect(rounds).toBeLessThanOrEqual(MAX_ROUNDS + 1);
          messages.push(sent.kind === "said" ? said() : { role: "user", content: [{ type: "tool_result" }] });
          const again = wantsMore && !n.mustAnswer;
          messages.push(again ? asks("t") : { role: "assistant", content: [{ type: "text" }] });
          sent = again ? answers("t") : { kind: "said", said: "hi" };
        }
        expect(turnsIn(messages)).toBeLessThanOrEqual(SAMPLE_TURNS);
      })
    );
  });
  it("answers exactly what was asked, and only within a day", () => {
    const chat = { started: NOW, messages: [said(), asks("a", "b")] };
    expect(nextIn(chat, answers("b", "a"), NOW).ok).toBe(true);
    for (const bad of [answers("a"), answers("a", "a"), answers("a", "c"), { kind: "said" as const, said: "hi" }]) expect(nextIn(chat, bad, NOW)).toEqual({ ok: false, problem: "bad-request" });
    expect(nextIn({ started: NOW, messages: [said()] }, answers("a"), NOW)).toEqual({ ok: false, problem: "bad-request" });
    expect(nextIn(chat, answers("a", "b"), NOW + 86_400_001)).toEqual({ ok: false, problem: "chat-not-valid" });
  });
  it("a correlation id that could forge a line in the log is replaced", () => {
    expect(correlationOf("abc-1", "new")).toBe("abc-1");
    for (const bad of [null, "", "a\nb", 'x"y', "a".repeat(129)]) expect(correlationOf(bad, "new")).toBe("new");
  });
});
