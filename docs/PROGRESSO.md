# Histórico de implementação

O estado consolidado das issues está em [AUDITORIA-ISSUES.md](AUDITORIA-ISSUES.md). Os registros abaixo são históricos; pendências antigas podem ter sido substituídas pelas entregas posteriores.

## Banco próprio e seis frentes — 07/11/2026

A dependência do banco externo Mentary foi retirada do fluxo de publicação. As migrations 005–007 criam banco.questions e banco.question_sources no PostgreSQL local, mantendo extrator para revisão e o legado intacto. Aprovar publica na mesma transação; pendentes/rejeitadas não aparecem na consulta. Reabrir retira aquela origem ativa. Duplicatas exatas normalizadas compartilham a questão e preservam todas as origens. Equivalência semântica, paráfrases e alternativas reordenadas ainda exigem conferência humana. O bloqueio histórico da #17 descrito abaixo foi substituído por esta implementação autorizada de banco próprio.

Frentes entregues: publicação/deduplicação (#17); consulta, sete filtros combináveis, paginação, seleção e exportação JSON (#18); recortes visuais automáticos por posição e ajuste manual (#10); página desconhecida persistida sem inventar número (#11); corpus automatizado de OCR real em PNG/JPEG/PDF escaneado, incluindo correção contextual de marcador AJ; documentação, diagrama (#24), catálogo de bugs, lint e CI. A retenção protege documentos com publicação ativa. BNCC continua manual e não bloqueia publicação.

Validação de uso simulada em navegador: duas questões do PDF fictício teste-banco-proprio-simulado.pdf, aprovação/publicação, recorte, página desconhecida, filtros combinados, seleção/exportação e rejeição de seleção desatualizada após reabrir uma questão. Tela de 390 px sem transbordamento horizontal; foco de teclado verificado. Não houve participantes humanos. A correção do proxy /questions resolveu resposta HTML na consulta; a seleção exibida é limpa quando a API detecta retirada de questão.

Validação automatizada: suíte geral com 115 testes (113 aprovados e duas integrações optativas ignoradas); PostgreSQL isolado e OCR real executados separadamente. Lint e builds em ambos os módulos. Auditoria das dependências sem vulnerabilidades conhecidas após atualizações compatíveis. CI adicionada; execução remota só deve ser considerada aprovada após consulta ao GitHub Actions.

Limites: associação visual automática depende de âncoras e layout identificáveis; ambiguidades ficam disponíveis para ajuste manual. Corpus é sintético e pequeno, não comprova precisão universal. Não inclui geração de avaliação formatada, integração com catálogo oficial BNCC, autenticação multiusuário nem painel pedagógico. Consulte database/README.md, docs/DIAGRAMA-DE-CLASSES.md, docs/CATALOGO-DE-BUGS.md e docs/TESTES-DE-TELA.md.
# Ciclos de desenvolvimento — 04/11/2026

## Editor por componentes — 07/11/2026

Substituído o textarea com sintaxe `rótulo | texto` por componente de edição estruturada. Categorias: 01 Enunciado, 02 Alternativas, 03 Gabarito/revisão e 04 Classificação pedagógica. Alternativas possuem campos próprios e botões para inclusão/remoção; o gabarito acompanha mudança de rótulo e é limpo quando sua opção é removida. Nenhuma alternativa restante é renumerada automaticamente. Alterações são locais até salvar e ficam sinalizadas. Validado em navegador com revisão fictícia, teclado e tela de 390 px. A identidade Mentary foi mantida.

## Reorganização UI/UX — 07/11/2026

Após o upload, a apresentação institucional dá lugar à área de revisão. Marca, roxo, azul e verde Mentary foram preservados. Cabeçalho mostra documento e contadores de status; análise IA e detalhes técnicos ficam recolhidos. Conteúdo, fonte e edição textual ficam à esquerda em desktop; decisões de revisão, gabarito, classificação e ações ficam no painel direito. Até 1000 px os painéis passam para uma coluna. O formulário de novo envio abre por ação explícita, sem ocupar permanentemente o topo da revisão. Mensagens de salvamento aparecem no contexto da revisão, sem duplicação no formulário escondido.

Homologação real no navegador: navegação à questão 2 do documento fictício, seleção de gabarito, edição de responsável e área, salvamento confirmado, abertura/fechamento do novo envio e foco por Tab. Conferidos 1366 px (duas colunas) e 390 px (uma coluna), sem transbordamento horizontal. Cabeçalho principal H1 e foco visível confirmados. Dados editados pertencem exclusivamente à revisão fictícia de teste. Não houve teste com participantes humanos.

## Interface e testes de uso simulados — 07/11/2026

A #4 foi confirmada como atendida pelo responsável no GitHub; não permanece como bloqueio desta execução.

Reorganizada a revisão com um cartão por vez, navegação entre questões, sugestões da IA dentro do cartão correspondente, editor recolhível e diagnóstico técnico sob demanda. Corrigidos o total undefined ao reabrir revisões e onze handlers que liam event.currentTarget dentro de atualizadores adiados do React, causando tela em branco ao editar. Valores dos eventos são capturados antes de atualizar o estado.

Foram executados testes reais na tela com dados fictícios, incluindo aprovação bloqueada, gabarito, responsável, aprovação/reabertura, navegação, foco e cancelamento da IA em 390 px. Evidências textuais e limites em docs/TESTES-DE-TELA.md. Não se trata de teste com usuários humanos. A inicialização da análise foi ajustada para consultar o estado existente antes de iniciar uma nova tarefa; reabrir uma revisão cancelada não deve reiniciá-la automaticamente.

O teste revelou reinícios do backend por monitoramento de arquivos gerados. Substituído o watcher nativo pelo watcher do tsx com exclusão de uploads/public; repetido o cenário de aprovação com sucesso.

Verificação final: 94 testes gerais passaram, zero falhas e um teste PostgreSQL optativo ignorado na suíte comum; esse teste foi executado separadamente em banco isolado e passou. Build/typecheck frontend passou. Cancelamento ao reabrir foi confirmado também na tela. Lint dedicado permanece uma pendência; checagem de espaços do Git é distinta de lint.

Próxima etapa #17 bloqueada pela ausência do SQL oficial do destino public.questions. Solicitado ao responsável o link da migration. A #18 depende da definição dos registros publicados; não foi implementada uma consulta que fingisse publicar dados no banco definitivo. A view de preparação existente não é equivalente à publicação. Nenhuma tabela de referência foi inventada ou substituída.

## Cancelamento de upload e IA — issue #23 — 06/11/2026

Implementado botão de cancelamento do upload com AbortController; o backend observa a desconexão e propaga AbortSignal para PDF/renderização/OCR, verifica cancelamento entre etapas e desfaz os registros da requisição cancelada antes de devolver sucesso. O worker OCR ativo é terminado no cancelamento. Operações nativas curtas/validação/armazenamento já iniciados não são preemptivos; seu resultado é descartado ou desfeito ao observar o sinal.

Acrescentado cancelamento explícito da análise pedagógica: endpoint POST /documents/{id}/classification/cancel, botão na revisão, estado persistido cancelled, interrupção do fetch e dos próximos lotes, preservação de resultados parciais e repetição após cancelamento. Tarefas enfileiradas canceladas não chamam Ollama. Conclusões existentes são preservadas. Documentos sem questões não iniciam IA no frontend e são rejeitados nessa rota pelo backend.

Validação: 94 testes passaram, zero falhas, um teste PostgreSQL optativo ignorado; builds backend e frontend passaram. Regressões cobrem PDF com duas páginas abortado no primeiro OCR, cancelamento antes da extração, requisição Ollama pendente abortada, tarefa enfileirada cancelada, repetição idempotente e nova análise. Não foi homologada visualmente a interação no navegador nem demonstrada liberação imediata de GPU; abortar a chamada não descarrega necessariamente o modelo.

## Recuperar análise com BNCC malformada — 06/11/2026

O PDF de erro mostrou `Sugestão pedagógica inválida`. A falha foi reproduzida com Qwen 3.5 4B no documento de 13 questões: o modelo retornou descrições no array de códigos e exemplos incompletos como EM13MAT02. A validação anterior rejeitava o lote inteiro, inclusive suas classificações não BNCC.

Agora códigos completos podem ser extraídos de descrições; códigos incompletos são descartados com aviso, sem inventar dígitos ou perder área, disciplina e tipo. Não há validação de existência em catálogo oficial. A validação estrutural de índices e duplicatas continua obrigatória.

Cada lote concluído é persistido e mostrado na tela durante o processamento. Nova execução real no mesmo documento terminou com 13 sugestões, com progresso observado em 5 e 10 itens. Seis testes direcionados passaram, ambos os builds passaram. Os metadados confirmados não são preenchidos automaticamente: as sugestões surgem automaticamente para conferência e cópia explícita dos campos vazios.

## Questão 5 com alternativas numéricas — 06/11/2026

O relato em PDF foi comparado com o arquivo original `Lista de Questoes para Teste de OCR (1).pdf`. A questão 5 tinha alternativas `1.` a `5.` com pares de raízes, não reconhecidas pelo extrator de alternativas. Foi acrescentado reconhecimento conservador de sequências numéricas pontuadas com respostas numéricas/equações e leitura de gabaritos explícitos como `Q05: 1`, preservando os rótulos originais.

Reprocessamento real: 13 questões mantidas; questão 5 com cinco alternativas e gabarito `1`. Teste de regressão inclui a questão seguinte e gabarito misto letra/número. Suíte: 89 testes passaram, zero falhas, um teste PostgreSQL optativo ignorado; build backend passou. Limite separado: expoentes e índices do PDF ainda podem perder sua posição no texto extraído; esta correção não reconstrói fórmulas nem resolve as questões.

O ambiente local não tinha OLLAMA_MODEL; foi configurado `qwen3.5:4b` e o backend foi reiniciado com sucesso. O arquivo de ambiente local não é versionado.

## Respostas vazias da API — 06/11/2026

Relato: `Response.json(): Unexpected end of JSON input`. As chamadas do frontend liam JSON diretamente, inclusive quando o corpo estava vazio. Foi acrescentado um leitor compartilhado que trata respostas vazias, HTML, JSON truncado e formato inesperado; preserva mensagens de validação enviadas pela API. Upload, consulta, salvamento e análise pedagógica usam o leitor.

Validação: dois testes de regressão passaram e o build/typecheck do frontend passou. Na inspeção ao vivo, `/health` respondeu 200 com JSON, e uma consulta inexistente pelo proxy de 5173 respondeu 404 com JSON. A falha transitória original não foi reproduzida; não foi atribuída uma causa de rede sem evidência. O tratamento evita a exceção de JSON, mas indisponibilidade da API ainda exige restabelecer o backend.

## Correção de inicialização — 06/11/2026

Foi reproduzido no banco existente o erro PostgreSQL 42P16 ao aplicar a migração 004: instalações antigas tinham a view com colunas em ordem diferente. A migração agora recria somente a view não materializada, sem CASCADE e sem remover dados das tabelas. O teste PostgreSQL isolado cobre também o formato legado. Após a correção, a migração aplicada no ambiente local permitiu iniciar a API e `/health` respondeu `{"status":"ok"}`. Endereços e comandos de execução permanecem os mesmos.

## Análise pedagógica posterior ao upload — 06/11/2026

O Ollama foi retirado da identificação síncrona. PDF.js/OCR e parser local devolvem a revisão sem esperar pela IA. A interface inicia uma solicitação posterior via POST e consulta o estado via GET, sem bloquear a edição.

Foi implementada fila serial com limite de vinte documentos ativos e lotes de cinco questões. As sugestões e os estados são salvos em arquivos separados das revisões. Solicitações simultâneas são deduplicadas; resultados do mesmo conteúdo/modelo são reutilizados. Falhas podem ser repetidas e análises interrompidas por reinício são sinalizadas. A fila é para uma instância do servidor; não há recuperação automática ou coordenação distribuída.

A IA sugere área, disciplina, tipo de questão e BNCC com justificativa e confiança. Ano/série e disciplina já informados são enviados como contexto. Mudanças no enunciado, alternativas ou contexto pedagógico invalidam as sugestões anteriores. Área e tipo foram acrescentados aos campos editáveis e são persistidos no JSON pedagógico existente. Sugestões média/alta podem preencher somente campos vazios após ação explícita do revisor; confiança baixa não permite cópia rápida. É necessário salvar para confirmar os dados.

Validação: suíte geral com 86 testes passando, zero falhas e um teste PostgreSQL optativo ignorado; ambos os builds passaram. Testes direcionados (cinco, incluindo o teste pai) cobriram retorno sem esperar pelo modelo, deduplicação, cache, falhas, repetição, preservação dos dados revisados, conteúdo desatualizado, reinício e rejeição de índices/códigos inválidos. Os testes antigos de filtragem síncrona pelo Ollama foram substituídos, pois esse comportamento foi removido.

Ensaio real com `qwen3.5:4b` em uma questão fictícia: aproximadamente 33 segundos na primeira execução e 3,3 segundos na segunda com modelo carregado. A resposta foi de baixa confiança e BNCC vazia; a primeira resposta também errou o tipo. Esses ensaios validam comunicação e formato, não acurácia pedagógica. As instruções foram ajustadas e a cópia rápida de baixa confiança foi bloqueada. Os tempos são amostras únicas, não benchmark.

Limites: códigos BNCC passam por validação de formato, sem consulta a catálogo oficial. Sua existência e pertinência não são garantidas pelo modelo. Conferência docente continua obrigatória. Não há classificação automática de gabarito, aprovação nem alteração de texto pela IA. O processamento em segundo plano ainda compartilha CPU/GPU com extração e OCR. Não foi feita homologação visual manual do navegador; os campos novos passaram por compilação e verificação de tipos.

## Retomada — 06/11/2026

O Docker Engine voltou a ficar disponível. Foi acrescentado um teste real de PostgreSQL que cria um banco com nome aleatório, aplica as migrações e remove apenas esse banco temporário ao terminar. O banco da aplicação permanece preservado.

Verificações reais: migrações 001–004, preservação da ordem das alternativas e do gabarito, importação legada sem sobrescrita, exclusão de questões pendentes/rejeitadas da view, índice correto começando em zero e rollback de uma gravação inválida sem perda da revisão anterior.

A migração 004 corrige a prontidão de exportação: metadados BNCC ausentes ou malformados retornam `false` e sinalizam a pendência. As migrações já publicadas não foram reescritas.

Validação desta retomada: 87 testes gerais passaram, sem falhas; o teste PostgreSQL é ignorado nessa execução comum e foi executado separadamente com sucesso. Builds do backend e frontend passaram. `git diff --check` passou. Lint dedicado continua não configurado.

Os ciclos funcionais de 04/11 foram revalidados. A indisponibilidade do Docker relatada abaixo é histórica e está resolvida. A publicação em `public.questions` continua pendente do schema oficial de destino e dos testes de integração dessa publicação. Não foi declarado atendimento integral às issues #17 e #18.

Base da execução: branch `pedro-backend`, commit `f3acfe6`. Escopo do produto: questões objetivas, com revisão humana dos candidatos incertos. As issues citadas pertencem a `pedrosilva76986974-afk/Mentary-47-squad`.

## Ciclo 1 — Integridade da aprovação (#14 e #16)

Problema: a validação era executada somente quando a atualização incluía `status: approved`. Uma edição posterior podia remover gabarito ou responsável e manter a questão aprovada.

Implementado:

- Validar o estado final em toda atualização que mantém a aprovação.
- Exigir enunciado, pelo menos duas alternativas com texto e rótulos não vazios e únicos, gabarito correspondente e responsável.
- Rejeitar alterações inválidas com HTTP 400, preservando os dados salvos.
- Permitir retirar dados obrigatórios junto com a devolução para `pending_review`.
- Retirar a validação dos UUIDs de dentro do laço de campos pedagógicos, evitando quatro execuções desnecessárias.

Validação: teste de integração aprova uma questão, tenta sete alterações inválidas e consulta o registro após cada tentativa. Confirma também a devolução para revisão com remoção do gabarito. A suíte de documentos passou com 36 testes nesta etapa.

Limites: a verificação cobriu a API e a persistência em arquivos temporários. Registros antigos inconsistentes não foram alterados automaticamente. PostgreSQL real e autenticação do responsável não foram validados; o responsável continua sendo informado pelo revisor, como na arquitetura existente.

## Ciclo 2 — Preservar candidatos incompletos (#9)

Problema: uma questão numerada sem instrução explícita de seleção podia desaparecer quando o OCR não recuperava suas alternativas. O Ollama também podia descartar candidatos incompletos.

Implementado:

- Manter candidatos numerados sem alternativas quando não apresentam instrução clara de resposta discursiva ou lista de cálculos.
- Preservar texto, identificação, páginas e sinalizações de componentes ausentes.
- Ignorar a classificação negativa do Ollama para candidatos com menos de duas alternativas e indicar manutenção das regras locais no diagnóstico.
- Manter a exclusão dos exercícios claramente discursivos e listas de equações já cobertos pelos testes.

Validação: dez testes direcionados de identificação/Ollama passaram. Foi acrescentada uma integração que envia um PDF sem alternativas e consulta a revisão para confirmar a persistência do candidato e das sinalizações.

Limites: o parser ainda precisa reconhecer um candidato. Não há garantia de recuperar texto ilegível ou questões cujos limites não foram identificados. Itens numerados ambíguos podem aparecer para rejeição manual. A issue #9 tem avanço validado, mas não representa homologação de todos os formatos de documentos.

## Ciclo 3 — Documentação (#1, #4 e #6)

- Restaurada a seção de integrantes e links conforme o README da `main` consultado no GitHub.
- Documentado o fluxo de branches `feature/USxx-descricao`, commits relacionados às issues e integração por Pull Request.
- Padronizadas as 12 histórias com prefixo `US`, mantendo os vínculos com RF01–RF12 e os critérios existentes.
- Documentadas as regras de aprovação e preservação de candidatos.

Validação: conferência das 12 identificações US e dos 12 requisitos RF; verificação de espaços pelo Git. A documentação da #4 está atendida, mas a configuração de proteção da `main` permanece sem confirmação. Nenhuma issue foi fechada ou movida no quadro nesta execução.

## Verificação final

| Verificação | Resultado |
| --- | --- |
| `node --import tsx --test --test-force-exit test/*.test.ts` no backend | 87 testes passaram; zero falhas e zero ignorados |
| `npm run build` no backend | Passou |
| `npm run build` no frontend | Typecheck e compilação passaram |
| `git diff --check` | Passou |
| Lint dedicado | O projeto não possui script/configuração de lint; o typecheck não equivale a lint |
| Integração com PostgreSQL real | Bloqueada: Docker Engine indisponível |

A opção `--test-force-exit` encerra o processo após os testes. Não foi demonstrado nesta execução o encerramento natural de todos os recursos de OCR; isso permanece uma tarefa de infraestrutura dos testes. Os testes de schema existentes verificam o SQL como texto, não executam migrações em um servidor PostgreSQL.

## Próximas prioridades e bloqueios

1. **#17 — Publicação no Banco Mentary:** disponibilizar PostgreSQL/Docker para testes isolados e obter a migration oficial de `public.questions` e suas referências. O README descreve o formato, mas não fornece todos os detalhes do schema. Implementar publicação transacional, vínculo de origem e prevenção de duplicatas, verificando UUIDs contra os registros de destino. Não considerar a view existente uma publicação concluída.
2. **#18 — Consulta e filtros:** implementar API e interface de consulta dos registros publicados, com paginação, filtros combinados e seleção de questões. Depende da definição e validação do banco de destino.
3. **#10 — Elementos visuais:** substituir a associação apenas por página por identificação da região visual de cada questão e validar páginas com várias questões/imagens.
4. **#11 — Origem sem página:** permitir representação explícita de página desconhecida no contrato, banco e interface, com migração validada.
5. **#4 — Proteção da main:** conferir no GitHub se Pull Requests são obrigatórios e alinhar as regras com a equipe. A documentação não altera as permissões do repositório.
6. **Infraestrutura:** configurar lint dedicado, identificar recursos que mantêm os testes abertos e acrescentar testes reais de migração/persistência em banco isolado.

Nenhum deploy, alteração de credenciais, reset de banco ou remoção de dados de usuário foi realizado.

## 2026-11-07 — Classificação pedagógica direta

- Ollama retorna somente área, disciplina, tipo e BNCC, sem justificativa, resolução ou confiança. Pensamento desativado e saída limitada.
- Classificação continua após a extração, em segundo plano. A tela preenche os campos vazios sem substituir dados humanos; salvar confirma os valores.
- Cache versionado para recalcular respostas do formato anterior.
- Validação: 98 testes, 97 passaram, 1 integração PostgreSQL ignorada pelo controle opcional; zero falhas. A primeira execução restrita encontrou impedimentos de arquivos/conexões; a execução com acesso local passou.
- Teste real com qwen3.5:4b retornou os campos esperados em aproximadamente 15 segundos para um exemplo. Não representa garantia de latência nem de acurácia BNCC.
- Tela validada com documento simulado: classificação concluída, campos preenchidos, alterações não salvas sinalizadas e gabarito/status preservados. Não houve estudo com usuários humanos.
- Limitação: validação BNCC verifica formato, não existência ou pertinência em catálogo oficial.

## 2026-11-07 — Ficha pedagógica e edição compacta

- Alternativas editáveis com letra e texto na mesma linha, bordas discretas, remoção e inclusão; rótulos acessíveis e foco visível preservados.
- Classificação v3 preenche área, disciplina, tipo, tema, descritor e dificuldade estimada diretamente no formulário aberto. Série só quando informada; sem análise narrativa ou cartão duplicado.
- BNCC excluída do contrato do Ollama e do preenchimento automático, inclusive quando o modelo envia esse campo indevidamente. Valores manuais existentes preservados. Cache antigo recalculado.
- Validação: suíte completa com 99 testes (98 passaram, 1 integração opcional PostgreSQL ignorada); após acrescentar regressão de cache antigo, os 11 testes focados passaram. Builds backend/frontend passaram.
- Navegador local e Qwen real: campos preenchidos, série/BNCC vazias, gabarito/status preservados; edição e Tab verificados com documento simulado. Nenhum teste com usuários humanos realizado.
- Limitação: dificuldade é estimativa; descritor é descrição textual, sem validação oficial. Dados precisam ser conferidos e salvos pelo revisor.

## 2026-11-07 — Status integrado e timeout incremental

- Status, cancelamento e nova tentativa movidos para dentro da classificação pedagógica, junto dos campos. Banner separado removido.
- Ollama recebe uma questão por chamada, com entrada e saída limitadas. Cada resultado é salvo e mostrado imediatamente.
- Timeout tem uma nova tentativa; cancelamento interrompe também essa tentativa. Retry manual retoma o prefixo já classificado do mesmo conteúdo/modelo e preserva resultados parciais. Erro de timeout agora em português.
- Cache v4 evita reutilização do fluxo anterior. Falhas de versão anterior também iniciam automaticamente o novo processamento na tela.
- Suíte: 101 testes, 100 passaram e uma integração opcional PostgreSQL ignorada, sem falhas. Teste adicional simula timeout, resposta parcial, falha e retomada sem repetir questões concluídas.

- Durante a validação foi reproduzido EPERM intermitente ao cancelar no Windows. Gravações do mesmo documento agora são serializadas, com retentativas curtas apenas para locks transitórios.
- Salvar valores preenchidos pela IA não invalida as demais questões pendentes; alterações humanas de conteúdo, disciplina ou série continuam invalidando quando diferem da classificação aceita.
- O modelo local excedeu 90s no teste real. Limite padrão por chamada ajustado para 300s (configurável por OLLAMA_TIMEOUT_MS), com instrução e saída menores. Isso evita interrupção prematura, mas não garante baixa latência; processamento continua fora do upload.

Validação final: as duas questões do documento simulado foram preenchidas pelo Qwen local, com status Concluída dentro da ficha. Primeira salva enquanto a segunda ainda processava; segunda preenchida em seguida. Suíte final após as correções: 100 passaram, 1 integração opcional ignorada, zero falhas (101 testes). Builds dos dois projetos aprovados. Latência real próxima de três minutos por questão neste ambiente; melhoria de fluxo não equivale a garantia de rapidez do modelo.

## 2026-11-07 — Meta de 15 segundos por classificação

- Perfil final neste Dell G15: qwen3.5:2b, OLLAMA_NUM_GPU=16, contexto 2048, saída máxima de 192 tokens por questão. Configuração local aplicada sem alterar credenciais. Valores de exemplo publicados em .env.example.
- IA retorna disciplina, série explícita, tema, descritor e dificuldade; backend associa áreas conhecidas e define múltipla escolha. Contexto reduzido somente na chamada de classificação, preservando a extração original. BNCC continua manual.
- Benchmark reproduzível: npm run benchmark:classification -- qwen3.5:2b, executado em src/backend. Faz aquecimento, cinco áreas, verifica campos e retorna erro quando a amostra não atende a meta. Não equivale a avaliação pedagógica completa.
- Resultado final da amostra: 5/5 abaixo de 15s e 5/5 nas verificações básicas; p50 4974ms, p95 5390ms, intervalo 4886–5390ms. Registro: docs/benchmarks/qwen3_5_2b-fast-gpu16.json.
- Alternativas menores foram rápidas mas produziram classificações ruins; 0.8B e 1.5B não foram escolhidos. Relatórios dos experimentos foram preservados. Ensaios interrompidos de candidatos lentos não contam como benchmarks completos.
- Primeiro teste de tela usou um servidor antigo na porta 3000, ainda com 4B. Instâncias duplicadas deste backend foram encerradas e uma única instância iniciada com o perfil correto. Corrigido o log de inicialização para não anunciar disponibilidade quando a porta está ocupada.
- Em seguida foi observada chamada de 23,7s com o 4B antigo ainda residente. Após liberar esse modelo, uma nova questão sem resultado em cache completou em 4941ms no 2B, com campos preenchidos e indicação Dentro da meta de 15s na tela. Limite não é SLA: carregamento, fila, pressão de memória e complexidade podem elevar o tempo.
- Métrica por questão inclui retentativa automática; fila e consulta do navegador ficam fora do orçamento. Teste de regressão verifica que o tempo da tentativa malsucedida não é ocultado. Cache v6 impede reutilização do perfil antigo.

Validação final: suíte completa com 104 testes (103 aprovados, 1 integração PostgreSQL opcional ignorada), sem falhas; builds backend/frontend aprovados. Após o ajuste final da métrica configurável, os 15 testes focados passaram. Meta exibida agora usa o valor configurado e inclui tentativas malsucedidas. Estado final local: apenas uma instância deste backend atendendo a porta 3000, com configuração qwen3.5:2b/16 camadas.

## Repetição imediata da classificação — CI Linux

A primeira execução remota revelou uma corrida preexistente: uma tarefa com status failed ainda permanecia no mapa de tarefas ativas durante a gravação final, impedindo nova tentativa imediata. A deduplicação agora considera apenas queued/running; a gravação continua serializada e a limpeza antiga respeita a identidade da tarefa nova. O teste exige resposta 202 sem devolver a falha anterior. Não se trata de timeout do modelo nem de problema no banco.

## Corpus OCR portátil — CI Linux

A geração sintética com Arial dependia de fonte instalada no Windows e produziu texto incompleto no runner Linux. O corpus passou a rasterizar Helvetica padrão via PDF.js, usando os recursos de fontes do projeto. Mantidos todos os critérios do OCR real em PNG, JPEG e PDF escaneado. A nova amostra também revelou AJ5 sem espaço; a recuperação contextual agora aceita esse formato somente junto de alternativas vizinhas válidas. Regressão negativa de texto AI 5 permanece.

## Navegação preserva envio e revisão — 07/11/2026

Os links Enviar material e Banco de questões agora usam navegação interna. O componente de envio/revisão permanece montado: arquivo selecionado, requisição em andamento, resultado, questão selecionada, classificação e rascunhos locais sobrevivem à troca de tela. Voltar/avançar do navegador acompanha a tela pelo evento popstate. Links externos, abertura modificada/nova aba e links diretos de revisão mantêm comportamento normal. Ao entrar no banco, a consulta é renovada para mostrar novas aprovações.

Validado em navegador com mentary-navegacao-simulado.pdf: selecionar arquivo, ir ao banco e retornar; enviar e sair durante a requisição; voltar à revisão com questão, alternativas e gabarito; editar responsável sem salvar, navegar ao banco e voltar pelo histórico, preservando rascunho e aviso de alterações. A classificação concluiu e preencheu os campos durante o ensaio. Lint e build frontend passaram. Não houve edição de documentos do usuário nem participantes humanos.

Escopo: preservação durante a navegação interna na mesma aba. Recarregar a página, fechar a aba ou abrir links diretos continua iniciando outra instância; rascunhos não salvos não são persistidos em banco por esta alteração.

## 11/11/2026 — Auditoria das issues e fechamento das lacunas do extrator

Comparadas as 22 issues existentes com código, testes e histórias. US13–US20 não tinham issues: cadastradas como #27–#34, com critérios, prioridades e dependências. Por decisão do responsável, avaliações e dashboards permanecem no backlog; não foram implementados neste ciclo. Numeração documental padronizada em US.

Correções implementadas:

- A troca da página do recorte substitui a referência principal e mantém referências secundárias; coordenadas não finitas são rejeitadas antes do envio.
- Falha de inspeção visual em PDF gera aviso persistido por página e preserva texto legível. O cancelamento continua sendo propagado. Salvar outros campos não converte uma associação incerta em manual nem remove seu aviso; confirmar o recorte resolve o aviso.
- A mesma normalização de componentes incompletos é usada ao salvar e consultar uma revisão.
- Salvamento mantém edições feitas durante a requisição; somente o rascunho efetivamente salvo é limpo.
- Mudança da seleção limpa sua prévia; consulta/exportação não concorrem na tela, e sair do banco cancela a requisição pendente.
- Classificação cancelada ou falha mostra explicitamente a quantidade de resultados parciais preservados.
- Incluída a limpeza e separação de responsabilidades iniciada no ciclo anterior: tipos de revisão, campos pedagógicos, rascunhos, nomes da fila e remoção de código sem chamadas/arquivos vazios.

Validação local: lint e builds dos dois projetos passaram. Suíte geral: 125 testes, 123 passaram, zero falhas e duas integrações opcionais desativadas. PostgreSQL real e OCR real são conferidos separadamente na execução remota da entrega. Não houve nova homologação com participantes humanos nem medição nova do desempenho pedagógico do modelo.

Configurações administrativas: proteção da main não pôde ser consultada (HTTP 403); Projects não pôde ser administrado com as ferramentas da integração. Esses pontos não foram marcados como concluídos pela auditoria. Nenhum estado de issue foi alterado para encerrar trabalho ainda não integrado.

## 12/11/2026 — Guia do código e revisão aprofundada

- Publicados GUIA-DO-CODIGO.md e REVISAO-CODIGO.md, com mapa de serviços/componentes, fluxos, API, erros, dados, configuração, testes, manutenção e limites.
- Issues #36–#43 registram documentação, retenção, concorrência parcial, erros/limites de renderização, autenticação, recuperação de rascunhos, fila distribuída e homologação humana. Avaliações/dashboards continuam no backlog #27–#34; não foram implementados.
- Revisões concorrentes do mesmo documento são serializadas na instância atual. Leituras PostgreSQL usam snapshot consistente; garantia entre servidores/controle de versão continuam pendentes em #38.
- Retenção agora inclui classificações; não remove documentos com análise ativa. Início/consulta e exclusão são coordenados, sem bloquear documentos independentes.
- JSON inválido e excessivo retornam 400/413. OCR e prévia de PDF validam limites de canvas antes da alocação nativa.
- Removidos contador permanentemente oculto, dados sem consumo no frontend, cinco exportações de tipos internas e configuração de teste sem efeito. Compatibilidades de dados antigos foram mantidas.
- Novo npm run audit:source inventaria 49 arquivos de produção e 32 arquivos de teste; sem candidatos remanescentes a arquivos/exports/CSS sem referência. Análise auxiliar, não prova de ausência de todo código morto.
- Validação local final: lint/build dos dois projetos aprovados; 133 testes, 131 aprovados, zero falhas e duas integrações opcionais desativadas na suíte geral. PostgreSQL e OCR reais são conferidos no novo commit do PR #35.

Sem teste de carga, pesquisa com professores ou validação de múltiplas instâncias nesta rodada. Nenhum dado real, credencial ou estado de issue foi removido para simular conclusão.

## 12/11/2026 — Teste de uso no navegador

Ensaio com PDF/imagem/TXT fictícios, sem participantes humanos, detalhado em RELATORIO-TESTE-USO-2026-11-12.md. Verificados envio, classificação/cancelamento, edição, validação de aprovação, fonte visual, páginas desconhecidas, publicação/retirada, filtros, exportação, navegação, teclado e largura móvel de 390 px.

Corrigidos seis problemas observados: digitação de várias habilidades BNCC consumia a vírgula; endereço da revisão não era preservado ao voltar do banco; título da aba não acompanhava a tela; feedback da questão anterior permanecia; lacuna A/C causada por OCR não gerava aviso específico de alternativas; cancelamento no navegador não fechava a conexão da API através do proxy Vite.

JSON exportado conferido com duas habilidades separadas e gabarito correto. Publicação fictícia retirada ao final; nenhuma revisão real foi alterada. Cancelamento de envio durante OCR confirmado pela interface; inspeção posterior revelou processamento residual na API. Após corrigir o proxy, requisição real abortada deixou zero novos registros. Teste de regressão falhou com a configuração anterior e passou com a corrigida. Capturas locais em tmp/ux-20261112.

Lint/build frontend e backend aprovados. Suíte geral: 138 testes, 136 aprovados, zero falhas, duas integrações opcionais separadas. O CI do commit final valida também PostgreSQL e OCR reais. Omissão de texto pelo OCR continua possível; a nova heurística sinaliza a lacuna sem inventar conteúdo.

## 12/11/2026 — Recuperação, concorrência e início de avaliações

Login/autorização retirados do escopo deste módulo por decisão do responsável: serão fornecidos pelo sistema principal. CI do PR #26 integrado à branch de trabalho no GitHub. Seletor PC/Celular incluído na entrega.

Rascunhos locais optativos por até sete dias, recuperação/descarte/download e bloqueio de restauração sobre versão modificada. Questões recebem hash de revisão; o frontend envia a versão esperada e recebe 409 em conflito. Revisões PostgreSQL usam a mesma transação e trava por documento entre processos. Clientes legados devem passar a enviar expectedRevision.

Fila PostgreSQL persiste entrada, parciais, cursor, posse, lease e tentativas; worker na inicialização e a cada dois segundos. Testes em processos independentes comprovaram exclusão mútua, queda, retomada sem repetir parcial confirmado e cancelamento entre servidores. Modo por arquivos continua local, com retentativa manual. Armazenamento compartilhado dos originais ainda depende da integração/infraestrutura.

Primeira entrega de avaliações: importação JSON e API, snapshots e resultados persistidos, idempotência, correção com omissões, métricas por estudante/questão/BNCC/descritor, filtros de escola/turma/período e comparação de duas aplicações. Metas/alertas e análise longitudinal ficam para a continuação. Contrato e exemplo fictício em AVALIACOES-E-INTEGRACAO.md e EXEMPLO-AVALIACAO.json.

Validação local: 143 testes gerais, 141 aprovados, zero falhas, duas integrações opcionais separadas. PostgreSQL: quatro testes aprovados, incluindo três cenários adicionais. Lint/build dos dois projetos aprovados. Inventário: 55 arquivos de produção, 36 arquivos de teste/apoio, sem candidatos sem referência.

Ensaio de navegador em banco temporário isolado: recuperação após recarga, salvamento/limpeza do rascunho, dashboard com 2 acertos/1 erro/3 omissões (33,33%), comparação, largura de 390 px sem transbordamento da página e reimportação idempotente pelo seletor de arquivos. Console sem erros capturados. Não houve teste com professores: protocolo preparado em PROTOCOLO-HOMOLOGACAO.md, execução humana pendente em #43.

## 12/11/2026 — Foco no dashboard, sem novas alterações de CI

Visão geral redesenhada com indicadores, distribuição circular de respostas, barras por BNCC/descritor, referência ajustável de atenção e consulta às questões que originam cada grupo. Visões separadas de estudantes, questões, habilidades e descritores; busca de estudante, filtro abaixo da referência e exportação CSV. Comparação mostra diferença em pontos percentuais e tabelas de habilidades/descritores.

Demonstração exclusivamente em memória com duas aplicações fictícias, seis estudantes e seis questões. Primeira aplicação: 25 acertos, 8 erros, 3 omissões, 69,44%; segunda: 28 acertos, 6 erros, 2 omissões, 77,78%. Diferença exibida: +8,34 p.p. Nenhum exemplo enviado à API. Retorno aos dados reais confirmou estado vazio sem misturar exemplos.

Três testes locais novos cobrem limites de atenção, reconciliação dos exemplos, questões relacionadas, CSV com tempo ausente e proteção de fórmulas. Ensaio no navegador verificou mapa, referência de 60%/80%, busca, comparação, download CSV, console sem erros e formato de celular de 390 px sem transbordamento. Build/typecheck/lint aprovados. Capturas em tmp/ux-20261112/dashboard-visao-geral-final.png e dashboard-mobile-final.png. Alterações desta continuação permanecem locais; nenhum novo trabalho de CI foi iniciado.

## 12/11/2026 — Reteste de uso com modelo real

Relatório em RETESTE-USO-E-IA-2026-11-12.md e resultados reproduzíveis em benchmarks/validacao-classificacao-2026-11-12.json. Encontrada e corrigida falha real de preenchimento: a ordem de propriedades alterada pelo JSONB fazia uma classificação nova parecer desatualizada. Hash canônico e regressão PostgreSQL confirmam leitura/cache sem falso stale. Preservação de série explícita, revisão limitada de descritores, avisos e cache versão 7 incluídos.

Modelo configurado qwen3.5:2b mantido. Amostra real de 12 questões sintéticas: 11 atenderam todos os critérios automáticos; 12 áreas corretas; um caso de Física retornou Ciências, com aviso e necessidade de revisão humana. Série explícita preservada, BNCC não gerada e originais inalterados. Mediana de 2.572 ms e máximo de 3.788 ms na rodada. Não são métricas de acurácia geral; dificuldade não homologada.

Navegador: revisão multidisciplinar 3/3 preenchida, tema/BNCC humanos preservados, aprovação inválida bloqueada, publicação/filtros/exportação conferidos, seleção retirada em outra sessão bloqueada, cancelamento/retentativa e recuperação de rascunho confirmados. Dashboard com duas aplicações fictícias e métricas conferidas; largura de 390 px sem transbordamento. Geral: 150 testes, 148 aprovados, zero falhas e duas integrações opcionais separadas; PostgreSQL quatro aprovados e OCR quatro aprovados. Dados de ensaio isolados; bancos temporários removidos. Sem novo trabalho de CI.

## 12/11/2026 — Melhorias 1 a 4

Implementados cadastro/edição manual de avaliações com versões, alertas persistidos por escola, histórico da turma, checklist da revisão e conciliação de conflitos. IA recebeu restrição do refinamento de Ciências, proteção do mapeamento e cache v8; a amostra real permaneceu 11/12, com divergência explícita em Lei de Ohm. Lint/build aprovados; 153 testes gerais aprovados (2 opcionais separados), 5 testes PostgreSQL reais aprovados e ensaio de interface em banco temporário. Detalhes e limites: [relatório](MELHORIAS-1-A-4-2026-11-12.md).
## 13/11/2026 — Visual das pendências

Painel redesenhado com resumo de questões pendentes e sem pendências de campos, progresso, filtros por categoria com contadores e cartões com trecho do enunciado. Questão atual e rascunhos têm indicadores textuais. Categorias sem ocorrências mostram estado vazio e ação Ver todas. Mantidas as regras de pendências e a conciliação existente.

Lint e build frontend aprovados. Prévia com dados fictícios conferida no navegador: filtro Gabarito, próxima pendência, categoria vazia, retorno a Todas e modo celular. Painel móvel com 359 px úteis e scrollWidth 359; sem estouro horizontal. Foco visível definido e controles nativos com nomes acessíveis. Captura: tmp/pendencias-novo-visual.png. A prévia temporária foi removida após a verificação.

## 14/11/2026 — Sincronização, transições e exclusão de extrações

Reproduzida falha do banco aberto em outra aba após aprovação. Implementados avisos entre abas, recarga ao recuperar foco, cache desabilitado e botão Atualizar banco. Transições leves de telas/cartões/diálogo com suporte a movimento reduzido. Exclusão reversível de extrações com comparação de versões, cancelamento da IA, desfazer e preservação de questões publicadas; migração 010. Corrigido bloqueio aninhado no modo por arquivos, detectado pela nova regressão. Validação: 155 testes gerais aprovados (2 integrações opcionais separadas), 6 testes PostgreSQL aprovados, lint/build aprovados e ensaio em duas abas. Pendências atuais e limites em REVISAO-E-MELHORIAS-2026-11-14.md.

## 16/11/2026 — Rodada de correções e novas funções

Implementados histórico/lixeira persistente com busca/paginação/restauração, montagem de avaliação a partir da seleção revalidada do banco, validação de snapshots e rótulos legados, lista do banco preservada durante atualização, proteção de revisão não salva e mensagens de inicialização. Lista: TAREFAS-2026-11-16.md (23 itens concluídos; integração PostgreSQL pendente por serviço/Docker desligados). Suíte geral final: 160 aprovados, nenhuma falha, 2 integrações opcionais omitidas. Lint/build aprovados. Nenhum servidor do projeto foi iniciado.
