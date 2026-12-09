---
# Screen brief (G0), inferred from the built screen (main, 2026-12-09). A person confirms it.
id: SCR-search
nav: NAV-search
origin: inferred
experience_purpose: operational
primary_role: ROLE-practitioner
jobs:
  - JOB-03
tasks:
  - id: TASK-SCR-search.1
    goal: "Find a chat, doc or task by words"
    step_target: 2
    walkthrough: apps/web/e2e/walk-chats.e2e.ts
  - id: TASK-SCR-search.2
    goal: "Ask about it in a new chat"
    step_target: 2
    walkthrough: apps/web/e2e/walk-chats.e2e.ts
  - id: TASK-SCR-search.3
    goal: "Narrow to one kind"
    step_target: 1
    walkthrough: apps/web/e2e/walk-chats.e2e.ts
data:
  - object: OBJ-conversation
    volume: "all"
  - object: OBJ-artifact
    volume: "all"
  - object: OBJ-task
    volume: "all"
  - object: OBJ-automation
    volume: "all"
states:
  loading: "Each section shows skeleton rows while it searches"
  empty: "\"Nothing matches. Try fewer or different words.\""
  error: "\"<section> couldn't be searched. Check your connection and try again.\" with Try again, for that section alone"
  partial: "Sections that answered show; a failed one says so alone"
  no_permission: "Not applicable: one person's own things"
entry:
  - NAV-home
exit:
  - NAV-chat
  - NAV-doc
  - NAV-task
failures:
  - failure: "one section fails"
    recovery: "that section alone shows Try again"
cost_of_mistake: low
frequency: daily
device: "desktop and phone"
success_measure: "The best match is the one opened in 7 of 10 searches, checked 2027-02-28"
out_of_scope:
  - "Searching other people's work"
required_elements:
  - field: "search"
  - group: "Best match"
  - groups: "Chats, Canvases, Automations"
  - action: "Ask about this in a new chat"
panels:
  - name: "Best match"
    decision: "Is this the one?"
  - name: "Sections"
    decision: "Where else does it show up?"
decisions:
  - decision: "A failed section never holds up the others"
    cites: [INS-0007]
---

# SCR-search

`/search?q=`. `search/search-page.tsx`.
