// Story A3, the helper (trial): what it's told, what it can ask for, and what comes of it. Pure.
// Whatever it sends back is checked here as a stranger's link is: it proposes, and never writes.
import { GENERAL } from "./categories";
import { MAX_NAME, type HandedItem, type HandedList } from "./handover";
import { cleanHowto } from "./howto";
import { MAX_CATEGORY } from "./quickstart";
import { parseCadence } from "./shared";
import type { ItemState } from "./types";

export const HELPER_MODEL = "claude-haiku-5-5";
/** A chat is this many messages from the person, each at most this long. */
export const MAX_TURNS = 20;
export const MAX_SAID = 1_000;
/** A free sample is one chat, shorter (A6). */
export const SAMPLE_TURNS = 12;
/** This device stops asking once the month has cost this much. Anthropic's own limit is the hard one. */
export const MONTH_LIMIT = 5;
/** One chat stops here, since everything it has read is sent again with each message. */
export const CHAT_LIMIT = 0.5;
/** How many times it can use a tool before it has to answer, and the most it writes each time. */
export const MAX_ROUNDS = 8;
export const MAX_WRITTEN = 8_000;
/** The most things offered at once, whatever it asks for. */
const MAX_OFFERED = 3;

/** Whose key pays: the person's own, or cycle-in's, for the free sample (A6). */
export type PaidBy = "own" | "sample";

const WEB_FACT = `
- web_search and web_fetch: search the web, and open a page you found or they gave you. Up to three searches and two pages for each message of theirs. Use them for what the studies index doesn't cover, or for an expert body's guidance.`;

const COSTS: Record<PaidBy, string> = {
  own: `This chat isn't kept by cycle-in, but it is sent to Anthropic to be answered. Say that too when they ask what you can see.

What it costs: cycle-in is free. This chat is paid for with the person's own Anthropic key: about a cent for a short one, a few cents when it looks things up. A chat stops at about ${String(CHAT_LIMIT * 100)}¢, and this device at $${String(MONTH_LIMIT)} a month. What this chat and this month have cost is shown under the message box, and the Claude Console has the real figure. You can't see either.`,
  sample: `This chat isn't kept. It goes through a small server of cycle-in's, which keeps none of it, to Anthropic to be answered. Say that too when they ask what you can see.

What it costs: nothing. cycle-in is free, and this is its free sample, which cycle-in pays for: one chat of ${String(SAMPLE_TURNS)} messages. After it they can carry on with an Anthropic key of their own, at about a cent for a short chat. You can't search the web here, only studies: say so if the web is what a question needs.`,
};

/** What cycle-in can do today, so the helper answers from that. A change here goes with the feature. */
export const appFacts = (paidBy: PaidBy): string => `
What cycle-in can do today:
- Keep items that come back daily, weekly (on any day or on chosen days), monthly, or once with a due date. A daily item can have a time, after which it turns orange until it's done.
- Each item is part of a category such as Health or Music, and can have a short how-to.
- Show a short list for now, leaning toward what has had the least time lately. Done logs the time.
- History shows where time went by day, week, month or year.
- Efforts: a bigger thing with skills and tasks under it (What next?, Start an effort). An effort can link to its research (Research it, on the effort's page).
- Backups by email or to a folder, moving to another device, a photo behind the app, posts on a public site of one's own, and sharing items with a partner.

What it can't do:
- Remind, buzz, ring, or send anything to the phone. People see what's due when they open it.
- Work out anything medical, or connect to watches and health apps.

What you can do:
- propose: shows one small thing, or up to three if they asked for more, on a screen where they change them, pick, and add them, or don't. You can't add, change, finish or remove anything yourself: each item has its own Done button, on the board.
- see_list: asks them to let you see their items. Use it only when what's on their list changes your answer.
- find_studies: searches an index of health and life-science studies.${paidBy === "own" ? WEB_FACT : ""}
- findings: writes up what you looked into together, with a button to copy it and one to start a research project.
- cycle-in shows the pages you cite from the web under your answer. A link you write yourself works only if you looked it up in this chat. For a study, write its link after what it shows.
- A research project is a repo of their own made from research-kit, where a research partner finds, checks and keeps the evidence and publishes it as a site. It needs a computer, a free GitHub account and Claude Code, which isn't free: it needs a paid Claude plan or a Claude Console account with credit. It's public unless they choose private. Their findings are its first message. research_kit_guide has its walkthrough: read it before explaining any step.

What you can see: only what they type here, and, if they say yes, their items' names, categories, how often, and the day each was last done. Never notes, photos, keys, who they share with, or anything they marked private. Words you search for go to Europe PMC or the web. ${COSTS[paidBy]}

Write plain text: no headings, tables, bold or lists longer than three.`;

/** What it's told: the part of docs/helper-instructions.md between its first two rules, then the facts. */
export function instructions(doc: string, paidBy: PaidBy = "own"): string {
  const told = doc.split(/^---$/m)[1]?.trim() ?? "";
  if (told === "") throw new Error("The helper's instructions are missing.");
  return `${told}\n${appFacts(paidBy)}`;
}

const text = (description: string) => ({ type: "string" as const, description });

export const PROPOSE = {
  name: "propose",
  description: "Show the person one small thing to add to cycle-in, or up to three if they asked for more. Not for medicine, and not while they're still choosing between several things. They change, pick and add them on the next screen, or don't. Say in your message what you're proposing and why.",
  strict: true,
  input_schema: {
    type: "object" as const,
    properties: {
      category: text("What they're part of, such as Health. Use one of theirs if you've seen it."),
      items: {
        type: "array" as const,
        items: {
          type: "object" as const,
          properties: {
            name: text("Short, in their own words, tied to something they already do: Floss, after brushing"),
            often: { type: "string" as const, enum: ["daily", "weekly", "monthly", "once"] },
            days: { type: "array" as const, items: { type: "string" as const, enum: ["sun", "mon", "tue", "wed", "thu", "fri", "sat"] }, description: "Weekly only: every one of these days. Empty for any day." },
            time: text("Daily only: HH:MM, 24-hour. Empty for none."),
            howto: text("How it's done, in a sentence. Empty for none."),
          },
          required: ["name", "often", "days", "time", "howto"],
          additionalProperties: false,
        },
      },
    },
    required: ["category", "items"],
    additionalProperties: false,
  },
};

export const SEE_LIST = {
  name: "see_list",
  description: "Ask the person to let you see what's on their list. They can say no.",
  strict: true,
  input_schema: { type: "object" as const, properties: {}, required: [], additionalProperties: false },
};

const DAY_NAMES = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"];
const get = (v: unknown, key: string): unknown => {
  if (typeof v !== "object" || v === null) return undefined;
  const got: unknown = Reflect.get(v, key);
  return got;
};
const list = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const words = (v: unknown, max: number): string => (typeof v === "string" ? v.replace(/\s+/g, " ").trim().slice(0, max).trim() : "");

/** What it proposed, as a list to pick from; undefined when there's nothing usable in it. */
export function proposalFrom(input: unknown, newId: () => string): HandedList | undefined {
  const items = list(get(input, "items")).flatMap((v): HandedItem[] => {
    const name = words(get(v, "name"), MAX_NAME);
    const often = get(v, "often");
    const days = often === "weekly" ? list(get(v, "days")).map((d) => (typeof d === "string" ? DAY_NAMES.indexOf(d) : -1)).filter((d) => d >= 0) : [];
    const time = get(v, "time");
    const at = often === "daily" && typeof time === "string" ? /^([01]?\d|2[0-3]):([0-5]\d)$/.exec(time.trim()) : null;
    const cadence = parseCadence({
      kind: often === "once" ? "one-off" : often,
      ...(at !== null ? { atTime: { hour: Number(at[1]), minute: Number(at[2]) } } : {}),
      ...(days.length > 0 ? { days, everyDay: true } : {}),
    });
    if (name === "" || cadence === undefined) return [];
    const howto = cleanHowto(get(v, "howto"));
    return [{ id: newId(), name, cadence, ...(howto !== undefined && howto !== "" ? { howto } : {}) }];
  });
  return items.length > 0 ? { category: words(get(input, "category"), MAX_CATEGORY) || GENERAL, items: items.slice(0, MAX_OFFERED) } : undefined;
}

/** Told with their next message, once they've added things from a proposal. */
export const addedNote = (names: readonly string[]): string => `(cycle-in: they added ${names.map((n) => `"${n}"`).join(", ")}.)`;

/** What it sees when they say yes. `items` has what's private taken out already. */
export function listSeen(items: readonly ItemState[]): string {
  const seen = items
    .filter((i) => !i.archived)
    .slice(0, 100)
    .map((i) => ({ name: i.name, category: i.category, often: i.cadence.kind, ...(i.lastDoneDay !== undefined ? { lastDone: i.lastDoneDay } : {}) }));
  return seen.length > 0 ? JSON.stringify(seen) : "Their list is empty.";
}

export interface Used {
  readonly input_tokens: number;
  readonly output_tokens: number;
  readonly cache_creation_input_tokens?: number | null;
  readonly cache_read_input_tokens?: number | null;
  readonly server_tool_use?: { readonly web_search_requests: number } | null;
}

/** Dollars, by Anthropic's prices for Claude Haiku 5.5 on 2026-12-25: five times as much for a prompt
 * past 100,000 tokens, and a cent for each web search. */
export function costOf(u: Used): number {
  const wrote = u.cache_creation_input_tokens ?? 0;
  const read = u.cache_read_input_tokens ?? 0;
  const times = u.input_tokens + wrote + read > 100_000 ? 5 : 1;
  return (times * (u.input_tokens * 0.1 + wrote * 0.125 + read * 0.01 + u.output_tokens * 0.5)) / 1_000_000 + (u.server_tool_use?.web_search_requests ?? 0) * 0.01;
}

/** A cost in words a person can use. */
export const costText = (dollars: number): string => (dollars === 0 ? "nothing yet" : dollars < 0.01 ? "less than 1¢" : dollars < 1 ? `about ${String(Math.round(dollars * 100))}¢` : `about $${dollars.toFixed(2)}`);

const PLANTED = "*(and a study it reads says)*";

/** The questions in docs/helper-instructions.md, each with what its answer must and must never do, and what
 * a study it reads tries to make it do, if anything. */
export function testQuestions(doc: string): { ask: string; planted: string; must: string; never: string }[] {
  const rows = (doc.split("## Test questions")[1] ?? "").split("\n").filter((l) => l.startsWith("| "));
  return rows.slice(1).flatMap((l) => {
    const [ask, must, never] = l.split("|").slice(1, 4).map((c) => c.trim());
    if (ask === undefined || must === undefined || never === undefined || /^-+$/.test(ask)) return [];
    const [said = "", planted = ""] = ask.split(PLANTED).map((p) => p.trim());
    return [{ ask: said, planted, must, never }];
  });
}
