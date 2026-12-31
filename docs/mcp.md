# Conectar Claude e Codex à área de membros

O servidor MCP usa a URL do domínio administrativo seguida de `/api/mcp`. A conexão pede login, TOTP e consentimento; não exige copiar um token ou segredo para o cliente. O mesmo servidor atende clientes atuais e o transporte Streamable HTTP anterior, usando o SDK oficial sem sessões de protocolo mantidas em memória.

## Ativação no ambiente

1. Configure as variáveis existentes de banco e Better Auth. Em produção, use o domínio administrativo em `BETTER_AUTH_URL` e `ADMIN_HOST`, com HTTPS. Não há uma nova chave MCP para distribuir.
2. Revise e aplique, no destino autorizado, as migrations `0007`, `0008` e `0009`, além de migrations anteriores ainda pendentes: `pnpm db:migrate`. Elas adicionam OAuth/JWKS, conexões, tickets, recibos e revisão do catálogo. A aplicação não migra durante build ou requests.
3. Publique a aplicação pelo fluxo normal do ambiente. Abra `/admin/integracoes`; a página mostra a URL exata para conectar e os clientes autorizados.
4. Confirme que o proxy entrega `/.well-known/*` e `/api/auth/*` ao Next.js, sem exigir uma autenticação adicional. Uma chamada sem credenciais a `/api/mcp` retorna 401 e aponta para a descoberta OAuth.

Somente administradores ativos, com 2FA configurado e autenticação concluída, podem autorizar e usar o MCP. Uma conta de comprador não obtém acesso ao catálogo administrativo.

## Codex

```sh
codex mcp add membros --url https://admin.example.com/api/mcp
codex mcp login membros
codex mcp list
```

O login abre o navegador. Entre com a conta administrativa, conclua TOTP e confira o cliente e as permissões antes de autorizar. A configuração pode ser feita na interface do cliente quando ela oferecer cadastro de servidor por URL.

## Claude Code

```sh
claude mcp add --transport http membros https://admin.example.com/api/mcp
```

No Claude Code, abra `/mcp` e conclua o login no navegador. Claude Desktop/web possui sua própria interface de conectores e pode depender da conta/plano; os comandos acima são para Claude Code. Nenhum plugin de marketplace precisa ser publicado para conectar por URL.

## Pedidos que o agente pode executar

“Crie o produto Curso X, com estas cores, um entregável principal, duas seções, três módulos, PDFs e um bônus sete dias após a compra.”

O agente pode criar/editar produtos, remetente e hosts; configurar as quatro cores e a fonte disponível; criar/editar/ordenar entregáveis, seções, módulos e aulas; vincular vídeos e arquivos; configurar capas, banners desktop/mobile e pop-up; consultar ofertas Cakto e ligar ofertas existentes aos entregáveis locais.

O endpoint não oferece exclusão de produtos, módulos, aulas ou acessos; não expõe compradores, senhas ou credenciais. Mudar o tipo de uma aula pode remover vínculos de arquivo e exige `confirmFileRemoval: true`, após confirmação específica do dono. A proteção também é aplicada dentro da transação que altera a aula.

Criar um produto começa com hosts e imagens vazios. Não o torna automaticamente disponível num domínio público. DNS, Vercel, verificação de remetente, credenciais e criação de ofertas no serviço externo continuam sendo tarefas dos respectivos provedores. `validate_product_setup` informa configuração incompleta e distingue essas dependências externas de verificações locais.

## Contrato das ferramentas

Leituras recebem argumentos diretos. `list_products` pagina com `cursor` e `limit` (padrão 25, máximo 100). `get_product` recebe `productId` e uma seção: `product`, `sections`, `modules`, `items`, `offerables`, `banners` ou `popup`. Coleções também são paginadas.

Escritas recebem um envelope. Exemplo de `create_product`:

```json
{
  "requestId": "bfccae71-348a-4adc-9e8a-e12b57c61c57",
  "input": {
    "slug": "curso-x",
    "name": "Curso X",
    "accent": "#ff4500",
    "background": "#050505",
    "surface": "#111111",
    "text": "#f5f2f0",
    "headingFont": "inter"
  }
}
```

Para alterar um produto existente ou criar conteúdo nele, leia `get_product` com `section: "product"` e envie sua `revision` como `expectedRevision`, ao lado de `requestId` e `input`. Depois de uma escrita, use a revisão devolvida ou releia o produto. Os schemas descobertos em `tools/list` especificam os campos completos de cada operação; atualizações preservam o contrato do painel e não são patches genéricos.

Reutilize o mesmo `requestId` e a mesma entrada em uma tentativa após timeout. O recibo e a alteração são gravados na mesma transação: o retry devolve o resultado anterior sem criar uma segunda aula/módulo. Reutilizar o ID com entrada diferente retorna `request_conflict`. Revisão desatualizada retorna `conflict`; releia o estado antes de tentar uma edição nova. A revisão também muda quando o painel edita o catálogo.

## Arquivos

1. Peça `request_asset_upload` com produto, finalidade, MIME e tamanho real.
2. Se o cliente consegue enviar bytes, faça PUT na URL curta retornada com o MIME indicado. Caso contrário, abra `uploadPage` e envie o arquivo com seu login administrativo.
3. Consulte `get_asset_upload`: `pending` significa que falta um arquivo válido, `uploaded` significa que os bytes foram verificados, e `completed` significa que o vínculo foi concluído.
4. Execute `attach_asset` com ticket, destino, idioma e revisão atual do produto. Para banner mobile, use `targetKind: "bannerMobile"`. Logo/favicon são finalizados pela página autenticada de upload.

Tickets expiram em 600 segundos. Limites: imagens de catálogo 3 MB, branding 1 MB, PDF e planilha Excel (`xlsx`, OOXML; `.xls` antigo e `.xlsm` não são aceitos) 50 MB e áudio 300 MB. Aulas do tipo `link` não têm arquivo: use `set_item_link` com uma URL `https://`. Arquivos grandes vão diretamente ao R2, sem base64 ou passagem pela Server Action. Tipo declarado e extensão não bastam: o servidor verifica os bytes. O bucket permanece privado; configure o CORS de PUT do R2 conforme `docs/onboarding.md`.

## Desconexão, armazenamento e limites

Em `/admin/integracoes`, “Desconectar todas as integrações” invalida os JWTs emitidos, elimina consentimentos e refresh tokens e mantém o login do painel. Bloqueio do usuário, perda de papel ou de 2FA também impedem chamadas seguintes. Novas conexões precisam de consentimento.

O limite de chamadas autenticadas é 120 por minuto por administrador, compartilhado entre instâncias. DCR é limitado a 10 registros por hora por IP; a emissão de tokens tem limite próprio. Os escopos do MCP só permitem produtos e catálogo.

Recibos de sucesso e tickets antigos têm retenção mínima de 30 dias. Cada escrita elimina até 100 recibos criados há mais de 30 dias e 100 tickets expirados há mais de 30 dias, com índices e `SKIP LOCKED`. Sem novas escritas, a limpeza fica para a próxima execução. Depois dessa janela, não use um ID antigo para recuperar um resultado. A limpeza remove metadados, não arquivos vinculados do R2 nem a auditoria histórica.

PostgreSQL pode abortar uma das transações numa edição concorrente entre painel e MCP. Em caso de falha transitória, tente novamente com o mesmo `requestId`; numa revisão conflitante, releia o produto. Os testes de concorrência locais usam PGlite e não substituem um ensaio com múltiplas conexões no PostgreSQL de produção.

## Evidências e fontes

A implementação possui testes reais do provedor para DCR, login/TOTP, consentimento, PKCE S256, JWT/JWKS, refresh e revogação; testes HTTP do SDK e transações PGlite. A disponibilidade dos executáveis Claude Code/Codex não equivale à validação do login nas respectivas interfaces. Conexão nativa no ambiente publicado, R2 real e DNS/SMTP dependem da ativação acima.

- [MCP no Codex](https://learn.chatgpt.com/docs/extend/mcp?surface=cli)
- [MCP no Claude Code](https://code.claude.com/docs/en/mcp)
- [Better Auth MCP](https://better-auth.com/docs/plugins/mcp)
- [Better Auth OAuth Provider](https://better-auth.com/docs/plugins/oauth-provider)
