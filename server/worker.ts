// Story A6: the free sample's server, on Cloudflare Workers (ADR-0082). The rules are in
// src/core/sample.ts; this wires them to the secrets, the counter and the clock.
import doc from "../docs/helper-instructions.md?raw";
import { instructions } from "../src/core/helper";
import { countIn, type Counted, type Storage } from "./counter";
import { handle, type Setup } from "./handler";

/** The few parts of Cloudflare's runtime this uses, so its whole type library needn't come in. */
interface Env {
  readonly ANTHROPIC_API_KEY?: string;
  readonly SEAL_KEY?: string;
  readonly APP_ORIGINS?: string;
  /** For trying it against a stand-in. Unset when it's live. */
  readonly ANTHROPIC_BASE_URL?: string;
  readonly COUNTER?: { idFromName(name: string): unknown; get(id: unknown): { fetch(r: Request): Promise<Response> } };
}

const system = instructions(doc, "sample");

/** What's missing is named, never shown. */
function setupFrom(env: Env): Setup | string {
  const { ANTHROPIC_API_KEY: apiKey, SEAL_KEY: sealKey, APP_ORIGINS: origins, ANTHROPIC_BASE_URL: baseURL, COUNTER: counter } = env;
  if (apiKey === undefined || apiKey === "") return "ANTHROPIC_API_KEY";
  if (sealKey === undefined || sealKey.length < 32) return "SEAL_KEY";
  if (origins === undefined || origins === "") return "APP_ORIGINS";
  if (counter === undefined) return "COUNTER";
  return {
    apiKey, sealKey, system, origins: origins.split(",").map((o) => o.trim()), ...(baseURL !== undefined ? { baseURL } : {}),
    count: async (what, correlationId) => {
      const res = await counter.get(counter.idFromName("all")).fetch(new Request("https://counter/", { method: "POST", body: JSON.stringify(what), headers: { "x-correlation-id": correlationId } }));
      if (!res.ok) throw new Error("The counter didn't answer.");
      // cast (any-registry): only Counter below answers this, with a Counted
      return (await res.json()) as Counted;
    },
  };
}

export default {
  fetch: (request: Request, env: Env): Promise<Response> => handle(request, setupFrom(env), { now: Date.now, newId: () => crypto.randomUUID(), log: (line) => { console.log(line); } }),
};

/** One of these for everyone, so the money is counted in one place, one request at a time. */
export class Counter {
  readonly #storage: Storage;
  constructor(state: { storage: Storage }) {
    this.#storage = state.storage;
  }
  async fetch(request: Request): Promise<Response> {
    return Response.json(await countIn(this.#storage, await request.json(), Date.now()));
  }
}
