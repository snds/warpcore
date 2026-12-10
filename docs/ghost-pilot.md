# Ghost pilot (warn-only, started 2026-12-10)

Warpcore is the first project to try [Ghost](https://github.com/block/ghost) in the design harness.
Ghost keeps a project's visual direction as short notes in `.ghost/`, hands the right ones to an
agent before it makes a screen, and gives the reviewer rules to check against afterward. The
evaluation is in Sean's workspace ("Ghost for the visual design harness: evaluation").

Nothing here can fail a build during the pilot.

## What is here

| Path | What it is |
| --- | --- |
| `.ghost/` | The direction package: a cover (`brand.md`), seven foundation chapters, the conversation context, Ghost's shared model defaults, and two review checks. |
| `.ghost/checks/warpcore-direction.md` | What the G6 critic looks for on screen work. Advisory. |
| `.ghost/checks/median-tells.md` | Ghost's generic-look review rules, with Warpcore's accent allowed in the theme file. |
| `design/tells.json` | The measured generic-look tells, where they came from, and which hits are declared choices. |
| `scripts/lint-tells.mjs` | `pnpm lint:tells`: finds those tells in the app's own source. Reports and exits 0. |

`@design-intelligence/ghost` is pinned to 0.37.0. Ghost is an early preview that can change its
format in a minor release, so upgrade on purpose and rerun `pnpm ghost:validate`.

## How an agent uses it

Before making or changing a screen:

```sh
pnpm exec ghost gather "<the task in plain words>"   # the whole menu
pnpm exec ghost pull <every id that applies>          # the guidance and its materials
```

After the change, with a diff:

```sh
pnpm exec ghost review --node <each id that governed it>
```

The agent judges the review packet itself and reports flags as warnings. `.ghost/.events` keeps a
local log of what was pulled (gitignored).

## Every note is a draft

The nodes were inferred from the 2026-11-22 visual review, its rulings, AGENTS.md, and the
vocabulary. Sean confirms a node by editing it or by deleting its "Draft" line. Until then, cite it
as provisional. `foundation.motion` is still Ghost's starter text: nothing in the repo states
Warpcore's motion yet.

Sean's answers (2026-12-10, PR 152):

1. The violet accent stays. The tells allow it in `warpcore-theme.css` only.
2. Unicron's frosted popovers (`surface-frost`) are intended. Popovers only.
3. The shared direction moves into Unicron, as a package each app's `.ghost/` builds on (Ghost's
   `--universal` pairing). Unicron PR 166 adds that package (`@unicron/ui` ships `ghost/`). Until a release with it is
   vendored here, the Unicron-owned parts stay in this `.ghost/`.

## Style drift

`pnpm drift` takes every screen picture (`pnpm shots`) along with its style fingerprint: the fonts,
type steps, colors, fills, lines, radii, shadows, spacing and text edges it paints with. It compares
each with the approved fingerprint in `design/drift-baseline/` and writes
`apps/web/test-results/drift/report.md`:

- **Drift:** values a screen gained or lost since it was approved.
- **One-offs:** values only one screen uses. Each is drift, or something Unicron lacks. If it is
  Unicron, write it up as a Unicron gap.

`pnpm drift --approve` makes the run's fingerprints the baseline, after a person has looked at the
pictures. Only screens that pass get a fingerprint. It is warn-only and not in `check`.

The baseline holds only Home so far. On 2026-12-10, `pnpm shots` itself had drifted from the app:
the stand-in API lacked calls the app now makes (`/connectors` and `/pages` are fixed here; a
conversation's `queue`, `context` and `next-steps`, and a task's `behind`, are not), and about 60
scenes' selectors no longer match. Refreshing the scenes comes before a full baseline. A full run is
754 pictures, about 2.5 hours on 4 cores, so approve area by area with `-g`.

## Visible structure

`pnpm structure` takes every screen picture with a measure of what the screen visibly groups
(`apps/web/e2e/shots/support/structure.ts`). Each piece of text belongs to the nearest box a person
can see: a fill unlike what's behind it, a line, or a shadow. A box with no fill, or one that matches
the page, groups nothing to the eye, though its padding still moves the text. The report
(`apps/web/test-results/structure/report.md`) lists three findings per screen:

- **Mass:** ten or more pieces of text (or 20 lines) over half the screen on one surface, with
  nothing visible splitting them. Group them with Unicron's `row-group` or cards.
- **Edges:** text on one surface starting 3 to 16 px apart: an unseen box pads some of it.
- **Heading:** a heading with less than 1.5 times as much space above as below, so it floats.

It also writes `notes.json` for the review canvas. Warn-only, not in `check`. It is the design
harness's VD-17. First run (2026-12-10, phone, 270 pictures): 28 scenes were walls of text. Grouping the
chat sheets, the context tabs, and a task's run, steps, changes and activity brought that to 8, mostly
chat transcripts, where answers sit on the page by design.

## What the first run found

- App source: no open tells. 12 hits are declared choices: the accent in the theme file, and the
  signed-in person's avatar initials in the sidebar and settings.
- The built bundle (not scanned by the lint): decorative blur from Unicron's `surface-frost`; a
  blue accent and Inter/Segoe fonts inside the document editor's own CSS; and `linear-gradient`
  used as Unicron's hover and press layer, not as decoration. Ghost's tells were tuned on
  one-file generated pages, so on a real app they need the allow list and a source-only scan.
- Ghost's gradient pattern missed `background: linear-gradient(...)` with a space after the colon.
  `design/tells.json` carries the fix; it should go upstream.

## Next

- Wire `.ghost/` into the workspace evaluator (C0 context, a P1 direction check, a G0 "pulled before
  making" check, G2 tells, G6 review packet), once the workspace's harness change in progress lands.
- Run Ghost's before-and-after bench on three Warpcore asks to see whether the package changes what
  agents make, before anything here turns blocking.
