---
# Screen brief (G0), inferred from the built screen (main, 2026-12-09). A person confirms it.
id: SCR-task-new
nav: NAV-tasks/new
origin: inferred
experience_purpose: operational
primary_role: ROLE-practitioner
jobs:
  - JOB-06
tasks:
  - id: TASK-SCR-task-new.1
    goal: "Say what to do and where"
    step_target: 3 # open the repo list, pick, Plan: nobody has to remember an address (2026-12-24)
    walkthrough: apps/web/e2e/walk-tasks.e2e.ts
  - id: TASK-SCR-task-new.2
    goal: "Set the model and the budget cap"
    step_target: 2
    walkthrough: apps/web/e2e/walk-tasks.e2e.ts
  - id: TASK-SCR-task-new.3
    goal: "Get a plan to check"
    step_target: 1
    walkthrough: apps/web/e2e/walk-tasks.e2e.ts
data:
  - object: OBJ-task
    volume: "one new task"
  - object: OBJ-project
    volume: "the project it belongs to"
states:
  loading: "The form shows at once; model and repo lists fill in"
  empty: "An empty form with the project chosen when there is one"
  error: "A field says what's wrong under it; a failed send says so above Plan"
  partial: "Repos or models that can't load show as unavailable"
  no_permission: "Not applicable: a person can always start their own task"
entry:
  - NAV-tasks
  - NAV-chat
  - NAV-home
exit:
  - NAV-task
failures:
  - failure: "the plan can't be made"
    recovery: "keep the form and say why, with Try again"
cost_of_mistake: high
frequency: weekly
device: "desktop (phone shows the same form full screen)"
success_measure: "A task is planned in under a minute, checked 2027-01-31"
out_of_scope:
  - "Splitting work across workers (T5)"
required_elements:
  - field: "task"
  - field: "repo and branch"
  - field: "model"
  - field: "budget cap"
  - action: "Plan"
panels:
  - name: "New task"
    decision: "What should the worker do, where, and for how much?"
decisions:
  - decision: "Spend caps are enforced limits, not requests"
    cites: [ASM-0003]
---

# SCR-task-new

`/tasks/new`. `tasks/new-task.tsx`.
