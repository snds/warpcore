---
for: Writing any on-screen words, labels, empty states, errors, or notifications.
materials:
  - design/model/vocabulary.yaml
  - packages/contracts/src/glossary.ts
  - AGENTS.md
---

Draft, inferred on 2026-12-10 from the controlled vocabulary and AGENTS.md.
Not yet confirmed by Sean.

## Usage

Say it in the fewest words that work. Use the glossary's words, never the
system's names for its own mechanisms. Mechanism words belong behind Details.

## Rules

- Use the terms in `design/model/vocabulary.yaml`: Project, Conversation,
  Task, Worker, Needs you, To review, Computers, Connections.
- Banned words for each term never appear on screen (`pnpm lint:words`
  checks the mechanism list).
- Errors say what happened and what the person can do next.
- Confirmation is quiet and factual.

## Never

- Never say "agent", "session", "thread", or "lease" on screen → the
  glossary term.
- Never celebrate ("You did it!", exclamation marks, confetti) → a plain
  statement of what is done.
- Never write "Welcome back" or other stock headings → say what the screen is
  for.
