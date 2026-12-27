# ADR-0083: The free sample takes no sign-in
- Status: Accepted
- Date: 2026-12-26
- Deciders: Ryan; drafted by Claude; accepted by Ryan 2026-12-26

## Context
Our API standard (§14) says every call uses OAuth 2.0 and names a scope, and the linter checks it. The sample is for someone
curious, without an account. Nobody's data is behind it. What there is to protect is $5 a month.

## Decision
**Anyone using cycle-in can call it, with no credentials.** In place of a scope:
- 60 requests a day from one address, a household's IPv6 range counting as one;
- $5 a month for everyone, then it closes until the next;
- 12 messages to a chat, each of at most 1,000 characters, with the instructions added by the server;
- a browser is only answered on cycle-in's own pages. Something that isn't a browser can claim to be.

`as-operation-scopes` is off for the two calls it covers, in `.spectral.yaml`. the-lot's recorded departure is the same.

## Alternatives considered
- **An account:** the thing the sample exists to spare people.
- **A check that it's a person (Turnstile, a captcha):** another company's script in the page, which
  [ADR-0052](0052-the-page-carries-a-content-security-policy.md) keeps out. Worth it only if it's abused.

## Consequences
- Someone determined can use the month up. That costs $5, and people see that the sample is used up.
- **Promotion condition:** it's used up by abuse two months running, or anything personal is ever put behind it.
