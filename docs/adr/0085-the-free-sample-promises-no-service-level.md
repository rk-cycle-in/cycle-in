# ADR-0085: The free sample promises no service level
- Status: Accepted
- Date: 2026-12-26
- Deciders: Ryan; drafted by Claude; accepted by Ryan 2026-12-26

## Context
Our API standard asks every API for published service levels (§17, 99.9% by default), three environments (§16), a year's
notice before a version ends (§13), and a contact with a response time (§18). It's written for APIs other people build
on. This one has a single client, ours, and closes itself when $5 is gone.

## Decision
**The sample is best effort, and says so in its contract.**
- No availability or speed is promised or measured.
- Two environments, not three: tests against a stand-in, and the live one.
- A version can end when the app stops using it, since they change together.
- The contact is cycle-in's issues page, usually answered within a week.

The rest of the standard is kept: the contract first, versioned paths, problem details, one correlation id, limits
published with `Retry-After`, and a health check (`/v1/status`).

## Alternatives considered
- **Meet it in full:** a sandbox, a dashboard and a year of old versions, for something meant to be tried once.

## Consequences
- The app has to be fine without it: when the sample doesn't answer, it says so and offers a key of your own.
- **Promotion condition:** anything other than cycle-in is allowed to use it.
