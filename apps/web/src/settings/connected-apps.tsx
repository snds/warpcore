import { useEffect, useId, useRef, useState } from "react";
import { AdaptiveDialog, Banner, Button, ConfirmDialog, ConfirmDialogConsequence, ConfirmDialogConsequences, type IconName, Icon, ListRow, Select, SelectContent, SelectItem, SelectTrigger, SelectValue, StatusLabel, TextField, ToggleRow, useAppFrame } from "@unicron/ui";
import { AbilityRule, AddAppResponse, AppAddress, ConnectedAppView, FoundApp, listedApp, startingRules, type AbilityKind, type AbilityRules, type AppAbility } from "@warpcore/contracts/connected-apps";
import { z } from "zod";
import { apiRequest } from "../chat/api";
import { RowGroup } from "../shell/row-group";
import { useFieldCheck } from "../layout/field-check";
import { wordsFor } from "./models/words";

/** Settings › Connectors, for the person's other apps: add, sign in, manage, and remove (canvas approved 2026-12-22). */

const Ok = z.object({ ok: z.literal(true) });
const Changed = z.object({ app: ConnectedAppView });
export const changeApp = (id: string, change: { enabled?: boolean; rules?: AbilityRules }) => apiRequest(Changed, `/connectors/apps/${id}`, change, "PATCH").then((r) => r.app);

const RULE_WORDS: Record<AbilityRule, string> = { always: "Always", ask: "Ask first", never: "Never" };
const KINDS: { kind: AbilityKind; title: string; does: string; icon: IconName }[] = [
  { kind: "read", title: "Read", does: "Find and open things", icon: "view" },
  { kind: "change", title: "Add and change", does: "Make and edit things", icon: "edit" },
  { kind: "delete", title: "Delete", does: "Take things away for good", icon: "trash-can" },
];
const NAMED = 3;

/** "Find pages, open a page, and 4 more". */
export function abilityLine(abilities: readonly AppAbility[], kind: AbilityKind): string | undefined {
  const names = abilities.filter((a) => a.kind === kind).map((a) => a.title);
  if (names.length === 0) return undefined;
  return names.length <= NAMED ? names.join(", ") : `${names.slice(0, NAMED - 1).join(", ")}, and ${names.length - NAMED + 1} more`;
}

/** Each kind of thing it can do, with the person's rule. Before a sign-in nobody knows which it has, so all three show. */
function Rules({ title, abilities, rules, onChange }: { title: string; abilities: readonly AppAbility[]; rules: AbilityRules; onChange: (rules: AbilityRules) => void }) {
  const shown = abilities.length ? KINDS.filter((k) => abilities.some((a) => a.kind === k.kind)) : KINDS;
  return (
    <RowGroup label={title} title={title}>
      {shown.map(({ kind, title: name, does, icon }) => (
        <ListRow
          key={kind}
          role="listitem"
          metaStyle="plain"
          leading={<Icon name={icon} tone="muted" />}
          title={name}
          meta={abilityLine(abilities, kind) ?? does}
          action={
            <Select items={RULE_WORDS} value={rules[kind]} onValueChange={(next) => onChange({ ...rules, [kind]: AbilityRule.parse(next) })}>
              <SelectTrigger size="sm" aria-label={name}>
                <SelectValue />
              </SelectTrigger>
              <SelectContent align="end">
                {AbilityRule.options.map((rule) => (
                  <SelectItem key={rule} value={rule}>
                    {RULE_WORDS[rule]}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          }
        />
      ))}
    </RowGroup>
  );
}

/** What isn't in the list: one field. What answers there opens as the same dialog a listed app does. */
export function AddByAddress({ onClose, onFound }: { onClose: () => void; onFound: (found: FoundApp) => void }) {
  const formId = useId();
  const [url, setUrl] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const { asked, pass } = useFieldCheck(formId);
  const look = async () => {
    if (busy || !pass(url.trim() !== "")) return;
    const address = AppAddress.safeParse(url);
    if (!address.success) return setError("Use an https address on the internet, with no login or ? in it.");
    setBusy(true);
    setError(null);
    try {
      onFound(await apiRequest(FoundApp, "/connectors/apps/look", { url: address.data }));
    } catch (err) {
      setError(wordsFor(err));
      setBusy(false);
    }
  };
  return (
    <AdaptiveDialog
      open
      size="form"
      title="Add by address"
      description="For an app that isn't in the list."
      onOpenChange={(open) => !open && onClose()}
      footer={
        <>
          <Button type="button" variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" form={formId} loading={busy}>
            Continue
          </Button>
        </>
      }
    >
      <form
        id={formId}
        aria-label="Add by address"
        noValidate
        onSubmit={(e) => {
          e.preventDefault();
          void look();
        }}
      >
        <TextField
          label="Address"
          type="url"
          autoFocus
          spellCheck={false}
          autoComplete="off"
          placeholder="https://tools.example.com/mcp"
          helper="The MCP address, from the app's own help page."
          error={error ?? (asked && !url.trim() ? "Enter an address." : undefined)}
          value={url}
          onChange={(e) => {
            setUrl(e.target.value);
            setError(null);
          }}
          readOnly={busy}
        />
      </form>
    </AdaptiveDialog>
  );
}

/** Before it's added: what it may do, and what it gets. */
export function AddApp({ found, onClose, onAdded, onSignIn }: { found: FoundApp; onClose: () => void; onAdded: () => void; onSignIn: (at: string) => void }) {
  const [rules, setRules] = useState(() => startingRules(found.listed));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const add = async () => {
    setBusy(true);
    setError(null);
    try {
      const answer = await apiRequest(AddAppResponse, "/connectors/apps", { url: found.url, rules });
      if ("signIn" in answer) onSignIn(answer.signIn);
      else onAdded();
    } catch (err) {
      setError(wordsFor(err));
      setBusy(false);
    }
  };
  return (
    <AdaptiveDialog
      open
      size="form"
      title={`Add ${found.name}?`}
      description={listedApp(found.url)?.does ?? new URL(found.url).host}
      onOpenChange={(open) => !open && onClose()}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button loading={busy} onClick={() => void add()}>
            {found.needsSignIn ? `Sign in to ${found.name}` : "Add"}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        {!found.listed && <Banner tone="warning" title="Nobody has checked this app" body="Add it only if you trust who runs it." />}
        <Rules title="Chats may" abilities={found.abilities} rules={rules} onChange={setRules} />
        <RowGroup label="It gets" title="It gets">
          <ListRow role="listitem" metaStyle="plain" leading={<Icon name="send" tone="muted" />} title="What a chat asks it" meta="Work chats never use it." />
        </RowGroup>
        {error && <Banner tone="critical" title="It wasn't added" body={error} />}
      </div>
    </AdaptiveDialog>
  );
}

const WAIT_MS = 2_000;

/** The desktop app's sign-ins happen in the person's browser: this waits here for them, and closes itself. */
export function WaitForSignIn({ name, done, onClose, onDone, onAgain }: { name: string; done: () => Promise<boolean>; onClose: () => void; onDone: () => void; onAgain: () => void }) {
  const latest = useRef({ done, onDone });
  latest.current = { done, onDone };
  useEffect(() => {
    let over = false;
    const timer = setInterval(() => {
      void latest.current.done().then(
        (finished) => {
          if (!finished || over) return;
          over = true;
          latest.current.onDone();
        },
        () => {},
      );
    }, WAIT_MS);
    return () => {
      over = true;
      clearInterval(timer);
    };
  }, []);
  return (
    <AdaptiveDialog
      open
      size="question"
      title={`Sign in to ${name}`}
      description="Finish in your browser. This closes when you're done."
      onOpenChange={(open) => !open && onClose()}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="secondary" onClick={onAgain}>
            Open it again
          </Button>
        </>
      }
    >
      <StatusLabel state="working">Waiting for your browser</StatusLabel>
    </AdaptiveDialog>
  );
}

/** An installed one: its sign-in, and what chats may do with it. A rule applies as it's picked. */
export function ManageApp({ app, onClose, onChanged, onReconnect, onRemove }: { app: ConnectedAppView; onClose: () => void; onChanged: (app: ConnectedAppView) => void; onReconnect: () => void; onRemove: () => void }) {
  const [error, setError] = useState<string | null>(null);
  const { phone } = useAppFrame();
  const change = async (next: { enabled?: boolean; rules?: AbilityRules }) => {
    const before = app;
    setError(null);
    onChanged({ ...app, ...next });
    try {
      onChanged(await changeApp(app.id, next));
    } catch (err) {
      onChanged(before);
      setError(wordsFor(err));
    }
  };
  const out = app.state === "needs_signin";
  return (
    <AdaptiveDialog
      open
      size="form"
      title={app.name}
      description={listedApp(app.url)?.does ?? new URL(app.url).host}
      onOpenChange={(open) => !open && onClose()}
      footer={
        <>
          <div className="flex flex-1">
            <Button variant="ghost-destructive" onClick={onRemove}>
              Remove…
            </Button>
          </div>
          <Button onClick={onClose}>Done</Button>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        {/* A phone's rows carry no controls, so its switch is here. */}
        {phone && !out && <ToggleRow label="On" checked={app.enabled} onCheckedChange={(enabled) => void change({ enabled })} />}
        <RowGroup label="Account" title="Account">
          <ListRow
            role="listitem"
            metaStyle="plain"
            leading={<Icon name="user" tone="muted" />}
            title={out ? "Signed out" : "Connected"}
            meta={out ? <StatusLabel state="needs-you">Chats can't use it</StatusLabel> : `Since ${new Date(app.addedAt).toLocaleDateString(undefined, { month: "short", day: "numeric" })}`}
            action={
              <Button size="sm" variant={out ? "default" : "secondary"} onClick={onReconnect}>
                Reconnect
              </Button>
            }
          />
        </RowGroup>
        <Rules title="Chats may" abilities={app.abilities} rules={app.rules} onChange={(rules) => void change({ rules })} />
        {error && <Banner tone="critical" title="That didn't change" body={error} />}
      </div>
    </AdaptiveDialog>
  );
}

export function RemoveApp({ app, onClose, onRemoved }: { app: ConnectedAppView; onClose: () => void; onRemoved: () => void }) {
  const [error, setError] = useState<string | null>(null);
  return (
    <ConfirmDialog
      open
      onOpenChange={(open) => !open && onClose()}
      title={`Remove ${app.name}?`}
      description="To pause it, turn it off instead."
      confirmLabel="Remove"
      tone="destructive"
      error={error ?? undefined}
      onConfirm={async () => {
        setError(null);
        try {
          await apiRequest(Ok, `/connectors/apps/${app.id}`, undefined, "DELETE");
        } catch (err) {
          setError(wordsFor(err));
          throw err;
        }
        onRemoved();
      }}
    >
      <ConfirmDialogConsequences>
        <ConfirmDialogConsequence icon="chat">Chats stop using it.</ConfirmDialogConsequence>
        <ConfirmDialogConsequence icon="logout">Warpcore signs out and forgets the account.</ConfirmDialogConsequence>
        <ConfirmDialogConsequence icon="checkmark">{`What's in ${app.name} stays.`}</ConfirmDialogConsequence>
      </ConfirmDialogConsequences>
    </ConfirmDialog>
  );
}
