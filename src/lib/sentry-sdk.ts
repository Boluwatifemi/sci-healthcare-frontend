/**
 * The parts of Sentry this app uses, as the module `sentry.ts` downloads.
 *
 * Importing '@sentry/browser' itself on demand ships all of it, session
 * replay and the feedback widget included, because the bundler cannot tell
 * which exports are needed. Naming them here lets it drop the rest.
 */
export { captureException, init } from '@sentry/browser';
