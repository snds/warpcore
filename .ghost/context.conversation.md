---
for: Conversation screens, task transcripts, agent output, and the composer.
materials:
  - docs/research/2026-11-22-visual-review/README.md
  - docs/research/2026-11-22-visual-review/design-system-proposal.md
---

Draft, adapted on 2026-12-10 from Ghost's starter and the 2026-11-22 review.
Not yet confirmed by Sean.

## Usage

The conversation is the work, not chat cosplay. Assistant output speaks on
the page surface as plain prose. Tool steps are evidence, not conversation.

## Rules

- Assistant turns render as plain text on the page surface: no bubble, no
  border, no fill, no avatar.
- Your own message sits on the accent's soft fill, compact.
- Tool steps collapse to a one-line summary with status once a turn is done;
  mono only inside the opened step.
- Approvals appear inline: Allow once, Always, Deny.
- The composer is one bordered surface pinned to the bottom. Send and stop
  share one action area.

## Never

- Never wrap assistant output in cards or bubbles → plain text.
- Never show two primary actions in the composer → one action area.
