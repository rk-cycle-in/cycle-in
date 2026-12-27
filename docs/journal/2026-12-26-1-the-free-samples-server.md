# 2026-12-26 (1): the free sample's server

A6 of Epic A ([stories](../stories.md)). Ryan: *"Yes but make sure it adheres to our standards or has good reason if not"*. Built and
tested on this branch, `helper-trial`. **Nothing is deployed, and the app doesn't use it yet.**

- **What it is:** two calls. `POST /v1/replies` gets what the helper says next, and `GET /v1/status` says whether the
  sample is open. The contract is [openapi.yaml](../../openapi.yaml), written first and linted against api-standards `v0.1.0`.
- **Where:** the rules in `src/core/sample.ts`, pure, with property tests; the rest in `server/`. `pnpm build:server` makes the one
  file Cloudflare runs. `server/wrangler.jsonc` says how.
- **The helper is the same one,** with the sample's own words about what it costs. It has no web search there, at 1¢ each
  and hard to bound. Studies and the walkthrough are still looked up by the app itself.

**Against the standards.** One lint rule is off, for the two calls it covers: no sign-in ([ADR-0083](../adr/0083-the-free-sample-takes-no-sign-in.md)).
Three more departures that a linter can't see: nothing kept, so nothing to go back to
([ADR-0084](../adr/0084-the-chat-travels-with-the-app-and-the-server-keeps-none.md)), no service level or sandbox
([ADR-0085](../adr/0085-the-free-sample-promises-no-service-level.md)), and it lives in this repo rather than one made from the template
([ADR-0082](../adr/0082-the-free-sample-has-a-small-server-of-its-own.md)). All four were accepted by Ryan the same day, with the licence below.

**What running it found, that the tests didn't:**
- On Cloudflare's own runtime (`workerd`, installed in a scratch folder as ADR-0012 says), a full-size chat took about 18 ms of computing,
  where the free plan allows 10. The biggest request is now 128,000 bytes, not 256,000, and the chat is read once, not three times:
  about 11 ms with the counter and the network included. Only a real deployment will say.
- **CI would have refused the helper as it was.** `fast-sha256`, which comes with Anthropic's library, is under the Unlicense, and
  that wasn't on the allowlist. Added, with what pulled it in (ADR-0011).
- `api-lint`, which ADR-0043 took to be there and skipping itself, wasn't in this repo's CI. It is now.

Five rules were broken on purpose, one at a time (the money cap, recording the cost, the daily limit, other sites, a timeout
counted as free), and the tests caught each.

**Not run:** the full browser suite, stopped when this machine ran low on memory. The helper and quick start tests pass (63). CI has to
run the rest before this merges.

**Next:** the app's side: the first screen, saying where the words go, one chat for each
device, and what it says when the sample is used up. Then a Cloudflare account and a workspace at Anthropic with its own $5 limit.
