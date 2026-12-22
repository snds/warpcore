import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "../app-icons";
import "../index.css";
import { desktopHost, type SetupHost } from "./host";
import { Setup } from "./setup";

const root = document.getElementById("root");
if (!root) throw new Error("Missing #root element in setup.html");

// The ground follows the system: there is no setting to read yet.
const dark = matchMedia("(prefers-color-scheme: dark)");
const ground = () => {
  document.documentElement.classList.toggle("dark", dark.matches);
  document.documentElement.style.colorScheme = dark.matches ? "dark" : "light";
  document.documentElement.style.backgroundColor = "";
};
ground();
dark.addEventListener("change", ground);

const show = (host: SetupHost) =>
  createRoot(root).render(
    <StrictMode>
      <Setup host={host} />
    </StrictMode>,
  );

const host = desktopHost();
if (host) show(host);
// Only `pnpm dev:setup` has a stand-in, set up on "this computer" with `?here`, with no workspace with `?none`, with
// the folder request closed with `?closed`, with Desktop not allowed and the workspace still in iCloud with `?away`, and with Claude Code's sign-in ended (`?expired`) or not finished (`?failed`). The helper model downloads with `?helper`, waits with `?offline`, and has no room with `?full`. The built page outside the app has nothing to set up.
else if (import.meta.env.DEV)
  void import("./stand-in").then(({ standInHost, NOTHING, FAILED, helperAt, NO_TOOLS, TWO_ACCOUNTS }) => {
    const asked = new URLSearchParams(location.search);
    const standIn = standInHost({ canRunHere: asked.has("here") }, asked.has("none") ? { found: [], computer: NOTHING, tools: NO_TOOLS } : asked.has("away") ? { closed: ["Desktop"], away: 740 } : asked.has("expired") ? { computer: { claudeCode: { state: "expired", signInUrl: null, failed: null } } } : asked.has("helper") ? { computer: helperAt("getting", 412_000_000) } : asked.has("offline") ? { computer: helperAt("paused", 412_000_000) } : asked.has("full") ? { computer: helperAt("no-space", 0, 1_700_000_000) } : asked.has("failed") ? { computer: FAILED, key: "key_rejected", tools: TWO_ACCOUNTS } : {});
    show(asked.has("closed") ? { ...standIn, allowFolders: async () => false } : standIn);
  });
