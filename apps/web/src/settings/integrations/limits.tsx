import { Icon, ListRow, type IconName } from "@unicron/ui";

const ROWS = (parts: readonly string[]): { icon: IconName; title: string; how: string }[] => [
  { icon: "password", title: "Saved keys and private files", how: "Out of reach" },
  { icon: "send", title: "Sending, publishing, and starting work", how: "Asks every time" },
  { icon: "terminal", title: parts.length === 1 ? `${parts[0]}'s scripts` : "Their scripts", how: "Never run" },
];

/** What a chat may not do once it has read these parts, each a clear risk. */
export const LimitRows = ({ parts }: { parts: readonly string[] }) => (
  <div role="list" aria-label="Limits">
    {ROWS(parts).map((it) => (
      <ListRow key={it.title} role="listitem" size="compact" metaStyle="plain" leading={<Icon name={it.icon} tone="muted" />} title={it.title} meta={it.how} />
    ))}
  </div>
);
