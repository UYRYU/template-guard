# TemplateGuard

TemplateGuard checks every pull request and issue against your repository templates and reports the result as a Check Run — so a branch protection rule can actually block merges when the template is incomplete.

## What it checks
- Required sections from your PR/issue templates are present (headings are auto-detected — no config needed)
- Sections are not left empty (whitespace, HTML comments, or placeholder text only does not count)
- Placeholder text such as TODO / TBD is removed
- At least one template checkbox is checked (can be turned off)

## Zero config to start
Install the GitHub App and it reads `.github/pull_request_template.md` and your issue templates automatically. Japanese templates are supported out of the box, including common Japanese placeholder phrases.

## Optional config (`.github/template-guard.yml`)
Add or exclude required sections, add placeholder patterns, exempt labels or bot authors. See `examples/template-guard.yml`.

## Privacy
TemplateGuard does not store your code or PR/issue body text. It stores only installation IDs, repository names, and aggregate check results. See `docs/privacy.md`.

## Development
```
npm test   # unit tests (19)
npm start  # requires GITHUB_APP_ID / GITHUB_PRIVATE_KEY / WEBHOOK_SECRET / PORT
```
