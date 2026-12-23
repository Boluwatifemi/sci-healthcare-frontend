// Posts the bundle report on a pull request (#512).
//
// Runs from the default branch with a token that can write comments, on two
// JSON files a pull request's CI produced. Those files are untrusted: they are
// size-limited, validated by `parseReport` and turned into text here, so a pull
// request chooses numbers and file names at most, never the comment's markup.
// The pull request is looked up from the commit CI ran on, not from the files.

const fs = require('node:fs');
const path = require('node:path');

const MARKER = '<!-- sci-bundle-report -->';
const MAX_FILE_BYTES = 1024 * 1024;

/**
 * One side of the comparison, or null when it is missing or unusable.
 *
 * The file is opened once (refusing symlinks) and checked and read through
 * that same descriptor, so it cannot be swapped between the check and the
 * read. At most MAX_FILE_BYTES + 1 bytes are read, whatever the file claims.
 */
function readReport(directory, name, parseReport) {
  const file = path.join(directory, name);
  let fd;
  try {
    fd = fs.openSync(file, fs.constants.O_RDONLY | fs.constants.O_NOFOLLOW);
  } catch {
    return null; // Missing, or a symlink.
  }
  try {
    const stat = fs.fstatSync(fd);
    if (!stat.isFile() || stat.size > MAX_FILE_BYTES) return null;
    const buffer = Buffer.alloc(MAX_FILE_BYTES + 1);
    let length = 0;
    let read;
    while (
      length < buffer.length &&
      (read = fs.readSync(fd, buffer, length, buffer.length - length, null)) > 0
    ) {
      length += read;
    }
    if (length > MAX_FILE_BYTES) return null; // Grew after the check.
    return parseReport(buffer.toString('utf8', 0, length));
  } finally {
    fs.closeSync(fd);
  }
}

/**
 * The open pull request whose latest commit this run measured. Null when the
 * branch has moved on; the newer run posts its own report.
 */
async function findPullRequest({ github, context }) {
  const run = context.payload.workflow_run;
  if (!run.head_repository) return null; // The fork was deleted.
  const { data } = await github.rest.pulls.list({
    ...context.repo,
    state: 'open',
    head: `${run.head_repository.owner.login}:${run.head_branch}`,
  });
  return data.find((pr) => pr.head.sha === run.head_sha) ?? null;
}

module.exports = async function run({ github, context, core, directory }) {
  const { parseReport, renderReport } = await import(
    '../../scripts/bundle-report.mjs'
  );
  const head = readReport(directory, 'head.json', parseReport);
  if (!head) return void core.warning('No usable bundle report; nothing posted.');

  const pr = await findPullRequest({ github, context });
  if (!pr) return void core.info('No open pull request at this commit.');

  const base = readReport(directory, 'base.json', parseReport);
  const body = `${MARKER}\n${renderReport(head, base)}`;
  const comments = await github.paginate(github.rest.issues.listComments, {
    ...context.repo,
    issue_number: pr.number,
    per_page: 100,
  });
  // Only ever edit our own: anyone can paste the marker into a comment.
  const existing = comments.find(
    (comment) =>
      comment.user?.login === 'github-actions[bot]' &&
      comment.body?.startsWith(MARKER),
  );
  if (existing) {
    await github.rest.issues.updateComment({
      ...context.repo,
      comment_id: existing.id,
      body,
    });
  } else {
    await github.rest.issues.createComment({
      ...context.repo,
      issue_number: pr.number,
      body,
    });
  }
  core.info(`Bundle report posted on #${pr.number}.`);
};
