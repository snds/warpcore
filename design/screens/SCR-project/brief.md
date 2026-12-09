---
# Screen brief (G0), inferred from the built screen (main, 2026-12-09). A person confirms it.
id: SCR-project
nav: NAV-project
origin: inferred
experience_purpose: operational
primary_role: ROLE-practitioner
jobs:
  - JOB-02
  - JOB-11
tasks:
  - id: TASK-SCR-project.1
    goal: "See this project's open chats and tasks"
    step_target: 1
    walkthrough: apps/web/e2e/walk-projects.e2e.ts
  - id: TASK-SCR-project.2
    goal: "Open the project's chat"
    step_target: 1
    walkthrough: apps/web/e2e/walk-projects.e2e.ts
  - id: TASK-SCR-project.3
    goal: "See what the project knows"
    step_target: 2
    walkthrough: apps/web/e2e/walk-projects.e2e.ts
data:
  - object: OBJ-project
    volume: "one"
  - object: OBJ-conversation
    volume: "typical 20 per project"
  - object: OBJ-task
    volume: "typical 20 open"
  - object: OBJ-note
    volume: "typical 100"
states:
  loading: "Skeleton rows"
  empty: "\"Nothing open. Chats and tasks in this project show here.\""
  error: "\"The project's chat couldn't open. Try again.\" as a toast; a failed project read shows \"This project couldn't be loaded\" with Try again"
  partial: "Open and Done show apart; Done waits behind its own tab"
  no_permission: "Not applicable: one person's own project"
entry:
  - NAV-projects
  - NAV-home
exit:
  - NAV-chat
  - NAV-task
  - NAV-notes
  - NAV-project/settings
failures:
  - failure: "the project chat can't open"
    recovery: "toast with Try again"
cost_of_mistake: medium
frequency: daily
device: "desktop and phone"
success_measure: "Sean opens the right thread from the project page in one tap, checked 2027-01-31"
out_of_scope:
  - "Linked projects (T7)"
required_elements:
  - heading: "project name"
  - list: "threads"
  - tab: "Context"
  - action: "project chat"
panels:
  - name: "Threads"
    decision: "Which chat or task in this project needs me?"
  - name: "Context"
    decision: "What does this project know?"
decisions:
  - decision: "Threads sit in the content area; the sidebar lists projects only"
    cites: [INS-0001]
  - decision: "A project's context stays its own"
    cites: [INS-0001]
---

# SCR-project

`/projects/<id>` with `?view=context`. `projects/project-page.tsx`, `project-threads.tsx`.
