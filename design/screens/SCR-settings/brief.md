---
# Screen brief (G0), inferred from the built screen (main, 2026-12-09). A person confirms it.
id: SCR-settings
nav: NAV-settings
origin: inferred
experience_purpose: operational
primary_role: ROLE-newcomer
jobs:
  - JOB-08
  - JOB-07
tasks:
  - id: TASK-SCR-settings.1
    goal: "Connect a model provider"
    step_target: 3
    walkthrough: apps/web/e2e/walk-settings.e2e.ts
  - id: TASK-SCR-settings.2
    goal: "Change appearance"
    step_target: 1
    walkthrough: apps/web/e2e/walk-settings.e2e.ts
  - id: TASK-SCR-settings.3
    goal: "Check the version and update"
    step_target: 2
    walkthrough: apps/web/e2e/walk-settings.e2e.ts
data:
  - object: OBJ-computer
    volume: "typical 3"
  - object: OBJ-project
    volume: "for imports"
states:
  loading: "Each section's rows fill in"
  empty: "Models with none connected offers Add provider"
  error: "\"Couldn't load the providers\" or \"Couldn't load the sources\" with Try again"
  partial: "Each section loads on its own"
  no_permission: "Not applicable: one person's own settings"
entry:
  - NAV-home
exit:
  - NAV-spend
failures:
  - failure: "a provider fails to connect"
    recovery: "say what failed and keep what was typed"
cost_of_mistake: medium
frequency: monthly
device: "desktop and phone"
success_measure: "A newcomer connects a provider without help, checked 2027-02-15"
out_of_scope:
  - "Per-project settings (own page)"
required_elements:
  - nav: "Profile, General, Past work, About, Providers, Connectors, Tasks"
panels:
  - name: "Sections"
    decision: "What am I setting up?"
decisions:
  - decision: "Plain toggles first; grants and pins behind Details"
    cites: [ASM-0004]
---

# SCR-settings

`/settings/<section>`. `settings/settings-page.tsx`.
