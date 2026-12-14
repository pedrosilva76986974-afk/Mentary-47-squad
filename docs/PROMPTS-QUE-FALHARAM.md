# Prompts que falharam e como foram ajustados

Modelo: Qwen 3.5 2B local (Ollama). Histórico completo: `git log -p -- src/backend/src/services/ollama.service.ts`.

## 1. O modelo inventava códigos BNCC

- **Prompt original** (`b5028dd`, 06/11): *"Sugira área do conhecimento, disciplina, tipo e códigos de habilidades BNCC pertinentes, com justificativa breve."*
- **Falha:** o modelo devolvia códigos com formato certo mas que não existem, ou existem e não têm relação com a questão. Também vinham códigos cortados dentro da justificativa.
- **Ajuste:**
  1. Primeiro, respostas malformadas passaram a ser sinalizadas, nunca completadas (`5bb501b`).
  2. Depois, a BNCC saiu do prompt: *"Não retorne BNCC nem códigos de habilidades"* (`da97836`).
  3. Por fim, a BNCC voltou de outro jeito: o código busca candidatas no catálogo oficial do MEC e o modelo só **escolhe até duas** da lista. Se houver só semelhança de palavras, ele deve devolver `[]` (`20c0413`, `1cccd99`).
- **Validação:** todo código salvo é conferido contra `extrator.bncc_skills`. No banco atual, 2.221 pares série × habilidade foram conferidos, com 0 divergências.

## 2. Série em faixa e disciplina genérica

- **Prompt original:** *"grade (série explícita ou string vazia)"* e *"discipline (componente curricular específico…)"*.
- **Falha:**
  - A série vinha como faixa ("6º ao 9º ano"), que não serve para montar avaliação por turma.
  - Uma questão sobre a Lei de Ohm veio com a disciplina "Ciências", em vez de Física (registrado em `docs/RETESTE-USO-E-IA-2026-11-12.md`).
- **Ajuste:**
  - **Série:** a instrução mudou para *"uma única série explícita no texto, nunca uma faixa"*. Sem série clara, o código usa o último ano da habilidade BNCC escolhida (`e370514`).
  - **Disciplina:** o prompt pede para evitar áreas genéricas. Se mesmo assim vier "Ciências", uma segunda chamada curta só pode responder Física, Química, Biologia ou Ciências, travada por JSON Schema.
- **Validação:** testes automáticos com a resposta simulada do modelo e reteste manual com o modelo real em 12 casos de áreas diferentes. Quando a dúvida continua, a tela mostra um aviso para o professor conferir a disciplina.

## 3. O "descritor" virava a resposta da questão

- **Falha:** em vez de descrever a habilidade ("Calcular a área de retângulos"), o modelo copiava uma alternativa ou respondia à pergunta.
- **Ajuste:**
  - O prompt passou a dizer *"Classifique o conteúdo escolar, não responda à pergunta"* e *"descriptor: verbo no infinitivo e conteúdo, nunca uma resposta ou alternativa"*.
  - O código descarta um descritor igual a uma alternativa (`isUsefulDescriptor`) e pede de novo só esse campo.
- **Validação:** teste automático com descritor igual à alternativa e conferência manual na tela de revisão.

## Como a equipe valida qualquer saída da IA

1. **Formato:** JSON Schema obrigatório e `temperature: 0`.
2. **Conteúdo:** conferido por código (catálogo BNCC, série única, tamanho dos campos).
3. **Testes:** automáticos com respostas boas, ruins e malformadas, e benchmarks com o modelo real (`docs/benchmarks/`).
4. **Aprovação humana:** nada entra no banco sem um professor aprovar, e o que a pessoa editou a IA não sobrescreve.
