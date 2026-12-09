---
# Screen brief (G0), inferred from the built screen (main, 2026-12-09). A person confirms it.
id: SCR-task
nav: NAV-task
origin: inferred
experience_purpose: operational
primary_role: ROLE-practitioner
jobs:
  - JOB-06
tasks:
  - id: TASK-SCR-task.1
    goal: "See where the task is"
    step_target: 1
    walkthrough: apps/web/e2e/walk-tasks.e2e.ts
  - id: TASK-SCR-task.2
    goal: "Answer its question or approve its plan"
    step_target: 1
    walkthrough: apps/web/e2e/walk-tasks.e2e.ts
  - id: TASK-SCR-task.3
    goal: "Stop it"
    step_target: 2
    walkthrough: apps/web/e2e/walk-tasks.e2e.ts
data:
  - object: OBJ-task
    volume: "one"
  - object: OBJ-worker
    volume: "one at a time"
  - object: OBJ-approval
    volume: "typical 0 to 3"
states:
  loading: "The task's head with skeleton steps"
  empty: "A planned task shows its plan with Start"
  error: "\"That task isn't here any more\"; a failed step shows in the trace"
  partial: "Steps show live as they arrive"
  no_permission: "Not applicable: one person's own tasks"
entry:
  - NAV-tasks
  - NAV-home
  - NAV-chat
exit:
  - NAV-task/review
failures:
  - failure: "the task fails"
    recovery: "show the failed step with Retry while retries remain"
cost_of_mistake: high
frequency: daily
device: "desktop and phone"
success_measure: "A question from a task is answered within 5 minutes on a weekday, checked 2027-02-28"
out_of_scope:
  - "Editing the task's goal after it starts"
required_elements:
  - heading: "task title"
  - list: "steps"
  - action: "Deny, Allow once, Always, Reply"
panels:
  - name: "Steps"
    decision: "Is it doing the right thing?"
decisions:
  - decision: "Questions are answered in place with Deny, Allow once, Always or Reply"
    cites: [INS-0002]
---

# SCR-task

`/tasks/<id>`. `tasks/tasks-section.tsx`, `task-block.tsx`.
