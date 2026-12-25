# TemplateGuard — Privacy Policy (draft, 2026-12-25)

状態: 原稿。Marketplace 提出時に公開URL化する（GitHub Pages 等、App 登録セッションで確定）。

TemplateGuard is a GitHub App that checks pull request and issue bodies against repository templates.

## What we process
- Pull request and issue body text, titles, labels, author login, and head commit SHA — processed in memory at webhook time to produce a check result.
- Repository templates and the optional `.github/template-guard.yml` config, fetched read-only at webhook time.

## What we store
- Installation ID, repository full name, and aggregate check results (pass/fail counts and violation types).
- We do NOT store code, and we do NOT store PR/issue body text after the webhook response completes.

## What we share
- Nothing is sold or shared with third parties. Data is sent only to the GitHub API to create Check Runs, comments, and labels on your own repositories.

## Contact
- Support and privacy questions: via GitHub Issues on the app repository (URL to be filled in at listing time).
