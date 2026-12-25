'use strict';

// Posts the Vercel preview URL on the pull request it belongs to (#569).
//
// Vercel's GitHub integration creates a deployment for every push and reports
// it through the Deployments API. This runs on `deployment_status`, so it never
// needs a Vercel token, and from the default branch, so a pull request cannot
// change what it does. The deployment's URL comes from Vercel; it is accepted
// only if it is an https link on a Vercel host, so a deployment created by
// anything else cannot put an arbitrary link in a comment.

const MARKER = '<!-- sci-preview-url -->';
const VERCEL_HOST = /^[a-z0-9][a-z0-9-]*(\.[a-z0-9][a-z0-9-]*)*\.vercel\.app$/i;

/** The preview URL if it is an https link on a Vercel host, else null. */
function safePreviewUrl(value) {
  if (typeof value !== 'string' || value.length > 300) return null;
  let url;
  try {
    url = new URL(value);
  } catch {
    return null;
  }
  if (url.protocol !== 'https:' || url.username || url.password || url.port)
    return null;
  if (!VERCEL_HOST.test(url.hostname)) return null;
  return url.origin + url.pathname.replace(/\/+$/, '');
}

/** Whether this deployment is a preview, not production. */
function isPreview(deployment) {
  const env = String(deployment?.environment ?? '');
  return /preview/i.test(env) && !/production/i.test(env);
}

/** What to say for a deployment status, or null when there is nothing to say. */
function describe(state, url, sha) {
  const short = sha.slice(0, 7);
  if (state === 'success') {
    if (!url) return null;
    return [
      MARKER,
      '### Preview deployment',
      '',
      `✅ Ready: **${url}**`,
      '',
      `Built from \`${short}\`. This comment updates on every push.`,
    ].join('\n');
  }
  if (state === 'failure' || state === 'error') {
    return [
      MARKER,
      '### Preview deployment',
      '',
      `❌ The preview for \`${short}\` failed to deploy. Open the Vercel check on this pull request for the build log.`,
    ].join('\n');
  }
  if (state === 'pending' || state === 'in_progress' || state === 'queued') {
    return [
      MARKER,
      '### Preview deployment',
      '',
      `⏳ Deploying \`${short}\`…`,
    ].join('\n');
  }
  return null;
}

module.exports = async function run({ github, context, core }) {
  const { deployment_status: status, deployment } = context.payload;
  if (!status || !deployment) return void core.info('Not a deployment status.');
  if (!isPreview(deployment)) return void core.info('Not a preview deployment.');

  const sha = String(deployment.sha ?? '');
  if (!/^[0-9a-f]{40}$/.test(sha)) return void core.warning('Unusable commit.');

  const url = safePreviewUrl(status.environment_url || status.target_url);
  if (status.state === 'success' && !url)
    return void core.warning('Deployment URL is not a Vercel preview; skipped.');

  const body = describe(status.state, url, sha);
  if (!body) return void core.info(`Nothing to say for state ${status.state}.`);

  const { data: pulls } =
    await github.rest.repos.listPullRequestsAssociatedWithCommit({
      ...context.repo,
      commit_sha: sha,
    });
  // Only an open pull request whose latest commit this is: a newer push posts
  // its own preview.
  const pr = pulls.find((p) => p.state === 'open' && p.head.sha === sha);
  if (!pr) return void core.info('No open pull request at this commit.');

  const comments = await github.paginate(github.rest.issues.listComments, {
    ...context.repo,
    issue_number: pr.number,
    per_page: 100,
  });
  // Only ever edit our own: anyone can paste the marker into a comment.
  const existing = comments.find(
    (c) => c.user?.login === 'github-actions[bot]' && c.body?.startsWith(MARKER),
  );
  if (existing) {
    if (existing.body === body) return void core.info('Comment is current.');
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
  core.info(`Preview comment posted on #${pr.number}.`);
};

module.exports.safePreviewUrl = safePreviewUrl;
module.exports.isPreview = isPreview;
module.exports.describe = describe;
module.exports.MARKER = MARKER;
