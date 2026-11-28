/** The cap's reset on this device's clock, for a sentence (audit G20): `4 PM`, or `4:30 PM` off the hour. */
export function resetClock(now = new Date()): string {
  const next = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1));
  return next.toLocaleTimeString("en-US", { hour: "numeric", ...(next.getMinutes() ? { minute: "2-digit" } : {}) });
}
