'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { checkBody, requiredSectionsFromTemplate, checkTitle } = require('../src/checker');
const { parseConfig, isExempt } = require('../src/config');
const { verifySignature, handleEvent } = require('../src/handler');
const crypto = require('crypto');

const TEMPLATE_EN = `## Summary
<!-- What changed and why -->

## Test plan
- [ ] Unit tests pass
- [ ] Manual check done
`;

const TEMPLATE_JA = `## 概要
<!-- 変更内容と理由を書く -->

## テスト
<!-- 確認したことを書く -->
`;

test('template headings are extracted', () => {
  assert.deepEqual(requiredSectionsFromTemplate(TEMPLATE_EN), ['Summary', 'Test plan']);
  assert.deepEqual(requiredSectionsFromTemplate(TEMPLATE_JA), ['概要', 'テスト']);
});

test('complete body passes (EN)', () => {
  const body = `## Summary\nFixed the login timeout by raising the limit.\n\n## Test plan\n- [x] Unit tests pass\n- [ ] Manual check done\n`;
  const r = checkBody({ body, template: TEMPLATE_EN });
  assert.equal(r.pass, true);
});

test('missing section fails', () => {
  const body = `## Summary\nSomething changed.\n`;
  const r = checkBody({ body, template: TEMPLATE_EN });
  assert.equal(r.pass, false);
  assert.ok(r.violations.some((v) => v.type === 'missing_section' && v.section === 'Test plan'));
});

test('section with only HTML comment is empty', () => {
  const body = `## Summary\n<!-- What changed and why -->\n\n## Test plan\n- [x] Unit tests pass\n`;
  const r = checkBody({ body, template: TEMPLATE_EN });
  assert.ok(r.violations.some((v) => v.type === 'empty_section' && v.section === 'Summary'));
});

test('placeholder left fails', () => {
  const body = `## Summary\nTODO: write later\n\n## Test plan\n- [x] Unit tests pass\n`;
  const r = checkBody({ body, template: TEMPLATE_EN });
  assert.ok(r.violations.some((v) => v.type === 'placeholder_left'));
});

test('no checkbox checked fails when template has checkboxes', () => {
  const body = `## Summary\nReal summary text.\n\n## Test plan\n- [ ] Unit tests pass\n- [ ] Manual check done\n`;
  const r = checkBody({ body, template: TEMPLATE_EN });
  assert.ok(r.violations.some((v) => v.type === 'no_checkbox_checked'));
});

test('checkbox rule can be turned off', () => {
  const body = `## Summary\nReal summary text.\n\n## Test plan\n- [ ] Unit tests pass\n`;
  const r = checkBody({ body, template: TEMPLATE_EN, config: { checkboxes: 'off' } });
  assert.equal(r.pass, true);
});

test('complete body passes (JA)', () => {
  const body = `## 概要\nログインのタイムアウトを修正しました。\n\n## テスト\n単体テストを実行し、全て通過しました。\n`;
  const r = checkBody({ body, template: TEMPLATE_JA });
  assert.equal(r.pass, true);
});

test('JA placeholder fails', () => {
  const body = `## 概要\nここに書く\n\n## テスト\n確認しました。\n`;
  const r = checkBody({ body, template: TEMPLATE_JA });
  assert.ok(r.violations.some((v) => v.type === 'placeholder_left' && v.section === '概要'));
});

test('empty body fails; no template only checks emptiness', () => {
  assert.equal(checkBody({ body: '', template: TEMPLATE_EN }).pass, false);
  assert.equal(checkBody({ body: 'free text without headings', template: null }).pass, true);
});

test('config requiredSections overrides template; excludeSections works', () => {
  const body = `## Risk\nRollback is a revert.\n`;
  const r = checkBody({ body, template: TEMPLATE_EN, config: { requiredSections: ['Risk'] } });
  assert.equal(r.pass, true);
  const r2 = checkBody({ body: `## Summary\nx`, template: TEMPLATE_EN, config: { excludeSections: ['Test plan'] } });
  assert.equal(r2.pass, true);
});

test('default title check', () => {
  const v = checkTitle({ title: 'Updates', config: { defaultTitles: ['updates'] } });
  assert.equal(v.length, 1);
  assert.equal(checkTitle({ title: 'Fix login', config: { defaultTitles: ['updates'] } }).length, 0);
});

test('parseConfig parses lists, numbers and scalars', () => {
  const cfg = parseConfig(`requiredSections:\n  - Summary\n  - Risk\nminSectionLength: 5\ncheckboxes: off\nexemptLabels: [wip, draft]\n`);
  assert.deepEqual(cfg.requiredSections, ['Summary', 'Risk']);
  assert.equal(cfg.minSectionLength, 5);
  assert.equal(cfg.checkboxes, 'off');
  assert.deepEqual(cfg.exemptLabels, ['wip', 'draft']);
});

test('isExempt by label and by bot author', () => {
  assert.equal(isExempt({ labels: ['WIP'], author: 'a', config: { exemptLabels: ['wip'] } }), 'label');
  assert.equal(isExempt({ labels: [], author: 'dependabot[bot]', config: {} }), 'author');
  assert.equal(isExempt({ labels: [], author: 'human', config: {} }), null);
});

test('verifySignature accepts valid and rejects invalid', () => {
  const secret = 's3cret';
  const body = Buffer.from('{"a":1}');
  const sig = 'sha256=' + crypto.createHmac('sha256', secret).update(body).digest('hex');
  assert.equal(verifySignature(secret, body, sig), true);
  assert.equal(verifySignature(secret, body, 'sha256=deadbeef'), false);
});

// --- handler with fake client ---
function fakeClient(files) {
  const calls = { checks: [], comments: [], labels: [] };
  return {
    calls,
    async getFile(owner, repo, path) { return files[path] || null; },
    async createCheckRun(x) { calls.checks.push(x); return {}; },
    async comment(x) { calls.comments.push(x); return {}; },
    async addLabel(x) { calls.labels.push(x); return {}; },
  };
}

const repoPayload = {
  repository: { name: 'demo', owner: { login: 'dotslab' } },
  installation: { id: 1 },
};

test('handler: PR with complete body creates success check run', async () => {
  const client = fakeClient({ '.github/pull_request_template.md': TEMPLATE_EN });
  const payload = Object.assign({}, repoPayload, {
    action: 'opened',
    pull_request: {
      body: `## Summary\nDid a thing properly.\n\n## Test plan\n- [x] Unit tests pass\n`,
      labels: [], user: { login: 'dev' }, head: { sha: 'abc123' },
    },
  });
  const r = await handleEvent('pull_request', payload, client);
  assert.equal(r.pass, true);
  assert.equal(client.calls.checks.length, 1);
  assert.equal(client.calls.checks[0].conclusion, 'success');
});

test('handler: PR with missing section creates failure check run', async () => {
  const client = fakeClient({ '.github/pull_request_template.md': TEMPLATE_EN });
  const payload = Object.assign({}, repoPayload, {
    action: 'opened',
    pull_request: { body: `## Summary\nOnly summary.\n`, labels: [], user: { login: 'dev' }, head: { sha: 'abc123' } },
  });
  const r = await handleEvent('pull_request', payload, client);
  assert.equal(r.pass, false);
  assert.equal(client.calls.checks[0].conclusion, 'failure');
});

test('handler: dependabot PR is skipped', async () => {
  const client = fakeClient({ '.github/pull_request_template.md': TEMPLATE_EN });
  const payload = Object.assign({}, repoPayload, {
    action: 'opened',
    pull_request: { body: '', labels: [], user: { login: 'dependabot[bot]' }, head: { sha: 'x' } },
  });
  const r = await handleEvent('pull_request', payload, client);
  assert.match(r.skipped, /exempt/);
  assert.equal(client.calls.checks.length, 0);
});

test('handler: empty issue gets comment and label', async () => {
  const client = fakeClient({});
  const payload = Object.assign({}, repoPayload, {
    action: 'opened',
    issue: { body: '', title: 'Bug', number: 7, labels: [], user: { login: 'reporter' } },
  });
  const r = await handleEvent('issues', payload, client);
  assert.equal(r.pass, false);
  assert.equal(client.calls.comments.length, 1);
  assert.equal(client.calls.labels.length, 1);
});
