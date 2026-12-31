# Quality

## Commands

| Command | What it proves |
|---|---|
| `pnpm lint` | ESLint: Next.js/TypeScript presets, 350-line ceiling, no direct `console`, data-access boundary, Drizzle `update`/`delete` need `where` |
| `pnpm typecheck` | `next typegen` then `tsc --noEmit` |
| `pnpm lint:typed` | `no-floating-promises` and `no-misused-promises` as errors (type-aware) |
| `pnpm lint:rules` | Self-check that the local rules in `eslint-rules/` still fire |
| `pnpm test` | Vitest (`src/**/*.test.ts`); `pnpm test:watch` while iterating |
| `pnpm build` | Production build, without credentials |
| `pnpm check` | All of the above in order; run before every commit |

`db:generate` and `db:migrate` are not part of `check` (no connection, no migration).

## Baseline rules

- Strict TypeScript and official framework presets.
- A 350-line limit and organization proportional to behavior.
- Structured server logging; no direct data access from presentation.
- With Drizzle, guard update/delete without where and review queries/migrations.
- Input and environment validation, errors without secrets, and relevant boundary tests.

## Testing strategy

Vitest in Node. Existing tests: env getters (every variable, missing or empty value, no value leak in errors, `.env.example` lists exactly the expected keys without values), log redaction, pool lifecycle (mocked `pg`), and the PGlite harness (`src/test/db.test.ts`: boot, `select 1`, close). Tests with a database use `createTestDb()` (embedded Postgres plus the migrations in `drizzle/`), which is not evidence about a real server, a pooler or Neon. No DOM tests. Member area: `src/test/progress.test.ts` (actions: no access writes nothing, upsert, completed sticky, score bounds), `src/test/countdown.test.ts` (day math, singular/plural), `src/test/files.test.ts` (inline content type, 404 `no-store`), `src/test/member-home.test.ts` (sections, locked covers, open-only filter, progress, video URL only for open modules, search), `src/lib/video.test.ts` (embed URL allowlist). Admin catalog: `src/test/admin-catalog.test.ts` (404 for members; sections/modules/items/banners create, order, delete; same-product offers; upload verification with a fake R2, including wrong magic bytes and another product's key; https-only banner links).

E2E (Playwright), both specs **configured without execution** (no Postgres on the build machine; `e2e/` is outside Vitest's `src/**` include and outside `pnpm check`). `playwright.config.ts` starts `pnpm dev --port $E2E_PORT` (default 3100) with `DEV_PRODUCT_SLUG=produto-base` and `E2E=1`, loading `.env.test.local`. It uses `next dev`, not `next start`, because `next start` forces `NODE_ENV=production`, which disables both the `DEV_PRODUCT_SLUG` fallback and the test e-mail route. Needs a local Postgres (`DATABASE_URL`) migrated and seeded with `pnpm db:seed`, plus the other server variables (`BETTER_AUTH_SECRET`, `BETTER_AUTH_URL=http://localhost:3100`, R2 values for the PDF link).

- `e2e/member.spec.ts`: needs `E2E_EMAIL`/`E2E_PASSWORD` of a member with an active `principal` entitlement. Run: `pnpm exec playwright test e2e/member.spec.ts`.
- `e2e/purchase.spec.ts`: needs `CAKTO_WEBHOOK_SECRET` in `.env.test.local` (the spec signs the `purchase_approved` fixture with it, with a unique order id and e-mail), and the sample product’s main offer from the purchase fixture seeded. Flow: signed webhook, e-mail read from `GET /api/test/last-email?to=`, set password, sign in, module 1 visible. Run: `E2E_PORT=3100 pnpm exec playwright test e2e/purchase.spec.ts`. The e-mail is not sent: with `E2E=1` `sendEmail` captures it in a `globalThis` sink.
- `src/app/api/test/last-email/route.ts` answers only when `process.env.E2E === '1'` and `NODE_ENV !== 'production'`, otherwise 404. Unit test: `src/test/last-email-route.test.ts` (unset E2E, production, and the working case).

Typed lint cost on this runner (Apple Silicon, Node 24, 2026-11-04): `pnpm check` completes in about 13 s wall-clock on the scaffold; typed lint did not need a resource exemption.

## Review after implementation or fixes

Select review scope by risk and the actual diff. Use independent review for nontrivial work when available. Record the exact target, connected callers/contracts/tests, confirmed findings, and coverage. Finish when relevant findings are resolved or dispositioned, affected checks pass, and residual risks are recorded.

## Security review

Reusable prompt: toolkit `docs/prompts/13-security-review.md` at revision `21b71b68679c11184f49c23168852014bf6dde8b` (https://github.com/soumatheusgomes/vibe-coding-toolkit). It is not copied into the repository; invoke it by pasting that file's Prompt block into the agent, adapting paths, and refresh it by re-reading the toolkit at a newer revision. Reviews are read-only, reports stay private and outside the repository by default, evidence is redacted. The optional `differential-review` skill covers diffs. Spec anti-objectives (admin exposure, permanent file URLs, forged or duplicated webhooks) are the first review targets once those features exist. First repository review: 2026-11-08 on `57f58be` (OWASP Top 10 2021 + ASVS 5.0 L2, static). Fixed: MCP consent now shows and flags the redirect destination; global security headers. Open (Low): invalid-signature webhooks persisted without rate limit, unverified product hosts trusted for password-reset redirects, push endpoint without host allowlist, no rate limit outside auth/MCP, 6-character member passwords (owner decision), full script/style CSP. The report is private and outside the repository.

## Pending

- Capture real Cakto webhook payloads via "Testar Webhook" and re-validate the adapter mapping (`src/server/gateways/cakto/`); fixtures in `src/test/fixtures/cakto/` are hand-built from the docs, and `data.subscription` field names (`id`, `next_payment_date`) are assumed from the `subscriptions_retrieve` schema.

## Harness

The toolkit's Harness2-inspired method (prompt 15) is available at the same revision. Initial smoke cases and candidate comparisons were not run in Task 1 (out of its scope); no observed failure justifies a comparison. Instructions live in `AGENTS.md`.

## Dependencies and delivery

`pnpm audit --prod`: no known vulnerabilities (2026-11-04). `pnpm audit` (including dev): 2 moderate advisories, both dev-only: `esbuild` <=0.24.2 via drizzle-kit's legacy `@esbuild-kit` (GHSA-67mh-4wv8-2f99, affects the esbuild dev server, which drizzle-kit does not start) and `minimatch` via `typescript-eslint` (GHSA-g3hv-75wg-m249). No fix applied: forcing overrides would risk the toolchain. Checks are explicit commands; no Git hooks or push blockers. Update this document with scripts and rules that change.



## MCP checks (2026-11-06)

`src/server/mcp/*.test.ts` covers schema parity, signed provider discovery, public-client registration, real password/TOTP sign-in, signed consent, PKCE, JWT/JWKS cryptographic verification, refresh/revocation, administrative authorization, paginated reads, cross-product references, HTTP SDK tooling, idempotent replay, expected revisions, nested transaction rollback, asset tickets, bytes and 30-day cleanup. `src/server/catalog/*.test.ts` and the existing administrative tests cover shared business rules. PGlite applies migrations 0007–0009; no production database is used.

An independent private review's material findings were fixed and rechecked. Local Next 16.4.5/Turbopack reports no compilation issues; curl and agent-browser observed the unauthenticated endpoint's 401 challenge. This is not proof of full browser authorization or native-client sign-in. No external R2/DNS/SMTP or PostgreSQL multi-connection concurrency test ran. Activation instructions and exact tool contracts are in `docs/mcp.md`.

Verificação final desta entrega: `pnpm check` passou, incluindo lint, tipos, lint tipado, regras locais, 421 testes em 51 arquivos e build. `git diff --check` passou.
