// Story A5 (trial): the research rules a model could forget, kept by the code.
import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import { closest, findingsFrom, findingsText, guideText, linkOf, linksIn, lookedUp, researchProjectUrl, searchWords, studiesFrom, studiesText, studiesUrl, unlinked } from "./research";

const base = { question: "Is it?", why: "", answer: "Perhaps.", sure: "some support", unknown: "", decided: "leave it", because: "" };

describe("looking into it (A5)", () => {
  it("reads a link at the end of a sentence without its full stop, so credit given is seen (A8)", () => {
    const link = "https://europepmc.org/article/MED/14575529";
    for (const said of [`${link}. A 1976 study`, `(${link})`, `See ${link}, and`, `Is it ${link}?`, link, `${link};`]) expect(linksIn(said)).toEqual([link]);
    expect(linksIn("https://a.example/x.html and https://a.example/a.b/c?d=1.")).toEqual(["https://a.example/x.html", "https://a.example/a.b/c?d=1"]);
    const found = studiesFrom({ resultList: { result: [{ id: "14575529", source: "MED", title: "Mapping perception to action in piano practice", abstractText: "Twenty people.", pubYear: "2003" }] } });
    expect(found).toHaveLength(1);
    expect(unlinked(`It was small: ${found[0]?.link ?? ""}. A 1976 study`, found)).toEqual([]);
    expect(unlinked("It was small.", found)).toHaveLength(1);
  });
  it("whatever it writes up, every source was looked up in this chat", async () => {
    const link = fc.constantFrom("https://a.example/1", "https://a.example/2", "https://a.example/3/", "http://a.example/1", "javascript:alert(1)", "");
    await fc.assert(
      fc.property(fc.oneof(fc.anything(), fc.record({ question: fc.string(), answer: fc.string(), sure: fc.string(), sources: fc.array(fc.oneof(fc.record({ title: fc.string(), link, shows: fc.string() }), fc.anything())) })), fc.array(link), (input, looked) => {
        const seen = new Set(looked.flatMap((l) => linkOf(l) ?? []));
        const made = findingsFrom(input, seen);
        for (const s of made?.findings.sources ?? []) expect(seen.has(s.link)).toBe(true);
      })
    );
  });
  it("isn't called supported with nothing behind it", () => {
    const made = findingsFrom({ ...base, sources: [{ title: "Made up", link: "https://a.example/9", shows: "All" }] }, new Set());
    expect(made?.dropped).toEqual(["Made up"]);
    expect(made?.findings.sure).toBe("weak");
  });
  it("whatever it asks for, the words can't change the search", async () => {
    await fc.assert(
      fc.property(fc.string(), (s) => {
        expect(searchWords({ words: s })).toMatch(/^[\p{L}\p{N}\s-]*$/u);
      })
    );
    expect(searchWords({ words: 'water" OR (PUB_TYPE:x) AND health' })).toBe("water PUB TYPE x health");
    expect(new URL(studiesUrl("water intake", true)).searchParams.get("query")).toContain('TITLE_ABS:("water" AND "intake")');
  });
  it("says what kind of study each is, who paid, and when one was withdrawn", async () => {
    const r = (title: string, pubType: string[], more = {}) => ({ title, source: "MED", id: "1", pubTypeList: { pubType }, ...more });
    const found = studiesFrom({ resultList: { result: [r("A &lt;i&gt;good&lt;/i&gt; one", ["Journal Article", "Meta-Analysis"], { grantsList: { grant: [{ agency: "A Water Company" }] } }), r("Bad", ["Retracted Publication"]), r("WITHDRAWN: Old", ["Review"]), { title: "No id" }] } });
    expect(found.map((s) => [s.title, s.design, s.withdrawn, s.funders])).toEqual([["A good one", "meta-analysis", false, "A Water Company"], ["Bad", "design not labelled", true, ""], ["WITHDRAWN: Old", "review, not systematic", true, ""]]);
    expect(studiesText(found)).toContain("RETRACTED OR WITHDRAWN");
    await fc.assert(fc.property(fc.anything(), (v) => { studiesFrom(v); studiesFrom({ resultList: { result: [v] } }); lookedUp([v]); }));
  });
  it("puts what's about the question first, then the stronger design", () => {
    const r = (id: string, title: string, type: string) => ({ title, source: "MED", id, pubYear: "2020", pubTypeList: { pubType: [type] } });
    const found = studiesFrom({ resultList: { result: [r("1", "A school programme", "Meta-Analysis"), r("2", "Water intake in a trial", "Randomized Controlled Trial"), r("3", "Water intake, reviewed", "Systematic Review")] } });
    expect(closest(found, "water intake", 2).map((s) => s.title)).toEqual(["Water intake, reviewed", "Water intake in a trial"]);
  });
  it("tells someone who made the project from here to clone it, not make another", () => {
    expect(guideText("# Walkthrough")).toMatch(/skip "gh repo create".*\n\n# Walkthrough$/s);
  });
  it("hands the question on to a research project", () => {
    expect(researchProjectUrl("Is a glass of water in the morning good for you?")).toContain("&name=research-glass-water-morning");
    expect(researchProjectUrl("水?")).toContain("&name=research-topic");
    const made = findingsFrom({ ...base, sources: [{ title: "T", link: "https://a.example/1", shows: "S" }] }, new Set(["https://a.example/1"]));
    if (made === undefined) throw new Error("nothing made");
    expect(findingsText(made.findings, "2026-12-25")).toContain("- T\n  https://a.example/1\n  S");
  });
});
