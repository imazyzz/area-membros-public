# Área de membros multi-produto — Plano de implementação

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Um app Next.js único que entrega o conteúdo comprado de vários infoprodutos com login individual, acesso liberado por webhook da Cakto, arquivos por URL assinada e painel de admin protegido no servidor.

**Architecture:** Next.js App Router com Server Components e Server Actions; toda regra de acesso mora em `src/server/` (funções puras + Drizzle). O produto é resolvido pelo hostname no layout raiz, que injeta os tokens de tema como CSS variables. Checkouts entram por `/api/webhooks/[gateway]` → adaptador do gateway (verifica e traduz) → núcleo agnóstico (`processInternalEvent`). Autenticação é Better Auth com sessões no banco.

**Tech Stack:** Base do Vibe Coding Toolkit (prompt 11, revisão `21b71b68679c11184f49c23168852014bf6dde8b`): Next.js estável (App Router, TypeScript strict, Tailwind, ESLint com teto de 350 linhas), pnpm, Drizzle ORM + `pg`, Zod, `server-only`, Pino. Acrescentados por este plano: Better Auth (+ plugin `twoFactor`, `nextCookies`), Resend, `@aws-sdk/client-s3` + `@aws-sdk/s3-request-presigner` (R2), zod, Vitest + `@electric-sql/pglite` (banco em memória nos testes), Playwright (smoke final).

**Spec:** `docs/superpowers/specs/2026-11-04-area-membros-design.md`

## Global Constraints

- Postgres via Drizzle. Só `DATABASE_URL` muda entre Neon e VPS. Nenhum recurso exclusivo do Neon; nada de `@neondatabase/serverless`.
- Deve rodar com `next start` numa VPS. Nada exclusivo da Vercel além de ler headers de geo quando presentes.
- Segredos só em env: `DATABASE_URL`, `BETTER_AUTH_SECRET`, `BETTER_AUTH_URL`, `CAKTO_WEBHOOK_SECRET`, `CAKTO_CLIENT_ID`, `CAKTO_CLIENT_SECRET`, `R2_ACCOUNT_ID`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`, `R2_BUCKET`, `RESEND_API_KEY`, `EMAIL_FROM`, `DEV_PRODUCT_SLUG` (só dev). `.env.example` lista todas, sem valores. Nenhuma é `NEXT_PUBLIC_`.
- Locales: `pt-BR` (agora), `es`, `en` (previstos). Todo texto de interface e e-mail vem de `src/i18n/messages/<locale>.ts`. Nenhuma string de UI solta em componente.
- Todo valor monetário é gravado com a moeda ao lado (`amount_cents integer` + `currency char(3)`).
- Papel admin só no banco (`users.role`, `input: false` no Better Auth). Nenhuma decisão de permissão no cliente. Não admin recebe `notFound()` (404) em toda página, action e rota de admin.
- URL de arquivo: só gerada no servidor, só para quem tem acesso, validade `300` segundos.
- Limite de sessões simultâneas: `2` (a mais antiga cai).
- Copy: sem promessa de cura, prazo de resultado, escassez falsa, depoimento falso, culpa ou ameaça — inclusive nos textos de itens bloqueados e no modal de cancelamento.
- Fora de escopo: cadastro público, adaptadores Stripe/Hotmart/Kirvano (só a interface), player de vídeo, seletor de idioma para membro, import CSV.

## Convenções da base (toolkit) — valem para todas as tasks

- Banco: `getDb()` de `@/db` (pool `pg` lazy e limitado, do template). Nunca instanciar `Pool` fora de `src/db/index.ts`. Nenhum import pode exigir credencial: `pnpm build`, lint e testes rodam sem `.env.local`.
- Env: schemas em `src/lib/env-schema.ts`, um getter por variável em `src/lib/env.ts` (`getDatabaseUrl()`, `getCaktoWebhookSecret()`, …) usando `parseEnv(key, value, schema)` — erro cita só o nome da variável.
- Log: `logger` de `@/lib/logger` (Pino). Nunca logar corpo de webhook, `secret`, token, cookie, URL assinada ou e-mail completo.
- Schema em `src/db/schema/*.ts` re-exportado por `src/db/schema/index.ts`; SQL em `drizzle/` via `pnpm db:generate`; aplicar só com `pnpm db:migrate` em destino autorizado.
- Testes: Vitest em `src/**/*.test.ts`. Testes com banco usam `src/test/db.ts` (PGlite + migrations) e `vi.mock('@/db', …)` para `getDb` devolver o PGlite.
- Nenhum arquivo acima de 350 linhas (regra de lint). Arquivos grandes do plano se dividem por responsabilidade.
- Better Auth é lazy: `getAuth()` memoizado em `src/server/auth.ts`; a rota `api/auth/[...all]` chama `toNextJsHandler(getAuth())` dentro do handler. Onde o plano escreve `auth.api`, ler `getAuth().api`.
- Gate de cada task: `pnpm check` (lint, lint:typed, typecheck, test, build) verde antes do commit. Atualizar o documento responsável (`docs/architecture.md`, `docs/quality.md`, …) na mesma task quando comportamento, comando ou schema mudar.

## Decisões do construtor (registradas aqui, valem para todas as tasks)

- **Produto = ecossistema.** `products` é o ecossistema. Trilha, Módulo do Mês e bumps são `offerables` desse produto, mesmo sendo produtos separados na Cakto. "Produto ligado" = offerable do mesmo produto.
- **Granularidade de acesso = módulo.** `offerable_modules` liga offerable → módulos. Liberação avulsa do admin cria `entitlements` com `module_id` em vez de `offerable_id`.
- **Bônus por dias:** `modules.drip_days` (Material extra = `8`), contado de `entitlements.started_at` do offerable que libera o módulo (admin pode informar a data original).
- **Módulos mensais:** `modules.kind = 'monthly'` + `released_at`. Offerable com `grants_monthly = true` (Módulo do Mês) libera módulos mensais pela regra da assinatura.
- **Catálogo do MVP = seed versionado** (`scripts/seed-catalog.ts`), sem UI de catálogo.
- **Cakto:** webhook V1 (um pedido por entrega); o adaptador também aceita `data` em array (V2). Autenticidade pelo header `X-Cakto-Signature: v1=<hex HMAC-SHA256(secret, "{X-Cakto-Timestamp}.{corpo cru}")>`, tolerância `300` s. Chave de idempotência: `${event}:${data.id}:${data.subscription_period ?? ''}`.
- **Resposta do webhook:** sempre `200` depois de gravar o evento (a Cakto não retenta não-2xx); falha de processamento vira `status = 'error'` visível no admin com botão de reprocessar. Assinatura inválida: `401`. E-mails saem em `after()` para não estourar o timeout de 8 s.
- **Link de senha:** Better Auth `requestPasswordReset` com `redirectTo` = `https://{host do produto}/definir-senha` (boas-vindas) ou `/redefinir-senha` (esqueci). O callback `sendResetPassword` escolhe o template pelo path do `callbackURL` e monta o link `https://{host}{path}?token={token}`. Validade do token: `86400` s.
- **Limiar de compartilhamento:** constante `SHARING_RULES` em `src/server/admin/sharing.ts` (janela 72 h; sinaliza se dispositivos > 3, IPs > 4 ou países > 1).
- **MRR:** assume cobrança mensal. `shortcut: MRR soma amount sem normalizar recurrence_period, normalizar quando houver plano não mensal`.

## Review Focus

1. **Pré-chargeback e MED do Pix** chegam como evento `chargeback` (inclusive `status: "MED"`). A regra bloqueia a conta; o admin precisa ver o motivo e desbloquear em um clique. Teste em Task 8 e Task 17.
2. **Mesmo e-mail com maiúsculas/espaços diferentes** entre compras (Cakto manda `Joao@Example.test `). Deve cair no mesmo usuário. Teste em Task 8 (`normalizeEmail`).
3. **Comprador do bump antes do principal chegar** (entregas fora de ordem; o bump referencia `parent_order`). O bump libera normalmente; reembolso do principal depois ainda revoga o bump. Teste em Task 8.
4. **Sessão aberta de quem levou chargeback ou foi revogado.** O acesso deve cair na próxima requisição, não no fim da sessão. Teste em Task 8 (sessões apagadas) e Task 12 (URL de arquivo negada após revogação).
5. **Item sem arquivo no idioma do membro** (ex.: comprador `es` antes de existir áudio em espanhol): aparece "Em breve", nunca 500 nem fallback silencioso para pt-BR. Teste em Task 12 e Task 13.

---

## Estrutura de arquivos

```
src/
  lib/{env-schema,env,logger,utils}.ts  base do toolkit (env ganha os getters deste app)
  db/index.ts                    getDb() (template)
  db/schema/{auth,catalog,commerce,logs,index}.ts
  i18n/messages/{pt-BR,es,en}.ts dicionários
  i18n/index.ts                  t(), Locale
  theme/tokens.ts                tipos, fontes permitidas, contrastRatio, validateTheme
  server/product.ts              getProductByHost, currentProduct
  server/auth.ts                 betterAuth config
  server/session.ts              requireMember, requireAdmin
  server/email/{send.ts,templates.ts}
  server/access.ts               resolveModuleAccess (pura) + getMemberCatalog
  server/commerce.ts             processInternalEvent e comandos
  server/gateways/types.ts       GatewayAdapter
  server/gateways/cakto/{adapter.ts,api.ts}
  server/gateways/index.ts       registry
  server/webhooks.ts             handleWebhook, reprocessWebhook
  server/files.ts                signedFileUrl
  server/access-log.ts           recordAccess, geoFromHeaders
  server/admin/{people.ts,sharing.ts,metrics.ts,audit.ts}
  app/layout.tsx                 resolve produto + injeta tema
  app/(auth)/{entrar,esqueci,definir-senha,redefinir-senha}/page.tsx
  app/(member)/{page.tsx,modulo/[id]/page.tsx,trilha/page.tsx,conta/page.tsx,conta/seguranca/page.tsx}
  app/admin/{layout.tsx,page.tsx,pessoas/...,assinaturas,webhooks,auditoria,compartilhamento}
  app/api/auth/[...all]/route.ts
  app/api/webhooks/[gateway]/route.ts
  app/api/files/[itemId]/route.ts
scripts/seed-catalog.ts, scripts/catalog/produto-base/*.json, scripts/make-admin.ts
src/test/db.ts              PGlite + migrations, factories
```

---

### Task 1: Base pelo Vibe Coding Toolkit (prompt 11) + harness de teste com banco

**Files:**
- Create: tudo que o prompt 11 gera (Next app, `PRODUCT.md`, `README.md`, `AGENTS.md`, `CLAUDE.md`, `docs/{architecture,design,onboarding,quality,setup}.md`, `src/lib/*`, `src/db/index.ts`, `src/db/schema/index.ts`, `drizzle.config.ts`, `vitest.config.mts`, `eslint.config.mjs`, `eslint-rules/`, skills locais + `skills-lock.json`)
- Create (deste plano): `src/test/db.ts`, `src/test/db.test.ts`, `src/lib/env.test.ts` (estender o do template)
- Modify: `src/lib/env-schema.ts`, `src/lib/env.ts`, `.env.example`

**Interfaces:**
- Produces: `getDb()`, `closeDatabase()` (template); getters de env para cada variável das Global Constraints; `createTestDb(): Promise<{ db; close(): Promise<void> }>` que aplica `drizzle/` em PGlite; scripts `pnpm check`, `test`, `build`, `db:generate`, `db:migrate`.

- [ ] **Step 1:** Executar o prompt 11 (`docs/prompts/11-next-project-bootstrap.md` do toolkit, na revisão `21b71b68679c11184f49c23168852014bf6dde8b`) nesta raiz, com a descrição do projeto = seções "Intenção", "Objetivos", "Fora de escopo" e "Restrições" da spec; `PRODUCT.md` aponta para a spec em vez de duplicá-la. Autenticação: Better Auth (decisão da spec). Restrições ao executar: não instalar Git hooks, não publicar, não migrar banco, não implementar o produto (só a base). Pendências externas da spec ficam como "pending" no `PRODUCT.md`.
- [ ] **Step 2:** Instalar as dependências deste plano: `pnpm add better-auth resend @aws-sdk/client-s3 @aws-sdk/s3-request-presigner` e `pnpm add -D @electric-sql/pglite @playwright/test`.
- [ ] **Step 3: Testes que falham:**
  - `src/lib/env.test.ts`: para cada variável das Global Constraints, o getter lança `Invalid or missing environment variable: <NOME>` quando ausente e a mensagem não contém o valor; `.env.example` lista exatamente essas chaves (+ `DATABASE_URL_UNPOOLED`, `LOG_LEVEL` do template), todas sem valor.
  - `src/test/db.test.ts`: `createTestDb()` sobe, executa `select 1` e fecha.
- [ ] **Step 4:** `pnpm vitest run src/lib/env.test.ts src/test/db.test.ts` → FAIL.
- [ ] **Step 5:** Implementar getters, `.env.example` e `src/test/db.ts` (`drizzle-orm/pglite` + `migrate` de `drizzle-orm/pglite/migrator`; com `drizzle/` ainda vazio, só cria o banco).
- [ ] **Step 6:** `pnpm check` → verde; `docs/setup.md` registra revisão do toolkit, versões e resultados.
- [ ] **Step 7:** Commit `chore: bootstrap with vibe-coding-toolkit prompt 11 and db test harness`.

### Task 2: Schema e migrations

**Files:**
- Create: `src/db/schema/{auth,catalog,commerce,logs}.ts` + `src/db/schema/index.ts` (re-export), `drizzle/0000_*.sql` (gerado), `src/test/schema.test.ts`

**Interfaces:**
- Produces (nomes de tabela/coluna usados por todas as tasks seguintes; Better Auth exige `user`, `session`, `account`, `verification`, `twoFactor` — usar o schema que `npx @better-auth/cli generate` produz e acrescentar colunas):
  - `users` (tabela do Better Auth `user`): `+ role text default 'member'` (`'member'|'admin'`), `+ locale text default 'pt-BR'`, `+ blockedAt timestamp null`, `+ blockedReason text null`.
  - `products`: `id`, `slug unique`, `name`, `hosts text[]`, `theme jsonb` (tipo `ThemeTokens` da Task 3), `emailFrom text null`.
  - `offerables`: `id`, `productId`, `slug`, `name`, `kind` (`'main'|'orderbump'|'upsell'|'downsell'|'subscription'`), `dependsOnOfferableId null`, `grantsMonthly boolean default false`. Unique `(productId, slug)`.
  - `modules`: `id`, `productId`, `slug`, `position int`, `title jsonb` (por locale), `description jsonb`, `coverKey text null`, `kind` (`'standard'|'monthly'|'trail'|'bonus'`), `releasedAt timestamp null`, `dripDays int null`.
  - `offerable_modules`: `(offerableId, moduleId)` PK.
  - `content_items`: `id`, `moduleId`, `position`, `type` (`'pdf'|'audio'|'video'`), `title jsonb`, `body jsonb null` (tarefa da Trilha).
  - `content_files`: `(itemId, locale)` PK, `r2Key`.
  - `gateway_offers`: `gateway`, `externalOfferId`, `offerableId`, `locale`, `checkoutUrl`. Unique `(gateway, externalOfferId)`.
  - `entitlements`: `id`, `userId`, `offerableId null`, `moduleId null` (check: exatamente um), `source` (`'webhook'|'admin'`), `status` (`'active'|'revoked'`), `startedAt`, `revokedAt null`, `revokeReason null`, `gateway null`, `transactionRef null`. Unique `(userId, offerableId, transactionRef)`.
  - `subscriptions`: `id`, `userId`, `offerableId`, `gateway`, `externalId unique`, `status` (`'active'|'past_due'|'canceled'|'refunded'`), `amountCents`, `currency`, `startedAt`, `nextChargeAt null`, `pastDueAt null`, `canceledAt null`, `accessUntil null`.
  - `webhook_events`: `id`, `gateway`, `externalId`, `eventType`, `payload jsonb`, `status` (`'received'|'ok'|'error'|'ignored'`), `error text null`, `receivedAt`, `processedAt null`. Unique `(gateway, externalId)`.
  - `access_logs`: `id`, `userId`, `sessionId`, `ip`, `country null`, `city null`, `userAgent`, `createdAt`. Índice `(userId, createdAt)`.
  - `audit_log`: `id`, `actorId`, `action text`, `targetUserId null`, `details jsonb`, `createdAt`.
  - `progress`: `(userId, itemId)` PK, `positionSec int default 0`, `completed boolean default false`, `score int null` (0–10, Trilha), `updatedAt`.

- [ ] **Step 1: Teste que falha** — `src/test/schema.test.ts`: aplica migrations no PGlite e verifica: inserir dois `webhook_events` com o mesmo `(gateway, externalId)` lança erro de unique; dois `gateway_offers` `('cakto','oferta_exemplo_1')` lança; `entitlements` com `offerableId` e `moduleId` ambos nulos lança (check); `progress.score = 11` lança (check `score between 0 and 10`).
- [ ] **Step 2:** `pnpm vitest run src/test/schema.test.ts` → FAIL.
- [ ] **Step 3:** Escrever `src/db/schema/{auth,catalog,commerce,logs}.ts` + `src/db/schema/index.ts` (re-export); `pnpm db:generate`.
- [ ] **Step 4:** `pnpm vitest run src/test/schema.test.ts` → PASS.
- [ ] **Step 5:** Commit `feat(db): domain schema and migrations`.

### Task 3: Tema por produto e resolução por hostname

**Files:**
- Create: `src/theme/tokens.ts`, `src/server/product.ts`, `src/test/theme.test.ts`, `src/test/product.test.ts`
- Modify: `src/app/layout.tsx`

**Interfaces:**
- Produces:
  - `type ThemeTokens = { accent: string; background: string; surface: string; text: string; logoKey: string; faviconKey: string; headingFont: HeadingFont }` (cores `#rrggbb`).
  - `HEADING_FONTS = ['playfair', 'inter', 'lora'] as const` carregadas com `next/font/google` no layout.
  - `contrastRatio(a: string, b: string): number` (fórmula WCAG 2.x de luminância relativa).
  - `validateTheme(t): { ok: true } | { ok: false; errors: string[] }` — texto/fundo ≥ `4.5`, destaque/fundo ≥ `3`.
  - `getProductByHost(host: string): Promise<Product | null>` (ignora porta; em `localhost` usa `getDevProductSlug()`).
  - `currentProduct(): Promise<Product>` (lê `headers().get('host')`, `notFound()` se nulo).

- [ ] **Step 1: Testes que falham:**

```ts
expect(contrastRatio('#ffffff', '#000000')).toBeCloseTo(21, 1);
expect(contrastRatio('#ff4500', '#050505')).toBeGreaterThan(3);
expect(validateTheme(DEFAULT_THEME)).toEqual({ ok: true });
expect(validateTheme({ ...DEFAULT_THEME, text: '#777777', background: '#808080' }).ok).toBe(false);
// product.test.ts
expect((await getProductByHost('app.example.test:443'))?.slug).toBe('produto-base');
expect(await getProductByHost('desconhecido.com')).toBeNull();
```

`DEFAULT_THEME` (exportado de `src/theme/tokens.ts`): `accent '#ff4500'`, `background '#050505'`, `surface '#111111'`, `text '#f5f2f0'`, `headingFont 'playfair'`, `logoKey 'produto-base/brand/logo.png'`, `faviconKey 'produto-base/brand/favicon.png'`.
- [ ] **Step 2:** Rodar → FAIL.
- [ ] **Step 3:** Implementar. No `layout.tsx`: `const p = await currentProduct()`; `<html style={{ '--accent': …, '--bg': …, '--surface': …, '--fg': … }} className={font[p.theme.headingFont].variable}>`. Server Component, sem script de tema no cliente (sem flash). Tailwind usa as variables (`bg-[var(--bg)]` ou `@theme` mapeando).
- [ ] **Step 4:** Rodar → PASS.
- [ ] **Step 5:** Commit `feat: per-product theme tokens resolved by hostname`.

### Task 4: i18n

**Files:**
- Create: `src/i18n/index.ts`, `src/i18n/messages/pt-BR.ts`, `es.ts`, `en.ts`, `src/test/i18n.test.ts`

**Interfaces:**
- Produces: `LOCALES = ['pt-BR','es','en'] as const`, `type Locale`, `t(locale: Locale, key: MessageKey, vars?: Record<string,string|number>): string` (substitui `{nome}`), `pick(locale, jsonbField): string | null` para os campos `title/description/body` do catálogo. `pt-BR.ts` é a fonte de `MessageKey`. `es` e `en` têm as mesmas chaves, com o texto em pt-BR até haver tradução; o teste só cobra paridade de chaves.

- [ ] **Step 1: Testes que falham:** paridade de chaves entre os três arquivos; `t('pt-BR','bonus.countdown',{dias:3})` contém `3`; `pick('es', { 'pt-BR': 'Olá' })` retorna `null` (sem fallback silencioso).
- [ ] **Step 2:** Rodar → FAIL. **Step 3:** Implementar. **Step 4:** Rodar → PASS.
- [ ] **Step 5:** Commit `feat: i18n dictionaries and helpers`.

### Task 5: Autenticação (Better Auth)

**Files:**
- Create: `src/server/auth.ts`, `src/lib/auth-client.ts`, `src/app/api/auth/[...all]/route.ts`, `src/server/session.ts`, `src/app/(auth)/entrar/page.tsx`, `esqueci/page.tsx`, `definir-senha/page.tsx`, `redefinir-senha/page.tsx`, `src/test/auth.test.ts`

**Interfaces:**
- Consumes: `getDb`, getters de env, `getProductByHost`, `t`, `sendPasswordEmail` (Task 6 — nesta task, injetar via `setPasswordMailer(fn)` para o teste; Task 6 registra o real).
- Produces:
  - `auth` com: `emailAndPassword: { enabled: true, disableSignUp: true, resetPasswordTokenExpiresIn: 86400, revokeSessionsOnPasswordReset: true, sendResetPassword }`; `user.additionalFields` `role`, `locale`, `blockedAt` todos `input: false`; `trustedOrigins: async () => todos os products.hosts como https://`; plugins `[twoFactor(), nextCookies()]` (`nextCookies` por último); `databaseHooks.session.create.before` recusa se `blockedAt` (lança `APIError('FORBIDDEN')`); `databaseHooks.session.create.after` apaga sessões do usuário além das `2` mais recentes.
  - `requireMember(): Promise<{ user, session, product }>` — sem sessão → `redirect('/entrar')`; relê o usuário no banco; `blockedAt` → apaga sessão e `redirect('/entrar?bloqueado=1')`.
  - `getMember(): Promise<{ user, session } | null>` — mesma checagem sem redirect, para rotas de API (bloqueado → `null`).
  - `requireAdmin(): Promise<{ user, session }>` — sem sessão, ou `role !== 'admin'` lido do banco → `notFound()`; admin sem `twoFactorEnabled` → `redirect('/conta/seguranca')`.
  - `sendAccessEmail(userId: string, kind: 'welcome'|'reset', host: string): Promise<void>` — chama `auth.api.requestPasswordReset({ body: { email, redirectTo: \`https://${host}/${kind === 'welcome' ? 'definir-senha' : 'redefinir-senha'}\` } })`.

- [ ] **Step 1: Testes que falham** (`src/test/auth.test.ts`, PGlite, `auth.api` direto):
  - `auth.api.signUpEmail(...)` rejeita (cadastro desligado).
  - Usuário com senha: 3 `signInEmail` seguidos → restam 2 sessões e a primeira não existe mais.
  - Usuário com `blockedAt` preenchido: `signInEmail` rejeita.
  - `signUpEmail`/`updateUser` com `role: 'admin'` no body não muda `role` (continua `member`).
  - `sendAccessEmail(id,'welcome','app.example.test')` chama o mailer com `kind 'welcome'` e link que começa com `https://app.example.test/definir-senha?token=`.
- [ ] **Step 2:** Rodar → FAIL. **Step 3:** Implementar config, hooks, `session.ts` e as 4 páginas (formulários client chamando `authClient.signIn.email`, `authClient.requestPasswordReset`, `authClient.resetPassword({ newPassword, token })`; textos via `t`). A página `/esqueci` sempre mostra a mesma mensagem, exista ou não o e-mail.
- [ ] **Step 4:** Rodar → PASS.
- [ ] **Step 5:** Commit `feat(auth): email/password with session limit, block and admin 2FA guard`.

### Task 6: E-mails transacionais

**Files:**
- Create: `src/server/email/templates.ts`, `src/server/email/send.ts`, `src/test/email.test.ts`
- Modify: `src/server/auth.ts` (registrar o mailer real)

**Interfaces:**
- Consumes: `t`, `Product.theme`, `getResendApiKey()`, `getEmailFrom()`.
- Produces: `renderEmail(kind: 'welcome'|'reset'|'new_content', { locale, product, link, name }): { subject, html, text }`; `sendEmail(to, rendered, from?)` (Resend; em `NODE_ENV=test` grava num array `sentEmails` exportado em vez de enviar); `sendPasswordEmail({ user, kind, link, product })`.

- [ ] **Step 1: Testes que falham:** `renderEmail('welcome', { locale:'pt-BR', product: baseProduct, link:'https://x/y', name:'Ana' })` → `html` contém `https://x/y`, `#ff4500` e a URL do logo; `subject` igual a `t('pt-BR','email.welcome.subject')`; `text` sem HTML. `new_content` idem. `from` usa `product.emailFrom ?? getEmailFrom()`.
- [ ] **Step 2:** FAIL. **Step 3:** Implementar com template string simples (sem lib de e-mail); escapar `name`. **Step 4:** PASS.
- [ ] **Step 5:** Commit `feat(email): localized transactional templates with product branding`.

### Task 7: Motor de acesso

**Files:**
- Create: `src/server/access.ts`, `src/test/access.test.ts`

**Interfaces:**
- Produces:
  - Pura: `resolveModuleAccess(input: { now: Date; modules: ModuleRow[]; entitlements: ActiveEntitlement[]; offerableModules: {offerableId, moduleId}[]; monthlyOfferableIds: string[]; subscriptions: SubRow[] }): Map<moduleId, ModuleAccess>` onde `ModuleAccess = { state: 'open' } | { state: 'locked'; offerableId: string | null } | { state: 'drip'; opensAt: Date }`.
  - Banco: `getMemberCatalog(userId, productId, locale): Promise<CatalogModule[]>` (módulos ordenados, acesso, link de compra = `gateway_offers.checkoutUrl` do offerable no locale do usuário, itens com `hasFile` no locale).
  - `canAccessItem(userId, itemId): Promise<{ ok: true; r2Key: string } | { ok: false }>`.

Regras (cada uma é um teste):
- Módulo `standard`/`trail`/`bonus` aberto se existe entitlement ativo de um offerable ligado a ele, ou entitlement avulso com `moduleId`.
- `dripDays`: abre em `startedAt + dripDays` dias do entitlement que o libera; antes disso `drip` com `opensAt`.
- `monthly`: com assinatura `active` do offerable `grantsMonthly`, abre todo módulo com `releasedAt <= now`. Com `canceled`, abre só `releasedAt <= accessUntil`. Com `past_due`, abre só `releasedAt <= pastDueAt`. Sem assinatura ou `refunded`: `locked`.
- Módulo `monthly` com `releasedAt > now`: não aparece na lista.
- `locked.offerableId` = primeiro offerable (por `kind`: main, upsell, downsell, subscription, orderbump) que liberaria o módulo.

- [ ] **Step 1: Testes que falham** para cada regra acima, com datas fixas (`now = 2026-12-01`, módulo mensal lançado em `2026-10-01` aberto para quem assinou em `2026-11-15`; cancelado com `accessUntil 2026-11-30` não abre módulo lançado `2026-12-01`; Bonus com `startedAt 2026-11-25` → `drip` até `2026-12-03`).
- [ ] **Step 2:** FAIL. **Step 3:** Implementar (pura primeiro, depois as consultas). **Step 4:** PASS.
- [ ] **Step 5:** Commit `feat: module access rules (entitlements, drip, monthly subscription)`.

### Task 8: Núcleo de comércio (agnóstico de gateway)

**Files:**
- Create: `src/server/commerce.ts`, `src/test/commerce.test.ts`

**Interfaces:**
- Consumes: `sendAccessEmail` (Task 5), `sendEmail`/`renderEmail('new_content')` (Task 6).
- Produces:

```ts
type InternalEvent =
  | { type: 'purchase_approved'; gateway: string; transactionRef: string; externalOfferId: string;
      customer: { email: string; name: string }; amountCents: number; currency: string; paidAt: Date;
      subscription?: { externalId: string; nextChargeAt: Date | null } }
  | { type: 'refunded' | 'chargeback'; gateway: string; transactionRef: string; externalOfferId: string; customerEmail: string }
  | { type: 'subscription_renewed' | 'subscription_past_due' | 'subscription_canceled';
      gateway: string; subscriptionExternalId: string; at: Date; nextChargeAt: Date | null };
type ProcessResult = { status: 'ok' } | { status: 'error'; error: string };
processInternalEvent(e: InternalEvent, deps?: { after?: (fn) => void }): Promise<ProcessResult>
normalizeEmail(s: string): string  // trim + lowercase
grantByAdmin(args: { actorId, userId, offerableIds: string[], moduleIds: string[], startedAt?: Date }): Promise<void>
revokeEntitlement(args: { actorId, entitlementId, reason }): Promise<void>
```

Comportamento (cada linha é um teste):
- `purchase_approved` com oferta desconhecida → `{ status:'error', error: 'unknown_offer:cakto:xyz' }`, nada criado.
- Primeira compra: cria usuário (`locale` da oferta, e-mail normalizado), entitlement `source 'webhook'` com `transactionRef`, agenda e-mail `welcome`. Mesmo evento processado duas vezes → um entitlement só (unique).
- Usuário existente (e-mail `' Ana@Example.test '` vs `'ana@example.test'`) → só novo entitlement, e-mail `new_content`. Não muda `locale`.
- Com `subscription` → upsert em `subscriptions` (`status 'active'`, valor, moeda, `nextChargeAt`).
- `refunded` de bump → revoga só o entitlement daquela `transactionRef`.
- `refunded` do principal → revoga o principal e todo entitlement ativo do usuário cujo offerable tem `dependsOnOfferableId` = principal (inclusive bump que chegou antes do principal). Se o offerable for assinatura, `subscriptions.status = 'refunded'`.
- `chargeback` → `users.blockedAt = now`, `blockedReason = 'chargeback:<transactionRef>'`, revoga todos os entitlements ativos, apaga todas as sessões.
- `subscription_renewed` → `active`, limpa `pastDueAt`, atualiza `nextChargeAt`.
- `subscription_past_due` → `past_due`, `pastDueAt = at` (não sobrescreve se já preenchido).
- `subscription_canceled` → `canceled`, `canceledAt = at`, `accessUntil = nextChargeAt ?? at`.
- `grantByAdmin`/`revokeEntitlement` escrevem `audit_log`.

- [ ] **Step 1:** Testes que falham (lista acima). **Step 2:** FAIL. **Step 3:** Implementar em transação Drizzle por evento; e-mails via `deps.after ?? ((fn) => fn())`. **Step 4:** PASS.
- [ ] **Step 5:** Commit `feat: gateway-agnostic commerce events (grant, refund, chargeback, subscription)`.

### Task 9: Interface de adaptador + adaptador Cakto

**Files:**
- Create: `src/server/gateways/types.ts`, `src/server/gateways/index.ts`, `src/server/gateways/cakto/adapter.ts`, `src/server/gateways/{stripe,hotmart,kirvano}/README.md` (uma linha: "não implementado"), `src/test/fixtures/cakto/*.json`, `src/test/cakto-adapter.test.ts`

**Interfaces:**
- Produces:

```ts
interface GatewayAdapter {
  name: string;
  verify(req: { rawBody: string; headers: Headers }): boolean;
  translate(rawBody: string): Array<{ externalId: string; eventType: string; event: InternalEvent | null }>; // null = ignorado
}
getAdapter(name: string): GatewayAdapter | null
```

Mapeamento Cakto (`event` → interno): `purchase_approved` → `purchase_approved`; `refund` → `refunded`; `chargeback` → `chargeback`; `subscription_renewed`, `subscription_late_recovered`, `subscription_resumed` → `subscription_renewed`; `subscription_renewal_refused`, `subscription_late`, `subscription_paused` → `subscription_past_due`; `subscription_canceled` → `subscription_canceled`; todo o resto (incl. `checkout_abandonment`, `refund_requested`, `pix_gerado`, `subscription_created`) → `null`.
Campos: `transactionRef = data.id`, `externalOfferId = data.offer.id`, `customer = data.customer`, `amountCents = Math.round(data.amount * 100)`, `currency = data.currency`, `paidAt = data.paidAt`, `subscription.externalId = data.subscription.id`, `nextChargeAt = data.subscription.next_payment_date`, `at` = `canceledAt ?? createdAt`. `data` array → um item por elemento. `externalId = \`${event}:${data.id}:${data.subscription_period ?? ''}\``. `checkout_abandonment` não tem `data.id`: `externalId = \`checkout_abandonment:${data.customerEmail}:${data.offer.id}:${data.createdAt}\``.

- [ ] **Step 1:** Capturar fixtures: com a credencial configurada, usar `cakto_call` `webhook_event_test_create` (ou "Testar Webhook" no painel) para `purchase_approved`, `refund`, `chargeback`, `subscription_canceled`, `subscription_late`; salvar os corpos em `src/test/fixtures/cakto/`. Ajustar o mapeamento de `data.subscription` se os nomes reais diferirem dos acima (o payload de teste sempre preenche `subscription`; nas fixtures de compra única, trocar por `null`). Acrescentar `purchase_approved_v2_array.json` (`data` = [principal, bump com `offer_type: 'orderbump'`]).
- [ ] **Step 2: Testes que falham:**
  - `verify` aceita assinatura `v1=` calculada com `CAKTO_WEBHOOK_SECRET` sobre `` `${ts}.${raw}` `` e `ts` = agora; rejeita assinatura errada, header ausente, `ts` 301 s no passado, e corpo alterado em 1 byte. Comparação com `timingSafeEqual` sem lançar em tamanhos diferentes.
  - `translate` de cada fixture produz o evento interno esperado; V2 array produz 2 itens; `pix_gerado` produz `event: null`; `amount: 37` → `amountCents: 3700`; `amount: 19.9` → `1990`.
- [ ] **Step 3:** FAIL. **Step 4:** Implementar. **Step 5:** PASS.
- [ ] **Step 6:** Commit `feat(gateways): adapter interface and Cakto adapter`.

### Task 10: Rota de webhook

**Files:**
- Create: `src/server/webhooks.ts`, `src/app/api/webhooks/[gateway]/route.ts`, `src/test/webhooks.test.ts`

**Interfaces:**
- Consumes: `getAdapter`, `processInternalEvent`.
- Produces: `handleWebhook(gateway: string, rawBody: string, headers: Headers): Promise<{ status: 200|401|404 }>`; `reprocessWebhook(eventId: string): Promise<ProcessResult>` (usada pela Task 20). Rota: `POST` lê `await req.text()` (corpo cru), chama `handleWebhook` com `after` do `next/server`, devolve `new Response(null, { status })`.

Fluxo: gateway desconhecido → 404. `verify` falso → grava `webhook_events` com `status 'error'`, `error 'invalid_signature'`, `externalId = 'invalid:' + randomUUID()` e responde 401. Para cada item de `translate`: `insert … on conflict (gateway, externalId) do nothing returning id`; nada retornado → pula (duplicado); `event null` → `ignored`; senão processa e grava `ok`/`error` + `processedAt`. Exceção no processamento → `error` com a mensagem, resposta ainda 200.

- [ ] **Step 1: Testes que falham:** assinatura válida → 200, usuário e entitlement criados, evento `ok`; mesma requisição de novo → 200, ainda 1 entitlement, 1 linha em `webhook_events`; assinatura inválida → 401, nada liberado, linha `error 'invalid_signature'`; oferta desconhecida → 200 e linha `error` com `unknown_offer`; `pix_gerado` → `ignored`; `reprocessWebhook` de um evento `error` depois de cadastrar a oferta → `ok` e entitlement criado.
- [ ] **Step 2:** FAIL. **Step 3:** Implementar. **Step 4:** PASS.
- [ ] **Step 5:** Commit `feat: webhook endpoint with signature check, idempotency and event log`.

### Task 11: Seed do catálogo do produto

**Files:**
- Create: `scripts/catalog/produto-base/*.json`, `scripts/seed-catalog.ts`, `scripts/make-admin.ts`, `src/test/seed.test.ts`
- Modify: `package.json` (scripts `db:migrate`, `db:seed`, `admin:make`)

**Interfaces:**
- Consumes: schema, `DEFAULT_THEME`.
- Produces: `seedCatalog(db): Promise<void>` idempotente (upsert por `slug`/chaves naturais). `scripts/make-admin.ts <email>` define `role='admin'` (único jeito de criar admin; não existe rota para isso).

Conteúdo de exemplo em `scripts/catalog/produto-base/`:
- Produto `produto-base`, `hosts` vazio até o dono definir o domínio (pendência), `theme = DEFAULT_THEME`.
- Offerables: `principal` (main), `trilha` (upsell, `dependsOn principal`), `modulo-do-mes` (subscription, `grantsMonthly`, `dependsOn principal`). Bumps: array `ORDER_BUMPS = []` com comentário apontando `order_bumps_retrieve` (IDs pendentes).
- Dez módulos comuns, um mensal, um bônus com liberação por prazo e uma trilha de prática. As chaves de arquivo ficam sob `produto-base/pt-BR/`.
- `gateway_offers`: `('cakto','oferta_exemplo_1') → principal, pt-BR, https://checkout.example.com/oferta_1`; `('cakto','oferta_exemplo_2') → trilha, pt-BR, https://checkout.example.com/oferta_2`; `('cakto','oferta_exemplo_3') → modulo-do-mes, pt-BR, https://checkout.example.com/oferta_3`.

- [ ] **Step 1: Testes que falham:** rodar `seedCatalog` duas vezes → contagens iguais; 13 módulos (10 standard + 1 monthly + bonus + trail); trail com 21 itens; 110 itens de áudio nos módulos 1–11; toda `content_files.r2Key` começa com `produto-base/pt-BR/`; `validateTheme(product.theme).ok`.
- [ ] **Step 2:** FAIL. **Step 3:** Implementar. **Step 4:** PASS.
- [ ] **Step 5:** Upload para o R2 (manual, fora do código): copiar PDFs de `entregaveis/pdf/` e MP3s do bucket atual para o bucket privado `R2_BUCKET` nas chaves do seed (`rclone copy` ou `wrangler r2 object put`). Documentar o comando no README (Task 21).
- [ ] **Step 6:** Commit `feat: versioned sample catalog seed and make-admin script`.

### Task 12: Arquivos por URL assinada

**Files:**
- Create: `src/server/files.ts`, `src/app/api/files/[itemId]/route.ts`, `src/test/files.test.ts`

**Interfaces:**
- Consumes: `getMember` (Task 5), `canAccessItem` (Task 7).
- Produces: `signedFileUrl(r2Key: string): Promise<string>` (S3 client com `endpoint https://${R2_ACCOUNT_ID}.r2.cloudflarestorage.com`, `region 'auto'`, `getSignedUrl(GetObjectCommand, { expiresIn: 300 })`). Rota `GET`: sem membro, sem acesso, item inexistente ou sem arquivo no locale → `404`; ok → `302` para a URL assinada com `Cache-Control: no-store`.

- [ ] **Step 1: Testes que falham:** sem sessão → 404; membro sem entitlement → 404; com entitlement → 302 e `Location` contém `X-Amz-Expires=300`; depois de `revokeEntitlement` a mesma sessão → 404; membro `es` num item só com arquivo `pt-BR` → 404; Bonus antes do dia 8 → 404.
- [ ] **Step 2:** FAIL. **Step 3:** Implementar. **Step 4:** PASS.
- [ ] **Step 5:** Commit `feat: short-lived signed file URLs gated by entitlement`.

### Task 13: Área do membro

**Files:**
- Create: `src/app/(member)/layout.tsx`, `page.tsx`, `modulo/[id]/page.tsx`, `trilha/page.tsx`, `src/components/{ModuleCard,LockedCard,AudioPlayer,ItemList,TrailDay}.tsx`, `src/server/progress.ts`, `src/test/progress.test.ts`, `e2e/member.spec.ts`

**Interfaces:**
- Consumes: `requireMember`, `getMemberCatalog`, `t`, `pick`, `/api/files/[itemId]`.
- Produces: server actions `saveProgress(itemId: string, positionSec: number, completed: boolean)`, `saveTrailDay(itemId: string, done: boolean, score: number | null)` — ambas chamam `requireMember` e `canAccessItem`, validam com zod (`positionSec >= 0`, `score` inteiro 0–10).

UI com os tokens do tema do produto:
- Home: lista de módulos do produto atual. Aberto → card com capa. `locked` → cadeado + botão "comprar" para `checkoutUrl` (abre em nova aba) com texto de `t('locked.cta')` sem preço inventado nem escassez. `drip` → contagem "libera em N dias".
- Módulo: itens em ordem; `pdf` → link para `/api/files/{id}` em nova aba; `audio` → toca no player único; sem arquivo no locale → "Em breve" desabilitado. `video` não renderiza nada.
- Player único fixo no rodapé, velocidade 1x/1.25x/1.5x/2x, salva posição a cada 15 s e no `pause`/`ended` (`completed = true` no `ended`), retoma da posição salva.
- Trilha: etapas ordenadas, marcação de conclusão e nota de 0 a 10.
- Acessibilidade: botões com `aria-label` vindo de `t`, foco visível, player operável por teclado.

- [ ] **Step 1: Testes que falham** (`src/test/progress.test.ts`): `saveProgress` sem acesso ao item → lança/retorna erro e não grava; com acesso grava e atualiza (upsert); `saveTrailDay` com `score 11` → rejeita.
- [ ] **Step 2:** FAIL. **Step 3:** Implementar actions e páginas. **Step 4:** PASS.
- [ ] **Step 5:** `e2e/member.spec.ts` (Playwright, `DEV_PRODUCT_SLUG=produto-base`, banco local seedado, usuário de teste com entitlement `principal`): login → vê módulo 1 aberto, Trilha com cadeado e link `https://checkout.example.com/oferta_2`; abre módulo 1 → link de PDF responde 302. Rodar `pnpm exec playwright test e2e/member.spec.ts` → PASS.
- [ ] **Step 6:** Commit `feat: member area (modules, locks, audio player, trail, server progress)`.

### Task 14: Registro de acessos e geolocalização

**Files:**
- Create: `src/server/access-log.ts`, `src/test/access-log.test.ts`
- Modify: `src/app/(member)/layout.tsx`

**Interfaces:**
- Produces: `geoFromHeaders(h: Headers): { ip: string; country: string | null; city: string | null }` — IP: `cf-connecting-ip` ?? primeiro de `x-forwarded-for` ?? `'unknown'`; país: `x-vercel-ip-country` ?? `cf-ipcountry`; cidade: `decodeURIComponent(x-vercel-ip-city)`; valor `XX`/`T1` → `null`. `recordAccess(userId, sessionId, h: Headers)`: insere em `access_logs` só se não houver registro da mesma sessão nos últimos 60 min.

- [ ] **Step 1: Testes que falham:** headers Vercel com `x-vercel-ip-city: S%C3%A3o%20Paulo` → `city 'São Paulo'`; só Cloudflare → país de `cf-ipcountry`; `recordAccess` duas vezes em 10 min → 1 linha; 61 min depois → 2 linhas.
- [ ] **Step 2:** FAIL. **Step 3:** Implementar; chamar no layout do membro. **Step 4:** PASS.
- [ ] **Step 5:** Commit `feat: access log with IP geolocation from edge headers`.

### Task 15: Cancelar assinatura pelo app

**Files:**
- Create: `src/server/gateways/cakto/api.ts`, `src/server/subscriptions.ts`, `src/app/(member)/conta/page.tsx`, `src/components/CancelSubscriptionDialog.tsx`, `src/test/cancel.test.ts`

**Interfaces:**
- Produces:
  - `caktoToken(): Promise<string>` — `POST https://api.cakto.com.br/public_api/token/` (`application/x-www-form-urlencoded`, `client_id`, `client_secret`); cache em memória até `expires_in - 60` s.
  - `caktoCancelSubscription(externalId: string): Promise<{ ok: true } | { ok: false; status: number; detail: string }>` — `POST https://api.cakto.com.br/public_api/subscriptions/{id}/cancel/` com `Authorization: Bearer`. `400` (já cancelada) conta como `ok` se o status local já for `canceled`.
  - Server action `cancelMySubscription(subscriptionId: string): Promise<{ accessUntil: Date } | { error: MessageKey }>` — `requireMember`; assinatura precisa ser do usuário e `active`/`past_due`; chama a Cakto; sucesso → `processInternalEvent({ type: 'subscription_canceled', at: now, nextChargeAt: sub.nextChargeAt, … })`. O webhook `subscription_canceled` que chegar depois é idempotente no efeito (mesmo `accessUntil`).

UI `/conta`: assinatura com status e próxima cobrança; botão "Cancelar assinatura" abre `<dialog>` com copy de retenção de `t('cancel.*')` listando os títulos dos próximos módulos mensais já cadastrados (ou texto genérico se nenhum), botão principal "Continuar assinando" e logo abaixo "Cancelar mesmo assim" sempre visível — no máximo um clique depois de abrir o modal. Depois: "Seu acesso continua até {data}".

- [ ] **Step 1: Testes que falham** (`fetch` mockado): cancelar assinatura de outro usuário → `{ error }` e nenhum `fetch`; própria → `fetch` para `/public_api/subscriptions/<externalId>/cancel/` com Bearer, status local `canceled`, `accessUntil = nextChargeAt`; Cakto `401` → `{ error: 'cancel.failed' }` e nada muda; token reutilizado em duas chamadas (1 `fetch` ao `/token/`).
- [ ] **Step 2:** FAIL. **Step 3:** Implementar (confirmar o contrato com `cakto_get_endpoint subscriptions_cancel` e o escopo `subscriptions` + `write` da chave). **Step 4:** PASS.
- [ ] **Step 5:** Commit `feat: click-to-cancel subscription with retention dialog`.

### Task 16: Guarda e layout do admin

**Files:**
- Create: `src/app/admin/layout.tsx`, `src/app/admin/page.tsx`, `src/server/admin/audit.ts`, `src/app/(member)/conta/seguranca/page.tsx`, `src/test/admin-guard.test.ts`

**Interfaces:**
- Consumes: `requireAdmin`.
- Produces: `audit(actorId, action, targetUserId | null, details)`; `adminAction(fn)` — wrapper que roda `requireAdmin()` antes de `fn` e passa `{ admin }`; **toda** server action de `src/server/admin/` é exportada via `adminAction`.

`/conta/seguranca`: ativar TOTP (`authClient.twoFactor.enable` → QR → `verifyTotp`), disponível para qualquer membro.

- [ ] **Step 1: Testes que falham:**
  - `requireAdmin` com membro → lança o erro de `notFound()` (`NEXT_HTTP_ERROR_FALLBACK;404`); sem sessão → idem; admin sem 2FA → redirect `/conta/seguranca`; admin com 2FA → retorna.
  - Teste estático: todo `page.tsx`/`layout.tsx` sob `src/app/admin/` contém `requireAdmin(` e todo `export` de `src/server/admin/*.ts` (exceto `audit`, `SHARING_RULES` e funções puras listadas) é criado por `adminAction(`. Falha nomeando o arquivo.
- [ ] **Step 2:** FAIL. **Step 3:** Implementar. **Step 4:** PASS.
- [ ] **Step 5:** Commit `feat(admin): server-side admin guard, 2FA requirement and audit helper`.

### Task 17: Admin — pessoas

**Files:**
- Create: `src/server/admin/people.ts`, `src/app/admin/pessoas/page.tsx`, `pessoas/[id]/page.tsx`, `pessoas/nova/page.tsx`, `src/test/admin-people.test.ts`

**Interfaces:**
- Consumes: `adminAction`, `audit`, `grantByAdmin`, `revokeEntitlement`, `sendAccessEmail`.
- Produces (todas via `adminAction`): `searchPeople(q: string)` (e-mail ou nome, `ilike`, 50 resultados); `getPerson(id)` (entitlements com origem/transação/status, assinaturas, últimos 100 acessos, eventos de webhook do e-mail); `createPerson({ email, name, locale, offerableIds, startedAt? })` (cria usuário sem senha, `grantByAdmin` com `startedAt` = "data da compra original", e-mail `welcome`); `grantAccess({ userId, offerableIds, moduleIds })`; `revokeAccess({ entitlementId, reason })`; `setLocale({ userId, locale })`; `resendAccessEmail({ userId })`; `unblockUser({ userId })` (limpa `blockedAt`; não restaura entitlements — admin libera de novo se quiser). Todas validam input com zod e gravam `audit`.

UI: busca; detalhe com seções (compras, assinaturas, acessos, ações); formulário "nova pessoa" com campo opcional "data da compra original"; selo "Bloqueada (chargeback)" com motivo e botão "Desbloquear".

- [ ] **Step 1: Testes que falham:** cada action chamada por membro → 404 e nada gravado; `createPerson` com e-mail já existente → erro `person.exists`; `createPerson` com `startedAt 2026-10-01` → Bonus aberto em `2026-11-04`; `setLocale` grava `audit` com `{ from, to }`; `unblockUser` permite `signInEmail` de novo.
- [ ] **Step 2:** FAIL. **Step 3:** Implementar. **Step 4:** PASS.
- [ ] **Step 5:** Commit `feat(admin): people search, detail, manual creation and access actions`.

### Task 18: Admin — alerta de compartilhamento

**Files:**
- Create: `src/server/admin/sharing.ts`, `src/app/admin/compartilhamento/page.tsx`, `src/test/sharing.test.ts`

**Interfaces:**
- Produces: `SHARING_RULES = { windowHours: 72, maxDevices: 3, maxIps: 4, maxCountries: 1 }`; pura `flagSharing(logs: AccessLog[], rules = SHARING_RULES, now): Array<{ userId; devices; ips; countries; reasons: ('devices'|'ips'|'countries')[] }>` (dispositivo = `userAgent` distinto); `listSharingFlags()` via `adminAction`. A lista do admin mostra os sinalizados com link para a pessoa; o detalhe da pessoa mostra o selo.

- [ ] **Step 1: Testes que falham:** 4 user agents em 72 h → `reasons ['devices']`; BR + PT em 72 h → `['countries']`; mesmos 4 UAs espalhados em 10 dias → não sinaliza; `country null` não conta como país.
- [ ] **Step 2:** FAIL. **Step 3:** Implementar. **Step 4:** PASS.
- [ ] **Step 5:** Commit `feat(admin): account sharing flags with tunable thresholds`.

### Task 19: Admin — assinaturas e MRR

**Files:**
- Create: `src/server/admin/metrics.ts`, `src/app/admin/assinaturas/page.tsx`, `src/test/metrics.test.ts`

**Interfaces:**
- Produces: pura `subscriptionMetrics(subs: SubRow[], now: Date): { mrr: Record<currency, cents>; active: number; canceledThisMonth: number; churnMonth: number }` — MRR = soma `amountCents` de `active` (exclui `past_due`, `canceled`, `refunded`) por moeda; churn = cancelados no mês ÷ ativos no início do mês (`startedAt < início` e `canceledAt` nulo ou ≥ início), `0` se denominador 0. `getSubscriptionDashboard()` via `adminAction` + lista paginada.

- [ ] **Step 1: Testes que falham:** 2 ativas BRL 1990 + 1 ativa USD 900 + 1 past_due BRL → `mrr { BRL: 3980, USD: 900 }`; 10 ativas no início do mês e 2 canceladas no mês → `churnMonth 0.2`; nenhuma → `churnMonth 0`.
- [ ] **Step 2:** FAIL. **Step 3:** Implementar. **Step 4:** PASS.
- [ ] **Step 5:** Commit `feat(admin): subscription metrics (MRR per currency, churn)`.

### Task 20: Admin — log de webhooks e auditoria

**Files:**
- Create: `src/app/admin/webhooks/page.tsx`, `src/app/admin/webhooks/[id]/page.tsx`, `src/app/admin/auditoria/page.tsx`, `src/server/admin/logs.ts`, `src/test/admin-logs.test.ts`

**Interfaces:**
- Consumes: `reprocessWebhook`, `audit`.
- Produces (via `adminAction`): `listWebhookEvents({ status?, page })`, `getWebhookEvent(id)` (payload formatado; o campo `secret` do corpo é mascarado como `"***"` na exibição), `reprocessWebhookEvent(id)` (grava `audit`), `listAudit({ page })`. A home do admin (`/admin`) mostra a contagem de eventos `error` das últimas 24 h em destaque.

- [ ] **Step 1: Testes que falham:** `getWebhookEvent` devolve payload com `secret: '***'`; `reprocessWebhookEvent` de evento `ok` não duplica entitlement e grava `audit`; membro → 404.
- [ ] **Step 2:** FAIL. **Step 3:** Implementar. **Step 4:** PASS.
- [ ] **Step 5:** Commit `feat(admin): webhook log with reprocess and audit log view`.

### Task 21: README de operação e verificação final

**Files:**
- Create: `README.md`, `e2e/purchase.spec.ts`

- [ ] **Step 1:** `README.md` com: variáveis (aponta `.env.example`); `pnpm db:migrate && pnpm db:seed && pnpm admin:make <email>`; upload do conteúdo para o R2 privado (comando da Task 11); cadastro do webhook na Cakto apontando para `https://<domínio>/api/webhooks/cakto` com os eventos do mapeamento da Task 9 e o `secret` em `CAKTO_WEBHOOK_SECRET`; chave de API Cakto com escopos `read write subscriptions`; rodar em VPS com `pnpm build && pnpm start`; os passos para validar uma compra com dados fictícios antes da publicação.
- [ ] **Step 2:** `e2e/purchase.spec.ts`: POST assinado de `purchase_approved` (fixture) em `/api/webhooks/cakto` → e-mail capturado em `sentEmails` → abrir link `definir-senha?token=` → definir senha → entrar → módulo 1 aberto. Rodar `pnpm exec playwright test` → PASS.
- [ ] **Step 3:** `pnpm vitest run && pnpm build && pnpm exec playwright test` → tudo verde.
- [ ] **Step 4:** Commit `docs: operations README and end-to-end purchase test`.

---

## Pendências do dono que bloqueiam o go-live (não o desenvolvimento)

- Domínio do app → preencher `products.hosts` do produto no seed.
- IDs dos order bumps → `ORDER_BUMPS` no catálogo (buscar com `order_bumps_retrieve`).
- Conta Resend + domínio de envio → `RESEND_API_KEY`, `EMAIL_FROM`; remetente por produto via `products.emailFrom`.
- Data de lançamento do módulo mensal de cada produto.
