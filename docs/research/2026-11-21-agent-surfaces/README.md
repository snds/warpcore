# Agent surfaces teardown (2026-11-21)

A teardown of 39 agent chat surfaces against Warpcore, made with REA (static analysis of shipped apps) plus source and docs. Nothing was launched or signed in to.

- **Live report:** https://claude.ai/artifact/BMizX9h9tcCQcbPJmkDhHF (private to Sean). `report.html` is the same page; serve this folder over HTTP to view it offline (it fetches `feature-map.json`, `journeys.json` and `reports/*.md`; move `design-and-journeys.md` and `synapse-integration.md` into `docs/` beside it, as the published copy does).
- **Design and journeys:** [design-and-journeys.md](design-and-journeys.md): principles, places, object model, states, naming, memory, coordination, phone, 33 journeys, roadmap, 31 open decisions.
- **Synapse boundary:** [synapse-integration.md](synapse-integration.md): where Synapse plugs in, where it stays out, and the Synapse changes needed.
- **Feature map:** `feature-map.json` (260 features × 39 surfaces, with Warpcore today and target) and [feature-map-notes.md](feature-map-notes.md).
- **Per-surface reports:** [reports/](reports/).

Status: proposal. The coordinator/brain split is Sean's direction (2026-11-21); its details wait on decisions K1–K4. "The chat-root rule" names the engineering-plan rule that a chat is the root of everything; it is not README D7.
