---
# Screen brief (G0), inferred from the built screen (main, 2026-12-09). A person confirms it.
id: SCR-projects
nav: NAV-projects
origin: inferred
experience_purpose: operational
primary_role: ROLE-practitioner
jobs:
  - JOB-02
tasks:
  - id: TASK-SCR-projects.1
    goal: "Open a project"
    step_target: 1
  - id: TASK-SCR-projects.2
    goal: "Make a new project"
    step_target: 2
  - id: TASK-SCR-projects.3
    goal: "Find an inactive project"
    step_target: 2
data:
  - object: OBJ-project
    volume: "typical 10, max 100"
states:
  loading: "Skeleton rows"
  empty: "\"No projects yet. Make one with New project, or move a chat into one.\""
  error: "Projects come with the chat list; when that can't load, \"Projects couldn't be loaded\" with Try again (not built: see notes)"
  partial: "Active projects show; inactive ones wait in their own list"
  no_permission: "Not applicable: one person's own projects"
entry:
  - NAV-home
exit:
  - NAV-project
failures:
  - failure: "the project list can't load"
    recovery: "say so with Try again"
cost_of_mistake: low
frequency: weekly
device: "phone (desktop lists projects in the sidebar)"
success_measure: "A new project is made in under 30 seconds, checked 2027-01-31"
out_of_scope:
  - "Linking projects"
required_elements:
  - heading: "Projects"
  - list: "projects"
  - action: "New project"
  - link: "Inactive projects"
panels:
  - name: "Project list"
    decision: "Which project am I working in?"
decisions:
  - decision: "The project is the root, a folder in Projects"
    cites: [INS-0001]
---

# SCR-projects

`/projects`, the phone's Projects tab. `projects/projects-page.tsx`.

**Gap:** no error state of its own; a failed read shows the empty list.
