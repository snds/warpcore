import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir, userInfo } from "node:os";
import { join } from "node:path";
import { eq } from "drizzle-orm";
import { Profile } from "@warpcore/contracts";
import type { Db } from "../db/client";
import { appSettings } from "../db/schema";
import type { ProfileStore } from "../profiles";
import { LOCAL_IDENTITY } from "./door";
import { findProgram, run } from "./models/programs";

export type PersonParts = { ask: (file: string, args: string[]) => Promise<string>; login: string; platform: NodeJS.Platform };

const parts = (): PersonParts => ({
  ask: async (name, args) => {
    const file = await findProgram(name);
    return file ? ((await run(file, args))?.out ?? "") : "";
  },
  login: userInfo().username,
  platform: process.platform,
});

/** What this computer calls the person: their account's full name. Null when it only has a login name. */
export async function personName({ ask, login, platform }: PersonParts = parts()): Promise<string | null> {
  const said = platform === "darwin" ? await ask("id", ["-F"]) : platform === "linux" ? ((await ask("getent", ["passwd", login])).split(":")[4]?.split(",")[0] ?? "") : "";
  const name = said.trim();
  return name && name.length <= 80 && name.toLowerCase() !== login.toLowerCase() && /^\p{L}[^\p{C}]*$/u.test(name) ? name : null;
}

/** The first time, the app calls the person what their computer does. After that the name is theirs to change or clear. */
export async function nameThePerson(profiles: ProfileStore, find: () => Promise<string | null> = personName): Promise<void> {
  const profile = await profiles.get(LOCAL_IDENTITY.sub);
  if (profile.name || profile.image) return;
  const name = await find();
  if (name) await profiles.put(LOCAL_IDENTITY.sub, { ...profile, name });
}

/** A photo's bytes as `dscl` prints them, in hex under the attribute's name. Null when there isn't one. */
export function photoIn(said: string): Buffer | null {
  const hex = /^(?:dsAttrTypeNative:)?JPEGPhoto:([\s0-9a-f]*)$/im.exec(said)?.[1]?.replace(/\s/g, "") ?? "";
  const bytes = Buffer.from(hex, "hex");
  return bytes.length > 0 ? bytes : null;
}

/** A JPEG without the notes a camera leaves in it (Exif, XMP, IPTC), which can say where and when it was taken. */
export function withoutNotes(jpeg: Buffer): Buffer {
  const kept = [jpeg.subarray(0, 2)];
  let at = 2;
  // Each part before the picture itself: FF, its kind, then its length. DA starts the picture.
  while (at + 4 <= jpeg.length && jpeg[at] === 0xff && jpeg[at + 1] !== 0xda) {
    const next = at + 2 + jpeg.readUInt16BE(at + 2);
    if (jpeg[at + 1] !== 0xe1 && jpeg[at + 1] !== 0xed) kept.push(jpeg.subarray(at, next));
    at = next;
  }
  return Buffer.concat([...kept, jpeg.subarray(at)]);
}

/** The person's Mac account picture, small enough to keep with the profile. Other systems are asked for none yet. */
export async function personPhoto(platform: NodeJS.Platform = process.platform, login = userInfo().username): Promise<string | null> {
  if (platform !== "darwin") return null;
  const said = await run("/usr/bin/dscl", [".", "-read", `/Users/${login}`, "JPEGPhoto"], { most: 32 * 1024 * 1024 });
  const bytes = said?.ok ? photoIn(said.out) : null;
  if (!bytes) return null;
  const dir = await mkdtemp(join(tmpdir(), "warpcore-photo-"));
  try {
    const [from, to] = [join(dir, "from"), join(dir, "to.jpg")];
    await writeFile(from, bytes, { mode: 0o600 });
    // Drawn again at the size the app's own picker makes, whatever format the account kept.
    const made = await run("/usr/bin/sips", ["-s", "format", "jpeg", "-s", "formatOptions", "85", "-Z", "256", from, "--out", to]);
    return made?.ok ? `data:image/jpeg;base64,${withoutNotes(await readFile(to)).toString("base64")}` : null;
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

const PHOTO_ASKED = "local:account-photo";

/** Once ever, the person's account picture becomes their photo, unless they have one. Removing it later sticks. */
export async function picturePerson(db: Db, profiles: ProfileStore, find: () => Promise<string | null> = personPhoto): Promise<void> {
  const asked = await db.select().from(appSettings).where(eq(appSettings.key, PHOTO_ASKED));
  if (asked.length > 0) return;
  const profile = await profiles.get(LOCAL_IDENTITY.sub);
  const image = profile.image ? null : await find();
  const next = Profile.safeParse({ ...profile, image });
  if (image && next.success) await profiles.put(LOCAL_IDENTITY.sub, next.data);
  await db.insert(appSettings).values({ key: PHOTO_ASKED, value: true }).onConflictDoNothing();
}
