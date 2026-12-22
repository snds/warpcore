import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { OnThisPhone } from "./on-this-phone";
import { PHONE_KEY } from "./setup-answered";

const phone = { publicKey: "BKey" as string | null, permission: "default" as NotificationPermission, answer: "granted" as NotificationPermission, subscribed: false, standalone: false, refuse: false };
const sent: { method: string; body: string }[] = [];
const subscription = { toJSON: () => ({ endpoint: "https://web.push.apple.com/x", keys: { p256dh: "a", auth: "b" } }), unsubscribe: async () => (phone.subscribed = false) };

beforeEach(() => {
  Object.assign(phone, { publicKey: "BKey", permission: "default", answer: "granted", subscribed: false, standalone: false, refuse: false });
  sent.length = 0;
  localStorage.removeItem(PHONE_KEY);
  const pushManager = { getSubscription: async () => (phone.subscribed ? subscription : null), subscribe: async () => ((phone.subscribed = true), subscription) };
  vi.stubGlobal("PushManager", class {});
  vi.stubGlobal("Notification", { get permission() { return phone.permission; }, requestPermission: async () => (phone.permission = phone.answer) });
  vi.stubGlobal("matchMedia", (query: string) => ({ matches: query.includes("standalone") && phone.standalone, addEventListener() {}, removeEventListener() {} }));
  Object.defineProperty(navigator, "serviceWorker", { configurable: true, value: { getRegistration: async () => ({ pushManager }) } });
  vi.spyOn(globalThis, "fetch").mockImplementation(async (_input, init) => {
    if (init?.method === "PUT") {
      sent.push({ method: "PUT", body: String(init.body) });
      return new Response(JSON.stringify(phone.refuse ? { error: { message: "no" } } : { ok: true }), { status: phone.refuse ? 500 : 200 });
    }
    return new Response(JSON.stringify({ publicKey: phone.publicKey }), { status: 200 });
  });
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  Reflect.deleteProperty(navigator, "serviceWorker");
});

const notifyRow = () => screen.findByText("Know when something needs you");

describe("On this phone", () => {
  it("shows the taps that add it to the Home Screen", async () => {
    render(<OnThisPhone />);
    fireEvent.click(await screen.findByText("Add to Home Screen"));
    expect(await screen.findByRole("dialog", { name: "Add Warpcore to your Home Screen" })).toBeTruthy();
    expect(screen.getAllByRole("listitem").some((it) => it.textContent?.includes("Add to Home"))).toBe(true);
  });

  it("opens Chrome's own dialog in one tap where there is one", async () => {
    const prompt = vi.fn(async () => undefined);
    window.dispatchEvent(Object.assign(new Event("beforeinstallprompt"), { prompt }));
    render(<OnThisPhone />);
    fireEvent.click(await screen.findByText("Add to Home Screen"));
    fireEvent.click(await screen.findByRole("button", { name: "Add" }));
    await vi.waitFor(() => expect(prompt).toHaveBeenCalledOnce());
    // Used once: after that the sheet shows the taps.
    await vi.waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    fireEvent.click(screen.getByText("Add to Home Screen"));
    expect(await screen.findByRole("button", { name: "Got it" })).toBeTruthy();
  });

  it("asks once, tells the server this device, and is then done for good", async () => {
    phone.standalone = true;
    render(<OnThisPhone />);
    fireEvent.click(await notifyRow());
    fireEvent.click(await screen.findByRole("button", { name: "Turn on" }));
    await vi.waitFor(() => expect(localStorage.getItem(PHONE_KEY)).toBe("done"));
    expect(JSON.parse(sent[0]!.body)).toEqual({ endpoint: "https://web.push.apple.com/x", keys: { p256dh: "a", auth: "b" } });
    expect(screen.queryByRole("region", { name: "On this phone" })).toBeNull();
  });

  it("isn't on when the server never heard of it, and can be tried again", async () => {
    phone.standalone = true;
    phone.refuse = true;
    render(<OnThisPhone />);
    fireEvent.click(await notifyRow());
    fireEvent.click(await screen.findByRole("button", { name: "Turn on" }));
    expect((await screen.findByRole("alert")).textContent).toContain("couldn't be turned on");
    expect(phone.subscribed).toBe(false);
    phone.refuse = false;
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    await vi.waitFor(() => expect(localStorage.getItem(PHONE_KEY)).toBe("done"));
  });

  it("says where to allow them once they're blocked", async () => {
    phone.permission = "denied";
    render(<OnThisPhone />);
    fireEvent.click(await notifyRow());
    expect(await screen.findByText(/blocked for Warpcore/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Turn on" })).toBeNull();
  });

  it("offers no notifications where the server or the browser can't send them", async () => {
    phone.publicKey = null;
    render(<OnThisPhone />);
    expect(await screen.findByText("Add to Home Screen")).toBeTruthy();
    expect(screen.queryByText("Know when something needs you")).toBeNull();
  });

  it("stays hidden once hidden", async () => {
    render(<OnThisPhone />);
    fireEvent.click(await screen.findByRole("button", { name: "Hide On this phone" }));
    expect(screen.queryByRole("region", { name: "On this phone" })).toBeNull();
    expect(localStorage.getItem(PHONE_KEY)).not.toBeNull();
  });
});
