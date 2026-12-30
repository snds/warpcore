import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Session } from "@warpcore/contracts";
import type { Factory, FactoryRun, FactoryRunStep } from "@warpcore/contracts/project-asks";
import { FactoryDraft, FactoryRunCard, FactoryStepAsk } from "./factory-card";

const setDraft = vi.hoisted(() => vi.fn());
vi.mock("./conversation-state", () => ({ useConversation: () => ({ sessions: [], draft: "", setDraft, refreshSessions: async () => {} }) }));
const id = (n: number) => `00000000-0000-4000-8000-0000000000${String(n).padStart(2, "0")}`;
const step = (n: number, who: string, title: string, over: Partial<FactoryRunStep> = {}): FactoryRunStep => ({ id: id(n), who, title, words: who === "you" ? "" : `${title}, in full.`, state: "waiting", asks: false, choices: [], result: null, threadId: null, ...over });
const STEPS = [step(11, "design", "Draw it"), step(12, "you", "Choose the design"), step(13, "checker", "Check it")];
const factory = (over: Partial<Factory> = {}): Factory => ({ id: id(1), projectId: id(3), name: "New screen", state: "draft", steps: STEPS.map(({ id: one, who, title, words }) => ({ id: one, who, title, words })), limitMinutes: null, ...over });
const run = (over: Partial<FactoryRun> = {}): FactoryRun => ({ id: id(5), factoryId: id(1), sessionId: id(2), name: "New screen", subject: "Export", state: "working", atLimit: false, steps: STEPS, ...over });
const make = { id: "c", name: "make_factory", arguments: JSON.stringify({ factory: id(1), name: "New screen" }) };
const runs = { id: "d", name: "run_factory", arguments: JSON.stringify({ run: id(5), name: "New screen" }) };

let served: { factories: Factory[]; runs: FactoryRun[] };
let after: object;
const posted: [string, unknown][] = [];
beforeEach(() => {
  posted.length = 0;
  vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
    if (init?.method === "POST") {
      posted.push([url, JSON.parse(String(init.body))]);
      // What a press changed is what the next look finds.
      const { factory, run } = after as { factory?: Factory; run?: FactoryRun };
      served = { factories: served.factories.map((it) => (it.id === factory?.id ? factory : it)), runs: served.runs.map((it) => (it.id === run?.id ? run : it)) };
    }
    return new Response(JSON.stringify(init?.method === "POST" ? after : served), { headers: { "content-type": "application/json" } });
  }));
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});
const buttons = () => screen.getAllByRole("button").filter((it) => !it.hasAttribute("aria-expanded")).map((it) => it.textContent);

describe("a factory in a chat", () => {
  it("shows who does each step, opens to what they're told, and is kept with one press", async () => {
    served = { factories: [factory()], runs: [] };
    after = { factory: factory({ state: "kept" }) };
    render(<FactoryDraft call={make} sessionId={id(2)} />);
    expect(await screen.findAllByRole("listitem")).toHaveLength(3);
    // The person's own step has nothing to open.
    expect(screen.getAllByRole("button").filter((it) => it.hasAttribute("aria-expanded"))).toHaveLength(2);
    fireEvent.click(screen.getByRole("button", { name: /Draw it Design/ }));
    expect(await screen.findByText("Draw it, in full.")).toBeInTheDocument();
    expect(buttons()).toEqual(["Make it", "Change it", "Not now"]);
    fireEvent.click(screen.getByRole("button", { name: "Change it" }));
    expect(setDraft).toHaveBeenCalledWith("Change the steps: ");
    fireEvent.click(screen.getByRole("button", { name: "Make it" }));
    expect(await screen.findByText("Ready")).toBeInTheDocument();
    // It looks again as it's kept, and stays so.
    await new Promise((done) => setTimeout(done, 50));
    expect(screen.getByText("Ready")).toBeInTheDocument();
    expect(posted).toEqual([[`/api/factories/${id(1)}/keep`, {}]]);
    expect(screen.queryByRole("button", { name: "Make it" })).toBeNull();
  });

  it("shows how far a run is, and offers another try for what couldn't finish", async () => {
    const failed = run({ steps: [{ ...STEPS[0]!, state: "failed", result: "No room.", threadId: id(9) }, STEPS[1]!, STEPS[2]!] });
    served = { factories: [], runs: [failed] };
    after = { run: run({ steps: [{ ...STEPS[0]!, state: "working" }, STEPS[1]!, STEPS[2]!] }) };
    render(<FactoryRunCard call={runs} sessionId={id(2)} />);
    await screen.findByRole("group", { name: "New screen: Export" });
    fireEvent.click(screen.getByRole("button", { name: /Draw it/ }));
    expect(await screen.findByText("No room.")).toBeInTheDocument();
    expect(screen.getByText("Open the thread").closest("a")).toHaveAttribute("href", expect.stringContaining(id(9)));
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByText("Working")).toBeInTheDocument();
    expect(posted).toEqual([[`/api/factory-runs/${id(5)}/steps/${id(11)}/retry`, {}]]);
    after = { run: run({ state: "stopped" }) };
    fireEvent.click(screen.getByRole("button", { name: "Stop" }));
    expect(await screen.findByRole("button", { name: "Go on" })).toBeInTheDocument();
    after = { run: run({ state: "stopped", atLimit: true }) };
    fireEvent.click(screen.getByRole("button", { name: "Go on" }));
    expect(await screen.findByText("Time’s up")).toBeInTheDocument();
  });

  it("gives each of several a line that opens to its steps, and stops them all from the last", async () => {
    const [one, two, three] = [run({ steps: [{ ...STEPS[0]!, state: "done" }, { ...STEPS[1]!, state: "needs_you" }, STEPS[2]!] }), run({ id: id(6), subject: "Links", steps: [{ ...STEPS[0]!, state: "working" }, STEPS[1]!, STEPS[2]!] }), run({ id: id(7), subject: "Trash", state: "waiting" })];
    served = { factories: [], runs: [three!, one!, two!] };
    render(<FactoryRunCard call={{ ...runs, arguments: JSON.stringify({ run: [id(5), id(6), id(7)].join(","), name: "New screen" }) }} sessionId={id(2)} />);
    await screen.findByRole("group", { name: "New screen" });
    expect(within(screen.getByRole("list", { name: "What it makes" })).getAllByRole("button").map((it) => it.textContent)).toEqual(["Export Needs you", "Links Working", "Trash Waiting"]);
    fireEvent.click(screen.getByRole("button", { name: /Links/ }));
    expect(within(await screen.findByRole("list", { name: "Steps for Links" })).getAllByRole("listitem")).toHaveLength(3);
    after = { run: { ...three!, state: "stopped" } };
    fireEvent.click(screen.getByRole("button", { name: "Stop all" }));
    await waitFor(() => expect(posted.map(([url]) => url)).toEqual([id(7), id(6), id(5)].map((it) => `/api/factory-runs/${it}/stop`)));
  });

  it("draws nothing for one that was refused", () => {
    const { container } = render(<FactoryRunCard call={{ ...runs, arguments: '{"factory":"x","subject":"y","instructions":"z"}' }} sessionId={id(2)} />);
    expect(container).toBeEmptyDOMElement();
  });

  it("asks the person's step with its choices, and takes their own words", async () => {
    after = { run: run() };
    const chat = (choices: string[], found: string | null = null) => ({ id: id(2), factoryAsk: { id: id(1), factory: "New screen", run: { id: id(5), step: id(12), title: "Choose the design", subject: "Export", choices, found } } }) as unknown as Session;
    const { rerender } = render(<FactoryStepAsk chat={chat(["List", "Cards"])} />);
    fireEvent.click(await screen.findByRole("button", { name: "Something else" }));
    fireEvent.change(screen.getByRole("textbox"), { target: { value: "Bigger" } });
    fireEvent.click(screen.getByRole("button", { name: "Send" }));
    await waitFor(() => expect(posted).toEqual([[`/api/factory-runs/${id(5)}/steps/${id(12)}/answer`, { words: "Bigger" }]]));
    rerender(<FactoryStepAsk chat={chat([], "The button does nothing.")} />);
    expect(screen.getByText("Export didn’t pass the check")).toBeInTheDocument();
    expect(screen.getByText("The button does nothing.")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Take it as it is" }));
    await waitFor(() => expect(posted.at(-1)).toEqual([`/api/factory-runs/${id(5)}/steps/${id(12)}/take`, {}]));
  });
});
