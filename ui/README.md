# The control room's new page (`ui/`)

React 19, Vite and Tailwind 4, with its own gate. It replaces the page under `src/ui/web`:
`ofs ui` serves it at `/` (the old page stays reachable with `ofs ui --legacy-page` until it is
deleted). Today it has the shell (header, navigation, routes, event feed,
theme switcher), the component kit, the **Overview**, and a **kit page** (`#/kit`) that shows
every component in every state. The other views say "not built yet".

## Run it

```sh
# in the repository root
npm run build                                                 # builds this package too, into dist/ui/app
dir=$(mktemp -d)/fixture && npm run ui:fixture -- "$dir"       # a fixture home with realistic data
OFS_HOME="$dir/home" OFS_NO_OPEN=1 node dist/cli/main.js ui --port 7531
```

Open `http://127.0.0.1:7531/`: that is the page as it ships, from the build.

While working on it, the dev server reloads on every change and sends `/api` and `/theme.css` to
the running `ofs ui` (development only):

```sh
# in ui/
OFS_UI_API_PORT=7531 npm run dev -- --port 7532
```

Open `http://127.0.0.1:7532/`. Add `?theme=terminal` or `?theme=soft` before the `#` to choose a
theme from the address, e.g. `http://127.0.0.1:7532/?theme=soft#/kit`.

## How it is built and served

The root's `npm run build` (and so `prepare`, which a git install runs) calls
`scripts/build-ui-app.mjs`: it runs `npm ci` here when this package's dependencies are missing,
builds with Vite into `../dist/ui/app`, and fails if the output does not fit the server. The
server serves `index.html` at `/` and every other file only by a name of lower-case letters,
digits and dashes with one `.js`, `.css` or `.svg` extension, so `vite.config.ts` names the
output `assets/app-<hash>.js`, `assets/chunk-<hash>.js` and `assets/file-<hash>.<ext>` with a
base-36 hash; a file type outside those three (a font, say) needs a change to the server first.
Vite's module-preload polyfill is off, so `index.html` holds no inline script. The build adds
`<link rel="stylesheet" href="/theme.css">` after the page's stylesheet: the person's own theme
(`ofs ui --theme`), an empty stylesheet when none was given. `src/data/no-eval.ts` turns off zod's
compiled parsers, which would otherwise probe for `eval` and be reported under the policy.

`npm run check` is the gate: types under strict flags, oxlint (React rules and the anti-slop
plugin), Knip, Biome formatting, tests with the coverage floor, the rejection fixtures, and a
production build. Nothing is pinned here; every rule applies in full.

The page runs under `Content-Security-Policy: default-src 'self'; script-src 'self';
style-src 'self'; img-src 'self'; ...`. So: nothing from another origin (fonts are system
stacks), no inline `<style>` or `style` attribute, no asset inlined as a `data:` URI
(`assetsInlineLimit: 0`). Use the React `style` prop only for values that exist at run time
(chart geometry), never for the look. Every text from the API is untrusted: React writes it as
text, and nothing writes markup from a string (the gate checks this).

## How the tokens are layered

All tokens are CSS custom properties named `--ofs-*`, set on `:root` in `src/styles/tokens/`:

1. **Primitives** (`primitives.css`): raw values with no meaning — the grey and amber scales, the
   font stacks, a few sizes. Nothing outside the token files reads them.
2. **Semantic** (`semantic.css`): what a value is for. Colour: `--ofs-page`, `--ofs-surface`,
   `--ofs-surface-alt`, `--ofs-line`, `--ofs-line-strong`, `--ofs-ink`, `--ofs-ink-2`,
   `--ofs-muted`, `--ofs-faint`, `--ofs-focus`, `--ofs-accent` and its tints (`--ofs-on-accent`,
   `--ofs-accent-ink`, `--ofs-accent-tint`, `--ofs-accent-line`). Type: `--ofs-font-body`,
   `--ofs-font-code`, `--ofs-font-heading`, `--ofs-text-root` and a scale of six steps
   (`--ofs-text-xs` … `--ofs-text-xl`), weights, tracking, `--ofs-heading-transform`. Space:
   `--ofs-density` times a 4px unit gives `--ofs-space-3xs` … `--ofs-space-2xl`. Corners and lines:
   `--ofs-radius-sm|md|lg|round`, `--ofs-border-width`, `--ofs-border-width-rule` (the heavy left
   rule of what needs a person), `--ofs-border-style`, `--ofs-shadow-raised`, `--ofs-focus-width`,
   `--ofs-focus-offset`.
3. **Component** (`components.css`): where one component may differ from the rest. Each defaults
   to a semantic token: `--ofs-card-radius`, `--ofs-card-border-width`, `--ofs-card-border-color`,
   `--ofs-card-shadow`, `--ofs-card-padding`, `--ofs-badge-radius` (the badge's shape),
   `--ofs-badge-transform`, `--ofs-status-*` (a status badge is unframed by default; a theme may
   frame it), `--ofs-button-*`, `--ofs-command-*` (including `--ofs-command-prompt`, the `$`),
   `--ofs-text-block-height-short`, `--ofs-text-block-height`, `--ofs-text-block-height-tall`
   (how tall a text block grows before it scrolls), `--ofs-field-bg`, `--ofs-field-radius` (a
   select or search field), `--ofs-segment-*`, `--ofs-table-*`, `--ofs-stat-*` (with
   `--ofs-stat-min-width`, a tile's least width when the columns follow the space),
   `--ofs-empty-border-style`, `--ofs-header-*`, `--ofs-nav-*`, `--ofs-panel-*`,
   `--ofs-alert-radius`, and three families for what is drawn rather than framed:
   - `--ofs-diff-*`: `add-bg`, `add-ink`, `remove-bg` (a band of the ink mixed into the block's
     ground, so it shows in every theme), `remove-ink`, `context-ink`, `meta-ink`.
   - `--ofs-chart-*`: `text-size`, `label`, `value`, `tick`, `grid`, `axis`, `series-0`,
     `series-1` and `series-1-ground` (the hatch), `series-2` and `series-2-ground` (the dashed
     outline), `point`, `point-ring`, and the stroke widths `line-width`, `outline-width`,
     `hatch-width` (numbers in the drawing's units).
   - `--ofs-diagram-*` (the factory map): `name-size`, `line-size`, `term-size`, `count-size`,
     `box-radius`, `label-radius`, the line widths `edge-width`, `box-width`, `busy-width`,
     `selected-width`, `focus-width`, and `side-width`, `height`, `height-narrow` (the column
     beside the map and how tall the map grows before it scrolls).

Colours hold their light and dark value in one `light-dark()`, and `:root` has
`color-scheme: light dark`, so light and dark follow the system. A theme sets each colour once;
a theme that is light only sets `color-scheme: light`.

Tailwind is mapped to these tokens in `src/styles.css` (`@theme inline`), and its own defaults
are switched off (`--*: initial`): `bg-red-500` or `rounded-xl` produce nothing. A component can
only say `bg-surface`, `text-ink`, `text-sm`, `p-md`, `rounded-card`, `shadow-elevated`, and so on,
and each of those reads a variable. Border widths come from `frame`, `frame-card`, `frame-badge`,
`frame-button`, `frame-status`, `frame-empty`, `frame-t`, `frame-b` and `rule-l` (Tailwind's
`border` is a fixed 1px). Numeric spacing (`p-2`) is a multiple of the theme's unit; the named
steps are preferred. Two utilities carry a rule of the kit: `heading-case` gives a heading the base
styles do not reach (an `h4`) the theme's heading case, and `verbatim` keeps text from the data in
its own case whatever a theme transforms (below). The charts' fills and strokes are set on their
slots in `src/styles/charts.css`, from the chart tokens.

**Data is never transformed.** An id, a command, a path and a name from the data are shown as
they are: a theme that sets headings or badges in capitals must not turn `t-2s5u97` into
`T-2S5U97`. Such text is marked `data-verbatim` with the class `verbatim`, whose case rule is
`!important` in the utilities layer and so outranks a theme's own rules (layered or not). The
kit marks it for you: `<Verbatim>` around the data inside a title of words, `verbatim` on a
`ViewTitle`, `SectionTitle` or `CardTitle` that is all data, a `mono` badge, the gate card's
question.

Cascade layers, in order: `theme` (the tokens), `base`, `components`, `utilities` (Tailwind),
`themes` (the built-in themes). A theme's rule on a `data-slot` therefore wins over a utility. A
stylesheet loaded after the page's and outside any layer wins over everything.

## Write a theme

A theme is one CSS file that sets variables again for `:root[data-theme="<name>"]`. This one
squares every corner and nothing else:

```css
/* square.css: every corner square, everything else as the default. */
:root[data-theme="square"] {
  --ofs-radius-sm: 0;
  --ofs-radius-md: 0;
  --ofs-radius-lg: 0;
  --ofs-radius-round: 0; /* badges, counts and pills too */
}
/* One component only: set its own token instead, e.g. --ofs-card-radius: 0; */
/* For what a variable cannot say, target a slot: */
:root[data-theme="square"] [data-slot="section-title"] { letter-spacing: 0.05em; }
```

The built-in themes are `src/styles/themes/terminal.css` (square, heavy borders, monospace,
capitals) and `src/styles/themes/soft.css` (large radii, violet-tinted surfaces, cards on
shadows, pill controls). They are the reference for what a theme can reach. A built-in theme is
listed in `src/theme/themes.ts` with the tokens it claims to set; a test holds each theme file to
its claims and fails if it sets a variable that is not a token.

How a theme is chosen: the `theme` query parameter of the address, then the choice stored in this
browser (`localStorage`, set by the switcher in the header), then the server's default: a theme
file given with `ofs ui --theme` (id `custom`), else `default`. The root element always carries `data-theme`, `default`
included. The list the switcher offers comes from the server (`GET /api/themes`, read once at
start; the built-in list if that fails), so the person's own theme appears in it under its label.

A person's own theme is the same kind of file, written for `:root[data-theme="custom"]` and given
to `ofs ui --theme <file.css>`; the server serves it at `/theme.css`, which the page links after
its own stylesheet and outside every layer ([`docs/ui.md`](../docs/ui.md#themes)).

### `data-slot` names

Every part of every component carries a stable `data-slot`. A theme may target these; they are
part of the kit's contract and change only by agreement.

- Shell: `header`, `brand`, `nav`, `nav-link` (`data-active`), `nav-count`, `theme-switcher`,
  `theme-select`, `readonly-note`, `feed-badge` (`data-live`), `feed-dot`.
- Text: `view-title`, `section-title` (levels 2 and 3), `subsection-title` (level 4; the
  terminal theme's `##` does not reach it), `text-block` (`data-mono`), `disclosure` (or a slot
  the view names), `disclosure-summary`, `note`, `visually-hidden`, `icon` (with `data-icon`).
  Any part marked `data-verbatim` is data and keeps its case.
- Card and panel: `card` (`data-tone="plain|attention"`), `card-header`, `card-title`,
  `card-footer`, `panel` (`data-tone`).
- Badges: `badge` (`data-tone="neutral|accent|outline"`, or a slot the view names),
  `count-badge`, `status-badge` (`data-status`, `data-stale`, `data-wrap`), `status-icon`,
  `status-label`, `status-meaning`.
- States: `state-mark` (or a slot the view names), `state-mark-word`.
- Controls: `button` (`data-variant`), `segmented`, `segment` (`data-selected`), `command`,
  `command-text`, `command-copy` (`data-state="idle|copied|selected"`), `field`, `field-label`,
  `select`, `search`.
- Lists and tables: `kv`, `kv-item`, `kv-term`, `kv-value`, `table-frame`, `table`,
  `table-caption`, `table-head`, `table-header`, `table-row`, `table-cell`, `stat-grid`
  (`data-columns="3|fit"`), `stat` (`data-zero`, `data-missing`), `stat-value`, `stat-label`,
  `stat-note`, `stat-sample`, `stat-why`, `stat-definition` (a tile given a slot of its own names
  its parts after it: `number`, `number-value`, …).
- Diff: `diff-legend`, `diff`, `diff-line` (`data-kind="add|remove|file|hunk|context"`).
- Charts: `chart-figure`, `chart`, `chart-axes`, `chart-grid`, `chart-axis`, `chart-tick`,
  `chart-row` (`data-row`), `chart-label`, `chart-bar` (`data-series="0|1|2"`), `chart-value`,
  `chart-points`, `chart-point` (`data-point`, `data-series`), `chart-mark`, `chart-point-label`,
  `chart-legend`, `chart-swatch`, `chart-missing`, `chart-hatch-ground`, `chart-hatch-line`.
- Messages: `empty`, `empty-title`, `empty-text`, `error`, `error-title`, `error-message`,
  `callout` (`data-tone`).
- Overview: `view-head`, `runtime-state` (`data-alive`), `run-slots`, `needs-mark`, `count-what`,
  `gate-list`, `gate-meta`, `gate-label`, `gate-question`, `gate-answers`, `gate-commands`,
  `failed-list`, `failed-task`, `retry`, `factory-grid`, `factory-repositories`, `factory-fresh`,
  `cost`, `cost-value` (`data-missing`), `cost-note`, `problems`. The gate card adds
  `gate-stage` when it names its stage.
- Kit page: `specimen`.

## The kit (`src/kit/`)

Every component is shown in each of its states on the kit page (`#/kit`), with a group of the
cases a theme has got wrong before. Every text is given as children or as a string prop and
written as text. Each component that takes `data-*` passes them to its outer element, after which
the kit writes its own `data-slot` and `data-tone`, so a view cannot replace those.

| File | Components | What a view may give |
| --- | --- | --- |
| `alert.tsx` | `ErrorBox`, `Callout` | a title; a tone |
| `badge.tsx` | `Badge`, `CountBadge`, `StatusBadge` | a tone, an icon by name or as a node, `mono` (verbatim), a slot; a status's meaning beside it, `stale`, `wrap` |
| `button.tsx` | `Button` | a variant, an icon by name or as a node (`iconNode`), a label, `pressed`, `data-*` |
| `card.tsx` | `Card`, `CardHeader`, `CardTitle`, `CardFooter`, `Panel` | a tone, `id`, `tabIndex`, `aria-*`, `data-*`; a verbatim title |
| `charts.tsx`, `chart-parts.tsx`, `chart-layout.ts` | `BarChart`, `StackChart`, `PointChart`; the pure layout (`barLayout`, `stackLayout`, `pointLayout`, `niceCeiling`, `tickIntervals`, `shortLabel`) | a title and where the table is (`tableNote`), series by name, the point axes' tick words and a known range, `data-*` |
| `command.tsx` | `CommandBox` | what its copy button says it copies (`label`) |
| `diff.tsx` | `DiffText`, `diffLines` | the diff and the block's name |
| `empty-state.tsx` | `EmptyState` | commands, the heading level, children under the text |
| `fields.tsx` | `SelectField`, `SearchField` | options, how the field takes the row's space (`basis`), the select's slot, the search's accessible name, placeholder and ref, `data-*` |
| `icons.tsx` (`icon-drawings.tsx`, `icon-states.tsx`, `icon-stroke.ts`) | `Icon`, `StatusIcon`, `IconFrame`, `Mark`, `STROKE`, `ICON_NAMES` | a name (a drawing or a state's shape), a size, what it stands for in `data-icon` (`meaning`); a view's own symbol inside `IconFrame` |
| `key-value.tsx` | `KeyValueList` | a hint per term |
| `segmented.tsx` | `SegmentedControl` | segments with an icon by name or as a node |
| `stat-tile.tsx` | `StatGrid`, `StatTile` | three joined columns or columns that follow the space, a slot; a tile's note, sample, reason when missing, definition, link on the tile or the value with its own label, label first, a slot that names its parts, `data-*` |
| `state-mark.tsx` | `StateMark` | a state's symbol and word, unframed, as a status or as a badge, an emphasis, slots |
| `table.tsx` | `Table` | header nodes and sort order, row headers, a hidden caption, column and cell classes, titles and attributes, row attributes, a table class, slot and `data-*`, a footer in the frame |
| `text.tsx` | `VisuallyHidden`, `Verbatim`, `ViewTitle`, `SectionTitle`, `TextBlock`, `Disclosure`, `Note` | a verbatim title; a section level 2 to 4, the eyebrow look, a slot; a text block monospace, its height, its name (then it takes the focus); a disclosure open at first, told when toggled, a slot |
| `attributes.ts`, `cx.ts` | the `data-*`/`aria-*` types; class joining | |

## How a view uses the kit

The views were built in parallel, before the kit had what they needed, so each made its own
copy. This table names, for each copy, the kit part that replaces it, with the props that keep the
view's slot names and hooks. Moving a view onto the kit changes no word on the page.

| Local copy | Kit part that replaces it |
| --- | --- |
| `tasks/task-table.tsx`: its own table (a sort button in a header, a status that must wrap, rows that page in) | `Table` with a column's `headerNode` and `sort`, `captionHidden`, `className="min-w-265 table-fixed"`, `rowAttributes` (`data-status`), `cellClassName` (the gate rule), `cellTitle`, `cellAttributes` (`data-column`), `footer` (sentinel, count, legend); `StatusBadge wrap` instead of the `whitespace-normal` override. The view keeps slicing the rows. |
| `measure/cell-grid.tsx`: its own grid (row headers, node headers, hidden caption) | `Table` with `slot="bench-grid"`, `data-bench="cells"`, `captionHidden`, a `rowHeader` column, `headerNode`s, `cellSlot="bench-cell"` |
| `numbers/named-numbers.tsx`: names as plain cells | `Table` with `rowHeader` on the name column |
| `inbox/open-gate.tsx` `LogBlock` (the brief placed it in `tasks/`) | `TextBlock mono label=… height="short"` |
| `factory/parts.tsx` `ScrollText` | `SectionTitle level={3} eyebrow slot="map-stage-sub"` and `TextBlock label=… height="short"` (was `--factory-text-height`) |
| `task/` text blocks (`bodies.tsx`, `bodies-work.tsx`, `bodies-person.tsx`, `lazy-text.tsx`) | `TextBlock mono` (`height="tall"` in `lazy-text.tsx`) |
| `measure/sub-title.tsx` `SubTitle` (the brief placed it in `improve/`) | `SectionTitle level={4} slot="sub-title"` |
| `factory/parts.tsx` `StagePart` | `SectionTitle level={3} eyebrow slot="map-stage-sub"` inside the view's `map-stage-part` |
| `numbers/group-block.tsx` `h4` `numbers-subtitle` | `SectionTitle level={4} slot="numbers-subtitle"` |
| `inbox/open-gate.tsx` `Sub` (`gate-detail-title`) | `SectionTitle level={4} slot="gate-detail-title"` |
| `numbers/number-tile.tsx` `NumberTile`, `NumberGrid` | `StatTile slot="number" data-number=… labelFirst link="value" linkLabel=… note sample missing why definition`; `StatGrid columns="fit" slot="number-grid"` |
| `task/task-icons.tsx` `TimelineIcon` (18 names) | `Icon` with the same names, `size={13}` |
| `factory/zoom.tsx` `ZoomIcon` | `Icon` named `zoom-in`, `zoom-out` or `fit` (or `Button icon=…`) |
| `tasks/parts.tsx` `KickbackIcon` | `Icon name="kickback" size={12}` |
| `measure/marks.tsx` `Glyph` | `IconFrame` |
| `measure/marks.tsx` `OutcomeMark` | `StateMark slot="outcome" wordSlot="outcome-word" data-outcome=… meaning="outcome-…" strong`, symbols `disc-tick` (pass), `square-cross` (fail), `ring-dashed` with `emphasis="quiet"` (not run), `diamond-outline` (other) |
| `measure/marks.tsx` `ValidationBadge` | `StateMark frame="badge" slot="validation" data-validated=…`, `ring-tick` (tone neutral) or `triangle-bar` (tone outline) |
| `improve/state-badge.tsx` `ProposalStateBadge` | `StateMark frame="status" slot="proposal-state" wordSlot="proposal-state-label" data-state=… meaning="proposal-…" title=…`, `ring-half` with `emphasis="attention"` (open), `disc-tick` (merged), `ring-slash` (dismissed), `square-cross` (refused) |
| `task/event-parts.tsx` `WhoBadge`, `inbox/answered.tsx` who badge | `StateMark frame="badge" slot="who-badge" data-person=…` (or inside the inbox's `who` line), `person` or `code`, tone as before |
| `improve/diff.tsx` `DiffText`, `diffLines` | `DiffText`, `diffLines` from `kit/diff.tsx` |
| `improve/select-field.tsx` | `SelectField slot="field-select"` |
| `numbers/select-field.tsx`, `factory/factory-picker.tsx` | `SelectField` |
| `tasks/fields.tsx` `SelectField`, `SearchField` | `SelectField basis="narrow"`, `SearchField data-filter="tasks" name=… inputRef=…` |
| `numbers/charts.tsx` `BarChart`, `StackChart`, `numbers/chart-layout.ts` | `BarChart`, `StackChart`, `kit/chart-layout.ts`. The slots become the kit's: `numbers-figure` → `chart-figure`, `numbers-chart` → `chart`, `numbers-chart-row` → `chart-row`, `numbers-chart-label` → `chart-label`, `numbers-chart-value` → `chart-value`, `numbers-chart-tick` → `chart-tick`, `numbers-chart-grid` → `chart-grid`, `numbers-chart-axis` → `chart-axis`, `numbers-bar` (`data-series="single"`) → `chart-bar` (`data-series="0"`), `numbers-legend` → `chart-legend`, `numbers-swatch` → `chart-swatch`, `numbers-chart-missing` → `chart-missing`, `numbers-hatch-*` → `chart-hatch-*` |
| `measure/cost-chart.tsx` drawing, `measure/chart-layout.ts` | `PointChart` with `axes={{ xTick: costTick, yTick: percent, yMax: 1 }}`, `xName`, `yName`, `tableNote` (the summary it says today); `data-point` and the slots `chart`, `chart-axes`, `chart-points`, `chart-point` keep their names. The omitted list and the table stay the view's. |
| Hand-made `details` (`task/bodies-work.tsx`, `factory/blueprint-list.tsx`, `factory/permissions.tsx`) | `Disclosure` with `slot` (`map-list`), `open`, `onToggle` |
| `improve/improve.css`, `numbers/numbers.css`, `factory/factory.css` | the `--ofs-diff-*`, `--ofs-chart-*`, `--ofs-diagram-*` tokens (old → new below); delete the file |
| An id, a path or a name inside a title | `Verbatim` (or `verbatim` on the title) |

The views' own tokens and the kit's tokens that replace them:

| Old (view CSS) | New (`components.css`) |
| --- | --- |
| `--improve-diff-add-bg`, `-add-ink` | `--ofs-diff-add-bg`, `--ofs-diff-add-ink` |
| `--improve-diff-remove-bg`, `-remove-ink` | `--ofs-diff-remove-bg` (now a band that differs from context in dark), `--ofs-diff-remove-ink` |
| `--improve-diff-meta-ink` | `--ofs-diff-meta-ink` (and the new `--ofs-diff-context-ink`) |
| `--numbers-bar`, `--numbers-completed` | `--ofs-chart-series-0` |
| `--numbers-failed`, `--numbers-failed-ground` | `--ofs-chart-series-1`, `--ofs-chart-series-1-ground` |
| `--numbers-cancelled`, `--numbers-cancelled-ground` | `--ofs-chart-series-2`, `--ofs-chart-series-2-ground` |
| `--numbers-axis`, `--numbers-grid` | `--ofs-chart-axis`, `--ofs-chart-grid` |
| `--numbers-label`, `--numbers-value` | `--ofs-chart-label`, `--ofs-chart-value` (ticks: `--ofs-chart-tick`) |
| `--factory-map-name-size`, `-line-size`, `-term-size`, `-count-size` | `--ofs-diagram-name-size`, `-line-size`, `-term-size`, `-count-size` |
| `--factory-map-box-radius`, `-label-radius` | `--ofs-diagram-box-radius`, `-label-radius` |
| `--factory-map-edge-width`, `-box-width`, `-busy-width`, `-selected-width`, `-focus-width` | `--ofs-diagram-edge-width`, `-box-width`, `-busy-width`, `-selected-width`, `-focus-width` |
| `--factory-side-width` | `--ofs-diagram-side-width` |
| `--factory-canvas-height`, `--factory-canvas-height-narrow` | `--ofs-diagram-height`, `--ofs-diagram-height-narrow` |
| `--factory-text-height` | `--ofs-text-block-height-short` |

## File layout, and building the other views in parallel

```
src/
  main.tsx              entry: applies the theme before the first paint, starts the feed
  app.tsx               the root: services, theme, header, the view of the route
  styles.css            Tailwind, the token files, the token-to-Tailwind mapping
  styles/tokens/        primitives.css, semantic.css, components.css      (by agreement)
  styles/themes/        terminal.css, soft.css                            (by agreement)
  styles/base.css       what every element inherits                       (by agreement)
  styles/charts.css     the charts' fills and strokes, from the chart tokens (by agreement)
  theme/themes.ts       the theme list and how one is chosen
  kit/                  the component kit                                 (by agreement)
  data/                 schemas.ts (zod, typed as the API's own types), api.ts, feed.ts,
                        services.tsx (useResource, useFeedState), themes.ts (/api/themes),
                        no-eval.ts (zod without compiled parsers; main.tsx imports it first)
  shell/                header.tsx, routes.ts (addresses and navigation), placeholders.tsx
  views/<view>/         one folder per view: overview/, kit/, and next tasks/, task/, inbox/,
                        factory/, numbers/, measure/, improve/
  views/shared/         domain pieces more than one view shows (gate card, retry command)
  testing/fakes.ts      a fake server and a fake feed, given through Services (nothing mocked)
```

To build a view, work in `src/views/<view>/` only. Each view already has its file,
`<view>-view.tsx`, which `app.tsx` shows for the view's addresses and gives the route (the id and
the query). Beside it go the view's parts, its tests, and `schema.ts`: the zod schema of the
view's response, typed as `z.ZodType<TheResponse>` from `../../../../src/ui/web/api-types.ts`, so
the compiler says when it drifts from the server. Nothing outside the folder needs to change.
The kit, the tokens, the themes, `format.ts`, `data/` and `views/shared/` change only by
agreement: a new component or token is proposed, added once, and shown on the kit page.

`src/ui/web/api-types.ts` belongs to the server; this package imports its types only and never
changes them. Formatting (`src/format.ts`) copies the words of `src/ui/web/format.ts`, which this
package cannot import.

## Data and shell

What a view uses instead of a copy of its own. Each is tested where it lives.

### Formatting (`src/format.ts`)

`money`, `benchUsd` and `benchCost` (a benchmark's cost to four decimals), `duration`, `msText`,
`tokens`, `pctText`, `byteSize`, `age` and `ageOrDash`, `stamp`, `timeOfDay`, `clock`,
`shortSha` (a dash for no hash) and `shaPrefix` (an empty hash stays empty), `actor`,
`costText`, `turnsWithNoCost`, `plural`, `NOT_REPORTED`. A value that was not reported is
`"not reported"` or a dash, never a zero.

### Schemas (`src/data/schemas.ts`)

`factoryRefSchema`, `costSchema`, `gateSchema` and `taskStatusSchema` are zod objects checked
against the API's types. A view composes them into its own `schema.ts`
(`z.object({ factory: factoryRefSchema, cost: costSchema, ... })`) or extends one
(`gateSchema.extend({ request: z.string(), ... })` is the inbox's gate).

### Reading the server (`src/data/services.tsx`)

- `useResource(path, schema, options?)`: loaded, then loaded again on new events of the feed.
  `options.filter` narrows the events that reload it: `{ taskId }`, `{ factoryId }`,
  `{ types: ["task.created", "gate."] }` (a type ending in `.` is every type that starts with
  it), or several at once (all must hold). An empty batch (a factory became readable) reloads
  every resource. `options.debounceMs` waits that long after the first event and reloads once
  for all the events of the wait. A change of the filter or the wait applies to the next events
  and does not reload by itself. `options.follow: false` loads once for its path and never
  again. With no options it reloads on every event, as before.
- `useOnDemand()` gives `json(path, schema)` and `text(path)` for requests a view makes when it
  chooses (a press, a further page). Both go through the page's services (tests use the fakes),
  and settle to `{ kind: "ready", data }` or `{ kind: "failed", message, status }`, never a
  rejection. `text` gives `{ text, totalSize, nextOffset }` from `X-Total-Size` and
  `X-Next-Offset`, each `null` when the header is absent or not digits.
- Every request refuses a path that is not on the page's own server (it must start with one `/`)
  before asking. `src/testing/fakes.ts` has `text(body, headers)` for plain-text answers.

Which events each view should reload on, as the current page did (`src/ui/web/views/`):

| View | Resource | Options |
| --- | --- | --- |
| Shell | `/api/inbox/count` | none (every event) |
| Overview | `/api/overview` | none |
| Tasks | `/api/tasks` | none |
| Task | `/api/task/<id>`, and the next page of `/events?after=` | `{ filter: { taskId } }` |
| Task | a raw event (`/event/<event-id>`), a long text | `useOnDemand()` on the press, as the current page did, or `{ follow: false }` |
| Inbox | `/api/inbox?answered=20` | none |
| Inbox | a further page of answered gates (`&offset=`) | `{ follow: false }` or `useOnDemand().json`: the current page loaded it once |
| Map | the blueprint, `/api/factory` and `/api/factory/<id>` | `{ follow: false }`: the current page drew it once and refreshed only the live layer |
| Map | `/api/factory/<id>/live`, and the open stage's `/live?stage=` | `{ filter: { factoryId }, debounceMs: 250 }` |
| Numbers | `/api/numbers?…` | none |
| Measure | `/api/measure?…` | none: a new score in any factory shows |
| Improve | `/api/improve?factory=` | `{ filter: { factoryId } }`, with the id of the factory the report is of (`data.factory.id` once known) |
| Improve | `/api/improve/proposal/<id>` | `{ follow: false }`: loaded once when opened |

### The shell (`src/app.tsx`, `src/shell/`)

- **Scrolling.** The page goes back to the top when the view changes, or the task or factory it
  is of; not when only the query changes (a run opened in Measure, a stage on the Map, a filter),
  and not when the address names an event. The focus moves to the view on every new address
  when nothing holds it, as before.
- **The document title.** `useDocumentTitle(title)` (`src/shell/title.tsx`) puts a view's own
  title in place of its name while the view is shown; the count of what needs a person and the
  product's name stay around it. `null`, or no call, keeps the name. Rendered without the page (a
  view's own test), it does nothing. As on the current page: the task page uses the task's id;
  the Map uses `"<factory name> · map"` once its factory is known.
- **The address in place** (`src/shell/routes.ts`). `replaceAddress(view, hash)` writes the
  view's query without a history entry and without a `hashchange` (Back leaves the view, the view
  stays as it is). It writes nothing when the address no longer names `view`, or names another
  task or factory than the one written: a write that comes late (after the data loaded, before
  the `hashchange` of the person's next click ran) can never take them back to the view they
  left, as the Map once did. Views must use it and never call `history.replaceState` themselves. `onAddressChange(listener)` calls back with the route of the address on every change
  from outside (a link, Back, Forward), even when the view's route did not change; a write by
  `replaceAddress` is not heard, so a field a person types in is never set again under them.
  `currentRoute()` is the route of the address as it is now. Tasks (`filters.ts`, `tasks-view.tsx`), Numbers, Improve
  (`address.ts`) and the Map (`factory-map.tsx`) each wrote their query with `replaceState` and
  two of them followed `hashchange` themselves; they use these instead.
