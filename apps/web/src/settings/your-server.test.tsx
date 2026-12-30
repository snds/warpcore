import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { YourServer } from "@warpcore/contracts/this-computer";
import { setProfile } from "../shell/profile";
import { ProfileSettings } from "./profile-settings";

const OFF: YourServer = { state: "off", url: null, email: null, code: null, signInUrl: null, reached: true, failed: null };
const ON: YourServer = { ...OFF, state: "on", url: "https://warpcore.example.com", email: "ana@example.com" };
const WAITING: YourServer = { ...OFF, state: "waiting", url: ON.url, code: "A1B2", signInUrl: "https://warpcore.example.com/api/connect" };

let calls: string[] = [];
function serve(now: { server: YourServer }, onSignIn: YourServer = WAITING) {
  calls = [];
  vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
    const path = String(input).replace("/api", "");
    if (init?.method && init.method !== "GET") calls.push(`${init.method} ${path} ${init.body ?? ""}`.trim());
    if (path === "/me") return Response.json({ identity: { email: "you@this-computer.local", sub: "local" }, profile: { name: now.server.state === "on" ? "Ana Ruiz" : "ana-mac" }, ...(now.server.email ? { signedInAs: now.server.email } : {}) });
    if (path.endsWith("/sign-in")) now.server = onSignIn;
    if (init?.method === "DELETE" || path.endsWith("/cancel")) now.server = OFF;
    return Response.json(now.server);
  });
  return now;
}
afterEach(() => {
  cleanup();
  setProfile(undefined, null);
  vi.restoreAllMocks();
});
const show = (viewer = "you@this-computer.local") => render(<ProfileSettings viewer={viewer} />);

describe("Your server, in the desktop app's Profile", () => {
  it("signs in through the browser, then shows who and where", async () => {
    const now = serve({ server: OFF });
    show();
    fireEvent.change(await screen.findByRole("textbox", { name: "Server address" }), { target: { value: "warpcore.example.com" } });
    fireEvent.click(screen.getByRole("button", { name: "Sign in" }));
    expect(await screen.findByText("Press Connect if the page shows A1B2")).toBeInTheDocument();
    expect(calls).toEqual(['POST /this-computer/server/sign-in {"address":"warpcore.example.com"}']);
    now.server = ON;
    expect(await screen.findByText("Signed in as ana@example.com", undefined, { timeout: 4_000 })).toBeInTheDocument();
    await waitFor(() => expect(screen.getByRole("textbox", { name: "Name" })).toHaveValue("Ana Ruiz"));
  });

  it("says when projects and chats didn't sync, apart from a server that can't be reached", async () => {
    serve({ server: { ...ON, synced: false } });
    show();
    expect(await screen.findByText("Projects and chats didn't sync. Trying again soon.")).toBeInTheDocument();
    cleanup();
    serve({ server: { ...ON, reached: false } });
    show();
    expect(await screen.findByText("Can't reach it now. Changes wait here.")).toBeInTheDocument();
  });

  it("offers the sign-in again when it ran out", async () => {
    serve({ server: { ...ON, state: "expired" } });
    show();
    expect(await screen.findByText("Your sign-in ran out")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Sign in" }));
    await waitFor(() => expect(calls).toEqual(['POST /this-computer/server/sign-in {"address":"https://warpcore.example.com"}']));
  });

  it("says what's wrong with an address, and signs out", async () => {
    serve({ server: OFF }, { ...OFF, failed: "unreachable" });
    show();
    fireEvent.change(await screen.findByRole("textbox", { name: "Server address" }), { target: { value: "nowhere.example" } });
    fireEvent.click(screen.getByRole("button", { name: "Sign in" }));
    expect(await screen.findByText(/Nothing answered there/)).toBeInTheDocument();
    cleanup();
    serve({ server: ON });
    show();
    fireEvent.click(await screen.findByRole("button", { name: "Sign out" }));
    expect(await screen.findByRole("textbox", { name: "Server address" })).toBeInTheDocument();
  });

  it("isn't there on a server, where the person already signed in", () => {
    serve({ server: OFF });
    show("ana@example.com");
    expect(screen.queryByText("Your server")).toBeNull();
    expect(globalThis.fetch).not.toHaveBeenCalled();
  });
});
