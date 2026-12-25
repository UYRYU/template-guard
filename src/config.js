'use strict';
// .github/template-guard.yml の最小パーサ（SPEC v1で使う部分集合のみ）
// 対応: key: value / key: [a, b] / ブロックリスト（- item）/ 数値 / 'off' 等の文字列
// 依存ライブラリなしで動かすための意図的な部分集合。未知のキーは無視する。

const KNOWN_KEYS = new Set([
  'requiredSections', 'excludeSections', 'placeholderPatterns',
  'defaultTitles', 'exemptLabels', 'exemptAuthors',
  'minSectionLength', 'checkboxes',
]);

function parseScalar(v) {
  const t = String(v).trim();
  if (/^-?\d+$/.test(t)) return parseInt(t, 10);
  if (t.startsWith('[') && t.endsWith(']')) {
    const inner = t.slice(1, -1).trim();
    if (!inner) return [];
    return inner.split(',').map((s) => s.trim().replace(/^["']|["']$/g, ''));
  }
  return t.replace(/^["']|["']$/g, '');
}

function parseConfig(yamlText) {
  const config = {};
  if (!yamlText) return config;
  const lines = String(yamlText).split(/\r?\n/);
  let currentKey = null;
  for (const raw of lines) {
    const line = raw.replace(/\s+#.*$/, '');
    if (!line.trim() || line.trim().startsWith('#')) continue;
    const item = line.match(/^\s+-\s+(.*)$/);
    if (item && currentKey) {
      if (!Array.isArray(config[currentKey])) config[currentKey] = [];
      config[currentKey].push(parseScalar(item[1]));
      continue;
    }
    const kv = line.match(/^([A-Za-z][A-Za-z0-9_]*)\s*:\s*(.*)$/);
    if (kv) {
      const key = kv[1];
      currentKey = KNOWN_KEYS.has(key) ? key : null;
      if (!currentKey) continue;
      if (kv[2] === '') {
        config[key] = []; // ブロックリストの開始として仮置き
      } else {
        config[key] = parseScalar(kv[2]);
      }
    }
  }
  // 空配列のまま残ったスカラーキーは落とす
  for (const k of Object.keys(config)) {
    if (Array.isArray(config[k]) && config[k].length === 0 && k === 'minSectionLength') delete config[k];
    if (Array.isArray(config[k]) && config[k].length === 0 && k === 'checkboxes') delete config[k];
  }
  return config;
}

const DEFAULT_EXEMPT_AUTHORS = ['dependabot[bot]', 'renovate[bot]', 'github-actions[bot]'];

function isExempt({ labels = [], author = '', config = {} }) {
  const exemptLabels = new Set((config.exemptLabels || []).map((s) => String(s).toLowerCase()));
  if (labels.some((l) => exemptLabels.has(String(l).toLowerCase()))) return 'label';
  const exemptAuthors = new Set(
    DEFAULT_EXEMPT_AUTHORS.concat(config.exemptAuthors || []).map((s) => String(s).toLowerCase())
  );
  if (author && exemptAuthors.has(String(author).toLowerCase())) return 'author';
  return null;
}

module.exports = { parseConfig, isExempt, DEFAULT_EXEMPT_AUTHORS };
