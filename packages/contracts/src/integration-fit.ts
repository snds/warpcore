import { z } from "zod";
import { PartKind } from "./integrations";

/** Which integration fits a request, as the sources engine answers `integrations_fit`. Its names are its names. */
export const IntegrationFit = z.object({
  leads: z.array(z.object({ phrase: z.string(), lead: z.string(), backup: z.array(z.string()).default([]) })),
  parts: z.array(z.object({ id: z.string(), name: z.string(), kind: PartKind, text: z.string().nullable().default(null), /** A clear risk, added as a locked copy. Given only to a caller that keeps the limits. */ locked: z.boolean().default(false) })),
  /** A term that probably means one of an integration's phrases, when the person can be asked about it. */
  ask: z.object({ term: z.string(), phrase: z.string(), integrations: z.array(z.string()).min(1), how: z.enum(["card", "line", "list"]) }).nullable().default(null),
});
export type IntegrationFit = z.infer<typeof IntegrationFit>;

/** One part's files, and the text of one, as `integrations_part` answers. */
export const PartFile = z.object({ hash: z.string(), files: z.array(z.string()), file: z.string().nullable(), text: z.string().nullable() });
export type PartFile = z.infer<typeof PartFile>;
