/**
 * Testes do motor financeiro. Valores de referência vêm dos exemplos da
 * documentação oficial do Excel (FV, PV, PMT, NPER, RATE, NPV, IRR, XNPV, XIRR)
 * e de fórmulas fechadas conhecidas.
 */
import { describe, expect, it } from 'vitest'
import {
  addMonths,
  buildSchedule,
  BR_REGRESSIVE_TABLE,
  compareScenarios,
  convertEffective,
  daysBetween,
  discountReceivable,
  effectiveLoanCost,
  fisherReal,
  fromEffective,
  fv,
  generateSequence,
  implicitRate,
  irr,
  minimumCashDiscount,
  npv,
  npvVariable,
  nper,
  payback,
  perpetuity,
  planPresentValue,
  pmt,
  priceInstallment,
  profitabilityIndex,
  pv,
  rate,
  signChanges,
  simpleInterest,
  simulateInvestment,
  solveTvm,
  taxRateForDays,
  toEffective,
  tvmEquation,
  xirr,
  xnpv,
  type Result,
} from './index'

function v<T>(r: Result<T>): T {
  if (!r.ok) throw new Error(r.error)
  return r.value
}

describe('TVM — equivalência com Excel', () => {
  it('FV(1%; 12; −100; −1000) = 2.395,08', () => {
    expect(v(fv(0.01, 12, -100, -1000))).toBeCloseTo(2395.0753, 3)
  })
  it('FV(0,5%; 10; −200; −500; 1) = 2.581,40 (BEGIN)', () => {
    expect(v(fv(0.06 / 12, 10, -200, -500, 'begin'))).toBeCloseTo(2581.4034, 3)
  })
  it('PV(8%/12; 240; 500) = −59.777,15', () => {
    expect(v(pv(0.08 / 12, 240, 500, 0))).toBeCloseTo(-59777.1458, 3)
  })
  it('PMT(8%/12; 360; 200.000) = −1.467,53', () => {
    expect(v(pmt(0.08 / 12, 360, 200000, 0))).toBeCloseTo(-1467.5291, 3)
  })
  it('PMT(8%/12; 10; 10.000) = −1.037,03', () => {
    expect(v(pmt(0.08 / 12, 10, 10000, 0))).toBeCloseTo(-1037.0321, 3)
  })
  it('PMT(6%/12; 216; 0; 50.000) = −129,08', () => {
    expect(v(pmt(0.06 / 12, 216, 0, 50000))).toBeCloseTo(-129.0811, 3)
  })
  it('NPER(1%; −100; −1000; 10000; 1) = 59,6739', () => {
    expect(v(nper(0.01, -100, -1000, 10000, 'begin'))).toBeCloseTo(59.6738657, 6)
  })
  it('NPER(1%; −100; −1000; 10000) = 60,0821', () => {
    expect(v(nper(0.01, -100, -1000, 10000))).toBeCloseTo(60.0821229, 6)
  })
  it('NPER sem prazo positivo (Excel devolve −9,58) é tratado como sem solução', () => {
    expect(nper(0.01, -100, -1000, 0).ok).toBe(false)
  })
  it('NPER sem solução quando a parcela não cobre os juros', () => {
    const r = nper(0.02, -100, 10000, 0)
    expect(r.ok).toBe(false)
    if (!r.ok) expect(r.error).toMatch(/não cobre/)
  })
  it('RATE(48; −200; 8000) = 0,770147%', () => {
    expect(v(rate(48, -200, 8000, 0)).rate).toBeCloseTo(0.00770147248, 9)
  })
  it('RATE com BEGIN e valor futuro', () => {
    const r = v(rate(24, -500, -2000, 15000, 'begin')).rate
    expect(tvmEquation({ rate: r, nper: 24, pmt: -500, pv: -2000, fv: 15000 }, 'begin')).toBeCloseTo(0, 6)
  })
  it('RATE com taxa negativa válida', () => {
    const r = v(rate(12, 0, -1000, 900, 'end')).rate
    expect(r).toBeLessThan(0)
    expect(r).toBeCloseTo(Math.pow(0.9, 1 / 12) - 1, 10)
  })
  it('RATE muito alta continua convergindo', () => {
    const r = v(rate(3, 0, -1, 1_000_000, 'end')).rate
    expect(r).toBeCloseTo(99, 6)
  })
  it('RATE sem solução quando todos os sinais são iguais', () => {
    expect(rate(10, -100, -1000, -5).ok).toBe(false)
  })
  it('período fracionário', () => {
    expect(v(fv(0.01, 6.5, 0, -1000))).toBeCloseTo(1000 * Math.pow(1.01, 6.5), 8)
  })
})

describe('TVM — taxa igual a zero', () => {
  it('FV, PV, PMT, NPER e RATE com i = 0', () => {
    expect(v(fv(0, 10, -100, -1000))).toBeCloseTo(2000, 10)
    expect(v(pv(0, 10, -100, 0))).toBeCloseTo(1000, 10)
    expect(v(pmt(0, 10, 1000, 0))).toBeCloseTo(-100, 10)
    expect(v(nper(0, -100, 1000, 0))).toBeCloseTo(10, 10)
    expect(Math.abs(v(rate(10, -100, 1000, 0)).rate)).toBeLessThan(1e-10)
  })
  it('taxas muito pequenas são estáveis (sem cancelamento catastrófico)', () => {
    expect(v(fv(1e-12, 100, -1, 0))).toBeCloseTo(100, 8)
  })
})

describe('TVM — solveTvm', () => {
  it('resolve cada variável e reproduz as demais (ida e volta)', () => {
    const base = { rate: 0.009, nper: 36, pmt: -750, pv: -5000, fv: 0, timing: 'end' as const }
    const f = v(solveTvm('fv', base)).values.fv
    const back = { ...base, fv: f }
    expect(v(solveTvm('pv', back)).values.pv).toBeCloseTo(-5000, 6)
    expect(v(solveTvm('pmt', back)).values.pmt).toBeCloseTo(-750, 6)
    expect(v(solveTvm('nper', back)).values.nper).toBeCloseTo(36, 6)
    expect(v(solveTvm('rate', back)).values.rate).toBeCloseTo(0.009, 10)
  })
  it('campo vazio gera erro claro (nunca NaN)', () => {
    const r = solveTvm('fv', { rate: 0.01, nper: NaN, pmt: 0, pv: -1, timing: 'end' })
    expect(r.ok).toBe(false)
  })
  it('taxa ≤ −100% é rejeitada', () => {
    expect(fv(-1, 10, 0, -100).ok).toBe(false)
  })
  it('estouro numérico vira erro, não Infinity', () => {
    expect(fv(1e6, 1e6, 0, -1).ok).toBe(false)
  })
})

describe('Conversão de taxas', () => {
  it('1% a.m. ↔ 12,6825% a.a.', () => {
    expect(convertEffective(0.01, 'month', 'year')).toBeCloseTo(0.126825030131, 11)
    expect(convertEffective(0.126825030131, 'year', 'month')).toBeCloseTo(0.01, 11)
  })
  it('12% a.a. → 0,948879% a.m.', () => {
    expect(convertEffective(0.12, 'year', 'month')).toBeCloseTo(0.00948879293, 10)
  })
  it('base 252 dias úteis', () => {
    expect(convertEffective(0.15, 'year', 'day', 252)).toBeCloseTo(Math.pow(1.15, 1 / 252) - 1, 14)
    expect(convertEffective(Math.pow(1.15, 1 / 252) - 1, 'day', 'year', 252)).toBeCloseTo(0.15, 12)
  })
  it('nominal 12% a.a. capitalizada mensalmente = 12,6825% efetiva a.a.', () => {
    const eff = toEffective({ value: 0.12, unit: 'year', kind: 'nominal', capitalization: 'month' }, 'year')
    expect(eff).toBeCloseTo(0.126825030131, 11)
    expect(fromEffective(eff, 'year', { unit: 'year', kind: 'nominal', capitalization: 'month' })).toBeCloseTo(0.12, 12)
  })
  it('Fisher: 12% nominal com 5% de inflação = 6,6667% real', () => {
    expect(v(fisherReal(0.12, 0.05))).toBeCloseTo(0.0666666667, 9)
    expect(fisherReal(0.1, -1).ok).toBe(false)
  })
})

describe('Fluxos de caixa — VPL, TIR, XNPV, XIRR', () => {
  it('NPV do Excel: NPV(10%; −10000; 3000; 4200; 6800) = 1.188,44', () => {
    const flows = [-10000, 3000, 4200, 6800].map((amount, i) => ({ time: i + 1, amount }))
    expect(npv(flows, 0.1)).toBeCloseTo(1188.4434, 3)
  })
  it('IRR do Excel: 8,66% e −2,12%', () => {
    const vals = [-70000, 12000, 15000, 18000, 21000, 26000]
    expect(v(irr(vals.map((amount, time) => ({ time, amount })))).irr).toBeCloseTo(0.0866309480, 8)
    expect(v(irr(vals.slice(0, 5).map((amount, time) => ({ time, amount })))).irr).toBeCloseTo(-0.0212448483, 9)
    expect(v(irr(vals.slice(0, 3).map((amount, time) => ({ time, amount })))).irr).toBeCloseTo(-0.4435069413, 8)
  })
  const dated = [
    { date: '2008-01-01', amount: -10000 },
    { date: '2008-03-01', amount: 2750 },
    { date: '2008-10-30', amount: 4250 },
    { date: '2009-02-15', amount: 3250 },
    { date: '2009-04-01', amount: 2750 },
  ]
  it('XNPV do Excel = 2.086,65', () => {
    expect(v(xnpv(0.09, dated))).toBeCloseTo(2086.6476, 3)
  })
  it('XIRR do Excel = 37,3363%', () => {
    expect(v(xirr(dated)).irr).toBeCloseTo(0.373362535, 8)
  })
  it('múltiplas TIRs são detectadas e informadas', () => {
    const r = irr([
      { time: 0, amount: -100 },
      { time: 1, amount: 230 },
      { time: 2, amount: -132 },
    ])
    expect(r.ok).toBe(true)
    if (r.ok) {
      expect(r.value.roots.map((x) => +x.toFixed(10))).toEqual([0.1, 0.2])
      expect(r.value.unique).toBe(false)
      expect(r.warnings.join(' ')).toMatch(/2 TIRs/)
    }
  })
  it('fluxo sem TIR real é reportado sem inventar resultado', () => {
    const r = irr([
      { time: 0, amount: -100 },
      { time: 1, amount: 250 },
      { time: 2, amount: -170 },
    ])
    expect(r.ok).toBe(false)
  })
  it('fluxo só com saídas não tem TIR', () => {
    expect(irr([{ time: 0, amount: -1 }, { time: 1, amount: -1 }]).ok).toBe(false)
  })
  it('regra de Descartes: trocas de sinal', () => {
    expect(signChanges([-1, 2, -3, 4].map((amount, time) => ({ time, amount })))).toBe(3)
  })
})

describe('Fluxos de caixa — taxas variáveis', () => {
  it('usa o produto dos fatores, não a taxa média', () => {
    // 10% no 1º período e 20% no 2º: 132 / (1,1 × 1,2) = 100
    const r = v(
      npvVariable(
        [
          { time: 1, amount: 0, rate: 0.1 },
          { time: 2, amount: 132, rate: 0.2 },
        ],
        0.1,
      ),
    )
    expect(r.npv).toBeCloseTo(100, 10)
    // A taxa média (15%) daria outro valor
    expect(132 / 1.15 ** 2).not.toBeCloseTo(100, 2)
  })
  it('taxa vazia herda a taxa vigente; intervalos fracionários respeitam a duração', () => {
    const r = v(
      npvVariable(
        [
          { time: 0, amount: -100 },
          { time: 0.5, amount: 50 },
          { time: 2, amount: 70, rate: 0.05 },
        ],
        0.1,
      ),
    )
    expect(r.flows[1].factor).toBeCloseTo(Math.pow(1.1, 0.5), 12)
    expect(r.flows[2].factor).toBeCloseTo(Math.pow(1.1, 0.5) * Math.pow(1.05, 1.5), 12)
    expect(r.fvAtEnd).toBeCloseTo(r.npv * r.flows[2].factor, 10)
  })
  it('com taxa constante coincide com o VPL simples', () => {
    const flows = [-1000, 300, 400, 500].map((amount, time) => ({ time, amount }))
    expect(v(npvVariable(flows, 0.08)).npv).toBeCloseTo(npv(flows, 0.08), 10)
  })
})

describe('Equivalência TVM × fluxo personalizado', () => {
  it('PV de uma série uniforme = VPL dos fluxos explícitos (END e BEGIN)', () => {
    const i = 0.011
    for (const timing of ['end', 'begin'] as const) {
      const p = v(pv(i, 24, -500, -2000, timing))
      const flows = Array.from({ length: 24 }, (_, k) => ({ time: timing === 'end' ? k + 1 : k, amount: -500 }))
      flows.push({ time: 24, amount: -2000 })
      expect(-p).toBeCloseTo(v(npvVariable(flows, i)).npv, 6)
    }
  })
  it('TIR dos fluxos = RATE da calculadora', () => {
    const r = v(rate(36, -320, 9500, -1500)).rate
    const flows = [{ time: 0, amount: 9500 }, ...Array.from({ length: 36 }, (_, k) => ({ time: k + 1, amount: -320 }))]
    flows[36].amount += -1500
    expect(v(irr(flows)).irr).toBeCloseTo(r, 10)
  })
})

describe('Payback e índice de lucratividade', () => {
  const series = [-1000, 300, 400, 500, 200].map((value, time) => ({ time, value }))
  it('payback simples ocorre no período 3 (interpolado 2,6)', () => {
    const p = payback(series)
    expect(p.time).toBe(3)
    expect(p.interpolated).toBeCloseTo(2.6, 10)
  })
  it('payback não recuperado', () => {
    expect(payback([-1000, 100, 100].map((value, time) => ({ time, value }))).time).toBeNull()
  })
  it('payback não se aplica quando o fluxo começa com entrada', () => {
    expect(payback([100, -50].map((value, time) => ({ time, value }))).applicable).toBe(false)
  })
  it('IL = VP entradas / VP saídas', () => {
    expect(profitabilityIndex(1200, 1000)).toBeCloseTo(1.2, 12)
    expect(profitabilityIndex(1200, 0)).toBeNull()
  })
})

describe('Financiamentos — Price, SAC, pagamento único', () => {
  it('Price: 100.000 a 1% a.m. em 12x = 8.884,88', () => {
    expect(priceInstallment(100000, 0.01, 12)).toBeCloseTo(8884.8789, 3)
    const s = v(buildSchedule({ principal: 100000, rate: 0.01, periods: 12, system: 'price' }))
    expect(s.rows).toHaveLength(12)
    expect(s.firstPayment).toBe(8884.88)
    expect(s.rows[11].balance).toBe(0)
    expect(s.totalInterest).toBeCloseTo(12 * 8884.88 - 100000, 0)
    // Última parcela absorve o resíduo de arredondamento
    expect(Math.abs(s.lastPayment - 8884.88)).toBeLessThan(0.1)
  })
  it('SAC: 120.000 a 1% a.m. em 12x', () => {
    const s = v(buildSchedule({ principal: 120000, rate: 0.01, periods: 12, system: 'sac' }))
    expect(s.rows[0].amortization).toBe(10000)
    expect(s.firstPayment).toBe(11200)
    expect(s.lastPayment).toBe(10100)
    expect(s.totalInterest).toBeCloseTo(7800, 6)
  })
  it('pagamento único no vencimento = P·(1+i)^n', () => {
    const s = v(buildSchedule({ principal: 10000, rate: 0.01, periods: 12, system: 'bullet', roundToCents: false }))
    expect(s.lastPayment).toBeCloseTo(10000 * 1.01 ** 12, 6)
    expect(s.rows.filter((r) => r.payment > 0)).toHaveLength(1)
  })
  it('taxa zero', () => {
    const s = v(buildSchedule({ principal: 1200, rate: 0, periods: 12, system: 'price' }))
    expect(s.firstPayment).toBe(100)
    expect(s.totalInterest).toBeCloseTo(0, 10)
  })
  it('amortização extra reduzindo a parcela (Price)', () => {
    const s = v(
      buildSchedule({
        principal: 100000,
        rate: 0.01,
        periods: 12,
        system: 'price',
        extras: [{ period: 3, amount: 20000, mode: 'installment' }],
        roundToCents: false,
      }),
    )
    expect(s.rows).toHaveLength(12)
    const bal3 = s.rows[2].balance
    expect(s.rows[3].payment).toBeCloseTo(priceInstallment(bal3, 0.01, 9), 6)
  })
  it('amortização extra reduzindo o prazo (Price e SAC)', () => {
    const p = v(
      buildSchedule({ principal: 100000, rate: 0.01, periods: 12, system: 'price', extras: [{ period: 3, amount: 20000, mode: 'term' }] }),
    )
    expect(p.rows.length).toBeLessThan(12)
    expect(p.rows[3].payment).toBe(8884.88)
    const s = v(
      buildSchedule({ principal: 120000, rate: 0.01, periods: 12, system: 'sac', extras: [{ period: 2, amount: 30000, mode: 'term' }] }),
    )
    expect(s.rows).toHaveLength(9)
    expect(s.rows[2].amortization).toBe(10000)
    expect(s.rows[s.rows.length - 1].balance).toBe(0)
  })
  it('custo efetivo do fluxo inclui custos e é maior que a taxa contratada', () => {
    const s = v(buildSchedule({ principal: 100000, rate: 0.01, periods: 12, system: 'price', periodicFee: 25 }))
    const c = v(effectiveLoanCost(100000 - 1500, s.rows, 1))
    expect(c.perPeriod).toBeGreaterThan(0.01)
    const noCost = v(effectiveLoanCost(100000, v(buildSchedule({ principal: 100000, rate: 0.01, periods: 12, system: 'price', roundToCents: false })).rows, 1))
    expect(noCost.perPeriod).toBeCloseTo(0.01, 9)
    expect(noCost.annual).toBeCloseTo(0.126825, 5)
  })
  it('entradas inválidas', () => {
    expect(buildSchedule({ principal: 0, rate: 0.01, periods: 12, system: 'price' }).ok).toBe(false)
    expect(buildSchedule({ principal: 1000, rate: 0.01, periods: 0, system: 'sac' }).ok).toBe(false)
  })
})

describe('Tributação', () => {
  const regressive = { kind: 'regressive' as const, table: BR_REGRESSIVE_TABLE }
  it('tabela regressiva: limites de 180/360/720 dias', () => {
    expect(taxRateForDays(regressive, 180)).toBe(0.225)
    expect(taxRateForDays(regressive, 181)).toBe(0.2)
    expect(taxRateForDays(regressive, 360)).toBe(0.2)
    expect(taxRateForDays(regressive, 361)).toBe(0.175)
    expect(taxRateForDays(regressive, 720)).toBe(0.175)
    expect(taxRateForDays(regressive, 721)).toBe(0.15)
  })
  it('imposto incide só sobre o rendimento', () => {
    const r = v(
      simulateInvestment({
        events: [{ day: 0, kind: 'deposit', amount: 10000 }],
        horizonDay: 365,
        annualRate: 0.1,
        regime: regressive,
        timing: 'redemption',
      }),
    )
    expect(r.finalGross).toBeCloseTo(11000, 8)
    expect(r.grossGain).toBeCloseTo(1000, 8)
    expect(r.tax).toBeCloseTo(175, 8)
    expect(r.finalNet).toBeCloseTo(10825, 8)
    expect(r.netReturn).toBeCloseTo(0.0825, 10)
    expect(r.netIrrAnnual!).toBeCloseTo(0.0825, 9)
    expect(r.grossIrrAnnual!).toBeCloseTo(0.1, 9)
  })
  it('sem tributação, a TIR líquida é a taxa bruta', () => {
    const r = v(
      simulateInvestment({
        events: [{ day: 0, kind: 'deposit', amount: 1000 }],
        horizonDay: 730,
        annualRate: 0.12,
        regime: { kind: 'none' },
        timing: 'redemption',
      }),
    )
    expect(r.tax).toBe(0)
    expect(r.netIrrAnnual!).toBeCloseTo(0.12, 9)
  })
  it('vários aportes e resgate: PEPS com alíquota por lote', () => {
    const r = v(
      simulateInvestment({
        events: [
          { day: 0, kind: 'deposit', amount: 1000 },
          { day: 200, kind: 'deposit', amount: 1000 },
          { day: 400, kind: 'withdrawal', amount: 1500 },
        ],
        horizonDay: 400,
        annualRate: 0.1,
        regime: regressive,
        timing: 'redemption',
      }),
    )
    const lot1 = r.allocations.filter((a) => a.lotDay === 0)
    const lot2 = r.allocations.filter((a) => a.lotDay === 200)
    // O primeiro lote é consumido integralmente antes do segundo
    expect(lot1[0].gross).toBeCloseTo(1000 * 1.1 ** (400 / 365), 8)
    expect(lot1[0].rate).toBe(0.175)
    expect(lot2[0].rate).toBe(0.2)
    const expectedTax = lot1[0].gain * 0.175 + lot2.reduce((s, a) => s + a.gain * 0.2, 0)
    expect(r.tax).toBeCloseTo(expectedTax, 8)
    // Capital nunca é tributado
    for (const a of r.allocations) expect(a.tax).toBeCloseTo(Math.max(0, a.gross - a.principal) * a.rate, 10)
  })
  it('alíquota fixa e taxa de administração', () => {
    const r = v(
      simulateInvestment({
        events: [{ day: 0, kind: 'deposit', amount: 1000 }],
        horizonDay: 365,
        annualRate: 0.1,
        adminFee: 0.01,
        regime: { kind: 'flat', rate: 0.15 },
        timing: 'redemption',
      }),
    )
    expect(r.finalGross).toBeCloseTo(1000 * 1.1 * 0.99, 8)
    expect(r.adminFeeCost).toBeCloseTo(1000 * 0.1 - (1089 - 1000), 8)
    expect(r.tax).toBeCloseTo(89 * 0.15, 8)
  })
  it('tributação no vencimento recolhe o IR dos resgates intermediários ao final', () => {
    const input = {
      events: [
        { day: 0, kind: 'deposit' as const, amount: 1000 },
        { day: 100, kind: 'withdrawal' as const, amount: 500 },
      ],
      horizonDay: 400,
      annualRate: 0.1,
      regime: regressive,
    }
    const a = v(simulateInvestment({ ...input, timing: 'redemption' }))
    const b = v(simulateInvestment({ ...input, timing: 'maturity' }))
    expect(a.tax).toBeCloseTo(b.tax, 10)
    expect(b.netIrrAnnual!).toBeGreaterThan(a.netIrrAnnual!)
  })
  it('resgate maior que o saldo gera erro', () => {
    const r = simulateInvestment({
      events: [
        { day: 0, kind: 'deposit', amount: 100 },
        { day: 10, kind: 'withdrawal', amount: 500 },
      ],
      horizonDay: 30,
      annualRate: 0.1,
      regime: { kind: 'none' },
      timing: 'redemption',
    })
    expect(r.ok).toBe(false)
  })
  it('rendimento negativo não gera imposto', () => {
    const r = v(
      simulateInvestment({
        events: [{ day: 0, kind: 'deposit', amount: 1000 }],
        horizonDay: 365,
        annualRate: -0.05,
        regime: { kind: 'flat', rate: 0.15 },
        timing: 'redemption',
      }),
    )
    expect(r.tax).toBe(0)
    expect(r.grossGain).toBeCloseTo(-50, 8)
  })
})

describe('Ferramentas', () => {
  it('juros simples', () => {
    const r = v(simpleInterest(1000, 0.02, 6))
    expect(r.interest).toBeCloseTo(120, 10)
    expect(r.amount).toBeCloseTo(1120, 10)
    expect(r.equivalentCompound!).toBeCloseTo(Math.pow(1.12, 1 / 6) - 1, 12)
  })
  it('desconto comercial e custo efetivo', () => {
    const r = v(discountReceivable({ nominal: 10000, days: 60, monthlyRate: 0.02, method: 'commercial' }))
    expect(r.presentValue).toBeCloseTo(9600, 10)
    expect(r.effectiveMonthly).toBeCloseTo(Math.sqrt(10000 / 9600) - 1, 12)
  })
  it('desconto racional composto: custo efetivo = taxa informada', () => {
    const r = v(discountReceivable({ nominal: 10000, days: 90, monthlyRate: 0.015, method: 'compound' }))
    expect(r.effectiveMonthly).toBeCloseTo(0.015, 12)
  })
  it('desconto comercial inviável é rejeitado', () => {
    expect(discountReceivable({ nominal: 1000, days: 1800, monthlyRate: 0.02, method: 'commercial' }).ok).toBe(false)
  })
  const plan = { down: 0, count: 10, installment: 100, grace: 0, timing: 'end' as const }
  it('valor à vista equivalente de 10× R$ 100 a 1% a.m.', () => {
    expect(v(planPresentValue(plan, 0.01))).toBeCloseTo(947.1305, 3)
  })
  it('carência desloca a primeira parcela', () => {
    expect(v(planPresentValue({ ...plan, grace: 2 }, 0.01))).toBeCloseTo(947.1305 / 1.01 ** 2, 3)
  })
  it('desconto mínimo para pagar à vista', () => {
    expect(v(minimumCashDiscount(plan, 0.01))).toBeCloseTo(1 - 0.9471305, 6)
  })
  it('taxa implícita do parcelamento', () => {
    const i = v(implicitRate(900, plan))
    expect(v(planPresentValue(plan, i))).toBeCloseTo(900, 8)
    expect(v(implicitRate(1000, plan))).toBe(0)
  })
  it('perpetuidade constante e com crescimento', () => {
    expect(v(perpetuity({ payment: 100, rate: 0.01 }))).toBeCloseTo(10000, 8)
    expect(v(perpetuity({ payment: 100, rate: 0.1, growth: 0.02 }))).toBeCloseTo(1250, 8)
    expect(v(perpetuity({ payment: 100, rate: 0.1, immediate: true }))).toBeCloseTo(1100, 8)
    expect(perpetuity({ payment: 100, rate: 0.02, growth: 0.02 }).ok).toBe(false)
    expect(perpetuity({ payment: 100, rate: 0 }).ok).toBe(false)
  })
})

describe('Gerador de sequências e datas', () => {
  it('60 parcelas de 2.000 reajustadas anualmente + reforços de 20.000 a cada 12 meses', () => {
    const rows = generateSequence({
      start: 1,
      count: 60,
      step: 1,
      amount: -2000,
      adjustRate: 0.05,
      adjustEvery: 12,
      balloon: { amount: -20000, every: 12, start: 12 },
    })
    const parcels = rows.filter((r) => r.description.startsWith('Parcela'))
    const balloons = rows.filter((r) => r.description.startsWith('Reforço'))
    expect(parcels).toHaveLength(60)
    expect(balloons.map((b) => b.period)).toEqual([12, 24, 36, 48, 60])
    expect(parcels[11].amount).toBeCloseTo(-2000, 10)
    expect(parcels[12].amount).toBeCloseTo(-2100, 10)
    expect(parcels[59].amount).toBeCloseTo(-2000 * 1.05 ** 4, 8)
  })
  it('crescimento composto por parcela e entrada', () => {
    const rows = generateSequence({ start: 1, count: 3, step: 1, amount: 100, growthRate: 0.1, down: 50 })
    expect(rows.map((r) => r.amount)).toEqual([50, 100, 110.00000000000001, 121.00000000000003].map((x) => expect.closeTo(x, 9)))
  })
  it('datas: soma de meses ajusta fim de mês e conta dias corretamente', () => {
    expect(addMonths('2025-01-31', 1)).toBe('2025-02-28')
    expect(addMonths('2024-01-31', 1)).toBe('2024-02-29')
    expect(addMonths('2025-11-15', 3)).toBe('2026-02-15')
    expect(daysBetween('2024-01-01', '2025-01-01')).toBe(366)
  })
})

describe('Comparador de cenários', () => {
  it('à vista com desconto × parcelado sem juros, à taxa de referência', () => {
    const cash = { id: 'a', name: 'À vista', flows: [{ time: 0, amount: -950 }] }
    const inst = { id: 'b', name: '10×', flows: Array.from({ length: 10 }, (_, k) => ({ time: k + 1, amount: -100 })) }
    const c = compareScenarios([cash, inst], 0.01)
    // VP do parcelado = −947,13 > −950 → parcelado é melhor a 1% a.m.
    expect(c.bestId).toBe('b')
    expect(c.sameHorizon).toBe(false)
    expect(c.notes.join(' ')).toMatch(/prazos diferentes/)
    const a = c.metrics.find((m) => m.id === 'a')!
    expect(a.diffToBest).toBeCloseTo(-950 + 947.1305, 3)
  })
  it('empate técnico não declara vencedor', () => {
    const s = { id: 'a', name: 'A', flows: [{ time: 0, amount: -100 }] }
    const c = compareScenarios([s, { ...s, id: 'b' }], 0.01)
    expect(c.bestId).toBeNull()
    expect(c.tie).toBe(true)
  })
})
