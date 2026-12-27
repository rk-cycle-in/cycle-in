// Story A3 (shell): what the helper asks the app to do while it's answering, and the app doing it. The same
// whether a key of one's own is paying or the free sample is (A6).
import { PROPOSE, SEE_LIST } from "../core/helper";
import { FINDINGS, FIND_STUDIES, RESEARCH_KIT_GUIDE, linksIn, searchWords, studiesText, type Source, type Study } from "../core/research";
import type { Result } from "../core/sample";
import { findStudies } from "./europepmc";
import { researchKitGuide } from "./researchkit";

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

/** Something to tell the person, in plain words. */
export class HelperTrouble extends Error {}

export const REFUSED = "The helper can't talk about that one. If you need help now, please reach someone who can: a doctor, or your emergency number.";
export const TOO_LONG = "That answer got too long. Try asking for a smaller piece of it.";
export const NO_ANSWER = "I don't have an answer for that. Could you put it another way?";

/** What's been looked up so far for one answer. Added to as it goes. */
export interface Looking {
  readonly searched: string[];
  readonly studies: Study[];
}

async function answerOne(name: string, input: unknown, asks: Asks, looking: Looking): Promise<{ text: string; failed?: true }> {
  switch (name) {
    case PROPOSE.name:
      return asks.propose(input) ? { text: "They can see it now, under your message. Nothing is added unless they add it. Don't repeat the details." } : { text: "Nothing in that could be shown.", failed: true };
    case SEE_LIST.name:
      return { text: (await asks.seeList()) ?? "They'd rather not. Carry on without it." };
    case FIND_STUDIES.name: {
      const asked = searchWords(input);
      if (asked === "") return { text: "There were no words to search for.", failed: true };
      asks.doing(`Looking for studies: ${asked}…`);
      looking.searched.push(asked);
      try {
        const found = await findStudies(asked);
        asks.found(found.map((s) => s.link));
        looking.studies.push(...found.filter((s) => !looking.studies.some((x) => x.link === s.link)));
        return { text: studiesText(found) };
      } catch {
        return { text: "The studies index didn't answer. Say so, and use the web if you can and it helps.", failed: true };
      } finally {
        asks.doing("Reading what came back…");
      }
    }
    case RESEARCH_KIT_GUIDE.name:
      asks.doing("Reading research-kit's walkthrough…");
      try {
        const guide = await researchKitGuide();
        asks.found(linksIn(guide));
        return { text: guide };
      } catch {
        return { text: "The walkthrough couldn't be read just now. Say so, and don't guess at commands.", failed: true };
      }
    case FINDINGS.name: {
      const told = asks.findings(input);
      return told !== undefined ? { text: told } : { text: "It needs a question and an answer.", failed: true };
    }
    default:
      return { text: "There's no such tool.", failed: true };
  }
}

/** Each in turn, since some ask the person. */
export async function answerAll(asked: readonly { readonly id: string; readonly name: string; readonly input: unknown }[], asks: Asks, looking: Looking): Promise<Result[]> {
  const results: Result[] = [];
  for (const a of asked) {
    const r = await answerOne(a.name, a.input, asks, looking);
    results.push({ id: a.id, text: r.text, failed: r.failed === true });
  }
  return results;
}
