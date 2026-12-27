# ADR-0082: The free sample has a small server of its own
- Status: Accepted
- Date: 2026-12-26
- Deciders: Ryan; drafted by Claude; accepted by Ryan 2026-12-26

## Context
Story A6 lets someone try the helper without a key, on Ryan's, up to $5 a month. Whatever is in the page can be
read by anyone, so the key can't be there. [ADR-0043](0043-no-http-api-of-our-own-outside-services-are-consumed-only.md)
says cycle-in serves no API, and that if it ever does, the contract comes first, under
[ADR-1019](1019-http-apis-lint-against-a-vendored-api-standards-ruleset.md). Accepting this supersedes ADR-0043.

## Decision
- **One small server, on Cloudflare Workers,** for the free sample only. The app itself stays a static site, and
  everything but the sample works without the server.
- **It lives in this repo,** in `server/`, with its rules in `src/core/sample.ts`. The helper's instructions, tools and
  prices are then the same files the app uses.
- **The contract is `openapi.yaml`,** written first, linted by `api-lint` in CI.
- **The money is counted before it's spent,** at the most a request could cost, and what wasn't used is put back.
  Anthropic's limit on the key's own workspace is the hard one, whatever this server does.
- **No new packages.** Vite makes the one file, and Cloudflare's types are the few lines used.

## Alternatives considered
- **Ryan's home machine:** strangers would connect to the home network (story A6 rules it out).
- **A repo of its own:** the usual shape for a new project, but the instructions would be kept in two places, and
  they change often.
- **Vercel, as the-lot uses:** would work. It has no small counter of its own that's right under several requests at once, which
  is what holds the money.
- **Cloudflare's `wrangler` as a dependency:** it needs packages with install scripts, which
  [ADR-0006](0006-block-install-time-scripts.md) blocks.

## Consequences
- cycle-in has its first secrets, in Cloudflare's secret store. Ryan puts them there.
- Still provable-lite ([ADR-0001](0001-provable-lite-strict-ts-and-property-tests-no-rust-core.md), ADR-1015): the money
  rule has property tests, and a fault in it costs at most what Anthropic's limit allows.
- The free plan gives a request 10 ms of computing. The biggest chat took about 11 ms on this machine with
  everything counted. **Measure it once deployed.** If it's too much, lower `MAX_BODY`.
- How it's deployed isn't decided here.
- **Promotion condition:** if reminders by push (H1) need a server too, one can do both.
