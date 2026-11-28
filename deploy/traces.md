# Traces

Traces show what happened inside a chat reply or a task, step by step: each model call, each tool call, and each
task step, with how long it took, which model answered, the tokens and the cost. They're for finding out why a
reply was slow or a task stalled. Landscape review pick 1.

## What a trace holds

- **Kept:** names (alias, model, tool, engine), counts (tokens, tool calls, steps, notes used), timings, cost, and
  how each part ended (done, cancelled, or a short failure code).
- **Never kept:** anyone's words. Not the person's messages, not the model's answer, not a tool's arguments or
  result. Those stay in Postgres, where deleting a chat deletes them. A test checks this.

Each reply is one trace, named `reply`, with `chat <alias>` and `tool <name>` spans inside. Each task run is one
trace, `task run`, with a `task step` span per step. Both carry `session.id`, so Phoenix's Sessions view groups a
chat's replies and tasks together.

Model calls a task's agent makes from inside its VM go straight to the gateway, so they aren't in the task's trace
yet. Turning on LiteLLM's own OpenTelemetry output would add them; that's a later step, since the gateway image
is pinned and upgraded only on purpose.

## How it's built

The API sends spans as OpenTelemetry's OTLP over HTTP, as JSON (`apps/api/src/telemetry.ts`), to
`OTEL_EXPORTER_OTLP_ENDPOINT`. It's a small exporter of its own, not the OpenTelemetry SDK. Attribute names
follow OpenTelemetry's GenAI conventions. Empty endpoint: tracing is off and costs nothing. A collector that's
down never slows a reply: spans wait (up to 2,000), the log says so once, and they go when it's back.

The viewer is Phoenix (Arize), one container that reads OTLP directly. Its license is source-available
(Elastic License 2.0): fine for running it yourself, not for reselling it.

## Turn it on (on Unraid)

1. In `deploy/.env`, set:
   - `TRACES_IMAGE=arizephoenix/phoenix:<version>` (a version tag or digest, never `latest`)
   - `OTEL_EXPORTER_OTLP_ENDPOINT=http://traces:6006`
   - add `traces` to `COMPOSE_PROFILES`
2. Run `docker compose -f deploy/warpcore.yaml up -d traces api`.
3. Open the console through an SSH tunnel to port 8094 on the server, or give it a Cloudflare Access hostname
   of its own.

## Turn it off

Empty `OTEL_EXPORTER_OTLP_ENDPOINT`, take `traces` out of `COMPOSE_PROFILES`, and run
`docker compose -f deploy/warpcore.yaml up -d api` then `docker compose -f deploy/warpcore.yaml rm -sf traces`.
Its data is in `traces/` in Warpcore's data folder; delete that folder to forget every trace.
