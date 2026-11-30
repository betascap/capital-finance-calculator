/** Explicações curtas de termos financeiros, usadas nos tooltips. */
export const GLOSSARY = {
  pv: 'Valor presente (PV): quanto vale hoje. Ex.: o capital aplicado ou o valor financiado.',
  fv: 'Valor futuro (FV): o valor ao final do prazo. Ex.: o saldo acumulado ou um pagamento final (balão).',
  pmt: 'Pagamento periódico (PMT): valor igual pago ou recebido em cada período (aporte, parcela ou retirada).',
  nper: 'Número de períodos (N, NPER): quantidade de períodos na periodicidade dos pagamentos.',
  rate: 'Taxa de juros (i, RATE): rendimento ou custo por período, com capitalização composta.',
  timing:
    'END: pagamentos no final de cada período (padrão em financiamentos). BEGIN: no início, como em aplicações feitas no dia do início.',
  effective: 'Taxa efetiva: a que realmente incide no período indicado, já considerando a capitalização.',
  nominal:
    'Taxa nominal: expressa em um período mas capitalizada em outro. Ex.: 12% a.a. capitalizada mensalmente = 1% a.m. efetiva = 12,68% a.a. efetiva.',
  npv: 'Valor presente líquido (VPL, NPV): soma de todos os fluxos trazidos à data-base pela taxa de desconto escolhida.',
  irr: 'Taxa interna de retorno (TIR, IRR): a taxa que zera o VPL. Depende só dos fluxos, não da taxa de desconto informada.',
  xirr: 'XIRR: TIR para fluxos em datas irregulares, anualizada pela convenção de 365 dias do Excel.',
  xnpv: 'XNPV: VPL para fluxos em datas irregulares, com taxa anual e base de 365 dias (convenção do Excel).',
  payback: 'Payback: tempo até o saldo acumulado dos fluxos deixar de ser negativo.',
  discountedPayback: 'Payback descontado: igual ao payback, mas usando os valores trazidos a valor presente.',
  pi: 'Índice de lucratividade (IL): VP das entradas ÷ VP das saídas. Acima de 1, o projeto cria valor à taxa usada.',
  discountRate:
    'Taxa de desconto: seu custo de oportunidade (quanto o dinheiro renderia em outra alternativa). É usada no VPL e não se confunde com a TIR.',
  price: 'Price: parcelas iguais. No começo, a maior parte da parcela é juros.',
  sac: 'SAC: amortização constante. Parcelas decrescentes; paga-se menos juros no total.',
  bullet: 'Pagamento único: nada é pago durante o prazo; principal e juros são quitados no vencimento.',
  effectiveCost:
    'Taxa efetiva do fluxo: TIR do ponto de vista do tomador, incluindo os custos informados. Não é o CET regulatório, que exige componentes definidos pelo Banco Central.',
  fifo: 'PEPS (primeiro que entra, primeiro que sai): cada resgate consome primeiro os aportes mais antigos.',
  regressive:
    'Tabela regressiva da renda fixa: alíquota de IR diminui conforme o prazo de cada aporte (22,5% → 15%).',
  fisher: 'Equação de Fisher: taxa real = (1 + nominal) ÷ (1 + inflação) − 1.',
  perpetuity: 'Perpetuidade: série infinita de pagamentos. Só tem valor finito se a taxa for maior que o crescimento.',
  commercialDiscount: 'Desconto comercial (por fora): o desconto incide sobre o valor nominal. Comum em duplicatas.',
  rationalDiscount: 'Desconto racional (por dentro): o desconto incide sobre o valor presente.',
  grace: 'Carência: períodos sem pagamento antes da primeira parcela.',
  correction:
    'Correção monetária: os valores informados estão a preços de hoje e são corrigidos por um índice anual até a data de cada fluxo.',
  ratePath:
    'Cada taxa vale para o intervalo entre o fluxo anterior e o fluxo da linha. Linhas sem taxa mantêm a taxa vigente.',
} as const

export type GlossaryKey = keyof typeof GLOSSARY
