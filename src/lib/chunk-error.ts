/**
 * Failed code downloads (#511).
 *
 * The app loads the wallet kit, the Stellar SDK, the map and the scanner on
 * demand. When one of those files cannot be fetched — a dropped connection,
 * or a deploy that replaced it while the tab was open — the bundler throws an
 * error naming a file, which tells the reader nothing. Recognising it lets
 * the screen say what happened and offer the one thing that fixes it: a
 * reload. Trying again without one cannot work, because React and the
 * bundler both remember the failed download.
 */
const CHUNK_ERROR =
  /loading (css )?chunk .* failed|failed to load chunk|dynamically imported module|importing a module script failed/i;

export function isChunkLoadError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const { name, message } = err as { name?: unknown; message?: unknown };
  return (
    name === 'ChunkLoadError' ||
    (typeof message === 'string' && CHUNK_ERROR.test(message))
  );
}
