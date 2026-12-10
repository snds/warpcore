---
# Screen brief (G0), inferred from the built screen (main, 2026-12-09). A person confirms it.
id: SCR-library
nav: NAV-library
origin: inferred
experience_purpose: reading
primary_role: ROLE-practitioner
jobs:
  - JOB-09
tasks:
  - id: TASK-SCR-library.1
    goal: "Find a doc"
    step_target: 2
    walkthrough: apps/web/e2e/walk-docs.e2e.ts
  - id: TASK-SCR-library.2
    goal: "Filter by kind"
    step_target: 1
    walkthrough: apps/web/e2e/walk-docs.e2e.ts
  - id: TASK-SCR-library.3
    goal: "Open a doc"
    step_target: 1
    walkthrough: apps/web/e2e/walk-docs.e2e.ts
data:
  - object: OBJ-artifact
    volume: "typical 50, max 5000"
states:
  loading: "Skeleton rows"
  empty: "\"No docs yet\" with New doc"
  error: "\"The Library couldn't be loaded\" with Try again"
  partial: "\"Nothing here matches. Try another filter.\""
  no_permission: "Not applicable: one person's own docs"
entry:
  - NAV-home
exit:
  - NAV-doc
failures:
  - failure: "the Library can't load"
    recovery: "Try again"
cost_of_mistake: low
frequency: weekly
device: "desktop and phone"
success_measure: "A doc from last month is found in under 20 seconds, checked 2027-01-31"
out_of_scope:
  - "Editing several docs at once"
required_elements:
  - heading: "Library"
  - list: "docs"
  - filter: "kind"
panels:
  - name: "Doc list"
    decision: "Which doc do I open?"
decisions:
  - decision: "One Library across projects in the sidebar"
    cites: [ASM-0002]
---

# SCR-library

`/docs`. `docs/docs-list.tsx`. The design core put Library inside each project; the build has a global one (see context Conflicts).
