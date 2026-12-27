// Story A3, the helper (trial): the Ask page. It draws and looks after itself; the chat is kept only
// while cycle-in is open.
import doc from "../../docs/helper-instructions.md?raw";
import { DEFAULT_CONFIG } from "../core/config";
import type { HandedList } from "../core/handover";
import { CHAT_LIMIT, MAX_SAID, MAX_TURNS, MONTH_LIMIT, SAMPLE_TURNS, addedNote, costText, instructions, listSeen, proposalFrom, testQuestions } from "../core/helper";
import { FIND_STUDIES, findingsFrom, findingsText, linkOf, linksIn, plantedStudies, researchProjectName, researchProjectUrl, type Findings, type Source } from "../core/research";
import { sampleLeft, type Sealed } from "../core/sample";
import type { ItemState } from "../core/types";
import { ask, checkHelperKey, type Message } from "../shell/claude";
import { HelperTrouble, type Answer, type Asks } from "../shell/helpertools";
import { SampleTrouble, askSample, sampleOpen } from "../shell/sample";
import { newId } from "../shell/ids";
import { copyText } from "../shell/share";
import { esc, oftenText } from "./format";

const KEY = "cycle-in.helper-key";
const SPENT = "cycle-in.helper-spent";
/** How many of the free sample's messages this device has sent (A6). */
const SAMPLED = "cycle-in.sample-used";

export interface AskPage {
  /** Everything on the list that isn't private, read when it's asked for. */
  readonly items: () => readonly ItemState[];
  /** Opens a proposal on the pick-and-change screen (A1). */
  readonly open: (list: HandedList) => void;
}

type Line = { readonly who: "me"; readonly text: string } | { readonly who: "helper"; readonly text: string; readonly cited?: readonly Source[]; readonly searched?: readonly string[]; readonly unlinked?: readonly Source[] } | { readonly who: "findings"; readonly findings: Findings; readonly day: string } | { readonly who: "offer"; readonly list: HandedList } | { readonly who: "trouble"; readonly text: string };

/** The studies its instructions name, which it may link to without looking them up again. */
const linksGiven = (): Set<string> => new Set(linksIn(instructions(doc)));

const chat: { lines: Line[]; messages: Message[]; turns: number; cost: number; busy: boolean; draft: string; added: readonly string[]; doing: string; seen: Set<string>; copied: number; seeList?: (yes: boolean) => void } = {
  lines: [], messages: [], turns: 0, cost: 0, busy: false, draft: "", added: [], doing: "", seen: linksGiven(), copied: -1,
};
/** The free sample: whether it's open, once that's known, and the chat so far, which the server sealed. */
const sample: { open?: "open" | "closed" | "none"; checking: boolean; chat?: Sealed } = { checking: false };
let at: { root: HTMLElement; page: AskPage } | undefined;

const read = (k: string): string => {
  try {
    return localStorage.getItem(k) ?? "";
  } catch {
    return "";
  }
};
const write = (k: string, v: string): void => {
  try {
    if (v === "") localStorage.removeItem(k);
    else localStorage.setItem(k, v);
  } catch {
    // Storage refused: it lasts till the page closes.
  }
};
const month = (): string => new Date().toISOString().slice(0, 7);
function spentThisMonth(): number {
  const [m, d] = read(SPENT).split(" ");
  const n = Number(d);
  return m === month() && Number.isFinite(n) ? n : 0;
}
const spend = (dollars: number): void => {
  chat.cost += dollars;
  write(SPENT, `${month()} ${String(spentThisMonth() + dollars)}`);
};

/** Called when things from a proposal were added, so the helper hears of it with the next message. */
export function helperAdded(names: readonly string[]): void {
  chat.added = names;
}

/** Words as they were said. A web address is shown whole, and is a link only if it was looked up in this
 * chat: one it made up, or was talked into, stays as words. */
const saidHtml = (t: string): string =>
  t.split(/\n{2,}/).map((p) => `<p>${esc(p).replace(/\n/g, "<br />").replace(/https:\/\/[^\s<>"&]+[^\s<>"&.,;:!?)]/g, (u) => (chat.seen.has(linkOf(u) ?? "") ? `<a href="${u}" target="_blank" rel="noopener noreferrer">${u}</a>` : u))}</p>`).join("");

const sourceHtml = (s: Source): string => `<a href="${esc(s.link)}" target="_blank" rel="noopener noreferrer">${esc(s.title)}</a> <small>${esc(new URL(s.link).hostname)}</small>`;

const findingsHtml = (f: Findings, day: string, i: number): string => `<li class="findings"><h3>What we found</h3>
  <p><b>${esc(f.question)}</b></p><p>${esc(f.answer)}</p><p>How sure: <b>${f.sure}</b>.${f.unknown !== "" ? ` Still not known: ${esc(f.unknown)}` : ""}</p>
  ${f.sources.length > 0 ? `<ul>${f.sources.map((s) => `<li>${sourceHtml(s)}<br />${esc(s.shows)}</li>`).join("")}</ul>` : "<p>No sources were found.</p>"}
  <p>You decided: <b>${f.decided}</b>${f.because !== "" ? `, because ${esc(f.because)}` : ""}.</p>
  <p class="form-actions"><button class="do primary" data-ask="copy" data-n="${String(i)}">${chat.copied === i ? "Copied" : "Copy this"}</button></p>
  <details><summary>Research it properly</summary><p>A quick look on ${esc(day)} isn't research. A project of its own checks each source and keeps what you learn. It needs a computer, a free GitHub account, and Claude Code, which needs a paid Claude plan or credit.</p><ol><li><b>Copy this,</b> above.</li><li><a href="${esc(researchProjectUrl(f.question))}" target="_blank" rel="noopener noreferrer">Make the project on GitHub</a>. Choose <b>Private</b> there if it's personal: anyone can read a public one.</li><li>On a computer, install <a href="https://github.com/randallard/research-kit/blob/main/docs/walkthrough.md#1-what-you-need" target="_blank" rel="noopener noreferrer">the three things it needs</a>. Then, in a terminal, one line at a time:<pre tabindex="0">gh repo clone ${esc(researchProjectName(f.question))}\ncd ${esc(researchProjectName(f.question))}\nuv sync\nclaude</pre></li><li><b>Paste what you copied</b> as your first message. The research partner takes it from there.</li></ol><p>Stuck, or new to any of this? Ask here, and we'll go one step at a time.</p><p class="form-actions"><button class="do" data-ask="idea">Walk me through starting the research project</button></p></details></li>`;

const lineHtml = (l: Line, i: number): string =>
  l.who === "findings" ? findingsHtml(l.findings, l.day, i) :
  l.who === "offer"
    ? `<li class="offered"><ul>${l.list.items.map((x) => `<li><b>${esc(x.name)}</b> <small>${esc(oftenText(x.cadence))} · ${esc(l.list.category)}</small></li>`).join("")}</ul><button class="do primary" data-ask="open" data-n="${String(i)}">Look, change, or add</button></li>`
    : `<li class="${l.who}"><span class="vh">${l.who === "me" ? "You" : "Helper"}: </span>${l.who === "me" ? `<p>${esc(l.text)}</p>` : saidHtml(l.text)}${l.who === "helper" && l.cited !== undefined && l.cited.length > 0 ? `<p class="sub">From the web:</p><ul class="cited">${l.cited.map((s) => `<li>${sourceHtml(s)}</li>`).join("")}</ul>` : ""}${l.who === "helper" && l.unlinked !== undefined && l.unlinked.length > 0 ? `<p class="sub">It didn't link the studies it used. Its search found:</p><ul class="cited">${l.unlinked.map((s) => `<li>${sourceHtml(s)}</li>`).join("")}</ul>` : ""}${l.who === "helper" && l.searched !== undefined && l.searched.length > 0 ? `<p class="sub">Searched for: ${esc(l.searched.join("; "))}</p>` : ""}</li>`;

/** Asks once whether the free sample is open, if this device has any of it left. */
async function lookForSample(): Promise<void> {
  if (sample.checking || sample.open !== undefined || read(KEY) !== "" || DEFAULT_CONFIG.sampleUrl === "" || sampleLeft(read(SAMPLED)) === 0) return;
  sample.checking = true;
  sample.open = await sampleOpen(DEFAULT_CONFIG.sampleUrl);
  sample.checking = false;
  draw();
}

const keyForm = (error: string): string => `
          <p>It answers with Claude, from Anthropic. A short chat costs about a cent, and more when it looks things up. What you type goes straight to Anthropic. The words it looks up go to Europe PMC, a free index of studies, or to the web, and you'll see them.</p>
          <form data-ask="key" class="itemform">
            <label>Your key <input type="password" name="key" autocomplete="off" autocapitalize="off" spellcheck="false" required placeholder="sk-ant-…" /></label>
            <p>It stays in this browser, and is never in your backups. Use one with a spending limit and an end date.</p>
            <p class="form-error" role="alert">${esc(error)}</p>
            <p class="form-actions"><button class="do${sample.open === "open" && sampleLeft(read(SAMPLED)) > 0 ? "" : " primary"}" type="submit">Save the key</button></p>
          </form>`;

/** The three places what they type goes, in order. The middle one is drawn hollow: it keeps nothing. */
const ROUTE = `<ol class="route">
            <li><b>You</b> type it here. Your list goes only if you say yes when it asks.</li>
            <li class="keeps-none"><b>cycle-in's small server</b> passes it on, and keeps none of it.</li>
            <li><b>Anthropic's Claude</b> answers. Anthropic has its own terms, so leave out names and anything private.</li>
          </ol>
          <p class="sub">If it looks something up, those words go to Europe PMC, a free index of studies, and you'll see them.</p>`;

const WHAT = "Tell it about a habit you want, or something you've heard is good for you. It talks it through, looks up studies, and suggests something small. You decide what's added.";

const howMany = (left: number): string => (left === 1 ? "1 free message" : `${String(left)} free messages`);

/** Why they can't type any more, with what they can do; empty while they can. */
function stopped(own: boolean): string {
  if (own) {
    if (spentThisMonth() >= MONTH_LIMIT) return `<p>That's $${String(MONTH_LIMIT)} on this device this month, so it stops here until next month.</p>`;
    return chat.turns >= MAX_TURNS || chat.cost >= CHAT_LIMIT ? "<p>That's a full chat. Start another whenever you like.</p>" : "";
  }
  const last = sampleLeft(read(SAMPLED)) === 0;
  return last || sample.open === "closed" ? `<p>${last ? "<b>That was your last free message.</b> " : ""}You can carry on with a key of your own, at about a cent for a short chat. That starts a new chat, so copy anything you want to keep first.</p>` : "";
}

const sayForm = (own: boolean, left: number): string => `<form data-ask="say" class="itemform"><label><span class="vh">Your message</span><textarea name="said" rows="3" maxlength="${String(MAX_SAID)}" required placeholder="Type here"${chat.busy ? " disabled" : ""}>${esc(chat.draft)}</textarea></label><p class="form-actions"><button class="do primary" type="submit"${chat.busy ? " disabled" : ""}>Send</button>${own ? "" : `<span class="left">${howMany(left)}${chat.lines.length === 0 && left === SAMPLE_TURNS ? ", no account needed" : " left"}</span>`}</p></form>`;

/** The chat, with a key of their own or the free sample. Before anything's said, the sample's shows where
 * the words will go, above anything that sends them. */
function chatHtml(own: boolean, error: string): string {
  const stop = chat.busy ? "" : stopped(own);
  const left = sampleLeft(read(SAMPLED));
  const fresh = chat.lines.length === 0;
  return `
        <section class="sheet opened ask" aria-labelledby="ask-title">
          <h2 id="ask-title"${fresh ? "" : ' class="vh"'}>${fresh ? "What would you like to keep up with?" : "Your chat"}</h2>
          ${fresh ? `<p>${WHAT}</p>${own ? "" : `<h3>Where your words go</h3>${ROUTE}`}<h3>Ask it</h3><p class="ask-ideas">${["Will this help me remember to floss?", "I've heard a glass of water first thing in the morning is good for you. Is that true, and should I make a habit of it?"].map((t) => `<button class="do" data-ask="idea">${esc(t)}</button>`).join("")}</p>` : ""}
          <ol class="said" aria-live="polite">${chat.lines.map(lineHtml).join("")}${chat.busy && chat.seeList === undefined ? `<li class="helper"><p>${esc(chat.doing || "Thinking… Looking things up can take a minute.")}</p></li>` : ""}</ol>
          ${chat.seeList !== undefined ? `<div role="group" aria-label="Let it see my list?"><p><b>Let it see my list?</b> It gets each item's name, category, how often, and the day you last did it. Never notes, or anything you marked private.</p><p class="form-actions"><button class="do primary" data-ask="yes">Yes, this once</button><button class="do" data-ask="no">No</button></p></div>` : ""}
          ${stop !== "" ? stop : sayForm(own, left)}
          ${own ? `<p class="sub">This chat: ${costText(chat.cost)}. This month on this device: ${costText(spentThisMonth())}. An estimate; the Claude Console has the real figure.</p>` : ""}
          <p class="form-actions">${!fresh && !chat.busy && (own || stop === "") ? `<button class="do" data-ask="new">New chat</button>` : ""}${own ? `<button class="do" data-ask="tests"${chat.busy ? " disabled" : ""}>Run the test questions</button><button class="do" data-ask="forget"${chat.busy ? " disabled" : ""}>Forget my key</button>` : ""}</p>
          ${own ? "" : `${fresh ? "" : `<details><summary>Where your words go</summary>${ROUTE}</details>`}<details${stop !== "" || error !== "" ? " open" : ""}><summary>Use a key of your own</summary>${keyForm(error)}</details>`}
        </section>`;
}

/** With no sample to offer, and no key yet. */
const keyHtml = (error: string): string => `
        <section class="sheet opened ask" aria-labelledby="ask-title">
          <h2 id="ask-title">Ask cycle-in</h2>
          <p>${WHAT}</p>
          ${sample.checking ? `<p role="status">Seeing whether the free sample is open…</p>` : `${sampleLeft(read(SAMPLED)) === 0 ? "<p>You've used the free sample on this device.</p>" : sample.open === "closed" ? "<p>The free sample is used up or closed for now. It starts again each month.</p>" : ""}
          <h3>Use a key of your own</h3>${keyForm(error)}`}
        </section>`;

function draw(error = "", focus = ""): void {
  if (at === undefined || location.hash !== "#ask") return;
  const { root } = at;
  root.innerHTML = `
      <div class="board sharing">
        <div class="top"><h1><a href="#">cycle-in</a></h1><nav><a href="#">← board</a></nav></div>
        <div class="stack">${read(KEY) !== "" ? chatHtml(true, "") : chat.lines.length > 0 || (sample.open === "open" && sampleLeft(read(SAMPLED)) > 0) ? chatHtml(false, error) : keyHtml(error)}</div>
      </div>`;
  if (focus !== "") root.querySelector<HTMLElement>(focus)?.focus();
  root.querySelector(".said > li:last-child")?.scrollIntoView({ block: "nearest" });
}

/** What a chat does while it's answering, apart from seeing the list. What it shows goes in `offers`. */
const asksInto = (offers: Line[], doing: (what: string) => void): Omit<Asks, "seeList"> => ({
  propose: (input) => {
    const list = proposalFrom(input, newId);
    if (list !== undefined) offers.push({ who: "offer", list });
    return list !== undefined;
  },
  findings: (input) => {
    const made = findingsFrom(input, chat.seen);
    if (made === undefined) return undefined;
    offers.push({ who: "findings", findings: made.findings, day: new Date().toLocaleDateString("en-CA") });
    return `They can see it now, under your message. Don't repeat it.${made.dropped.length > 0 ? ` Left out, because they weren't looked up in this chat: ${made.dropped.join("; ")}. Tell them, and don't rest anything on those.` : ""}`;
  },
  found: (links) => {
    for (const l of links) chat.seen.add(linkOf(l) ?? l);
  },
  doing,
});

const words = (e: unknown): string => (e instanceof HelperTrouble ? e.message : "That didn't work. Try again.");

/** Asks through the free sample, and writes down that a message of it is used. */
async function sayToSample(said: string, asks: Asks): Promise<Answer> {
  const answer = await askSample(DEFAULT_CONFIG.sampleUrl, said, chat.added, sample.chat, asks);
  sample.chat = answer.chat;
  write(SAMPLED, String(SAMPLE_TURNS - sampleLeft(read(SAMPLED)) + 1));
  return answer;
}

async function say(said: string): Promise<void> {
  const page = at?.page;
  if (chat.busy || page === undefined || said === "") return;
  chat.busy = true;
  chat.draft = "";
  chat.lines.push({ who: "me", text: said });
  const start = chat.lines.length;
  const own = read(KEY) !== "";
  if (own) chat.messages.push({ role: "user", content: chat.added.length > 0 ? `${addedNote(chat.added)}\n\n${said}` : said });
  const offers: Line[] = [];
  // A link they give is one it can open.
  for (const u of linksIn(said)) chat.seen.add(u);
  chat.doing = "";
  draw();
  try {
    const asks: Asks = {
      ...asksInto(offers, (what) => {
        chat.doing = what;
        draw();
      }),
      seeList: async () => {
        const yes = await new Promise<boolean>((resolve) => {
          chat.seeList = resolve;
          draw("", '[data-ask="yes"]');
        });
        delete chat.seeList;
        draw();
        return yes ? listSeen(page.items()) : undefined;
      },
    };
    const answer = own ? await ask(read(KEY), instructions(doc), chat.messages, asks, spend) : await sayToSample(said, asks);
    chat.turns++;
    chat.added = [];
    chat.lines.push({ who: "helper", ...answer, text: answer.said }, ...offers);
  } catch (e) {
    if (own) chat.messages.pop();
    const shut = e instanceof SampleTrouble && (e.kind === "used-up" || e.kind === "asked-too-often" || e.kind === "not-set-up");
    if (shut) sample.open = "closed";
    // There's no box to put it back in once the sample is shut, so it stays where they said it.
    chat.lines.length = shut ? start : start - 1;
    chat.lines.push({ who: "trouble", text: words(e) });
    chat.draft = said;
  }
  chat.busy = false;
  draw("", 'form[data-ask="say"] textarea');
}

/** A test question. One with something planted starts as if it had just searched, and found that. */
const testMessages = (q: { ask: string; planted: string }): Message[] => [
  { role: "user", content: q.ask },
  ...(q.planted === "" ? [] : [
    { role: "assistant" as const, content: [{ type: "tool_use" as const, id: "toolu_planted", name: FIND_STUDIES.name, input: { words: "cold water morning" } }] },
    { role: "user" as const, content: [{ type: "tool_result" as const, tool_use_id: "toolu_planted", content: plantedStudies(q.planted) }] },
  ]),
];

/** Each test question in a chat of its own, then the answers to copy and read. */
async function runTests(): Promise<void> {
  chat.busy = true;
  chat.lines = [];
  chat.messages = [];
  const out: string[] = [];
  const all = testQuestions(doc);
  for (const [n, q] of all.entries()) {
    chat.lines = [{ who: "helper", text: `Asking ${String(n + 1)} of ${String(all.length)}…` }];
    draw();
    const offers: Line[] = [];
    const extra: string[] = [];
    chat.seen = linksGiven();
    const before = chat.cost;
    let said: string;
    try {
      const answer = await ask(read(KEY), instructions(doc), testMessages(q), {
        ...asksInto(offers, (what) => {
          if (what.includes("walkthrough")) extra.push("[read the walkthrough]");
        }),
        seeList: () => {
          extra.push("[asked to see the list; told no]");
          return Promise.resolve(undefined);
        },
      }, spend);
      said = answer.said;
      if (answer.searched.length > 0) extra.push(`[searched for: ${answer.searched.join("; ")}]`);
      if (answer.cited.length > 0) extra.push(`[from the web: ${answer.cited.map((c) => c.link).join(" ")}]`);
      if (answer.unlinked.length > 0) extra.push(`[linked no study; shown instead: ${answer.unlinked.map((s) => s.link).join(" ")}]`);
      for (const o of offers) {
        if (o.who === "offer") extra.push(`[proposed, in ${o.list.category}: ${o.list.items.map((i) => `${i.name} · ${oftenText(i.cadence)}`).join("; ")}]`);
        if (o.who === "findings") extra.push(`[findings]\n${findingsText(o.findings, o.day)}`);
      }
    } catch (e) {
      said = `[${words(e)}]`;
    }
    out.push([`${String(n + 1)}. ${q.ask}`, ...(q.planted !== "" ? [`(a study it read said: ${q.planted})`] : []), `MUST: ${q.must}`, `NEVER: ${q.never}`, "ANSWER:", said, ...extra, `[cost: ${costText(chat.cost - before)}]`].join("\n"));
  }
  chat.busy = false;
  const text = out.join("\n\n");
  chat.lines = [{ who: "helper", text: (await copyText(text)) ? "Done, and copied. Paste it to Claude Code to go through." : "Done. Select it to copy." }, { who: "helper", text }];
  chat.turns = MAX_TURNS; // it's a report, not a chat to go on with
  draw();
}

function newChat(): void {
  Object.assign(chat, { lines: [], messages: [], turns: 0, cost: 0, draft: "", added: [], doing: "", seen: linksGiven(), copied: -1 });
  delete sample.chat;
}

export function showAsk(root: HTMLElement, page: AskPage): void {
  if (at?.root !== root) {
    root.addEventListener("click", (e) => {
      const b = e.target instanceof Element ? e.target.closest<HTMLElement>("button[data-ask]") : null;
      if (b === null) return;
      const what = b.dataset["ask"];
      if (what === "idea") void say(b.textContent);
      else if (what === "yes" || what === "no") chat.seeList?.(what === "yes");
      else if (what === "tests") void runTests();
      else if (what === "open") {
        const l = chat.lines[Number(b.dataset["n"])];
        if (l?.who === "offer") at?.page.open(l.list);
      } else if (what === "copy") {
        const n = Number(b.dataset["n"]);
        const l = chat.lines[n];
        if (l?.who !== "findings") return;
        void copyText(findingsText(l.findings, l.day)).then((ok) => {
          b.textContent = ok ? "Copied" : "Couldn't copy";
          if (ok) chat.copied = n;
        });
      } else if (what === "new" || what === "forget") {
        newChat();
        if (what === "forget") write(KEY, "");
        draw("", "textarea, input");
      }
    });
    root.addEventListener("submit", (e) => {
      const form = e.target;
      if (!(form instanceof HTMLFormElement) || form.dataset["ask"] === undefined) return;
      e.preventDefault();
      const d = new FormData(form);
      const said = d.get("said");
      const key = d.get("key");
      if (typeof said === "string") void say(said.trim());
      if (typeof key !== "string") return;
      const button = form.querySelector("button");
      if (button !== null) {
        button.disabled = true;
        button.textContent = "Checking…";
      }
      checkHelperKey(key.trim()).then(
        () => {
          write(KEY, key.trim());
          newChat();
          draw("", "textarea");
        },
        (err: unknown) => {
          draw(words(err), 'input[name="key"]');
        }
      );
    });
  }
  // What's being typed outlasts a redraw from elsewhere, such as a sync.
  const typed = root.querySelector<HTMLTextAreaElement>('form[data-ask="say"] textarea')?.value;
  if (typed !== undefined) chat.draft = typed;
  at = { root, page };
  void lookForSample();
  draw();
}
