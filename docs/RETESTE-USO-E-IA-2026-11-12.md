# Reteste de uso e classificação pedagógica — 12/11/2026

Ensaio executado pelo agente em navegador real, com arquivos e avaliações fictícios. Não houve participantes humanos, homologação docente ou uso de documentos reais. Os resultados abaixo não certificam funcionamento perfeito em qualquer documento.

## Ambiente e método

- Disponibilidade inicial confirmada: API, frontend, módulo de entrada do frontend e Ollama responderam HTTP 200.
- Prévia separada em `127.0.0.1:5174`, API de ensaio em `127.0.0.1:3107`, PostgreSQL temporário e modelo real `qwen3.5:2b`.
- Originais e manifesto do ensaio foram direcionados a `tmp/ux-20261112/reteste`; não ao armazenamento do usuário.
- PDF fictício com três páginas e três questões: porcentagem, verbo e CPU. Cada questão tinha quatro alternativas e gabaritos esperados B, B e C.
- O arquivo inválido foi selecionado no navegador. O envio válido foi feito como multipart HTTP para a API isolada; revisão, IA, edição, aprovação, banco e exportação foram exercitados na interface. O seletor nativo de arquivo válido não foi repetido nesta rodada.
- Ensaio móvel pelo seletor do projeto: largura de 390 px, conteúdo de 388 px, sem transbordamento horizontal nas telas verificadas. Não equivale a testar aparelhos físicos ou todos os navegadores.

## Falhas encontradas e correções

| Achado | Correção e evidência |
| --- | --- |
| IA concluía 3/3, mas a ficha permanecia vazia e aparecia como desatualizada imediatamente após ler do PostgreSQL. | O JSONB reorganiza propriedades. A comparação usava a serialização sem ordenar chaves. Hash canônico recursivo passou a ignorar a ordem das propriedades, preservando a ordem de questões/alternativas. Regressão em PostgreSQL confirma `stale=false` e reaproveitamento do cache após leitura; navegador confirmou preenchimento das três disciplinas. |
| Série explícita no enunciado podia ficar vazia quando o modelo não a retornava. | Leitura conservadora de ano/série ordinal explícito; não infere série pela dificuldade. Série humana é preservada e múltiplas séries no texto mantêm a incerteza. Caso real do 5º ano e regressões aprovados. |
| Alguns descritores eram genéricos ou apenas repetiam um título, como “Conceito fundamental”. | Validação de utilidade textual, aceitando ação no infinitivo ou forma nominal de habilidade. Uma revisão pontual adicional é solicitada ao modelo quando necessário. Campo inadequado continua vazio com aviso; não se fabrica descritor localmente. Essa validação de forma não prova correção semântica. |
| Uma questão da Lei de Ohm recebeu a disciplina ampla “Ciências”. | A área estava correta. A revisão adicional não produziu componente mais específico; o sistema mantém a sugestão e exibe aviso para conferir a disciplina. A limitação permanece explícita, sem substituir a sugestão por uma resposta fixada para esse exemplo. |

Cache da classificação atualizado para versão 7. Resultados antigos concluídos não são reutilizados como se tivessem passado pelas regras novas. O modelo configurado e o arquivo `.env` não foram alterados. Uma comparação exploratória com o modelo de 4 bilhões não mostrou melhora consistente nos casos examinados; não permite concluir qual modelo é melhor em geral.

## Resultado da IA local

Comando reproduzível, dentro de `src/backend`:

```powershell
npm run validate:classification
```

O comando usa Ollama real, registra sugestões e tempos e retorna código de falha quando algum critério não é atendido. Nesta rodada ele terminou com uma divergência, corretamente registrada. [Resultado detalhado em JSON](benchmarks/validacao-classificacao-2026-11-12.json).

| Caso | Disciplina retornada | Resultado |
| --- | --- | --- |
| Porcentagem | Matemática | Critérios atendidos. |
| Independência do Brasil | História | Critérios atendidos. |
| Identificação de verbo | Língua Portuguesa | Critérios atendidos. |
| Respiração celular | Biologia | Critérios atendidos. |
| Componente da CPU | Informática | Critérios atendidos. |
| Lei de Ohm | Ciências | Área correta; disciplina mais ampla que Física, com aviso de revisão. |
| Transformação química | Química | Critérios atendidos. |
| Curvas de nível | Geografia | Critérios atendidos. |
| Verbo em inglês | Língua Inglesa | Critérios atendidos. |
| Ética | Filosofia | Critérios atendidos. |
| Socialização | Sociologia | Critérios atendidos; descritor permanece amplo e pode ser detalhado pelo revisor. |
| Fração com 5º ano explícito | Matemática | Critérios atendidos, série preservada. |

- 11 de 12 casos atenderam a todos os critérios automáticos; 12 de 12 áreas do conhecimento corresponderam ao esperado.
- BNCC não foi gerada e os objetos originais das questões permaneceram inalterados nos 12 casos.
- Mediana de 2.572 ms por questão; máximo de 3.788 ms nesta rodada, incluindo revisão adicional quando necessária. Não é garantia de tempo em outro equipamento ou acervo.
- Descritores foram lidos quanto à coerência com os enunciados; são sugestões textuais, não códigos oficiais. Forma verbal versus nominal, por si só, não determina qualidade pedagógica.
- Dificuldade não foi homologada. A amostra contém principalmente reconhecimento/aplicação simples e não mede bem questões complexas. Revisão docente e corpus mais amplo continuam necessários.
- As checagens foram reforçadas durante a investigação. O arquivo `-antes.json` é evidência diagnóstica; seus percentuais não constituem comparação de acurácia com metodologia idêntica.

## Fluxos conferidos

| Fluxo | Resultado observado |
| --- | --- |
| TXT inválido | Rejeitado com mensagem de formato não suportado. |
| PDF digital multidisciplinar | Três questões, quatro alternativas em cada uma, páginas e gabaritos B/B/C corretos. |
| Fonte e prévia | Original PDF e prévia PNG responderam 200. |
| Preenchimento na ficha | Matemática, Língua Portuguesa e Informática, com classificação 3/3 e sem falso aviso de desatualização. |
| Edição humana | Tema manual e dois códigos BNCC preservados durante o preenchimento da IA. |
| Salvamento e reabertura | Campos persistidos, gabarito correto e cache ainda válido em outra sessão. |
| Aprovação inválida | Bloqueada quando faltou responsável pela revisão. |
| Publicação e consulta | Questão fictícia publicada, encontrada por Matemática e segundo código BNCC. |
| Exportação JSON | Uma questão, gabarito B, duas habilidades e tema manual conferidos no arquivo baixado. |
| Retirada em outra sessão | Seleção antiga impedida de exportar após a questão voltar para revisão. |
| Cancelamento e retentativa | Cancelada na interface; nova tentativa concluiu 3/3. |
| Rascunho após recarga | Recuperado por ação explícita; responsável e série humana de 8º ano preservados. |
| Dashboard | Duas aplicações fictícias recebidas pela API; 2 acertos, 1 erro, 3 omissões, 33,33% e comparação de +0 p.p. conferidos na interface. |
| Console | Sem erros inesperados capturados. Validações HTTP intencionais não são consideradas falhas do ensaio. |

## Verificações automatizadas

- Geral: 150 testes, 148 aprovados, zero falhas e duas integrações opcionais ignoradas nessa execução.
- PostgreSQL real isolado: quatro testes aprovados, incluindo processos separados, conflito, retomada/cancelamento e avaliações; a nova regressão de JSONB/cache está incluída.
- OCR real: quatro testes aprovados, incluindo PNG, JPEG e PDF escaneado.
- Lint e builds dos dois projetos aprovados. Inventário auxiliar sem candidatos a arquivos/exportações/CSS sem referência.
- Nenhuma nova alteração ou execução de CI foi solicitada nesta rodada; as verificações acima foram locais.

Captura da classificação: `tmp/ux-20261112/reteste/classificacao-informatica.png`. Os bancos temporários foram encerrados/removidos ao finalizar; arquivos fictícios e evidências locais foram preservados. Nenhum documento ou avaliação do usuário foi excluído.
