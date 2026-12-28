import { cleanup, render, screen } from "@testing-library/react";
import type { Project } from "@warpcore/contracts";
import { afterEach, describe, expect, it, vi } from "vitest";
import { api } from "../chat/api";
import { ViewerProvider } from "../shell/status";
import { ProjectConnectors } from "./project-settings-sections";

vi.mock("../shell/toasts", () => ({ useToast: () => () => {}, useUndoToast: () => () => {} }));

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const show = (viewer: string) =>
  render(
    <ViewerProvider value={viewer}>
      <ProjectConnectors project={{ id: "11111111-1111-4111-8111-111111111111", name: "Garden" } as Project} everyName={["Garden"]} />
    </ViewerProvider>,
  );

describe("a project's connectors", () => {
  it("lists download sources on a server, whose work reads them", async () => {
    vi.spyOn(api, "sources").mockResolvedValue({ sources: [], keysAllowed: true });
    show("ana@example.com");
    expect(await screen.findByText("No download sources yet.")).toBeTruthy();
  });

  it("leaves them out on one computer, where agents reach npm and nothing else", () => {
    const read = vi.spyOn(api, "sources");
    show("ana@this-computer.local");
    expect(screen.getByText("File work in Linear")).toBeTruthy();
    expect(screen.queryByText("Download sources")).toBeNull();
    expect(read).not.toHaveBeenCalled();
  });
});
