# Revisão do projeto e melhorias — 14/11/2026

Escopo: executar um teste de uso antes das alterações, corrigir o banco que não atualizava, suavizar transições, permitir excluir extrações e identificar o que falta no projeto. Hospedagem, CI, integração com o sistema principal e alimentação automática do banco continuam fora deste ciclo, conforme decisões anteriores.

## Teste antes de alterar

Backend 3000, frontend 5173 e Ollama responderam HTTP 200. O ensaio foi feito em cópia isolada, com PostgreSQL temporário e dados fictícios, nas portas 3107/5174. Não houve participantes humanos ou alterações em questões do usuário.

A falha foi reproduzida em duas abas: uma abriu o banco vazio; na outra, a questão foi aprovada e a interface confirmou a publicação. A aba do banco continuou vazia. O código consultava apenas na montagem, na pesquisa e na paginação, sem comunicação entre abas ou recarga ao recuperar foco.

## Entrega

### Banco atualizado

- Cada salvamento de revisão emite aviso na página e em outras abas da mesma origem, usando evento local e uma chave de versão no armazenamento do navegador. Essa chave não contém questões ou dados de estudantes.
- O banco também consulta novamente ao recuperar foco ou visibilidade. Eventos próximos são agrupados em 150 ms; requisições anteriores são canceladas pelo efeito de carregamento.
- Consultas enviam cache no-store e a API retorna Cache-Control: no-store.
- Botão **Atualizar banco** para consulta explícita. Os filtros permanecem aplicados e podem ocultar novas publicações.
- Não há transmissão ao vivo entre computadores: alterações de outros dispositivos aparecem ao atualizar ou voltar à janela.
- Corrigida a legibilidade dos rótulos dos filtros sobre o fundo roxo.

### Transições

Entrada suave das páginas, questões, cartões, avisos e diálogo; transições de cores, bordas, foco e botões. A revisão permanece montada ao navegar para preservar arquivos e rascunhos. A preferência prefers-reduced-motion desativa as animações. Não foi adicionada biblioteca de animação.

### Excluir extração

O botão na revisão abre diálogo nativo com confirmação, foco inicial na ação de manter a extração e fechamento por Escape. A exclusão guarda uma marca de lixeira, cancela classificação ativa e esconde a revisão. **Desfazer exclusão** restaura a extração na página atual. Questões publicadas e seus documentos de origem permanecem disponíveis no banco.

A exclusão compara as revisões de todas as questões com as enviadas pela tela; se alguém alterou o conteúdo, retorna 409 sem excluir. Restauração e exclusão usam o bloqueio por documento. No modo por arquivos, um bloqueio aninhado causava espera por si mesmo; a regressão adicionada detectou o problema e a operação agora reutiliza o bloqueio dentro do mesmo contexto ativo.

Persistência: migração **010_extraction_trash.sql**, coluna deleted_at, sem remoção de conteúdo. A inicialização aplica a migração pendente; o rollback recusa remover a coluna enquanto houver extrações marcadas. Arquivos legados excluídos não são reimportados automaticamente como revisões ativas.

Contratos:

- DELETE /documents/:id com {expectedRevisions:[{id,revision}]} exclui de forma reversível; revisão divergente retorna 409.
- POST /documents/:id/restore restaura; ausência após retenção retorna 404.
- GET da revisão e PATCH de questões retornam 404 enquanto a extração estiver excluída.

Limites: não há ainda uma tela geral de lixeira; desfazer fica disponível na página atual. Revisões não publicadas continuam sujeitas à retenção e podem deixar de ser recuperáveis quando essa limpeza ocorrer. Excluir extração não significa retirar questões publicadas: para isso, reabra a extração e mantenha a questão em revisão ou rejeite-a.

## Validação final

- Suíte geral: 157 testes; 155 aprovados, nenhuma falha, 2 integrações opcionais omitidas nessa suíte.
- PostgreSQL real: 6 testes aprovados em banco temporário, incluindo versões, publicação, cancelamento, exclusão, restauração, rollback protegido e ausência de cache.
- Lint e build dos dois projetos aprovados.
- Inventário auxiliar: 72 fontes e 40 arquivos de teste/apoio; nenhum arquivo inalcançável, exportação sem referência ou classe CSS candidata apontada. Não é prova de ausência absoluta de código morto.
- Navegador: aprovação atualizou automaticamente a aba do banco; retirar aprovação esvaziou a lista; republicar fez a questão reaparecer. Atualização manual também conferida.
- Navegador: cancelar exclusão manteve a revisão; confirmar removeu a tela e ofereceu desfazer; restaurar reabriu a revisão com estado aprovado. A questão permaneceu no banco durante todo esse fluxo.
- Modo celular: revisão sem estouro horizontal no painel observado. CSS de entrada mentary-enter confirmado em execução; regras de movimento reduzido verificadas no código, sem alterar a preferência do sistema.
- Nenhum erro de console encontrado na aba do banco. O cenário usou classificação fictícia para focar sincronização/exclusão; não foi uma nova medição da qualidade pedagógica da IA. OCR completo não foi repetido porque reconhecimento e parser não foram alterados.

Capturas: ../tmp/excluir-extracao-dialogo.png e ../tmp/banco-atualizado-teste.png. Banco e servidores exclusivos do ensaio foram encerrados; serviços habituais preservados.

## O que ainda falta, por prioridade

| Prioridade | Pendência real | Evidência/impacto |
| --- | --- | --- |
| Alta | Montar avaliações selecionando questões do banco | O banco permite seleção/exportação JSON; o editor de avaliações começa por questões manuais. Falta levar diretamente essa seleção para uma avaliação nova. |
| Alta | Detalhar desempenho de cada estudante por habilidade/descritor | Há resultados gerais por estudante e por habilidade/descritor, além de questões relacionadas. Falta o cruzamento individual, pedido entre os critérios da issue 31. |
| Alta | Validar IA/OCR com acervo variado e professores | Ensaios sintéticos não certificam precisão em provas reais, fórmulas, tabelas e figuras. O protocolo existe; a homologação humana da issue 43 está pendente. Na medição anterior, Lei de Ohm ainda recebeu Ciências em vez de Física; dificuldade segue estimativa. |
| Média | Histórico pesquisável de extrações e lixeira navegável | A revisão é aberta pelo documento/URL. O novo desfazer funciona durante a página, mas falta uma listagem para retomar trabalhos e recuperar extrações após fechar a aba. |
| Média | Exercitar recuperação por backup | Há orientação para preservar PostgreSQL e originais; falta evidência de restauração completa em ambiente separado, sem tocar no banco do usuário. |
| Média | Reconciliar as issues com a implementação atual | A consulta ao GitHub encontrou itens abertos cujo texto ainda descreve funcionalidades já presentes localmente, incluindo avaliações, rascunhos, fila e concorrência. Separar implementação local, critérios realmente incompletos e revisão/integração do código. Não foram fechadas issues nem alterado o GitHub nesta rodada. |

Referências consultadas: [issue 31 — relatório por descritor](https://github.com/pedrosilva76986974-afk/Mentary-47-squad/issues/31), [issue 43 — homologação](https://github.com/pedrosilva76986974-afk/Mentary-47-squad/issues/43), [issue 38 — concorrência](https://github.com/pedrosilva76986974-afk/Mentary-47-squad/issues/38), [issue 42 — fila durável](https://github.com/pedrosilva76986974-afk/Mentary-47-squad/issues/42).

As issues abertas não significam automaticamente código ausente: várias registram revisão/integração ainda não concluída no repositório. Permissões por perfil pertencem ao sistema principal, cuja integração foi adiada; não foram trazidas para o escopo atual.
