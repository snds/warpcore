import { cleanup, render, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { api } from "../chat/api";
import { tasksChanged, useSessionTasks } from "./tasks-state";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

function Probe({ sessionId }: { sessionId: string }) {
  useSessionTasks(sessionId);
  return null;
}

describe("a chat's tasks", () => {
  it("look again at once when a reply says it started one in that chat, and only that chat", async () => {
    const read = vi.spyOn(api, "tasks").mockResolvedValue({ tasks: [], available: true });
    render(<Probe sessionId="s1" />);
    await waitFor(() => expect(read).toHaveBeenCalledTimes(1));
    tasksChanged("s2");
    tasksChanged("s1");
    await waitFor(() => expect(read).toHaveBeenCalledTimes(2));
    await new Promise((settle) => setTimeout(settle, 20));
    expect(read).toHaveBeenCalledTimes(2);
    expect(read).toHaveBeenLastCalledWith({ sessionId: "s1" });
  });
});
