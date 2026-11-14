import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { Session } from "@warpcore/contracts";
import { ChatPicker } from "./chat-picker";

const state = vi.hoisted(() => ({ sessions: [] as Session[] }));
vi.mock("../chat/conversation-state", () => ({ useConversation: () => ({ sessions: state.sessions }) }));

// cmdk scrolls the chosen row into view, which jsdom can't.
Element.prototype.scrollIntoView = () => {};

afterEach(cleanup);

const HOUR = 3_600_000;
const chat = (n: number, title: string | null, hoursAgo: number): Session => ({
  id: `11111111-1111-4111-8111-00000000000${n}`,
  title,
  projectTag: null,
  partition: "personal",
  lastSeq: 0,
  createdAt: new Date(Date.now() - 100 * HOUR).toISOString(),
  updatedAt: new Date(Date.now() - hoursAgo * HOUR - 60_000).toISOString(),
  pinnedAt: null,
  archivedAt: null,
  replyState: null,
  needsYou: false,
});

const options = () => within(screen.getByRole("dialog", { name: "Chat" })).getAllByRole("option").map((o) => o.textContent);

describe("the chat picker", () => {
  it("is a field named Chat that says what's chosen, with its helper tied to it", () => {
    state.sessions = [chat(1, "Budget for audits", 3)];
    const { rerender } = render(<ChatPicker value={null} onChange={() => {}} helper="A doc belongs to a chat." />);
    const field = screen.getByRole("button", { name: "Chat New chat" });
    expect(field).toHaveAccessibleDescription("A doc belongs to a chat.");
    rerender(<ChatPicker value={state.sessions[0]!.id} onChange={() => {}} />);
    expect(screen.getByRole("button", { name: "Chat Budget for audits" })).toBeInTheDocument();
  });

  it("lists New chat first, then every chat, newest first", () => {
    state.sessions = [chat(1, "Oldest", 50), chat(2, "Newest", 1), chat(3, null, 5)];
    render(<ChatPicker value={null} onChange={() => {}} />);
    fireEvent.click(screen.getByRole("button", { name: "Chat New chat" }));
    expect(options()).toEqual(["New chat", "Newest1h", "Untitled conversation5h", "Oldest2d"]);
  });

  it("narrows the chats as the person types, and keeps New chat first", () => {
    state.sessions = [chat(1, "Vault login", 2), chat(2, "Vale decisions", 1), chat(3, "Popover", 3)];
    render(<ChatPicker value={null} onChange={() => {}} />);
    fireEvent.click(screen.getByRole("button", { name: "Chat New chat" }));
    fireEvent.change(screen.getByPlaceholderText("Find a chat"), { target: { value: "va" } });
    expect(options()).toEqual(["New chat", "Vale decisions1h", "Vault login2h"]);
    fireEvent.change(screen.getByPlaceholderText("Find a chat"), { target: { value: "zzz" } });
    expect(options()).toEqual(["New chat"]);
    expect(screen.getByText("No chat has that name.")).toBeInTheDocument();
  });

  it("gives back the chat that's picked, or null for a new one, and closes", () => {
    state.sessions = [chat(1, "Vault login", 2)];
    const onChange = vi.fn();
    render(<ChatPicker value={null} onChange={onChange} />);
    fireEvent.click(screen.getByRole("button", { name: "Chat New chat" }));
    fireEvent.click(screen.getByRole("option", { name: /Vault login/ }));
    expect(onChange).toHaveBeenLastCalledWith(state.sessions[0]!.id);
    expect(screen.queryByRole("dialog", { name: "Chat" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /^Chat/ }));
    fireEvent.click(screen.getByRole("option", { name: "New chat" }));
    expect(onChange).toHaveBeenLastCalledWith(null);
  });

  it("names a chat made a moment ago, which the app's list doesn't hold yet", () => {
    state.sessions = [];
    const made = chat(9, "Say hello", 0);
    render(<ChatPicker value={made.id} onChange={() => {}} also={made} />);
    expect(screen.getByRole("button", { name: "Chat Say hello" })).toBeInTheDocument();
  });
});
