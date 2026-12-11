# Squad 47

Integrantes:

- [Lucas Gabriel de Santana Santos](https://github.com/LcExe7)
- [Pedro Gabriel Lima da Silva](https://github.com/pedrosilva76986974-afk)
- [João Guilherme Correia Aires](https://github.com/eujotag)
- [Lucas Nascimento Corumba](https://github.com/lucas124211)
- [Sérgio Lorran Souza da Paixão](https://github.com/Lorran-12)
- [Carla Maria Mota Chagas](https://github.com/caah522)

# Mentary

Extrator de Questões e Módulo de Inteligência Avaliativa.

**Atalhos:** [rodar tudo com Docker](#rodar-tudo-com-docker) · [documentação da API (Swagger)](#documentação-da-api-swagger) · [segurança dos dados](#segurança-dos-dados) · [desenvolvimento](#iniciar-para-desenvolvimento)

| O quê | Endereço |
| --- | --- |
| Interface | `http://localhost:5173` (dev) ou `http://localhost:3000` (compilado/Docker) |
| Documentação da API | `http://localhost:3000/docs` |
| Especificação OpenAPI | `http://localhost:3000/openapi.json` |
| Saúde da API | `http://localhost:3000/health` |

## Requisitos atuais

- Node.js **22.13 ou superior** (ou Node.js 24 ou superior) e npm.
- Conexão com a internet durante a instalação das dependências. No primeiro uso do OCR, o Tesseract.js também pode precisar baixar os dados do idioma português.
- Windows, macOS ou Linux.

O projeto inclui uma interface em React com TypeScript e Vite, um backend em Node.js com TypeScript e armazenamento de questões no PostgreSQL. O Docker Compose inicia o banco; a API continua sendo executada localmente durante o desenvolvimento. Para subir a aplicação inteira em containers, veja [Rodar tudo com Docker](#rodar-tudo-com-docker).

## Iniciar o PostgreSQL com Docker

Instale e abra o Docker Desktop. Na primeira configuração, copie o arquivo de ambiente de exemplo e inicie o banco a partir da pasta raiz do projeto:

```powershell
Copy-Item .env.example .env
docker compose up -d
```

O banco usa um volume Docker chamado `mentary-postgres-data`, então os dados continuam salvos depois de parar o container. A senha do `.env.example` serve para desenvolvimento local; troque-a antes de usar o banco em uma máquina compartilhada.

Na primeira inicialização da API, o Mentary aplica as migrações de `database/migrations`. Os dados de revisão ficam no schema `extrator`: `review_documents` guarda o documento e o texto extraído, `review_questions` mantém enunciado, gabarito, status e metadados pedagógicos, e `question_alternatives` guarda as alternativas ordenadas e relacionadas à questão. Revisões antigas em `src/backend/uploads/reviews` são importadas sem substituir registros já existentes no banco.

A migração `003_extrator_schema_and_mentary_export.sql` mantém as tabelas de revisão separadas do formato de destino da Mentary e cria a view `extrator.approved_question_exports`. Ela projeta questões aprovadas para os campos descritos no README de referência do Banco de Questões e informa `is_ready_for_mentary` quando todos os campos obrigatórios, incluindo BNCC, descritor SAEB, dificuldade e os UUIDs do autor e da instituição, estão preenchidos. Os UUIDs de destino podem ser informados em `pedagogy.userId` e `pedagogy.institutionId` ao atualizar a questão pela rota de revisão. A view é somente leitura: a aplicação ainda não publica automaticamente questões em `public.questions`. Essa tabela de referência não é alterada pelas migrações do Extrator.

Para parar somente o container, mantendo os dados, use `docker compose down`.

## Segurança dos dados

- **Rede:** o PostgreSQL, a API (`MENTARY_HOST`) e o Vite escutam só em `127.0.0.1`, então outros computadores da rede não conseguem acessar. Para abrir na rede da escola, coloque HTTPS na frente da API antes de mudar `MENTARY_HOST`.
- **Outros sites:** como não há login, a API recusa pedidos endereçados a qualquer nome que não seja `localhost`, `127.0.0.1` ou `[::1]` (proteção contra DNS rebinding, resposta 421) e recusa alterações vindas de outros sites (CSRF, resposta 403). Para abrir pelo IP ou por um nome na rede, liste-os em `MENTARY_ALLOWED_HOSTS` no `.env`. O `npm run dev:celular` já funciona sem isso, porque o Vite repassa os pedidos da própria página como locais.
- **Conteúdo da página:** a API envia uma política de conteúdo (CSP) que só deixa rodar scripts do próprio Mentary, só aceita fontes do Google como recurso externo e impede o site de abrir dentro de outro.
- **Senha do banco:** fica só no `.env` da raiz, que não vai para o Git. `POSTGRES_PASSWORD` só vale na criação do volume. O `docker compose` para com erro se ela não estiver definida no `.env`, para nunca subir com uma senha padrão. Para trocar a senha de um banco que já existe, rode `ALTER USER mentary PASSWORD ...` dentro do container e atualize `POSTGRES_PASSWORD` e `DATABASE_URL` no `.env`.

## Instalar as dependências

Instale as dependências do backend e do frontend em terminais separados:

```powershell
cd src/backend
npm install
```

```powershell
cd src/frontend
npm install
```

## Iniciar para desenvolvimento

Abra dois terminais na pasta do projeto. No primeiro, inicie a API:

```powershell
cd src/backend
npm run dev
```

No segundo, inicie o frontend React:

```powershell
cd src/frontend
npm run dev
```

A interface ficará disponível em `http://localhost:5173` e encaminhará as chamadas da API para `http://localhost:3000`. Para confirmar que a API está ativa, acesse `http://localhost:3000/health` ou execute:

Para testar no celular (na mesma rede Wi-Fi), rode `npm run dev:celular` na pasta `src/frontend` e abra no celular o endereço `Network` que o Vite mostra (ex.: `http://192.168.0.10:5173`). Só o site fica visível na rede: a API e o banco continuam fechados, porque o Vite repassa as chamadas por dentro do computador. Como o sistema não tem login, quem estiver na mesma rede também consegue abrir enquanto o comando estiver rodando; use em rede de confiança e volte para `npm run dev` depois.

```powershell
curl.exe http://localhost:3000/health
```

A resposta esperada é:

```json
{"status":"ok"}
```

## Enviar um documento

O endpoint `POST /documents` recebe o arquivo no campo `document`. Neste momento, são aceitos PDF, PNG e JPG/JPEG, com tamanho máximo de 20 MB. PDFs podem ter até 50 páginas. Para limitar o uso de memória durante OCR e análise por IA, a API processa um upload por vez; uploads simultâneos adicionais recebem HTTP 429 e podem ser reenviados quando o processamento atual terminar.

Durante o desenvolvimento, selecione o arquivo em `http://localhost:5173` (ou em `http://localhost:3000` após compilar os dois projetos). Também é possível enviá-lo pelo PowerShell, substituindo o caminho pelo arquivo desejado:

```powershell
curl.exe -F "document=@C:\caminho\para\prova.pdf" http://localhost:3000/documents
```

O sistema confere extensão, tipo informado e conteúdo real do arquivo antes de processá-lo. Em PDFs, cada página é avaliada separadamente: páginas com texto suficiente usam extração direta; páginas escaneadas ou com pouco texto passam pelo OCR em português. Assim, PDFs mistos podem combinar os dois métodos sem descartar páginas escaneadas. Imagens também passam pelo OCR. Em seguida, o parser procura questões com rótulos como `Questão 1`, numeração acompanhada de um enunciado ou perguntas diretas. Cada questão recebe número, texto, páginas de origem e status `pending_review`.

As questões ficam disponíveis na tela de revisão logo após o envio. Também podem ser consultadas pela rota `GET /documents/{id}/review`, usando o `id` retornado pelo upload. A revisão permite editar enunciados e alternativas, registrar gabaritos e salvar o status de cada questão (`pending_review`, `approved` ou `rejected`) pela rota `PATCH /documents/{id}/review/questions/{questionId}`. Questões de múltipla escolha precisam de gabarito antes de serem aprovadas. A tela pode ser reaberta pelo link de revisão compartilhável. Se nenhum enunciado for identificado, o sistema informa isso, salva um resultado sem questões e disponibiliza o texto extraído para conferência. Se a extração falhar ou não produzir texto legível, a operação retorna erro e não cria um resultado de revisão.

Os dados das revisões — texto extraído, questões, alternativas e alterações feitas pelo revisor — ficam no PostgreSQL. Os metadados de origem continuam em `src/backend/uploads/manifest.json` e os arquivos originais ficam em `src/backend/uploads/documents`; eles podem ser consultados pela rota `GET /documents/{id}/source`. O PostgreSQL e os arquivos precisam estar disponíveis para restaurar uma revisão completa. Por padrão, documentos e revisões não publicados com mais de 30 dias são removidos na inicialização e depois diariamente. Documentos vinculados a publicações ativas são protegidos para preservar imagens e rastreabilidade. Configure `MENTARY_RETENTION_DAYS` para outro prazo em dias ou use `0` para desativar a limpeza automática.

### OCRia Nano

Em `src/backend`, rode `npm ci` e depois `npx lit models pull ocria-nano` para instalar os pesos e o runtime local. Defina `MENTARY_OCR_ENGINE=ocria-nano` no `.env` da raiz e reinicie o backend. O Nano roda em CPU para imagens e páginas de PDF que precisam de OCR. Páginas com texto utilizável continuam usando PDF.js, e falhas do Nano são registradas no log antes de tentar o Tesseract. Use `MENTARY_OCR_ENGINE=tesseract` para selecionar o motor anterior.

Rode `npm run test:ocr:nano` em `src/backend` para conferir o corpus de PNG, JPEG e PDF escaneado com o Nano. O teste acusa qualquer fallback. Os pesos são baixados à parte sob a [licença do modelo](https://huggingface.co/llamaindex/OCRia-nano-1#license).

## Banco de questões próprio

Abra **BANCO DE QUESTÕES** na navegação, ou /?bank=1. A tela pesquisa enunciados e combina filtros de disciplina, série, tema, BNCC, descritor e dificuldade. Os filtros pedagógicos comparam valores completos. Há paginação, consulta das origens e recortes visuais, seleção de até 100 questões e exportação da seleção em JSON. Uma seleção que deixou de estar publicada precisa ser atualizada antes da exportação.

Páginas desconhecidas podem ser salvas sem inventar uma página. Na revisão, abra **Documento original e vínculo visual** para conferir o recorte estimado, ajustar página e coordenadas e salvar a associação. OCR ilegível ou limites ambíguos permanecem para revisão humana.

## Organização de questões com Ollama

PDF.js e OCR produzem o texto. O parser salva os resultados iniciais e libera a revisão. O Ollama recebe uma questão incompleta por vez em segundo plano e devolve índices de linhas. O backend usa o texto original e só aceita uma reorganização com evidência, sequência de alternativas válida e preservação das opções já reconhecidas. O gabarito vem do material extraído.

A espera pelo Ollama tem um orçamento de até **3 segundos por questão**. Cada melhoria aprovada pelo backend aparece na revisão assim que é salva, e a versão local da questão fica disponível quando o prazo expira ou a sugestão falha na validação. Edições concorrentes usam o controle de revisão já existente. O progresso está em `GET /documents/{id}/structure`. As melhorias salvas persistem no banco ou no armazenamento local. Reiniciar o backend interrompe a fila em memória. Configure `OLLAMA_STRUCTURE_ENABLED=0` para desativá-la ou `OLLAMA_STRUCTURE_MODEL` para usar outro modelo instalado.

## Análise pedagógica com Ollama após a extração

Depois que a organização de texto termina, o navegador solicita a análise pedagógica em segundo plano e consulta seu andamento a cada dois segundos. A revisão fica disponível durante as duas etapas.

Configure no ambiente do backend:

```env
OLLAMA_BASE_URL=http://127.0.0.1:11434
OLLAMA_MODEL=qwen3.5:2b
OLLAMA_NUM_GPU=99
OLLAMA_TARGET_MS=15000
OLLAMA_TIMEOUT_MS=300000
OLLAMA_KEEP_ALIVE=15m
```

Baixe o modelo com `ollama pull qwen3.5:2b` e mantenha o Ollama aberto. A análise pedagógica é iniciada pela rota posterior ao upload.

O modelo identifica disciplina, tema, descritor e dificuldade estimada, sem produzir resolução, justificativa ou nota de confiança. O backend define múltipla escolha e associa disciplinas conhecidas às áreas; áreas sem mapeamento ficam vazias para revisão. Ano/série só é preenchido quando informado. BNCC continua disponível somente para preenchimento manual ou futura integração oficial.

Após a extração, a classificação roda em segundo plano, uma questão por chamada, com progresso salvo a cada resultado. Timeouts têm uma nova tentativa automática. Ao tentar novamente após falha, o processamento retoma as questões pendentes do mesmo conteúdo/modelo. O status, o cancelamento e a tentativa manual ficam dentro de **Classificação pedagógica**. Conforme os resultados chegam, a tela preenche automaticamente os campos pedagógicos vazios, preservando os dados informados pelo revisor. Os valores permanecem como alterações não salvas até a confirmação em **Salvar alterações**. Todos os campos pedagógicos podem ser editados manualmente. Dificuldade é uma estimativa do modelo e deve ser conferida. A classificação atualiza somente campos pedagógicos. Resultados antigos são recalculados no novo formato.

API posterior ao upload:

- `POST /documents/{id}/classification`: retorna HTTP 202 com o estado; inicia ou reutiliza a análise do mesmo conteúdo/modelo.
- `GET /documents/{id}/classification`: retorna estado, sugestões e indicação de conteúdo alterado desde a análise.
- Estados: `queued`, `running`, `completed`, `failed`, `cancelled`. A tela permite tentar novamente após falha.

A fila executa uma análise de cada vez, com uma questão por chamada e até vinte documentos ativos. Com PostgreSQL, tarefas, resultados parciais, posse e lease são persistidos em `extrator.classification_jobs`; o worker retoma tarefas interrompidas e coordena cancelamento entre processos. Sem PostgreSQL, o fallback usa `src/backend/uploads/classifications` (ou `MENTARY_CLASSIFICATION_DIRECTORY`), exige tentativa manual após reinício e permanece destinado a uma instância. Inclua banco e arquivos no backup. Falhas da IA não impedem upload nem revisão. Consulte `docs/AVALIACOES-E-INTEGRACAO.md` para limites e testes.

## Meta de desempenho da classificação

A meta é **até 15 segundos por questão**, da chamada local ao Ollama até o JSON validado. Não é um timeout de 15 segundos nem uma garantia de atendimento. Espera na fila e até dois segundos de consulta da tela ficam fora dessa medida. O carregamento inicial é registrado no aquecimento do benchmark e pode afetar o primeiro resultado na aplicação.

O perfil usa contexto de 2048 tokens, saída reduzida de até 192 tokens por questão e descrições curtas. Trechos são limitados apenas na entrada da IA; o texto extraído original é preservado. A tela mostra o tempo medido e se ficou dentro da meta.

O valor 99 carrega todas as camadas na GPU. Numa RTX 3050 de 6 GB, o qwen3.5:2b inteiro na GPU classificou cerca de 3 vezes mais rápido que com 16 camadas (2,6 s contra 7,9 s por questão). Se faltar memória de vídeo, reduza o número. Em outro computador, compare com o modo automático removendo OLLAMA_NUM_GPU. É uma configuração de hardware, não uma garantia universal de velocidade. O modelo continua local; nenhuma chave de API é necessária.

Para comparar modelos já instalados, execute em `src/backend`:

```powershell
npm run benchmark:classification -- qwen3.5:2b
```

O benchmark faz aquecimento e testa cinco exemplos sintéticos de Matemática, História, Português, Biologia e Informática. Salva os resultados em `docs/benchmarks` e retorna erro se algum exemplo ultrapassar a meta ou falhar na verificação básica dos campos. A amostra é pequena e não comprova precisão em todos os documentos. Tema, descritor e dificuldade ainda precisam de revisão humana. `OLLAMA_TARGET_MS` configura a meta registrada pela API; o benchmark deste piloto usa 15000 ms.

## Compilar e verificar o projeto

Compile o frontend e o backend separadamente:

```powershell
cd src/frontend
npm run build
```

```powershell
cd src/backend
npm test
npm run build
```

Os testes do backend incluem respostas simuladas da API do Ollama para verificar que ele classifica somente questões já estruturadas, sem substituir enunciados, alternativas ou respostas, além do fallback quando a API falha. Eles não precisam de Ollama aberto nem baixam modelos.

O build do frontend verifica os tipos TypeScript e gera os arquivos estáticos em `src/backend/public`. O build do backend compila o servidor para `src/backend/dist`. Depois de compilar os dois, a versão de produção pode ser iniciada com `npm start` dentro de `src/backend` e ficará disponível em `http://localhost:3000`.

## Interface (frontend)

A interface é uma aplicação React + TypeScript (Vite) com layout de SaaS: menu lateral, cabeçalho e área de conteúdo. Não há dependências novas além das já existentes; roteamento, ícones e gráficos são implementados no próprio projeto.

| Rota | Tela | Fonte dos dados |
| --- | --- | --- |
| `/` | Dashboard | `/questions`, `/assessments`, histórico local de documentos |
| `/extrator` | Extrator de questões (upload com arrastar e soltar) | `POST /documents` |
| `/revisao` | Fila de revisão e revisão por documento (`?review=<id>`) | `/documents/:id/review`, `/documents/:id/classification` |
| `/banco` | Banco de questões aprovadas, filtros e seleção | `/questions`, `/questions/selection` |
| `/avaliacoes` | Importação de aplicações e resultados (`?id=<id>`) | `/assessments` |
| `/turmas` | Turmas e estudantes derivados das aplicações | `/assessments` |
| `/desempenho` | Indicadores por turma, habilidade, descritor e mapa de calor | `/assessments/:id` |
| `/lacunas` | Habilidades, descritores e questões abaixo de 60% de acertos | `/assessments/:id` |
| `/planos` | Planos de recomposição (estado de indisponibilidade) | — ainda não existe na API |
| `/configuracoes` | Conexão com a API e recursos disponíveis | `/health` |

Os endereços antigos (`/?bank=1`, `/?assessments=1`, `/?review=<id>`) são redirecionados automaticamente. Após compilar, o backend serve qualquer rota da interface pelo `index.html`.

Para apontar a interface para outra API, copie `src/frontend/.env.example` para `src/frontend/.env` e defina `VITE_API_URL` (por exemplo, `VITE_API_URL=http://localhost:3000`). Vazio, a interface usa a mesma origem.

Como a API não lista documentos enviados, o histórico exibido no Extrator, na Revisão e no Dashboard é mantido no navegador que fez o envio. O conteúdo e o status de cada questão são sempre consultados no servidor.

## Estrutura

- `src/backend` — API, extração de documentos, identificação de questões e resultados de revisão
- `src/frontend` — interface React, estilos e configuração Vite
- `src/backend/public` — arquivos gerados pelo build do frontend e servidos pelo backend
- `docs` — documentação do projeto
- `database` — scripts e estrutura do banco de dados
- `src/backend/test` — testes automatizados do backend

## Fluxo de desenvolvimento

1. Escolha a issue e confira seus critérios de aceitação antes de implementar.
2. Crie uma branch por funcionalidade ou correção usando `feature/USxx-descricao`.
3. Faça commits por alteração coerente, incluindo `Refs #numero` para relacionar a issue.
4. Execute os testes e os builds do backend e frontend antes de abrir um Pull Request.
5. Abra um Pull Request para `main`, descrevendo os critérios atendidos, a validação e as pendências.
6. Integre código à `main` pelo Pull Request revisado; não faça commits ou pushes diretamente nela.

As histórias e seus requisitos estão em `docs/HistoriasUsuarios.markdown`. A proteção da branch é uma configuração do GitHub e precisa ser conferida nas regras do repositório; este texto não a configura automaticamente.

## Regras de revisão e candidatos incompletos

Durante o upload, use **Cancelar envio e processamento** para abortar a requisição. O backend detecta a desconexão e propaga o cancelamento entre etapas e páginas, cancela a renderização e termina o worker OCR ativo. Validação, tarefas nativas curtas e operações de armazenamento já iniciadas podem terminar antes de o cancelamento ser observado; registros criados por uma solicitação cancelada são desfeitos quando detectados antes da resposta.

Na revisão, **Cancelar classificação** chama `POST /documents/{id}/classification/cancel`. A fila persiste `cancelled`, aborta o fetch ativo e não inicia novos lotes. Resultados de lotes já concluídos permanecem como parciais; é possível tentar novamente. Cancelar novamente é idempotente, e análises concluídas não viram canceladas. Fechar a revisão só interrompe o acompanhamento, mantendo a tarefa em segundo plano. Abortar o HTTP não garante descarregamento imediato do modelo da GPU.

Documentos sem questões não iniciam análise pedagógica. A extração/OCR ainda precisa ler o arquivo para determinar se há candidatos; essa etapa pode ser cancelada pelo usuário.

Toda edição que mantém uma questão aprovada valida enunciado, pelo menos duas alternativas preenchidas com rótulos únicos, gabarito correspondente e responsável pela revisão. Para retirar informações obrigatórias, devolva a questão para `pending_review` na mesma alteração. Uma atualização inválida retorna HTTP 400 e preserva a versão salva.

Candidatos numerados sem alternativas reconhecidas permanecem sinalizados para análise quando não há instrução clara de resposta discursiva ou lista de cálculos. O Ollama não remove candidatos com menos de duas alternativas. Essa preservação pode trazer itens ambíguos para o revisor rejeitar; ela não indica que o texto foi identificado com certeza como múltipla escolha.

O acompanhamento dos ciclos e das limitações de validação está em `docs/PROGRESSO.md`.

## Testar a persistência real no PostgreSQL

Com o PostgreSQL disponível e `DATABASE_URL` configurada no `.env`, execute na pasta `src/backend`:

```powershell
$env:MENTARY_POSTGRES_TEST = "1"
node --env-file=../../.env --import tsx --test --test-force-exit test/postgres.integration.test.ts
Remove-Item Env:MENTARY_POSTGRES_TEST
```

O teste exige permissão para criar um banco temporário. Ele cria um nome aleatório, valida migrações, persistência, rollback e a view de exportação, e remove somente esse banco de teste ao terminar. A suíte comum ignora esse teste quando `MENTARY_POSTGRES_TEST` não está ativado. O teste não publica questões em `public.questions`.

## Documentação da API (Swagger)

Com o backend ligado, abra `http://localhost:3000/docs` (ou `http://localhost:5173/docs` pelo Vite). A especificação OpenAPI 3.1 fica em `/openapi.json` e é escrita em `src/backend/src/docs/openapi.ts`. O teste `openapi.test.ts` falha se uma rota nova não estiver documentada. O Swagger UI vem do pacote `swagger-ui-dist`, sem depender de internet.

## Rodar tudo com Docker

Além do banco, o `docker-compose.yml` tem o serviço `app` (API + interface compilada), que só sobe quando pedido:

```powershell
docker compose --profile app up -d --build
```

- Abra `http://localhost:3000`. A porta pode ser trocada com `MENTARY_DOCKER_PORT` no `.env` (por exemplo, se o `npm run dev` já estiver usando a 3000).
- O container usa a mesma senha do banco do `.env` e fala com o PostgreSQL pela rede interna do Docker. Como o banco, a porta da aplicação só abre para este computador (`127.0.0.1`).
- O Ollama continua rodando fora do container; o `app` acessa por `host.docker.internal:11434`. Para outro endereço, defina `OLLAMA_DOCKER_URL`.
- Os arquivos enviados ficam no volume `mentary-uploads`. Para parar só a aplicação: `docker compose --profile app stop app`.
- Mudar o `docker-compose.yml` pode recriar o container do banco; os dados ficam no volume, e a API reconecta sozinha.
- **Publicar na web:** nunca abra a porta direto, porque não há login. Siga [docs/PUBLICAR-NA-WEB.md](docs/PUBLICAR-NA-WEB.md) (Tailscale ou Cloudflare Access, HTTPS, limite de envios e backup automático com `--profile server`).

## Verificações automáticas e documentação

Backend: npm run lint, npm run build, npm test, npm run test:postgres e npm run test:ocr. Frontend: npm run lint e npm run build. Execute os comandos em suas respectivas pastas. Os testes PostgreSQL usam uma base temporária isolada; não apagam o banco da aplicação. OCR real pode baixar dados públicos do idioma português no primeiro uso.

O workflow .github/workflows/ci.yml executa lint, builds, testes gerais, PostgreSQL isolado e OCR real em pushes e Pull Requests. A execução remota deve ser conferida no GitHub; configuração do workflow não comprova uma execução aprovada. Lint verifica importações/variáveis não usadas, referências não declaradas, código inalcançável e regras básicas de imagem/botão; não substitui typecheck nem testes.

- [Contrato e migrações do banco](database/README.md)
- [Diagrama de classes](docs/DIAGRAMA-DE-CLASSES.md)
- [Catálogo de bugs](docs/CATALOGO-DE-BUGS.md)
- [Testes de tela](docs/TESTES-DE-TELA.md)
- [Auditoria das issues e backlog de avaliações](docs/AUDITORIA-ISSUES.md)
- [Guia do código: módulos, API e manutenção](docs/GUIA-DO-CODIGO.md)
- [Revisão técnica e pendências](docs/REVISAO-CODIGO.md)
- [Avaliações, dashboards e contrato de integração](docs/AVALIACOES-E-INTEGRACAO.md)
- [Exemplo fictício de aplicação](docs/EXEMPLO-AVALIACAO.json)
- [Protocolo de homologação com professores](docs/PROTOCOLO-HOMOLOGACAO.md)
- [Identidade visual alinhada ao site principal](docs/IDENTIDADE-VISUAL.md)
- [Reteste de uso e validação da IA local](docs/RETESTE-USO-E-IA-2026-11-12.md)

## Avaliações e recuperação de trabalho

O menu **AVALIAÇÕES** recebe aplicações em JSON e apresenta correção, indicadores por estudante/questão/BNCC/descritor, filtros e comparação de duas aplicações. Exige PostgreSQL. Os dados de exemplo não são cadastrados automaticamente. Login e permissões serão fornecidos pelo sistema principal.

Para explorar o dashboard, abra **AVALIAÇÕES → Ver demonstração**. Os exemplos são locais e não gravam dados no banco. A visão geral inclui gráficos, referência de atenção ajustável, detalhes por dimensão e download CSV. No modo de dados reais, selecione uma aplicação importada para abrir os mesmos indicadores.

Para preencher o PostgreSQL com um conjunto sintético persistente, execute `npm run seed:sample-data` em `src/backend`. O comando cria ou atualiza três escolas, seis turmas, 20 estudantes por turma e 12 avaliações diagnósticas/de acompanhamento. Usa questões matemáticas já classificadas com habilidades BNCC e descritores oficiais do acervo; resultados variados exercitam indicadores de qualidade. O identificador externo fixo torna a carga idempotente. Os cadastros e nomes são fictícios; não representam estudantes reais.

Na revisão, habilite **Guardar rascunhos neste navegador por até 7 dias** para oferecer recuperação após recarga. Questões alteradas em outra sessão geram conflito de versão; a versão antiga não é restaurada automaticamente.

Com PostgreSQL, a fila da IA passa a persistir tarefas e retomar trabalho após queda do servidor. A migração 008 é aplicada na inicialização. Consulte o guia de integração para os limites do modo por arquivos e os requisitos de armazenamento dos documentos entre servidores.

## Atualização do banco e exclusão de extrações

O banco sincroniza suas aprovações entre abas do mesmo navegador/origem e atualiza ao voltar à janela. **Atualizar banco** consulta alterações de outros revisores; filtros ativos continuam sendo respeitados. As consultas não reutilizam cache HTTP.

Na revisão, **Excluir extração** abre confirmação e cancela a análise associada. A exclusão é reversível: **Desfazer exclusão** restaura a revisão na página atual. Questões já publicadas e documentos de origem permanecem no banco. A migração 010 adiciona a marca de exclusão sem apagar dados; será aplicada na inicialização do backend. O menu **Extrações** permite pesquisar revisões anteriores e abrir a **Lixeira**, inclusive após recarregar a página. Extrações não publicadas continuam sujeitas à política de retenção.

As transições de páginas, questões e diálogos respeitam a preferência do sistema por movimento reduzido. Testes e pendências atuais: [revisão de 14/11/2026](docs/REVISAO-E-MELHORIAS-2026-11-14.md).

## Novidades — 16/11/2026

- **Banco de questões → Criar avaliação com seleção**: revalida até 100 questões publicadas e abre o editor com uma cópia ordenada de enunciados, alternativas, gabaritos, BNCC e descritores. Preencha escola, turma, título e respostas antes de salvar. Edições da avaliação não modificam o banco.
- **Extrações**: histórico com busca por arquivo/identificador e paginação; **Lixeira** persistente com restauração. A revisão pode ser reaberta pelo histórico. Registros corrompidos em arquivos geram aviso, preservando a consulta dos demais.
- Inicialização informa problemas de porta, PostgreSQL, autenticação ou arquivos sem despejar credenciais. Erro antes de abrir a porta não inicia os workers.
- A lista do banco permanece visível durante atualização e a revisão avisa antes de fechar/recarregar quando há rascunhos.

[Lista executada](docs/TAREFAS-2026-11-16.md) · [Entrega e validações](docs/ENTREGA-2026-11-16.md). Os servidores não foram iniciados nesta rodada; a integração real com PostgreSQL aguarda o serviço disponível.
### Imagens extraídas e acervo de demonstração

Abra uma revisão e expanda **Imagens extraídas e páginas do documento**. Escolha a página para ver suas imagens incorporadas, a página renderizada e as questões associadas pela origem. As imagens incorporadas compatíveis são disponibilizadas em PNG na resolução original. A página renderizada inclui gráficos vetoriais. Os recortes manuais continuam em **Documento original e vínculo visual**. A galeria mostra até 12 imagens separadas por página, com limite de oito milhões de pixels por imagem.

Na pasta `src/backend`, gere e confira o [PDF de demonstração](docs/mentary-graficos-e-tabelas-01.pdf):

```powershell
node --import tsx scripts/seed-illustrated.ts
```

Com PostgreSQL disponível, publique a lista validada no banco configurado:

```powershell
node --env-file=../../.env --import tsx scripts/seed-illustrated.ts --publish
```

O comando confere as questões, alternativas e gabaritos antes de publicar. Se a lista já estiver registrada no histórico ou na lixeira, ele informa a revisão existente.
