---
doc_pack: "1.0"
kind: app
flags: [accounts, ai, data-store, deployed, desktop, mobile, ui]
adopted: 2026-11-21
roles:
  trd: docs/plan/TRD.md
  app_flow: APP_FLOW.md
  plan: IMPLEMENTATION_PLAN.md
  testing: TESTING.md
  readiness: PRODUCTION_READINESS.md
  asks: ASKS.md
  decisions: DECISIONS.md
  threats: THREATS.md
phase_pattern: "^(W\d+|INF|MON|T\d+)\s*·\s*(.*)$"
---

# Doc pack

Adopted mid-flight. The roles above point at docs this project already had; nothing was
rewritten. `DOC-PACK.baseline.json` holds the gaps found on the adoption date. Run
`gate --ratchet`: old gaps report as DEBT, new gaps fail, so new phases meet the full
standard. Pay debt down, then `gate --update-baseline` (it only ever removes entries).
Standard: `02-shared-references/doc-pack-standard.md` in the workspace.
