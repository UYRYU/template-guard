'use strict';
// TemplateGuard照合コア（決定的・依存なし）
// テンプレートMarkdownから必須セクション（見出し）を抽出し、本文と照合する。

const DEFAULT_PLACEHOLDERS = [
  'TODO', 'TBD', 'FIXME', 'XXX',
  'ここに書く', 'ここに記入', '記入してください', '入力してください',
  'Describe the change', 'Describe your change', 'What changed?',
];

function stripHtmlComments(text) {
  return String(text || '').replace(/<!--[\s\S]*?-->/g, '');
}

// 見出し単位で本文を分割する。戻り値: [{heading, level, content}]
function splitSections(markdown) {
  const lines = String(markdown || '').split(/\r?\n/);
  const sections = [];
  let current = null;
  for (const line of lines) {
    const m = line.match(/^(#{1,6})\s+(.+?)\s*#*\s*$/);
    if (m) {
      if (current) sections.push(current);
      current = { heading: m[2].trim(), level: m[1].length, contentLines: [] };
    } else if (current) {
      current.contentLines.push(line);
    } else {
      // 見出し前の前文は heading=null のセクションとして保持
      current = { heading: null, level: 0, contentLines: [line] };
    }
  }
  if (current) sections.push(current);
  for (const s of sections) s.content = s.contentLines.join('\n');
  return sections;
}

// テンプレートから必須セクション名を抽出（レベル2-3の見出し）
function requiredSectionsFromTemplate(templateMarkdown) {
  return splitSections(templateMarkdown)
    .filter((s) => s.heading && s.level >= 2 && s.level <= 3)
    .map((s) => s.heading);
}

function normalizeHeading(h) {
  return String(h || '')
    .replace(/[`*_~]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

function countCheckboxes(text) {
  const all = String(text || '').match(/^\s*[-*]\s+\[[ xX]\]/gm) || [];
  const checked = String(text || '').match(/^\s*[-*]\s+\[[xX]\]/gm) || [];
  return { total: all.length, checked: checked.length };
}

// 本文の実質文字数（コメント・空白・装飾を除く）
function substantiveLength(text) {
  return stripHtmlComments(text).replace(/[\s#>\-*`_~|]/g, '').length;
}

function checkBody({ body, template, config = {} }) {
  const violations = [];
  const text = String(body || '');

  if (text.trim() === '') {
    violations.push({ type: 'empty_body', message: 'Body is empty.' });
    return { pass: false, violations };
  }

  let required = [];
  if (Array.isArray(config.requiredSections) && config.requiredSections.length) {
    required = config.requiredSections.slice();
  } else if (template) {
    required = requiredSectionsFromTemplate(template);
  }
  if (Array.isArray(config.excludeSections)) {
    const ex = new Set(config.excludeSections.map(normalizeHeading));
    required = required.filter((h) => !ex.has(normalizeHeading(h)));
  }

  const sections = splitSections(text);
  const byHeading = new Map();
  for (const s of sections) {
    if (s.heading) byHeading.set(normalizeHeading(s.heading), s);
  }

  const minLen = Number.isFinite(config.minSectionLength) ? config.minSectionLength : 1;
  const placeholders = DEFAULT_PLACEHOLDERS.concat(config.placeholderPatterns || []);

  for (const req of required) {
    const sec = byHeading.get(normalizeHeading(req));
    if (!sec) {
      violations.push({ type: 'missing_section', section: req, message: `Required section "${req}" is missing.` });
      continue;
    }
    const contentNoComments = stripHtmlComments(sec.content);
    if (substantiveLength(sec.content) < minLen) {
      violations.push({ type: 'empty_section', section: req, message: `Section "${req}" is empty.` });
      continue;
    }
    const hit = placeholders.find((p) => p && contentNoComments.includes(p));
    if (hit) {
      violations.push({ type: 'placeholder_left', section: req, message: `Section "${req}" still contains placeholder "${hit}".` });
    }
  }

  // テンプレートにチェックボックスがあるのに未チェックのみ、を検出（設定で無効化可）
  if (config.checkboxes !== 'off' && template) {
    const t = countCheckboxes(template);
    if (t.total > 0) {
      const b = countCheckboxes(text);
      if (b.total > 0 && b.checked === 0) {
        violations.push({ type: 'no_checkbox_checked', message: 'Template has checkboxes but none are checked.' });
      }
    }
  }

  return { pass: violations.length === 0, violations };
}

function checkTitle({ title, config = {} }) {
  const violations = [];
  const defaults = (config.defaultTitles || []).map((t) => String(t).toLowerCase());
  if (title && defaults.includes(String(title).trim().toLowerCase())) {
    violations.push({ type: 'default_title', message: `Title "${title}" is a default title.` });
  }
  return violations;
}

function summarize(result, kindLabel) {
  if (result.pass) return `${kindLabel}: all template requirements satisfied.`;
  const lines = result.violations.map((v) => `- ${v.message}`);
  return `${kindLabel}: ${result.violations.length} template issue(s) found.\n${lines.join('\n')}`;
}

module.exports = {
  DEFAULT_PLACEHOLDERS,
  stripHtmlComments,
  splitSections,
  requiredSectionsFromTemplate,
  checkBody,
  checkTitle,
  summarize,
  countCheckboxes,
};
