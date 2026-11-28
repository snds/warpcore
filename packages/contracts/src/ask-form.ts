import { z } from "zod";

/**
 * The ask form (docs/a2ui-catalog.md, approved by Sean 2026-11-28): when a chat's model needs a few details, it
 * sends a small form instead of a paragraph of questions. The app draws it with Unicron's own parts inside the
 * message, and the person's answers come back as their next message.
 *
 * It's the catalog's form slice: Text Field (one line or several), Select, Radio Group, Checkbox, Toggle Row and
 * Ask Row, with one primary Button to send. The model picks parts and their semantic options only, never a color,
 * size or icon. Anything the catalog doesn't name is dropped, never guessed: zod strips unknown keys, and a field
 * of an unknown kind is left out rather than failing the whole form.
 *
 * The shape is flat, A2UI's ideas without its adjacency-list wire format: a local model writes a flat list right
 * far more often. A translation to A2UI messages can be added when something outside Warpcore needs it.
 */
export const ASK_FORM_TOOL = "ask_form";

const words = (max: number) => z.string().trim().min(1).max(max);
const optionalWords = (max: number) => z.string().trim().max(max).optional();
const id = z
  .string()
  .trim()
  .regex(/^[A-Za-z][A-Za-z0-9_-]{0,39}$/);

/** Text Field, or Textarea with `multiline`. */
const TextAsk = z.object({ kind: z.literal("text"), id, label: words(80), hint: optionalWords(160), placeholder: optionalWords(80), required: z.boolean().optional(), multiline: z.boolean().optional() });
/** Select: one of a longer list. */
const SelectAsk = z.object({ kind: z.literal("select"), id, label: words(80), hint: optionalWords(160), options: z.array(words(80)).min(2).max(20), default: optionalWords(80), required: z.boolean().optional() });
/** Radio Group: one of a few, all in sight. */
const RadioAsk = z.object({ kind: z.literal("radio"), id, label: words(80), hint: optionalWords(160), options: z.array(words(80)).min(2).max(6), default: optionalWords(80), required: z.boolean().optional() });
/** Checkbox: one box, ticked or not. */
const CheckboxAsk = z.object({ kind: z.literal("checkbox"), id, label: words(80), default: z.boolean().optional() });
/** Toggle Row: a yes or no with a line on what it does. */
const ToggleAsk = z.object({ kind: z.literal("toggle"), id, label: words(80), hint: optionalWords(160), default: z.boolean().optional() });
/** Ask Row: a question with 2 to 4 one-click choices, one of them recommended. */
const ChoiceAsk = z.object({ kind: z.literal("choice"), id, question: words(160), options: z.array(words(40)).min(2).max(4), recommended: optionalWords(40) });

export const AskField = z.discriminatedUnion("kind", [TextAsk, SelectAsk, RadioAsk, CheckboxAsk, ToggleAsk, ChoiceAsk]);
export type AskField = z.infer<typeof AskField>;

const MAX_FIELDS = 8;

export const AskForm = z.object({
  /** A short name for what's asked ("Task details"). */
  title: words(60),
  /** One optional sentence above the fields. */
  intro: optionalWords(240),
  fields: z.array(AskField).min(1).max(MAX_FIELDS),
  /** The primary Button's words. */
  submit: optionalWords(24),
});
export type AskForm = z.infer<typeof AskForm>;

/** What the model writes, before it's checked: fields of unknown kinds are dropped, not fatal. */
const Loose = z.object({ title: z.unknown(), intro: z.unknown().optional(), fields: z.array(z.unknown()), submit: z.unknown().optional() });

/**
 * Reads a form the model wrote. Unknown keys are stripped and fields that don't fit the catalog are dropped. Ids
 * repeat-proofed: a second field with an id already used is dropped too. A default that isn't one of the options
 * and a recommended choice that isn't one of the choices are dropped. Null when nothing usable is left.
 */
export function readAskForm(raw: unknown): AskForm | null {
  const loose = Loose.safeParse(raw);
  if (!loose.success) return null;
  const seen = new Set<string>();
  const fields: AskField[] = [];
  for (const candidate of loose.data.fields) {
    const field = AskField.safeParse(candidate);
    if (!field.success || seen.has(field.data.id) || fields.length >= MAX_FIELDS) continue;
    seen.add(field.data.id);
    fields.push(tidy(field.data));
  }
  const form = AskForm.safeParse({ ...loose.data, fields });
  return form.success ? form.data : null;
}

function tidy(field: AskField): AskField {
  if ((field.kind === "select" || field.kind === "radio") && field.default !== undefined && !field.options.includes(field.default)) {
    const { default: _dropped, ...rest } = field;
    return rest;
  }
  if (field.kind === "choice" && field.recommended !== undefined && !field.options.includes(field.recommended)) {
    const { recommended: _dropped, ...rest } = field;
    return rest;
  }
  return field;
}

/** A field's answer: words for text and the one-of kinds, a yes or no for the boxes and switches. */
export type AskAnswer = string | boolean;

/** Where a field starts: its default, or empty. */
export function startingAnswer(field: AskField): AskAnswer {
  switch (field.kind) {
    case "checkbox":
    case "toggle":
      return field.default ?? false;
    case "select":
    case "radio":
      return field.default ?? "";
    default:
      return "";
  }
}

/** The fields still to fill before the form can be sent: required ones that are empty, and every choice. */
export function missingAnswers(form: AskForm, answers: Record<string, AskAnswer>): string[] {
  return form.fields
    .filter((f) => (f.kind === "choice" || ("required" in f && f.required)) && !String(answers[f.id] ?? "").trim())
    .map((f) => f.id);
}

/**
 * The answers as the person's message: the form's title, then one line per field, its label and the answer. It's
 * plain words, so it reads well in the chat, works with every model, and survives anything that reads the chat later.
 */
export function askFormAnswerText(form: AskForm, answers: Record<string, AskAnswer>): string {
  const lines = form.fields.map((field) => {
    const label = field.kind === "choice" ? field.question : field.label;
    const value = answers[field.id];
    const said = typeof value === "boolean" ? (value ? "Yes" : "No") : value?.trim() ? value.trim() : "(left empty)";
    return `- ${label}: ${said}`;
  });
  return [`Answers to “${form.title}”:`, ...lines].join("\n");
}
