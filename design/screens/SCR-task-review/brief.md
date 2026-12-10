---
# Screen brief (G0), inferred from the built screen (main, 2026-12-09). A person confirms it.
id: SCR-task-review
nav: NAV-task/review
origin: inferred
experience_purpose: evaluation
primary_role: ROLE-practitioner
jobs:
  - JOB-06
tasks:
  - id: TASK-SCR-task-review.1
    goal: "Read the changes"
    step_target: 2
    walkthrough: apps/web/e2e/walk-tasks.e2e.ts
  - id: TASK-SCR-task-review.2
    goal: "Approve: push or open a PR"
    step_target: 1
    walkthrough: apps/web/e2e/walk-tasks.e2e.ts
  - id: TASK-SCR-task-review.3
    goal: "Reject"
    step_target: 2
    walkthrough: apps/web/e2e/walk-tasks.e2e.ts
data:
  - object: OBJ-task
    volume: "one"
  - object: OBJ-artifact
    volume: "one diff, typical 5 files"
states:
  loading: "The review's head with a skeleton diff"
  empty: "\"Nothing to review. This task has no changes to review.\""
  error: "\"That task isn't here any more\"; a failed approve or reject says why under its button, which stays to try again"
  partial: "Large files fold until opened"
  no_permission: "Not applicable: one person's own tasks"
entry:
  - NAV-task
exit:
  - NAV-tasks
failures:
  - failure: "approve fails to push"
    recovery: "say why under Approve, and keep Approve to try again"
  - failure: "reject fails"
    recovery: "the error shows under Reject"
cost_of_mistake: high
frequency: daily
device: "desktop"
success_measure: "No change is pushed by mistake: every approve names its target, checked 2027-02-28"
out_of_scope:
  - "Commenting on single lines (later)"
required_elements:
  - heading: "Review"
  - tab: "Changes"
  - tab: "Files"
  - action: "Approve names its target"
  - action: "Reject asks first"
panels:
  - name: "Changes"
    decision: "Do I keep these changes?"
decisions:
  - decision: "The main button says what approving does: push, open PR, or approve"
    cites: [INS-0007]
  - decision: "Reject asks first"
    cites: [ASM-0002]
---

# SCR-task-review

`/tasks/<id>/review`. `tasks/task-review.tsx`.
