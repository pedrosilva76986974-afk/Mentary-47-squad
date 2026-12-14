# Acervo de História do Mentary

São 1.000 questões de múltipla escolha em 25 listas de 40. Cada lista trabalha oito marcos e combina identificação de acontecimentos, interpretação de fichas, associação de descrições, reconhecimento de datas e ordenação cronológica. As fichas e os quadros foram produzidos para as atividades. As listas estão em PDFs de uma ou duas questões por página, com gabarito junto das questões ou ao final.

| Lista | Tema |
| --- | --- |
| [01](./mentary-historia-01-individual.pdf) | Brasil colonial |
| [02](./mentary-historia-02-empilhado.pdf) | Resistências na América portuguesa |
| [03](./mentary-historia-03-empilhado.pdf) | Independência e Primeiro Reinado |
| [04](./mentary-historia-04-individual.pdf) | Regência e Segundo Reinado |
| [05](./mentary-historia-05-empilhado.pdf) | Escravidão e abolição no Brasil |
| [06](./mentary-historia-06-empilhado.pdf) | Primeira República |
| [07](./mentary-historia-07-individual.pdf) | Era Vargas e democracia de 1946 |
| [08](./mentary-historia-08-empilhado.pdf) | Ditadura e redemocratização no Brasil |
| [09](./mentary-historia-09-empilhado.pdf) | Cidadania no Brasil contemporâneo |
| [10](./mentary-historia-10-individual.pdf) | Grécia e Mediterrâneo antigos |
| [11](./mentary-historia-11-empilhado.pdf) | Roma antiga |
| [12](./mentary-historia-12-empilhado.pdf) | Europa medieval |
| [13](./mentary-historia-13-individual.pdf) | Expansão marítima ibérica |
| [14](./mentary-historia-14-empilhado.pdf) | Reformas religiosas e estados europeus |
| [15](./mentary-historia-15-empilhado.pdf) | Revoluções britânicas e americanas |
| [16](./mentary-historia-16-individual.pdf) | Revolução Francesa e Era Napoleônica |
| [17](./mentary-historia-17-empilhado.pdf) | Independências nas Américas |
| [18](./mentary-historia-18-empilhado.pdf) | Trabalho e industrialização |
| [19](./mentary-historia-19-individual.pdf) | Estados e conflitos no século XIX |
| [20](./mentary-historia-20-empilhado.pdf) | Ásia em transformação |
| [21](./mentary-historia-21-empilhado.pdf) | Primeira Guerra e entreguerras |
| [22](./mentary-historia-22-individual.pdf) | Segunda Guerra e cooperação internacional |
| [23](./mentary-historia-23-empilhado.pdf) | Guerra Fria |
| [24](./mentary-historia-24-empilhado.pdf) | Independências na África e na Ásia |
| [25](./mentary-historia-25-individual.pdf) | Direitos civis e integração internacional |

## Cadastro e validação

A validação automatizada envia cada PDF pela API, confere enunciado, quatro alternativas distintas, gabarito, página e imagem e aprova os itens. A consulta final confirma que cada questão tem registro próprio na disciplina **História**, na área **Ciências Humanas**, e no tema da lista. [Resultados por questão](./validacao.json).

Para conferir o lote em um banco já alimentado, execute em `src/backend` com o PostgreSQL configurado no `.env`. Use `--publicar` para cadastrar em outro banco.

```powershell
node --env-file=../../.env --import tsx scripts/validar-acervo-ilustrado.ts --historia --conferir
```

## Referências consultadas para marcos selecionados

- América portuguesa, Brasil imperial e constituições. [Arquivo Nacional sobre os Emboabas](https://historialuso.arquivonacional.gov.br/index.php/historia-luso-brasileira/assuntos/brasil/83-impostos-contrabando-e-revoltas/172-sala-de-aula/4560-guerra-dos-emboabas) · [Linha do tempo documental do MEC](https://portal.mec.gov.br/seed/arquivos/pdf/linhadotempo.pdf) · [História das Constituições no Senado](https://www.senado.gov.br/noticias/especiais/constituicao25anos/historia-das-constituicoes.htm).
- Abolição e política urbana brasileira. [Lei Áurea](https://legis.senado.leg.br/norma/545155/publicacao/15723556) · [Cronologia da abolição no Senado](https://www12.senado.leg.br/institucional/museu/exposicoes/130-anos-da-abolicao-da-escravatura/galeria/catalogo/manual-do-arquivo-para-usuarios-site-arquivo.pdf) · [Estatuto da Cidade](https://www.planalto.gov.br/ccivil_03/leis/leis_2001/l10257.htm).
- Antiguidade e industrialização. [Alexandria no Ministério do Turismo e Antiguidades do Egito](https://egymonuments.gov.eg/en/archaeological-sites/alexandria/) · [Cronologia do Smithsonian](https://asia-archive.si.edu/exhibition/chronology/) · [Factory Act no Parlamento britânico](https://www.parliament.uk/about/living-heritage/transformingsociety/livinglearning/19thcentury/overview/factoryact/).
- Independência dos Estados Unidos e direitos civis. [Declaração de Independência](https://www.archives.gov/founding-docs/declaration) · [Tratado de Paris](https://history.state.gov/milestones/1776-1783/treaty) · [Civil Rights Act](https://www.archives.gov/milestone-documents/civil-rights-act) · [Voting Rights Act](https://www.archives.gov/milestone-documents/voting-rights-act).
- Cooperação internacional e descolonização. [História da ONU](https://www.un.org/about-us/history-of-the-un) · [Cronologia da descolonização na ONU](https://www.un.org/dppa/decolonization/en/about) · [Tratados fundadores da União Europeia](https://european-union.europa.eu/principles-countries-history/principles-and-values/founding-agreements_en).
