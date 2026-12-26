# Deploying the free sample's server

How `server/` gets to Cloudflare (story A6, [ADR-0082](adr/0082-the-free-sample-has-a-small-server-of-its-own.md)). Steps 1 to 4 were
run on 2026-12-26, and the server is at `https://cycle-in-sample.cycle-in.workers.dev`. Step 5 hasn't been.

## The tool

Cloudflare's `wrangler` isn't a dependency, since three of its packages have install scripts
([ADR-0006](adr/0006-block-install-time-scripts.md)). It works without them, from a folder outside the repo
([ADR-0012](adr/0012-protect-tooling-installed-beside-the-repo.md)): `~/.local/share/cycle-in-deploy`, wrangler 4.177.0.
To make the folder on another machine:

```bash
mkdir -p ~/.local/share/cycle-in-deploy && cd ~/.local/share/cycle-in-deploy
printf '{"name":"cycle-in-deploy","private":true}\n' > package.json
cp ~/Development/cycle-in/.npmrc .
npm i --ignore-scripts --save-exact wrangler@4.177.0
```

`w`, in that folder, runs it with the repo's config and with usage reports off:

```sh
#!/bin/sh
export WRANGLER_SEND_METRICS=false WRANGLER_HIDE_BANNER=true
repo="${CYCLE_IN_REPO:-$HOME/Development/cycle-in-wt-helper}"
exec "$(dirname "$0")/node_modules/.bin/wrangler" "$@" --config "$repo/server/wrangler.jsonc"
```

## The first time

Below, `w` means `~/.local/share/cycle-in-deploy/w`.

1. **Check it, with no account:** `pnpm build:server`, then `w deploy --dry-run`. It should list `COUNTER` and `APP_ORIGINS`.
2. **Sign in** (needs the account): `w login --device --scopes account:read user:read workers_scripts:write workers_tail:read`. It
   gives a link and a code, which can be approved on a phone within 5 minutes. Those four can change Workers, and not a
   domain's settings, should the account have any.
3. **Deploy without the keys** (needs the account): `w deploy`. The account had no `workers.dev` name, and the first
   deploy registered `cycle-in` without asking. A new address refuses connections for a few minutes. Until the keys are in, the server says it isn't set up and spends nothing.
4. **The two keys,** straight into Cloudflare, never in a chat or a file:
   - `SEAL_KEY`, made and sent without being shown: `openssl rand -hex 32 | w secret put SEAL_KEY`
   - `ANTHROPIC_API_KEY`: make it in the Claude Console's `cycle-in-sample` workspace, once its $5 monthly limit is showing. Paste
     it at `w secret put ANTHROPIC_API_KEY`, in a terminal of your own, or in Cloudflare's dashboard: the `cycle-in-sample` Worker →
     Settings → Variables and Secrets → Add → type **Secret**.
5. **The address** it printed goes in `sampleUrl` (`src/core/config.ts`) and `servers` (`openapi.yaml`).

After a change of keys, the old version answers now and then for a few minutes, so `/v1/status` can flicker.

## Measuring

A test copy on another address can't read the answers until the server allows that address. For the trial only, deploy with
`w deploy --var APP_ORIGINS:https://rk-cycle-in.github.io,<the test copy's address>`, and build the copy with the real `sampleUrl`.
A plain `w deploy` takes it away again.

The free plan allows 10 ms of computing a request. `w tail --format json` shows each request's `cpuTime` while it's running. Have
one whole chat through to deciding, since the last requests are the biggest. If any comes near 10, lower `MAX_BODY` in `src/core/sample.ts`.

## Afterwards

- **A new version:** `pnpm build:server`, then `w deploy`. The keys stay.
- **Turn it off:** `w secret delete ANTHROPIC_API_KEY`, or disable the key in the Console. The app then offers a key of one's own.
- **A new `SEAL_KEY`** ends every chat in progress, and nothing else.
- **Sign out:** `w logout`. The sign-in is otherwise kept in `~/.config/.wrangler`.
