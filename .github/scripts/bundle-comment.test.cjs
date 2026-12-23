const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const run = require('./bundle-comment.cjs');

const SHA = 'a'.repeat(40);
const REPORT = { total: 2048, routes: { '/': 1024 }, modules: { next: 2048 } };

function reports(files) {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'bundle-'));
  for (const [name, value] of Object.entries(files))
    fs.writeFileSync(
      path.join(directory, name),
      typeof value === 'string' ? value : JSON.stringify(value),
    );
  return directory;
}

/** Runs the script against a fake GitHub and returns what it wrote. */
async function post({ files, comments = [], prSha = SHA, headRepository }) {
  const written = [];
  const github = {
    paginate: async () => comments,
    rest: {
      pulls: {
        list: async ({ head }) => {
          assert.equal(head, 'dev:feature');
          return { data: [{ number: 7, head: { sha: prSha } }] };
        },
      },
      issues: {
        listComments: () => {},
        createComment: async (args) => written.push({ kind: 'create', ...args }),
        updateComment: async (args) => written.push({ kind: 'update', ...args }),
      },
    },
  };
  const context = {
    repo: { owner: 'o', repo: 'r' },
    payload: {
      workflow_run: {
        head_sha: SHA,
        head_branch: 'feature',
        head_repository:
          headRepository === undefined
            ? { owner: { login: 'dev' } }
            : headRepository,
      },
    },
  };
  const core = { info() {}, warning() {} };
  await run({ github, context, core, directory: reports(files) });
  return written;
}

test('posts a comparison on the pull request', async () => {
  const [comment, ...rest] = await post({
    files: { 'head.json': { ...REPORT, total: 3072 }, 'base.json': REPORT },
  });
  assert.equal(rest.length, 0);
  assert.equal(comment.kind, 'create');
  assert.equal(comment.issue_number, 7);
  assert.match(comment.body, /\+1\.0 KiB/);
});

test('updates its own comment and nobody else’s', async () => {
  const body = '<!-- sci-bundle-report -->\nold';
  const written = await post({
    files: { 'head.json': REPORT, 'base.json': REPORT },
    comments: [
      { id: 1, user: { login: 'mallory' }, body },
      { id: 2, user: { login: 'github-actions[bot]' }, body },
    ],
  });
  assert.deepEqual(written.map((c) => [c.kind, c.comment_id]), [['update', 2]]);
});

test('says so when the target branch was not measured', async () => {
  const [comment] = await post({ files: { 'head.json': REPORT } });
  assert.match(comment.body, /could not be measured/);
});

test('posts nothing without a usable report or a matching pull request', async () => {
  for (const options of [
    { files: {} },
    { files: { 'head.json': 'not json' } },
    { files: { 'head.json': { total: 'lots' } } },
    { files: { 'head.json': REPORT }, prSha: 'b'.repeat(40) },
    { files: { 'head.json': REPORT }, headRepository: null },
  ])
    assert.deepEqual(await post(options), []);
});

test('drops names that could carry markup into the comment', async () => {
  const [comment] = await post({
    files: {
      'head.json': {
        ...REPORT,
        modules: {
          'ok/file.ts': 5000,
          '`@everyone`': 6000,
          '<img src=x>': 7000,
          'a | b': 8000,
          'x\n# heading': 9000,
        },
      },
    },
  });
  assert.match(comment.body, /ok\/file\.ts/);
  assert.doesNotMatch(comment.body, /@everyone|<img|a \| b|# heading/);
});
