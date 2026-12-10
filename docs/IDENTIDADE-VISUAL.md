# Identidade visual do módulo Mentary

Referência: [site principal da Mentary](https://mentary.com.br/), inspecionado em 12/11/2026. A adaptação aplica a linguagem da marca ao extrator, banco e dashboard, mantendo os fluxos próprios do módulo.

## Elementos adotados

- Fundo roxo profundo com iluminação em gradiente; cartões translúcidos com bordas claras e cantos arredondados.
- ADLaM Display nos títulos e Montserrat no texto e nos controles, seguindo as fontes observadas no site principal.
- Azul, magenta, ciano e verde nos destaques. Botões azuis usam uma variação mais escura para preservar o contraste com texto branco pequeno.
- Navegação em botões contornados, indicação da página ativa e foco de teclado visível.
- Indicadores com ícones de traço em placas coloridas; gráficos preservam valores, rótulos e legenda textual.
- O logotipo já presente no projeto foi mantido. Não foram adicionados números institucionais, depoimentos, navegação fictícia ou recursos anunciados apenas no site principal.

## Arquivos e manutenção

`src/frontend/styles.css` é a única folha de estilo do app (importada em `src/main.tsx`): declara as fontes, os tokens de cor e superfície no `:root` (por exemplo `--action` para botões com texto branco) e as regras de layout. `BrandIcon.tsx` fornece símbolos decorativos em SVG; não adiciona biblioteca de ícones nem requisições externas.

As fontes são servidas localmente em `src/frontend/public/assets/fonts`, com preload no HTML. Arquivos de origem:

- Montserrat: `https://mentary.com.br/_next/static/media/904be59b21bd51cb-s.p.woff2`.
- ADLaM Display: `https://mentary.com.br/_next/static/media/79b1762599e4c270-s.p.woff2`.

As licenças SIL OFL foram incluídas ao lado dos arquivos: `OFL-Montserrat.txt` e `OFL-ADLaM-Display.txt`, obtidas dos respectivos diretórios no repositório Google Fonts. A execução do projeto não depende do site principal para carregar essas fontes.

## Verificação

Conferidos dashboard, banco e extrator em demonstração de celular com 390 px: conteúdo com 388 px úteis, sem transbordamento horizontal da página. Dashboard também conferido no formato PC. Fontes e superfícies verificadas no navegador; console sem erros capturados. Botões primários com texto branco usam azul com contraste aproximado de 5,16:1. Essa checagem não equivale a auditoria completa de acessibilidade.

Captura local: `tmp/ux-20261112/dashboard-identidade-mentary.png`. Lint, typecheck e build do frontend aprovados. Não houve alteração de dados nem novo trabalho no CI nesta adaptação.
