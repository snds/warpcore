import type { ChoiceDevice } from "@warpcore/contracts/sync";
import { z } from "zod";
import { onTouch, sendKeys } from "../chat/send-key";
import { WAYS } from "../code/finish-with";
import { applyTextSize, isTextSize } from "../text-size";
import { CHOICES_HEARD } from "./heard";

/**
 * The person's own choices, the same on each of their devices (Sean, 2026-12-29). Each device keeps them itself, as
 * before, so it needs no connection. This tells the server what changed here, and takes in what changed elsewhere.
 */
type Choice = { /** On every device. */ name: string; /** On this one. */ key: string; known: (value: string) => boolean; /** What a device that was never told has, so it isn't taken for a choice. */ usual?: string };
const touch = () => onTouch();
const CHOICES = (): Choice[] => [
  { name: "app/theme", key: "warpcore.theme", known: (it) => ["light", "dark", "system"].includes(it), usual: "system" },
  { name: "app/text-size", key: "warpcore.textSize", known: isTextSize, usual: "default" },
  // A touch keyboard has other keys, so phones follow phones here.
  { name: touch() ? "app/send-with-touch" : "app/send-with", key: "warpcore.sendKey", known: (it) => sendKeys(touch()).some((key) => key === it) },
  { name: "app/finish-with", key: "warpcore.code.finish", known: (it) => WAYS.some((way) => way === it) },
];

const OFF = "warpcore.follow.off";
const BASE = "warpcore.follow.base";
const DEVICE = "warpcore.follow.device";
/** A change here goes out within this. */
const LOOK_MS = 3_000;
/** And one made elsewhere comes in within this, while the app is in view. */
const ASK_MS = 60_000;
const Known = z.record(z.string(), z.string());

export const follows = () => localStorage.getItem(OFF) === null;

/** This device, as the others list it. The desktop app's server puts its computer's own name instead. */
export function thisDevice(): ChoiceDevice {
  let id = localStorage.getItem(DEVICE);
  if (!id) localStorage.setItem(DEVICE, (id = crypto.randomUUID()));
  const says = navigator.userAgent;
  // An iPad says it's a Mac, but no Mac has a touch screen.
  const pad = /iPad/.test(says) || (/Macintosh/.test(says) && navigator.maxTouchPoints > 1);
  if (pad) return { id, name: "iPad", kind: "tablet" };
  if (/iPhone/.test(says)) return { id, name: "iPhone", kind: "phone" };
  if (/Android/.test(says)) return /Mobile/.test(says) ? { id, name: "Android phone", kind: "phone" } : { id, name: "Android tablet", kind: "tablet" };
  return { id, name: /Macintosh/.test(says) ? "Mac" : /Windows/.test(says) ? "Windows PC" : "Computer", kind: "computer" };
}

function base(): Record<string, string> {
  try {
    return Known.parse(JSON.parse(localStorage.getItem(BASE) ?? "{}"));
  } catch {
    return {};
  }
}

/** What this device has. A choice it doesn't know stays as it was, so an older app here never undoes a newer one's. */
export function mineNow(was: Record<string, string>): Record<string, string> {
  const mine = { ...was };
  for (const { name, key, known, usual } of CHOICES()) {
    const value = localStorage.getItem(key);
    if (value !== null && known(value) && (value !== usual || name in was)) mine[name] = value;
  }
  return mine;
}

/** Takes in what everyone has now, and says so if anything here is different. */
export function hear(now: Record<string, string>): void {
  let heard = false;
  for (const { name, key, known } of CHOICES()) {
    const value = now[name];
    if (value === undefined || !known(value) || localStorage.getItem(key) === value) continue;
    localStorage.setItem(key, value);
    if (name === "app/text-size" && isTextSize(value)) applyTextSize(value);
    heard = true;
  }
  localStorage.setItem(BASE, JSON.stringify(now));
  if (heard) window.dispatchEvent(new Event(CHOICES_HEARD));
}

let asking: Promise<boolean> | null = null;
/** False: there's nobody to ask, as with a server from before this. Out of reach, it waits for the next turn. */
export function followNow(): Promise<boolean> {
  return (asking ??= (async () => {
    try {
      const was = base();
      const mine = mineNow(was);
      // Not the app's own way of asking: this is behind the scenes, so a miss is no reason to say anything.
      const answer = await fetch("/api/sync/choices", { method: "PUT", redirect: "manual", headers: { "content-type": "application/json" }, body: JSON.stringify({ device: thisDevice(), base: was, mine }) });
      if (answer.status === 404) return false;
      const said = z.object({ choices: Known }).safeParse(answer.ok ? await answer.json() : null);
      // Changed here while it answered: that goes first, with the next turn.
      if (said.success && follows() && JSON.stringify(mineNow(was)) === JSON.stringify(mine)) hear(said.data.choices);
    } catch {
      // No connection, or an answer that isn't one.
    }
    return true;
  })().finally(() => (asking = null)));
}

export function setFollows(on: boolean): void {
  if (on) localStorage.removeItem(OFF);
  else localStorage.setItem(OFF, "yes");
  if (on) void followNow();
}

/** Runs while the app is open. Returns what stops it. */
export function follow(): () => void {
  let last = 0;
  let over = false;
  const ask = async () => {
    last = Date.now();
    if (!(await followNow())) stop();
  };
  const look = () => {
    if (over || !follows() || document.visibilityState !== "visible" || !navigator.onLine) return;
    const was = base();
    if (Date.now() - last > ASK_MS || JSON.stringify(mineNow(was)) !== JSON.stringify(was)) void ask();
  };
  const back = () => {
    last = 0;
    look();
  };
  const timer = setInterval(look, LOOK_MS);
  document.addEventListener("visibilitychange", back);
  const stop = () => {
    over = true;
    clearInterval(timer);
    document.removeEventListener("visibilitychange", back);
  };
  look();
  return stop;
}
