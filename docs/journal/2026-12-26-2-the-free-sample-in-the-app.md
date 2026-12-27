# 2026-12-26 (2): the free sample in the app

The app's side of A6 ([stories](../stories.md)), after [its server](2026-12-26-1-the-free-samples-server.md) (`6c9b08e`). For Ryan to try with
canned answers; nothing is deployed. Reworked the same day with the frontend-design skill, when Ryan asked whether it had been.

- **One page, not a first screen and then a chat.** Where the words go is drawn as three stops, above anything that sends them: you, in
  the blue your messages have; cycle-in's server, a hollow ring because it keeps nothing; and Claude. It was four grey paragraphs and a **Start**
  button that did nothing else. Once a chat is going, it folds away under *Where your words go*.
- **Twelve messages for each device,** counted down where they type. A new chat or a reload doesn't bring back used ones, and
  doesn't lose the rest either.
- **Three endings, each with a key of one's own as the way on:** the twelve are used, the month's money is gone, or this connection has
  asked enough for a day. If that comes half way, what they typed stays on the screen. The box for a key opens
  under the chat, so nothing is lost by looking at it.
- **When no server answers,** the page offers a key and doesn't mention a sample.
- **One place answers what the helper asks for** (`src/shell/helpertools.ts`), whoever pays.
- *Where your things are kept* said cycle-in has no server. It now says what the one server is for, and what it counts.
- **The address is a placeholder** in `src/core/config.ts`, one that can never answer.

**Tested** by driving the app against the real server code, with only Claude standing in: 15 runs of 5 tests, across light, dark and a phone's
size, with axe on each screen. The helper and quick start tests pass with them (78 in all), and 477 unit tests.

**Choices to look at:** after the sample, a key starts a new chat, since the old one is sealed for the server. And clearing the browser's
data gives another twelve, which the server's own limits allow for.

**Ryan tried it and passed it** the same night. **Next:** Cloudflare, and a workspace at Anthropic with its own $5 limit.
