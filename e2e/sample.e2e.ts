/// <reference types="node" />
// Story A6, the free sample, from the first screen to the last message. The server is the real one
// (server/), run here with its counts in memory. Only Claude is a stand-in.
import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";
import type { Page } from "@playwright/test";
import { MONTH_NANO } from "../src/core/sample";
import { countIn, type Storage } from "../server/counter";
import { DEFAULT_CONFIG } from "../src/core/config";
import { handle } from "../server/handler";

type Block = { type: "text"; text: string } | { type: "tool_use"; id: string; name: string; input: unknown };
const says = (text: string): Block => ({ type: "text", text });
const uses = (name: string, input: unknown): Block => ({ type: "tool_use", id: `toolu_${name}`, name, input });
const CORS = { "access-control-allow-origin": "*" };

/** The server at the address the build has, and what it sent Claude and kept. */
async function server(page: Page, script: Block[][], origin: string) {
  const kept = new Map<string, unknown>();
  const storage: Storage = { get: (k) => Promise.resolve(kept.get(k)), put: (k, v) => Promise.resolve(void kept.set(k, v)) };
  const sent: string[] = [];
  const log: string[] = [];
  globalThis.fetch = async (url, init) => {
    sent.push(await new Request(url, init).text());
    const content = script.shift() ?? [says("Go on.")];
    return Response.json({ id: "msg_1", type: "message", role: "assistant", model: "claude-haiku-5-5", content, stop_reason: content.some((b) => b.type === "tool_use") ? "tool_use" : "end_turn", stop_sequence: null, usage: { input_tokens: 5_000, output_tokens: 300 } });
  };
  const setup = { apiKey: "not-a-real-key", sealKey: "obviously-fake-seal-key-for-tests-only", origins: [origin], system: "Test.", count: (what: unknown) => countIn(storage, what, Date.now()) };
  await page.route(`${DEFAULT_CONFIG.sampleUrl}/**`, async (route) => {
    const r = route.request();
    const body = r.postData();
    const res = await handle(new Request(r.url(), { method: r.method(), headers: { ...(await r.allHeaders()), origin, "cf-connecting-ip": "203.0.113.7" }, ...(body !== null ? { body } : {}) }), setup, { now: Date.now, newId: () => crypto.randomUUID(), log: (l) => log.push(l) });
    await route.fulfill({ status: res.status, headers: Object.fromEntries(res.headers), body: await res.text() });
  });
  return { kept, sent, log };
}
const real = globalThis.fetch;
test.afterEach(() => { globalThis.fetch = real; });

async function start(page: Page): Promise<void> {
  await page.addInitScript(() => { localStorage.setItem("cycle-in.quickstart-seen", "e2e"); });
  await page.goto("./#ask");
}
const send = async (page: Page, text: string): Promise<void> => {
  await page.getByLabel("Your message").fill(text);
  await page.getByRole("button", { name: "Send" }).click();
};
async function sound(page: Page): Promise<void> {
  const { violations } = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"]).analyze();
  expect(violations.map((v) => `${v.id}: ${v.help}`)).toEqual([]);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
}
const origin = (url: string | undefined): string => new URL(url ?? "").origin;

test("the free sample: says where words go first, looks something up, proposes, and hears what was added", async ({ page, baseURL }) => {
  await page.route("https://www.ebi.ac.uk/**", (r) => r.fulfill({ headers: CORS, json: { resultList: { result: [{ id: "1", source: "MED", title: "Flossing: a review", authorString: "A.", pubYear: "2024", journalInfo: { journal: { title: "J" } }, pubTypeList: { pubType: ["Systematic Review"] }, abstractText: "Little." }] } } }));
  const s = await server(page, [[says("Let me look."), uses("find_studies", { words: "flossing" })], [says("Little (https://europepmc.org/article/MED/1).")], [uses("propose", { category: "Health", items: [{ name: "Floss, after brushing", often: "daily", days: [], time: "", howto: "" }] })], [says("Have a look.")], [says("Good.")]], origin(baseURL));
  await start(page);
  await expect(page.getByText("12 free messages, no account needed")).toBeVisible();
  // Where the words go is said above anything that sends them.
  const route = await page.locator(".route").boundingBox();
  const first = await page.locator(".ask-ideas button").first().boundingBox();
  expect((route?.y ?? 9_999) + (route?.height ?? 0)).toBeLessThan(first?.y ?? 0);
  await expect(page.locator(".route .keeps-none")).toContainText("keeps none of it");
  await sound(page);
  expect(s.sent).toHaveLength(0);
  await send(page, "Does flossing work?");
  const said = page.locator(".said");
  await expect(said).toContainText("Little (");
  await expect(said.getByRole("link", { name: "https://europepmc.org/article/MED/1" })).toBeVisible();
  await expect(page.getByText("11 free messages left")).toBeVisible();
  await expect(page.getByRole("button", { name: "Run the test questions" })).toHaveCount(0);
  await sound(page);
  await send(page, "I'll try it");
  await page.getByRole("button", { name: "Look, change, or add" }).click();
  await page.getByRole("button", { name: "Add it" }).click();
  await page.goto("./#ask");
  await send(page, "Thanks");
  await expect(said).toContainText("Good.");
  expect(s.sent.at(-1)).toContain('they added \\"Floss, after brushing\\"');
  expect(JSON.stringify([...s.kept]) + s.log.join("")).not.toMatch(/floss|203\.0/i);
  // Another chat has what's left, not another twelve.
  await page.getByRole("button", { name: "New chat" }).click();
  await expect(page.getByText("9 free messages left")).toBeVisible();
  await send(page, "Hello again");
  await expect(said).toContainText("Go on.");
  expect(s.sent.at(-1)).not.toContain("flossing");
});

test("the last message ends the sample, here and after a reload, and a key of one's own is the way on", async ({ page, baseURL }) => {
  await page.addInitScript(() => { if (localStorage.getItem("cycle-in.sample-used") === null) localStorage.setItem("cycle-in.sample-used", "11"); });
  await server(page, [], origin(baseURL));
  await start(page);
  await expect(page.getByText("1 free message left")).toBeVisible();
  await send(page, "One more thing");
  await expect(page.getByText("That was your last free message.")).toBeVisible();
  await expect(page.locator(".said")).toContainText("Go on.");
  await expect(page.getByLabel("Your message")).toHaveCount(0);
  await sound(page);
  await expect(page.getByLabel("Your key")).toBeVisible();
  await page.reload();
  await expect(page.getByText("You've used the free sample on this device.")).toBeVisible();
  await expect(page.getByLabel("Your message")).toHaveCount(0);
});

test("when the month's money runs out half way, it says so, and what they typed is still there", async ({ page, baseURL }) => {
  const s = await server(page, [], origin(baseURL));
  await start(page);
  await send(page, "First");
  await expect(page.locator(".said")).toContainText("Go on.");
  const now = new Date().toISOString();
  s.kept.set("counts", { month: now.slice(0, 7), spent: MONTH_NANO, day: now.slice(0, 10), asked: {} });
  await send(page, "Something I thought about for a while");
  await expect(page.locator(".said .trouble")).toContainText("used up until next month");
  await expect(page.locator(".said")).toContainText("Something I thought about for a while");
  await sound(page);
  expect(s.sent).toHaveLength(1);
  await expect(page.getByRole("button", { name: "New chat" })).toHaveCount(0);
  // Someone new is told, and offered a key.
  await page.reload();
  await expect(page.getByText("The free sample is used up or closed for now.")).toBeVisible();
  await expect(page.getByLabel("Your key")).toBeVisible();
  await expect(page.getByLabel("Your message")).toHaveCount(0);
});

test("with no server to be found, there's only a key to use, and no fuss", async ({ page }) => {
  await page.route(`${DEFAULT_CONFIG.sampleUrl}/**`, (r) => r.abort());
  await start(page);
  await expect(page.getByRole("heading", { name: "Use a key of your own" })).toBeVisible();
  await expect(page.getByLabel("Your message")).toHaveCount(0);
  await expect(page.getByText("Seeing whether")).toHaveCount(0);
  await expect(page.getByText("free sample")).toHaveCount(0);
  await sound(page);
});

test("a key of one's own can be given while the sample is open, and a bad one says so there", async ({ page, baseURL }) => {
  await server(page, [], origin(baseURL));
  await page.route("https://api.anthropic.com/**", (r) => r.fulfill({ status: r.request().method() === "OPTIONS" ? 204 : 401, headers: { ...CORS, "access-control-allow-headers": "*" }, json: { type: "error", error: { type: "authentication_error", message: "no" } } }));
  await start(page);
  await page.getByText("Use a key of your own").click();
  await page.getByLabel("Your key").fill("sk-ant-bad");
  await page.getByRole("button", { name: "Save the key" }).click();
  await expect(page.getByRole("alert")).toContainText("didn't accept the key");
  await expect(page.getByLabel("Your key")).toBeFocused();
  await sound(page);
});
