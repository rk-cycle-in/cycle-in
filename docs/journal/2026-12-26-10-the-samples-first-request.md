# 2026-12-26 (10): the sample's first request

After [the deploy](2026-12-26-4-the-sample-is-deployed-without-its-keys.md). Entries 5 to 9 for this day are on `push-trial` and `push-reminders`.

**Measured live,** over Ryan's chat and one question of ours, 11 requests, none refused:

| | Computing | Free plan |
|---|---|---|
| The first after a quiet spell (4) | 14, 16, 19 and 21 ms | 10 ms |
| The rest (7) | 4 to 6 ms | 10 ms |

- **So it's starting that costs, not the chat's length.** `MAX_BODY` stays as it is.
- **Nearly all of the server's file was Anthropic's library:** 1.49 MB, for one call. Without it the file is 42 KB (ADR-0090, accepted by Ryan the same day). On this machine a first request went from 23 ms to 10.
- **Comparing what the two send caught a mistake:** the version of the API written from memory was the old one. It's now the library's, and a test keeps them the same.

**Deployed the same day.** Cloudflare's own figure for starting the server went from 19 ms to 1, and the first real question on a fresh start took **5 ms**.

**Next:** the real address in the app, the test copy's address off the server, and the pull request.
