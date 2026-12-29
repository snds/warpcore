import { useEffect, useRef, useState } from "react";
import { AdaptiveDialog, Banner, Button, buttonVariants, Checkbox, Collapsible, CollapsibleContent, CollapsibleTrigger, FilterChip, FilterChipGroup, Icon, ListRow, SectionHeader, StatusLabel } from "@unicron/ui";
import { anyway, lockedCopy, type Look, type PartAsk, type ReviewWhen } from "@warpcore/contracts/integrations";
import { settingsPath } from "../../chat/route";
import { counted } from "../../shell/format";
import { navigate } from "../../shell/navigation";
import { RowGroup } from "../../shell/row-group";
import { useToast } from "../../shell/toasts";
import { wordsFor } from "../models/words";
import { hosted } from "./accounts";
import { Choice, OpenLink } from "./shared";
import { addIntegration, changeIntegration, forgetLesson, loadedIntegrations, lookInside } from "./store";
import { CheckRow, goingOn, useSourceCheck } from "./checks";
import { RiskMark, Why } from "./risk";
import { blocked, goodToKnow, insideRows, licensed, licenseWords, malware, noticedIn, PART_KINDS, reasonGroups, REVIEW_WORDS, risky, riskOf, whyBlocked, withNoticed } from "./words";

const PLACES = 20;
/** A repository of hundreds of skills offers a phrase for each. */
const PHRASES = 12;

/** The files behind what was found, folded: for whoever wants to check it. */
function Places({ label, places }: { label: string; places: string[] }) {
  if (places.length === 0) return null;
  return (
    <Collapsible>
      <CollapsibleTrigger render={<Button variant="ghost" size="sm" />}>{label}</CollapsibleTrigger>
      <CollapsibleContent>
        <ul role="list" aria-label={label} className="flex flex-col gap-1 px-3 pt-2 type-caption break-words text-text-secondary">
          {places.slice(0, PLACES).map((p) => (
            <li key={p}>{p}</li>
          ))}
          {places.length > PLACES && <li>{`and ${places.length - PLACES} more`}</li>}
        </ul>
      </CollapsibleContent>
    </Collapsible>
  );
}

/**
 * Looking inside a repository, then adding it: what's in it, what the checks found, and a yes for anything that would
 * run. Nothing in it runs before that, and what's added is the version that was looked at.
 */
export function AddIntegration({ location, name, approved, onClose }: { location: string; name: string; /** The version that was approved: that one is looked at and added, and it stays there. */ approved?: string; onClose: () => void }) {
  const toast = useToast();
  const [first, setLook] = useState<Look | null>(null);
  const { check, first: checkNow } = useSourceCheck(first);
  const look = first && withNoticed(first, check?.noticed ?? []);
  /** The parts the helper has already taken out once: ticking one again holds. */
  const taken = useRef(new Set<string>());
  /** Whether the helper's check was still going while this was open. */
  const seen = useRef(false);
  const [tries, setTries] = useState(0);
  const [problem, setProblem] = useState<string | null>(null);
  const [off, setOff] = useState<ReadonlySet<string>>(new Set());
  const [words, setWords] = useState<string[]>([]);
  const [review, setReview] = useState<ReviewWhen>("once-per-project");
  const [asks, setAsks] = useState<PartAsk[]>([]);
  const [busy, setBusy] = useState(false);
  const [allPhrases, setAllPhrases] = useState(false);
  /** The part whose rating is being explained. */
  const [why, setWhy] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    setProblem(null);
    lookInside(location, approved).then(
      (found) => {
        if (!live) return;
        setLook(found);
        // A step that would run by itself starts off.
        // Words too common to be a clear sign start off too.
        setWords(found.phrases.filter((p) => p.strength === "strong").map((p) => p.text));
        setOff(new Set(found.parts.filter((p) => p.kind === "hook" || riskOf(p)).map((p) => p.id)));
      },
      (err: unknown) => live && setProblem(wordsFor(err)),
    );
    return () => void (live = false);
  }, [location, approved, tries]);

  useEffect(() => {
    const found = (check?.noticed ?? []).map((n) => n.part).filter((id) => !taken.current.has(id));
    if (!found.length) return;
    found.forEach((id) => taken.current.add(id));
    setOff((now) => new Set([...now, ...found]));
  }, [check]);

  const title = look?.name ?? name;
  if (goingOn(check)) seen.current = true;
  const close = (open: boolean) => !open && !busy && onClose();
  if (!look)
    return (
      <AdaptiveDialog
        open
        size="question"
        title={problem ? `${title} couldn't be opened` : `Checking ${title}`}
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
        {problem ? <p className="type-body text-text-secondary">{problem}</p> : <StatusLabel state="working">Reading its files</StatusLabel>}
      </AdaptiveDialog>
    );

  if (blocked(look)) {
    const stops = whyBlocked(look);
    const report = malware(look);
    return (
      <AdaptiveDialog
        open
        size="form"
        title={report ? `${title} is known malware` : `Can't add ${title}`}
        description={report ? undefined : stops.map((s) => s.why).join(" ")}
        onOpenChange={close}
        footer={
          <>
            <a className={buttonVariants({ variant: "secondary" })} href={report?.report ?? look.location} target="_blank" rel="noreferrer noopener">
              {report?.report ? "Read the report" : "Open the repo"}
            </a>
            <Button onClick={onClose}>Close</Button>
          </>
        }
      >
        {!report && <Places label="See where" places={stops.flatMap((s) => s.places)} />}
      </AdaptiveDialog>
    );
  }
  const found = goodToKnow(look);
  const checked = seen.current;
  const flagged = risky(look);

  const picked = look.parts.filter((p) => !off.has(p.id)).map((p) => p.id);
  // A phrase stands for the parts it loads, so it goes when they all do.
  const offered = look.phrases.filter((p) => p.parts.length === 0 || p.parts.some((id) => !off.has(id)));
  const phrases = offered.filter((p) => words.includes(p.text)).map((p) => ({ text: p.text, parts: p.parts.filter((id) => !off.has(id)) }));
  const add = async () => {
    setBusy(true);
    setProblem(null);
    try {
      const answer = await addIntegration({ location: look.location, commit: look.commit, approved: approved ? true : undefined, parts: picked, consent: [...asks.map((a) => a.id), ...flagged.filter((p) => p.flag && !off.has(p.id)).map((p) => (riskOf(p) === "clear-risk" ? lockedCopy(p.id) : anyway(p.id)))], phrases });
      if (answer.asks.length) {
        setAsks([...asks, ...answer.asks]);
        setBusy(false);
        return;
      }
      const added = loadedIntegrations().find((i) => i.location === look.location);
      if (added && review !== added.review) void changeIntegration(added.id, { review }).catch((err: unknown) => toast(wordsFor(err)));
      const learned = answer.learned ?? [];
      // Said after the rest, so it doesn't take the place of Open.
      const remembers = () => learned.length > 0 && toast(`${check?.by === "claude" ? "Claude" : "The helper"} will remember your choice`, { action: { label: "Don't remember", onClick: () => void Promise.all(learned.map(forgetLesson)).catch((err: unknown) => toast(wordsFor(err))) } });
      // It isn't much use before its account is connected, so that comes next.
      if (added && hosted(added).length) {
        toast(`Added ${title}`);
        navigate(settingsPath("integrations", added.id));
      } else toast(`Added ${title}`, added && { action: { label: "Open", onClick: () => navigate(settingsPath("integrations", added.id)) } });
      remembers();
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
  const explained = flagged.find((p) => p.id === why);
  if (explained) {
    const answer = (on: boolean) => {
      toggle([explained.id], on);
      setWhy(null);
    };
    const clear = riskOf(explained) === "clear-risk";
    return (
      <AdaptiveDialog
        open
        size="form"
        title={explained.name}
        onOpenChange={close}
        footer={
          <>
            <Button variant={clear ? "default" : "secondary"} onClick={() => answer(false)}>
              Leave it out
            </Button>
            {(!clear || explained.flag?.lock) && (
              <Button variant="secondary" onClick={() => answer(true)}>
                {clear ? "Add a locked copy" : "Add it"}
              </Button>
            )}
          </>
        }
      >
        <Why look={look} part={explained} />
      </AdaptiveDialog>
    );
  }
  const leftOut = flagged.some((p) => off.has(p.id));
  return (
    <AdaptiveDialog
      open
      size="form"
      title={`Add ${title}?`}
      description={licensed(look.licence) ? undefined : licenseWords(look.licence)}
      onOpenChange={close}
      footer={
        <>
          <Button variant="secondary" disabled={busy} onClick={onClose}>
            Cancel
          </Button>
          <Button loading={busy} disabled={picked.length === 0} onClick={() => void add()}>
            {leftOut && picked.length ? `Add ${counted(picked.length, "part")}` : `Add ${title}`}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        <RowGroup label="What's inside" title="What's inside" action={<OpenLink href={look.location}>Open the repo</OpenLink>}>
          {insideRows(look.parts.filter((p) => !riskOf(p))).map((row) => (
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
          {flagged.map((p) => {
            const risk = riskOf(p)!;
            return (
              <ListRow
                key={p.id}
                role="listitem"
                size="compact"
                metaStyle="plain"
                leading={
                  <span className="flex items-center gap-3">
                    <Checkbox aria-label={p.name} checked={!off.has(p.id)} disabled={busy || (risk === "clear-risk" && off.has(p.id))} onCheckedChange={(on) => toggle([p.id], on)} />
                    <Icon name={PART_KINDS[p.kind].icon} tone="muted" />
                  </span>
                }
                title={p.name}
                meta={reasonGroups(p)[0]?.title ?? (noticedIn(look, p.id).length > 0 ? "Does more than it says" : undefined)}
                status={<RiskMark risk={risk} locked={risk === "clear-risk" && !off.has(p.id)} />}
                action={
                  <Button size="sm" variant="secondary" disabled={busy} aria-label={`See why: ${p.name}`} onClick={() => setWhy(p.id)}>
                    See why
                  </Button>
                }
              />
            );
          })}
        </RowGroup>
        {check && check.state !== "none" && !(check.state === "done" && (check.noticed.length > 0 || !checked)) && (
          <RowGroup label="Checks" title="Checks">
            {flagged.length === 0 && <ListRow role="listitem" size="compact" metaStyle="plain" leading={<Icon name="checkmark" tone="muted" />} title="Nothing hidden or known to be unsafe" />}
            <CheckRow check={check} onFirst={checkNow} />
          </RowGroup>
        )}
        {offered.length > 0 && (
          <div className="flex flex-col gap-2">
            <SectionHeader
              title="Use it when I mention"
              level={2}
              action={
                !allPhrases &&
                offered.length > PHRASES && (
                  <Button variant="ghost" size="sm" onClick={() => setAllPhrases(true)}>
                    Show all
                  </Button>
                )
              }
            />
            <FilterChipGroup type="multiple" label="Use it when I mention" value={words} onValueChange={setWords}>
              {(allPhrases ? offered : offered.slice(0, PHRASES)).map((p) => (
                <FilterChip key={p.text} value={p.text} keepCase disabled={busy}>
                  {p.text}
                </FilterChip>
              ))}
            </FilterChipGroup>
          </div>
        )}
        {found.length > 0 && (
          <div className="flex flex-col gap-1">
            <RowGroup label="Good to know" title="Good to know">
              {found.map((c) => (
                <ListRow key={c.id} role="listitem" size="compact" leading={<Icon name={c.icon} tone="muted" />} title={c.bad} />
              ))}
            </RowGroup>
            <Places label="See where" places={found.flatMap((c) => c.places)} />
          </div>
        )}
        <RowGroup label="Background review" title="Background review">
          <ListRow role="listitem" size="compact" metaStyle="plain" leading={<Icon name="review" tone="muted" />} title="Review my work" action={<Choice label="Background review" value={review} words={REVIEW_WORDS} onChange={setReview} />} />
        </RowGroup>
        {problem && <Banner tone="critical" size="compact" title="It wasn't added" body={problem} />}
      </div>
    </AdaptiveDialog>
  );
}
