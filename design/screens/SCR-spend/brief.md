---
# Screen brief (G0), inferred from the built screen (main, 2026-12-09). A person confirms it.
id: SCR-spend
nav: NAV-spend
origin: inferred
experience_purpose: evaluation
primary_role: ROLE-practitioner
jobs:
  - JOB-08
tasks:
  - id: TASK-SCR-spend.1
    goal: "See today's spend against the cap"
    step_target: 1
    walkthrough: apps/web/e2e/walk-settings.e2e.ts
  - id: TASK-SCR-spend.2
    goal: "See which job or alias cost most"
    step_target: 2
    walkthrough: apps/web/e2e/walk-settings.e2e.ts
  - id: TASK-SCR-spend.3
    goal: "Change a cap"
    step_target: 2
    walkthrough: apps/web/e2e/walk-settings.e2e.ts
data:
  - object: OBJ-task
    volume: "spend per task"
  - object: OBJ-project
    volume: "spend per job group"
states:
  loading: "A loading card"
  empty: "Zero spend shows as zero against the cap"
  error: "\"Spend couldn't be loaded\" with Try again"
  partial: "Days with no data show as gaps"
  no_permission: "Not applicable: one person's own spend"
entry:
  - NAV-settings
  - NAV-home
exit:
  - NAV-settings
failures:
  - failure: "spend can't load"
    recovery: "Try again"
cost_of_mistake: medium
frequency: weekly
device: "desktop and phone"
success_measure: "Sean can say this week's spend from the page in 10 seconds, checked 2027-01-31"
out_of_scope:
  - "Billing"
required_elements:
  - heading: "Spend"
  - chart: "Each day"
  - table: "By job, By alias"
  - group: "Caps"
panels:
  - name: "Each day"
    decision: "Am I near the cap?"
  - name: "By job"
    decision: "What costs most?"
decisions:
  - decision: "Show spend as a chart, not a paragraph"
    cites: [INS-0007]
  - decision: "Caps are enforced"
    cites: [ASM-0003]
---

# SCR-spend

`/spend`. `spend/spend-page.tsx`. The sitemap's parent is Settings.
