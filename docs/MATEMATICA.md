# Matemática financeira do Capital

Todas as taxas são decimais no motor (1% = 0,01). Arredondamentos acontecem só na exibição, exceto nos cronogramas de financiamento com a opção "arredondar ao centavo" (padrão bancário). Funções que podem falhar devolvem `Result<T>` (`{ ok: true, value, warnings }` ou `{ ok: false, error }`): o motor nunca devolve `NaN` ou `Infinity` como resultado válido.

## Convenção de sinais

Igual ao Excel e à HP 12C: dinheiro que sai do seu caixa é negativo; o que entra é positivo. Na interface, cada valor tem uma etiqueta **Entrada/Saída**; digitar um número negativo marca o valor como saída.

## TVM (`tvm.ts`)

Equação fundamental, com `k = 0` (END) ou `k = 1` (BEGIN):

```
PV·(1+i)^n + PMT·(1+i·k)·[(1+i)^n − 1]/i + FV = 0
```

| Função | Fórmula | Equivalente no Excel |
| --- | --- | --- |
| `fv(i, n, pmt, pv, t)` | `−[PV·(1+i)^n + PMT·(1+i·k)·((1+i)^n − 1)/i]` | `VF` / `FV` |
| `pv(i, n, pmt, fv, t)` | `−[FV·(1+i)^−n + PMT·(1+i·k)·(1 − (1+i)^−n)/i]` | `VP` / `PV` |
| `pmt(i, n, pv, fv, t)` | `−[PV + FV·(1+i)^−n] / [(1+i·k)·(1 − (1+i)^−n)/i]` | `PGTO` / `PMT` |
| `nper(i, pmt, pv, fv, t)` | `ln[(PMT·(1+i·k)/i − FV)/(PMT·(1+i·k)/i + PV)] / ln(1+i)` | `NPER` |
| `rate(n, pmt, pv, fv, t)` | raiz numérica da equação | `TAXA` / `RATE` |

- **Taxa zero:** os fatores usam os limites exatos (`((1+i)^n − 1)/i → n`). Para taxas muito pequenas, `expm1`/`log1p` evitam cancelamento numérico.
- **Períodos fracionários** são aceitos. Quando o NPER resultante não é inteiro, a tela avisa que haverá parcela residual.
- **NPER sem solução** (por exemplo, parcela que não cobre os juros) e **prazo negativo** viram erro com explicação. O Excel devolveria um número negativo.
- **RATE:** varredura em `L = ln(1+i)` de −99,99% a 1.000.000% por período, mais densa entre −50% e 100%, refinada pelo método de Brent (tolerância 1e−14). A equação é avaliada na forma de valor futuro ou de valor presente, conforme a que não estoura numericamente. Se houver várias raízes, todas são informadas.

## Taxas (`rates.ts`)

- Efetiva → efetiva: `(1 + i₁)^(p₁/p₂) − 1`, em que `p` é o número de períodos por ano (dia = 252, 360 ou 365, conforme a base).
- Nominal → efetiva: a taxa nominal é dividida proporcionalmente pelo período de capitalização (`12% a.a. cap. mensal = 1% a.m.`) e depois convertida de forma composta.
- Fisher: `real = (1 + nominal)/(1 + inflação) − 1`.

Na calculadora TVM, a taxa informada é convertida para a periodicidade dos pagamentos antes do cálculo. Quando a taxa é o resultado, ela é convertida de volta para o formato escolhido.

## Fluxos de caixa (`cashflow.ts`)

### VPL com taxas variáveis

Cada linha pode ter uma taxa. Ela vale para o **intervalo entre o fluxo anterior e o fluxo da linha**, proporcional à duração do intervalo. Linhas sem taxa mantêm a taxa vigente.

```
D₀ = 1
D_t = D_{t−1} · (1 + r_t)^(Δt_t)          Δt em períodos da taxa
VP_t = FC_t / D_t
VPL = Σ VP_t
```

Não se usa taxa média nem a última taxa para todos os períodos. O valor futuro é `VPL · D_último`, na data do último fluxo, pelo mesmo caminho de taxas.

### Escalas de tempo

- **Modo períodos:** `t = período × meses_por_período / meses_da_unidade_da_taxa`.
- **Modo datas:** `t = dias_desde_a_data_base × períodos_por_ano / 365`. A data-base é a primeira data da tabela.
- **Correção monetária (opcional):** cada fluxo é multiplicado por `(1 + c)^(anos até o fluxo)`.

### TIR, XIRR e XNPV

- **TIR:** raiz de `Σ FC_t·(1+r)^−t`, no tempo da tabela (por período), anualizada por equivalência composta. A soma é reescalada (log-sum-exp) para não estourar com taxas extremas. Mesma varredura + Brent do RATE.
- **XIRR / XNPV:** convenção do Excel: tempo em `dias/365` a partir da primeira data, taxa anual efetiva.
- **Múltiplas TIRs:** todas as raízes encontradas são listadas. Com mais de uma troca de sinal no fluxo (regra de Descartes), a tela avisa que a unicidade não é garantida e recomenda o VPL. Sem raiz no intervalo, nenhuma TIR é exibida.
- A **taxa de desconto** (custo de oportunidade, usada no VPL) é sempre distinta da **TIR** (que depende só dos fluxos).

### Payback e índice de lucratividade

- Payback: primeiro instante em que o acumulado deixa de ser negativo, discreto (data/período do fluxo) e interpolado linearmente. Avisa se o acumulado volta a ficar negativo depois.
- Payback descontado: o mesmo com os valores presentes.
- IL = VP das entradas ÷ VP das saídas.

## Financiamentos (`amortization.ts`)

- **Price:** `PMT = P / [(1 − (1+i)^−n)/i]`. Juros = saldo × i; amortização = PMT − juros.
- **SAC:** amortização = P/n; parcela = amortização + juros.
- **Pagamento único:** juros capitalizam; pagamento final = `P·(1+i)^n`. A amortização aparece negativa enquanto os juros são incorporados.
- **Arredondamento:** com a opção ativa, juros, parcela e saldo são arredondados ao centavo a cada mês. A última parcela absorve o resíduo, e o saldo termina exatamente em zero.
- **Amortização extraordinária** (paga junto com a parcela do mês):
  - *Reduzir prazo:* Price mantém a parcela; SAC mantém a amortização. O prazo encurta.
  - *Reduzir parcela:* recalcula a parcela (Price) ou a amortização (SAC) para o prazo restante.
- **Taxa efetiva do fluxo:** TIR do ponto de vista do tomador. Em t₀ entra `valor financiado líquido − custos à vista`; em cada mês sai `parcela + extra + custos mensais`. Não é o CET regulatório.

## Tributação (`taxes.ts`)

- Cada aporte é um lote com data própria. O valor do lote cresce a `[(1 + r)(1 − a)]^(dias/365)`, em que `r` é a rentabilidade bruta anual e `a` a taxa de administração.
- Resgates consomem os lotes por **PEPS**. Para cada parcela resgatada: `rendimento = valor resgatado − capital correspondente`; `IR = max(0, rendimento) × alíquota(prazo do lote)`.
- Tabela regressiva (Lei 11.033/2004, art. 1º): até 180 dias 22,5%; 181–360 20%; 361–720 17,5%; acima de 720 15%. Prazo em dias corridos. Editável.
- *Em cada resgate:* o IR é descontado no próprio resgate. *Só no vencimento:* resgates intermediários são recebidos brutos e todo o IR é recolhido no vencimento.
- O saldo remanescente é resgatado no horizonte.
- Indicadores: capital investido, rendimento bruto, imposto, rendimento líquido, valor líquido final, rentabilidades acumuladas bruta e líquida, e taxa efetiva após impostos (TIR anual dos fluxos líquidos, base 365).
- Na calculadora TVM, o imposto é um pós-processamento: a mesma rentabilidade bruta é simulada em dias corridos (mês = 365/12 dias). Sem tributação, o resultado reproduz exatamente o FV da TVM (há teste para isso).

## Ferramentas (`tools.ts`)

- Juros simples: `J = C·i·n`, `M = C·(1 + i·n)`. Taxa composta equivalente `(1 + i·n)^(1/n) − 1`.
- Recebíveis (n = dias/30):
  - comercial: `VP = N·(1 − d·n)`, exige `d·n < 1`;
  - racional simples: `VP = N/(1 + i·n)`;
  - racional composto: `VP = N/(1+i)^n`.
  - Custo efetivo: `(N / líquido)^(1/n) − 1` ao mês.
- Equivalência: `VP = entrada + P·a(n,i)·(1+i)^−(primeira−1)`. Desconto mínimo para pagar à vista: `1 − VP/total nominal`. Taxa implícita: TIR de `[+preço à vista − entrada, −P, −P, …]`.
- Perpetuidade: `C/i` ou `C/(i − g)`, válida somente com `i > g` (e `i > 0`). Primeiro pagamento imediato soma `C`.

## Comparador (`compare.ts`)

Fluxos mensais com sinal do ponto de vista do usuário. A melhor alternativa é a de maior VP à taxa de referência, tanto para minimizar custos quanto para maximizar recebimentos. Também são calculados o valor no horizonte comum, `VP·(1+i)^H`, e a diferença absoluta e percentual para a melhor. Diferenças menores que 0,01% contam como empate técnico. Quando os prazos diferem, a tela avisa que a ordenação pressupõe aplicar ou captar à taxa de referência durante todo o período.

## Testes

`npm test` executa 95 testes. Entre eles: exemplos oficiais do Excel (FV, PV, PMT, NPER, RATE, NPV, IRR, XNPV, XIRR), Price/SAC/pagamento único, amortizações extras, VPL com taxas variáveis, equivalência TVM × fluxo personalizado (END, BEGIN, taxa anual com pagamentos mensais), tributação (limites de faixa, PEPS, taxa de administração, rendimento negativo, momento de tributação), taxas zero, fluxos sem solução e com múltiplas TIRs, formatação pt-BR, colagem do Excel, CSV e persistência (preferências, histórico, backup e restauração).
