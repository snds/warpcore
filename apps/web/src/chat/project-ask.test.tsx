import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Message } from "@warpcore/contracts";
import type { ProjectAsk } from "@warpcore/contracts/project-asks";
import { AskCard, IncomingAsk } from "./project-ask";

const answerQuestion = vi.hoisted(() => vi.fn(async () => true));
vi.mock("./conversation-state", () => ({ useConversation: () => ({ sessions: [{ id: "00000000-0000-4000-8000-0000000000c1", title: "Shorter menus", projectId: "p" }], answerQuestion, refreshSessions: async () => {} }) }));
vi.mock("../shell/projects", async (load) => ({ ...(await load<object>()), useProjects: () => [] }));
const id = (n: number) => `00000000-0000-4000-8000-0000000000${String(n).padStart(2, "0")}`;
const ask = (over: Partial<ProjectAsk> = {}): ProjectAsk => ({ id: id(1), sessionId: id(2), to: { id: id(3), name: "Unicron" }, words: "Can menus be shorter?", state: "draft", answer: null, chatId: null, question: null, via: [], updatedAt: "2026-12-28T08:00:00.000Z", ...over });

const sent: { url: string; body: unknown }[] = [];
let status = 200;
beforeEach(() => {
  sent.length = 0;
  status = 200;
  vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
    sent.push({ url, body: JSON.parse((init?.body as string) ?? "null") });
    return new Response(JSON.stringify(status === 200 ? { ask: ask() } : { error: { code: "conflict", message: "That was already decided." } }), { status, headers: { "content-type": "application/json" } });
  }));
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});
const press = (name: string) => fireEvent.click(screen.getByRole("button", { name }));

describe("something asked of another project", () => {
  it("goes as written, or as the person changed it", async () => {
    render(<AskCard ask={ask()} onChanged={() => {}} />);
    press("Change the words");
    fireEvent.change(screen.getByRole("textbox", { name: "What to ask Unicron" }), { target: { value: "" } });
    expect(screen.getByRole("button", { name: "Allow once" })).toBeDisabled();
    fireEvent.change(screen.getByRole("textbox"), { target: { value: "Make menus 40 px" } });
    press("Always, both ways");
    press("Allow once");
    await waitFor(() => expect(sent).toEqual([{ url: `/api/project-asks/${id(1)}/allow`, body: { always: true, words: "Make menus 40 px" } }]));
  });

  it("offers only what still makes sense in each state", () => {
    const names = (over: Partial<ProjectAsk>) => {
      cleanup();
      render(<AskCard ask={ask({ chatId: id(4), ...over })} onChanged={() => {}} />);
      return [...screen.queryAllByRole("button"), ...screen.queryAllByRole("link")].map((it) => it.textContent);
    };
    expect(names({ state: "sent" })).toEqual(["Take it back"]);
    expect(names({ state: "working" })).toEqual(["Take it back", "Open in Unicron"]);
    expect(names({ state: "answered", answer: "Done." })).toEqual(["Open in Unicron"]);
    expect(names({ state: "cant", answer: "No room." })).toEqual(["Ask again", "Open in Unicron"]);
    expect(screen.getByText("No room.")).toBeInTheDocument();
    expect(names({ state: "no_answer" })).toEqual(["Ask again", "Open in Unicron"]);
    expect(names({ state: "taken_back" })).toEqual(["Ask again", "Open in Unicron"]);
    expect(names({ state: "declined", chatId: null })).toEqual(["Ask Unicron"]);
  });

  it("answers the other project's question where it was asked, and names where an answer came from", async () => {
    const { rerender } = render(<AskCard ask={ask({ state: "needs_you", question: { question: "How tall?", choices: [{ label: "40 px" }, { label: "36 px" }], callId: "q", sessionId: id(9) } })} onChanged={() => {}} />);
    press("40 px");
    await waitFor(() => expect(answerQuestion).toHaveBeenCalledWith(id(9), { callId: "q", choice: "40 px" }));
    rerender(<AskCard ask={ask({ state: "answered", answer: "40 px.", via: ["Synapse"] })} onChanged={() => {}} />);
    expect(screen.getByText("First from Synapse")).toBeInTheDocument();
  });

  it("says when it was decided somewhere else first", async () => {
    status = 409;
    const changed = vi.fn();
    render(<AskCard ask={ask()} onChanged={changed} />);
    press("Not now");
    expect(await screen.findByRole("alert")).toHaveTextContent("That was already decided.");
    expect(changed).toHaveBeenCalled();
  });

  it("shows what another project asks here as theirs, not as the person's words", () => {
    const message = { id: id(5), content: "Can menus be shorter?", createdAt: "2026-12-28T08:00:00.000Z" } as Message;
    render(<IncomingAsk message={message} link={{ id: "00000000-0000-4000-8000-0000000000c1", way: "from", title: "Menus", project: "Warpcore", ask: id(1) }} />);
    expect(screen.getByRole("group", { name: "Warpcore asks" })).toHaveTextContent("Can menus be shorter?");
    expect(screen.getByRole("link", { name: "Shorter menus" })).toBeInTheDocument();
  });
});
