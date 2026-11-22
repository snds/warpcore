# Warpcore visual direction and design system proposal (2026-11-22)

Status: **proposal, waiting for Sean's OK.** Nothing in code changes until then.
It follows the review in [README.md](README.md) and Sean's rulings on the design canvas (thread e98134be).

## The direction in one paragraph

Warpcore should feel like a calm desk, not a terminal. Neutral surfaces in a few close layers. Hairline borders drawn from the text color. One sans typeface for everything you read and click. Soft corners that grow with the size of the thing. Color only where it means something: what needs you, what's running, what failed, and the one main action. This is what Claude Desktop, Codex, Cursor and Obsidian share, measured from their own theme files (README, "Measured values").

## What goes

- Mono for interface text. Mono stays for code, diffs, terminals, file paths and ids.
- "//" anywhere. A single " / " is kept, only as a breadcrumb divider.
- Zero-padded and decorative counts ("001", "/03", "DONE // 04").
- One 2 px radius on every shape.
- Solid violet blocks for selection, and 48–72 px titles inside the app.
- Blue-grey tinted grounds (`#18191D`, `#EFF0F5`).
- Top tabs and the icon rail (layout change, below).

## What stays

- Small all-caps micro-headings, as section labels only, in the sans: 11 px, weight 600, 0.04em tracking, muted color. A count sits beside one only when it's useful: "WAITING ON YOU 2".
- Geist as the sans (already vendored, close to the system fonts the others use) and Geist Mono for code.
- Warpcore's violet as the one accent, used rarely.
- The needs-you idea, as a color reserved for things that wait on you.

## Tokens

### Surfaces (four layers)

| Role | Dark | Light | Used for |
|---|---|---|---|
| `surface-under` | `#0F1012` | `#F6F6F7` | window ground, left sidebar |
| `surface` | `#16171A` | `#FFFFFF` | the chat, main content |
| `surface-raised` | `#1C1D20` | `#FFFFFF` + hairline | right panel, cards, composer |
| `surface-popover` | `#232428` | `#FFFFFF` + shadow | menus, popovers, dialogs |

Light mode separates `surface` and `surface-raised` with a hairline, not a tint, like Codex and Cursor.

### Lines and states (from the text color, so they work on any layer)

| Role | Value |
|---|---|
| `line` (hairline) | text at 8% |
| `line-strong` (inputs, focus-adjacent) | text at 14% |
| `fill-hover` | text at 5% |
| `fill-selected` | text at 8% |
| `focus-ring` | accent, 2 px, 2 px offset |

### Text

| Role | Dark | Light | Contrast (worst layer) |
|---|---|---|---|
| `text` | `#ECEDEF` | `#1A1B1E` | 13.2 / 15.9 |
| `text-secondary` | `#B3B5BA` | `#4F5157` | 7.6 / 7.4 |
| `text-muted` (labels, meta) | `#8A8C92` | `#6A6C72` | 4.6 / 4.9 |

Muted passes 4.5:1 on every layer, so 11 px labels stay readable.

### Accent

| Role | Dark | Light |
|---|---|---|
| `accent-fill` (send, primary button) | `#5B54E8` | `#4F46E5` |
| `accent-text` (links, selected thread mark) | `#A3A8FF` | `#4B44D6` |
| `accent-soft` (your own message bubble) | accent at 14% | accent at 10% |

White on either fill is 5.4:1 or better.

### Status: five quiet states

Each is a 8 px mark plus a word, never color alone. Unread is a separate small accent dot.

| State | Mark | Dark | Light |
|---|---|---|---|
| Needs you | filled dot | `#F0B429` | `#9A6700` |
| Working | ring with a moving arc | `#6CA8F5` | `#1F64C8` |
| Done | check | `#4CC38A` | `#1C7C4D` |
| Failed | cross | `#F2777A` | `#C42B2F` |
| Idle or paused | hollow ring | `text-muted` | `text-muted` |

All pass 4.5:1 as text on every layer. Banners stay neutral with a colored mark; no filled status blocks.

### Type

One sans (Geist). Sentence case everywhere except micro-headings.

| Role | Size / line | Weight |
|---|---|---|
| Micro-heading | 11 / 16, caps, 0.04em | 600 |
| Meta (time, engine, place) | 12 / 16 | 400 |
| Interface (sidebar rows, panel rows, buttons) | 13 / 20 | 400, 500 for the selected row |
| Body controls, inputs | 14 / 20 | 400 |
| Chat prose | 15 / 24 | 400 |
| Section title (panel headings) | 15 / 20 | 600 |
| Page title | 20 / 28 | 600 |
| Home greeting | 24 / 32 | 600 |
| Code, diffs, terminals | Geist Mono 13 / 20 | 400 |

### Radii

| Token | Value | Used for |
|---|---|---|
| `radius-xs` | 4 px | checkbox, keycap, inline code |
| `radius-sm` | 6 px | buttons, inputs, sidebar and panel rows, chips with text |
| `radius-md` | 8 px | menus, small cards, task rows on hover |
| `radius-lg` | 12 px | cards, right panel when floating, dialogs |
| `radius-xl` | 16 px | the composer |
| `radius-full` | round | pills, dots, avatars |

### Elevation

Shadows only on things that float: menus, popovers, dialogs, the phone sheet.

- `shadow-popover`: `0 8px 24px` black at 12% (light) or 36% (dark), plus `0 2px 6px` at 8% / 20%.
- `shadow-dialog`: `0 16px 48px` at 16% / 44%, plus the popover's second layer.
- Panels and cards: a hairline, no shadow.

### Space and size

4 px grid. Sidebar 264 px. Right panel 360 px by default, 320–640 px when resized, full width on demand. Rows 32 px in the sidebar, 36–44 px in lists, touch targets 44 px on phones. Composer minimum 56 px tall.

## Layout rules (from the rulings)

- **One left sidebar**: Home, Search, Board with its needs-you count, Projects (each expands to its chats and tasks), Conversations. No top tabs, no icon rail.
- **The chat in the centre**, composer pinned at the bottom.
- **One right panel**: header toggle with a needs-you dot, Cmd+. to toggle, resizable, open state and tab remembered per project. In a project its tabs are Overview, Tasks, Files, Pull requests, Linked projects. On a phone it's a sheet.

## What changes where

### In Warpcore (`apps/web/src/warpcore-theme.css`)

1. Replace the 28 theme slot values with the surfaces, text and accent above (graphite = dark, stone = light). `ground` → `surface-under`, `raised` → `surface-raised`, `rule` → the 8% line, `label` → `text-muted`, `secondary` → `text-secondary`, `body` → `text`.
2. Remove interface uses of `--g-font-mono`, the "//" strings (about 765) and the mono overlines (53), screen by screen as each is rebuilt.
3. Keep `index.html`'s first-paint colors equal to the new grounds (the install test checks this).
4. Rerun `pnpm contrast`; the values above are chosen to pass without new exceptions.

### Upstream in Unicron (a 1.2 proposal)

Unicron 1.1 has one radius (`--g-radius-base`, 2 px), no type sizes, no shadows, and fixed rule colors. Warpcore can't follow the rules above with tokens alone until Unicron has:

1. **A radius scale** (xs, sm, md, lg, xl, full), with components using the right step: Button and Input `sm`, Menu `md`, Card and Dialog `lg`, Composer `xl`.
2. **A type scale** as tokens (the table above), and an Overline style in the sans instead of mono 11 px.
3. **Elevation tokens** (`shadow-popover`, `shadow-dialog`), used by Menu, Popover and Dialog only.
4. **Surface layers**: four slots per theme (`under`, `surface`, `raised`, `popover`) where it has two (`ground`, `raised`).
5. **Alpha lines and states**: `line`, `line-strong`, `fill-hover`, `fill-selected` mixed from the text color, replacing the fixed `rule` and `grid-dot`.
6. **A status set**: five state tokens with their marks, so every app draws them the same way.
7. **A ResizablePane right-panel mode**: header toggle, keyboard shortcut, 320–640 px, remembered width, sheet on phones.

Order: Unicron 1.2 first (rule: the design-system change comes first), then Warpcore's theme, then the screens.

## Open questions for Sean

- Keep Geist, or move to the system sans like Codex and Cursor? This proposal keeps Geist.
- Keep violet as the accent, or go fully neutral with a near-black send button like Claude? This proposal keeps a quieter violet.
