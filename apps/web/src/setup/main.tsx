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
// Only `pnpm dev:setup` has a stand-in. The built page outside the app has nothing to set up.
else if (import.meta.env.DEV) void import("./stand-in").then(({ standInHost }) => show(standInHost()));
