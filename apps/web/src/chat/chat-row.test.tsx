import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { Session } from "@warpcore/contracts";
import { ChatRow, ChatRowHostProvider } from "./chat-row";
import { rowTime } from "../shell/format";

const ID = "11111111-1111-4111-8111-111111111111";
const state = vi.hoisted(() => ({ unread: new Set<string>(), live: null as { reply: { sessionId: string } } | null, waiting: null as Set<string> | null }));
vi.mock("./conversation-state", () => ({ useConversation: () => ({ unread: state.unread, live: state.live }) }));
vi.mock("../tasks/tasks-state", () => ({ useNeedsYou: () => ({ sessions: state.waiting, count: 0, refresh: () => {} }) }));

afterEach(() => {
  cleanup();
  state.unread = new Set();
  state.live = null;
  state.waiting = null;
});

const session = (over: Partial<Session> = {}): Session => ({
  id: ID,
  title: "Budget for audits",
  projectTag: "Lockdown",
  projectId: null,
  kind: "conversation",
  namedBy: null,
  movedToId: null, repo: null,
  partition: "work",
  lastSeq: 4,
  createdAt: new Date(Date.now() - 86_400_000).toISOString(),
  updatedAt: new Date(Date.now() - 3 * 3_600_000 - 60_000).toISOString(),
  pinnedAt: null,
  archivedAt: null,
  replyState: null,
  needsYou: false,
  ...over,
});
const row = () => screen.getByRole("listitem");
const status = () => row().querySelector("[data-slot=list-row-status]");

describe("a chat row", () => {
  it("is a link to the chat, with when, its project and Work", () => {
    // One session: building it twice reads the clock twice, and across a minute's edge the two times differ.
    const one = session();
    render(<ChatRow session={one} href={`/c/${ID}`} />);
    expect(screen.getByRole("link", { name: "Budget for audits" })).toHaveAttribute("href", `/c/${ID}`);
    expect(row().querySelector("[data-slot=list-row-meta]")).toHaveTextContent(`${rowTime(one.updatedAt)} · Lockdown · Work`);
    // Clock time in the row, how long ago in its tooltip (Warpcore 32).
    expect(row().querySelector("time")).toHaveAccessibleDescription("3 hours ago");
    expect(status()).toBeNull();
  });

  it("leaves out what a chat doesn't have", () => {
    const one = session({ title: null, projectTag: null, partition: "personal" });
    render(<ChatRow session={one} href="/c/x" />);
    expect(screen.getByRole("link", { name: "Untitled chat" })).toBeInTheDocument();
    expect(row().querySelector("[data-slot=list-row-meta]")).toHaveTextContent(rowTime(one.updatedAt), { normalizeWhitespace: true });
  });

  it("says one status word: Needs you before Running before Failed", () => {
    const { rerender } = render(<ChatRow session={session({ replyState: "failed" })} href="/c/x" />);
    expect(status()).toHaveTextContent("Failed");
    rerender(<ChatRow session={session({ replyState: "running" })} href="/c/x" />);
    expect(status()).toHaveTextContent("Running");
    expect(row().querySelector("[data-slot=list-row]")).toHaveAttribute("data-tone", "live");
    rerender(<ChatRow session={session({ replyState: "running", needsYou: true })} href="/c/x" />);
    expect(status()).toHaveTextContent("Needs you");
    expect(row().querySelector("[data-slot=list-row]")).toHaveAttribute("data-tone", "neutral");
  });

  it("knows a reply this window follows before the list says so", () => {
    state.live = { reply: { sessionId: ID } };
    render(<ChatRow session={session()} href="/c/x" />);
    expect(status()).toHaveTextContent("Running");
  });

  it("takes what the tasks say now over what the list last said", () => {
    state.waiting = new Set();
    render(<ChatRow session={session({ needsYou: true })} href="/c/x" />);
    expect(status()).toBeNull();
  });

  it("marks an unread chat with a square and the word, unless it's the one that's open", () => {
    state.unread = new Set([ID]);
    const { rerender } = render(<ChatRow session={session()} href="/c/x" />);
    expect(row().querySelector("[data-slot=list-row-marks]")).toHaveTextContent("Unread");
    rerender(<ChatRow session={session()} selected href="/c/x" />);
    expect(row().querySelector("[data-slot=list-row-marks]")).toBeNull();
    expect(screen.getByRole("link")).toHaveAttribute("aria-current", "page");
  });

  it("shows what a search matched", () => {
    render(<ChatRow session={session()} href="/c/x" snippet="an opaque token" />);
    expect(row().querySelector("[data-slot=list-row-detail]")).toHaveTextContent("an opaque token");
  });

  it("says an archived chat is archived only where it's asked to", () => {
    const archived = session({ archivedAt: new Date().toISOString() });
    const { rerender } = render(<ChatRow session={archived} href="/c/x" />);
    expect(row()).not.toHaveTextContent("archived");
    rerender(<ChatRow session={archived} href="/c/x" sayArchived />);
    expect(row().querySelector("[data-slot=list-row-meta]")).toHaveTextContent(/ · archived$/);
    rerender(<ChatRow session={session()} href="/c/x" sayArchived />);
    expect(row()).not.toHaveTextContent("archived");
  });

  it("has no menu outside a list, and today's menu inside one", () => {
    const { unmount } = render(<ChatRow session={session()} href="/c/x" />);
    expect(screen.queryByRole("button", { name: /Conversation actions/ })).toBeNull();
    unmount();

    const onAction = vi.fn();
    const onChosen = vi.fn();
    render(
      <ChatRowHostProvider value={{ onAction, onChosen }}>
        <ChatRow session={session({ pinnedAt: new Date().toISOString() })} href="/c/x" />
      </ChatRowHostProvider>,
    );
    fireEvent.click(screen.getByRole("link", { name: "Budget for audits" }));
    expect(onChosen).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole("button", { name: /Conversation actions/ }));
    expect(screen.getAllByRole("menuitem").map((item) => item.textContent)).toEqual(["Rename", "Project", "Copy link", "Unpin", "Archive", "Delete"]);
    fireEvent.click(screen.getByRole("menuitem", { name: "Unpin" }));
    expect(onAction).toHaveBeenCalledWith(expect.objectContaining({ id: ID }), "pin");
  });

  it("on a touch screen, swipes, and its menu lists the swipes' actions once, with Delete never among them", () => {
    const onAction = vi.fn();
    const pin = vi.fn();
    const swipe = () => ({
      leading: { label: "Pin", icon: "pin" as const, reversible: true, onAction: pin },
      trailing: [
        { label: "More", icon: "overflow-menu--horizontal" as const, onAction: vi.fn() },
        { label: "Archive", icon: "archive" as const, reversible: true, onAction: vi.fn() },
      ],
    });
    render(
      <ChatRowHostProvider value={{ onAction, swipe }}>
        <ChatRow session={session()} href="/c/x" />
      </ChatRowHostProvider>,
    );
    expect(row().querySelector("[data-slot=swipe-row]")).not.toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /Conversation actions/ }));
    expect(screen.getAllByRole("menuitem").map((item) => item.textContent)).toEqual(["Pin", "More", "Archive", "Rename", "Project", "Copy link", "Delete"]);
    fireEvent.click(screen.getByRole("menuitem", { name: "Pin" }));
    expect(pin).toHaveBeenCalledTimes(1);
    expect(onAction).not.toHaveBeenCalled();
  });
});
