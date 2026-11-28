import { AsyncLocalStorage } from "node:async_hooks";
import { randomBytes } from "node:crypto";

/**
 * Traces: what happened inside a reply or a task, step by step (landscape review pick 1).
 *
 * Spans go out as OpenTelemetry's OTLP over HTTP, as JSON, to `OTEL_EXPORTER_OTLP_ENDPOINT` (Phoenix on the
 * server). No endpoint, no tracing: every call here is then a no-op that costs nothing.
 *
 * Written here rather than taken from the OpenTelemetry SDK: the wire format is small and stable, and the SDK
 * is a dozen packages for the same job. Attribute names follow OpenTelemetry's GenAI conventions, plus
 * OpenInference's `session.id`, which Phoenix uses to group a chat's traces.
 *
 * Spans carry names, counts, durations and outcomes only. Never a person's words, a model's words, a tool's
 * arguments or its result: those stay in Postgres, where deleting a chat deletes them.
 */

export type AttrValue = string | number | boolean;
export type Attrs = Record<string, AttrValue | null | undefined>;

export type Span = {
  readonly traceId: string;
  readonly spanId: string;
  set(attrs: Attrs): void;
  /** Ends the span once; later calls do nothing. `error` marks it failed, with a short code, never a message. */
  end(error?: string): void;
};

export type Tracer = {
  readonly enabled: boolean;
  /** Starts a span under the current one (or a new trace). It is current only inside `within`. */
  start(name: string, attrs?: Attrs, kind?: SpanKind): Span;
  /** Runs `fn` with `span` as the parent of any span started inside it, across awaits. */
  within<T>(span: Span, fn: () => T): T;
  /** `start`, `within` and `end` in one, for work that finishes when `fn` settles. */
  run<T>(name: string, attrs: Attrs, fn: (span: Span) => Promise<T>, kind?: SpanKind): Promise<T>;
  /** Sends what's waiting. For shutdown and tests. */
  flush(): Promise<void>;
};

/** OTLP's span kinds: internal work, and a call out to another service. */
export const SpanKind = { internal: 1, client: 3 } as const;
export type SpanKind = (typeof SpanKind)[keyof typeof SpanKind];

const noopSpan: Span = { traceId: "", spanId: "", set() {}, end() {} };

export const noopTracer: Tracer = {
  enabled: false,
  start: () => noopSpan,
  within: (_span, fn) => fn(),
  run: (_name, _attrs, fn) => fn(noopSpan),
  flush: async () => {},
};

type Finished = {
  traceId: string;
  spanId: string;
  parentSpanId?: string;
  name: string;
  kind: SpanKind;
  startTimeUnixNano: string;
  endTimeUnixNano: string;
  attributes: { key: string; value: Record<string, unknown> }[];
  status: { code: 1 | 2; message?: string };
};

export type TracerOptions = {
  /** OTLP base address, such as `http://traces:6006`. `/v1/traces` is added. */
  endpoint: string;
  service: string;
  version?: string;
  fetch?: typeof fetch;
  /** Send once this many spans wait, or after `flushMs`, whichever is first. */
  batch?: number;
  flushMs?: number;
  /** Spans kept while the collector is down. Older ones are dropped first. */
  maxQueued?: number;
};

const hex = (bytes: number) => randomBytes(bytes).toString("hex");
/** Wall-clock time in nanoseconds, from a monotonic clock so a span never ends before it starts. */
const nowNanos = () => BigInt(Math.round((performance.timeOrigin + performance.now()) * 1_000_000)).toString();

function attrValue(value: AttrValue): Record<string, unknown> {
  if (typeof value === "boolean") return { boolValue: value };
  if (typeof value === "number") return Number.isInteger(value) ? { intValue: String(value) } : { doubleValue: value };
  return { stringValue: value };
}

function toAttributes(attrs: Attrs) {
  return Object.entries(attrs)
    .filter((entry): entry is [string, AttrValue] => entry[1] !== null && entry[1] !== undefined)
    .map(([key, value]) => ({ key, value: attrValue(value) }));
}

export function createTracer(options: TracerOptions): Tracer {
  const url = `${options.endpoint.replace(/\/+$/, "")}/v1/traces`;
  const doFetch = options.fetch ?? fetch;
  const batch = options.batch ?? 64;
  const maxQueued = options.maxQueued ?? 2_000;
  const current = new AsyncLocalStorage<Span>();
  let queue: Finished[] = [];
  let sending: Promise<void> = Promise.resolve();
  let warned = false;

  const resource = {
    attributes: toAttributes({ "service.name": options.service, "service.version": options.version ?? null }),
  };

  function send(): Promise<void> {
    if (queue.length === 0) return sending;
    const spans = queue;
    queue = [];
    const body = JSON.stringify({ resourceSpans: [{ resource, scopeSpans: [{ scope: { name: "warpcore" }, spans }] }] });
    sending = sending.then(async () => {
      try {
        const response = await doFetch(url, { method: "POST", headers: { "content-type": "application/json" }, body, signal: AbortSignal.timeout(5_000) });
        if (!response.ok) throw new Error(`status ${response.status}`);
        warned = false;
      } catch (err) {
        // A collector that's down never stops a reply. Say so once, then keep the newest spans for the next try.
        if (!warned) console.error(`traces not sent: ${err instanceof Error ? err.message : "unknown"}`);
        warned = true;
        queue = [...spans, ...queue].slice(-maxQueued);
      }
    });
    return sending;
  }

  const timer = setInterval(() => void send(), options.flushMs ?? 2_000);
  timer.unref();

  function start(name: string, attrs: Attrs = {}, kind: SpanKind = SpanKind.internal): Span {
    const parent = current.getStore();
    const traceId = parent?.traceId || hex(16);
    const spanId = hex(8);
    const startTimeUnixNano = nowNanos();
    const all: Attrs = { ...attrs };
    let ended = false;
    return {
      traceId,
      spanId,
      set(more) {
        Object.assign(all, more);
      },
      end(error) {
        if (ended) return;
        ended = true;
        queue.push({
          traceId,
          spanId,
          ...(parent?.spanId ? { parentSpanId: parent.spanId } : {}),
          name,
          kind,
          startTimeUnixNano,
          endTimeUnixNano: nowNanos(),
          attributes: toAttributes(error ? { ...all, "error.type": error } : all),
          status: error ? { code: 2, message: error } : { code: 1 },
        });
        if (queue.length > maxQueued) queue = queue.slice(-maxQueued);
        if (queue.length >= batch) void send();
      },
    };
  }

  return {
    enabled: true,
    start,
    within: (span, fn) => current.run(span, fn),
    async run(name, attrs, fn, kind) {
      const span = start(name, attrs, kind);
      try {
        const result = await current.run(span, () => fn(span));
        span.end();
        return result;
      } catch (err) {
        span.end(errorType(err));
        throw err;
      }
    },
    flush: send,
  };
}

/** A short, safe code for a failure: an error's `code` or its class name, never its message. */
export function errorType(err: unknown): string {
  if (err && typeof err === "object" && "code" in err && typeof err.code === "string") return err.code;
  if (err instanceof Error) return err.name === "AbortError" ? "cancelled" : err.name;
  return "unknown";
}

/** The tracer for this process, from the environment. */
export function tracerFromEnv(source: Record<string, string | undefined> = process.env, version?: string): Tracer {
  const endpoint = source.OTEL_EXPORTER_OTLP_ENDPOINT?.trim();
  if (!endpoint) return noopTracer;
  if (!/^https?:\/\//.test(endpoint)) {
    console.error("OTEL_EXPORTER_OTLP_ENDPOINT must start with http:// or https://; traces are off");
    return noopTracer;
  }
  return createTracer({ endpoint, service: source.OTEL_SERVICE_NAME?.trim() || "warpcore-api", ...(version ? { version } : {}) });
}

/** The process's tracer, like OpenTelemetry's global one: set once at start, read wherever work happens. */
let processTracer: Tracer = noopTracer;
export const tracer = (): Tracer => processTracer;
export function useTracer(next: Tracer) {
  processTracer = next;
}
