import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Project } from "@warpcore/contracts";
import { ProjectLinks } from "./project-links";

vi.mock("../chat/conversation-state", () => ({ useConversation: () => ({ sessions: [] }) }));
vi.mock("../shell/projects", async (load) => ({ ...(await load<object>()), useProjects: () => [] }));
vi.mock("@unicron/ui", async (load) => ({ ...(await load<object>()), useAppFrame: () => ({ phone: false }) }));

const HERE = { id: "00000000-0000-4000-8000-000000000001", name: "Harbour" } as Project;
const OTHER = { id: "00000000-0000-4000-8000-000000000002", name: "Parts" };
const puts: unknown[] = [];
let links: unknown[] = [];
let ok = true;
beforeEach(() => {
  puts.length = 0;
  ok = true;
  links = [{ project: OTHER, asks: "ask", reads: false }];
  vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
    if (init?.method === "PUT") puts.push([url, JSON.parse(init.body as string)]);
    const fails = init?.method === "PUT" && !ok;
    return new Response(JSON.stringify(fails ? { error: { code: "not_found", message: "No such project." } } : { links }), { status: fails ? 404 : 200, headers: { "content-type": "application/json" } });
  }));
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("linked projects", () => {
  it("keeps asking and reading as two choices", async () => {
    render(<ProjectLinks project={HERE} />);
    fireEvent.change(await screen.findByRole("combobox", { name: "Harbour and Parts ask each other" }), { target: { value: "never" } });
    fireEvent.change(screen.getByRole("combobox", { name: "What Parts reads here" }), { target: { value: "notes" } });
    await waitFor(() => expect(puts).toEqual([[`/api/projects/${HERE.id}/links/${OTHER.id}`, { asks: "never" }], [`/api/projects/${HERE.id}/links/${OTHER.id}`, { reads: true }]]));
  });

  it("puts a choice back when it didn't save, and says so", async () => {
    ok = false;
    render(<ProjectLinks project={HERE} />);
    const asks = await screen.findByRole("combobox", { name: "Harbour and Parts ask each other" });
    fireEvent.change(asks, { target: { value: "always" } });
    await waitFor(() => expect(asks).toHaveValue("ask"));
    expect(screen.getByText("No such project.")).toBeInTheDocument();
  });

  it("says when there's no other project", async () => {
    links = [];
    render(<ProjectLinks project={HERE} />);
    expect(await screen.findByText("No other projects yet")).toBeInTheDocument();
  });
});
