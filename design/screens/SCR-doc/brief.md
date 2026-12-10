---
# Screen brief (G0), inferred from the built screen (main, 2026-12-09). A person confirms it.
id: SCR-doc
nav: NAV-doc
origin: inferred
experience_purpose: reading
primary_role: ROLE-practitioner
jobs:
  - JOB-09
tasks:
  - id: TASK-SCR-doc.1
    goal: "Read the doc"
    step_target: 1
    walkthrough: apps/web/e2e/walk-docs.e2e.ts
  - id: TASK-SCR-doc.2
    goal: "Edit it"
    step_target: 1
    walkthrough: apps/web/e2e/walk-docs.e2e.ts
  - id: TASK-SCR-doc.3
    goal: "See what changed"
    step_target: 2
    walkthrough: apps/web/e2e/walk-docs.e2e.ts
data:
  - object: OBJ-artifact
    volume: "one doc, typical 2,000 words"
states:
  loading: "The doc's head with a skeleton body"
  empty: "A new doc opens with its title field ready"
  error: "\"This doc couldn't be loaded\" with Try again, or \"This doc isn't here any more\""
  partial: "Offline, the doc shows what was kept and saves edits when back"
  no_permission: "Not applicable: one person's own docs"
entry:
  - NAV-library
  - NAV-chat
exit:
  - NAV-library
  - NAV-chat
failures:
  - failure: "the doc can't load"
    recovery: "Try again"
  - failure: "the doc was deleted"
    recovery: "say so plainly"
cost_of_mistake: medium
frequency: weekly
device: "desktop and phone"
success_measure: "No edit is lost across a dropped network, checked 2027-02-28"
out_of_scope:
  - "Suggestions and agent comments (later)"
required_elements:
  - heading: "doc title"
  - body: "the doc"
  - tab: "Changes"
panels:
  - name: "Changes"
    decision: "What changed since I last looked?"
decisions:
  - decision: "Show state, not prose: a gone doc says so in one line"
    cites: [INS-0007]
---

# SCR-doc

`/docs/<id>`. `docs/doc-reader.tsx`.
