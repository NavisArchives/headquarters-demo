# Headquarters

The private operations dashboard of a one-person studio: projects, missions, leads, a sales pipeline, quotes, invoices and client onboarding, on one screen.

## Stack
Cloudflare Workers and D1 (SQLite), static assets served by the Worker, vanilla JavaScript ES modules with no framework and no build step. Tests run on Vitest against a real D1 through Miniflare.

## Run and test
```bash
npm install
npm run demo      # fictional data on http://localhost:8790
npm test          # the unit and database tests
npm run gates     # layout checks on every screen, against the demo only
npm run validate  # applies every migration to a throwaway D1
```
`wrangler dev` on port 8787 binds the live database, so use the demo for anything experimental.

## Layout
- `src/worker/`: the API and the database layer
- `src/public/assets/`: the app, with one file per screen
- `src/shared/`: code used on both sides
- `migrations/`: the D1 schema, applied in order
- `test/`, `scripts/`: tests and the checks behind `gates`

## Commit convention
[Conventional Commits](https://www.conventionalcommits.org): `type(scope): imperative summary`, at most 72 characters, lower case after the colon, no full stop. Types: feat, fix, docs, style, refactor, perf, test, build, ci, chore. Small commits, one logical change each. The hook enforces the format; enable it once per clone:
```bash
git config core.hooksPath .githooks
```

## Rights
Private work, not open source. See [NOTICE](NOTICE).
