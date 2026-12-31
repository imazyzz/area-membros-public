# MCP para administração de produtos — plano de implementação

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** conectar Claude e Codex por URL e login para criar produtos e configurar integralmente seu catálogo e apresentação.

**Architecture:** endpoint remoto `/api/mcp` no domínio administrativo, autenticação OAuth com o Better Auth existente e ferramentas que usam os mesmos serviços de catálogo do painel. Autorização administrativa é conferida no servidor em cada chamada. Arquivos continuam no R2 privado.

**Tech Stack:** Next.js 16.4.5, React 19.3, Better Auth 1.7.16 instalado, Zod, Drizzle, PostgreSQL, R2 e SDK oficial MCP; extensões OAuth compatíveis serão verificadas antes de instalar.

**Spec:** proposta funcional e decisões neste documento, seções seguintes. Status: implementação local concluída; verificação final e ativação do ambiente registradas ao final.

## Experiência desejada

1. O dono adiciona `https://admin.example.com/api/mcp` no cliente compatível.
2. O cliente descobre a autenticação e abre o navegador no domínio administrativo.
3. O dono entra com sua conta e 2FA e autoriza leitura e escrita de produtos.
4. O cliente passa a listar ferramentas e pode executar pedidos como: “Crie o produto X, com estas cores, três módulos, os PDFs anexados e bônus liberado sete dias depois da compra”.
5. O agente devolve IDs, links administrativos, configurações concluídas e pendências reais.

A conexão depende de adicionar o servidor no cliente; visitar a URL no navegador não instala uma integração. Um pacote de plugin/marketplace não é necessário para essa experiência. A publicação de um plugin empacotado fica para outra entrega, se solicitada.

Exemplos de configuração a validar com os clientes instalados:

```sh
codex mcp add membros --url https://admin.example.com/api/mcp
codex mcp login membros
claude mcp add --transport http membros https://admin.example.com/api/mcp
```

No Claude Code, concluir autenticação pelo `/mcp`. Claude Desktop/web terá instruções próprias, conforme a superfície e disponibilidade de conectores na conta; não presumir que a configuração do Claude Code vale para todos.

## Escopo funcional proposto

| Área | Capacidades |
| --- | --- |
| Produto | Criar, listar, consultar e editar nome, slug na criação, hosts, remetente e reply-to |
| Identidade | Paleta, fonte permitida, logo e favicon, preservando contraste e formatos aceitos |
| Entregáveis vendáveis | Principal, order bump, upsell, downsell e assinatura; dependências e liberação mensal |
| Catálogo | Criar, editar e ordenar seções, módulos e aulas |
| Módulos | Título, descrição, capa, tipo standard/bonus/trail/monthly, data, drip e entregáveis que liberam acesso |
| Aulas | PDF, áudio e vídeo por provedor permitido, arquivos por idioma e títulos localizados |
| Apresentação | Banners desktop/mobile, links, ordem, ativação e pop-up completo |
| Checkout | Consultar ofertas Cakto e vincular IDs/idioma/checkout aos entregáveis locais |
| Conferência | Validar integridade e informar arquivos, vínculos e configurações ainda pendentes |

“Criar produto” significa criar o registro local e sua configuração. Criar ofertas no serviço externo Cakto, configurar DNS/Vercel, cadastrar credenciais, gerar material didático e hospedar vídeo não fazem parte dessa operação. Informar essas pendências sem simular conclusão.

Exclusão de produtos e exclusões com cascata de progresso/acessos ficam fora da primeira versão MCP. Edição que troca o tipo de uma aula e remove vínculos de arquivo deve exigir confirmação específica do impacto; `destructiveHint` sozinho não impõe confirmação. Gestão de pessoas, pagamentos, sessões de membros e envio de notificações não serão expostos.

## Evidência do repositório

- `src/server/admin/products.ts`: edição do produto, normalização de hosts, contraste, logo/favicon e auditoria; não foi encontrada operação de criação nessa camada.
- `src/server/admin/content.ts`, `items.ts`, `offers.ts`, `banners.ts` e `popup.ts`: operações de catálogo já implementadas como Server Actions.
- `src/server/admin/action.ts`: `adminAction()` depende de `requireAdmin()` e cookies; não serve como autenticação bearer para MCP.
- `src/server/session.ts`: domínio administrativo, usuário bloqueado, papel e exigência de 2FA. MCP precisa preservar esses controles sem responder com redirect HTML.
- `src/server/admin/uploads.ts` e `upload-check.ts`: ticket de PUT por 600 s, chave escolhida no servidor e verificação de tamanho, finalidade, produto e assinatura do arquivo.
- `src/theme/tokens.ts`: quatro cores, fontes `playfair`, `inter`, `lora`, contraste texto/fundo ≥ 4,5 e destaque/fundo ≥ 3.
- `src/db/schema/catalog.ts`: não existe estado de publicação/rascunho do produto. Não prometer publicação atômica do catálogo com a estrutura atual.
- `src/test/admin-guard.test.ts`: regras estruturais dos módulos administrativos precisam continuar válidas na extração de serviços.

## Restrições globais

- Manter Next.js 16.4.5, React 19.3, Node 24, pnpm 12, Drizzle + PostgreSQL e `getDb()` único. Não migrar major versions para viabilizar MCP sem nova decisão.
- Antes de implementar rotas, ler os guias pertinentes em `node_modules/next/dist/docs/`; antes de schema/SQL, carregar `supabase-postgres-best-practices`.
- Máximo de 350 linhas por arquivo; imports `@/`; funções server-only; getters de ambiente lazy e validados com Zod.
- Sessão do navegador não substitui token OAuth. Tokens de sessão/JWT genéricos não autorizam MCP.
- Escopos propostos: `products:read` e `products:write`; refresh com o escopo do provedor quando necessário. Escrita requer ambos. Nenhum escopo permite gerenciar usuários ou credenciais.
- Validar assinatura, tipo do token, issuer, audience/resource canônico, expiração e escopos. Conferir no banco papel admin, bloqueio, 2FA e revogação da conexão em cada chamada.
- OAuth exige authorization code + PKCE S256, consentimento e callbacks validados. Preservar o fluxo de autorização através do login e TOTP; não emitir token antes da autenticação completa.
- Usar serviços compartilhados com ator explícito, sem cookies falsos nem chamada HTTP às próprias Server Actions. O transporte determina o ator verificado; a ferramenta nunca recebe `adminId` do modelo.
- Auditoria transacional com ID do usuário, cliente e operação; não registrar tokens, cookies, corpos completos, e-mails completos ou URLs assinadas.
- Sem aplicar migrations, publicar ou alterar contas externas durante a implementação local. SQL gerado e revisado antes de aplicação em destino autorizado.

## Decisões técnicas e limites

**Transporte:** preferir SDK oficial e requisições sem estado em memória, compatíveis com múltiplas instâncias/Vercel. Validar protocolo aceito por cada cliente antes de escolher o adaptador. Documentação atual do Better Auth recomenda `@better-auth/mcp`, `@better-auth/cimd` e SDK v2, perfil MCP `2026-07-28`; não copiar APIs atuais para a versão instalada sem conferir compatibilidade. Caso um cliente exija Streamable HTTP anterior, escolher suporte oficialmente documentado compatível ou registrar a versão mínima exigida; não implementar um protocolo próprio.

**Discovery:** `/api/mcp` deve responder 401 com `WWW-Authenticate` e metadata do recurso. Publicar aliases `.well-known` de recurso e authorization server exigidos pelo issuer real. Fixar origem pelo ambiente, nunca por Host arbitrário. Preferir CIMD quando suportado; habilitar DCR somente se o teste de um cliente alvo exigir, com limites persistentes e escopos restritos. Proteger buscas CIMD contra SSRF com transporte oficial seguro.

**Revogação:** usar os registros do provedor para desconectar o cliente e rejeitar imediatamente chamadas seguintes, mesmo com JWT ainda não expirado. Verificação local de assinatura não basta para esse requisito. Não invalidar automaticamente integrações por logout comum sem documentar essa política; bloqueio e perda do papel administrativo invalidam acesso imediatamente.

**Reuso:** extrair só operações de produto necessárias para `src/server/catalog/`, mantendo exports e formatos atuais das Server Actions como adaptadores. Invalidação de cache pertence aos adaptadores após sucesso; validação de negócio, transações e auditoria pertencem aos serviços. Não mover módulos administrativos alheios à tarefa.

**Uploads:** `request_asset_upload` entrega ticket curto de PUT e chave restrita; o cliente com filesystem/HTTP envia os bytes fora do JSON-RPC. `attach_asset` verifica o objeto antes de vincular. Para clientes sem envio HTTP binário, abrir página administrativa autenticada de upload e depois consultar a conclusão pelo ID da solicitação. A URL dessa página não concede acesso sem login. Logo/favicon têm regras próprias existentes que devem ser preservadas. Não transmitir PDFs/áudios grandes em base64 nem baixar URLs arbitrárias no servidor.

**Criação e repetição:** novas operações MCP de criação recebem `requestId` UUID. Persistir resultado e hash da entrada por usuário+operação+requestId, na mesma transação da alteração; mesma chave e entrada retornam o mesmo resultado, entrada diferente retorna conflito. Isso evita duplicar produtos, módulos e aulas após timeout. Limites e retenção desses registros devem ser definidos antes da migration.

**Concorrência:** edição recebe revisão lida previamente e retorna conflito se mudou, sem sobrescrever outro operador. Definir revisão persistida na unidade de catálogo durante o contrato de serviços. Ordem de aulas continua respeitando a restrição única de posição. Não usar timestamp do cliente como mecanismo de concorrência.

**Visibilidade:** criar produto inicialmente sem hosts; a configuração só aparece no domínio público quando o dono vincula os hosts. Isso não equivale a um novo mecanismo de publicação. Edições de produtos existentes seguem a visibilidade atual; o agente deve informar esse efeito antes de mudanças amplas.

## Ferramentas e contratos

Nomes propostos; cada ferramenta terá JSON Schema restrito, descrição e resultado estruturado. Paginação por cursor, limite padrão 25/máximo 100, e respostas de detalhe por seção para evitar catálogos gigantes.

| Ferramentas | Contrato principal |
| --- | --- |
| `list_products`, `get_product` | Listagem paginada e detalhe sem segredos, com revisão e links administrativos |
| `create_product`, `update_product` | Criação idempotente; edição dos campos existentes com revisão esperada |
| `create_offerable`, `update_offerable` | Dados vendáveis existentes; validar dependências do mesmo produto e ciclos |
| `create_section`, `update_section`, `move_section` | Título localizado e ordem no produto |
| `create_module`, `update_module`, `move_module` | Campos existentes de módulo, liberação e vínculos do mesmo produto |
| `create_item`, `update_item`, `move_item`, `set_item_video` | Tipos existentes, idiomas e validação atual de embeds |
| `create_banner`, `update_banner`, `move_banner`, `save_popup` | Mesmos campos e regras do painel |
| `request_asset_upload`, `attach_asset`, `get_asset_upload` | Finalidade, tamanho e MIME; ticket ou página de upload; estado real da validação |
| `list_gateway_offers`, `link_gateway_offer` | Cakto existente; não criar ofertas externas |
| `validate_product_setup` | Relatório de integridade, itens incompletos e dependências externas, sem chamar compra real |

Entradas reutilizam schemas extraídos; atualizações parciais preservam campos ausentes e diferenciam ausência de `null`. Saída de sucesso contém IDs e revisão; falha de negócio retorna `isError` com código estável, campos e mensagem segura. Falhas de token usam HTTP 401, escopo insuficiente 403 e origem não administrativa 404. Anotações readOnly/idempotent/destructive refletem comportamento real.

`update_offerable` é uma lacuna adicional: o painel hoje cria e exclui. Implementar edição mínima compartilhada, sem alterar concessões históricas implicitamente; testar especialmente dependências e `grantsMonthly`. Não confundir “entregável vendável” com arquivo de aula.

## Review Focus

- Login com TOTP interrompido ou conta rebaixada/bloqueada: nenhuma chamada administrativa autorizada.
- Token válido de outro recurso, revogado ou de sessão: rejeição antes da leitura do catálogo.
- Seção/oferta/arquivo de outro produto: vínculo recusado e nenhuma alteração parcial.
- Repetição após timeout e edição concorrente pelo painel: sem duplicatas nem sobrescrita silenciosa.
- Upload incompleto ou cliente sem acesso aos bytes: pendência explícita, sem aula marcada como pronta.

## Tarefa 1 — Provar conexão e compatibilidade

**Arquivos:** registrar evidências em `docs/setup.md`; atualizar este plano com versões e perfil escolhidos. Nenhuma dependência instalada nesta fase de planejamento.

- [ ] Conferir versões reais de Node, pacotes, Claude/Codex e documentação local Next.js. Consultar Context7 por conceito e confirmar nos documentos oficiais.
- [ ] Em implementação autorizada, testar um servidor mínimo autenticado com ferramenta de leitura em ambiente descartável; validar URL → discovery → login → TOTP → consentimento → chamada → refresh → revogação nos dois clientes.
- [ ] Verificar compatibilidade dos pacotes Better Auth/MCP com 1.7.16, peers e geração Drizzle. Fixar versões compatíveis em `package.json`/`pnpm-lock.yaml`; não instalar dois provedores OAuth concorrentes.
- [ ] Documentar protocolo, métodos HTTP, aliases de metadata, forma de cadastro do cliente, versões mínimas e limitações observadas. Falha nessa prova bloqueia escolhas de transporte, não o levantamento dos serviços existentes.

## Tarefa 2 — Compartilhar serviços e completar criação

**Arquivos:** criar `src/server/catalog/{schemas,products,offerables,sections,modules,items,presentation,assets}.ts`, dividindo schemas se necessário; adaptar `src/server/admin/{products,offers,content,items,banners,popup,uploads}.ts` e leituras correspondentes. Novos testes em `src/server/catalog/*.test.ts`; preservar `src/test/admin-products.test.ts` e demais regressões administrativas.

**Interfaces:** serviços recebem entrada validada e contexto interno `{ actorId, clientId?, expectedRevision?, requestId? }`; nomes seguem as operações da tabela. DTOs inferidos de Zod. Definir schemas concretos e revisão antes de extrair cada operação, sem duplicar validações entre adaptadores.

- [ ] Escrever e executar regressões que falhem para criação de produto, slug/host duplicado, cores inválidas, dependências cruzadas/cíclicas, repetição e conflito de revisão. Usar `createTestDb()` e mocks existentes.
- [ ] Extrair regras preservando erros, transações, auditoria e validação de arquivos; adicionar criação sem hosts e edição de entregável.
- [ ] Persistir revisão e idempotência com Drizzle; definir retenção documentada. Gerar SQL via `pnpm db:generate`, revisar constraints/índices e exercitar em PGlite; não aplicar em produção.
- [ ] Reexecutar testes administrativos e `src/test/admin-guard.test.ts`; adaptar allowlist apenas para imports realmente necessários. Painel continua autenticando via `adminAction`.

## Tarefa 3 — OAuth administrativo e conexões revogáveis

**Arquivos:** alterar `src/server/auth.ts`, `src/lib/auth-client.ts` se esse for o caminho confirmado, `src/lib/env.ts`, `.env.example`, schema auth e exports; criar `src/server/mcp/{auth,oauth}.ts`, rotas `.well-known` derivadas do issuer e `src/app/admin/integracoes/{page,actions}.tsx/ts` conforme convenções existentes. Consentimento em `src/app/admin/integracoes/autorizar/page.tsx`; textos em `src/i18n/messages/pt-BR.ts`.

- [ ] Testes de falha para PKCE, redirect não permitido, consentimento negado, ausência de 2FA, usuário bloqueado, refresh reutilizado e tokens com tipo/audience incorretos.
- [ ] Integrar o provedor suportado mantendo `getAuth()` lazy e login existente; preservar a requisição OAuth em todos os passos. Derivar issuer e recurso de configuração validada, compatíveis com `ADMIN_HOST` e `BETTER_AUTH_URL` reais.
- [ ] Gerar/revisar SQL dos registros OAuth/JWKS; prover escopos mínimos e limites persistentes em token/registration. Testar validação segura de CIMD se utilizado.
- [ ] Implementar listagem e revogação das próprias conexões no painel; testar que um token emitido antes da revogação para de funcionar imediatamente.
- [ ] Rodar testes de auth existentes e novos testes `src/server/mcp/auth.test.ts`; importação e build continuam possíveis sem credenciais.

## Tarefa 4 — Endpoint e ferramentas de catálogo

**Arquivos:** criar `src/app/api/mcp/route.ts`, `src/server/mcp/{server,results,tools-products,tools-content,tools-presentation,tools-offers}.ts` e testes próximos.

- [ ] Escrever testes de protocolo/autorização e contratos de cada família, cobrindo entrada inválida, escopo, referências cruzadas, paginação e falhas seguras.
- [ ] Implementar handlers HTTP exigidos pelo perfil escolhido na tarefa 1, runtime Node e cache desativado. Validar Origin quando presente e não exigir Origin de clientes CLI legítimos. Aplicar limites de corpo/chamadas sem estado exclusivo de processo.
- [ ] Registrar ferramentas chamando só serviços compartilhados; contexto vem do token verificado. Nenhuma ferramenta executa SQL, shell, URLs arbitrárias ou caminhos locais recebidos do modelo.
- [ ] Implementar `validate_product_setup` com relatório por campo: arquivos ausentes, módulos sem entrega, mensal sem data, vínculos de oferta e hosts/remetente pendentes; distinguir cadastro local de DNS/provedores verificados.
- [ ] Confirmar que leitura usa projeções seguras e nunca inclui dados de compradores ou credenciais. Rodar testes focados com `pnpm exec vitest run src/server/mcp src/server/catalog`.

## Tarefa 5 — Arquivos e configuração completa real

**Arquivos:** criar `src/server/mcp/tools-assets.ts`, página `src/app/admin/integracoes/uploads/[id]/page.tsx` e ações/componentes de upload usando padrões existentes; alterar serviços de assets e schema somente se necessário para solicitação persistida; testes próximos.

- [ ] Escrever testes de ticket expirado, arquivo de outro produto/finalidade, magic bytes inválidos, tamanho e conclusão ausente. Testar logo/favicon pelas regras atuais separadamente.
- [ ] Implementar ticket direto e alternativa de upload autenticado; vincular solicitação ao ator/produto/finalidade. Nenhum arquivo é vinculado antes da validação real.
- [ ] Expor status consultável por MCP e instruções claras quando o cliente não consegue enviar bytes. Preservar limites atuais de 3 MB para imagens de catálogo, 50 MB PDF e 300 MB áudio; branding segue limites próprios.
- [ ] Testar upload válido e inválido em bucket de teste autorizado. Sem bucket disponível, registrar testes mockados e validação externa pendente.

## Tarefa 6 — Aceite, documentação e revisão

**Arquivos:** atualizar `PRODUCT.md`, `docs/architecture.md`, `docs/design.md`, `docs/setup.md`, `docs/onboarding.md`, `docs/quality.md`; adicionar `docs/mcp.md` para guia de conexão e ferramentas sem duplicar decisões.

- [ ] Rodar `pnpm check`. Verificar runtime Next.js com `next-dev-loop`, incluindo login, consentimento, conexões e upload, conforme ferramentas disponíveis.
- [ ] Testar nos clientes reais: conectar pela URL, entrar com 2FA, criar produto de teste sem hosts, configurar tema, entregável principal, seção, módulo, aula e mídia, banner e pop-up; reler e comparar com painel.
- [ ] Testar repetição do pedido de criação, conflito após edição no painel, revogação, perda de papel, produto cruzado e uma execução em outra instância sem memória compartilhada.
- [ ] Conferir que produto existente continua com acesso e progresso preservados; revisão independente de auth e chamadas conectadas, quando disponível, sem publicar relatórios sensíveis.
- [ ] Documentar instalação por cliente, versões testadas, desconexão, uploads e pendências externas. Registrar checks indisponíveis como pendentes, sem simular sucesso.

## Critério final de aceite

O dono conecta Claude Code e Codex ao mesmo endpoint HTTPS sem copiar token ou segredo, entra com 2FA e gerencia todos os campos de produto previstos na tabela. Um produto criado pelo agente aparece corretamente no painel; arquivos válidos e ofertas liberam o conteúdo conforme regras existentes. Revogar a conexão interrompe o acesso. Falhas de integração e materiais ausentes aparecem como pendência real. Claude Desktop/web só será declarado compatível após teste nessa superfície.

## Fontes consultadas em 2026-11-06

- [Codex MCP, conexão e OAuth](https://learn.chatgpt.com/docs/extend/mcp?surface=cli).
- [Claude Code: MCP remoto e autenticação](https://code.claude.com/docs/en/mcp).
- [Better Auth: MCP, pacote atual e perfil de protocolo](https://better-auth.com/docs/plugins/mcp).
- [Better Auth: OAuth Provider](https://better-auth.com/docs/plugins/oauth-provider).
- [MCP: autorização](https://modelcontextprotocol.io/specification/2026-07-28/basic/authorization).
- Context7 disponível: consultado `/better-auth/better-auth` para OAuth/MCP. Exemplos atuais não constituem prova de compatibilidade com o pacote instalado; a tarefa 1 resolve isso.

## Estado da entrega de planejamento

A entrega inicial foi este documento. A implementação parcial posterior está registrada no handoff abaixo; nenhum pacote foi instalado, schema alterado, migration aplicada ou endpoint publicado.



## Resultado da implementação — 2026-11-06

O pedido posterior “termine” autorizou concluir a implementação. O handoff parcial anterior foi substituído por este estado verificado. A checklist original permanece como critérios de planejamento; os itens que exigem serviços externos ou clientes nativos não são declarados executados.

- Endpoint `/api/mcp`, discovery `.well-known`, Better Auth MCP/CIMD/JWT, DCR, PKCE, consentimento, TOTP, refresh e revogação implementados. Chamada sem credenciais retorna 401 com discovery sem exigir conexão ao banco.
- Painel `/admin/integracoes` com clientes, URL canônica e desconexão de todas as integrações. Consentimento valida assinatura/expiração da query no servidor. Textos em dicionários compartilhados conforme o padrão existente.
- Operações de produtos/catálogo extraídas para `src/server/catalog`; Server Actions preservam contratos e guardas. O registro MCP em `src/server/mcp/server.ts` cobre leitura, criação, edição, ordem, cores/fontes, entregáveis, acesso, vídeos, banners, pop-up, Cakto e arquivos. Exclusões não são registradas.
- Novos tickets permitem PUT direto ou página autenticada de upload; bytes reais e produto/finalidade são conferidos. Status de upload é leitura sem excluir objetos inválidos; a validação de vínculo conserva a limpeza de arquivos inválidos.
- `src/db/context.ts` mantém o único Pool existente e compartilha transação/savepoints. Recibos por request UUID, hash canônico e lock impedem repetição da escrita. Revisão do produto, atualizada também pelo painel por triggers, impede sobrescrita silenciosa. Confirmação de remoção de arquivos ocorre sob bloqueio da aula. Auditoria identifica o cliente.
- Recibos e tickets têm retenção mínima de 30 dias e limpeza oportunista indexada de até 100 registros por tabela por escrita. Replays são resolvidos antes do lookup do pai, inclusive se ele foi excluído depois.
- Migrations geradas/revisadas: `0007_freezing_wallow.sql`, `0008_typical_reptil.sql` (inclui triggers de revisão) e `0009_clever_tattoo.sql` (índices de limpeza). Todas exercitadas em PGlite. Nenhuma migration aplicada a destino externo.

### Decisões de integração

- O SDK 2.4.0 fornece fallback `legacy: "stateless"`; foi adotado para preservar clientes HTTP anteriores, em vez de rejeitar o protocolo legado. Não há implementação própria do transporte.
- A interface desconecta todas as integrações do dono; a geração revogável invalida imediatamente os JWTs sem encerrar a sessão do painel. Revogação por cliente pode ser adicionada se houver necessidade real.
- Schemas administrativos continuam completos, não patches genéricos. O envelope MCP é `{requestId, expectedRevision?, input}`; `expectedRevision` é obrigatório para produtos existentes. As ferramentas de leitura expõem a revisão e as descrições ensinam a reler antes de editar.
- Respostas Cakto, DNS e SMTP não são simuladas. R2 é mockado nos testes; conexão real exige as credenciais e o bucket configurados.

### Revisão e evidências

Uma revisão independente privada encontrou confirmação de remoção fora do lock, ausência de idempotência/revisão e falta de clientId na auditoria. Os três achados foram corrigidos e revisados novamente. A revisão posterior não confirmou novos bypasses materiais; a pendência de retenção foi resolvida com política e limpeza testada. PostgreSQL real com múltiplas conexões continua como validação de rollout: o painel e o MCP podem sofrer deadlock seguro com rollback; retry usa o mesmo requestId.

Testes adicionais cobrem OAuth real com senha+TOTP e assinatura JWT/JWKS, HTTP do SDK sem mock, regressões administrativas, isolamento de produto, upload, idempotência, rollback, revisões e limpeza. Runtime Next 16.4.5/Turbopack na porta 3137: endpoint 401 observado por curl e agent-browser; `get_compilation_issues` retornou lista vazia. Não havia `.env.local`/PostgreSQL externo disponível; páginas administrativas autenticadas e login nas interfaces nativas Claude/Codex não foram verificados nesse servidor. O processo de desenvolvimento e o navegador temporários foram encerrados.

Verificação geral final: `pnpm check` passou (lint, typecheck, lint tipado, regras locais, 421 testes em 51 arquivos e build de produção). `git diff --check` passou. O build lista `/api/mcp`, discovery e as três rotas administrativas de integração. Processos de verificação e desenvolvimento encerrados.

### Ativação restante

O guia `docs/mcp.md` contém a configuração completa. No ambiente escolhido pelo dono: aplicar migrations revisadas, publicar, conectar cada cliente por URL, entrar e testar upload no bucket real. Não há processo/automação executando essas ações em background; nenhuma conta externa foi alterada.
