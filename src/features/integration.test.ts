/**
 * Integração: as funções de cálculo usadas pelas telas produzem resultados
 * equivalentes quando recebem as mesmas premissas.
 */
import { describe, expect, it } from 'vitest'
import { convertEffective, fv, simulateInvestment } from '../lib/finance'
import { computeCashflow, type CfRow, type CfState } from './cashflow/compute'
import { computeTvm, initialTvm, tvmFlows } from './tvm/TvmPage'

let seq = 0
const row = (period: number, p: Partial<CfRow>): CfRow => ({
  id: String(seq++),
  period,
  date: '',
  description: '',
  inflow: null,
  outflow: null,
  rate: null,
  ...p,
})

describe('Calculadora TVM × fluxo de caixa personalizado', () => {
  const tvm = { ...initialTvm(), target: 'fv' as const, pv: 10000, pvDir: -1 as const, pmt: 1000, pmtDir: -1 as const, nper: 120, rate: 0.9 }

  it('o FV da TVM zera o VPL do fluxo equivalente e a TIR reproduz a taxa', () => {
    const { res } = computeTvm(tvm)
    if (!res.ok) throw new Error(res.error)
    const FV = res.value.values.fv
    const rows = [row(0, { outflow: 10000 }), ...Array.from({ length: 120 }, (_, k) => row(k + 1, { outflow: 1000 }))]
    rows[120].inflow = FV
    const cf: CfState = { historyId: null, mode: 'period', periodUnit: 'month', rateUnit: 'month', baseRate: 0.9, correction: null, rows }
    const c = computeCashflow(cf)
    expect(c.npv?.ok && c.npv.value.npv).toBeCloseTo(0, 6)
    expect(c.irrPerPeriod).toBeCloseTo(0.009, 12)
  })

  it('taxa anual efetiva com pagamentos mensais: mesmos resultados nas duas telas', () => {
    const t = { ...tvm, target: 'pv' as const, pv: null, fv: 0, rate: 12, rateUnit: 'year' as const }
    const { res } = computeTvm(t)
    if (!res.ok) throw new Error(res.error)
    const rows = Array.from({ length: 120 }, (_, k) => row(k + 1, { outflow: 1000 }))
    const cf: CfState = { historyId: null, mode: 'period', periodUnit: 'month', rateUnit: 'year', baseRate: 12, correction: null, rows }
    const c = computeCashflow(cf)
    // PV da TVM (entrada) = −VPL das saídas
    expect(res.value.values.pv).toBeCloseTo(-(c.npv?.ok ? c.npv.value.npv : NaN), 6)
  })

  it('pagamentos no início (BEGIN) equivalem a fluxos deslocados um período', () => {
    const t = { ...tvm, timing: 'begin' as const }
    const { res } = computeTvm(t)
    if (!res.ok) throw new Error(res.error)
    const flows = tvmFlows(res.value.values, t)
    expect(flows.filter((f) => f.amount === -1000).map((f) => f.time)[0]).toBe(0)
    const rows = flows.map((f) => row(f.time, f.amount > 0 ? { inflow: f.amount } : { outflow: -f.amount }))
    const c = computeCashflow({ historyId: null, mode: 'period', periodUnit: 'month', rateUnit: 'month', baseRate: 0.9, correction: null, rows })
    expect(c.npv?.ok && c.npv.value.npv).toBeCloseTo(0, 6)
  })

  it('modo datas: mesmo fluxo em datas mensais tem XIRR anual coerente', () => {
    const rows: CfRow[] = [
      { ...row(0, {}), period: null, date: '2025-01-01', outflow: 1000 },
      { ...row(0, {}), period: null, date: '2026-01-01', inflow: 1100 },
    ]
    const c = computeCashflow({ historyId: null, mode: 'date', periodUnit: 'month', rateUnit: 'year', baseRate: 10, correction: null, rows })
    expect(c.irrAnnual).toBeCloseTo(0.1, 10)
    expect(c.npv?.ok && c.npv.value.npv).toBeCloseTo(0, 8)
    expect(c.xnpv).toBeCloseTo(0, 8)
  })

  it('correção monetária corrige cada fluxo pelo prazo até ele', () => {
    const rows = [row(0, { outflow: 1000 }), row(12, { inflow: 1000 })]
    const c = computeCashflow({ historyId: null, mode: 'period', periodUnit: 'month', rateUnit: 'year', baseRate: 0, correction: 5, rows })
    expect(c.sorted[1].amount).toBeCloseTo(1050, 10)
  })
})

describe('Tributação × TVM sem impostos', () => {
  it('com regime "sem tributação", a simulação por lotes reproduz o FV da TVM', () => {
    const i = 0.009
    const n = 120
    const events = [
      { day: 0, kind: 'deposit' as const, amount: 10000 },
      ...Array.from({ length: n }, (_, k) => ({ day: ((k + 1) * 365) / 12, kind: 'deposit' as const, amount: 1000 })),
    ]
    const r = simulateInvestment({
      events,
      horizonDay: (n * 365) / 12,
      annualRate: convertEffective(i, 'month', 'year'),
      regime: { kind: 'none' },
      timing: 'redemption',
    })
    if (!r.ok) throw new Error(r.error)
    const f = fv(i, n, -1000, -10000)
    if (!f.ok) throw new Error(f.error)
    expect(r.value.finalGross).toBeCloseTo(f.value, 6)
    expect(r.value.tax).toBe(0)
  })
})
