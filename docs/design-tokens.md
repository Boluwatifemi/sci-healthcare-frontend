# Design tokens and component usage

The values the UI is built from, and which shared component to reach for. For
how each component looks in every state, run Storybook (`npm run storybook`);
for which components have stories, see
[storybook-coverage.md](storybook-coverage.md).

The short version:

- **Colours are our own tokens**, defined once in
  [`src/app/globals.css`](../src/app/globals.css). Never write a raw hex value in
  a component.
- **Spacing, type and radii are Tailwind's default scales.** We use a small part
  of each, listed below. Stay inside it.
- **Use a component from [`ui.tsx`](../src/components/ui.tsx) before styling your
  own.**

## Colour

Each token has a light and a dark value. The dark one applies under
`data-theme="dark"`, so a component that uses tokens needs no `dark:` classes.

| Token                | Light     | Dark      | Use it for                                         |
| -------------------- | --------- | --------- | -------------------------------------------------- |
| `--color-ink`        | `#0d1b2a` | `#e8eef4` | Body text, headings, values                        |
| `--color-ink-soft`   | `#48566b` | `#9aa7b8` | Labels, hints, secondary text                      |
| `--color-line`       | `#e2e6ec` | `#2a3441` | Borders and dividers; decoration only, never text  |
| `--color-surface`    | `#ffffff` | `#141c26` | Cards, inputs, dialogs                             |
| `--color-canvas`     | `#f6f8fa` | `#0d1319` | Page background, hover fills, insets               |
| `--color-brand`      | `#0f766e` | `#2dd4bf` | The main action, links, selected state, focus ring |
| `--color-brand-text` | `#ffffff` | `#020617` | Text on a `--color-brand` fill                     |
| `--color-brand-soft` | `#ccfbf1` | `#134e4a` | Quiet brand fill: step numbers, selected rows      |
| `--color-accent`     | `#b45309` | `#fbbf24` | Caution. Defined, not used by a component yet      |
| `--color-danger`     | `#b91c1c` | `#f87171` | Destructive actions, inline errors                 |
| `--color-ok`         | `#15803d` | `#4ade80` | Healthy or passing state                           |

Use them through Tailwind's arbitrary-value syntax, as the rest of the code does:

```tsx
<p className="text-[var(--color-ink-soft)]">Funded yesterday</p>
```

Printing overrides `ink`, `ink-soft`, `line`, `surface` and `canvas` with light
values, so token-based pages print as dark text on white in either theme.

### Contrast

WCAG AA asks for 4.5:1 for normal text.

| Text on background      | Light | Dark |
| ----------------------- | ----: | ---: |
| `ink` on `surface`      |  17.4 | 14.7 |
| `ink-soft` on `surface` |   7.5 |  7.0 |
| `ink-soft` on `canvas`  |   7.0 |  7.6 |
| `brand-text` on `brand` |   5.5 | 10.8 |
| `brand` on `surface`    |   5.5 |  9.2 |
| `brand` on `brand-soft` |   4.9 |  5.1 |
| `danger` on `surface`   |   6.5 |  6.2 |
| `ok` on `surface`       |   5.0 |  9.9 |
| `accent` on `surface`   |   5.0 | 10.3 |

**On a brand fill, use `--color-brand-text`, not `text-white`.** The dark brand
is a light teal, so white text on it is hard to read.

### Status and alert colours

`StatusBadge` and `Alert` are the exception to the token rule. They use Tailwind's
pastel palette (`bg-emerald-50 text-emerald-700` and so on) and deliberately stay
light in both themes, which keeps dark text on a pale fill. When you need one of
these meanings, use the component instead of copying its classes.

| Meaning             | Palette | Component                             |
| ------------------- | ------- | ------------------------------------- |
| Success, settled    | emerald | `Alert kind="success"`, `StatusBadge` |
| Information, funded | blue    | `Alert kind="info"`, `StatusBadge`    |
| Waiting, claimed    | amber   | `StatusBadge`                         |
| Attested            | violet  | `StatusBadge`                         |
| Error, disputed     | red     | `Alert`, `StatusBadge`                |
| Closed, refunded    | slate   | `StatusBadge`                         |

Never let colour carry the meaning alone: pair it with a word or an icon.

## Spacing

Tailwind's default scale, where 1 unit is 0.25rem (4px).

| Where                                      | Classes                                                 |
| ------------------------------------------ | ------------------------------------------------------- |
| Between sections of a page                 | `space-y-8`, or `space-y-6` on denser pages             |
| Between blocks in a section, between cards | `space-y-3`, `gap-3`                                    |
| Between controls in a row                  | `gap-2`                                                 |
| Label to its control                       | `mt-1`                                                  |
| Card padding                               | `p-4` for lists and filters, `p-5` for forms and detail |
| Buttons                                    | `px-4 py-2`; small ones `px-3 py-1.5 text-xs`           |
| Inputs                                     | `px-3 py-2`                                             |
| Pills                                      | `px-2.5 py-0.5`                                         |

- **Use logical sides**: `ms-`/`me-`, `ps-`/`pe-`, `text-start`/`text-end`. Plain
  `ml-` or `text-left` breaks right-to-left languages.
- **Touch targets are at least 44px on phones**: add `max-sm:min-h-11` to any
  clickable control you build yourself. `Button` already has it.
- The page column is `max-w-6xl`, set in the layout. Long text reads better at
  `max-w-3xl`.

## Type

System fonts, with no web font to download. Sizes are Tailwind's defaults.

| Class                                  | Size  | Use it for                                |
| -------------------------------------- | ----- | ----------------------------------------- |
| `text-xs`                              | 12px  | Labels, hints, badges, metadata           |
| `text-sm`                              | 14px  | Default for body text, buttons and inputs |
| `text-base`                            | 16px  | Dialog titles, sub-headings               |
| `text-lg font-semibold`                | 18px  | Section headings (`h2`)                   |
| `text-xl font-semibold tracking-tight` | 20px  | Page titles (`h1`)                        |
| `text-2xl font-bold`                   | 24px  | Headline figures                          |
| `text-3xl` and up                      | 30px+ | Static pages such as `/privacy`           |

- Field labels are `text-xs tracking-wide uppercase` in `ink-soft`. `Field` does
  this for you.
- Put `mono` (our class, not Tailwind's `font-mono`) on addresses, hashes, voucher
  numbers and codes. It also keeps them left-to-right on a right-to-left page.
- Add `tabular-nums` to figures that update or line up in a column.

## Radii and shadows

| Class          | Radius | Use it for                          |
| -------------- | ------ | ----------------------------------- |
| `rounded`      | 4px    | Inline code, small marks            |
| `rounded-md`   | 6px    | Icon buttons                        |
| `rounded-lg`   | 8px    | Buttons, inputs, alerts             |
| `rounded-xl`   | 12px   | Cards, dialogs, empty states        |
| `rounded-2xl`  | 16px   | Page-level panels                   |
| `rounded-full` | pill   | Badges, filter chips, progress bars |

Surfaces are separated by a `--color-line` border, not a shadow. Shadows are only
for things that float: `shadow-lg` on tooltips, `shadow-xl` on dialogs.

## Focus and motion

Both are handled globally in `globals.css`; the job is not to undo them.

- `:focus-visible` draws a 2px brand outline. Do not add `outline-none` unless the
  element only takes focus from a script, as a dialog does.
- `prefers-reduced-motion` shortens every animation and transition. Never make a
  state change depend on an animation finishing.

## Components

All from [`src/components/ui.tsx`](../src/components/ui.tsx).

| Component            | Use it for                                                                                                                 | Avoid                                                          |
| -------------------- | -------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------- |
| `Button`             | Any action. `primary`: the one main action of a view. `ghost`: everything else. `danger`: the step that destroys something | Two primaries side by side; navigation, which should be a link |
| `Card`               | A bordered group. Set the padding yourself                                                                                 | A card inside a card                                           |
| `Alert`              | The outcome of an action, or a problem with the page. `error` interrupts screen readers; `info` and `success` wait         | Permanent help text                                            |
| `Empty`              | A list with nothing in it. Say what to do next, with an `action` if you can                                                | Loading: use `Skeleton`                                        |
| `StatusBadge`        | A voucher's status, always                                                                                                 | Any other label                                                |
| `Field`              | A read-only label and value                                                                                                | Form inputs: use a real `<label>`                              |
| `Modal`              | Confirming something irreversible, or a short task. Pass a stable `onClose` (`useCallback`)                                | Content people need to compare with the page                   |
| `Tooltip`, `InfoTip` | A short hint that is nice to have                                                                                          | Anything needed to finish the task                             |
| `ExplorerLink`       | Links to a block explorer. Opens a new tab                                                                                 | Links inside the app                                           |

A typical panel:

```tsx
<Card className="space-y-3 p-5">
  <h2 className="text-lg font-semibold">{t('example.title')}</h2>
  <p className="text-sm text-[var(--color-ink-soft)]">{t('example.hint')}</p>
  {error && <Alert>{error}</Alert>}
  <div className="flex flex-wrap gap-2">
    <Button onClick={save}>{t('example.save')}</Button>
    <Button variant="ghost" onClick={cancel}>
      {t('example.cancel')}
    </Button>
  </div>
</Card>
```

Inputs have no shared component yet. Copy this one so they match:

```tsx
<input className="w-full rounded-lg border border-[var(--color-line)] bg-[var(--color-surface)] px-3 py-2 text-sm" />
```

## Known gaps

Existing code that does not follow this page. Please do not copy it.

- **Tooltip text is unreadable in dark mode.** It is `text-white` on `--color-ink`,
  which turns near-white: 1.2:1. It should use `--color-surface` for the text.
- **`Button variant="danger"` is below AA in dark mode**: white on the light-red
  `--color-danger` is 2.8:1.
- Some panels use `bg-white` or `bg-white/70` instead of `--color-surface`, so they
  stay light in dark mode.

## Changing a token

1. Edit both the light and dark values in `globals.css`, and the print override if
   the token has one.
2. Update the colour table here. `src/app/design-tokens.test.ts` fails if the two
   disagree.
3. Check the pairs in the contrast table in both themes.
4. Run `npm run test:visual`; a token change moves many snapshots at once.

Prefer an existing token over a new one. Add one only when a new _meaning_
appears, not a new shade.
