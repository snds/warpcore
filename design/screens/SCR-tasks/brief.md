---
# Screen brief (G0), inferred from the built screen (main, 2026-12-09). A person confirms it.
id: SCR-tasks
nav: NAV-tasks
origin: inferred
experience_purpose: operational
primary_role: ROLE-practitioner
jobs:
  - JOB-06
  - JOB-05
tasks:
  - id: TASK-SCR-tasks.1
    goal: "See every task by state"
    step_target: 1
    walkthrough: apps/web/e2e/walk-tasks.e2e.ts
  - id: TASK-SCR-tasks.2
    goal: "Open the one that needs me"
    step_target: 2
    walkthrough: apps/web/e2e/walk-tasks.e2e.ts
data:
  - object: OBJ-task
    volume: "typical 20 open across projects, max 1000"
states:
  loading: "Skeleton rows"
  empty: "\"No tasks yet\""
  error: "\"Tasks couldn't be loaded\" with Try again"
  partial: "Tasks already seen stay; a later failed read shows one line above them"
  no_permission: "Not applicable: one person's own tasks"
entry:
  - NAV-home
exit:
  - NAV-task
failures:
  - failure: "tasks can't load"
    recovery: "Try again"
cost_of_mistake: medium
frequency: daily
device: "desktop and phone"
success_measure: "The task that needs Sean is opened in two taps, checked 2027-01-31"
out_of_scope:
  - "Filtering by computer or engine (behind Details)"
required_elements:
  - heading: "Board"
  - list: "tasks by state"
panels:
  - name: "Board"
    decision: "Which task needs me, and which is stuck?"
decisions:
  - decision: "Home's four groups (Needs you, Working, Coming up, Done) with unread kept separate. Failed work needs you (Sean, 2027-01-01, design check decision 3)"
    cites: [ASM-0005]
  - decision: "A desktop Board shows its groups as a list or as columns, and opens in the view last used. Under 1024 px and on a phone it keeps the list. A card opens a quick look (Sean, 2027-01-01 and 2027-01-02, navigation canvas, call 6)"
    cites: [ASM-0005]
---

# SCR-tasks

`/tasks`. `tasks/tasks-place.tsx`. Home shows the same tasks; the sidebar marks Home current here.
