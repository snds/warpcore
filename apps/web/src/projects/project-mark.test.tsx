import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { Project } from "@warpcore/contracts";
import { api } from "../chat/api";
import { defaultSwatch, projectMark } from "../shell/projects";
import { DeleteProjectQuestion, findIcons, InactiveProjectsDialog, projectIcons, ProjectMarkDialog, RenameProjectDialog } from "./project-mark";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const NOW = "2026-11-26T10:00:00.000Z";
const project = (extra: Partial<Project> = {}): Project =>
  ({ id: "33333333-3333-4333-8333-333333333333", name: "Harbour", folder: "harbour", unsorted: false, partition: "personal", createdAt: NOW, updatedAt: NOW, archived: false, icon: null, swatch: null, ...extra }) as Project;

describe("a project's mark (TH.3)", () => {
  it("is its own glyph and colour, the defaults until picked, and a neutral tile for no colour", () => {
    const p = project();
    expect(projectMark(p)).toEqual({ icon: "folder", swatch: defaultSwatch(p.id) });
    expect(projectMark({ ...p, icon: "bicycle", swatch: 4 })).toEqual({ icon: "bicycle", swatch: 4 });
    expect(projectMark({ ...p, swatch: 0 }).swatch).toBeNull();
  });

  it("offers Unicron's glyphs less a control's own, found by any of their words", () => {
    const icons = projectIcons(["folder", "chevron--down", "close", "document--add", "ZIP", "bicycle"]);
    expect(icons).toEqual(["folder", "document--add", "bicycle"]);
    expect(findIcons(icons, "add doc")).toEqual(["document--add"]);
    expect(findIcons(icons, "  ")).toEqual(icons);
  });
});

describe("Icon and colour", () => {
  it("saves the picked glyph and colour", async () => {
    const save = vi.spyOn(api, "updateProject").mockResolvedValue(project());
    const onClose = vi.fn();
    render(<ProjectMarkDialog project={project()} onClose={onClose} />);
    const dialog = await screen.findByRole("dialog", { name: "Icon and colour" });
    fireEvent.change(within(dialog).getByRole("searchbox", { name: "Find an icon" }), { target: { value: "bicycle" } });
    fireEvent.click(within(dialog).getByRole("radio", { name: "bicycle" }));
    fireEvent.click(within(dialog).getByRole("radio", { name: "No colour" }));
    expect(within(dialog).getByRole("radio", { name: "No colour" })).toHaveAttribute("aria-checked", "true");
    fireEvent.click(within(dialog).getByRole("button", { name: "Save" }));
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(save).toHaveBeenCalledWith(project().id, { icon: "bicycle", swatch: 0 });
  });

  it("says when no glyph matches, and Reset goes back to the defaults", async () => {
    const save = vi.spyOn(api, "updateProject").mockResolvedValue(project());
    render(<ProjectMarkDialog project={project({ icon: "bicycle", swatch: 3 })} onClose={() => {}} />);
    const dialog = await screen.findByRole("dialog", { name: "Icon and colour" });
    fireEvent.change(within(dialog).getByRole("searchbox", { name: "Find an icon" }), { target: { value: "zzzz" } });
    expect(within(dialog).getByText("No icon matches “zzzz”.")).toBeInTheDocument();
    fireEvent.click(within(dialog).getByRole("button", { name: "Reset icon and color" }));
    await waitFor(() => expect(save).toHaveBeenCalledWith(project().id, { icon: null, swatch: null }));
  });
});

describe("Rename project", () => {
  it("saves a new name, and says on the field when it's empty", async () => {
    const save = vi.spyOn(api, "updateProject").mockResolvedValue(project({ name: "Harbor" }));
    const onClose = vi.fn();
    render(<RenameProjectDialog project={project()} onClose={onClose} />);
    const dialog = await screen.findByRole("dialog", { name: "Rename project" });
    const field = within(dialog).getByRole("textbox", { name: "Name" });
    fireEvent.change(field, { target: { value: "  " } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Save" }));
    expect(field).toHaveAccessibleDescription("Enter a name.");
    await waitFor(() => expect(field).toHaveFocus());
    expect(save).not.toHaveBeenCalled();
    fireEvent.change(field, { target: { value: " Harbor " } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Save" }));
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(save).toHaveBeenCalledWith(project().id, { name: "Harbor" });
  });
});

describe("Rename project, left as it was", () => {
  it("closes on Save without a write", async () => {
    const save = vi.spyOn(api, "updateProject").mockResolvedValue(project());
    const onClose = vi.fn();
    render(<RenameProjectDialog project={project()} onClose={onClose} />);
    const dialog = await screen.findByRole("dialog", { name: "Rename project" });
    fireEvent.click(within(dialog).getByRole("button", { name: "Save" }));
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(save).not.toHaveBeenCalled();
  });
});

describe("Delete project", () => {
  it("stays off until the name is typed, then deletes; a failure stays open", async () => {
    const remove = vi.spyOn(api, "deleteProject").mockRejectedValueOnce(new Error("offline")).mockResolvedValueOnce(undefined);
    const onDeleted = vi.fn();
    render(<DeleteProjectQuestion project={project()} onClose={() => {}} onDeleted={onDeleted} />);
    const dialog = await screen.findByRole("dialog", { name: "Delete Harbour?" });
    expect(within(dialog).getByText(/gone for good/)).toBeInTheDocument();
    const yes = within(dialog).getByRole("button", { name: "Delete" });
    expect(yes).toBeDisabled();
    fireEvent.click(yes);
    expect(remove).not.toHaveBeenCalled();
    fireEvent.change(within(dialog).getByRole("textbox", { name: "Type Harbour to confirm" }), { target: { value: "Harbour" } });
    expect(yes).toBeEnabled();
    fireEvent.click(yes);
    await waitFor(() => expect(remove).toHaveBeenCalledTimes(1));
    expect(onDeleted).not.toHaveBeenCalled();
    fireEvent.click(yes);
    await waitFor(() => expect(onDeleted).toHaveBeenCalled());
    expect(remove).toHaveBeenCalledWith(project().id);
  });
});

describe("Inactive projects", () => {
  it("lists them and makes one active again", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ projects: [project({ archived: true }), project({ id: "44444444-4444-4444-8444-444444444444", name: "Quay" })] }))));
    const save = vi.spyOn(api, "updateProject").mockResolvedValue(project());
    const onReactivated = vi.fn();
    render(<InactiveProjectsDialog onClose={() => {}} onReactivated={onReactivated} />);
    const dialog = await screen.findByRole("dialog", { name: "Inactive projects" });
    const list = await within(dialog).findByRole("list", { name: "Inactive projects" });
    expect(within(list).getAllByRole("listitem")).toHaveLength(1);
    fireEvent.click(within(list).getByRole("button", { name: "Make active" }));
    await waitFor(() => expect(onReactivated).toHaveBeenCalled());
    expect(save).toHaveBeenCalledWith(project().id, { archived: false });
    vi.unstubAllGlobals();
  });
});
