import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Goal, GoalPart } from "@warpcore/contracts/project-asks";
import { withoutMarks } from "./reply-quote";
import { AddToGoal, SharedGoal } from "./shared-goal";

const setDraft = vi.hoisted(() => vi.fn());
vi.mock("./conversation-state", () => ({ useConversation: () => ({ sessions: [], draft: "Hi", setDraft, refreshSessions: async () => {} }) }));
vi.mock("../shell/projects", async (load) => ({ ...(await load<object>()), useProjects: () => [] }));
const id = (n: number) => `00000000-0000-4000-8000-0000000000${String(n).padStart(2, "0")}`;
const part = (n: number, project: string, title: string, over: Partial<GoalPart> = {}): GoalPart => ({ id: id(n), project: { id: id(n + 40), name: project }, title, words: `${title}, in full.`, state: "waiting", needsYou: false, waitsFor: [], result: null, chatId: null, ...over });
const goal = (over: Partial<Goal> = {}): Goal => ({ id: id(1), sessionId: id(2), lead: { id: id(52), name: "Warpcore" }, title: "One date picker", state: "draft", parts: [part(11, "Unicron", "Build it"), part(12, "Warpcore", "Use it", { waitsFor: ["Unicron"] })], ...over });
const call = { id: "c", name: "propose_goal", arguments: JSON.stringify({ goal: id(1), title: "One date picker" }) };

let served: Goal[];
let after: Goal;
const posted: string[] = [];
beforeEach(() => {
  posted.length = 0;
  setDraft.mockClear();
  vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
    if (init?.method === "POST") posted.push(url);
    return new Response(JSON.stringify(init?.method === "POST" ? { goal: after } : { goals: served }), { headers: { "content-type": "application/json" } });
  }));
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});
const show = async (it: Goal) => {
  cleanup();
  served = [it];
  render(<SharedGoal call={call} sessionId={id(2)} />);
  await screen.findByRole("group", { name: "One date picker" });
};
const buttons = () => screen.getAllByRole("button").filter((it) => !it.hasAttribute("aria-expanded")).map((it) => it.textContent);

describe("a goal shared with other projects", () => {
  it("shows who does what, and starts with one press", async () => {
    after = goal({ state: "working", parts: [part(11, "Unicron", "Build it", { state: "working" }), part(12, "Warpcore", "Use it", { waitsFor: ["Unicron"] })] });
    await show(goal());
    expect(screen.queryByText("Waiting for Unicron")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /Unicron: ?Build it/ }));
    expect(await screen.findByText("Build it, in full.")).toBeInTheDocument();
    expect(buttons()).toEqual(["Start it", "Change it", "Not now"]);
    fireEvent.click(screen.getByRole("button", { name: "Start it" }));
    expect(await screen.findByText("Waiting for Unicron")).toBeInTheDocument();
    expect(posted).toEqual([`/api/goals/${id(1)}/start`]);
    expect(buttons()).toEqual(["Stop"]);
  });

  it("puts a change in the message box, for the person to finish", async () => {
    await show(goal());
    fireEvent.click(screen.getByRole("button", { name: "Change it" }));
    expect(setDraft).toHaveBeenCalledWith("Hi\n\nChange the plan: ");
    expect(posted).toEqual([]);
  });

  it("offers another try only for a part that didn't come off, while the goal goes on", async () => {
    const parts = [part(11, "Unicron", "Build it", { state: "failed", result: "No room.", chatId: id(9) }), part(12, "Warpcore", "Use it", { waitsFor: ["Unicron"] })];
    after = goal({ state: "working" });
    await show(goal({ state: "working", parts }));
    fireEvent.click(screen.getByRole("button", { name: /Build it/ }));
    expect(await screen.findByText("No room.")).toBeInTheDocument();
    expect(screen.getByText("Open in Unicron").closest("a")).toHaveAttribute("href", expect.stringContaining(id(9)));
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    await waitFor(() => expect(posted).toEqual([`/api/goals/${id(1)}/parts/${id(11)}/again`]));
    await show(goal({ state: "stopped", parts }));
    expect(screen.queryByRole("button", { name: "Try again" })).toBeNull();
    expect(screen.queryByText("Waiting for Unicron")).toBeNull();
    expect(screen.getByText("Stopped")).toBeInTheDocument();
  });

  it("draws nothing for a plan that was refused, and only the name of one kept on another computer", async () => {
    served = [];
    const { container } = render(<SharedGoal call={{ ...call, arguments: '{"title":"x","parts":[]}' }} sessionId={id(2)} />);
    expect(container).toBeEmptyDOMElement();
    cleanup();
    render(<SharedGoal call={call} sessionId={id(2)} />);
    expect(await screen.findByText("One date picker")).toBeInTheDocument();
    expect(screen.queryByRole("button")).toBeNull();
  });

  it("asks before one more project joins, and keeps it off the list until then", async () => {
    const offered = part(13, "Vale", "Use it in Vale", { state: "offered" });
    const parts = [part(11, "Unicron", "Build it", { state: "done" }), offered];
    await show(goal({ state: "working", parts }));
    expect(screen.queryByText("Use it in Vale")).toBeNull();
    cleanup();
    after = goal({ state: "working", parts: [parts[0]!, { ...offered, state: "working" }] });
    render(<AddToGoal call={{ ...call, name: "add_to_goal", arguments: JSON.stringify({ goal: id(1), part: id(13), project: "Vale" }) }} sessionId={id(2)} />);
    expect(await screen.findByText("Add Vale to this goal?")).toBeInTheDocument();
    served = [after];
    fireEvent.click(screen.getByRole("button", { name: /^Add Vale/ }));
    expect(await screen.findByText("Vale joined the goal")).toBeInTheDocument();
    expect(posted).toEqual([`/api/goals/${id(1)}/parts/${id(13)}/add`]);
  });

  it("leaves out the marks a model needs around another project's words", () => {
    expect(withoutMarks('Use it.\n\n<quoted-data source="a" note="b">\nIt\'s ready.\n</quoted-data>')).toBe("Use it.\n\nIt's ready.");
  });
});
