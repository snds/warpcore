import { useSyncExternalStore } from "react";
import { Profile } from "@warpcore/contracts";
import { z } from "zod";
import { apiRequest } from "../chat/api";
import { greetingNameFrom, nameFrom, onThisComputer } from "./projects";

/**
 * The signed-in person's name and photo (Settings, Profile), shared by every place that shows them: the
 * sidebar's account row, Home's greeting and Settings' account card. `/api/me` fills it as the app starts.
 */
let current: Profile | undefined;
/** In the desktop app, the address the person signed in to their own server with. */
let account: string | undefined;
const listeners = new Set<() => void>();

/** `signedInAs`: null for none. Left out, it stays as it was. */
export function setProfile(next: Profile | undefined, signedInAs?: string | null) {
  current = next;
  if (signedInAs !== undefined) account = signedInAs ?? undefined;
  listeners.forEach((listener) => listener());
}

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => void listeners.delete(listener);
};

export const useProfile = (): Profile | undefined => useSyncExternalStore(subscribe, () => current);

/** The line under the person's name: the address they signed in with, or where Warpcore is when there was no sign-in. */
export function useAccountLine(viewer: string | null | undefined): string | null {
  const own = useSyncExternalStore(subscribe, () => account);
  return !viewer ? null : onThisComputer(viewer) ? (own ?? "On this computer") : viewer;
}

/** Keeps a new name and photo; everything showing them changes at once. */
export async function saveProfile(next: Profile): Promise<Profile> {
  // PUT, through the shared request so a reload waits for it.
  const { profile } = await apiRequest(z.object({ profile: Profile }), "/me/profile", next, "PUT");
  setProfile(profile);
  return profile;
}

/** What the app calls the person: the name they gave, else one read from the address ("You" when none). */
export const displayName = (profile: Profile | undefined, viewer: string | null | undefined) => profile?.name ?? nameFrom(viewer);

/** Home's greeting: the first word of the name they gave, else a first name the address holds, else none. */
export const greetingName = (profile: Profile | undefined, viewer: string | null | undefined) => profile?.name?.split(/\s+/)[0] ?? greetingNameFrom(viewer);

/** One or two letters for the tile. */
export const initialsOf = (name: string) =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((word) => word.charAt(0).toUpperCase())
    .join("") || "?";

/**
 * A photo the person picked, as a 256 px square (the middle of the picture), small enough to keep with the
 * profile. JPEG, so a phone's large photo comes out at tens of kilobytes.
 */
export async function photoFrom(file: File, size = 256): Promise<string> {
  const bitmap = await createImageBitmap(file);
  const side = Math.min(bitmap.width, bitmap.height);
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const context = canvas.getContext("2d");
  if (!context) throw new Error("No canvas");
  context.drawImage(bitmap, (bitmap.width - side) / 2, (bitmap.height - side) / 2, side, side, 0, 0, size, size);
  bitmap.close();
  return canvas.toDataURL("image/jpeg", 0.85);
}
