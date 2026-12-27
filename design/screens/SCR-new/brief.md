---
# Screen brief (G0), inferred from the built screen (main, 2026-12-09). A person confirms it.
id: SCR-new
nav: NAV-new
origin: inferred
experience_purpose: operational
primary_role: ROLE-practitioner
jobs:
  - JOB-01
  - JOB-06
tasks:
  - id: TASK-SCR-new.1
    goal: "Ask a question in one step"
    step_target: 1
    walkthrough: apps/web/e2e/walk-chats.e2e.ts
  - id: TASK-SCR-new.2
    goal: "Pick a model or a way to start before sending"
    step_target: 2
    walkthrough: apps/web/e2e/walk-chats.e2e.ts
data:
  - object: OBJ-conversation
    volume: "one new conversation"
states:
  loading: "The box shows at once; nothing waits on the network"
  empty: "The box with the ways to start in one row above it"
  error: "With no model connected, the box's place says to connect one"
  partial: "Not applicable: nothing on this screen is read in parts"
  no_permission: "Not applicable: a person always may start their own chat"
entry:
  - NAV-home
  - NAV-chats
exit:
  - NAV-chat
failures:
  - failure: "sending fails"
    recovery: "the message stays in the box with Try again"
  - failure: "no model is connected"
    recovery: "the box's place offers to connect one"
cost_of_mistake: low
frequency: daily
device: "desktop and phone"
success_measure: "A question is sent within 5 seconds of opening, checked 2027-01-31"
out_of_scope:
  - "Choosing a project before asking"
  - "Attaching a file: the box has no way to attach yet (Sean, 2026-12-09)"
required_elements:
  - field: "the box"
  - field: "the repo and branch"
  - action: "Send"
  - group: "ways to start"
panels:
  - name: "Ways to start"
    decision: "Is this a chat or a doc?"
decisions:
  - decision: "Ask without starting a project first"
    cites: [INS-0003]
  - decision: "The box sits where it sits in a chat, so it never moves"
    cites: [INS-0007]
---

# SCR-new

`/new`, the empty chat. Drawn by `chat/conversation.tsx` with `NewChatChoices`.
