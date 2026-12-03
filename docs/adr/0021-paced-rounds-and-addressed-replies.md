# ADR 0021: Paced rounds and addressed replies

- **Status:** Accepted
- **Date:** 2026-12-03

## Context

Under RLN a node may publish a fixed number of messages per epoch (typically 100 per
10 minutes on a phone), and every app on the node shares that budget. The traffic study
of October 2026 found two places where this library spends it for nothing:

- **Idle rounds.** Apps publish the root fingerprint on a fixed timer. Qaku's 15 seconds
  is 40 messages per room per epoch, with nobody doing anything: ten rooms are 400.
- **Everyone answers everyone.** Replies (`fp` sub-ranges, `ids`, `need`) named no
  addressee, so each peer also answered the replies meant for others. A join cost about
  3 x holders x N messages.

## Decision

1. **`Pacer`, one per container** (`src/pace.ts`, `basecamp/logos_sync/pace.hpp`): the
   Trickle timer (RFC 6206, k = 1). One round at a random point in the second half of an
   interval, skipped when a peer's matching root was heard in that interval. The interval
   doubles from 15 s to 10 min while idle. A new event shortens it to 60 s; a join, a
   reconnect, a manual sync or a disagreeing root to 15 s. While the log is empty it stays
   at 60 s or less, because a device that just joined is the one that needs an answer.
2. **A disagreeing root speeds us up once.** A peer that can never agree (it lacks a key,
   or drops an event we keep) repeats the same fingerprints forever; without this rule it
   would hold the whole room at 15 s.
3. **Replies carry `to`**, the `from` of the peer they answer. `respond()` ignores frames
   addressed to somebody else. The round-opening fp has no `to`.
4. **`Recent`** lets an app skip an event it asked for, or served, in the last 10 s, when
   several holders answered the same round.

## Consequences

- An idle room costs about one message per 10 minutes for the whole room, not per peer.
- A missed live event is repaired later when the room is idle: up to 60 s after the last
  event, then up to 10 minutes. An app that comes to the foreground should `reset()`.
- The wire stays compatible: older peers ignore `to`, and still answer what they overhear.
- Still open: several holders answer one round (the hub-only rule of ADR 0015 is the next
  step), and serves aren't batched.
