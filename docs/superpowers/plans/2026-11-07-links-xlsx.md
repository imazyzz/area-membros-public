# Links externos e planilhas Excel

Objetivo: permitir entregar uma pasta do Canva por botão e uma planilha .xlsx por download na área de membros. Escopo autorizado pelo pedido; execução direta conforme AGENTS.md.

Decisão: reutilizar itens, arquivos por idioma, editor, upload R2 e autorização existentes. Adicionar tipos `link` e `xlsx` e coluna nullable `external_url`, preservando URLs de vídeo. Um item é suficiente para o botão; o título é seu texto. Sem leitor de planilhas nem conversão de URLs da descrição.

- [x] Reproduzir rejeição dos novos tipos em teste.
- [x] Atualizar schema, gerar e revisar migration sem banco real.
- [x] Integrar ações, editor, catálogo autorizado e apresentação.
- [x] Testar links HTTPS, bloqueio/drip/idioma, XLSX inválido, limites e download protegido.
- [ ] Concluir revisão independente, verificação completa e amostra visual.

Estado em 2026-11-07: implementação local; migration gerada e aplicada apenas no PGlite. Testes focados iniciais passaram; revisão independente encontrou identificação ZIP insuficiente, corrigida com metadados OOXML e descompressão limitada. Tipos passaram antes dos últimos ajustes do parser. Verificação completa interrompida a pedido do usuário por lentidão no Mac; um teste excedeu o timeout de preparação. Nenhum resultado final de build, lint tipado ou navegador. Servidor, testes e navegador desta tarefa encerrados e rota temporária removida. Próximo passo: usuário testar, autorizar/aplicar migration no destino correto e publicar. Não retomar verificações automaticamente.

Integração solicitada pelo usuário: `origin/main` trouxe a extração das ações para `src/server/catalog/items.ts` e migrations 0007–0009. A funcionalidade foi portada ao serviço compartilhado; o painel mantém wrappers de autenticação e refresh. A migration de links/Excel foi renomeada para 0010 com SQL e timestamp originais preservados. Conferências leves: ausência de marcadores de conflito, `git diff --check`, ordem cronológica do journal, identidade do SQL e limite de linhas dos dicionários. Testes/build continuam suspensos por solicitação do usuário. Ver instrução de compatibilidade do histórico em `docs/setup.md`.
