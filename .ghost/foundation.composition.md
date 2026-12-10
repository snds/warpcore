---
for: Deciding what a screen shows, in what order, and how much of it.
materials:
  - AGENTS.md
  - design/screens/README.md
---

Draft, inferred on 2026-12-10 from AGENTS.md ("UX: always on") and the
screen briefs. Not yet confirmed by Sean.

## Usage

A screen carries only what is needed to act. Context-heavy detail goes to
logs and Details; how to use the app goes to help docs. People are visual
first: if text gets long, show it as an icon, a state, a badge, a diagram,
or a chart. Design for people other than Sean, too.

## Rules

- Each screen's brief in `design/screens/` names its job and top tasks. The
  layout serves those tasks first.
- What needs the person ("Needs you", "To review") is the most visible thing
  on any screen that has it.
- Every list has its empty, loading, and error states, worded in the
  glossary's words.
- Tool steps collapse once a turn is done.

## Never

- Never fill space with a hero metric or stats row → the person's real work,
  or nothing.
- Never add a card grid for decoration → rows the person can act on.
