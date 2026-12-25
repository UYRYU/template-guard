'use strict';
// 本番サーバ（Node標準ライブラリのみ）
// 環境変数: GITHUB_APP_ID / GITHUB_PRIVATE_KEY（改行は \n でも可）/ WEBHOOK_SECRET / PORT
// GitHub App認証（JWT→installation token）→ REST API の薄いラッパーと webhook 受信だけを担い、
// 照合ロジックは checker.js / handler.js に寄せる。

const http = require('http');
const crypto = require('crypto');
const { verifySignature, handleEvent } = require('./handler');

const APP_ID = process.env.GITHUB_APP_ID || '';
const PRIVATE_KEY = (process.env.GITHUB_PRIVATE_KEY || '').replace(/\\n/g, '\n');
const WEBHOOK_SECRET = process.env.WEBHOOK_SECRET || '';
const PORT = process.env.PORT || 8080;

function b64url(buf) {
  return Buffer.from(buf).toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function appJwt() {
  const now = Math.floor(Date.now() / 1000);
  const header = b64url(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
  const payload = b64url(JSON.stringify({ iat: now - 60, exp: now + 540, iss: APP_ID }));
  const signer = crypto.createSign('RSA-SHA256');
  signer.update(`${header}.${payload}`);
  const sig = signer.sign(PRIVATE_KEY);
  return `${header}.${payload}.${b64url(sig)}`;
}

async function gh(path, { method = 'GET', token, body } = {}) {
  const res = await fetch(`https://api.github.com${path}`, {
    method,
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: 'application/vnd.github+json',
      'X-GitHub-Api-Version': '2022-11-28',
      'User-Agent': 'template-guard',
      ...(body ? { 'Content-Type': 'application/json' } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  if (res.status === 204) return null;
  const text = await res.text();
  let json = null;
  try { json = text ? JSON.parse(text) : null; } catch { /* ignore */ }
  if (!res.ok) throw new Error(`GitHub API ${method} ${path} -> ${res.status}: ${text.slice(0, 200)}`);
  return json;
}

async function installationToken(installationId) {
  const data = await gh(`/app/installations/${installationId}/access_tokens`, { method: 'POST', token: appJwt() });
  return data.token;
}

function makeClient(token) {
  return {
    async getFile(owner, repo, path) {
      try {
        const data = await gh(`/repos/${owner}/${repo}/contents/${path}`, { token });
        if (data && data.content) return Buffer.from(data.content, 'base64').toString('utf8');
        return null;
      } catch (e) {
        if (String(e.message).includes('-> 404')) return null;
        throw e;
      }
    },
    async createCheckRun({ owner, repo, name, head_sha, status, conclusion, output }) {
      return gh(`/repos/${owner}/${repo}/check-runs`, { method: 'POST', token, body: { name, head_sha, status, conclusion, output } });
    },
    async comment({ owner, repo, number, body }) {
      return gh(`/repos/${owner}/${repo}/issues/${number}/comments`, { method: 'POST', token, body: { body } });
    },
    async addLabel({ owner, repo, number, label }) {
      return gh(`/repos/${owner}/${repo}/issues/${number}/labels`, { method: 'POST', token, body: { labels: [label] } });
    },
  };
}

const server = http.createServer((req, res) => {
  if (req.method === 'GET' && req.url === '/health') {
    res.writeHead(200, { 'Content-Type': 'text/plain' });
    res.end('ok');
    return;
  }
  if (req.method !== 'POST') { res.writeHead(405); res.end(); return; }
  const chunks = [];
  req.on('data', (c) => chunks.push(c));
  req.on('end', async () => {
    const raw = Buffer.concat(chunks);
    if (!verifySignature(WEBHOOK_SECRET, raw, req.headers['x-hub-signature-256'])) {
      res.writeHead(401); res.end('bad signature'); return;
    }
    let payload;
    try { payload = JSON.parse(raw.toString('utf8')); } catch { res.writeHead(400); res.end('bad json'); return; }
    try {
      const event = req.headers['x-github-event'];
      const installationId = payload.installation && payload.installation.id;
      if (!installationId) { res.writeHead(202); res.end('no installation'); return; }
      const token = await installationToken(installationId);
      const result = await handleEvent(event, payload, makeClient(token));
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(result));
    } catch (e) {
      console.error(e);
      res.writeHead(500); res.end('error');
    }
  });
});

if (require.main === module) {
  server.listen(PORT, () => console.log(`template-guard listening on ${PORT}`));
}

module.exports = { appJwt, makeClient };
