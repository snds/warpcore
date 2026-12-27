import {
  ASK_FORM_TOOL,
  askFormAnswerText,
  missingAnswers,
  readAskForm,
  startingAnswer,
  type AskAnswer,
  type AskField,
  type AskForm as Form,
} from "@warpcore/contracts/ask-form";
import type { ToolCall } from "@warpcore/contracts";
import {
  AskRow,
  Badge,
  Button,
  Checkbox,
  FieldLabel,
  FieldLegend,
  FieldSet,
  NativeSelect,
  NativeSelectOption,
  RadioGroup,
  RadioRow,
  TextField,
  ToggleRow,
} from "@unicron/ui";
import { useId, useMemo, useState } from "react";

/** A reply's ask-form call, read through the catalog: one it can't read draws nothing. */
export function AskFormCall({
  call,
  open,
  onAnswer,
  followedBy,
}: {
  call: ToolCall;
  open: boolean;
  onAnswer?: (text: string) => Promise<unknown> | void;
  /** The person's next message, once there is one: the form's own answers, or something else (Skipped). */
  followedBy?: string;
}) {
  const form = useMemo(
    () =>
      call.name === ASK_FORM_TOOL ? readAskForm(parse(call.arguments)) : null,
    [call],
  );
  return form ? (
    <AskFormCard form={form} open={open} onAnswer={onAnswer} followedBy={followedBy} />
  ) : null;
}

/**
 * An ask form (docs/a2ui-catalog.md), drawn from Unicron's own parts in a framed card inside the reply: the model
 * chose the parts and their words, and every look is the app's. Open while it's the chat's last word; once anything
 * follows, it shows as answered and the answers are the message below it.
 */
export function AskFormCard({
  form,
  open,
  onAnswer,
  followedBy,
}: {
  form: Form;
  open: boolean;
  onAnswer?: (text: string) => Promise<unknown> | void;
  followedBy?: string;
}) {
  const [answers, setAnswers] = useState<Record<string, AskAnswer>>(() =>
    Object.fromEntries(form.fields.map((f) => [f.id, startingAnswer(f)])),
  );
  const [tried, setTried] = useState(false);
  const [sending, setSending] = useState(false);
  const titleId = useId();
  const missing = new Set(missingAnswers(form, answers));
  const set = (id: string, value: AskAnswer) =>
    setAnswers((now) => ({ ...now, [id]: value }));

  if (!open || !onAnswer) {
    // Answered only when the next message is this form's own answers (askFormAnswerText's first line).
    const skipped = followedBy !== undefined && !followedBy.startsWith(`Answers to “${form.title}”`);
    return (
      <section
        aria-labelledby={titleId}
        data-ask-form={skipped ? "skipped" : "answered"}
        className="rule-box flex items-center justify-between gap-2 rounded-lg px-3 py-2"
      >
        <span id={titleId} className="type-ui min-w-0 truncate">
          {form.title}
        </span>
        <Badge tone="neutral">{skipped ? "Skipped" : "Answered"}</Badge>
      </section>
    );
  }

  return (
    <form
      aria-labelledby={titleId}
      data-ask-form="open"
      noValidate
      className="rule-box flex flex-col gap-4 rounded-lg p-4"
      onSubmit={async (event) => {
        event.preventDefault();
        setTried(true);
        if (missing.size || sending) return;
        setSending(true);
        try {
          await onAnswer(askFormAnswerText(form, answers));
        } finally {
          setSending(false);
        }
      }}
    >
      <div className="flex flex-col gap-1">
        <h3 id={titleId} className="type-section-title">
          {form.title}
        </h3>
        {form.intro && (
          <p className="type-caption text-text-secondary">{form.intro}</p>
        )}
      </div>
      {form.fields.map((field) => (
        <Ask
          key={field.id}
          field={field}
          value={answers[field.id]!}
          onChange={(v) => set(field.id, v)}
          missing={tried && missing.has(field.id)}
        />
      ))}
      <div className="flex justify-end">
        <Button type="submit" loading={sending}>
          {form.submit || "Send"}
        </Button>
      </div>
    </form>
  );
}

const NEEDED = "Fill this in to send.";

function Ask({
  field,
  value,
  onChange,
  missing,
}: {
  field: AskField;
  value: AskAnswer;
  onChange: (value: AskAnswer) => void;
  missing: boolean;
}) {
  const id = useId();
  switch (field.kind) {
    case "text": {
      const error = missing ? NEEDED : undefined;
      return field.multiline ? (
        <TextField
          multiline
          minRows={3}
          label={field.label}
          helper={field.hint}
          placeholder={field.placeholder}
          required={field.required}
          error={error}
          value={String(value)}
          name={field.id}
          onChange={(e) => onChange(e.target.value)}
        />
      ) : (
        <TextField
          label={field.label}
          helper={field.hint}
          placeholder={field.placeholder}
          required={field.required}
          error={error}
          value={String(value)}
          name={field.id}
          onChange={(e) => onChange(e.target.value)}
        />
      );
    }
    case "select":
      return (
        <div className="flex flex-col gap-1">
          <FieldLabel htmlFor={id}>{field.label}</FieldLabel>
          <NativeSelect
            id={id}
            name={field.id}
            value={String(value)}
            aria-invalid={missing || undefined}
            onChange={(e) => onChange(e.target.value)}
          >
            {!field.default && (
              <NativeSelectOption value="">Choose one</NativeSelectOption>
            )}
            {field.options.map((o) => (
              <NativeSelectOption key={o} value={o}>
                {o}
              </NativeSelectOption>
            ))}
          </NativeSelect>
          {(missing || field.hint) && (
            <p
              className={
                missing
                  ? "type-caption text-critical-text"
                  : "type-caption text-text-secondary"
              }
            >
              {missing ? NEEDED : field.hint}
            </p>
          )}
        </div>
      );
    case "radio":
      return (
        <FieldSet>
          <FieldLegend>{field.label}</FieldLegend>
          {field.hint && (
            <p className="type-caption text-text-secondary">{field.hint}</p>
          )}
          <RadioGroup
            aria-label={field.label}
            value={String(value)}
            onValueChange={(next) => onChange(String(next))}
          >
            {field.options.map((o, i) => (
              <RadioRow
                key={o}
                value={o}
                label={o}
                rule={i === 0 ? "none" : "top"}
              />
            ))}
          </RadioGroup>
          {missing && (
            <p className="type-caption text-critical-text">{NEEDED}</p>
          )}
        </FieldSet>
      );
    case "checkbox":
      return (
        <div className="flex items-center gap-2">
          <Checkbox
            id={id}
            checked={value === true}
            onCheckedChange={(next) => onChange(next === true)}
          />
          <FieldLabel htmlFor={id}>{field.label}</FieldLabel>
        </div>
      );
    case "toggle":
      return (
        <ToggleRow
          label={field.label}
          description={field.hint}
          checked={value === true}
          onCheckedChange={(next) => onChange(next === true)}
          rule="none"
        />
      );
    case "choice":
      return (
        <div className="flex flex-col">
          <AskRow
            question={field.question}
            choices={field.options.map((label) => ({
              label,
              recommended: label === field.recommended,
            }))}
            answer={value ? String(value) : null}
            onChoose={(label) => onChange(label)}
            onUndo={() => onChange("")}
          />
          {missing && (
            <p className="ps-8 type-caption text-critical-text">
              Pick one to send.
            </p>
          )}
        </div>
      );
  }
}

const parse = (text: string): unknown => {
  try {
    return JSON.parse(text || "{}");
  } catch {
    return null;
  }
};
