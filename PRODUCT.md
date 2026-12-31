# Área de membros multi-produto

> A especificação completa é [docs/superpowers/specs/2026-11-04-area-membros-design.md](docs/superpowers/specs/2026-11-04-area-membros-design.md). Este arquivo resume o escopo e aponta para ela; não a duplica. Em caso de divergência, a spec vale.

## Problema e objetivo

Cada produto precisa liberar o conteúdo comprado sem depender de senhas compartilhadas ou do armazenamento local do navegador.

Objetivo: uma área de membros com login individual, acesso liberado pelo servidor a partir dos webhooks do checkout, um único app para vários infoprodutos, conteúdo no idioma da oferta comprada e um painel de admin (acessos, compartilhamento, liberar/revogar, assinaturas).

## Público e papéis

- **Membro:** comprador do produto. Entra com e-mail e senha, vê o que comprou e os módulos bloqueados do mesmo ecossistema.
- **Admin:** o dono, único operador. Papel guardado só no banco; permissão sempre conferida no servidor.

## Fluxos da primeira versão

Detalhados na spec (seções "Fluxos" e "Painel de admin"):

1. Compra na Cakto, webhook, conta criada, e-mail com link para definir a senha, acesso ao que foi comprado.
2. Order bump, upsell, downsell e assinatura liberam conteúdo pelo webhook; reembolso e chargeback revogam.
3. Criação manual de pessoa pelo admin (caminho de migração dos compradores atuais).
4. Login, "esqueci a senha", sessões no servidor, limite de 2 sessões simultâneas.
5. Área do membro com cadeados, player de áudio, PDF por URL assinada de 300 s, progresso no servidor. Padrão único para todos os produtos (2026-11-05): capas verticais em fileiras por seção, módulos bloqueados escurecidos com cadeado, banners por produto, aviso de bônus a liberar e pop-up configurável ao abrir, app instalável (PWA, Android e iPhone) com pedido de notificações até serem ativadas, filtro Início/Disponíveis, busca, barra de progresso e aulas em vídeo por link (YouTube, Vimeo, Panda Video); responsivo para celular, tablet e desktop.
6. Admin: pessoas, liberar/revogar, acessos e compartilhamento, assinaturas e MRR, log de webhooks com teste da integração Cakto em um clique, auditoria. Por produto: ofertas (itens vendáveis e ofertas da Cakto ligadas a eles, buscadas pela API ou digitadas), banners, pop-up, seções, módulos (capa, tipo, ofertas que liberam, liberação) e aulas (áudio/PDF enviados direto ao R2 pelo painel, vídeo por link).

## MVP

Prioridade sugerida pela spec: banco + auth, catálogo de exemplo (seed versionado), webhook Cakto, área do membro, admin. Este repositório começa pela base técnica (esta etapa); nenhuma funcionalidade do produto existe ainda.

## Fora de escopo

Página pública de cadastro e autoatendimento de compra; adaptadores Stripe, Hotmart e Kirvano (só interface e pasta); player de vídeo próprio ou hospedagem de vídeo (só embed por link); notificações, favoritos e chat na área do membro; seletor de idioma para o comprador; comunidade, comentários, certificados, gamificação, app nativo; migrar as landing pages; multitenancy por organização; import CSV.

## Requisitos

- Postgres via Drizzle; só `DATABASE_URL` muda entre Neon e VPS. Roda com `next start`.
- Segredos só em variáveis de ambiente (lista em `.env.example`), nenhuma `NEXT_PUBLIC_`.
- Idiomas `pt-BR` (agora), `es` e `en` (previstos); todo texto de interface e e-mail em `src/i18n/messages/<locale>.ts`.
- Valores monetários com moeda ao lado (`amount_cents` + `currency`).
- Arquivos só por URL assinada gerada no servidor, para quem tem acesso.
- Copy sem promessa de cura, prazo de resultado, escassez falsa, depoimento falso, culpa ou ameaça.
- Anti-objetivos (spec): admin acessível a não admin; arquivo em URL permanente; venda sem acesso liberado sem ninguém perceber; webhook forjado ou evento duplicado liberando acesso.

## Restrições e decisões técnicas

- Next.js 16.4.5 (App Router), React 19.3, TypeScript estrito, Tailwind 4, pnpm 12, Node 24.
- Persistência: Drizzle ORM + PostgreSQL (`pg`), padrão do toolkit e exigência da spec.
- Autenticação: Better Auth (decisão da spec). E-mail: Resend. Arquivos: Cloudflare R2 (SDK S3). Hospedagem inicial: Vercel, sem nada que impeça VPS.
- Base criada pelo Vibe Coding Toolkit (prompt 11); registro em `docs/setup.md`.

## Premissas e pendências

Premissas reversíveis (spec): limite de 2 sessões; limiar de compartilhamento ajustável; catálogo do MVP como seed versionado; pt-BR como único idioma implementado.

Pendências do dono (não inventar):

- Domínios (decidido 2026-11-05): um subdomínio por produto, cadastrado em `products.hosts`; admin em `admin.example.com` (`ADMIN_HOST`). **pending:** subdomínios de produção e projeto de hospedagem.
- **pending:** IDs dos order bumps da Cakto (buscáveis via API depois de configurar a credencial). Consulte também os IDs das ofertas de cada produto na conta da loja.
- **pending:** conta Resend e domínio de envio de e-mail.
- **pending:** se cada produto terá remetente de e-mail próprio.
- **pending:** credenciais da Cakto (webhook secret, client id/secret) e do R2, fornecidas só via ambiente. Arquivos de todos os produtos ficam em um único bucket R2 privado (`R2_BRAND_BUCKET`), uma pasta por produto. **pending:** regra CORS de `PUT` no bucket para o upload pelo painel (ver `docs/onboarding.md`).

- Notificações push: envio manual pelo admin (aba Notificações do produto) para todos os aparelhos inscritos. Aviso automático de bônus liberado: job diário (`/api/cron/bonus-push`, Vercel Cron às 12:00 UTC = 9h de Brasília; no plano Hobby a Vercel só permite 1x/dia e dispara dentro daquela hora). Em outro servidor, qualquer agendador chama a mesma rota com `Authorization: Bearer $CRON_SECRET`.

## Critérios de aceite

Produto: os objetivos 1 a 4 da spec e a ausência dos anti-objetivos. Base técnica (esta etapa): `pnpm check` verde sem `.env.local`, testes com banco em memória (PGlite), `.env.example` com todas as variáveis sem valor.

## Próxima entrega

Schema inicial (`users`/auth do Better Auth, catálogo, comércio) com a primeira migration em `drizzle/`, seguindo o plano em `docs/superpowers/plans/2026-11-04-area-membros.md`.

## Manutenção

Atualize este arquivo quando objetivo, escopo, restrições ou critérios mudarem. Decisões técnicas e evidências ficam em `docs/architecture.md` e `docs/setup.md`.


## Administração por MCP (2026-11-06)

Integração remota por `/api/mcp`, com OAuth, login administrativo e 2FA, para Claude/Codex gerenciarem produtos, identidade visual, entregáveis, módulos, aulas, arquivos, banners, pop-up e vínculos de ofertas existentes. As regras e a auditoria são compartilhadas com o painel. Não inclui gestão de compradores/pagamentos, exclusão de conteúdo pelo MCP, criação de ofertas no provedor ou configuração de infraestrutura. Ativação e limites: [docs/mcp.md](docs/mcp.md). A publicação e a aplicação de migrations no destino continuam pendentes de execução autorizada nesse ambiente.
