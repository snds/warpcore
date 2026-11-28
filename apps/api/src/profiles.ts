import { eq } from "drizzle-orm";
import { Profile } from "@warpcore/contracts";
import type { Db } from "./db/client";
import { appSettings } from "./db/schema";

/** Each person's name and photo (Settings, Profile), by their Access subject. */
export type ProfileStore = {
  get(ownerSub: string): Promise<Profile>;
  put(ownerSub: string, profile: Profile): Promise<Profile>;
};

/** An empty name or photo is no name or photo, so the address stands in again. */
const tidy = (profile: Profile): Profile => ({
  ...(profile.name ? { name: profile.name } : {}),
  ...(profile.image ? { image: profile.image } : {}),
});

/** One `app_settings` row a person (`profile:<sub>`): a few fields, so no table of its own. */
export function dbProfiles(db: Db): ProfileStore {
  const key = (sub: string) => `profile:${sub}`;
  return {
    async get(sub) {
      const row = (await db.select().from(appSettings).where(eq(appSettings.key, key(sub))))[0];
      return Profile.catch({}).parse(row?.value ?? {});
    },
    async put(sub, profile) {
      const value = tidy(profile);
      await db
        .insert(appSettings)
        .values({ key: key(sub), value })
        .onConflictDoUpdate({ target: appSettings.key, set: { value, updatedAt: new Date() } });
      return value;
    },
  };
}

/** The same, in memory, for tests. */
export function memoryProfiles(): ProfileStore {
  const rows = new Map<string, Profile>();
  return {
    get: async (sub) => rows.get(sub) ?? {},
    put: async (sub, profile) => {
      const value = tidy(profile);
      rows.set(sub, value);
      return value;
    },
  };
}
