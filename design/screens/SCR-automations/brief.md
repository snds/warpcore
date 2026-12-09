---
# Screen brief (G0), inferred from the built screen (main, 2026-12-09). A person confirms it.
id: SCR-automations
nav: NAV-automations
origin: inferred
experience_purpose: operational
primary_role: ROLE-practitioner
jobs:
  - JOB-10
  - JOB-09
tasks:
  - id: TASK-SCR-automations.1
    goal: "See what runs on a schedule"
    step_target: 1
    walkthrough: apps/web/e2e/walk-automations.e2e.ts
  - id: TASK-SCR-automations.2
    goal: "Make a reminder or scheduled task"
    step_target: 2
    walkthrough: apps/web/e2e/walk-automations.e2e.ts
  - id: TASK-SCR-automations.3
    goal: "Pause or delete one"
    step_target: 2
    walkthrough: apps/web/e2e/walk-automations.e2e.ts
data:
  - object: OBJ-automation
    volume: "typical 5, max 100"
states:
  loading: "Skeleton rows"
  empty: "\"Nothing scheduled yet. Reminders and other small jobs that run on a schedule show here.\" with New automation"
  error: "\"Automations couldn't be loaded\" with Try again"
  partial: "Runs that failed show on Home under Needs you"
  no_permission: "Not applicable: one person's own automations"
entry:
  - NAV-home
exit:
  - NAV-home
failures:
  - failure: "an automation fails to run"
    recovery: "it shows on Home as \"couldn't run\""
cost_of_mistake: medium
frequency: weekly
device: "desktop and phone"
success_measure: "A reminder is set in under 20 seconds, checked 2027-01-31"
out_of_scope:
  - "Chains of automations"
required_elements:
  - heading: "Automations"
  - list: "automations"
  - action: "New automation"
panels:
  - name: "Automations"
    decision: "What will run, and when?"
decisions:
  - decision: "Failed runs surface on Home, not only here"
    cites: [INS-0002]
---

# SCR-automations

`/automations` (TH.6). `automations/automations-page.tsx`.
