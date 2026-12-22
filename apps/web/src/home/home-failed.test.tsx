import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

// Home reads from several app-wide stores; each is stood in for here so only the task read varies.
const read = vi.hoisted(() => ({ tasks: null as unknown[] | null, failed: true, load: vi.fn(() => Promise.resolve()), put: vi.fn() }));
vi.mock("../tasks/tasks-state", () => ({ useAllTasks: () => read }));
vi.mock("../chat/conversation-state", () => ({ useConversation: () => ({ sessions: [] }) }));
vi.mock("../shell/projects", () => ({ useProjects: () => [], onThisComputer: () => false }));
vi.mock("../shell/profile", () => ({ useProfile: () => undefined, greetingName: () => undefined }));
vi.mock("../shell/status", () => ({ useViewer: () => null }));
vi.mock("./reminders", () => ({ useReminders: () => ({ runs: [], dismiss: vi.fn() }) }));
vi.mock("./setup-list", () => ({ SetupList: () => null }));
vi.mock("./home-board", () => ({ HomeBoard: () => <div data-testid="board" /> }));

import { Home } from "./home";

afterEach(() => {
  cleanup();
  read.load.mockClear();
});

describe("Home when tasks can't load (SCR-home error state)", () => {
  it("says so and offers Try again, instead of an empty page under the greeting", () => {
    read.tasks = null;
    read.failed = true;
    render(<Home composer={null} />);
    expect(screen.getByText("Tasks couldn't be loaded")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(read.load).toHaveBeenCalledTimes(1);
    expect(screen.queryByTestId("board")).toBeNull();
  });

  it("keeps tasks it already has on the board when a later read fails", () => {
    read.tasks = [];
    read.failed = true;
    render(<Home composer={null} />);
    expect(screen.queryByText("Tasks couldn't be loaded")).toBeNull();
    expect(screen.getByTestId("board")).toBeTruthy();
  });
});
