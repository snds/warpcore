import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { TaskView } from "@warpcore/contracts";
import { api } from "../chat/api";
import { ViewerProvider } from "../shell/status";
import { NewRepoDialog, RepoList, typedRepo } from "./repo-picker";

vi.mock("../chat/conversation-state", async (actual) => ({ ...(await actual<object>()), useConversation: () => ({ sessions: [] }) }));
// cmdk scrolls the chosen row into view, which jsdom can't.
Element.prototype.scrollIntoView = () => {};

const here = {
  repos: [
    { repo: "acme/app", branch: "trunk", folder: "~/Work/app", kind: "work" },
    { repo: "ana/site", branch: "main", folder: "~/Projects/site", kind: "personal" },
  ],
  accounts: [
    { login: "ana", kind: "personal" as const },
    { login: "ana-acme", kind: "work" as const },
  ],
};
const sent: unknown[] = [];
let refuse = false;

beforeEach(() => {
  sent.length = 0;
  refuse = false;
  vi.spyOn(api, "tasks").mockResolvedValue({ tasks: [{ repo: { remote: "https://github.com/ana/site.git", baseRef: "dev" } } as TaskView], available: true });
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init?: RequestInit) => {
      if (!url.endsWith("/this-computer/tools/repos")) return Response.json({ projects: [] });
      if (init?.method !== "POST") return Response.json(here);
      sent.push(JSON.parse(String(init.body)));
      return refuse ? Response.json({ error: { code: "conflict", message: "GitHub didn't take that name." } }, { status: 409 }) : Response.json({ repo: "ana-acme/new-thing", branch: "main" }, { status: 201 });
    }),
  );
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const list = (viewer = "you@this-computer.local") => {
  const onPick = vi.fn();
  const onNew = vi.fn();
  render(
    <ViewerProvider value={viewer}>
      <RepoList project={null} none value="" onPick={onPick} onNew={onNew} />
    </ViewerProvider>,
  );
  return { onPick, onNew, find: screen.getByRole("combobox") };
};

describe("the repo list", () => {
  it("takes a repo that isn't listed as an address, and refuses one with a login or inside this server", () => {
    const { find } = list("sean@example.com");
    for (const bad of ["http://github.com/snds/x.git", "https://localhost/x.git", "https://me:secret@github.com/x.git"]) {
      fireEvent.change(find, { target: { value: bad } });
      expect(screen.getByRole("status").textContent).toContain("https address outside this server");
      expect(screen.queryByRole("option")).toBeNull();
    }
    fireEvent.change(find, { target: { value: "nothing here" } });
    expect(screen.getByRole("status").textContent).toBe("No repo by that name. Paste its address to use it.");
    for (const typed of ["snds/x", "github.com/snds/x", "git@github.com:snds/x"]) expect(typedRepo(typed), typed).toBe("https://github.com/snds/x");
    expect(typedRepo("https://gitlab.com/a/b.git")).toBe("https://gitlab.com/a/b.git");
    expect(typedRepo("lockdown")).toBeNull();
  });

  it("lists the repos found here once each, and picks one with its own branch", async () => {
    const { onPick, onNew, find } = list();
    await waitFor(() => expect(screen.getAllByRole("option").map((o) => o.textContent)).toEqual(["New repo", "No repo", "ana/site", "acme/appWork"]));
    fireEvent.click(screen.getByRole("option", { name: /acme\/app/ }));
    expect(onPick).toHaveBeenCalledWith({ remote: "https://github.com/acme/app", baseRef: "trunk" });
    fireEvent.change(find, { target: { value: "new thing" } });
    fireEvent.click(screen.getByRole("option", { name: "New repo “new thing”" }));
    expect(onNew).toHaveBeenCalledWith("new thing", here.accounts);
  });
});

describe("New repo", () => {
  it("is private in the personal account unless told otherwise, and hands over what GitHub made", async () => {
    const onMade = vi.fn();
    render(<NewRepoDialog startName="new thing" accounts={here.accounts} work={false} onMade={onMade} onClose={() => {}} />);
    const form = await screen.findByRole("dialog", { name: "New repo" });
    expect(within(form).getByRole("textbox", { name: "Name" })).toHaveValue("new-thing");
    expect(within(form).getByRole("radio", { name: "Private" })).toHaveAttribute("aria-checked", "true");
    expect(within(form).getByRole("radio", { name: /ana · Personal/ })).toHaveAttribute("aria-checked", "true");
    refuse = true;
    fireEvent.click(within(form).getByRole("button", { name: "Create" }));
    expect(await within(form).findByText("GitHub didn't take that name.")).toBeTruthy();
    expect(onMade).not.toHaveBeenCalled();
    refuse = false;
    fireEvent.click(within(form).getByRole("radio", { name: /ana-acme/ }));
    fireEvent.click(within(form).getByRole("button", { name: "Create" }));
    await waitFor(() => expect(onMade).toHaveBeenCalledWith({ remote: "https://github.com/ana-acme/new-thing", baseRef: "main" }));
    expect(sent.at(-1)).toEqual({ login: "ana-acme", name: "new-thing", private: true });
  });
});
