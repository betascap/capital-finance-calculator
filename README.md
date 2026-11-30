# Capital — calculadora financeira pessoal

Calculadora financeira para o dia a dia: valor do dinheiro no tempo (PV, FV, PMT, N, i), fluxos de caixa com VPL/TIR/XIRR, financiamentos Price/SAC, comparação de cenários e ferramentas rápidas. Roda inteiramente no navegador. Nenhum dado sai do seu computador.

**Aplicação:** https://betascap.github.io/capital-finance-calculator/

## O que tem

| Área | Conteúdo |
| --- | --- |
| **Calculadora** | TVM no padrão Excel/HP 12C: calcule PV, FV, PMT, N ou i a partir das outras quatro. Pagamentos mensais, trimestrais, semestrais ou anuais; BEGIN/END; taxas efetivas ou nominais, convertidas automaticamente para a periodicidade dos pagamentos. Entradas/saídas indicadas por etiqueta (com convenção de sinais explicada). Botão "Ver cálculo" com fórmula e valores substituídos. Aba **Aportes e resgates** para aplicações com vários aportes e resgates. Impostos opcionais. |
| **Fluxo de caixa** | Editor em tabela (adicionar, duplicar, remover, ordenar), por períodos ou datas. Taxas diferentes por intervalo, correção monetária, gerador de sequências (parcelas, carência, reajustes, crescimento, entrada e reforços) e colagem direta do Excel. Calcula VP de entradas e saídas, VPL, valor futuro, TIR, XIRR, XNPV, payback simples e descontado, índice de lucratividade e totais. Detecta múltiplas TIRs. |
| **Financiamentos** | Price, SAC e pagamento único. Entrada em R$ ou %, custos à vista, custos incorporados ao saldo e custos mensais, amortizações extraordinárias (únicas ou recorrentes) reduzindo prazo ou parcela. Tabela de amortização, gráficos e taxa efetiva do fluxo completo (não é o CET regulatório). |
| **Comparador** | De 2 a 4 cenários lado a lado na mesma data-base e taxa de referência. Cenários criados na hora ou importados do histórico. Objetivo: minimizar custos ou maximizar recebimentos. Avisa quando os prazos diferem. |
| **Ferramentas** | Conversão de taxas (efetiva/nominal; base 252, 360 ou 365), taxa real (Fisher), juros simples, desconto de recebíveis (comercial, racional simples e composto) com custo efetivo, à vista × parcelado (valor equivalente, taxa implícita, desconto mínimo) e perpetuidades. |
| **Histórico** | Cálculos salvos automaticamente, favoritos, renomear, duplicar, reabrir, exportar CSV, backup e restauração em JSON, preferências de tema e casas decimais. |

Recursos gerais: recálculo automático, números no formato brasileiro (vírgula decimal, expressões como `2.500*12`), Enter avança de campo, botões de copiar, CSV compatível com o Excel em português (`;` e vírgula decimal), tooltips com explicações dos termos, exemplos prontos (nunca carregados sem você pedir), tema claro/escuro, layout para computador, tablet e iPhone.

## Impostos

Desligados por padrão. Ao ativar **Considerar impostos**, escolha o regime:

- Sem tributação
- Tabela regressiva de renda fixa — 22,5% (até 180 dias), 20% (181 a 360), 17,5% (361 a 720) e 15% (acima de 720). Fonte: [Lei nº 11.033/2004, art. 1º](https://www.planalto.gov.br/ccivil_03/_ato2004-2006/2004/lei/l11033.htm), conferida em 30/11/2026. A MP nº 1.303/2025, que propunha alíquota única, teve a vigência encerrada sem conversão em lei. As alíquotas são editáveis na própria tela.
- Alíquota fixa sobre rendimentos (15%, 17,5%, 20% ou 22,5%)
- Alíquota personalizada

Momento da tributação: em cada resgate ou só no vencimento. O imposto incide apenas sobre o rendimento. Com vários aportes, os resgates seguem o critério **PEPS** (primeiro que entra, primeiro que sai) e cada parcela resgatada usa a alíquota do prazo do seu próprio aporte. Taxa de administração (% a.a.) e custos iniciais são opcionais.

## Executar localmente

Requisitos: Node.js 20 ou superior.

```bash
npm install
npm run dev        # http://localhost:5173/capital-finance-calculator/
```

Outros comandos:

```bash
npm test           # testes (Vitest)
npm run lint       # ESLint
npm run typecheck  # TypeScript
npm run build      # build de produção em dist/
npm run check      # tudo acima, em sequência
```

## Publicação

O workflow `.github/workflows/deploy.yml` roda lint, typecheck, testes e build a cada push na `main` e publica `dist/` no GitHub Pages. O caminho base do Vite é definido pelo nome do repositório (`VITE_BASE`). A navegação usa hash (`#/fluxo`), por isso funciona no GitHub Pages sem configuração de servidor.

Para atualizar: faça as alterações, rode `npm run check` e envie para a `main`. A nova versão é publicada em cerca de um minuto.

Se o repositório for renomeado, nada precisa mudar: o workflow usa o novo nome. Para rodar o build com outro caminho base localmente: `VITE_BASE=/ npm run build`.

## Estrutura

```
src/
  lib/finance/       motor financeiro puro (sem React), com testes
    tvm.ts           PV, FV, PMT, NPER, RATE
    cashflow.ts      VPL com taxas variáveis, TIR, XIRR, XNPV, payback, IL
    amortization.ts  Price, SAC, pagamento único, amortizações extras, taxa efetiva
    taxes.ts         tributação por lotes (PEPS), tabela regressiva
    rates.ts         conversões de taxas e Fisher
    tools.ts         juros simples, recebíveis, equivalência, perpetuidade
    generator.ts     gerador de sequências e datas
    compare.ts       comparação de cenários
    solver.ts        Brent e busca de raízes
  lib/               formatação pt-BR, CSV, colagem do Excel, armazenamento local
  state/             preferências, histórico e rascunhos (localStorage)
  components/        interface e gráficos (SVG próprio)
  features/          as cinco áreas do aplicativo
docs/MATEMATICA.md   fórmulas, convenções e limitações
```

## Privacidade

Tudo fica no `localStorage` do navegador: preferências, histórico e o último estado de cada tela. Não há backend, contas, rastreamento ou chamadas a serviços externos. A fonte Inter é servida junto com o aplicativo. Use o backup em JSON para levar seus dados a outro navegador.

## Limitações conhecidas

- Datas irregulares usam dias corridos (base 365); não há calendário de dias úteis nem feriados.
- A TIR é procurada entre −99,99% e 1.000.000% por período. Raízes tangentes (sem troca de sinal) podem não ser detectadas. Quando há mais de uma troca de sinal, o aplicativo avisa que a unicidade não é garantida.
- A tributação modela rendimento bruto constante. IOF regressivo (resgates em menos de 30 dias), come-cotas e compensação de prejuízos não são modelados.
- A "taxa efetiva do fluxo" do financiamento inclui apenas os custos informados. Não é o CET regulatório.
- O comparador trabalha em meses.

## Licença

MIT.
