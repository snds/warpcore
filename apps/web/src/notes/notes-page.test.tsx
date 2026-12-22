import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { BrainNote, BrainNotesResponse, BrainProposal } from "@warpcore/contracts";
import { ApiFailure, Offline } from "../chat/api";
import { reportDown, reportUp, resetConnection } from "../chat/connection";
import { resetOfflineStore } from "../chat/offline-store";
import { notesApi as api } from "./notes-api";
import { openLink } from "./link-menu";
import { citedLines, NotesPage } from "./notes-page";

const undoToast = vi.hoisted(() => vi.fn());
vi.mock("../shell/toasts", () => ({ useUndoToast: () => undoToast }));

const PROJECT = "11111111-1111-4111-8111-111111111111";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  undoToast.mockClear();
});

const note = (path: string, text: string, extra: Partial<BrainNote> = {}): BrainNote => ({
  itemId: `n-${path.length.toString().padStart(8, "0")}`,
  projectId: PROJECT,
  kind: "note",
  path,
  text,
  version: 1,
  hash: `sha256:${path}`,
  ...extra,
});

const proposal = (id: string, path: string, state: BrainProposal["state"], before: string | null, after: string): BrainProposal => ({
  id,
  itemId: null,
  projectId: PROJECT,
  path,
  before,
  after,
  diff: `${before === null ? "" : `-${before}\n`}+${after}`,
  state,
  createdAt: "2026-11-22T10:00:00.000Z",
});

const reads = (...answers: BrainNotesResponse[]) => {
  const spy = vi.spyOn(api, "notes");
  for (const answer of answers) spy.mockResolvedValueOnce(answer);
  spy.mockResolvedValue(answers.at(-1)!);
  vi.spyOn(api, "links").mockResolvedValue({ links: [], backlinks: [] });
  vi.spyOn(api, "project").mockResolvedValue({ id: PROJECT, name: "Board", folder: "board" } as never);
  return spy;
};

const at = (lines: { from: number; to: number } | null = null, item: string | null = null) => ({ kind: "notes" as const, project: PROJECT, item, lines });

describe("Renaming a note (T2.7)", () => {
  const plan = note("notes/plan.md", "# Plan");
  const home = note("notes/home.md", "Filler\n\n\n\nSee [[plan]].", { itemId: "n-home0000" });
  const made = (): BrainProposal => ({ ...proposal("p9", "work/road-map.md", "waiting", "# Plan", "# Plan"), itemId: plan.itemId, from: "notes/plan.md", diff: " # Plan", also: [{ itemId: home.itemId, path: home.path, before: home.text, after: "Filler\n\n\n\nSee [[road-map]].", diff: " Filler\n \n \n \n-See [[plan]].\n+See [[road-map]]." }] });
  const open = async () => {
    reads({ notes: [plan, home], proposals: [], renames: true, asOf: "2026-11-22T10:00:00.000Z" });
    render(<NotesPage route={at(null, plan.itemId)} />);
    fireEvent.click(await screen.findByRole("button", { name: "Rename" }));
    const dialog = await screen.findByRole("dialog", { name: "Rename or move" });
    fireEvent.change(within(dialog).getByRole("textbox", { name: "Name" }), { target: { value: "work/road-map.md" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "See diff" }));
    return dialog;
  };

  it("shows every note it changes, then moves it on Accept, with Undo", async () => {
    const rename = vi.spyOn(api, "rename").mockResolvedValue(made());
    const apply = vi.spyOn(api, "apply").mockResolvedValue({ ...plan, path: "work/road-map.md" });
    const undo = vi.spyOn(api, "undo").mockResolvedValue(plan);
    const dialog = await open();
    expect(await within(dialog).findByText("1 link follows it.")).toBeInTheDocument();
    expect(within(dialog).getByText("See [[road-map]].")).toBeInTheDocument();
    expect(within(dialog).queryByText("Filler")).toBeNull();
    expect(rename).not.toHaveBeenCalled();
    fireEvent.click(within(dialog).getByRole("button", { name: "Accept" }));
    await waitFor(() => expect(apply).toHaveBeenCalledWith("p9"));
    await waitFor(() => expect(undoToast).toHaveBeenCalled());
    expect(undoToast.mock.calls[0]![0].what).toBe("Renamed to work/road-map.md");
    undoToast.mock.calls[0]![0].undo();
    await waitFor(() => expect(undo).toHaveBeenCalledWith("p9"));
  });

  it("shows the server's plan instead of making one nobody saw", async () => {
    vi.spyOn(api, "rename").mockResolvedValue({ ...made(), diff: "-# Plan\n+# Plan, newer" });
    const apply = vi.spyOn(api, "apply").mockResolvedValue(plan);
    const dialog = await open();
    fireEvent.click(await within(dialog).findByRole("button", { name: "Accept" }));
    expect(await within(dialog).findByText("A note changed since. Look again, then accept.")).toBeInTheDocument();
    expect(apply).not.toHaveBeenCalled();
    fireEvent.click(within(dialog).getByRole("button", { name: "Accept" }));
    await waitFor(() => expect(apply).toHaveBeenCalledWith("p9"));
  });

  it("isn't offered when the notes system can't, or for a name agents look for", async () => {
    reads({ notes: [plan], proposals: [], asOf: "2026-11-22T10:00:00.000Z" });
    render(<NotesPage route={at(null, plan.itemId)} />);
    await screen.findByRole("button", { name: "Edit" });
    expect(screen.queryByRole("button", { name: "Rename" })).toBeNull();
  });
});

describe("What the project knows (T2.7)", () => {
  it("names the project and lists its notes, each with its kind", async () => {
    reads({ notes: [note("notes/plan.md", "Ship the board."), note("SESSION-STATE.md", "Next: T2.6", { kind: "baton" })], proposals: [], asOf: "2026-11-22T10:00:00.000Z" });
    render(<NotesPage route={at()} />);
    expect(await screen.findByRole("heading", { name: "Board" })).toBeInTheDocument();
    const list = screen.getByRole("list", { name: "Notes" });
    expect(within(list).getByText("notes/plan.md")).toBeInTheDocument();
    expect(within(list).getByText(/Where it stands/)).toBeInTheDocument();
  });

  it("holds an agent's change at the top: See diff shows it, Accept makes it, with Undo", async () => {
    const waiting = proposal("p1", "notes/plan.md", "waiting", "Ship the board.", "Ship the board on Friday.");
    reads(
      { notes: [note("notes/plan.md", "Ship the board.")], proposals: [waiting], asOf: "2026-11-22T10:00:00.000Z" },
      { notes: [note("notes/plan.md", "Ship the board on Friday.", { version: 2 })], proposals: [{ ...waiting, state: "applied" }], asOf: "2026-11-22T10:01:00.000Z" },
    );
    const apply = vi.spyOn(api, "apply").mockResolvedValue(note("notes/plan.md", "Ship the board on Friday.", { version: 2 }));
    const undo = vi.spyOn(api, "undo").mockResolvedValue(note("notes/plan.md", "Ship the board.", { version: 3 }));
    render(<NotesPage route={at()} />);
    const section = await screen.findByRole("region", { name: "Needs you" });
    fireEvent.click(within(section).getByRole("button", { name: "See diff" }));
    expect(within(section).getByRole("button", { name: "Hide diff" })).toHaveAttribute("aria-expanded", "true");
    fireEvent.click(within(section).getByRole("button", { name: "Accept" }));
    await waitFor(() => expect(apply).toHaveBeenCalledWith("p1"));
    expect(undoToast).toHaveBeenCalledWith(expect.objectContaining({ what: "Changed notes/plan.md" }));
    // Accepted, it leaves the waiting list and can be undone from Changed lately.
    expect(await screen.findByRole("region", { name: "Changed lately" })).toBeInTheDocument();
    expect(screen.queryByRole("region", { name: "Needs you" })).not.toBeInTheDocument();
    fireEvent.click(within(screen.getByRole("list", { name: "Changed lately" })).getByRole("button", { name: "Undo" }));
    await waitFor(() => expect(undo).toHaveBeenCalledWith("p1"));
  });

  it("says plainly when a change can't be made because the note moved on", async () => {
    const waiting = proposal("p1", "notes/plan.md", "waiting", "Old.", "New.");
    reads({ notes: [note("notes/plan.md", "Edited since.")], proposals: [waiting], asOf: "2026-11-22T10:00:00.000Z" });
    vi.spyOn(api, "apply").mockRejectedValue(new ApiFailure(409, "The note changed since. Look at it again first."));
    render(<NotesPage route={at()} />);
    fireEvent.click(await screen.findByRole("button", { name: "Accept" }));
    expect(await screen.findByText("The note changed since. Look at it again first.")).toBeInTheDocument();
  });

  it("saves a new note at once, with Undo", async () => {
    reads({ notes: [], proposals: [], asOf: "2026-11-22T10:00:00.000Z" });
    const made = note("notes/deploy.md", "Through the helper.");
    const propose = vi.spyOn(api, "propose").mockResolvedValue({ proposal: { ...proposal("p2", "notes/deploy.md", "applied", null, "Through the helper."), itemId: made.itemId }, note: made });
    render(<NotesPage route={at()} />);
    fireEvent.click(await screen.findByRole("button", { name: "New note" }));
    const form = screen.getByRole("region", { name: "New note" });
    fireEvent.change(within(form).getByLabelText(/Name/), { target: { value: "notes/deploy.md" } });
    fireEvent.change(within(form).getByLabelText("Text"), { target: { value: "Through the helper." } });
    fireEvent.click(within(form).getByRole("button", { name: "Save" }));
    await waitFor(() => expect(propose).toHaveBeenCalledWith({ project: PROJECT, path: "notes/deploy.md", text: "Through the helper.", apply: true }));
    expect(undoToast).toHaveBeenCalledWith(expect.objectContaining({ what: "Added notes/deploy.md" }));
  });

  it("won't save a note whose name isn't a .md path", async () => {
    reads({ notes: [], proposals: [], asOf: "2026-11-22T10:00:00.000Z" });
    render(<NotesPage route={at()} />);
    fireEvent.click(await screen.findByRole("button", { name: "New note" }));
    const form = screen.getByRole("region", { name: "New note" });
    fireEvent.change(within(form).getByLabelText(/Name/), { target: { value: "../escape" } });
    expect(within(form).getByRole("button", { name: "Save" })).toBeDisabled();
  });

  it("opens a citation at its lines", async () => {
    const cited = note("notes/deploy.md", "# Deploys\n\nThrough the helper on Unraid.\nNever by hand.");
    reads({ notes: [cited], proposals: [], asOf: "2026-11-22T10:00:00.000Z" });
    render(<NotesPage route={at({ from: 3, to: 3 }, cited.itemId)} />);
    const open = await screen.findByRole("region", { name: "notes/deploy.md" });
    expect(within(open).getByText("Cited · lines 3–3")).toBeInTheDocument();
    expect(within(open).getAllByText("Through the helper on Unraid.").length).toBeGreaterThan(0);
  });

  it("offers Try again when nothing could be read", async () => {
    vi.spyOn(api, "notes").mockRejectedValue(new Error("down"));
    vi.spyOn(api, "project").mockResolvedValue({ id: PROJECT, name: "Board", folder: "board" } as never);
    render(<NotesPage route={at()} />);
    expect(await screen.findByText("Notes couldn't be loaded.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Try again" })).toBeInTheDocument();
  });

  it("cuts out a citation's lines, or says they're gone", () => {
    expect(citedLines("a\nb\nc\nd", { from: 2, to: 3 })).toBe("b\nc");
    expect(citedLines("a\nb", { from: 2, to: 9 })).toBe("b");
    expect(citedLines("a", { from: 4, to: 5 })).toBeNull();
  });
});

describe("Links between notes", () => {
  const plan = note("notes/plan.md", "# Plan\n\nSee [[board|the board]], [[ghost]] and [[twin]].\n\n`[[board]]` stays code.");
  const board = note("notes/board-1.md", "The board ships Friday.");
  const ref = (n: BrainNote) => ({ itemId: n.itemId, projectId: n.projectId, path: n.path });
  const link = (target: string, to: BrainNote[]) => ({ target, heading: null, block: null, alias: null, embed: false, line: 3, to: to.map(ref) });

  const open = async (links = vi.fn()) => {
    reads({ notes: [plan, board], proposals: [], asOf: "2026-11-22T10:00:00.000Z" });
    vi.spyOn(api, "links").mockImplementation(async (id) => {
      links(id);
      return { links: [link("board", [board]), link("ghost", []), link("twin", [plan, board])], backlinks: [{ ...ref(board), line: 1, text: "The board ships Friday." }] };
    });
    render(<NotesPage route={at(null, plan.itemId)} />);
    return screen.findByRole("region", { name: "notes/plan.md" });
  };

  it("draws a link in its own words, going to its note, and leaves code alone", async () => {
    const region = await open();
    const go = await within(region).findByRole("link", { name: "the board" });
    expect(go).toHaveAttribute("href", `/notes?project=${PROJECT}&item=${board.itemId}`);
    fireEvent.click(go);
    expect(window.location.search).toContain(board.itemId);
    expect(within(region).getByText("[[board]]")).toBeInTheDocument();
  });

  it("starts the note a broken link names", async () => {
    const region = await open();
    fireEvent.click(await within(region).findByRole("button", { name: /ghost, no note yet/ }));
    expect(await screen.findByRole("textbox", { name: /Name/ })).toHaveValue("notes/ghost.md");
  });

  it("asks which note when two share the name", async () => {
    const region = await open();
    fireEvent.click(await within(region).findByRole("button", { name: /twin, 2 notes/ }));
    expect(await screen.findByRole("menuitem", { name: /board-1/ })).toBeInTheDocument();
  });

  it("lists what links to the note", async () => {
    await open();
    const list = await screen.findByRole("list", { name: "Linked from" });
    expect(within(list).getByText("The board ships Friday.")).toBeInTheDocument();
  });

  it("says when the links can't be read, with a way to try again", async () => {
    reads({ notes: [plan], proposals: [], asOf: "2026-11-22T10:00:00.000Z" });
    const links = vi.spyOn(api, "links").mockRejectedValueOnce(new Error("down")).mockResolvedValue({ links: [link("ghost", [])], backlinks: [] });
    render(<NotesPage route={at(null, plan.itemId)} />);
    expect(await screen.findByText("Links couldn't be loaded.")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByRole("button", { name: /ghost, no note yet/ })).toBeInTheDocument();
    expect(links).toHaveBeenCalledTimes(2);
  });

  it("offers notes after [[, by their other names too, and writes the picked one", async () => {
    await open();
    const suggest = vi.spyOn(api, "suggest").mockResolvedValue([{ ...ref(board), name: "board-1", alias: "Kanban", link: "board-1|Kanban" }]);
    fireEvent.click(screen.getByRole("button", { name: "Edit" }));
    const text = screen.getByRole<HTMLTextAreaElement>("textbox", { name: /Text/ });
    fireEvent.change(text, { target: { value: "See [[kan", selectionStart: 9, selectionEnd: 9 } });
    expect(await screen.findByText("Kanban")).toBeInTheDocument();
    expect(suggest).toHaveBeenCalledWith(PROJECT, "kan");
    fireEvent.keyDown(text, { key: "Enter" });
    expect(text).toHaveValue("See [[board-1|Kanban]]");
    expect(screen.queryByText("Kanban")).not.toBeInTheDocument();
  });

  it("knows when the caret is in an open link", () => {
    expect(openLink("a [[bo", 6)).toEqual({ from: 4, prefix: "bo" });
    expect(openLink("a [[bo]] c", 10)).toBeNull();
    expect(openLink("a [[bo|x", 8)).toBeNull();
    expect(openLink("a [[bo\nx", 8)).toBeNull();
  });
});

describe("With no connection (w7-02)", () => {
  const plan = note("notes/plan.md", "The plan.\n\nSee [[home base]] and [[nowhere]].");
  const home = note("notes/home base.md", "Home.");
  const seen: BrainNotesResponse = { notes: [plan, home], proposals: [proposal("p1", "notes/plan.md", "waiting", "a", "b"), proposal("p2", "notes/home base.md", "applied", "a", "b")], renames: true, asOf: "2026-11-22T10:00:00.000Z" };
  const lose = () => {
    const gone = new Offline(new Error("gone"));
    vi.spyOn(api, "notes").mockRejectedValue(gone);
    vi.spyOn(api, "links").mockRejectedValue(gone);
    vi.spyOn(api, "project").mockRejectedValue(gone);
    act(() => reportDown());
  };
  afterEach(() => {
    cleanup();
    resetConnection();
    resetOfflineStore();
  });

  it("opens the notes read here before, links and all, and offers no change", async () => {
    reads(seen);
    render(<NotesPage route={at()} />);
    await screen.findByText("Board");
    await screen.findByRole("list", { name: "Notes" });
    cleanup();

    lose();
    render(<NotesPage route={at(null, plan.itemId)} />);
    const open = await screen.findByRole("region", { name: "notes/plan.md" });
    expect(screen.getByText("Board")).toBeInTheDocument();
    await waitFor(() => expect(within(open).getByText("home base")).toHaveAttribute("data-link"));
    // A name nothing has yet is only words here: there's no writing it.
    expect(within(open).queryByRole("button", { name: /no note yet/ })).toBeNull();
    for (const name of ["New note", "Edit", "Rename", "Accept", "Undo"]) expect(screen.queryByRole("button", { name })).toBeNull();
    expect(screen.queryByText("Notes couldn't be loaded.")).toBeNull();
  });

  it("says so when the project's notes were never read here", async () => {
    lose();
    render(<NotesPage route={at()} />);
    expect(await screen.findByText("Notes couldn't be loaded.")).toBeInTheDocument();
  });

  it("reads them again once back, and they can be changed", async () => {
    reads(seen);
    render(<NotesPage route={at(null, plan.itemId)} />);
    await screen.findByRole("button", { name: "Edit" });
    lose();
    await waitFor(() => expect(screen.queryByRole("button", { name: "Edit" })).toBeNull());
    reads({ ...seen, notes: [note("notes/plan.md", "Changed elsewhere."), home] });
    act(() => reportUp());
    expect(await screen.findByText("Changed elsewhere.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Edit" })).toBeInTheDocument();
  });
});
