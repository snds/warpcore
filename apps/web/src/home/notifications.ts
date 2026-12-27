import { PushResponse } from "@warpcore/contracts/push";
import { z } from "zod";
import { apiRequest } from "../chat/api";

const Ok = z.object({ ok: z.boolean() });

/** `off`: not asked yet. `blocked`: refused, and only the phone's own settings can change it. Null: not possible here. */
export type NotifyState = "on" | "off" | "blocked" | null;

const supported = () => "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;

async function worker(): Promise<ServiceWorkerRegistration | null> {
  return (await navigator.serviceWorker.getRegistration()) ?? null;
}

/** What this device can do now. The server is asked too: one without a key to keep addresses with sends none. */
export async function readNotify(): Promise<NotifyState> {
  if (!supported()) return null;
  const { publicKey } = await apiRequest(PushResponse, "/push");
  const registration = publicKey ? await worker() : null;
  if (!registration) return null;
  if (Notification.permission === "denied") return "blocked";
  if (Notification.permission !== "granted") return "off";
  return (await registration.pushManager.getSubscription()) ? "on" : "off";
}

/** Asks the person, then tells the server where this device is. Call it from a tap: browsers refuse otherwise. */
export async function turnOnNotify(): Promise<NotifyState> {
  const permission = await Notification.requestPermission();
  if (permission !== "granted") return permission === "denied" ? "blocked" : "off";
  const [{ publicKey }, registration] = await Promise.all([apiRequest(PushResponse, "/push"), worker()]);
  if (!publicKey || !registration) return null;
  const old = await registration.pushManager.getSubscription();
  // One made for another server key would be refused later, silently.
  await old?.unsubscribe();
  const made = await registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: publicKey });
  try {
    const { endpoint, keys } = made.toJSON();
    await apiRequest(Ok, "/push/device", { endpoint, keys }, "PUT");
  } catch (error) {
    // The server doesn't know it, so it isn't on.
    await made.unsubscribe().catch(() => undefined);
    throw error;
  }
  return "on";
}
