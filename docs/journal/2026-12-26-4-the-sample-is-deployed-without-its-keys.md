# 2026-12-26 (4): the sample is deployed, without its keys

After [the last entry](2026-12-26-3-how-the-sample-gets-to-cloudflare.md) (`caba6a2`). Ryan approved the sign-in on their phone, on the second code.

- **The server is at `https://cycle-in-sample.cycle-in.workers.dev`.** `GET /v1/status` says `{"open":false}`, and `POST /v1/replies`
  answers 503, not set up. It holds no keys, so it can't spend anything. The app doesn't point at it yet.
- **wrangler registered the account's `workers.dev` name, `cycle-in`, by itself.** The address refused connections for about two
  minutes after that.
- **The push trial:** *Arrived* on Ryan's phone lists only 2026-12-25 at 3:41 pm. The 2026-12-26 reminder, which Apple accepted, never
  reached cycle-in's worker there. Either the phone's address has changed since, or Apple didn't deliver it. Comparing addresses will tell.

**Later the same day, the keys.** Ryan put the Claude key in by Cloudflare's dashboard, and the sealing key was made and sent without being shown.
- **It answers.** One real question came back in 7 seconds with a request to look up studies, and cost under a tenth of a cent.
- **It took 21 ms of computing,** over the free plan's 10, on a server that had just started. Cloudflare didn't refuse it. A look at the
  status takes 0 to 2. Whether a warm server does better is what Ryan's whole chat will show.
- **A test copy, `a7`,** uses the real server, which allows that copy's address for now. The address was swapped in after the build, so the
  repo still holds the placeholder.
