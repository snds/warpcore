import { z } from "zod";

/** An integration a chat has used, and whether the person left it out since. Naming it brings it back. `kinds` are the parts it used. */
export const ChatIntegration = z.object({ id: z.string(), name: z.string(), kinds: z.array(z.string()), out: z.boolean().default(false) });
export type ChatIntegration = z.infer<typeof ChatIntegration>;
