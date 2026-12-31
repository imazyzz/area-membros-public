# Local preparation

## Prerequisites

Node 24 and pnpm 12 (`packageManager` is pinned in `package.json`). No Docker or local Postgres is needed for checks; database tests use PGlite.

## First run

```bash
pnpm install
cp .env.example .env.local
pnpm dev
```

`.env.local` is ignored by Git. Variables (names only; never commit values, never prefix with `NEXT_PUBLIC_`): `DATABASE_URL`, `DATABASE_URL_UNPOOLED` (optional direct connection for migrations), `LOG_LEVEL`, `BETTER_AUTH_SECRET`, `BETTER_AUTH_URL`, `ADMIN_HOST` (optional, admin-only host such as `admin.example.com`), `CAKTO_WEBHOOK_SECRET`, `CAKTO_CLIENT_ID`, `CAKTO_CLIENT_SECRET`, `R2_ACCOUNT_ID`, `R2_BRAND_BUCKET`, `R2_BRAND_ACCESS_KEY_ID`, `R2_BRAND_SECRET_ACCESS_KEY`, `RESEND_API_KEY`, `EMAIL_FROM`, `DEV_PRODUCT_SLUG` (dev only). `BETTER_AUTH_SECRET` needs at least 32 characters (for example `openssl rand -base64 32`). Cakto, R2 and Resend values come from the owner's accounts (some are pending, see `PRODUCT.md`).

R2 uses **one private bucket** for every product (decided 2026-11-05): `R2_BRAND_BUCKET`, with one folder per product slug (`{slug}/brand/`, `{slug}/covers/`, `{slug}/banners/`, `{slug}/{locale}/pdf/`, `{slug}/{locale}/audio/`, plus uploaded `{slug}/pdf/` and `{slug}/audio/`). One API token with **Object Read & Write** on that bucket only (`R2_BRAND_ACCESS_KEY_ID`/`R2_BRAND_SECRET_ACCESS_KEY`) and `R2_ACCOUNT_ID`. The bucket has no public domain: every file goes out through a signed URL. Trade-off accepted: the server token can also overwrite paid files (a separate read-only token gave little, since both tokens lived in the same environment). Uploads from `/admin/produtos/[id]/conteudo` and `/banners` need a CORS rule on the bucket allowing `PUT` from the admin origin (for example `https://admin.example.com`, plus `http://localhost:3000` in development) with header `Content-Type`. The old content bucket (`R2_BUCKET`, files at its root) is no longer read; it was kept untouched as a backup.

## Cakto API key

`CAKTO_CLIENT_ID` / `CAKTO_CLIENT_SECRET` come from a Cakto API key (Integrações > API) with scopes `subscriptions` and `write`; without them, canceling from `/conta` fails with `cancel.failed`.

## Database

Use a local Postgres or an authorized Neon database and set `DATABASE_URL`. Generate SQL with `pnpm db:generate`, review `drizzle/`, then apply with `pnpm db:migrate` only to a destination you are authorized to change. Never use production as a test environment. Tests do not need any of this.

## Verify

`pnpm check` runs lint, typecheck, typed lint, rule self-check, tests and build, with no credentials and no database.

## Agents

Read [AGENTS.md](../AGENTS.md). [CLAUDE.md](../CLAUDE.md) imports the same instructions. Consult [setup.md](setup.md) for local skills, integrations, and configured scopes.

## Known issues

- `pnpm add` reports "Ignored build scripts: esbuild" (pnpm 12 blocks install scripts by default). esbuild works without its script; the packages install and tests run. Do not approve builds unless a concrete need appears.

## Sample catalog

Catalog data lives in `scripts/catalog/produto-base/*.json` (product, modules with items, offers). Seed is idempotent (product inserted once, catalog upserted by natural keys, one transaction):

Scripts read `.env.local`; a `DATABASE_URL` set in the shell wins, which is how they target production.

```bash
pnpm db:migrate          # only against an authorized database
pnpm db:seed
pnpm admin:make you@example.com   # promotes an existing user to admin; prints "ok" or "user not found"
pnpm admin:create you@example.com "Your Name"   # first admin only (sign-up is off); asks the password, min 6, hidden
```

The seed creates `produto-base` with empty hosts, fictitious gateway IDs and checkout links on `example.com`. Use `DEV_PRODUCT_SLUG=produto-base` locally. Use your own offers, domains and release dates for a live product.

The seed identifies products by slug. Running it against a database that contains a different slug creates a separate product. It does not move existing buyers, change existing slugs or copy storage objects.

### Upload files to R2 (manual, not done by code)

Supply your own media. Match each item’s `r2Key` and each module’s `coverKey` in `modules.json`. For example, with an rclone remote named `r2` and a directory with the same layout as the sample catalog:

```bash
rclone copy ./media/produto-base/ "r2:$R2_BRAND_BUCKET/produto-base/"
```

Upload the logo and favicon from `/admin/produtos` or use `produto-base/brand/logo.png` and `produto-base/brand/favicon.png`.

### Seed ownership and item identity

- The product row is insert-only: the first seed creates it from `product.json` and `DEFAULT_THEME`; after that `name`, `theme` (colors, font, logo/favicon keys), `hosts` and `emailFrom` belong to the operator (`/admin/produtos`) and a rerun never changes them.
- Offerables, modules, items, files and gateway offers stay seed-owned: their text comes from the JSON and edits made elsewhere are overwritten on rerun.
- Items are identified by (module, position), so catalog items are append-only per module: never reorder or delete; add new items at the end; to retire an item, keep it and drop its file. `src/test/fixtures/catalog-item-keys.json` pins the current order and the test fails if it changes.

## Deploy: header trust

IP and geo headers (`cf-connecting-ip`, `x-forwarded-for`, `x-vercel-ip-*`) are trusted only when the origin accepts traffic exclusively from Cloudflare/Vercel. On a VPS, firewall the origin to Cloudflare IP ranges; otherwise IP and country are client-controlled and the sharing alert can be fooled.

## Migrating existing buyers

In `/admin/pessoas/nova`: e-mail, name, language and the access to grant. Fill "original purchase date" so time-based bonuses (for example, a bonus after 8 days) count from the real purchase, not from today. Submitting creates the person without a password, grants access as source `admin` and sends the welcome e-mail with the set-password link. `/admin/pessoas` lists the 50 newest people; search by name or e-mail with `?q=` (2+ characters); the detail page can resend the access e-mail, change language, grant or revoke access (revoking needs a reason) and unblock a chargeback block (unblocking does not restore revoked access). The `/admin` home lists people with access who still have no password more than 1 hour after their account was created (usually a welcome e-mail that did not arrive): open each one and resend the access e-mail.

For monthly subscriptions: do not grant the `modulo-do-mes` offerable. It opens monthly modules only through a `subscriptions` row, which an admin grant does not create, so the person would see nothing. Create the person with their other access, then on the detail page grant Module 11 under "Módulos avulsos" (the grant form shows this hint too).


## Conectar ferramentas de IA

O guia [MCP](mcp.md) descreve aplicação das migrations, domínio administrativo, conexão por URL e login no Claude/Codex. Use a conta administrativa com TOTP já configurado; nunca compartilhe senha, seed TOTP ou token de infraestrutura com o agente. Uploads dependem do bucket privado e do CORS de PUT descritos neste documento.
