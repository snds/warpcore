---
# Screen brief (G0), inferred from the built screen (main, 2026-12-09). A person confirms it.
id: SCR-notes
nav: NAV-notes
origin: inferred
experience_purpose: reading
primary_role: ROLE-practitioner
jobs:
  - JOB-01
tasks:
  - id: TASK-SCR-notes.1
    goal: "Read what a project knows"
    step_target: 1
    walkthrough: apps/web/e2e/walk-notes.e2e.ts
  - id: TASK-SCR-notes.2
    goal: "Accept or reject a proposed change"
    step_target: 2
    walkthrough: apps/web/e2e/walk-notes.e2e.ts
  - id: TASK-SCR-notes.3
    goal: "Open a cited stretch"
    step_target: 1
    walkthrough: apps/web/e2e/walk-notes.e2e.ts
data:
  - object: OBJ-note
    volume: "typical 100 per project"
states:
  loading: "Skeleton rows"
  empty: "\"No notes yet\""
  error: "\"Notes couldn't be loaded\" with Try again; \"Those lines aren't in this note any more.\""
  partial: "Proposals waiting on you show above the notes"
  no_permission: "Not applicable: one person's own notes"
entry:
  - NAV-project
  - NAV-chat
  - NAV-workspace
exit:
  - NAV-project
failures:
  - failure: "a cited stretch moved"
    recovery: "say so and open the note at the top"
cost_of_mistake: medium
frequency: weekly
device: "desktop and phone"
success_measure: "Every accepted proposal can be undone, checked 2027-02-28"
out_of_scope:
  - "Writing notes by hand here"
required_elements:
  - heading: "Notes"
  - group: "Needs you"
  - group: "Changed lately"
panels:
  - name: "Needs you"
    decision: "Do I accept this change to what the project knows?"
  - name: "Changed lately"
    decision: "What did the project learn?"
decisions:
  - decision: "Every change is a proposal with a diff and an undo"
    cites: [INS-0006]
---

# SCR-notes

`/notes?project=<id>|me`. `notes/notes-page.tsx`. Its group was renamed from "Waiting on you" to "Needs you" on 2026-12-09, to match Home.
