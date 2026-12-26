// Story A3 (shell): asking Claude, with this device's own key. The library loads only when it's needed.
import type Anthropic from "@anthropic-ai/sdk";
import { HELPER_MODEL, MAX_ROUNDS, MAX_WRITTEN, PROPOSE, SEE_LIST, costOf } from "../core/helper";
import { FINDINGS, FIND_STUDIES, RESEARCH_KIT_GUIDE, lookedUp, unlinked, type Source } from "../core/research";
import { HelperTrouble, NO_ANSWER, REFUSED, TOO_LONG, answerAll, type Answer, type Asks, type Looking } from "./helpertools";

export type Message = Anthropic.MessageParam;

/** The basic versions: they answer directly, with no code run on Anthropic's side. */
const WEB: Anthropic.ToolUnion[] = [
  { type: "web_search_20250305", name: "web_search", max_uses: 3 },
  { type: "web_fetch_20250910", name: "web_fetch", max_uses: 2, max_content_tokens: 8_000, citations: { enabled: true } },
];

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
  const looking: Looking = { searched: [], studies: [] };
  const before = messages.length;
  try {
    for (let round = 0; ; round++) {
      const res = await client.messages.create({
        model: HELPER_MODEL,
        max_tokens: MAX_WRITTEN,
        output_config: { effort: "medium" },
        cache_control: { type: "ephemeral" },
        system,
        tools: [PROPOSE, SEE_LIST, FIND_STUDIES, FINDINGS, RESEARCH_KIT_GUIDE, ...WEB],
        // The last round has to be an answer.
        tool_choice: { type: round < MAX_ROUNDS ? "auto" : "none" },
        messages,
      });
      spent(costOf(res.usage));
      if (res.stop_reason === "refusal") throw new HelperTrouble(REFUSED);
      messages.push({ role: "assistant", content: res.content });
      const looked = lookedUp(res.content);
      asks.found(looked.found.map((s) => s.link));
      looking.searched.push(...looked.searched);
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
        if (res.stop_reason === "pause_turn" || res.content.some((b) => b.type === "tool_use")) throw new HelperTrouble(TOO_LONG);
        const all = said.join("\n\n");
        return { said: all || NO_ANSWER, cited, searched: looking.searched, unlinked: unlinked(all, looking.studies) };
      }
      const answered = await answerAll(res.content.flatMap((b) => (b.type === "tool_use" ? [b] : [])), asks, looking);
      const results = answered.map((r): Anthropic.ToolResultBlockParam => ({ type: "tool_result", tool_use_id: r.id, content: r.text, is_error: r.failed }));
      messages.push({ role: "user", content: results });
    }
  } catch (e) {
    messages.length = before; // so the same question can be asked again
    throw trouble(sdk, e);
  }
}
