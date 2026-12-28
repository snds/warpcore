import { type AnswerNearMissRequest, type NearMissAnswer, readNearMiss } from "@warpcore/contracts/near-miss";
import { Message, type ToolCall } from "@warpcore/contracts";
import { AskRow } from "@unicron/ui";
import { useMemo, useState } from "react";
import { z } from "zod";
import { useToast } from "../shell/toasts";
import { ApiFailure, apiRequest, wordsFor } from "./api";
import { useConversation } from "./conversation-state";

const Answered = z.object({ message: Message });
const ANSWERS: Record<NearMissAnswer, string> = { always: "Yes, always", once: "Just this time", no: "No" };
const CHOICES = [{ label: ANSWERS.always, recommended: true }, { label: ANSWERS.once }, { label: ANSWERS.no }];

/**
 * Whether a term meant an integration (integrations canvas, "When files change"). It can be answered for as long as it
 * isn't, since nothing waits on it. The question card isn't used: it adds a choice of the person's own words, and these
 * three are all there is.
 */
export function NearMissCard({ call, sessionId }: { call: ToolCall; sessionId: string }) {
  const { refreshMessages } = useConversation();
  const toast = useToast();
  const near = useMemo(() => readNearMiss(call), [call]);
  const [given, setGiven] = useState<NearMissAnswer | null>(null);
  const [busy, setBusy] = useState(false);
  if (!near) return null;
  const answer = near.answer ?? given;
  const choose = async (label: string) => {
    const picked = (Object.keys(ANSWERS) as NearMissAnswer[]).find((it) => ANSWERS[it] === label);
    if (!picked || busy) return;
    setBusy(true);
    try {
      const given: AnswerNearMissRequest = { callId: call.id, answer: picked };
      await apiRequest(Answered, `/sessions/${sessionId}/near-miss`, given);
      setGiven(picked);
      refreshMessages();
    } catch (error) {
      // Answered on another device first: that answer is brought in.
      if (error instanceof ApiFailure && error.status === 409) refreshMessages();
      toast("Couldn't save your answer", { description: wordsFor(error) });
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="pt-2">
      <div className="rule-box min-w-0 overflow-hidden rounded-lg">
        <AskRow aria-busy={busy || undefined} question={`Use ${near.name} for “${near.term}”?`} choices={CHOICES} onChoose={(label) => void choose(label)} answer={answer && ANSWERS[answer]} />
      </div>
    </div>
  );
}
