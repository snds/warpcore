---
# Screen brief (G0), inferred from the built screen (main, 2026-12-09). A person confirms it.
id: SCR-workspace
nav: NAV-workspace
origin: inferred
experience_purpose: reading
primary_role: ROLE-expert
jobs:
  - JOB-03
tasks:
  - id: TASK-SCR-workspace.1
    goal: "See the state of my own workspace"
    step_target: 1
    walkthrough: apps/web/e2e/walk-notes.e2e.ts
  - id: TASK-SCR-workspace.2
    goal: "Open an item that needs attention"
    step_target: 2
    walkthrough: apps/web/e2e/walk-notes.e2e.ts
  - id: TASK-SCR-workspace.3
    goal: "Open upkeep in Synapse"
    step_target: 1
    walkthrough: apps/web/e2e/walk-notes.e2e.ts
data:
  - object: OBJ-note
    volume: "the workspace's items"
states:
  loading: "A skeleton card"
  empty: "Without Synapse, this page isn't offered"
  error: "Synapse unreachable: say so with the time last seen"
  partial: "Items Synapse returned show; the rest say they're unknown"
  no_permission: "Not applicable: one person's own workspace"
entry:
  - NAV-settings
exit:
  - NAV-notes
failures:
  - failure: "Synapse is off"
    recovery: "show the last known state with its time"
cost_of_mistake: low
frequency: weekly
device: "desktop"
success_measure: "Sean sees whether his workspace needs upkeep in one look, checked 2027-02-28"
out_of_scope:
  - "Editing the workspace here"
required_elements:
  - heading: "Workspace"
  - list: "items that need attention"
panels:
  - name: "Workspace glance"
    decision: "Does my workspace need upkeep?"
decisions:
  - decision: "Synapse's glance joins only when Synapse is here"
    cites: [INS-0006]
---

# SCR-workspace

`/workspace`. `workspace/glance.tsx` (Synapse tray design G13). States are inferred from the glance and need a look at the running page.
