# When something is missing

The app needs JavaScript for most of what it does, and loads parts of it on
demand. This page lists what happens when a script, a download or a browser
feature is not there (#511). The rule: the reader gets either the content or a
sentence about what happened, never a blank or a silently dead page.

Everything here is covered by `tests/e2e/progressive-enhancement.spec.ts`
unless the table says otherwise.

## Scripts and downloads

| What fails                              | What the reader sees                                                                                                                                             | Where                                                                   |
| --------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------- |
| JavaScript is off                       | The server's HTML: How it works, FAQ, Privacy and the introductions are readable, links work, and a banner says what cannot load. Data sections stay "Loading…". | `<noscript>` in `src/app/layout.tsx`                                    |
| A script the page needs to start        | The same HTML with a banner saying the buttons will not work and a reload link that needs no script.                                                             | `public/boot-check.js`, `#boot-fallback` in the layout                  |
| The browser cannot parse the app's code | The same banner.                                                                                                                                                 | As above (not tested: every engine in CI can parse it)                  |
| A page's code, after following a link   | "This page did not finish downloading" with a reload button; the header and footer stay.                                                                         | `src/app/error.tsx`                                                     |
| The map or the QR scanner               | Only that box is replaced; the rest of the page works.                                                                                                           | `src/components/WidgetBoundary.tsx`                                     |
| The wallet kit or the Stellar SDK       | A sentence asking to check the connection. Pressing the button again downloads it again.                                                                         | `ensureInit` in `src/lib/wallet.tsx`, `loadSdk` in `src/lib/stellar.ts` |

A failed download gets **Reload the page**, not **Try again**: React keeps the
failed import, so rendering again fails the same way without touching the
network. `isChunkLoadError` (`src/lib/chunk-error.ts`) tells the two apart.

## Browser features

| Missing                        | What happens                                                                                             |
| ------------------------------ | -------------------------------------------------------------------------------------------------------- |
| Web Crypto (old browser, http) | Funding and patient checks stop with the reason. There is no fallback: a weak reference would be unsafe. |
| `localStorage` (blocked)       | Pages work; preferences and saved patients are not kept.                                                 |
| `IntersectionObserver`         | The map loads at once instead of when scrolled to.                                                       |
| Clipboard                      | The copy button says it could not copy.                                                                  |
| Service worker, notifications  | No offline shell and no reminders; nothing else changes (not tested here).                               |
| `BarcodeDetector`              | The scanner falls back to a JavaScript decoder (not tested here).                                        |

## Adding something that loads on demand

- Wrap an optional widget in `WidgetBoundary`, so its failure stays in its box.
- If you cache the promise of an `import()`, clear it when it rejects. A
  remembered failure breaks the feature until the next reload.
- Show errors through `humaniseError`, which already words a failed download.
