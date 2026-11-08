import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ReplyEvent } from "@warpcore/contracts";
import { followReply, type Source } from "./follow-reply";
import { reportDown, reportUp, resetConnection } from "./connection";

class FakeSource {
  static opened: FakeSource[] = [];
  readyState = 1;
  closed = false;
  onmessage: Source["onmessage"] = null;
  onerror: Source["onerror"] = null;
  constructor(readonly url: string) {
    FakeSource.opened.push(this);
  }
  close() {
    this.closed = true;
    this.readyState = 2;
  }
  send(id: number, event: ReplyEvent) {
    this.onmessage?.call(this as never, new MessageEvent("message", { data: JSON.stringify(event), lastEventId: String(id) }));
  }
  /** The browser giving up: it won't retry by itself. */
  fail() {
    this.readyState = 2;
    this.onerror?.call(this as never, new Event("error"));
  }
}

const token = (text: string): ReplyEvent => ({ type: "token", text });
const DONE: ReplyEvent = { type: "done", message: null };

function follow() {
  const events: ReplyEvent[] = [];
  const onLost = vi.fn();
  const stop = followReply({
    url: "/api/events",
    onEvent: (e) => events.push(e),
    onLost,
    open: (url) => new FakeSource(url),
    retryMs: 100,
    maxRetries: 2,
  });
  return { events, onLost, stop };
}

const current = () => FakeSource.opened.at(-1)!;

beforeEach(() => {
  resetConnection();
  vi.stubGlobal("fetch", vi.fn(async () => new Response("{}")));
  FakeSource.opened = [];
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("followReply", () => {
  it("opens from the start and delivers events in order", () => {
    const { events, stop } = follow();
    expect(current().url).toBe("/api/events?after=0");
    current().send(1, token("a"));
    current().send(2, token("b"));
    expect(events).toEqual([token("a"), token("b")]);
    stop();
  });

  it("stops at done or error, without leaving the connection open", () => {
    const { stop } = follow();
    current().send(1, DONE);
    expect(current().closed).toBe(true);
    vi.advanceTimersByTime(1_000);
    expect(FakeSource.opened).toHaveLength(1);
    stop();
  });

  it("ignores an event it has already seen", () => {
    const { events, stop } = follow();
    current().send(1, token("a"));
    current().send(1, token("a"));
    expect(events).toEqual([token("a")]);
    stop();
  });

  it("leaves a retry the browser is handling to the browser", () => {
    const { stop } = follow();
    current().readyState = 0;
    current().onerror?.call(current() as never, new Event("error"));
    vi.advanceTimersByTime(1_000);
    expect(FakeSource.opened).toHaveLength(1);
    stop();
  });

  it("reopens from the last id when the browser gives up", () => {
    const { events, stop } = follow();
    current().send(1, token("a"));
    current().send(2, token("b"));
    current().fail();
    vi.advanceTimersByTime(100);
    expect(FakeSource.opened).toHaveLength(2);
    expect(current().url).toBe("/api/events?after=2");
    current().send(3, token("c"));
    expect(events.map((e) => (e.type === "token" ? e.text : ""))).toEqual(["a", "b", "c"]);
    stop();
  });

  it("reopens straight away when the page comes back", () => {
    const { stop } = follow();
    current().send(1, token("a"));
    current().fail();
    vi.spyOn(document, "visibilityState", "get").mockReturnValue("visible");
    document.dispatchEvent(new Event("visibilitychange"));
    expect(FakeSource.opened).toHaveLength(2);
    expect(current().url).toBe("/api/events?after=1");
    stop();
  });

  it("reports the reply lost after too many failures in a row", () => {
    const { onLost, stop } = follow();
    current().fail();
    vi.advanceTimersByTime(100);
    current().fail();
    vi.advanceTimersByTime(100);
    expect(onLost).not.toHaveBeenCalled();
    current().fail();
    expect(onLost).toHaveBeenCalledOnce();
    vi.advanceTimersByTime(1_000);
    expect(FakeSource.opened).toHaveLength(3);
    stop();
  });

  it("starts counting failures again after an event arrives", () => {
    const { onLost, stop } = follow();
    current().fail();
    vi.advanceTimersByTime(100);
    current().send(1, token("a"));
    current().fail();
    vi.advanceTimersByTime(100);
    current().fail();
    vi.advanceTimersByTime(100);
    expect(onLost).not.toHaveBeenCalled();
    stop();
  });

  it("stops retrying once stopped", () => {
    const { stop } = follow();
    current().fail();
    stop();
    vi.advanceTimersByTime(1_000);
    expect(FakeSource.opened).toHaveLength(1);
  });

  it("picks up from the last id the moment the connection's back", () => {
    follow();
    FakeSource.opened[0]!.send(1, token("a"));
    FakeSource.opened[0]!.fail();
    reportDown();
    reportUp();
    expect(FakeSource.opened.at(-1)!.url).toBe("/api/events?after=1");
    expect(FakeSource.opened).toHaveLength(2);
  });
});
