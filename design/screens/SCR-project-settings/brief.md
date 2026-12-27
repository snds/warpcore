---
# Screen brief (G0), inferred from the built screen (main, 2026-12-09). A person confirms it.
id: SCR-project-settings
nav: NAV-project/settings
origin: inferred
experience_purpose: operational
primary_role: ROLE-practitioner
jobs:
  - JOB-11
tasks:
  - id: TASK-SCR-project-settings.1
    goal: "Change the project's name or look"
    step_target: 2
    walkthrough: apps/web/e2e/walk-project-settings.e2e.ts
  - id: TASK-SCR-project-settings.2
    goal: "Add a repo or folder"
    step_target: 4 # Repos, open the list, pick, Add: nobody has to remember an address (2026-12-24)
    walkthrough: apps/web/e2e/walk-project-settings.e2e.ts
  - id: TASK-SCR-project-settings.3
    goal: "Make the project inactive"
    step_target: 3
    walkthrough: apps/web/e2e/walk-project-settings.e2e.ts
data:
  - object: OBJ-project
    volume: "one"
  - object: OBJ-automation
    volume: "typical 0 to 5"
states:
  loading: "Skeleton rows"
  empty: "\"No automations here yet\" in Automations; other sections always have fields"
  error: "\"<project> couldn't be changed. Try again.\" as a toast"
  partial: "Each section loads on its own"
  no_permission: "Not applicable: one person's own project"
entry:
  - NAV-project
exit:
  - NAV-project
failures:
  - failure: "a change fails to save"
    recovery: "toast with Try again; the field keeps what was typed"
cost_of_mistake: high
frequency: monthly
device: "desktop and phone"
success_measure: "Danger zone actions are never done by mistake: zero undo requests, checked 2027-02-28"
out_of_scope:
  - "Per-person permissions"
required_elements:
  - nav: "General, Instructions, Repos and folders, Context, Connectors, Notifications, Automations, Danger zone"
panels:
  - name: "Sections"
    decision: "Which part of this project am I changing?"
decisions:
  - decision: "Settings sections live on their own page with fixed names"
    cites: [ASM-0002]
---

# SCR-project-settings

`/projects/<id>/settings/<section>`. `projects/project-settings.tsx`.
