# Área de membros multi-produto

Data: 2026-11-04.

## Intenção

A área de membros reúne produtos digitais com as seguintes características:

- Cada comprador tem login e senha individuais.
- O acesso é liberado pelo servidor, a partir dos webhooks do checkout. Isso inclui order bumps, upsell, downsell e assinatura, que hoje são só simulados com códigos.
- Um único app atende vários infoprodutos. O dono vai testar outros produtos no mesmo formato e não quer replicar boilerplate a cada projeto.
- Cada comprador vê o conteúdo no seu idioma, de acordo com a oferta que comprou.
- Existe um painel de admin para acompanhar acessos e compartilhamento, liberar e revogar conteúdo, e ver as assinaturas.

## Decisões do dono

- **Um app, vários produtos.** Um único repositório e um único banco. Não é multitenant de SaaS, porque não há outras empresas como clientes. O dono é o único operador.
- **Repositório separado das landing pages.** As LPs continuam em HTML estático nos repositórios de cada produto. Este app cuida só do que exige login.
- **Login individual com e-mail e senha.** Não existe página de cadastro. Uma conta só nasce de duas formas:
  1. por um webhook de compra aprovada;
  2. pelo admin, que cria a pessoa manualmente.
- **Checkouts:** agora só o adaptador da **Cakto**. A estrutura fica pronta para Stripe, Hotmart e Kirvano, que só serão implementados quando forem usados.
- **Idioma travado por compra.** O idioma vem da oferta comprada. O comprador não troca de idioma. Só o admin pode alterar.
- **Conteúdo:** no mínimo PDFs. No máximo, PDFs, áudios e vídeos. Vídeo fica para o futuro.
- **Conteúdo bloqueado aparece com cadeado.** Módulos e produtos do mesmo ecossistema que a pessoa não comprou (order bumps, upsell, downsell, outros produtos) aparecem bloqueados, com link para comprar.
- **Segurança do admin.** A permissão é sempre conferida no servidor, pela sessão autenticada, em toda página e toda ação. Nunca depende de flag no cliente. Não pode existir rota que exponha ou confie em `is_admin` vindo do cliente.
- **Migração dos compradores atuais:** manual, pelo admin. Não haverá importação automática da Cakto.
- **Stack sugerida pelo dono:** Next.js e Drizzle. O banco precisa poder ir para o Neon ou para um Postgres local numa VPS no futuro.
- **Escopo de MVP.** Simples. Sem inventar funcionalidades.

## Objetivos

1. Um comprador paga na Cakto, recebe um e-mail no seu idioma com um link para definir a senha, entra no app e vê exatamente o que comprou.
2. Order bump, upsell, downsell e assinatura liberam o respectivo conteúdo automaticamente, a partir do webhook. Reembolso e chargeback revogam o acesso automaticamente.
3. O dono cadastra um produto novo sem código novo: produto, módulos, itens, arquivos por idioma e mapeamento das ofertas do checkout.
4. O dono vê no admin quem acessa, de onde acessa e se a conta está sendo compartilhada. Também libera e revoga acessos e acompanha o MRR e os cancelamentos.

## Fora de escopo (não construir)

- Página pública de cadastro e qualquer autoatendimento de compra dentro do app.
- Adaptadores de Stripe, Hotmart e Kirvano. Deixar só a interface e a pasta prontas.
- Player de vídeo. O tipo `video` existe no modelo, mas não tem interface até ser preciso.
- Seletor de idioma para o comprador.
- Comunidade, comentários, certificados, gamificação, app nativo.
- Migrar as landing pages para dentro do app.
- Multitenancy com isolamento por organização.

## Anti-objetivos (seria fracasso mesmo funcionando)

- Um usuário comum consegue ver ou acionar qualquer coisa do admin, mesmo descobrindo a URL.
- Arquivos (PDF, áudio) acessíveis por uma URL permanente sem login. Use URLs temporárias para todos os arquivos privados.
- Uma venda aprovada que não libera acesso sem ninguém perceber. Todo webhook fica registrado e visível.
- Venda duplicada ou forjada: um webhook sem assinatura válida libera acesso, ou o mesmo evento libera duas vezes.
- Promessa de cura, prazo de resultado, escassez ou depoimento falso em qualquer texto do app. Isso vale também para os textos de oferta dos itens bloqueados.

## Modelo de domínio

Sugestão de entidades. Nomes e colunas finais ficam com quem constrói.

- **Produto** (`products`): cada catálogo independente. Tem slug, nome, domínio ou subdomínio, e identidade visual (logo, cores). O app identifica o produto pelo hostname da requisição. Um "ecossistema", como o produto, é o produto principal mais os produtos ligados a ele.
- **Item vendável** (`offerables`): aquilo que a pessoa compra e que libera acesso. Exemplos: oferta principal, Trilha de prática (upsell), Módulo do Mês (assinatura/downsell), cada order bump. Cada um libera um conjunto de módulos e/ou itens.
- **Módulo** (`modules`), dentro de um produto, com ordem, título e capa.
- **Item de conteúdo** (`content_items`), dentro de um módulo. Tem tipo `pdf`, `audio` ou `video`, e ordem.
- **Arquivo por idioma** (`content_files`): item + idioma, apontando para a chave do arquivo no R2. Quando um item não tem arquivo no idioma da pessoa, aparece como "Em breve", que é o comportamento atual do app.
- **Mapeamento de checkout** (`gateway_offers`): par gateway + ID da oferta ou price (ex.: `cakto` + `oferta_exemplo`) apontando para o item vendável e o idioma. Uma oferta nova num checkout vira um cadastro, sem código novo.
- **Usuário** (`users`): e-mail, nome, idioma, papel (`member`/`admin`).
- **Acesso** (`entitlements`): usuário + item vendável. Guarda a origem (`webhook` ou `admin`), o status (ativo ou revogado), as datas e a referência da transação.
- **Assinatura** (`subscriptions`): usuário + item vendável recorrente. Guarda status, valor, moeda, próxima cobrança e data de cancelamento. Serve como base do MRR.
- **Evento de webhook** (`webhook_events`): gateway, ID do evento/transação, payload bruto, status do processamento (`ok`/`erro`/`ignorado`), mensagem de erro e data. A chave única gateway + ID do evento garante idempotência.
- **Sessão/acesso** (`sessions` + registro de acessos): IP, país/cidade derivados do IP, user agent, data. É a base do painel de acessos e do alerta de compartilhamento.
- **Log de auditoria do admin** (`audit_log`): quem fez o quê, para quem e quando.
- **Progresso** (`progress`): usuário + item, com posição em segundos e concluído. Também guarda o estado da Trilha de prática (dias feitos e nota de 0 a 10). Hoje isso fica no `localStorage` e passa a ficar no servidor, sincronizado entre aparelhos.

## Fluxos

### Compra pelo checkout (Cakto agora)

1. A Cakto envia o webhook para `/api/webhooks/cakto`.
2. O adaptador confere a autenticidade do webhook com o mecanismo que a Cakto oferece, consultado na documentação atual (MCP `cakto` / docs da API). Requisição inválida: 401, registrada e nada liberado.
3. Grava o evento bruto em `webhook_events`. Se o evento já existe, responde 200 e não faz nada.
4. Traduz o evento para um evento interno único: `purchase_approved`, `refunded`, `chargeback`, `subscription_renewed`, `subscription_canceled`. Eventos sem interesse ficam como `ignorado`.
5. A lógica interna, que é a mesma para qualquer checkout, busca a oferta em `gateway_offers`. Oferta desconhecida: evento marcado como `erro` e visível no admin.
6. Em `purchase_approved`:
   - cria o usuário pelo e-mail, se ainda não existir, com o idioma da oferta;
   - cria o acesso;
   - envia o e-mail de boas-vindas no idioma da pessoa, com o link para definir a senha.
   - Se o usuário já existe, só adiciona o acesso e avisa por e-mail que há conteúdo novo.
7. Em `refunded`/`chargeback`: aplica as regras da seção "Regras de assinatura, reembolso e cancelamento".
8. Assinatura: `subscription_canceled` marca a data de cancelamento. As regras estão na mesma seção.

**Order bumps:** a Cakto pode mandar o produto principal e os bumps no mesmo pedido. O adaptador precisa liberar cada item comprado. Confirmar o formato do payload na documentação da Cakto antes de implementar.

**Pronto para outros checkouts:** uma interface de adaptador (`verificar assinatura`, `traduzir evento`) e uma pasta por gateway. Só `cakto` é implementado.

### Criação manual pelo admin

O admin informa e-mail, nome, idioma e itens vendáveis. O sistema cria o usuário e os acessos com origem `admin`, e envia o mesmo e-mail de definir senha. Esse é o caminho de migração dos compradores atuais.

### Login

- E-mail e senha.
- "Esqueci a senha" por e-mail.
- Sessões no servidor.
- Limite de sessões simultâneas por conta. Sugestão: 2. Ao entrar num terceiro aparelho, a sessão mais antiga cai.

### Área do membro

- Lista os módulos do ecossistema do produto atual, identificado pelo hostname.
- O que a pessoa tem fica aberto. O resto aparece com cadeado e um botão para o link de compra da oferta no idioma dela.
- Player de áudio único, como o atual, com o progresso salvo no servidor. PDF por link assinado.
- Toda URL de arquivo é gerada no servidor, só para quem tem acesso, com validade curta (minutos).
- A interface (botões, menus, e-mails) aparece no idioma do usuário.

## Painel de admin

**Segurança:**
- O papel `admin` fica no banco.
- Toda página, server action e rota de API do admin confere a sessão autenticada no servidor antes de qualquer leitura ou escrita.
- Quem não é admin recebe 404, para não revelar que a rota existe.
- O admin exige 2FA (TOTP).
- Nenhuma decisão de permissão é tomada no cliente.

**Funções (MVP):**
1. **Pessoas:** buscar por e-mail ou nome. Ver os itens comprados com origem e transação, o idioma, os acessos e as assinaturas.
2. **Liberar/revogar:** produtos, itens vendáveis ou módulos avulsos para uma pessoa.
3. **Criar pessoa manualmente** (ver o fluxo acima).
4. **Trocar o idioma** de uma pessoa.
5. **Reenviar o e-mail de acesso.**
6. **Acessos:** data, país/cidade por IP e dispositivo, por pessoa.
7. **Alerta de compartilhamento:** marca contas com muitos dispositivos, IPs ou países diferentes num período curto. O limiar fica com quem constrói, e precisa ser fácil de ajustar.
8. **Assinaturas:** MRR atual (soma das assinaturas ativas, separada por moeda), ativas, canceladas no período e churn do mês.
9. **Log de webhooks:** lista com status, payload e erro, e botão de reprocessar.
10. **Log de auditoria** das ações do admin.
11. **Catálogo:** cadastrar produtos, módulos, itens, arquivos por idioma, itens vendáveis e mapeamentos de oferta. Para o MVP, pode ser um seed ou script versionado em vez de interface, se isso for bem mais simples. Decisão de quem constrói.

## Identidade visual por produto

- O layout e os componentes são os mesmos para todos os produtos. Só os tokens de tema mudam.
- Cada produto guarda um conjunto pequeno e fixo de tokens:
  - cor de destaque (accent);
  - fundo;
  - superfície/card;
  - texto;
  - logo;
  - favicon;
  - fonte de título, escolhida de uma lista curta já carregada pelo app.
- Não há CSS livre por produto.
- O servidor identifica o produto pelo hostname e injeta os tokens como CSS variables no layout raiz. A página já chega com as cores certas, sem piscar o tema padrão.
- Ao salvar um tema, o sistema confere o contraste de texto/fundo e de destaque/fundo (WCAG AA) e recusa combinações ilegíveis.
- Os e-mails transacionais usam o logo e a cor de destaque do produto.

## Restrições

- **Banco:** Postgres via Drizzle. Só a connection string muda entre Neon e Postgres na VPS. Sem recursos exclusivos do Neon.
- **Arquivos:** Cloudflare R2, entregues por URL assinada. Mantenha os objetos privados e confira a autorização antes de assinar cada URL.
- **Segredos** (banco, chaves da Cakto, R2, e-mail) só em variáveis de ambiente. Nunca no cliente nem no repositório. `.env.example` sem valores.
- **Internacionalização desde o começo:** pt-BR agora, com espanhol e inglês previstos. Textos da interface e dos e-mails ficam em arquivos de tradução. Moeda guardada junto de cada valor.
- **Arquivos:** o catálogo de exemplo cobre PDFs, áudios, trilhas, conteúdo mensal e bônus com liberação por prazo.

## Escolhas técnicas (chamada do assistente, não do dono)

- **Next.js** (App Router, TypeScript), base gerada pelo Vibe Coding Toolkit (prompt 11).
- **Better Auth** para autenticação: e-mail e senha, sessões no servidor, TOTP para o admin e limite de sessões, com adaptador Drizzle. Não escrever autenticação própria.
- **Resend** para e-mails transacionais, com templates por idioma.
- **Vercel** para hospedar no começo. Nada deve impedir rodar numa VPS com `next start`.
- **Geolocalização por IP:** usar os headers que a Vercel ou a Cloudflare já entregam (ex.: país/cidade). Não adicionar serviço externo.
- **Cloudflare** na frente do domínio do app.

## Regras de assinatura, reembolso e cancelamento (decisões do dono)

**Assinatura (Módulo do Mês):**
- Quem tem a assinatura ativa vê **todos** os módulos mensais lançados até hoje, inclusive os de antes de assinar. Módulos lançados depois também aparecem enquanto a assinatura estiver ativa.
- Chamada do assistente: quem cancela mantém os módulos mensais que estavam liberados até a data do fim do período pago. Módulos lançados depois disso aparecem bloqueados. Essa regra adapta a de "mantém o que pagou" do funil atual.

**Reembolso e chargeback:**
- O reembolso de um item revoga só aquele item. Exemplo: reembolsar só o order bump tira só o bump.
- O reembolso do produto principal revoga também os bumps, o upsell e o downsell do mesmo ecossistema, porque eles dependem do principal.
- Chargeback bloqueia a conta inteira: login impedido e todos os acessos revogados. Fica visível no admin, e o admin pode desbloquear.
- Por isso cada acesso guarda a transação de origem, e cada item vendável sabe de qual produto principal depende.

**Cancelar a assinatura pelo app:**
- Na conta do membro existe "Cancelar assinatura".
- Ao clicar, abre um modal de confirmação com uma copy de retenção. A copy lembra o que a pessoa perde, ou seja, os módulos que vêm a seguir, e tem o botão principal "Continuar assinando".
- Logo abaixo, o botão "Cancelar mesmo assim". Ele precisa ficar visível e funcionar com no máximo um clique a mais. Sem labirinto, sem ligação, sem atrasar de propósito. A lei do consumidor (CDC) e, lá fora, regras de "click-to-cancel" exigem que cancelar seja tão fácil quanto assinar.
- O servidor confere se a assinatura é da pessoa logada e então chama a API da Cakto: `POST /public_api/subscriptions/{id}/cancel/` (`subscriptions_cancel`; confirmar o contrato com `cakto_get_endpoint` antes de implementar). Depois registra o cancelamento e mostra até quando o acesso continua.
- A copy do modal segue as mesmas proibições do resto do app: sem promessa de cura, sem escassez falsa, sem culpa ou ameaça.

## Decisões tomadas após a revisão (chamada do assistente, não do dono)

- **Pagamento de assinatura recusado sem cancelamento:** acrescentar o evento interno `subscription_past_due`. Enquanto estiver nesse estado, a pessoa não recebe módulos novos e não entra no MRR. Os módulos já liberados continuam abertos. Se o pagamento for regularizado, volta a ativo.
- **Migração:** use a data original da compra como início dos prazos de liberação. Confira os acessos e as assinaturas de cada conta antes de migrar.

## O que fica com quem constrói

- Nomes de tabelas, colunas e rotas.
- Estrutura de pastas e componentes.
- Visual. Permitir identidade visual por produto com um tema padrão editável.
- O limiar do alerta de compartilhamento e o número de sessões simultâneas.
- Se o catálogo do MVP é interface ou seed versionado.
- A ordem de implementação. Sugestão: banco + auth → catálogo do produto → webhook Cakto → área do membro → admin.

## Pendências do dono (não inventar)

- O domínio do app (ex.: `app.example.com` ou um por produto).
- Os IDs das ofertas e order bumps da Cakto. Consulte a Cakto:
  - Consulte os IDs das ofertas e dos produtos correspondentes na conta da loja.
  - Faltam os order bumps. A API da Cakto tem endpoints de bumps (`order_bumps_retrieve`), então dá para buscar os IDs depois de configurar a credencial.
- Conta Resend e domínio de envio de e-mail.
- Se cada produto terá o próprio remetente de e-mail.
