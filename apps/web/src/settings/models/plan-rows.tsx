import type { ReactNode } from "react";
import { Button, Spinner, StatusLabel } from "@unicron/ui";
import type { ThisComputer } from "@warpcore/contracts/this-computer";

/** The plans signed in to with their maker's own program, which Warpcore downloads first. Setup and Providers say the same. */
export const PLANS = {
  chatGpt: { id: "chatgpt", title: "ChatGPT", plan: "ChatGPT", program: "OpenAI's Codex", needs: null },
  copilot: { id: "copilot", title: "GitHub Copilot", plan: "Copilot", program: "GitHub's Copilot program", needs: "Downloads about 600 MB. GitHub asks for wide access." },
  grok: { id: "grok", title: "Grok Build", plan: "Grok Build", program: "Grok Build's program", needs: "Downloads about 210 MB. Edits code but can't run it." },
} as const;
export type PlanKey = keyof typeof PLANS;
export const PLAN_KEYS = Object.keys(PLANS) as PlanKey[];

export const Small = ({ onClick, disabled, children, ...props }: { onClick: () => void; disabled?: boolean; children: ReactNode; "aria-label"?: string }) => (
  <Button variant="secondary" size="sm" type="button" onClick={onClick} disabled={disabled} aria-label={props["aria-label"]}>
    {children}
  </Button>
);
export const Added = () => <StatusLabel state="done">Added</StatusLabel>;
export const Busy = ({ children }: { children: string }) => (
  <span className="flex items-center gap-2 type-meta text-text-secondary">
    <Spinner label={children} />
    {children}
  </span>
);

export type PlanRow = { meta: string; detail?: string; end: ReactNode };

/** Where a plan's sign-in stands, and the one thing to do about it. What it needs is said before the download starts. */
export function planRow(key: PlanKey, { state, signInUrl, failed, progress }: ThisComputer[PlanKey], go: { signIn: () => void; openAgain: () => void }): PlanRow {
  const { title, plan, program, needs } = PLANS[key];
  const detail = needs ?? undefined;
  const button = (words: string) => (
    <Small onClick={go.signIn} aria-label={`${words}: ${title}`}>
      {words}
    </Small>
  );
  if (state === "ready") return { meta: `Signed in · your ${plan} plan pays`, end: <Added /> };
  if (state === "installing") return { meta: `Getting ${program}`, detail, end: <Busy>{progress ? `${Math.round(progress * 100)}%` : "Starting"}</Busy> };
  if (state === "signing-in") return { meta: "Finish in your browser", detail, end: signInUrl ? <Small onClick={go.openAgain}>Open the page again</Small> : <Busy>Starting</Busy> };
  if (state === "off") return { meta: "Turned off", detail, end: button("Turn on") };
  if (failed) return { meta: failed === "install" ? `${program} couldn't be downloaded. Check your connection.` : "The sign-in didn't finish", detail, end: button("Try again") };
  return { meta: `Your ${plan} plan pays`, detail, end: button("Sign in") };
}
