# Área de membros multi-produto

Área de membros (Member area) lets buyers sign in, open the modules they bought and resume their progress across products.

<p align="center">
  <img src="docs/readme/sign-in.png" width="42%" alt="Entrar na área de membros, the Portuguese sign-in form with email and password fields.">
  <img src="docs/readme/blocked.png" width="42%" alt="The same form with a message telling a buyer with suspended access to contact support.">
</p>

The [sign-in page](src/app/%28auth%29/entrar/page.tsx) shows a support message when a buyer returns with suspended access. The screenshots show both states on the admin host.

## Replay a purchase locally

Use Node.js 24 and the pnpm version pinned in [package.json](package.json). Run this test from the repository root to see what happens when the checkout delivers the same purchase twice.

```bash
pnpm install
pnpm test src/test/commerce-purchase.test.ts -t 'same event twice' --reporter=verbose
```

Excerpt from the local run

```text
✓ src/test/commerce-purchase.test.ts > purchase_approved > same event twice: one entitlement, one e-mail
```

The [test](src/test/commerce-purchase.test.ts) submits the same purchase twice to the commerce service. It checks that the buyer gets **one access grant and one queued welcome email**. It runs against [in-memory PostgreSQL](src/test/db.ts) with a test mailer, so you can reproduce it without credentials.

```mermaid
flowchart TD
    A[Approved purchase] --> B{Does the offer match the catalog?}
    B -->|No| C[Report an unknown offer]
    B -->|Yes| D{First delivery of this purchase?}
    D -->|Yes| E[Grant access and commit]
    E --> F[Queue the welcome email]
    D -->|No| G[Keep the existing grant]
```

The [purchase handler](src/server/commerce/purchase.ts) records access inside a transaction. The [event processor](src/server/commerce/events.ts) schedules email after the transaction commits. If delivery fails, an administrator can resend the link from the buyer's profile.

## Run the sample catalog

From a fresh checkout, install the dependencies and copy the environment template.

```bash
pnpm install
cp .env.example .env.local
```

In `.env.local`, point `DATABASE_URL` at an empty development PostgreSQL database. If you set `DATABASE_URL_UNPOOLED`, verify that it targets the same database. Set `BETTER_AUTH_URL` to `http://localhost:3000` and generate `BETTER_AUTH_SECRET` with `openssl rand -base64 32`.

The sample starts without a domain. Add these settings to `.env.local` so the [app can find it on localhost](src/server/product.ts).

```dotenv
DEV_PRODUCT_SLUG=produto-base
ADMIN_HOST=
```

Shell variables override `.env.local`. Check the database target before applying migrations and loading the sample.

```bash
pnpm db:migrate
pnpm db:seed
pnpm dev
```

Open [the sign-in page](http://localhost:3000/entrar). To exercise the full purchase flow with a test buyer and locally captured email, follow the [Playwright setup](docs/quality.md) and [purchase scenario](e2e/purchase.spec.ts).

### What the seed creates

`pnpm db:seed` runs [seed-catalog.ts](scripts/seed-catalog.ts) in one transaction. It loads **Produto Base**, a sample product with the slug `produto-base`.

| Catalog file | What you can inspect |
| --- | --- |
| [product.json](scripts/catalog/produto-base/product.json) | The main purchase, an optional practice track and a monthly subscription |
| [modules.json](scripts/catalog/produto-base/modules.json) | 10 standard modules, one monthly module, a timed bonus and a guided track |
| [offers.json](scripts/catalog/produto-base/offers.json) | Three fictional gateway IDs and placeholder checkout links on `example.com` |

The seed records file paths. [Upload your own media](docs/onboarding.md#upload-files-to-r2-manual-not-done-by-code) before testing playback or downloads.

### Before you rerun the seed

- **Product identity.** A new slug creates a separate product. Existing buyers keep their original access. With the same slug, the seed preserves the name, theme, hosts and sender.
- **Catalog edits.** The seed overwrites matching modules, items and offers with the JSON values. Append items at the end of each module to keep progress tied to the right lesson. [Item identity rules](docs/onboarding.md#seed-ownership-and-item-identity)
- **Checkout mapping.** Use a distinct external offer ID for each gateway offer. Reusing an ID on the same gateway redirects future purchases to the new mapping.

### Verify the catalog without credentials

Run the [seed tests](src/test/seed.test.ts) against an in-memory database. They verify that a second run keeps row counts stable and preserves administrator settings.

```bash
pnpm test src/test/seed.test.ts --reporter=verbose
```

Run `pnpm check` for linting, type checks, local rule checks, Vitest and the production build. Playwright runs separately.

## Operate the member area

### Prepare the first administrator

Run `pnpm admin:create admin@example.com "Local Admin"` with your own address and name. The script prompts for a password. To promote an existing buyer, have them set a password and sign in once, then run `pnpm admin:make buyer@example.com` with their address. Sign in again and enable two-factor authentication at `/admin/seguranca` to access the rest of `/admin`.

At `/admin/produtos`, set the product name, hostnames (one per line), sender, colors, heading font, logo and favicon. The app checks contrast ratios of 4.5:1 for text and 3:1 for accents. Upload PNG or WebP images up to 1 MB. The favicon also accepts ICO.

### Store files and configure email

Use one private Cloudflare R2 bucket for brand assets, covers, audio and PDFs. Configure the bucket credentials and upload permissions in [local setup](docs/onboarding.md). Follow the [upload instructions](docs/onboarding.md#upload-files-to-r2-manual-not-done-by-code) for object keys and commands. After checking access, the [file service](src/server/files.ts) issues a signed URL valid for five minutes.

Upload the PNG logo and favicon through the admin panel or copy them to the product's brand folder. Configure a verified sending domain, `RESEND_API_KEY`, `EMAIL_FROM` and the product sender for welcome and password emails.

### Connect Cakto

In **Integrações > Webhooks** (Integrations > Webhooks), select **V1**. Set the endpoint to `https://app.example.com/api/webhooks/cakto` using your own host. Store the webhook secret in `CAKTO_WEBHOOK_SECRET`.

Subscribe to the events the [gateway adapter](src/server/gateways/cakto) handles:

`purchase_approved`, `refund`, `chargeback`, `subscription_renewed`, `subscription_late_recovered`, `subscription_resumed`, `subscription_renewal_refused`, `subscription_late`, `subscription_paused`, `subscription_canceled`.

Review and retry failed deliveries in `/admin`. A renewal after a refund produces `subscription_refunded`. Refunds and chargebacks also request cancellation through Cakto.

For cancellations from `/conta`, create an API key under **Integrações > API** (Integrations > API). See [Cakto API permissions](docs/onboarding.md#cakto-api-key) for scopes and environment variables.

### Deploy and switch traffic

1. Set the production variables from [.env.example](.env.example) on the host. Keep `DEV_PRODUCT_SLUG` and `E2E` local. Set `ADMIN_HOST` for the dedicated admin domain.
2. On a VPS, run `pnpm build` and `pnpm start` (optional `--port`). Forward the original host with `proxy_set_header Host $host;` in nginx. Follow the [proxy and firewall instructions](docs/onboarding.md#deploy-header-trust). On Vercel, configure the same variables and use the PostgreSQL URL for that environment.
3. Set `products.hosts` to the buyer-facing domain and test a purchase. Check that the welcome email links to the correct host.
4. Map your own offer IDs and checkout links to the live product. Verify its media and release dates before accepting payments.
5. Verify the webhook and delivery link. Follow the [buyer migration guide](docs/onboarding.md) to preserve original purchase dates.

## Project documentation

[Product scope](PRODUCT.md) · [Onboarding](docs/onboarding.md) · [Architecture](docs/architecture.md) · [Design](docs/design.md) · [Quality checks](docs/quality.md) · [Setup records](docs/setup.md) · [Agent instructions](AGENTS.md)
