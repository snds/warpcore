---
# Screen brief (G0), inferred from the built screen (main, 2026-12-09). A person confirms it.
id: SCR-chats
nav: NAV-chats
origin: inferred
experience_purpose: operational
primary_role: ROLE-practitioner
jobs:
  - JOB-01
  - JOB-10
tasks:
  - id: TASK-SCR-chats.1
    goal: "Find a chat and open it"
    step_target: 2
    walkthrough: apps/web/e2e/walk-chats.e2e.ts
  - id: TASK-SCR-chats.2
    goal: "Show only unread"
    step_target: 1
    walkthrough: apps/web/e2e/walk-chats.e2e.ts
  - id: TASK-SCR-chats.3
    goal: "Archive chats I'm done with"
    step_target: 2
    walkthrough: apps/web/e2e/walk-chats.e2e.ts
data:
  - object: OBJ-conversation
    volume: "typical 100, max 5000 kept"
states:
  loading: "Skeleton rows"
  empty: "\"No chats yet. Your chats will be listed here.\" with New chat"
  error: "\"Chats couldn't be checked.\" or \"Archived chats couldn't be loaded\" with Try again"
  partial: "\"Nothing here with these options\" with Clear, or \"Nothing unread\" with Show all"
  no_permission: "Not applicable: one person's own chats"
entry:
  - NAV-home
exit:
  - NAV-chat
  - NAV-new
failures:
  - failure: "archived chats fail to load"
    recovery: "Try again on that list alone"
cost_of_mistake: low
frequency: daily
device: "phone (desktop shows it as a column)"
success_measure: "Sean finds a chat from last week in under 15 seconds, checked 2027-01-31"
out_of_scope:
  - "Moving chats between projects in bulk"
required_elements:
  - heading: "Chats"
  - list: "chats"
  - action: "New chat"
  - filter: "unread"
panels:
  - name: "Chat list"
    decision: "Which chat do I go back to?"
decisions:
  - decision: "Unread is a separate mark, not a state"
    cites: [ASM-0005]
  - decision: "Names come from what a chat is about; the person's name wins"
    cites: [INS-0002]
---

# SCR-chats

`/chats`: the list as a screen of its own, where there is no column. `chat/conversation-list.tsx`.
