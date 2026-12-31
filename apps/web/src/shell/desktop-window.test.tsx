import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { DesktopWindowControls, matchDesktopWindow, startDesktopWindow, windowControls } from "./desktop-window";

const shell = window as unknown as Record<string, unknown>;
const invoke = vi.fn<(command: string, args: { what: string }) => Promise<unknown>>();
const asked = () => invoke.mock.calls.map(([, { what }]) => what);
const page = (html: string) => {
  document.body.replaceChildren(...new DOMParser().parseFromString(html, "text/html").body.childNodes);
  return (selector: string) => document.querySelector(selector)!;
};

beforeEach(() => {
  invoke.mockReset().mockResolvedValue(false);
});
afterEach(() => {
  delete shell.__WARPCORE_WINDOW__;
  delete shell.__TAURI_INTERNALS__;
});

it("in a browser, or a desktop app that keeps its own title bar, asks for nothing", () => {
  shell.__TAURI_INTERNALS__ = { invoke };
  startDesktopWindow();
  matchDesktopWindow("dark");
  const { container } = render(<DesktopWindowControls />);
  expect(windowControls()).toBeUndefined();
  expect(container).toBeEmptyDOMElement();
  expect(invoke).not.toHaveBeenCalled();
});

it("on a Mac it takes the title bar, and its rows move the window while their buttons don't", () => {
  shell.__WARPCORE_WINDOW__ = "mac";
  shell.__TAURI_INTERNALS__ = { invoke };
  startDesktopWindow();
  expect(asked()).toEqual(["claim"]);
  const at = page('<header data-slot="title-row"><span>Home</span><button><i>Menu</i></button></header><main><p>Words</p></main>');
  fireEvent.mouseDown(at("span"), { detail: 1 });
  fireEvent.mouseDown(at("span"), { detail: 2 });
  expect(asked()).toEqual(["claim", "drag", "zoom"]);
  fireEvent.mouseDown(at("i"));
  fireEvent.mouseDown(at("p"));
  fireEvent.mouseDown(at("span"), { button: 2 });
  expect(asked()).toHaveLength(3);
});

it("on Windows it draws the three buttons, and the middle one follows the window", async () => {
  shell.__WARPCORE_WINDOW__ = "windows";
  shell.__TAURI_INTERNALS__ = { invoke };
  document.body.replaceChildren();
  render(<DesktopWindowControls />);
  fireEvent.click(screen.getByRole("button", { name: "Minimize" }));
  fireEvent.click(screen.getByRole("button", { name: "Close" }));
  expect(asked()).toEqual(["maximized", "minimize", "close"]);
  invoke.mockResolvedValue(true);
  fireEvent(window, new Event("resize"));
  await waitFor(() => expect(screen.getByRole("button", { name: "Restore" })).toBeInTheDocument());
});

it("tells the window which light or dark was chosen", () => {
  shell.__WARPCORE_WINDOW__ = "mac";
  shell.__TAURI_INTERNALS__ = { invoke };
  for (const theme of ["dark", "light", "system"] as const) matchDesktopWindow(theme);
  expect(asked()).toEqual(["dark", "light", "system"]);
});
