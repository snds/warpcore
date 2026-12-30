import { z } from "zod";
import type { CodeEditor, OpenEditorResponse } from "@warpcore/contracts/this-computer";

// Here and not in the contracts, which load with the app: only code mode reads them.
const count = z.number().int().nonnegative();
export const Editor: z.ZodType<CodeEditor> = z.object({ state: z.enum(["missing", "absent", "getting", "no-space", "paused", "ready"]), got: count, size: count, short: count });
export const Opened: z.ZodType<OpenEditorResponse> = z.object({ url: z.string().url() });

export const size = (bytes: number) => (bytes >= 1e9 ? `${(Math.ceil(bytes / 1e8) / 10).toFixed(1)} GB` : `${Math.ceil(bytes / 1e6)} MB`);
