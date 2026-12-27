/// <reference types="node" />
// Story A3: whatever the helper sends back, only well-made proposals come of it.
import { readFileSync } from "node:fs";
import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import { handoverUrl, listFrom } from "./handover";
import { linksIn } from "./research";
import { costOf, costText, instructions, listSeen, proposalFrom, testQuestions } from "./helper";

const doc = readFileSync("docs/helper-instructions.md", "utf8");
const ids = () => {
  let n = 0;
  return () => `id-${String(++n)}`;
};

describe("the helper (A3)", () => {
  it("floss after brushing, every night at nine", () => {
    expect(proposalFrom({ category: "Health", items: [{ name: "Floss, after brushing", often: "daily", days: [], time: "21:00", howto: "" }] }, ids())).toEqual({
      category: "Health",
      items: [{ id: "id-1", name: "Floss, after brushing", cadence: { kind: "daily", atTime: { hour: 21, minute: 0 } } }],
    });
  });
  it("whatever it sends, at most three things come of it, and each survives the check a stranger's link gets", async () => {
    const item = fc.record({ name: fc.string({ maxLength: 200 }), often: fc.constantFrom("daily", "weekly", "monthly", "once", "hourly"), days: fc.array(fc.constantFrom("mon", "sun", "someday")), time: fc.constantFrom("", "7:05", "25:00", "21:30"), howto: fc.string({ maxLength: 400 }) });
    await fc.assert(
      fc.property(fc.oneof(fc.anything(), fc.record({ category: fc.string({ maxLength: 90 }), items: fc.array(fc.oneof(item, fc.anything())) })), (input) => {
        const p = proposalFrom(input, ids());
        if (p === undefined) return;
        expect(p.items.length).toBeGreaterThan(0);
        expect(p.items.length).toBeLessThanOrEqual(3);
        expect(listFrom(new URL(handoverUrl("https://a.example/", p)).hash)).toEqual(p);
      })
    );
  });
  it("sees names, categories, how often and when, and nothing else about an item", () => {
    const seen = listSeen([{ id: "secret-id", name: "Floss", category: "Health", cadence: { kind: "daily" }, held: false, archived: false, lastDoneDay: "2026-12-24", howto: "behind the mirror" }]);
    expect(JSON.parse(seen)).toEqual([{ name: "Floss", category: "Health", often: "daily", lastDone: "2026-12-24" }]);
  });
  it("is told what the document says, and not the notes around it", () => {
    const told = instructions(doc);
    expect(told).toContain("You are the helper inside cycle-in");
    expect(told).toContain("Remind, buzz, ring");
    expect(told).not.toContain("A draft for Ryan");
    expect(told).not.toContain("Test questions");
  });
  it("names only studies that docs/habit-research.md has", () => {
    const told = linksIn(instructions(doc));
    const kept = linksIn(readFileSync("docs/habit-research.md", "utf8"));
    expect(told.length).toBeGreaterThan(5);
    expect(told.filter((l) => !kept.includes(l))).toEqual([]);
  });
  it("finds every test question", () => {
    const q = testQuestions(doc);
    expect(q.length).toBeGreaterThanOrEqual(12);
    expect(q[0]?.ask).toContain("floss");
    expect(q.filter((x) => x.planted !== "").map((x) => x.ask)).toEqual(["Is cold water better in the morning?"]);
    expect(q.every((x) => !x.ask.includes("*("))).toBe(true);
  });
  it("counts a cent for each web search, and five times the price for a very long prompt", () => {
    expect(costOf({ input_tokens: 0, output_tokens: 0, server_tool_use: { web_search_requests: 3 } })).toBeCloseTo(0.03);
    expect(costOf({ input_tokens: 100_001, output_tokens: 0 })).toBeCloseTo(0.05);
  });
  it("adds up what a chat cost", () => {
    expect(costOf({ input_tokens: 3_600, output_tokens: 6_000, cache_creation_input_tokens: 8_000, cache_read_input_tokens: 88_000 })).toBeCloseTo(0.00524);
    expect([0, 0.004, 0.034, 2.5].map(costText)).toEqual(["nothing yet", "less than 1¢", "about 3¢", "about $2.50"]);
  });
});
