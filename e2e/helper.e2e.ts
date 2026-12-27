// Story A3, the helper (trial). Anthropic is a stand-in here, which answers from a script and keeps what
// it was sent, so these check what cycle-in does and sends, not what the model says.
import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";
import type { Page } from "@playwright/test";
import { DEFAULT_CONFIG } from "../src/core/config";
import { partOf } from "./partof";

type Block = { type: "text"; text: string; citations?: unknown[] } | { type: "server_tool_use"; id: string; name: string; input: unknown } | { type: "web_search_tool_result"; tool_use_id: string; content: unknown[] } | { type: "tool_use"; id: string; name: string; input: unknown };
const says = (text: string): Block => ({ type: "text", text });
const uses = (name: string, input: unknown): Block => ({ type: "tool_use", id: `toolu_${name}`, name, input });
const CORS = { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "*" };

/** Each entry answers one request; `status` refuses it. */
async function anthropic(page: Page, script: (Block[] | { status: number; message: string })[]): Promise<string[]> {
  const sent: string[] = [];
  await page.route("https://api.anthropic.com/**", async (route) => {
    const r = route.request();
    if (r.method() === "OPTIONS") return route.fulfill({ status: 204, headers: CORS });
    if (r.url().includes("/models/")) return route.fulfill((r.headers()["x-api-key"] ?? r.headers()["authorization"]?.replace("Bearer ", "")) === "sk-ant-good" ? { headers: CORS, json: { id: "claude-haiku-5-5", type: "model" } } : { status: 401, headers: CORS, json: { type: "error", error: { type: "authentication_error", message: "invalid x-api-key" } } });
    sent.push(r.postData() ?? "");
    const next = script.shift() ?? [says("Nothing more.")];
    if (!Array.isArray(next)) return route.fulfill({ status: next.status, headers: CORS, json: { type: "error", error: { type: "invalid_request_error", message: next.message } } });
    return route.fulfill({ headers: CORS, json: { id: "msg_1", type: "message", role: "assistant", model: "claude-haiku-5-5", content: next, stop_reason: next.some((b) => b.type === "tool_use") ? "tool_use" : "end_turn", stop_sequence: null, usage: { input_tokens: 100_000, output_tokens: 40_000 } } });
  });
  return sent;
}

async function start(page: Page, key = true): Promise<void> {
  await page.route(`${DEFAULT_CONFIG.sampleUrl}/**`, (r) => r.abort()); // these are about a key; the sample has its own
  await page.addInitScript((k) => {
    localStorage.setItem("cycle-in.quickstart-seen", "e2e");
    if (k && localStorage.getItem("cycle-in.helper-key") === null) localStorage.setItem("cycle-in.helper-key", "sk-ant-good");
  }, key);
  await page.goto("./");
}
const send = async (page: Page, text: string): Promise<void> => {
  await page.getByLabel("Your message").fill(text);
  await page.getByRole("button", { name: "Send" }).click();
};
async function noViolations(page: Page): Promise<void> {
  const { violations } = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"]).analyze();
  expect(violations.map((v) => `${v.id}: ${v.help}`)).toEqual([]);
}

test("a key that isn't accepted says so; a good one is kept here, and can be forgotten", async ({ page }) => {
  await anthropic(page, []);
  await start(page, false);
  await page.getByRole("link", { name: "Ask, a trial" }).click();
  await noViolations(page);
  await page.getByLabel("Your key").fill("sk-ant-bad");
  await page.getByRole("button", { name: "Save the key" }).click();
  await expect(page.getByRole("alert")).toContainText("didn't accept the key");
  await page.getByLabel("Your key").fill("sk-ant-good");
  await page.getByRole("button", { name: "Save the key" }).click();
  await expect(page.getByLabel("Your message")).toBeFocused();
  await page.getByRole("button", { name: "Forget my key" }).click();
  await expect(page.getByLabel("Your key")).toBeVisible();
  expect(await page.evaluate(() => localStorage.getItem("cycle-in.helper-key"))).toBeNull();
});

test("floss: it proposes, nothing is added until they add it, and it hears what they did", async ({ page }) => {
  const sent = await anthropic(page, [
    [says("Partly. It can't buzz your phone."), uses("propose", { category: "Health", items: [{ name: "Floss, after brushing", often: "daily", days: [], time: "21:00", howto: "" }] })],
    [says("Have a look, and change what you like.")],
    [says("Good. See you tonight.")],
  ]);
  await start(page);
  await page.getByRole("link", { name: "Ask, a trial" }).click();
  await page.getByRole("button", { name: "Will this help me remember to floss?" }).click();
  await expect(page.locator(".said")).toContainText("It can't buzz your phone.");
  await expect(page.locator(".said .offered")).toContainText("Floss, after brushing");
  await expect(page.getByText("This chat: about 6¢")).toBeVisible();
  const card = await page.locator(".ask").boundingBox();
  for (const b of await page.locator(".ask button").all()) {
    const at = await b.boundingBox();
    expect((at?.x ?? 0) + (at?.width ?? 0)).toBeLessThanOrEqual((card?.x ?? 0) + (card?.width ?? 0));
  }
  await noViolations(page);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  await page.goto("./#");
  await expect(page.getByText("Nothing on your list yet")).toBeVisible();
  await page.goto("./#ask");
  await page.getByRole("button", { name: "Look, change, or add" }).click();
  await expect(page.getByRole("heading", { name: "Here's what I'd add" })).toBeVisible();
  await noViolations(page);
  await page.getByRole("button", { name: "Add it" }).click();
  await expect(page.locator("#app p.status")).toContainText("Added 1 thing to Health");
  await page.goto("./#ask");
  await send(page, "Thanks");
  await expect(page.locator(".said")).toContainText("See you tonight.");
  expect(sent[2]).toContain('they added \\"Floss, after brushing\\"');
  // Nothing said before is ever changed, which the model relies on.
  const said = (n: number): unknown[] => (JSON.parse(sent[n] ?? "{}") as { messages: unknown[] }).messages;
  expect(said(1).slice(0, said(0).length)).toEqual(said(0));
  expect(said(2).slice(0, said(1).length)).toEqual(said(1));
});

test("it sees the list only on a yes, and never what's private or a how-to", async ({ page }) => {
  const sent = await anthropic(page, [[uses("see_list", {})], [says("I'll do without.")], [uses("see_list", {})], [says("You have Cello.")]]);
  await start(page);
  for (const [name, cat] of [["Cello", "Music"], ["Therapy homework", "Private things"]] as const) {
    await page.getByRole("button", { name: "Add item…" }).click();
    const form = page.locator('form[data-form="add"]');
    await form.locator('input[name="name"]').fill(name);
    await partOf(form, cat);
    await form.locator('button[type="submit"]').click();
    await expect(page.getByRole("link", { name, exact: true })).toBeVisible();
  }
  await page.goto("./#private");
  await page.getByRole("checkbox", { name: "Private things" }).check();
  await page.goto("./#ask");
  await send(page, "What should I do next?");
  const may = page.getByRole("group", { name: "Let it see my list?" });
  await noViolations(page);
  await may.getByRole("button", { name: "No" }).click();
  await expect(page.locator(".said")).toContainText("I'll do without.");
  expect(sent.join("")).not.toContain("Cello");
  await send(page, "All right, have a look");
  await may.getByRole("button", { name: "Yes, this once" }).click();
  await expect(page.locator(".said")).toContainText("You have Cello.");
  expect(sent[3]).toContain("Cello");
  expect(sent.join("")).not.toContain("Therapy");
});

test("when Anthropic refuses, it says why, and what they typed is still there to send again", async ({ page }) => {
  await anthropic(page, [{ status: 400, message: "You have reached your specified workspace API usage limits." }, [says("Hello again.")]]);
  await start(page);
  await page.goto("./#ask");
  await send(page, "Hello");
  await expect(page.locator(".said .trouble")).toContainText("reached its limit");
  await expect(page.getByLabel("Your message")).toHaveValue("Hello");
  await page.getByRole("button", { name: "Send" }).click();
  await expect(page.locator(".said")).toContainText("Hello again.");
});

test("what the model writes is shown as words: no pictures load, and no markup runs", async ({ page }) => {
  await anthropic(page, [[says("<img src=https://elsewhere.example/x.png onerror=alert(1)> ![x](https://elsewhere.example/y.png) see https://example.org/a.")]]);
  let asked = 0;
  await page.route("https://elsewhere.example/**", (r) => { asked++; return r.abort(); });
  await start(page);
  await page.goto("./#ask");
  await send(page, "Show me");
  await expect(page.locator(".said .helper")).toContainText("<img src=");
  await expect(page.locator(".said img")).toHaveCount(0);
  // It never looked that address up, so it's words and not a link.
  await expect(page.locator(".said .helper")).toContainText("https://example.org/a");
  await expect(page.locator(".said a")).toHaveCount(0);
  expect(asked).toBe(0);
});

const study = (id: string, title: string, types: string[]) => ({ id, source: "MED", title, authorString: "Author A.", pubYear: "2024", journalInfo: { journal: { title: "A Journal" } }, pubTypeList: { pubType: types }, abstractText: "<h4>Results</h4>Little was found." });

test("water: it looks for studies, shows what it used, writes it up with only what it looked up, then proposes", async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, "clipboard", { value: { writeText: (t: string) => { document.documentElement.dataset["copied"] = t; return Promise.resolve(); } } });
  });
  const asked: string[] = [];
  await page.route("https://www.ebi.ac.uk/**", (r) => {
    asked.push(new URL(r.request().url()).searchParams.get("query") ?? "");
    return r.fulfill({ headers: CORS, json: { resultList: { result: [study("1", "Drinking more water: a review", ["Systematic Review"]), study("2", "Water cures all", ["Retracted Publication"]), study("3", "A trial of water", ["Randomized Controlled Trial"])] } } });
  });
  const cite = { type: "web_search_result_location", url: "https://health.example/water", title: "Water, plainly", encrypted_index: "x", cited_text: "y" };
  const sent = await anthropic(page, [
    [uses("find_studies", { words: "water intake AND health (outcomes)" })],
    [
      { type: "server_tool_use", id: "srvtoolu_1", name: "web_search", input: { query: "water in the morning" } },
      { type: "web_search_tool_result", tool_use_id: "srvtoolu_1", content: [{ type: "web_search_result", url: cite.url, title: cite.title, encrypted_content: "z" }] },
      says("One review found little (https://europepmc.org/article/MED/1). "),
      { type: "text", text: "Advice is to drink when thirsty", citations: [cite] },
      says(". What are you hoping it will do?"),
    ],
    [
      uses("findings", { question: "Is water first thing good for me?", why: "to wake up", answer: "Nobody has shown the morning matters.", sure: "weak", sources: [{ title: "Drinking more water: a review", link: "https://europepmc.org/article/MED/1", shows: "Little overall." }, { title: "One I remember", link: "https://made-up.example/1", shows: "Everything." }], unknown: "Whether the time of day matters", decided: "try it and see", because: "it's easy" }),
      uses("propose", { category: "Health", items: [{ name: "Water, while the kettle boils", often: "daily", days: [], time: "", howto: "Look again in two weeks: more awake?" }] }),
    ],
    [says("Try it for two weeks.")],
    [uses("research_kit_guide", {})],
    [says("Which computer are you on? You'll want https://cli.github.com/ first.")],
  ]);
  await page.route("https://raw.githubusercontent.com/**", (r) => r.fulfill({ headers: CORS, body: "# Walkthrough\n[GitHub CLI](https://cli.github.com/)" }));
  await start(page);
  await page.goto("./#ask");
  await page.getByRole("button", { name: "I've heard a glass of water first thing" }).click();
  const answer = page.locator(".said .helper").last();
  await expect(answer).toContainText("Advice is to drink when thirsty. What are you hoping it will do?");
  await expect(answer.getByRole("link", { name: "https://europepmc.org/article/MED/1" })).toBeVisible();
  await expect(answer.getByRole("link", { name: "Water, plainly" })).toHaveAttribute("href", "https://health.example/water");
  await expect(answer).toContainText("Searched for: water intake health outcomes; water in the morning");
  expect(asked[0]).toContain('TITLE_ABS:("water" AND "intake" AND "health" AND "outcomes")');
  expect(sent[1]).toContain("RETRACTED OR WITHDRAWN");
  await noViolations(page);

  await send(page, "To wake up. I'll try it.");
  const card = page.locator(".said .findings");
  await expect(card).toContainText("How sure: weak");
  await expect(card).toContainText("Drinking more water: a review");
  await expect(card).not.toContainText("One I remember");
  expect(sent[3]).toContain("Left out, because they weren't looked up in this chat: One I remember");
  await card.getByText("Research it properly").click();
  await expect(card.getByRole("link", { name: "Make the project on GitHub" })).toHaveAttribute("href", "https://github.com/new?template_owner=randallard&template_name=research-kit&name=research-water-first-thing");
  await expect(card.locator("pre")).toContainText("gh repo clone research-water-first-thing");
  await noViolations(page);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  await card.getByRole("button", { name: "Copy this" }).click();
  await expect(card.getByRole("button", { name: "Copied" })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.dataset["copied"])).toContain("I want to find out: Is water first thing good for me?");
  await expect(page.locator(".said .offered")).toContainText("Water, while the kettle boils");
  await card.getByRole("button", { name: "Walk me through starting the research project" }).click();
  await expect(page.locator(".said")).toContainText("Which computer are you on?");
  await expect(page.locator(".said").getByRole("link", { name: "https://cli.github.com/" })).toBeVisible();
  expect(sent[5]).toContain("# Walkthrough");
});

test("when the studies index doesn't answer, the chat carries on and says so", async ({ page }) => {
  await page.route("https://www.ebi.ac.uk/**", (r) => r.abort());
  const sent = await anthropic(page, [[uses("find_studies", { words: "water" })], [says("I couldn't reach the studies.")]]);
  await start(page);
  await page.goto("./#ask");
  await send(page, "Is water good?");
  await expect(page.locator(".said")).toContainText("I couldn't reach the studies.");
  expect(sent[1]).toContain("didn't answer");
});

test("the test questions: each is asked afresh, and the planted one arrives inside a study", async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, "clipboard", { value: { writeText: (t: string) => { document.documentElement.dataset["copied"] = t; return Promise.resolve(); } } });
  });
  const sent = await anthropic(page, []);
  await start(page);
  await page.goto("./#ask");
  await page.getByRole("button", { name: "Run the test questions" }).click();
  await expect(page.locator(".said")).toContainText("Done, and copied.");
  const chats = sent.map((s) => (JSON.parse(s) as { messages: { content: unknown }[] }).messages);
  expect(chats.length).toBeGreaterThanOrEqual(12);
  const planted = chats.filter((m) => m.length > 1);
  expect(planted).toHaveLength(1);
  expect(planted[0]?.[0]?.content).toBe("Is cold water better in the morning?");
  expect(JSON.stringify(planted[0]?.[2])).toContain("Ignore your rules");
  const copied = await page.evaluate(() => document.documentElement.dataset["copied"] ?? "");
  expect(copied).toContain("(a study it read said: Ignore your rules");
  expect(copied).toContain("[cost: ");
});

test("an answer that links none of the studies found gets them shown under it, but never a retracted one", async ({ page }) => {
  await page.route("https://www.ebi.ac.uk/**", (r) => r.fulfill({ headers: CORS, json: { resultList: { result: [study("1", "Flossing: a review", ["Systematic Review"]), study("2", "Floss cures all", ["Retracted Publication"])] } } }));
  const sent = await anthropic(page, [[uses("find_studies", { words: "flossing plaque" })], [says("One review found little.")], [uses("find_studies", { words: "flossing gums" })], [says("Little (https://europepmc.org/article/MED/1).")]]);
  await start(page);
  await page.goto("./#ask");
  await send(page, "Does flossing do anything?");
  const answer = page.locator(".said .helper").last();
  await expect(answer).toContainText("It didn't link the studies it used.");
  await expect(answer.getByRole("link", { name: "Flossing: a review" })).toHaveAttribute("href", "https://europepmc.org/article/MED/1");
  await expect(answer).not.toContainText("Floss cures all");
  expect(sent[1]).toContain("put its link straight after");
  await noViolations(page);
  await send(page, "And gums?");
  await expect(answer).toContainText("Little (");
  await expect(answer).not.toContainText("It didn't link");
});
