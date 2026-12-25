'use strict';
// Webhook処理コア。GitHub APIクライアントを注入できる形にして単体テスト可能にする。
// 本番のAPI呼び出しは server.js 側の薄いfetchラッパーが担う。

const crypto = require('crypto');
const { checkBody, checkTitle, summarize } = require('./checker');
const { parseConfig, isExempt } = require('./config');

function verifySignature(secret, rawBody, signatureHeader) {
  if (!secret || !signatureHeader) return false;
  const expected = 'sha256=' + crypto.createHmac('sha256', secret).update(rawBody).digest('hex');
  const a = Buffer.from(expected);
  const b = Buffer.from(String(signatureHeader));
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

const PR_TEMPLATE_PATHS = [
  '.github/pull_request_template.md',
  '.github/PULL_REQUEST_TEMPLATE.md',
  'pull_request_template.md',
  'docs/pull_request_template.md',
];

// client: { getFile(owner, repo, path) -> string|null, createCheckRun(...), comment(...), addLabel(...) }
async function handlePullRequest(payload, client) {
  const pr = payload.pull_request;
  if (!pr) return { skipped: 'no pull_request' };
  const owner = payload.repository.owner.login;
  const repo = payload.repository.name;
  const labels = (pr.labels || []).map((l) => l.name);

  const configText = await client.getFile(owner, repo, '.github/template-guard.yml');
  const config = parseConfig(configText);
  const exempt = isExempt({ labels, author: pr.user && pr.user.login, config });
  if (exempt) return { skipped: `exempt:${exempt}` };

  let template = null;
  for (const p of PR_TEMPLATE_PATHS) {
    template = await client.getFile(owner, repo, p);
    if (template) break;
  }

  const result = checkBody({ body: pr.body, template, config });
  const title = result.pass ? 'TemplateGuard: template complete' : 'TemplateGuard: template incomplete';
  await client.createCheckRun({
    owner, repo,
    name: 'TemplateGuard',
    head_sha: pr.head.sha,
    status: 'completed',
    conclusion: result.pass ? 'success' : 'failure',
    output: { title, summary: summarize(result, 'Pull request') },
  });
  return { pass: result.pass, violations: result.violations };
}

async function handleIssue(payload, client) {
  const issue = payload.issue;
  if (!issue || issue.pull_request) return { skipped: 'not an issue' };
  const owner = payload.repository.owner.login;
  const repo = payload.repository.name;
  const labels = (issue.labels || []).map((l) => (typeof l === 'string' ? l : l.name));

  const configText = await client.getFile(owner, repo, '.github/template-guard.yml');
  const config = parseConfig(configText);
  const exempt = isExempt({ labels, author: issue.user && issue.user.login, config });
  if (exempt) return { skipped: `exempt:${exempt}` };

  // Issueテンプレートは複数あり得るため、本文の照合は「空でないこと＋既定タイトル＋
  // config.requiredSections（あれば）」に限定するのがv1の割り切り（SPEC参照）。
  const result = checkBody({ body: issue.body, template: null, config });
  const violations = result.violations.concat(checkTitle({ title: issue.title, config }));
  const pass = violations.length === 0;
  if (!pass) {
    await client.comment({
      owner, repo, number: issue.number,
      body: summarize({ pass, violations }, 'Issue') + '\n\nPlease update the description to follow the template.',
    });
    await client.addLabel({ owner, repo, number: issue.number, label: 'template-incomplete' });
  }
  return { pass, violations };
}

async function handleEvent(event, payload, client) {
  if (event === 'pull_request') {
    if (!['opened', 'edited', 'reopened', 'synchronize'].includes(payload.action)) return { skipped: `action:${payload.action}` };
    return handlePullRequest(payload, client);
  }
  if (event === 'issues') {
    if (!['opened', 'edited'].includes(payload.action)) return { skipped: `action:${payload.action}` };
    return handleIssue(payload, client);
  }
  return { skipped: `event:${event}` };
}

module.exports = { verifySignature, handleEvent, handlePullRequest, handleIssue, PR_TEMPLATE_PATHS };
