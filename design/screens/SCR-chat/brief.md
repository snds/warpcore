---
# Screen brief (G0), inferred from the built screen (main, 2026-12-09). A person confirms it.
id: SCR-chat
nav: NAV-chat
origin: inferred
experience_purpose: operational
primary_role: ROLE-practitioner
jobs:
  - JOB-01
tasks:
  - id: TASK-SCR-chat.1
    goal: "Read the answer and its sources"
    step_target: 1
    walkthrough: apps/web/e2e/walk-chat.e2e.ts
  - id: TASK-SCR-chat.2
    goal: "Reply or continue a stopped answer"
    step_target: 1
    walkthrough: apps/web/e2e/walk-chat.e2e.ts
  - id: TASK-SCR-chat.3
    goal: "Open what the chat made beside it"
    step_target: 2
    walkthrough: apps/web/e2e/walk-chat.e2e.ts
data:
  - object: OBJ-conversation
    volume: "typical 50 messages, max several thousand"
  - object: OBJ-artifact
    volume: "typical 0 to 10 per chat"
states:
  loading: "Skeleton rows where the messages go"
  empty: "A chat with no messages opens as the empty box"
  error: "\"This chat isn't here\" with New chat, or under the newest message: Try again or Continue"
  partial: "Messages already kept show offline; sends queue and go once back"
  no_permission: "A chat another person owns is not reachable; each person has their own account"
entry:
  - NAV-chats
  - NAV-new
  - NAV-project
  - NAV-search
exit:
  - NAV-doc
  - NAV-task
  - NAV-task/review
  - NAV-project
  - NAV-notes
failures:
  - failure: "the answer fails part way"
    recovery: "Try again or Continue under the newest message"
  - failure: "the network drops"
    recovery: "the reply resumes when the network is back"
cost_of_mistake: medium
frequency: daily
device: "desktop and phone"
success_measure: "A dropped answer is resumed with one tap, checked 2027-01-31"
out_of_scope:
  - "Editing a doc inside the chat column"
required_elements:
  - heading: "chat title"
  - list: "messages"
  - field: "the box"
  - action: "Send"
panels:
  - name: "Beside pane"
    decision: "Do I need to see what this chat made while I keep talking?"
decisions:
  - decision: "Phone sends queue offline and go once back"
    cites: [INS-0005]
  - decision: "Mechanism words stay behind Details"
    cites: [ASM-0004]
---

# SCR-chat

`/c/<chat>`, with `?beside=` for the pane. `chat/conversation.tsx`, `chat/beside-pane.tsx`.
