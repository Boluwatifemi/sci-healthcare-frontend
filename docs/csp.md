# Content-Security-Policy

What the policy is, how to move a deployment from watching it to enforcing it,
and how to read what it reports (#73, #147, #508).

## How it is built

| Piece                             | Job                                                                                                          |
| --------------------------------- | ------------------------------------------------------------------------------------------------------------ |
| `src/lib/csp.ts`                  | The policy, as a pure function of the build environment. Change an allowed origin here.                      |
| `next.config.ts`                  | Builds it once, with a placeholder for the nonce, and inlines it into the proxy. Sends the other headers.    |
| `src/proxy.ts`                    | Puts a fresh nonce in the policy for every request and sends it.                                             |
| `src/lib/trusted-types.ts`        | The Trusted Types policies: which script URLs may load, and the few constant strings Leaflet writes as HTML. |
| `src/lib/wallet-styles.ts`        | Gives the wallet kit's `<style>` element the page's nonce.                                                   |
| `src/app/api/csp-report/route.ts` | Collects violations and writes them to the server log.                                                       |

An inline script or `<style>` runs only if it carries the nonce of the response
it arrived in. Next adds it to its own scripts. There is no `'unsafe-inline'` or
`'unsafe-eval'` in a production build, with one exception: a build that sets
`NEXT_PUBLIC_WALLETCONNECT_PROJECT_ID` keeps `'unsafe-inline'` for **styles**,
because the WalletConnect modal writes `<style>` elements and offers no way to
give them a nonce. Scripts are never affected.

Development adds `'unsafe-eval'`, inline styles and `ws:` for hot reload and the
error overlay.

## Rolling it out

1. **Report only.** This is the default. The app sends
   `Content-Security-Policy-Report-Only`, blocks nothing, and reports what
   enforcing would have blocked. Deploy, then use the app as people do:
   connect each wallet you support, open the map, fund and claim a voucher,
   and cash out if an anchor is configured.
2. **Read the reports.** Search the server log for `[csp-violation]`. Each line
   is one distinct violation:

   ```
   [csp-violation] {"directive":"img-src","blocked":"https://example.test","page":"/vouchers/[id]","source":"","line":null,"disposition":"report"}
   ```

   - Something the app needs: add the origin in `src/lib/csp.ts`, with a test.
   - A browser extension or injected script: expected, and the reason for the
     policy. Extensions often show as `inline`, `eval`, or an origin the app
     has never heard of.

3. **Enforce.** When the only violations left are ones you want blocked, build
   with `CSP_ENFORCE=1` and redeploy. The header becomes
   `Content-Security-Policy`. Reports keep arriving, with
   `"disposition":"enforce"`.
4. **Going back** is the same step in reverse: unset `CSP_ENFORCE` and
   redeploy. Any non-empty value enforces, so remove the variable rather than
   setting it to `0`.

Both are build-time decisions, like every `NEXT_PUBLIC_*` value.

## What a report contains

A browser's report includes the full page URL, the referrer and sometimes a
sample of the source. Page URLs here hold voucher ids and clinic addresses, so
`src/lib/csp-report.ts` keeps only the fields shown above: the page as a route
pattern, the blocked resource as an origin, and a source file only when it is
the app's own build output. Nothing else is logged, and nothing is stored or
passed on.

The endpoint is public. It caps the size of a body and the number of reports in
it, and a server instance logs each distinct violation once.

## Checking a change

`tests/e2e/security-headers.spec.ts` walks the app, including the map, the
wallet picker and the voucher image, and fails on any violation. To try the
enforcing policy locally:

```bash
CSP_ENFORCE=1 npm run build && npm start
```
