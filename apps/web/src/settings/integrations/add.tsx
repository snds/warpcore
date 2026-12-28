import { useEffect, useState } from "react";
import { AdaptiveDialog, Banner, Button, Checkbox, FilterChip, FilterChipGroup, Icon, ListRow, SectionHeader, StatusLabel } from "@unicron/ui";
import type { Look, PartAsk, ReviewWhen } from "@warpcore/contracts/integrations";
import { settingsPath } from "../../chat/route";
import { meta } from "../../shell/format";
import { navigate } from "../../shell/navigation";
import { RowGroup } from "../../shell/row-group";
import { useToast } from "../../shell/toasts";
import { wordsFor } from "../models/words";
import { hosted } from "./accounts";
import { Choice, OpenLink } from "./shared";
import { addIntegration, changeIntegration, loadedIntegrations, lookInside } from "./store";
import { blocked, insideRows, licensed, licenseWords, problems, REVIEW_WORDS } from "./words";

const SEEN = 2;

/**
 * Looking inside a repository, then adding it: what's in it, what the checks found, and a yes for anything that would
 * run. Nothing in it runs before that, and what's added is the version that was looked at.
 */
export function AddIntegration({ location, name, onClose }: { location: string; name: string; onClose: () => void }) {
  const toast = useToast();
  const [look, setLook] = useState<Look | null>(null);
  const [tries, setTries] = useState(0);
  const [problem, setProblem] = useState<string | null>(null);
  const [off, setOff] = useState<ReadonlySet<string>>(new Set());
  const [words, setWords] = useState<string[]>([]);
  const [review, setReview] = useState<ReviewWhen>("once-per-project");
  const [asks, setAsks] = useState<PartAsk[]>([]);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    let live = true;
    setProblem(null);
    lookInside(location).then(
      (found) => {
        if (!live) return;
        setLook(found);
        // A step that would run by itself starts off.
        // Words too common to be a clear sign start off too.
        setWords(found.phrases.filter((p) => p.strength === "strong").map((p) => p.text));
        setOff(new Set(found.parts.filter((p) => p.kind === "hook").map((p) => p.id)));
      },
      (err: unknown) => live && setProblem(wordsFor(err)),
    );
    return () => void (live = false);
  }, [location, tries]);

  const title = look?.name ?? name;
  const close = (open: boolean) => !open && !busy && onClose();
  if (!look)
    return (
      <AdaptiveDialog
        open
        size="question"
        title={problem ? `${title} couldn't be opened` : `Looking inside ${title}`}
        onOpenChange={close}
        footer={
          <>
            <Button variant="secondary" onClick={onClose}>
              Cancel
            </Button>
            {problem && <Button onClick={() => setTries(tries + 1)}>Try again</Button>}
          </>
        }
      >
        {problem ? <p className="type-body text-text-secondary">{problem}</p> : <StatusLabel state="working">Nothing in it runs</StatusLabel>}
      </AdaptiveDialog>
    );

  const found = problems(look);
  if (blocked(look))
    return (
      <AdaptiveDialog
        open
        size="form"
        title={`Can't add ${title}`}
        onOpenChange={close}
        footer={<Button onClick={onClose}>Close</Button>}
      >
        <RowGroup label="What was found">
          {found.map((c) => (
            <ListRow key={c.id} role="listitem" size="compact" metaStyle="plain" leading={<Icon name={c.icon} tone="muted" />} title={c.bad} meta={c.seen.slice(0, SEEN).join(", ") || undefined} />
          ))}
        </RowGroup>
      </AdaptiveDialog>
    );

  const picked = look.parts.filter((p) => !off.has(p.id)).map((p) => p.id);
  // A phrase stands for the parts it loads, so it goes when they all do.
  const offered = look.phrases.filter((p) => p.parts.length === 0 || p.parts.some((id) => !off.has(id)));
  const phrases = offered.filter((p) => words.includes(p.text)).map((p) => ({ text: p.text, parts: p.parts.filter((id) => !off.has(id)) }));
  const add = async () => {
    setBusy(true);
    setProblem(null);
    try {
      const answer = await addIntegration({ location: look.location, commit: look.commit, parts: picked, consent: asks.map((a) => a.id), phrases });
      if (answer.asks.length) {
        setAsks([...asks, ...answer.asks]);
        setBusy(false);
        return;
      }
      const added = loadedIntegrations().find((i) => i.location === look.location);
      if (added && review !== added.review) void changeIntegration(added.id, { review }).catch((err: unknown) => toast(wordsFor(err)));
      // It isn't much use before its account is connected, so that comes next.
      if (added && hosted(added).length) {
        toast(`Added ${title}`);
        navigate(settingsPath("integrations", added.id));
      } else toast(`Added ${title}`, added && { action: { label: "Open", onClick: () => navigate(settingsPath("integrations", added.id)) } });
      onClose();
    } catch (err) {
      setProblem(wordsFor(err));
      setBusy(false);
    }
  };
  if (asks.length)
    return (
      <AdaptiveDialog
        open
        size="form"
        title={`Let ${title} bring these?`}
        description="They can run code on your computer."
        onOpenChange={close}
        footer={
          <>
            <Button variant="secondary" disabled={busy} onClick={() => setAsks([])}>
              Back
            </Button>
            <Button loading={busy} onClick={() => void add()}>
              Allow and add
            </Button>
          </>
        }
      >
        <div className="flex flex-col gap-4">
          <RowGroup label="What it brings">
            {asks.map((a) => (
              <ListRow key={a.id} role="listitem" size="compact" metaStyle="plain" leading={<Icon name="terminal" tone="muted" />} title={a.tool.name ?? a.id.split("/").pop()} meta={look.parts.find((p) => p.id === a.part)?.name} />
            ))}
          </RowGroup>
          {problem && <Banner tone="critical" size="compact" title="It wasn't added" body={problem} />}
        </div>
      </AdaptiveDialog>
    );

  const toggle = (ids: string[], on: boolean) => {
    const next = new Set(off);
    for (const id of ids) on ? next.delete(id) : next.add(id);
    setOff(next);
  };
  return (
    <AdaptiveDialog
      open
      size="form"
      title={`Add ${title}?`}
      description={meta(look.description, licenseWords(look.licence))}
      onOpenChange={close}
      footer={
        <>
          <Button variant="secondary" disabled={busy} onClick={onClose}>
            Cancel
          </Button>
          <Button loading={busy} disabled={picked.length === 0} onClick={() => void add()}>
            {`Add ${title}`}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        <RowGroup label="What's inside" title="What's inside" action={<OpenLink href={look.location}>Open the repo</OpenLink>}>
          {insideRows(look.parts).map((row) => (
            <ListRow
              key={row.key}
              role="listitem"
              size="compact" metaStyle="plain"
              leading={
                <span className="flex items-center gap-3">
                  <Checkbox aria-label={row.title} checked={row.ids.every((id) => !off.has(id))} indeterminate={row.ids.some((id) => off.has(id)) && row.ids.some((id) => !off.has(id))} disabled={busy} onCheckedChange={(on) => toggle(row.ids, on)} />
                  <Icon name={row.icon} tone="muted" />
                </span>
              }
              title={row.title}
              meta={row.meta}
              status={row.unlicensed && licensed(look.licence) ? "No license" : undefined}
            />
          ))}
        </RowGroup>
        {offered.length > 0 && (
          <div className="flex flex-col gap-2">
            <SectionHeader title="Use it when I mention" level={2} />
            <FilterChipGroup type="multiple" label="Use it when I mention" value={words} onValueChange={setWords}>
              {offered.map((p) => (
                <FilterChip key={p.text} value={p.text} keepCase disabled={busy}>
                  {p.text}
                </FilterChip>
              ))}
            </FilterChipGroup>
          </div>
        )}
        {found.length > 0 && (
          <RowGroup label="Good to know" title="Good to know">
            {found.map((c) => (
              <ListRow key={c.id} role="listitem" size="compact" metaStyle="plain" leading={<Icon name={c.icon} tone="muted" />} title={c.bad} meta={c.seen.slice(0, SEEN).join(", ") || undefined} />
            ))}
          </RowGroup>
        )}
        <RowGroup label="Background review" title="Background review">
          <ListRow role="listitem" size="compact" metaStyle="plain" leading={<Icon name="review" tone="muted" />} title="Review my work" action={<Choice label="Background review" value={review} words={REVIEW_WORDS} onChange={setReview} />} />
        </RowGroup>
        {problem && <Banner tone="critical" size="compact" title="It wasn't added" body={problem} />}
      </div>
    </AdaptiveDialog>
  );
}
