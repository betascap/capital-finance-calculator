/**
 * Comparação de alternativas na mesma data-base, mesma moeda e mesma taxa de referência.
 * Todos os cenários são fluxos mensais com sinal do ponto de vista do usuário
 * (entrada +, saída −). Com sinais assim, a melhor alternativa é sempre a de
 * maior VP — tanto para minimizar custos (VP menos negativo) quanto para
 * maximizar recebimentos.
 */
import { irr, npv, type TimedFlow } from './cashflow'
import { growth } from './types'

export interface ScenarioInput {
  id: string
  name: string
  /** Tempo em meses a partir da data-base. */
  flows: TimedFlow[]
  /** Informações adicionais conhecidas (juros, impostos) vindas do cálculo de origem. */
  interest?: number | null
  taxes?: number | null
}

export interface ScenarioMetrics {
  id: string
  name: string
  nominal: number
  totalIn: number
  totalOut: number
  pv: number
  /** Valor no horizonte comum (último mês entre todos os cenários). */
  fvCommon: number
  irrMonthly: number | null
  irrMultiple: boolean
  horizon: number
  interest: number | null
  taxes: number | null
  /** Diferença de VP para o melhor cenário (≤ 0). */
  diffToBest: number
  diffToBestPct: number | null
  rank: number
}

export interface Comparison {
  metrics: ScenarioMetrics[]
  commonHorizon: number
  sameHorizon: boolean
  bestId: string | null
  /** Empate técnico: diferença de VP menor que 0,01% e menor que um centavo por mil. */
  tie: boolean
  notes: string[]
}

export function compareScenarios(scenarios: ScenarioInput[], monthlyRate: number): Comparison {
  const valid = scenarios.filter((s) => s.flows.length > 0)
  const horizons = valid.map((s) => Math.max(0, ...s.flows.map((f) => f.time)))
  const commonHorizon = Math.max(0, ...horizons)
  const sameHorizon = horizons.every((h) => Math.abs(h - horizons[0]) < 1e-9)
  const base = valid.map((s, i) => {
    const pv = npv(s.flows, monthlyRate)
    const totalIn = s.flows.filter((f) => f.amount > 0).reduce((a, f) => a + f.amount, 0)
    const totalOut = -s.flows.filter((f) => f.amount < 0).reduce((a, f) => a + f.amount, 0)
    const r = irr(s.flows)
    return {
      id: s.id,
      name: s.name,
      nominal: totalIn - totalOut,
      totalIn,
      totalOut,
      pv,
      fvCommon: pv * growth(monthlyRate, commonHorizon),
      irrMonthly: r.ok ? r.value.irr : null,
      irrMultiple: r.ok ? r.value.roots.length > 1 : false,
      horizon: horizons[i],
      interest: s.interest ?? null,
      taxes: s.taxes ?? null,
    }
  })
  const bestPv = Math.max(...base.map((b) => b.pv))
  const sorted = [...base].sort((a, b) => b.pv - a.pv)
  const metrics: ScenarioMetrics[] = base.map((b) => ({
    ...b,
    diffToBest: b.pv - bestPv,
    diffToBestPct: bestPv !== 0 ? (b.pv - bestPv) / Math.abs(bestPv) : null,
    rank: sorted.findIndex((x) => x.id === b.id) + 1,
  }))
  const notes: string[] = []
  const tie = sorted.length > 1 && Math.abs(sorted[0].pv - sorted[1].pv) <= Math.max(0.01, 1e-4 * Math.abs(sorted[0].pv))
  if (!sameHorizon && valid.length > 1) {
    notes.push(
      `Os cenários têm prazos diferentes (${horizons.map((h) => `${round(h)} m`).join(' × ')}). A ordenação usa o valor presente à taxa de referência e pressupõe que o dinheiro pode ser aplicado ou captado a essa taxa durante todo o período. TIR e valor final não são comparáveis diretamente entre prazos diferentes.`,
    )
  }
  if (metrics.some((m) => m.irrMultiple)) notes.push('Algum cenário tem múltiplas TIRs; use o VP como critério.')
  return { metrics, commonHorizon, sameHorizon, bestId: valid.length > 1 && !tie ? sorted[0].id : null, tie, notes }
}

function round(x: number) {
  return Math.round(x * 100) / 100
}
