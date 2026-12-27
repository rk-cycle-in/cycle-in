# ADR-0084: The chat travels with the app, and the server keeps none
- Status: Accepted
- Date: 2026-12-26
- Deciders: Ryan; drafted by Claude; accepted by Ryan 2026-12-26

## Context
The sample's words pass through a server of ours, about people's health and habits. Story A6 promises it keeps nothing. The
model needs the whole chat each time, and a chat the app could rewrite would make the server a free general chatbot.

## Decision
- **The app holds the chat and sends it back each time,** sealed (HMAC-SHA-256) so a changed one is refused. A
  seal lasts a day.
- **The server stores counts only:** the month's spending, and how often each address asked today, under a name
  scrambled with a secret and the date. No words and no addresses, there or in its log.
- **So a reply has no `Location`,** which our API standard (§8) asks of whatever a `POST` creates. There's nothing
  to go back and read.

## Alternatives considered
- **Keep chats for an hour:** smaller requests, but then there's something to leak, and to delete.
- **Let the app send any history:** simplest, and anyone could put words in the helper's mouth.

## Consequences
- An old copy of a chat can be sent again, to try another turn from it. Each try counts against the limits.
- Changing `SEAL_KEY` ends every chat in progress.
- Cloudflare can restore the counts to any point in the last 30 days, so a scrambled name can outlast its day there.
- Anthropic still receives the words, under its own terms. The first screen has to say so.
