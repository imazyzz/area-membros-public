# Setup and evidence

## Source and context

Verified 2026-11-04. Toolkit: https://github.com/soumatheusgomes/vibe-coding-toolkit at revision `21b71b68679c11184f49c23168852014bf6dde8b` (prompt `docs/prompts/11-next-project-bootstrap.md`, templates `templates/next/` and `templates/eslint/`; one revision, files not mixed). Product: area de membros multi-produto (`PRODUCT.md`). Client: Claude Code 2.1.318, native session authentication and model preserved; no subagents used. Runtime: Node 24.22, pnpm 12.14.0, macOS (darwin).

## Decisions and sources

- Scaffold: `create-next-app@latest` in a temporary directory with `--typescript --tailwind --eslint --app --src-dir --import-alias '@/*' --use-pnpm --disable-git --no-react-compiler --no-cache-components --no-agent-feedback --yes` (Next 16.4.5, stable channel), merged into the non-empty root without overwriting `docs/`. Scaffold `README.md` and `next-env.d.ts` were not copied (own README; `next-env.d.ts` is generated and ignored).
- Dependencies per toolkit core: `drizzle-orm pg server-only zod pino clsx tailwind-merge`; dev `drizzle-kit @types/pg @next/env vitest eslint-plugin-drizzle typescript-eslint @types/node@24`. `@next/env` is aligned with Next (16.4.5); `@types/node` 24 matches the runtime. App deps from the plan: `better-auth resend @aws-sdk/client-s3 @aws-sdk/s3-request-presigner`; dev `@electric-sql/pglite @playwright/test`.
- Templates copied from the revision: `src/lib/{env-schema,env,logger,utils}.ts`, `src/lib/logger.test.ts`, `src/db/{index.ts,index.test.ts,schema/index.ts}`, `drizzle.config.ts`, `vitest.config.mts`, `.env.example` (extended), `eslint.config.mjs` (from `next-app.config.mjs.example`), `eslint.typed.config.mjs`, `eslint-rules/`, `scripts/verify-quality-rules.mjs`.
- Adaptations: env getters for every variable in the plan (one per variable, `parseEnv`); `LOG_LEVEL` and `DEV_PRODUCT_SLUG` accept an empty string as unset so `.env.example` can list keys without values; `src/test/db.ts` (PGlite harness); `check` script uses `pnpm`; `.gitignore` allows `.env.example` and ignores `.superpowers/` and `graphify-out/`; layout title and `lang="pt-BR"`.
- Sources: toolkit docs 04 and 06; Next.js create-next-app and ESLint docs as referenced there. Context7 not queried for new APIs (templates used unchanged apart from the env additions).

## Components

Versions (lockfile is authoritative): next 16.4.5, react 19.3.0, typescript 5.9.3, tailwindcss 4.3.4, drizzle-orm 0.45.4, drizzle-kit 0.31.11, pg 8.23.1, zod 4.6.7, pino 10.4.0, vitest 5.1.0, better-auth 1.7.16, resend 6.37.0, @aws-sdk/client-s3 and s3-request-presigner 3.1161.0, @electric-sql/pglite 0.5.15, @playwright/test 1.64.1, typescript-eslint 8.72.1, eslint 9.39.5.

| Component | Action and reason | Scope | State and evidence |
|---|---|---|---|
| Vercel skills (vercel-react-best-practices, vercel-composition-patterns, web-design-guidelines, writing-guidelines, vercel-react-view-transitions, vercel-optimize, deploy-to-vercel, vercel-cli-with-tokens) | Installed via `npx skills@latest add vercel-labs/agent-skills --agent claude-code` | Project (`.agents/skills/`, relative symlinks in `.claude/skills/`, `skills-lock.json`) | Installed; `skills list --agent claude-code` shows all. Not discovered in a fresh session (not tested) |
| find-skills | Installed from vercel-labs/skills | Project | Installed, listed |
| next-dev-loop, next-bundle-optimizer | Installed from vercel/next.js canary `skills/` (Next 16 compatible) | Project | Installed, listed. Runtime preflight (dev server, `/_next/mcp`, agent-browser) not run; `agent-browser` is present on this machine but unused. Analyzer not run |
| supabase-postgres-best-practices | Installed (PostgreSQL via Drizzle; provider-independent) | Project | Installed, listed; no database checks beyond PGlite |
| differential-review | Installed from trailofbits/skills (security-sensitive webhook/auth work ahead) | Project | Installed, listed; no review run |
| vercel-react-native-skills | Not installed: web only | n/a | n/a |
| gh-fix-ci | Not installed: no GitHub Actions workflow, Codex-only workflow | n/a | Not applicable |
| shadcn | Not installed: no UI kit adopted | n/a | Not applicable |
| Sentry MCP | Not configured: no service chosen | n/a | Pending, not applicable yet |
| Context7 | Reused existing global connection (`claude mcp list`: connected); no local config written | User | Connected; a real query was not run in this task |
| Graphify | Reused global CLI 0.9.92; `.graphifyignore` copied from template and adapted | Project | `graphify extract . --code-only --no-cluster` wrote `graphify-out/graph.json` (181 nodes, 252 edges); graph is git-ignored |
| RTK 1.0.1, Ponytail, Caveman, Superpowers | Reused working client integrations | User | Present in this session; nothing installed or changed |
| Harness2 native method | Prompt 15 at the toolkit revision; no smoke cases or comparisons run | n/a | Not run (Task 1 ruling); see `docs/quality.md` |
| Git hooks, publishing, global config | Skipped by instruction | n/a | Not done |

Skills were installed only for Claude Code (the client in use). Codex is installed on this machine but not configured for this project.

## Documentation created

`PRODUCT.md`, `README.md`, `AGENTS.md` (Next-generated block preserved on top), `CLAUDE.md` (`@AGENTS.md`), `docs/architecture.md`, `docs/design.md`, `docs/onboarding.md`, `docs/quality.md`, `docs/setup.md` all contain project-specific content. `PRODUCT.md` points to the spec instead of repeating it. `docs/superpowers/` was preserved.

## Checks

| Item | State | Evidence |
|---|---|---|
| `pnpm lint`, `typecheck`, `lint:typed`, `lint:rules` | Validated | `pnpm check` green, 2026-11-04 |
| `pnpm test` | Validated | 4 files, 35 tests passing (env, logger, pool lifecycle with mocked `pg`, PGlite harness) |
| `pnpm build` | Validated | Next 16.4.5 Turbopack build without any `.env.local`; routes `/` and `/_not-found` |
| `pnpm start -p 3457` | Validated | `GET /` returned 200; process stopped afterwards |
| TDD for env and db harness | Validated | RED before implementation (26 failing), GREEN after |
| `drizzle-kit generate` | Validated | With the empty schema: "No schema changes, nothing to migrate". The generated empty `drizzle/meta` was removed; no migration exists yet |
| `pnpm db:migrate`, real Postgres | Pending | Not run by instruction; no Postgres on this machine |
| `pnpm audit --prod` / `pnpm audit` | Validated | prod clean; dev 2 moderate (esbuild via drizzle-kit, minimatch via typescript-eslint), unfixed; see `docs/quality.md` |
| Context7 real query, skill discovery in a new session | Pending | Not run |

Temporary resources: scaffold at the session scratchpad (outside the repo); the `next start` process was stopped.

## Memory and harness evidence

Memory: canonical documents only (`PRODUCT.md`, `AGENTS.md`, `docs/*`), loaded by Claude Code through `CLAUDE.md` -> `@AGENTS.md`. No separate memory index. Clean-context retrieval not tested. Durable decisions go in `docs/architecture.md`; no handoff is open. Harness cases: none run.

## Pending work and next delivery

Owner pendings (domain, order bump IDs, Resend account and domain, per-product sender, Cakto/R2 credentials) are in `PRODUCT.md`. Next task: initial schema and first migration, then Better Auth, per `docs/superpowers/plans/2026-11-04-area-membros.md`. The default scaffold home page is still the create-next-app placeholder. pnpm 12 blocks dependency build scripts (esbuild); they were not approved.

## Task 21 verification (2026-11-05)

`pnpm check` green (lint, typecheck, typed lint, rules, tests, build; new route `/api/test/last-email` in the build). `pnpm audit --prod`: no known vulnerabilities. Playwright specs (`e2e/member.spec.ts`, `e2e/purchase.spec.ts`) configured without execution (no Postgres here); commands and env in `docs/quality.md`.

## Engagement and PWA (2026-11-05)

- Sidebar design source: 21st.dev MCP, component "Sidebar" by wensity (id 31454). Ported to Tailwind without its framer-motion, Base UI and Tabler dependencies.
- PWA follows `node_modules/next/dist/docs/01-app/02-guides/progressive-web-apps.md` (Next 16.4.5): `app/manifest.ts`, `public/sw.js`, iOS 16.4+ home-screen push. The guide's `web-push` sender was not added (no sending yet).
- New env: `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT` (all optional; sending needs the three). Generate keys with `npx web-push generate-vapid-keys`; set them in the environment, never in chat or commits. Scheduled jobs: `CRON_SECRET` (16+ chars) and `vercel.json` cron `0 12 * * *` (Hobby allows daily only; source: Vercel docs "Cron jobs", via Context7, 2026-11-05). New dependency: `web-push` 3.6.7 (+ `@types/web-push`), the sender the Next.js PWA guide uses. Migration `0003_daily_selene.sql` (additive: `products.popup`, `push_subscriptions`) was applied to the local database only.
- Checks: `pnpm lint`, `pnpm lint:typed`, `pnpm lint:rules`, `pnpm typecheck`, `pnpm test` (319 passed) and `pnpm build` passed; home, dialogs, locked posters, collapsed sidebar and mobile were checked in the browser on `next dev`.

## External links and Excel files (2026-11-07)

The catalog now supports `link` and `xlsx` items. Reviewed Drizzle's [migration workflow](https://orm.drizzle.team/docs/migrations) and [check constraints](https://orm.drizzle.team/docs/indexes-constraints) through Context7; retained the installed ORM and Next.js versions. Local `node_modules/next/dist/docs/01-app/03-api-reference/01-directives/use-server.md` confirms the existing server-action boundary.

`drizzle/0010_living_wrecker.sql` adds nullable `content_files.external_url` and expands the item/source checks. It preserves existing rows; generate/review does not apply it to a deployed database. Apply with `pnpm db:migrate` only to an authorized destination before deploying this code. Rollback requires removing or converting `link`/`xlsx` rows before restoring the previous type check; export their values before any such operation.

XLSX uses a private `xlsx/` folder in the existing R2 bucket and the existing signed PUT/GET flow, with no new dependencies. MIME fallback accepts `.xlsx` filenames when browsers report an empty/generic/ZIP type; the server still checks the uploaded bytes. The bounded ZIP reader checks OOXML metadata without parsing worksheets or executing formulas. Metadata entries are limited to 1 MB each. This identifies the format; it is not a full Excel integrity or malware scan.


## MCP integration (2026-11-06)

Installed exact versions: `@better-auth/mcp`, `@better-auth/cimd`, `@better-auth/oauth-provider` 1.7.16 and `@modelcontextprotocol/server` 2.4.0. Peer metadata matches Better Auth 1.7.16; no framework/auth major upgrade was needed. Node 24.22.0, pnpm 12.14.0, Claude Code 2.1.318 and codex-cli 0.166.0 were observed locally. Sources: official Better Auth MCP/OAuth documentation, Context7 `/better-auth/better-auth`, installed package types/source and registry metadata. The SDK's documented stateless fallback supports both modern envelopes and older CLI handshakes.

Connection and environment rollout: `docs/mcp.md`. No new credentials or environment variables were introduced. Configure the existing canonical administrative origin and database, apply reviewed migrations to an authorized destination, then deploy. No external migration, publishing, account configuration or real R2 upload was performed during implementation.

Migrations 0007–0009 add provider tables, authorization generations, upload tickets, mutation receipts, revisions/triggers and cleanup indexes. Both the ORM schema and generated SQL were exercised through the PGlite migration helper. Runtime probing uses disposable fixture environment values without connecting to production. Verification results are recorded in the MCP plan and `docs/quality.md`; native client login on the published domain remains a rollout check.

Integration note: the feature migration was renamed from `0007_living_wrecker` to `0010_living_wrecker` after merging the MCP migrations 0007–0009 from main. Its SQL and journal timestamp are unchanged, preserving recognition for databases that already applied it. Drizzle skips migrations older than the latest applied timestamp: a database that applied only the feature migration must have its missing MCP migrations reconciled before using MCP; a normal `db:migrate` will not backfill them. No migration history was modified on any external database during this merge.
