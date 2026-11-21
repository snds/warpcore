# Production readiness

<!-- Generated from 02-shared-references/production-readiness.json for kind=app flags=accounts,ai,data-store,deployed,desktop,mobile,ui. Mark each line [x] + '-- evidence:', [~] + '-- n/a: reason', or leave [ ] + '-- deferred: reason -- revisit: YYYY-MM-DD'. Blockers cannot be deferred. Regenerate after changing flags: init --readiness-only. -->

## Delivery

- [ ] PR-DEL-01 Add CI/CD
- [ ] PR-DEL-02 Add unit tests
- [ ] PR-DEL-03 Add smoke tests
- [ ] PR-DEL-04 Add regression tests
- [ ] PR-DEL-05 Create a staging environment
- [ ] PR-DEL-06 Have a rollback plan for bad deploys (blocker)

## Security

- [ ] PR-SEC-01 Check auth on every endpoint (blocker)
- [ ] PR-SEC-02 Run a dependency audit
- [ ] PR-SEC-03 Keep secrets out of the repo (blocker)
- [ ] PR-SEC-04 Rotate any keys that leaked (blocker)
- [ ] PR-SEC-05 Add rate limiting
- [ ] PR-SEC-06 Validate input on the server (blocker)
- [ ] PR-SEC-07 User A cannot read or change User B's data (blocker)
- [ ] PR-SEC-09 A threat review is written and current for this release (blocker)

## Operations

- [ ] PR-OPS-01 Add alerting
- [ ] PR-OPS-02 Include performance monitoring
- [ ] PR-OPS-03 Add error tracking
- [ ] PR-OPS-04 Add logging
- [ ] PR-OPS-05 Set up uptime monitoring
- [ ] PR-OPS-06 Create analytics

## Data

- [ ] PR-DAT-01 Back up your database (blocker)
- [ ] PR-DAT-02 Actually test a restore (blocker)
- [ ] PR-DAT-03 Set up caching

## Cost

- [ ] PR-CST-01 Set spend caps and billing alerts

## Web

- [ ] PR-WEB-04 Optimize images
- [ ] PR-WEB-05 Test on slow networks

## Accounts

- [ ] PR-ACC-01 Make sure password reset works (blocker)
- [ ] PR-ACC-03 Let users delete their account and data (blocker)
- [ ] PR-ACC-04 Add a privacy policy and terms

## Ai

- [ ] PR-AI-01 Write evals
- [ ] PR-AI-02 Test for prompt injection (blocker)
- [ ] PR-AI-03 Add a fallback for when the model API goes down
- [ ] PR-AI-04 Handle token limits and context overflow

## Experience

- [ ] PR-UX-01 Build real 404, 500, empty, and loading states
- [ ] PR-UX-02 Make it accessible
- [ ] PR-UX-03 Test on multiple devices

## Desktop

- [ ] PR-DSK-01 Sign and notarize installers (blocker)
- [ ] PR-DSK-02 Updates verify signatures before installing (blocker)
- [ ] PR-DSK-03 Install, upgrade, and uninstall leave a clean machine

## Docs

- [ ] PR-DOC-01 Write a README so future you knows how it works
- [ ] PR-DOC-02 A fresh clone runs with the documented commands
