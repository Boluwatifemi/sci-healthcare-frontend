'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const run = require('./preview-comment.cjs');
const { safePreviewUrl, isPreview, describe, MARKER } = run;

const SHA = 'b'.repeat(40);

test('only an https Vercel host is accepted as a preview URL', () => {
  assert.equal(
    safePreviewUrl('https://sci-healthcare-git-feat-x.vercel.app/'),
    'https://sci-healthcare-git-feat-x.vercel.app',
  );
  assert.equal(
    safePreviewUrl('https://a.vercel.app/some/path/'),
    'https://a.vercel.app/some/path',
  );
  for (const bad of [
    undefined,
    null,
    '',
    42,
    'not a url',
    'http://a.vercel.app',
    'https://vercel.app.evil.example',
    'https://evil.example/a.vercel.app',
    'https://a.vercel.app.evil.example',
    'https://user:pw@a.vercel.app',
    'https://a.vercel.app:8443',
    'javascript:alert(1)',
    'https://' + 'a'.repeat(400) + '.vercel.app',
  ]) {
    assert.equal(safePreviewUrl(bad), null, String(bad));
  }
});

test('preview and production environments are told apart', () => {
  assert.equal(isPreview({ environment: 'Preview' }), true);
  assert.equal(isPreview({ environment: 'Preview – sci-healthcare' }), true);
  assert.equal(isPreview({ environment: 'Production' }), false);
  assert.equal(isPreview({ environment: 'production' }), false);
  assert.equal(isPreview({}), false);
  assert.equal(isPreview(null), false);
});

test('each state reads differently and success carries the link', () => {
  const ok = describe('success', 'https://a.vercel.app', SHA);
  assert.ok(ok.startsWith(MARKER));
  assert.ok(ok.includes('https://a.vercel.app'));
  assert.ok(ok.includes('bbbbbbb'));
  assert.ok(describe('failure', null, SHA).includes('failed'));
  assert.ok(describe('error', null, SHA).includes('failed'));
  assert.ok(describe('in_progress', null, SHA).includes('Deploying'));
  assert.equal(describe('inactive', null, SHA), null);
  assert.equal(describe('success', null, SHA), null);
});

function fake({ pulls, comments = [], payload }) {
  const written = [];
  const logs = [];
  const github = {
    paginate: async () => comments,
    rest: {
      repos: { listPullRequestsAssociatedWithCommit: async () => ({ data: pulls }) },
      issues: {
        listComments: () => {},
        createComment: async (a) => written.push({ kind: 'create', ...a }),
        updateComment: async (a) => written.push({ kind: 'update', ...a }),
      },
    },
  };
  const core = {
    info: (m) => logs.push(m),
    warning: (m) => logs.push(`warning: ${m}`),
  };
  const context = { repo: { owner: 'o', repo: 'r' }, payload };
  return { github, core, context, written, logs };
}

const READY = {
  deployment: { environment: 'Preview', sha: SHA },
  deployment_status: {
    state: 'success',
    environment_url: 'https://sci-git-feat.vercel.app',
  },
};
const OPEN_PR = [{ number: 12, state: 'open', head: { sha: SHA } }];

test('posts the preview link on the open pull request', async () => {
  const f = fake({ pulls: OPEN_PR, payload: READY });
  await run(f);
  assert.equal(f.written.length, 1);
  assert.equal(f.written[0].kind, 'create');
  assert.equal(f.written[0].issue_number, 12);
  assert.ok(f.written[0].body.includes('https://sci-git-feat.vercel.app'));
});

test('updates its own comment instead of adding another', async () => {
  const f = fake({
    pulls: OPEN_PR,
    comments: [
      { id: 5, user: { login: 'github-actions[bot]' }, body: `${MARKER}\nold` },
    ],
    payload: READY,
  });
  await run(f);
  assert.deepEqual(
    f.written.map((w) => [w.kind, w.comment_id]),
    [['update', 5]],
  );
});

test('does not touch a comment someone else wrote, even with the marker', async () => {
  const f = fake({
    pulls: OPEN_PR,
    comments: [{ id: 6, user: { login: 'mallory' }, body: `${MARKER}\nbait` }],
    payload: READY,
  });
  await run(f);
  assert.deepEqual(f.written.map((w) => w.kind), ['create']);
});

test('leaves a current comment alone', async () => {
  const body = describe('success', 'https://sci-git-feat.vercel.app', SHA);
  const f = fake({
    pulls: OPEN_PR,
    comments: [{ id: 7, user: { login: 'github-actions[bot]' }, body }],
    payload: READY,
  });
  await run(f);
  assert.deepEqual(f.written, []);
});

test('says so when the preview failed', async () => {
  const f = fake({
    pulls: OPEN_PR,
    payload: { ...READY, deployment_status: { state: 'failure' } },
  });
  await run(f);
  assert.ok(f.written[0].body.includes('failed'));
});

test('ignores production, other hosts, closed pull requests and stale commits', async () => {
  const cases = [
    { payload: { ...READY, deployment: { environment: 'Production', sha: SHA } }, pulls: OPEN_PR },
    {
      payload: {
        ...READY,
        deployment_status: { state: 'success', environment_url: 'https://evil.example' },
      },
      pulls: OPEN_PR,
    },
    { payload: READY, pulls: [{ number: 1, state: 'closed', head: { sha: SHA } }] },
    { payload: READY, pulls: [{ number: 1, state: 'open', head: { sha: 'c'.repeat(40) } }] },
    { payload: READY, pulls: [] },
    { payload: { deployment: { environment: 'Preview', sha: 'nope' }, deployment_status: READY.deployment_status }, pulls: OPEN_PR },
    { payload: {}, pulls: OPEN_PR },
  ];
  for (const c of cases) {
    const f = fake(c);
    await run(f);
    assert.deepEqual(f.written, [], JSON.stringify(c.payload).slice(0, 80));
  }
});
