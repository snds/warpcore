---
# Screen brief (G0), inferred from the built Home (apps/web/src/home/, main a16be87).
# Inferred: it records what is built. A person confirms it before it counts as authored.
id: SCR-home
nav: NAV-home
origin: inferred
experience_purpose: operational
primary_role: ROLE-practitioner
jobs:
  - JOB-03
  - JOB-04
tasks:
  - id: TASK-SCR-home.1
    goal: See what needs me and answer the first one
    step_target: 2
    walkthrough: apps/web/e2e/walk-home.e2e.ts
  - id: TASK-SCR-home.2
    goal: See what is working and open one to check on it
    step_target: 2
    walkthrough: apps/web/e2e/walk-home.e2e.ts
  - id: TASK-SCR-home.3
    goal: Start something new from the box at the foot
    step_target: 1
    walkthrough: apps/web/e2e/walk-home.e2e.ts
data:
  - object: OBJ-task
    volume: typical 20 open across projects, max 1000
  - object: OBJ-conversation
    volume: chats waiting on an answer, typical 0 to 5
  - object: OBJ-automation
    volume: reminders and scheduled runs due, typical 0 to 5
states:
  loading: The greeting alone, so no other page shows before Home
  empty: "Nothing needs you. Ask below, or start with one of these."
  error: "Tasks couldn't load. Try again."
  partial: Groups that loaded show; a group that didn't says so in one line
  no_permission: Not applicable to one person's own Home; a shared computer gives each person their own account
entry:
  - NAV-home
exit:
  - NAV-chat
  - NAV-task
  - NAV-project
failures:
  - failure: tasks fail to load
    recovery: show the error line with Try again; keep the last tasks shown if there were any
  - failure: an approval fails to send
    recovery: the row stays with its button and says it didn't go
cost_of_mistake: medium
frequency: daily
device: desktop and phone
success_measure: Sean finds the first thing that needs him in under a minute on a Monday, checked 2027-01-15
out_of_scope:
  - Filtering by computer or engine (Board, behind Details)
  - Editing a task
required_elements:
  - heading: greeting with the person's name
  - group: Needs you
  - group: Working
  - group: To review
  - group: Coming up
  - group: Done, collapsed
  - action: New chat
  - field: the box at the foot
panels:
  - name: Needs you
    decision: What do I answer first?
  - name: Working
    decision: Is anything stuck?
  - name: To review
    decision: What can I check and close?
  - name: Coming up
    decision: "Which planned tasks start next? (OBJ-task in its planned state; Start begins one)"
decisions:
  - decision: Needs you comes first, above Working
    cites: [INS-0002]
  - decision: The box sits at the foot, where it sits in a chat, so it never moves
    cites: [INS-0007]
  - decision: The greeting is the page head with no line of counts under it
    cites: [INS-0007]
  - decision: Empty Home offers three ways to start instead of a blank page
    cites: [ASM-0002]
---

# SCR-home

Inferred on 2026-12-09 from `home.tsx`, `home-board.tsx` and `setup-list.tsx`.

**Gap found while inferring, now fixed:** Home ignored a failed task load and showed only the
greeting. It now shows "Tasks couldn't be loaded" with Try again when no tasks were ever read
(`home.tsx`, test `home-failed.test.tsx`).
