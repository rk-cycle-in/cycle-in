// Story A6: the only thing the sample keeps, which is counts. No words, and no addresses.
import { NO_COUNTS, asOf, isOpen, settle, take, type Counts, type Taken } from "../src/core/sample";

export interface Storage {
  get(key: string): Promise<unknown>;
  put(key: string, value: Counts): Promise<void>;
}

export type Count = { readonly do: "look" } | { readonly do: "take"; readonly who: string; readonly most: number } | { readonly do: "settle"; readonly month: string; readonly most: number; readonly cost: number };
export type Counted = { readonly do: "look"; readonly open: boolean } | { readonly do: "settle" } | ({ readonly do: "take"; readonly month: string } & ({ readonly ok: true } | Pick<Extract<Taken, { ok: false }>, "ok" | "problem" | "retryAfter">));

/** Cloudflare lets no other request in between the read and the write (its input gate). */
export async function countIn(storage: Storage, asked: unknown, now: number): Promise<Counted> {
  // cast (any-registry): only server/worker.ts sends these, typed as Count
  const what = asked as Count;
  // cast (any-registry): the only writer is the put below
  const counts = ((await storage.get("counts")) as Counts | undefined) ?? NO_COUNTS;
  switch (what.do) {
    case "look":
      return { do: "look", open: isOpen(counts, now) };
    case "settle":
      await storage.put("counts", settle(counts, what.month, what.most, what.cost));
      return { do: "settle" };
    case "take": {
      const taken = take(counts, what.who, what.most, now);
      const { month } = asOf(counts, now);
      if (!taken.ok) return { do: "take", month, ...taken };
      await storage.put("counts", taken.counts);
      return { do: "take", month, ok: true };
    }
  }
}
