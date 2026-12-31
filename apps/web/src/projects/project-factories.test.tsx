import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Project } from "@warpcore/contracts";
import type { Factory } from "@warpcore/contracts/project-asks";
import { readDraft } from "../chat/drafts";
import { ProjectFactories } from "./project-factories";

const navigate = vi.hoisted(() => vi.fn());
const offerUndo = vi.hoisted(() => vi.fn());
vi.mock("../chat/conversation-state", () => ({ useConversation: () => ({ sessions: [], refreshSessions: async () => {} }) }));
vi.mock("../shell/navigation", async (load) => ({ ...(await load<object>()), navigate }));
vi.mock("../shell/toasts", async (load) => ({ ...(await load<object>()), useUndoToast: () => offerUndo }));

const id = (n: number) => `00000000-0000-4000-8000-0000000000${String(n).padStart(2, "0")}`;
const HERE = { id: id(1), name: "Harbour" } as Project;
const STEPS = [
  { id: "a", who: "design", title: "Draw it", words: "Draw it well." },
  { id: "b", who: "checker", title: "Check it", words: "" },
];
const FACTORY: Factory = { id: id(5), projectId: id(1), name: "New screen", state: "kept", steps: STEPS, limitMinutes: null };
let list: Factory[];
let ok: boolean;
const sent: [string, string, unknown][] = [];
beforeEach(() => {
  sent.length = 0;
  list = [FACTORY];
  ok = true;
  vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
    const body = init?.body ? JSON.parse(String(init.body)) : null;
    if (init?.method && init.method !== "GET") sent.push([init.method, url, body]);
    if (init?.method === "PUT" && !ok) return new Response(JSON.stringify({ error: { code: "invalid_request", message: "Another factory here has that name." } }), { status: 400, headers: { "content-type": "application/json" } });
    const answer = url.endsWith("/chat") ? { chatId: id(9) } : init?.method !== "GET" ? { factory: { ...FACTORY, ...(body?.name && { name: body.name, steps: body.steps.map((it: object, at: number) => ({ id: `s${at}`, ...it })) }) } } : { factories: list };
    return new Response(JSON.stringify(answer), { headers: { "content-type": "application/json" } });
  }));
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  localStorage.clear();
});
const edit = async () => {
  render(<ProjectFactories project={HERE} />);
  fireEvent.click(await screen.findByRole("button", { name: "More New screen" }));
  fireEvent.click(await screen.findByRole("menuitem", { name: "Change the steps" }));
  return screen.findByRole("form", { name: "Change New screen" });
};

describe("a project's factories", () => {
  it("begins a run in the project's chat, for the person to finish", async () => {
    render(<ProjectFactories project={HERE} />);
    fireEvent.click(await screen.findByRole("button", { name: "Run it: New screen" }));
    await waitFor(() => expect(navigate).toHaveBeenCalledWith(`/c/${id(9)}`));
    expect(readDraft(id(9))).toMatch(/^Use New screen for ?$/);
  });

  it("saves steps moved, added, and given to the person", async () => {
    const form = within(await edit());
    fireEvent.click(form.getByRole("button", { name: "Add a step" }));
    expect(form.getByRole("button", { name: "Save" })).toHaveAttribute("aria-disabled", "true");
    fireEvent.change(form.getByRole("combobox", { name: "Who does step 3" }), { target: { value: "you" } });
    fireEvent.change(form.getByRole("textbox", { name: "What you decide" }), { target: { value: "Choose one" } });
    fireEvent.click(form.getByRole("button", { name: "Move step 3 up" }));
    fireEvent.change(form.getByRole("combobox", { name: "Time limit" }), { target: { value: "60" } });
    fireEvent.click(form.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(screen.queryByRole("form")).toBeNull());
    expect(sent).toEqual([["PUT", `/api/factories/${id(5)}`, { name: "New screen", limitMinutes: 60, steps: [STEPS[0], { who: "you", title: "Choose one", words: "" }, STEPS[1]] }]]);
  });

  it("keeps what was typed when it can't be saved, and says why", async () => {
    ok = false;
    const form = within(await edit());
    fireEvent.change(form.getByRole("textbox", { name: "Name" }), { target: { value: "Other" } });
    fireEvent.click(form.getByRole("button", { name: "Save" }));
    expect(await form.findByText("Another factory here has that name.")).toBeInTheDocument();
    expect(form.getByRole("textbox", { name: "Name" })).toHaveValue("Other");
  });

  it("removes one with Undo, which saves it back", async () => {
    render(<ProjectFactories project={HERE} />);
    fireEvent.click(await screen.findByRole("button", { name: "More New screen" }));
    fireEvent.click(await screen.findByRole("menuitem", { name: "Remove" }));
    expect(await screen.findByText("No factories yet")).toBeInTheDocument();
    offerUndo.mock.calls[0]![0].undo();
    expect(await screen.findByText("New screen")).toBeInTheDocument();
    expect(sent.map(([verb]) => verb)).toEqual(["POST", "PUT"]);
  });
});
