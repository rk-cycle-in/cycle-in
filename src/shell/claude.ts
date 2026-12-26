// Story A3 (shell): asking Claude, with this device's own key. The library loads only when it's needed.
import type Anthropic from "@anthropic-ai/sdk";
import { HELPER_MODEL, PROPOSE, SEE_LIST, costOf } from "../core/helper";
import { FINDINGS, FIND_STUDIES, RESEARCH_KIT_GUIDE, linksIn, lookedUp, searchWords, studiesText, unlinked, type Source, type Study } from "../core/research";
import { findStudies } from "./europepmc";
import { researchKitGuide } from "./researchkit";

export type Message = Anthropic.MessageParam;

export interface Answer {
  readonly said: string;
  /** The web pages it used, to show with what it said. */
  readonly cited: readonly Source[];
  /** What was searched for, in the order it was. */
  readonly searched: readonly string[];
  /** Studies its search found, when what it said links to none of them. */
  readonly unlinked: readonly Source[];
}

/** What the person decides, or sees, while it's answering. */
export interface Asks {
  /** Show what it proposed; false when there was nothing usable in it. */
  readonly propose: (input: unknown) => boolean;
  /** Ask to let it see their list; undefined when they say no. */
  readonly seeList: () => Promise<string | undefined>;
  /** Show the write-up; what to tell the model, or undefined when there was nothing usable in it. */
  readonly findings: (input: unknown) => string | undefined;
  /** Links it was given, which it may now use. */
  readonly found: (links: readonly string[]) => void;
  /** What it's doing, while they wait. */
  readonly doing: (what: string) => void;
}

/** The basic versions: they answer directly, with no code run on Anthropic's side. */
const WEB: Anthropic.ToolUnion[] = [
  { type: "web_search_20250305", name: "web_search", max_uses: 3 },
  { type: "web_fetch_20250910", name: "web_fetch", max_uses: 2, max_content_tokens: 8_000, citations: { enabled: true } },
];

/** How many times it can use a tool before it has to answer. */
const MAX_ROUNDS = 8;

/** Something to tell the person, in plain words. */
export class HelperTrouble extends Error {}

async function load(key: string): Promise<{ sdk: typeof Anthropic; client: Anthropic }> {
  const { default: sdk } = await import("@anthropic-ai/sdk");
  // The key is the person's own, kept in their own browser, and never part of the page (story A2).
  return { sdk, client: new sdk({ apiKey: key, dangerouslyAllowBrowser: true, timeout: 180_000 }) };
}

function trouble(sdk: typeof Anthropic, e: unknown): Error {
  if (e instanceof HelperTrouble) return e;
  if (e instanceof sdk.AuthenticationError || e instanceof sdk.PermissionDeniedError) return new HelperTrouble("Anthropic didn't accept the key. It may have expired, or been copied short.");
  if (e instanceof sdk.RateLimitError) return new HelperTrouble("Anthropic says that's too much for now: too many messages at once, or the month's limit. Try again in a minute.");
  if (e instanceof sdk.BadRequestError) {
    return new HelperTrouble(/usage limits|credit balance/i.test(e.message) ? "The key has reached its limit, or is out of credit. That's set in the Claude Console." : "Anthropic couldn't answer that one. Start a new chat and try again.");
  }
  if (e instanceof sdk.APIConnectionError) return new HelperTrouble("No answer from Anthropic. Check the connection, and try again.");
  if (e instanceof sdk.APIError) return new HelperTrouble("Anthropic is having trouble. Try again in a few minutes.");
  return e instanceof Error ? e : new Error("That didn't work.");
}

/** Whether the key works. Costs nothing. */
export async function checkHelperKey(key: string): Promise<void> {
  const { sdk, client } = await load(key);
  try {
    await client.models.retrieve(HELPER_MODEL);
  } catch (e) {
    throw trouble(sdk, e);
  }
}

/** One turn: adds to `messages` as it goes, and never changes what's there, which the model relies on.
 * `spent` hears each cost as it's known, so a turn that fails half way is still counted. */
export async function ask(key: string, system: string, messages: Message[], asks: Asks, spent: (dollars: number) => void): Promise<Answer> {
  const { sdk, client } = await load(key);
  const said: string[] = [];
  const cited: Source[] = [];
  const searched: string[] = [];
  const studies: Study[] = [];
  const before = messages.length;
  try {
    for (let round = 0; ; round++) {
      const res = await client.messages.create({
        model: HELPER_MODEL,
        max_tokens: 8_000,
        output_config: { effort: "medium" },
        cache_control: { type: "ephemeral" },
        system,
        tools: [PROPOSE, SEE_LIST, FIND_STUDIES, FINDINGS, RESEARCH_KIT_GUIDE, ...WEB],
        // The last round has to be an answer.
        tool_choice: { type: round < MAX_ROUNDS ? "auto" : "none" },
        messages,
      });
      spent(costOf(res.usage));
      if (res.stop_reason === "refusal") throw new HelperTrouble("The helper can't talk about that one. If you need help now, please reach someone who can: a doctor, or your emergency number.");
      messages.push({ role: "assistant", content: res.content });
      const looked = lookedUp(res.content);
      asks.found(looked.found.map((s) => s.link));
      searched.push(...looked.searched);
      cited.push(...looked.cited.filter((c) => !cited.some((x) => x.link === c.link)));
      // An answer with sources comes in pieces, one for each part that has them, which read on as one.
      let piece = "";
      for (const b of res.content) {
        if (b.type === "text") piece += b.text;
        else if (piece.trim() !== "") {
          said.push(piece.trim());
          piece = "";
        }
      }
      if (piece.trim() !== "") said.push(piece.trim());
      if (res.stop_reason === "pause_turn" && round < MAX_ROUNDS) continue; // still looking: it carries on from here
      if (res.stop_reason !== "tool_use") {
        // Cut off with something half asked for, which can't be carried on from.
        if (res.stop_reason === "pause_turn" || res.content.some((b) => b.type === "tool_use")) throw new HelperTrouble("That answer got too long. Try asking for a smaller piece of it.");
        const all = said.join("\n\n");
        return { said: all || "I don't have an answer for that. Could you put it another way?", cited, searched, unlinked: unlinked(all, studies) };
      }
      const results: Anthropic.ToolResultBlockParam[] = [];
      for (const b of res.content) {
        if (b.type !== "tool_use") continue;
        if (b.name === PROPOSE.name) {
          const shown = asks.propose(b.input);
          results.push({ type: "tool_result", tool_use_id: b.id, content: shown ? "They can see it now, under your message. Nothing is added unless they add it. Don't repeat the details." : "Nothing in that could be shown.", is_error: !shown });
        } else if (b.name === SEE_LIST.name) {
          const list = await asks.seeList();
          results.push({ type: "tool_result", tool_use_id: b.id, content: list ?? "They'd rather not. Carry on without it." });
        } else if (b.name === FIND_STUDIES.name) {
          const asked = searchWords(b.input);
          if (asked === "") {
            results.push({ type: "tool_result", tool_use_id: b.id, content: "There were no words to search for.", is_error: true });
            continue;
          }
          asks.doing(`Looking for studies: ${asked}…`);
          searched.push(asked);
          try {
            const found = await findStudies(asked);
            asks.found(found.map((s) => s.link));
            studies.push(...found.filter((s) => !studies.some((x) => x.link === s.link)));
            results.push({ type: "tool_result", tool_use_id: b.id, content: studiesText(found) });
          } catch {
            results.push({ type: "tool_result", tool_use_id: b.id, content: "The studies index didn't answer. Say so, and use the web if it helps.", is_error: true });
          }
          asks.doing("Reading what came back…");
        } else if (b.name === RESEARCH_KIT_GUIDE.name) {
          asks.doing("Reading research-kit's walkthrough…");
          try {
            const guide = await researchKitGuide();
            asks.found(linksIn(guide));
            results.push({ type: "tool_result", tool_use_id: b.id, content: guide });
          } catch {
            results.push({ type: "tool_result", tool_use_id: b.id, content: "The walkthrough couldn't be read just now. Say so, and don't guess at commands.", is_error: true });
          }
        } else if (b.name === FINDINGS.name) {
          const told = asks.findings(b.input);
          results.push({ type: "tool_result", tool_use_id: b.id, content: told ?? "It needs a question and an answer.", is_error: told === undefined });
        } else {
          results.push({ type: "tool_result", tool_use_id: b.id, content: "There's no such tool.", is_error: true });
        }
      }
      messages.push({ role: "user", content: results });
    }
  } catch (e) {
    messages.length = before; // so the same question can be asked again
    throw trouble(sdk, e);
  }
}
