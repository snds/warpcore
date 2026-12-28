import { NOT_NOW, SIGNED_IN, type Question } from "@warpcore/contracts/question";
import { AskRow, Banner } from "@unicron/ui";
import { useEffect, useRef, type ReactNode } from "react";
import { accountOf, hosted, useAccounts, useSignIn } from "../settings/integrations/accounts";
import { useIntegrations } from "../settings/integrations/store";

type Props = {
  question: string;
  signIn: NonNullable<Question["signIn"]>;
  /** The chat it's in, which a server's sign-in comes back to. */
  chat?: string;
  source?: ReactNode;
  openLabel?: string;
  onOpen?: () => void;
  onAnswer: (label: string) => void;
};

/**
 * An integration a reply uses needs an account (integrations canvas, "Signing in"). Where to sign in comes from the
 * person's own integrations, never from the reply. Once its account is there, from here or anywhere, the chat goes on.
 */
export function SignInAsk({ question, signIn, chat, source, openLabel, onOpen, onAnswer }: Props) {
  const { data, failed } = useIntegrations();
  const accounts = useAccounts(true);
  const integration = data?.integrations.find((i) => i.id === signIn.integration);
  const { start, busy, problem, waiting } = useSignIn(integration, chat);
  const parts = integration ? hosted(integration) : [];
  const next = parts.find((p) => accountOf(p, accounts) !== "in");
  const done = accounts !== null && parts.length > 0 && !next;
  const told = useRef(false);
  useEffect(() => {
    if (!done || told.current) return;
    told.current = true;
    onAnswer(SIGNED_IN);
  }, [done, onAnswer]);
  // Nothing to press until it's known where to sign in, and nothing at all when it already is.
  if ((!data && !failed) || done) return null;
  return (
    <div data-question="" aria-busy={busy !== null || undefined} className="flex min-w-0 flex-col">
      <AskRow
        question={question}
        source={source ?? signIn.why}
        // Without its connection here, such as one removed since, there's nothing to sign in to.
        choices={next ? [{ label: "Sign in", recommended: true }, { label: NOT_NOW }] : [{ label: NOT_NOW }]}
        onChoose={(label) => (label === NOT_NOW ? onAnswer(NOT_NOW) : next && busy === null && void start(next))}
        openLabel={openLabel}
        onOpen={onOpen}
      />
      {problem && <Banner tone="critical" size="compact" title={`${integration?.name ?? "It"} didn't connect`} body={problem} />}
      {waiting}
    </div>
  );
}
