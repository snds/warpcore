import { createThrottle, homeAssistantPayload, type LedgerIssue, type Notice, noticeFor } from "@warpcore/monitor";

export type Send = (notice: Notice) => Promise<void>;

/**
 * Home Assistant, through an automation's webhook trigger that calls its notify service. The URL is a
 * secret (anyone with it can push to Sean's phone), so it lives in deploy/.env and is never logged.
 */
export function homeAssistant(webhookUrl: string, fetcher: typeof fetch = fetch): Send {
  return async (notice) => {
    const response = await fetcher(webhookUrl, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(homeAssistantPayload(notice)), signal: AbortSignal.timeout(10_000) });
    if (!response.ok) throw new Error(`Home Assistant answered ${response.status}`);
  };
}

/**
 * Pushes new and reopened issues above batch, one notice per session per 15 minutes except urgent.
 * Batch items wait for the weekly report. In the app, a held task already shows as needing you.
 */
export function createAlerts(options: { send: Send | null; appUrl: string; now?: () => number }) {
  const throttle = createThrottle();
  const now = options.now ?? Date.now;
  return {
    async handle(sessionId: string, changed: LedgerIssue[]): Promise<Notice | null> {
      const worth = changed.filter((i) => i.severity !== "batch");
      const notice = noticeFor(sessionId, worth, options.appUrl);
      if (!notice || !options.send || !throttle.allow(sessionId, notice.severity, now())) return null;
      await options.send(notice).catch((error: unknown) => console.error(`monitor notice failed: ${error instanceof Error ? error.message.replace(/https?:\/\/\S+/g, "<url>") : "unknown"}`));
      return notice;
    },
  };
}
