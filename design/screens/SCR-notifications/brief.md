---
# Screen brief (G0), from the canvas Sean approved 2026-12-22 (Warpcore notifications tray).
id: SCR-notifications
nav: NAV-notifications
origin: inferred
experience_purpose: operational
primary_role: ROLE-practitioner
jobs:
  - JOB-03
tasks:
  - id: TASK-SCR-notifications.1
    goal: "See what's new and act on the first one"
    step_target: 2
    walkthrough: apps/web/e2e/tray.e2e.ts
  - id: TASK-SCR-notifications.2
    goal: "Put one off until the day before it's due"
    step_target: 3
    walkthrough: apps/web/e2e/tray.e2e.ts
  - id: TASK-SCR-notifications.3
    goal: "Mark everything as read"
    step_target: 2
    walkthrough: apps/web/e2e/tray.e2e.ts
data:
  - object: OBJ-task
    volume: "a handful, rarely more than ten"
states:
  loading: "The head and the chips stand; the list joins them"
  empty: "\"You're all caught up. New ones show here.\""
  error: "What was last read stays; offline is said by the shell"
  partial: "A source that can't be asked keeps what it said last"
  no_permission: "Owner-only notifications aren't sent to anyone else"
entry:
  - NAV-home
exit:
  - NAV-task
  - NAV-settings
  - NAV-automations
failures:
  - failure: "an action doesn't go through"
    recovery: "its row says why, with Try again"
cost_of_mistake: low
frequency: daily
device: "desktop and phone"
success_measure: "Nothing that signs out or fails is found out by accident, checked 2027-02-28"
out_of_scope:
  - "Tasks waiting on an answer or a review: Home's Needs you"
required_elements:
  - action: "Mark all as read"
  - filter: "Now, Snoozed"
  - group: "Earlier"
panels:
  - name: "Now"
    decision: "What should I deal with?"
  - name: "Snoozed"
    decision: "What did I put off, and until when?"
decisions:
  - decision: "The bell's mark is a color, never a number"
    cites: [INS-0007]
  - decision: "A snooze never passes the deadline"
    cites: [INS-0002]
---

# SCR-notifications

`/notifications` on a phone; the bell's popover on a computer. `notifications/tray.tsx`.
