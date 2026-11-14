import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { routeFor } from "../chat/route";
import { RefreshProvider, rootOf, scrollContentToTop, useReselect, useRunReselect, useSectionRefresh } from "./refresh";

beforeEach(() => window.history.replaceState(null, "", "/"));
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

/** A section that fetches itself again, with its Check again action, as each list does. */
function Section({ fetch, name = "Tasks" }: { fetch: () => unknown; name?: string }) {
  const refresh = useSectionRefresh(fetch);
  return (
    <section aria-label={name} aria-busy={refresh.checking || undefined}>
      <button onClick={() => void refresh.checkAgain()}>Check again</button>
      <button onClick={() => void refresh.onRefresh()}>Pull</button>
    </section>
  );
}

function Tab({ path, section }: { path: string; section: "chat" | "docs" | "tasks" }) {
  const reselect = useRunReselect(routeFor(path, ""));
  return <button onClick={() => reselect(section)}>Again</button>;
}

describe("useSectionRefresh", () => {
  it("runs the section's read and the shell's, from a pull and from Check again, and says it's working until both settle", async () => {
    let done: () => void = () => {};
    const fetch = vi.fn(() => new Promise<void>((resolve) => (done = resolve)));
    const shell = vi.fn();
    render(
      <RefreshProvider shell={shell}>
        <Section fetch={fetch} />
      </RefreshProvider>,
    );
    fireEvent.click(screen.getByRole("button", { name: "Pull" }));
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(shell).toHaveBeenCalledTimes(1);
    await waitFor(() => expect(screen.getByRole("region", { name: "Tasks" })).toHaveAttribute("aria-busy", "true"));
    await act(async () => done());
    await waitFor(() => expect(screen.getByRole("region", { name: "Tasks" })).not.toHaveAttribute("aria-busy"));
    fireEvent.click(screen.getByRole("button", { name: "Check again" }));
    expect(fetch).toHaveBeenCalledTimes(2);
    expect(shell).toHaveBeenCalledTimes(2);
  });

  it("runs the newest section's read, and the one before's again once that has gone", () => {
    const first = vi.fn();
    const second = vi.fn();
    const shell = vi.fn();
    const { rerender } = render(
      <RefreshProvider shell={shell}>
        <Section fetch={first} name="List" />
        <Section fetch={second} name="Detail" />
      </RefreshProvider>,
    );
    fireEvent.click(screen.getAllByRole("button", { name: "Check again" })[0]!);
    expect(second).toHaveBeenCalledTimes(1);
    expect(first).not.toHaveBeenCalled();
    rerender(
      <RefreshProvider shell={shell}>
        <Section fetch={first} name="List" />
      </RefreshProvider>,
    );
    fireEvent.click(screen.getByRole("button", { name: "Check again" }));
    expect(first).toHaveBeenCalledTimes(1);
  });

  it("a read that fails still ends the refresh: the section says so itself", async () => {
    const shell = vi.fn();
    render(
      <RefreshProvider shell={shell}>
        <Section fetch={() => Promise.reject(new Error("offline"))} />
      </RefreshProvider>,
    );
    fireEvent.click(screen.getByRole("button", { name: "Pull" }));
    await waitFor(() => expect(screen.getByRole("region", { name: "Tasks" })).not.toHaveAttribute("aria-busy"));
  });
});

describe("a second press on the active tab", () => {
  it("goes to the section's root from a pushed screen, and fetches again", async () => {
    const fetch = vi.fn();
    const shell = vi.fn();
    window.history.replaceState(null, "", "/tasks/11111111-1111-4111-8111-111111111111");
    render(
      <RefreshProvider shell={shell}>
        <Section fetch={fetch} />
        <Tab path={window.location.pathname} section="tasks" />
      </RefreshProvider>,
    );
    fireEvent.click(screen.getByRole("button", { name: "Again" }));
    expect(window.location.pathname).toBe("/tasks");
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(shell).toHaveBeenCalledTimes(1);
  });

  it("runs what the screen registered instead of scrolling to the top: a chat goes to its newest message", async () => {
    const newest = vi.fn();
    const top = vi.spyOn(window, "requestAnimationFrame").mockImplementation((run) => {
      run(0);
      return 0;
    });
    function Chat() {
      useReselect("chat", newest);
      return null;
    }
    render(
      <RefreshProvider shell={() => {}}>
        <Chat />
        <Tab path="/c/11111111-1111-4111-8111-111111111111" section="chat" />
      </RefreshProvider>,
    );
    fireEvent.click(screen.getByRole("button", { name: "Again" }));
    expect(newest).toHaveBeenCalledTimes(1);
    // A chat's root is the chat that's open: the press doesn't leave it.
    expect(window.location.pathname).toBe("/");
    top.mockRestore();
  });

  it("knows each section's root", () => {
    expect(rootOf("tasks", routeFor("/tasks/11111111-1111-4111-8111-111111111111", ""))).toBe("/tasks");
    expect(rootOf("tasks", routeFor("/tasks", ""))).toBeNull();
    expect(rootOf("docs", routeFor("/docs/11111111-1111-4111-8111-111111111111", ""))).toBe("/docs");
    expect(rootOf("chat", routeFor("/c/11111111-1111-4111-8111-111111111111", ""))).toBeNull();
    expect(rootOf("chat", routeFor("/chats", ""))).toBe("/");
  });

  it("scrolls every scroller in the content back to its top", () => {
    document.body.innerHTML = '<main data-slot="app-frame-main"><div id="list"></div></main>';
    const list = document.getElementById("list")!;
    Object.defineProperty(list, "scrollHeight", { configurable: true, value: 2000 });
    Object.defineProperty(list, "clientHeight", { configurable: true, value: 600 });
    list.scrollTop = 400;
    const to = vi.fn();
    list.scrollTo = to as never;
    scrollContentToTop();
    expect(to).toHaveBeenCalledWith(expect.objectContaining({ top: 0 }));
  });
});
