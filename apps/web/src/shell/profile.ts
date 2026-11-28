import { useSyncExternalStore } from "react";
import { Profile } from "@warpcore/contracts";
import { z } from "zod";
import { apiRequest } from "../chat/api";
import { greetingNameFrom, nameFrom } from "./projects";

/**
 * The signed-in person's name and photo (Settings, Profile), shared by every place that shows them: the
 * sidebar's account row, Home's greeting and Settings' account card. `/api/me` fills it as the app starts.
 */
let current: Profile | undefined;
const listeners = new Set<() => void>();

export function setProfile(next: Profile | undefined) {
  current = next;
  listeners.forEach((listener) => listener());
}

export function useProfile(): Profile | undefined {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    () => current,
  );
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
