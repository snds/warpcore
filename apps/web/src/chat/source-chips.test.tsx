import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { Citation } from "@warpcore/contracts";
import { SourceChips, sourceLabel } from "./source-chips";

const apiRequest = vi.hoisted(() => vi.fn());
vi.mock("./api", () => ({ apiRequest }));

afterEach(() => {
  cleanup();
  apiRequest.mockReset();
  window.history.replaceState(null, "", "/");
});

const PROJECT = "11111111-1111-4111-8111-111111111111";
const cite = (path: string, from: number, to: number, projectId: string | null = PROJECT): Citation => ({
  itemId: `n-${path.length.toString().padStart(8, "0")}`,
  projectId,
  path,
  lines: { from, to },
  text: "Deploys go through the helper.",
  hash: "sha256:x",
});

describe("cited sources under a reply (T2.6)", () => {
  it("names each note by its file and lines", () => {
    expect(sourceLabel(cite("notes/deploy.md", 3, 5))).toBe("deploy.md · lines 3–5");
    expect(sourceLabel(cite("plan.md", 2, 2))).toBe("plan.md · line 2");
  });

  it("opens the note at the cited lines, in its project or the person's own workspace", async () => {
    apiRequest.mockResolvedValue({ stale: [false, false] });
    render(<SourceChips messageId="m1" sources={[cite("notes/deploy.md", 3, 5), cite("memory/me.md", 1, 1, null)]} />);
    const list = screen.getByRole("list", { name: "Sources" });
    fireEvent.click(within(list).getByRole("button", { name: "Open notes/deploy.md, lines 3–5" }));
    expect(window.location.pathname + window.location.search).toBe(`/notes?project=${PROJECT}&item=n-00000015&lines=3-5`);
    fireEvent.click(within(list).getByRole("button", { name: "Open memory/me.md, line 1" }));
    expect(window.location.pathname + window.location.search).toBe("/notes?item=n-00000012&lines=1-1");
  });

  it("says in words when a note changed since it was cited", async () => {
    apiRequest.mockResolvedValue({ stale: [true] });
    render(<SourceChips messageId="m2" sources={[cite("notes/deploy.md", 3, 5)]} />);
    expect(await screen.findByText("· changed since")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Open notes/deploy.md, lines 3–5, changed since" })).toBeInTheDocument();
    expect(apiRequest).toHaveBeenCalledWith(expect.anything(), "/brain/stale", { citations: [cite("notes/deploy.md", 3, 5)] });
  });

  it("shows nothing for a reply that used no notes, and asks nothing", () => {
    const { container } = render(<SourceChips messageId="m3" sources={null} />);
    expect(container).toBeEmptyDOMElement();
    expect(apiRequest).not.toHaveBeenCalled();
  });
});
