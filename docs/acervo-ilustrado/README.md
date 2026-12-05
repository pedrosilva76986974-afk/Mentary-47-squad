# Acervo ilustrado do Mentary

Em 20 de novembro de 2026, foram cadastradas 180 questões novas de Matemática no PostgreSQL local. O banco passou a ter 186 questões deste acervo, incluindo as seis da [lista inicial](../mentary-graficos-e-tabelas-01.pdf).

As 1.000 questões seguintes estão no [volume 2](./volume-2/README.md).

| Lista | Tema | Organização | Gabarito |
| --- | --- | --- | --- |
| [01](./mentary-acervo-01-individual.pdf) | Feira de livros | Uma questão por página | Junto de cada questão |
| [02](./mentary-acervo-02-individual.pdf) | Horta escolar | Uma questão por página | Página final |
| [03](./mentary-acervo-03-individual.pdf) | Torneio esportivo | Uma questão por página | Página final |
| [04](./mentary-acervo-04-empilhado.pdf) | Campanha de reciclagem | Duas questões empilhadas | Junto de cada questão |
| [05](./mentary-acervo-05-empilhado.pdf) | Festival de filmes | Duas questões empilhadas | Página final |
| [06](./mentary-acervo-06-empilhado.pdf) | Oficina de música | Duas questões empilhadas | Página final |
| [07](./mentary-acervo-07-colunas.pdf) | Mostra de ciências | Duas colunas | Junto de cada questão |
| [08](./mentary-acervo-08-colunas.pdf) | Pesquisa de frutas | Duas colunas | Página final |
| [09](./mentary-acervo-09-colunas.pdf) | Programação cultural | Duas colunas | Página final |

Cada PDF tem 20 questões de múltipla escolha com quatro alternativas e dados fictícios em tabelas, gráficos de colunas ou gráficos de barras. Os enunciados alternam entre soma, diferença, média, soma das duas menores quantidades e identificação do maior valor.

## Validação

- No banco local, o teste enviou os nove PDFs pela API da aplicação. Para cada questão, conferiu ordem, enunciado, alternativas, gabarito e página de origem. Também comparou o recorte retornado com a imagem gerada. Após aprovar, consultou cada publicação no banco e verificou o vínculo visual. Uma segunda leitura confirmou os 180 registros sem novas publicações e comparou os pixels de cada imagem baixada separadamente com os da imagem original. [Resultado por questão](./validacao.json).
- Em um PostgreSQL temporário, o Chrome cadastrou as 180 questões pelo formulário da aplicação, conferiu os campos da revisão, ajustou os recortes, preencheu o responsável e clicou em **Aprovar** para cada questão. Depois percorreu as 18 páginas do banco e verificou o enunciado, o gabarito, a página de origem e o carregamento da imagem de todos os registros. Foram usados os modos de demonstração PC e Celular. [Resultado por lista](./teste-de-interface.json).
- A suíte geral teve 163 testes aprovados. Os dois testes de integração reservados para execução separada passaram nas respectivas suítes, com seis verificações do PostgreSQL e quatro de OCR, incluindo PNG, JPEG e PDF escaneado.
- O lote foi gerado e validado localmente. A revisão usa metadados preenchidos pelo script e não depende do Ollama.

## Repetir os testes

Execute os comandos abaixo em `src/backend`. O cadastro usa o PostgreSQL configurado no `.env` da raiz, enquanto o teste no Chrome precisa de permissão para criar um banco temporário. Para o teste de interface, rode `npm run build` em `src/frontend` uma vez antes. Se o Chrome estiver em outro caminho, configure `MENTARY_CHROME` com o caminho para o executável.

```powershell
node --env-file=../../.env --import tsx scripts/validar-acervo-ilustrado.ts --conferir
node --env-file=../../.env --import tsx scripts/testar-acervo-no-chrome.ts
```

Use `--publicar` no lugar de `--conferir` para cadastrar o lote em outro banco. O script reaproveita a revisão com o mesmo nome e conteúdo quando executado novamente. Para gerar e conferir os PDFs sem usar PostgreSQL, execute o primeiro comando sem nenhuma opção.
