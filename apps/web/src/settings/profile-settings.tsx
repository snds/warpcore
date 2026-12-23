import { useRef, useState } from "react";
import { Avatar, AvatarFallback, AvatarImage, Button, TextField } from "@unicron/ui";
import { onThisComputer } from "../shell/projects";
import { displayName, initialsOf, photoFrom, saveProfile, useProfile } from "../shell/profile";
import { YourServerSettings } from "./your-server";

/**
 * Profile (Sean, 2026-11-28): the name the app calls you by and your photo, so it never makes a name out of a
 * mailbox like "hello@". Kept on the server, so every device shows the same. The address stays as Access proved it.
 */
export function ProfileSettings({ viewer }: { viewer: string | null | undefined }) {
  const profile = useProfile();
  const [name, setName] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const picker = useRef<HTMLInputElement>(null);

  const typed = name ?? profile?.name ?? "";
  const shown = typed.trim() || displayName(undefined, viewer);
  const changed = name !== null && name.trim() !== (profile?.name ?? "");

  const save = async (next: { name?: string; image?: string }) => {
    setBusy(true);
    setError(null);
    try {
      await saveProfile(next);
      setName(null);
    } catch {
      setError("That didn't save. Try again.");
    } finally {
      setBusy(false);
    }
  };

  const pick = async (file: File | undefined) => {
    if (!file) return;
    try {
      const image = await photoFrom(file);
      await save({ name: profile?.name, image });
    } catch {
      setError("That picture couldn't be read. Try a PNG or JPEG.");
    }
  };

  return (
    <div data-slot="profile-settings" className="flex flex-col gap-6">
      <div className="flex items-center gap-4">
        <Avatar size="lg">
          {profile?.image ? <AvatarImage src={profile.image} alt="" /> : null}
          <AvatarFallback>{initialsOf(shown)}</AvatarFallback>
        </Avatar>
        <div className="flex flex-wrap gap-2">
          <Button variant="secondary" size="sm" disabled={busy} onClick={() => picker.current?.click()}>
            {profile?.image ? "Change photo" : "Add photo"}
          </Button>
          {profile?.image ? (
            <Button variant="ghost" size="sm" disabled={busy} onClick={() => void save({ name: profile.name })}>
              Remove
            </Button>
          ) : null}
        </div>
        <input
          ref={picker}
          type="file"
          accept="image/png,image/jpeg,image/webp,image/heic"
          className="sr-only"
          tabIndex={-1}
          aria-hidden
          onChange={(e) => {
            void pick(e.target.files?.[0]);
            e.target.value = "";
          }}
        />
      </div>
      <form
        className="flex flex-col gap-3"
        onSubmit={(e) => {
          e.preventDefault();
          if (changed) void save({ name: typed.trim() || undefined, image: profile?.image });
        }}
      >
        <TextField
          label="Name"
          value={typed}
          onChange={(e) => setName(e.target.value)}
          maxLength={80}
          autoComplete="name"
          placeholder={displayName(undefined, viewer)}
          helper={viewer && !onThisComputer(viewer) ? `Signed in as ${viewer}` : undefined}
          error={error ?? undefined}
          disabled={busy}
        />
        {changed ? (
          <div>
            <Button type="submit" loading={busy}>
              Save
            </Button>
          </div>
        ) : null}
      </form>
      {onThisComputer(viewer) ? <YourServerSettings /> : null}
    </div>
  );
}
