import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { Session } from "@warpcore/contracts";
import { ThreadLinks, threadStanding } from "./thread-links";

const sessions = vi.hoisted(() => ({ list: [] as unknown[] }));
vi.mock("./conversation-state", () => ({ useConversation: () => ({ sessions: sessions.list }) }));
afterEach(cleanup);

const thread = (over: Partial<Session>) => ({ id: "a", title: "Menus", needsYou: false, asking: false, working: false, replyState: null, ask: null, ...over }) as Session;

describe("the threads a message is tied to", () => {
  it("tells working, waiting, failed and finished apart", () => {
    expect(threadStanding(thread({ replyState: "running", ask: "working" }))).toBe("working");
    expect(threadStanding(thread({ working: true }))).toBe("working");
    expect(threadStanding(thread({ needsYou: true, ask: "done" }))).toBe("needs-you");
    expect(threadStanding(thread({ asking: true, ask: "needs_you" }))).toBe("needs-you");
    expect(threadStanding(thread({ ask: "failed" }))).toBe("failed");
    expect(threadStanding(thread({ ask: "done" }))).toBe("finished");
    expect(threadStanding(thread({ ask: "stopped" }))).toBeNull();
    expect(threadStanding(undefined)).toBeNull();
  });

  it("leads to each thread under its name now, and keeps the name of one that's gone", () => {
    sessions.list = [thread({ title: "Shorter menus", working: true })];
    render(<ThreadLinks way="started" threads={[{ id: "a", way: "started", title: "Menus" }, { id: "b", way: "started", title: "Links" }, { id: "c", way: "from", title: "Warpcore" }]} />);
    expect(screen.getByRole("link", { name: /^Shorter menus ?Working$/ })).toHaveAttribute("href", "/c/a");
    expect(screen.getByText("Links")).toBeInTheDocument();
    expect(screen.getAllByRole("link")).toHaveLength(1);
    expect(screen.queryByText("Warpcore")).toBeNull();
  });
});
