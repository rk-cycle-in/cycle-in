# ADR-0090: The sample's server calls Claude without Anthropic's library
- Status: Accepted
- Date: 2026-12-26
- Deciders: Ryan; drafted by Claude; accepted by Ryan 2026-12-26

## Context
Cloudflare's free plan gives a request 10 ms of computing. Measured live, the free sample took 4 to 6 ms on a server that was already running, and 14 to 21 on one that had
just started, however long the chat was. Nearly all of the server's 1.49 MB is Anthropic's library, and it makes one kind of call.

## Decision
**The server makes that call itself,** in `server/claude.ts`: one `POST`, no retries, and it gives up after 90 seconds.
- **The library's types are still used.** They're gone once it's built.
- **It sends what the library sends,** including the version of the API. A test compares that with the library installed, so an update can't leave it behind.
- **The app keeps the library,** for people with a key of their own. A phone has no such limit.

## Alternatives considered
- **Cloudflare's paid plan:** $5 a month, as much as the sample itself may spend.
- **Shorter chats:** the length wasn't what cost.
- **Leave it:** nothing has been refused yet, but Cloudflare says it can be.

## Consequences
- The file is 42 KB. On this machine a first request went from 23 ms to 10, and later ones from 4.7 to 3.3. Only a deploy says what Cloudflare makes of it.
- Errors are told apart by their status and message here, not by the library's kinds. The tests that covered them are unchanged, and pass.
- **Promotion condition:** the server needs more of the API than one plain call, such as streaming.
