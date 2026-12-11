# Teste de uso após as melhorias — 12/11/2026

Resultado: os 19 pontos registrados no ensaio passaram. Não foi encontrada nova falha de execução nos fluxos exercitados; nenhuma alteração no código de produção foi necessária neste ciclo.

O teste foi executado por agente pela interface, com dados fictícios e banco PostgreSQL temporário. Não houve participantes humanos. Foram usados o frontend e o backend atuais, em portas separadas (5174/3107), sem alterar as avaliações ou questões do usuário. As portas habituais 5173 e 3000 também responderam HTTP 200; essa consulta de disponibilidade não equivale a repetir todos os fluxos nesses dados.

## Conferências

| Fluxo | Resultado observado |
| --- | --- |
| Cadastro manual | Avaliação criada com 1 questão, 2 alternativas e 2 estudantes. |
| Correção | 1 acerto + 1 omissão resultaram em 50% de acertos e 50% em branco. |
| Edição | Registrar a segunda resposta correta recalculou para 100%, sem omissões. |
| Histórico | Versões 1 e 2 permaneceram com resultados e motivo; aplicações da mesma turma e mesmo conjunto de questões apareceram no histórico. |
| Alertas | Amostra de 2 observações sinalizada com mínimo 5; mínimo inválido 0 rejeitado; mínimo 2 salvo e preservado após recarregar. |
| PDF e origem | 3 questões extraídas, alternativas/gabaritos e páginas preservados; prévia do original disponível. O envio do PDF fictício foi feito por HTTP; revisão e ações seguintes foram exercitadas pela interface. A seleção de arquivo pelo navegador não foi repetida neste ensaio. |
| IA local real | Concluiu 3/3: Matemática, Língua Portuguesa e Informática, com áreas correspondentes. Tempos por questão: 2.820 ms, 2.369 ms e 3.586 ms. BNCC e série permaneceram vazias. |
| Aprovação e publicação | Sem responsável, aprovação foi bloqueada com mensagem; após preencher, a questão foi aprovada e apareceu no banco. |
| Pendências e navegação | Próxima pendência avançou corretamente; rascunho do responsável e questão selecionada permaneceram ao navegar ao banco e voltar. |
| Pesquisa | Sem correspondência, mensagem de lista vazia; limpar filtros restaurou a questão publicada. |
| Celular | No modo de demonstração de celular, painel de revisão mediu 359 px úteis e 359 px de scrollWidth, sem estouro horizontal nesse painel. Não foi usado aparelho físico. |
| Exportação | Download CSV concluído pela interface; arquivo conferido com dois estudantes e questão a 100%, tempos ausentes como Não informado. |
| Erros do navegador | Nenhum erro registrado no console durante os fluxos exercitados. |

## Evidências e limites

- Resultados detalhados dos 19 pontos: `../tmp/ux-20261112/novo-teste/resultados.json`.
- Resposta de extração: `../tmp/ux-20261112/novo-teste/upload.json`.
- Classificação real: `../tmp/ux-20261112/novo-teste/classificacao.json`.
- Exportação conferida: `../tmp/ux-20261112/novo-teste/relatorio.csv`.
- Capturas: `../tmp/ux-20261112/novo-teste/historico.png` e `ia-informatica.png`.

As três disciplinas desta amostra estavam corretas. Isso não certifica todas as classificações: na amostra anterior de 12 questões, Física/Lei de Ohm ainda recebeu Ciências. Dificuldade continua sendo estimativa, sem homologação pedagógica por professores; descritores e temas exigem revisão de conteúdo. Não foi repetido o corpus completo de OCR nem o teste de conflito entre duas sessões neste ciclo, já registrados na entrega anterior.

Ao terminar, os servidores exclusivos do ensaio foram encerrados e o banco temporário removido. Os servidores habituais do usuário foram preservados. Os arquivos de evidência foram mantidos; o navegador também criou a cópia de download do CSV na pasta Downloads.
