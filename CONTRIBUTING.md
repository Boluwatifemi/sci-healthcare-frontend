# Contributing to SCI Healthcare Frontend

The web app for funders, clinics and attesters. Next.js 16, React 19,
Tailwind 4, TypeScript.

By taking part you agree to the [Code of Conduct](CODE_OF_CONDUCT.md).

## Setup

Use Node 22 (`nvm use` reads `.nvmrc`). Its bundled npm 10 is what CI runs;
a lockfile written by npm 11 drops entries npm 10 requires and fails `npm ci`.

```bash
npm install
cp .env.example .env.local   # fill in contract ids and API url
npm run dev
```

You also need the backend running on `http://localhost:8080` and contract ids
from a deployment. See `sci-healthcare-contracts/README.md`. For the whole
stack — backend, contract ids and `.env.local` — follow
[`docs/running-locally.md`](docs/running-locally.md).

```bash
npm run typecheck
npm run build
```

`npm run build` is a production build, so it checks the required
`NEXT_PUBLIC_*` values first and stops with an itemised message when one is
missing (see `next.config.ts`, #76). Fill in `.env.local` before building —
`next dev` and Storybook are not affected by that check.

## Architecture

The map lives in [`docs/architecture.md`](docs/architecture.md). It covers the
layers of the app — pages, providers, hooks, the API client, the contract
wrappers, the wallet and the offline shell — and ends with the behaviours that
surprise people reading the code for the first time. Read it before changing
anything that crosses a layer: the SWR cache keys, the write path and the
service worker's rules are all written down there.

Two sentences it makes concrete, and that the rest of this file depends on:
**reads go to the indexer over HTTP, and writes go from the browser straight
to Soroban RPC.** Optional testnet fee sponsorship adds a sign-only backend
round trip before browser submission; see [the sponsor contract](docs/sponsored-fees.md).
The sponsor never receives a wallet key and must not submit transactions.

## Non-negotiables

- **Non-custodial, always.** The app must never hold, request, or transmit a
  secret key or seed phrase. Signing happens in the user's wallet. A PR that
  introduces key handling will be rejected.
- **Nothing identifying leaves the browser.** The patient identifier and HMAC key
  are used locally to derive `beneficiaryRef` and must never be sent to the API,
  logged, or put in a URL. The same holds for analytics: pageviews use
  normalized routes and funnel events carry names only — never addresses,
  references, amounts or voucher ids (see `src/lib/analytics.ts`). Error
  reports go through the `beforeSend` scrubber in
  `src/lib/error-reporting.ts`, which redacts the same material; keep replay
  and tracing off.
- **`NEXT_PUBLIC_*` is inlined at build time.** Setting these only in a host's
  runtime environment produces a build still pointing at localhost. If you add
  one, document it in `.env.example` and the README.
- **i128 amounts are strings or BigInt, never `Number`.** Use the helpers in
  `src/lib/amounts.ts`.
- **Simulate before asking for a signature.** Users should never be prompted to
  approve a transaction already known to fail. `invokeContract` does this; keep
  it that way.
- **Show contract errors in plain language.** Add new codes to
  `src/lib/errors.ts` rather than surfacing raw host errors.

## UI conventions

- Colours, spacing, type and radii, and when to use each shared component, are in
  [`docs/design-tokens.md`](docs/design-tokens.md). Use a token, never a raw hex value.
- Only offer an action the contract will currently accept. `VoucherRow` filters
  actions against voucher state — extend that rather than adding a button that
  fails on click.
- Prefer explaining the mechanism over reassuring the user. "Dispute window
  closes in 3h — settles after that" beats "Processing".

## Forking, Codespaces and pushing

Only maintainers can push to this repository, and `main` takes changes through
pull requests only. If `git push` answers `403` or `Permission denied`, the
push is going to `Godgift-care/sci-healthcare-frontend` instead of your fork.

1. Fork the repository, then clone **your fork**
   (`gh repo fork Godgift-care/sci-healthcare-frontend --clone` does both).
2. Create a branch, commit, and `git push -u origin <branch>`.
3. Open a pull request against `main`.

**GitHub Codespaces.** The repository has a [dev container](.devcontainer/), so
a codespace starts with the toolchain CI uses and the dependencies installed.
Create it from your fork (**Code → Codespaces** on your fork's page) and
`git push` works as usual. A codespace created from this repository without
write access cannot push here; GitHub offers to fork it for you on the first
push, or run `gh repo fork --remote` and push to the new `origin`.

A codespace cannot push changes to `.github/workflows/`: its token has no
workflow permission. Make those changes from a local clone.

**The API URL in a codespace.** The dev container runs
`node scripts/codespace-env.mjs` after `npm ci`, which writes `.env.local`
with `NEXT_PUBLIC_API_URL` pointing at the deployed testnet API
(`https://sci-healthcare-api.onrender.com`). That address is reachable from
your browser, unlike the container's `localhost:8080`, and the CSP follows the
same variable, so no other change is needed. Restart `npm run dev` after the
script runs, since Next reads `.env.local` once at start-up.

To use a backend running in _another_ codespace instead, forward its port
publicly (**Ports** tab → the 8080 port → _Public_) and run:

```bash
SCI_BACKEND_CODESPACE=<that-codespace-name> node scripts/codespace-env.mjs --force
```

which writes `https://<that-codespace-name>-8080.app.github.dev`. Any other
absolute URL works too: `SCI_API_URL=https://api.example.com node
scripts/codespace-env.mjs --force`. A value you set by hand is left alone on
later runs unless it is still `localhost`.

Never commit a `.env` file, and never commit files you did not write. If
`git status` shows changes you do not recognise (an `init` file, edited
`package.json` scripts, a changed `.gitignore`, config files with one very long
line), stop and check your machine before pushing: see
[Security scan](#security-scan).

## Commits and PRs

```
feat(web): add provider search to the clinic directory
fix(wallet): restore session after the kit rotates its storage key
```

- `npm run typecheck` and `npm run build` must pass.
- `npm run format:check` must pass; `npm run format` fixes it. Prettier also
  sorts Tailwind classes. One commit in the history only reformats the tree
  and is listed in `.git-blame-ignore-revs`: run
  `git config blame.ignoreRevsFile .git-blame-ignore-revs` once so `git blame`
  skips it.

Git hooks. `npm install` installs a pre-commit hook (`.husky/pre-commit`) that
runs ESLint and Prettier on the staged files only — through lint-staged, so a
commit touching two files does not lint the repository — and stages the fixes.
A typical commit takes a few seconds. `git commit --no-verify` skips it once;
CI runs the same checks, so skipping only moves the wait later. The installer
does nothing in CI and honours `HUSKY=0`, so a dependency install never
depends on the hook.

- Screenshots for any visible change, light background at minimum.
- Visual snapshots cover the six routes at desktop and 390px widths
  (`npm run test:visual`, mocked API, frozen clock). After an intentional UI
  change, run `npm run test:visual:update` and commit the new snapshots.
- End-to-end tests drive the fund, claim, attest, dispute and refund flows
  (`npm run test:e2e`, mock wallet and RPC, no testnet needed).
- No new dependency without saying in the PR why it is needed.
- The **bundle report** comment on your pull request shows how much JavaScript
  it adds and which package or file it comes from. `npm run bundle:budget` is
  the check that fails when a page grows too much; the report tells you why. To
  see it locally: `npm run bundle:analyze`, then
  `npm run bundle:report -- collect head.json` and
  `npm run bundle:report -- render head.json`.
  The comment opens with a warning when the bundle grows by 10 KiB or 5% or
  more; if the growth is intended, say why in the pull request. The limits are
  `BUNDLE_WARN_KIB` and `BUNDLE_WARN_PERCENT` in `.github/workflows/bundle-comment.yml`.

## How pull requests are merged

A bot merges pull requests automatically (squash) as soon as every CI check on the latest commit has passed, provided the pull request:

- is not a draft and has no `do-not-merge` label,
- links the issue you were assigned on Drips Wave, with a line such as `Closes #123` in the description (Wave points are awarded when that issue is closed as completed, which the bot does on merge),
- has no merge conflicts and is up to date with `main` (the bot comments if it is behind),
- passes the security scan (the `security-scan` status, see below),
- and, if it changes anything under `.github/` (CI workflows and repository automation), has been approved by a maintainer. The bot comments with the files that need approval.

So open your pull request as a draft until it is ready, and keep CI green. To stop an automatic merge, add the `do-not-merge` label or convert the pull request back to a draft.

### Security scan

Every pull request is scanned for malicious changes before it can be merged. The scan runs from `main`, reads your changes as data and never runs them. It reports on the pull request as the `security-scan` status and, if anything needs attention, in a comment listing each finding.

- **block** findings are never merged automatically. Examples are executables and unexpected binaries, hidden or bidirectional Unicode characters (Trojan Source), crypto miners, reverse shells, piping a download into a shell, reading credential files, dependencies from git URLs, tarballs or paths outside the repository, look-alike (typosquatted) package names, packages that do not exist on npm, lockfile entries from another registry or without an integrity hash, crates from outside crates.io, and packages listed as malware in the OSV database.
- **review** findings are common in legitimate work but also how malware gets in. Examples are new dependencies that are recent or rarely used, changed npm scripts, `eval` and spawned processes, encoded or minified code, new network hosts or Stellar addresses, shell scripts, and security-sensitive files. A maintainer reads the change and adds the `security-reviewed` label, after which it merges as usual. A new push removes the label, so the latest commit is always the one reviewed.

If a finding is a false positive, say so on the pull request; please do not try to reword code to get past the scan.

## Wave program

Issues carry `trivial` (100), `medium` (150) or `high` (200) complexity labels.
Read the [Wave rules](https://docs.drips.network/wave/terms-and-rules/); untested
or unreviewed LLM output is explicitly disallowed.
