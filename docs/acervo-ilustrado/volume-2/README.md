# Acervo ilustrado do Mentary · volume 2

O volume contém 1.000 questões de Matemática em 25 listas de 40. Cada questão tem quatro alternativas, um gabarito e um gráfico ou tabela com dados fictícios. Os PDFs alternam entre uma questão por página, duas empilhadas e duas em colunas. O gabarito aparece junto das questões ou em uma página final.

| Lista | Tema |
| --- | --- |
| [01](./mentary-acervo-v2-01-individual-revisado.pdf) | Biblioteca comunitária |
| [02](./mentary-acervo-v2-02-empilhado.pdf) | Padaria do bairro |
| [03](./mentary-acervo-v2-03-colunas.pdf) | Estação de metrô |
| [04](./mentary-acervo-v2-04-individual.pdf) | Feira de artesanato |
| [05](./mentary-acervo-v2-05-empilhado.pdf) | Cooperativa de costura |
| [06](./mentary-acervo-v2-06-colunas.pdf) | Papelaria da escola |
| [07](./mentary-acervo-v2-07-individual.pdf) | Mostra de fotografia |
| [08](./mentary-acervo-v2-08-empilhado.pdf) | Campanha de agasalhos |
| [09](./mentary-acervo-v2-09-colunas.pdf) | Gincana da escola |
| [10](./mentary-acervo-v2-10-individual.pdf) | Oficina de pintura |
| [11](./mentary-acervo-v2-11-empilhado.pdf) | Sorveteria da praça |
| [12](./mentary-acervo-v2-12-colunas.pdf) | Feira de agricultura |
| [13](./mentary-acervo-v2-13-individual.pdf) | Loja de esportes |
| [14](./mentary-acervo-v2-14-empilhado.pdf) | Campanha de leitura |
| [15](./mentary-acervo-v2-15-colunas.pdf) | Oficina de teatro |
| [16](./mentary-acervo-v2-16-individual.pdf) | Central de doações |
| [17](./mentary-acervo-v2-17-empilhado.pdf) | Mostra de brinquedos |
| [18](./mentary-acervo-v2-18-colunas.pdf) | Feira de jardinagem |
| [19](./mentary-acervo-v2-19-individual.pdf) | Cozinha comunitária |
| [20](./mentary-acervo-v2-20-empilhado.pdf) | Escola de dança |
| [21](./mentary-acervo-v2-21-colunas.pdf) | Loja de informática |
| [22](./mentary-acervo-v2-22-individual.pdf) | Mostra audiovisual |
| [23](./mentary-acervo-v2-23-empilhado.pdf) | Feira de alimentos |
| [24](./mentary-acervo-v2-24-colunas.pdf) | Oficina de cerâmica |
| [25](./mentary-acervo-v2-25-individual.pdf) | Copa de jogos de mesa |

O cadastro usa a API do Mentary para enviar os PDFs, verificar enunciados, alternativas e gabaritos, baixar as imagens separadas, conferir os recortes e aprovar as questões. Após a aprovação, o script consulta cada registro no banco e confere seu vínculo com o PDF e o recorte. [Resultado da validação por questão](./validacao.json).

A primeira lista teve alternativas repetidas corrigidas durante o cadastro. O PDF inicial e o revisado permanecem no histórico como duas origens dos mesmos 40 itens no banco. O link da lista 01 aponta para o PDF revisado.

Para repetir a conferência, execute em `src/backend` com o PostgreSQL local configurado. Para cadastrar em outro banco, troque `--conferir` por `--publicar`.

```powershell
node --env-file=../../.env --import tsx scripts/validar-acervo-ilustrado.ts --volume-2 --conferir
```
