import { useState } from "react";
import { IconTile, RadioGroup, RadioRow, TextField } from "@unicron/ui";
import type { Home, ServerCheck, SetupHost } from "./host";
import { StepPage } from "./step-page";

const WHY: Record<Extract<ServerCheck, { ok: false }>["why"], string> = {
  address: "That isn't a web address. It looks like warpcore.example.com.",
  insecure: "This address isn't secure. Use one that starts with https.",
  unreachable: "Nothing answered there. Check the address, and that the server is on.",
  "not-warpcore": "Something answered there, but it isn't Warpcore. Check the address.",
};

/** The one question: this computer, or a server the person already runs. */
export function Welcome({
  host,
  canRunHere,
  home,
  serverUrl,
  onHome,
  onDone,
  onFailed,
}: {
  host: SetupHost;
  canRunHere: boolean;
  home: Home;
  serverUrl: string | null;
  onHome: (home: Home) => void;
  onDone: (choice: { home: Home; serverUrl: string | null }) => void;
  /** The step has something to fix, or no longer does: the rail marks it. */
  onFailed: (failed: boolean) => void;
}) {
  const [address, setAddress] = useState(serverUrl ?? "");
  const [error, setError] = useState<string | null>(null);
  const [checking, setChecking] = useState(false);

  const fail = (words: string | null) => {
    setError(words);
    onFailed(words !== null);
  };

  const go = async () => {
    if (home === "here") return onDone({ home, serverUrl: null });
    setChecking(true);
    fail(null);
    const answer = await host.checkServer(address).catch((): ServerCheck => ({ ok: false, why: "unreachable" }));
    setChecking(false);
    if (answer.ok) onDone({ home, serverUrl: answer.url });
    else fail(WHY[answer.why]);
  };

  return (
    <StepPage
      title="Welcome to Warpcore"
      line="Chats, projects and tasks for your coding agents."
      next={{ label: checking ? "Checking" : "Continue", onClick: () => void go(), busy: checking, disabled: home === "server" && address.trim() === "" }}
    >
      <RadioGroup
        aria-label="Where Warpcore runs"
        value={home}
        onValueChange={(value) => {
          fail(null);
          onHome(value as Home);
        }}
      >
        <RadioRow
          variant="card"
          value="here"
          disabled={!canRunHere}
          label="Set up on this computer"
          description={canRunHere ? "Warpcore runs here, with nothing else to install." : "Not in this version yet."}
          leading={<IconTile icon="laptop" size="m" />}
        />
        <RadioRow
          variant="card"
          value="server"
          label="Connect to a Warpcore server"
          description="One you or your team already run, like a home server."
          leading={<IconTile icon="bare-metal-server" size="m" />}
        />
      </RadioGroup>
      {home === "server" && (
        <form
          onSubmit={(event) => {
            event.preventDefault();
            if (address.trim() && !checking) void go();
          }}
        >
          <TextField
            label="Server address"
            placeholder="warpcore.example.com"
            value={address}
            onChange={(event) => {
              setAddress(event.target.value);
              if (error) fail(null);
            }}
            error={error ?? undefined}
            helper="You sign in there next."
            autoCapitalize="none"
            autoCorrect="off"
            spellCheck={false}
          />
        </form>
      )}
    </StepPage>
  );
}
