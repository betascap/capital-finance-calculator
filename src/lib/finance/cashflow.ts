/**
 * Fluxos de caixa: VPL com taxas variáveis, TIR (IRR), XIRR, XNPV,
 * payback simples/descontado e índice de lucratividade.
 *
 * Tempo: cada fluxo tem um instante `time` medido em "períodos da taxa"
 * (frações permitidas). A camada de interface converte períodos/datas
 * para essa escala antes de chamar o motor.
 */
import { RATE_SEARCH_LABEL, rateSearchGrid, scanRoots } from './solver'
import { fail, ok, type Result } from './types'

export interface TimedFlow {
  /** Instante do fluxo, na unidade de período da taxa (0 = data-base). */
  time: number
  /** Valor do fluxo: positivo = entrada, negativo = saída. */
  amount: number
  /**
   * Taxa efetiva (por período da taxa) que vale para o intervalo entre o
   * fluxo anterior e este. `null`/`undefined` = mantém a taxa vigente.
   */
  rate?: number | null
}

export interface DiscountedFlow {
  time: number
  amount: number
  /** Taxa efetivamente aplicada ao intervalo anterior a este fluxo. */
  rate: number
  /** Fator de desconto acumulado: Π (1 + r_j)^Δt_j até este fluxo. */
  factor: number
  pv: number
}

export interface NpvResult {
  flows: DiscountedFlow[]
  npv: number
  pvIn: number
  pvOut: number
  /** Valor equivalente na data do último fluxo, usando o mesmo caminho de taxas. */
  fvAtEnd: number
  endTime: number
  totalIn: number
  totalOut: number
  totalNet: number
}

function sortFlows<T extends { time: number }>(flows: T[]): T[] {
  return flows
    .map((f, i) => ({ f, i }))
    .sort((a, b) => a.f.time - b.f.time || a.i - b.i)
    .map((x) => x.f)
}

/**
 * VPL com taxas possivelmente diferentes a cada intervalo:
 *   VP_t = FC_t / Π_{j ≤ t} (1 + r_j)^{Δt_j}
 * Cada taxa vale para o intervalo ANTERIOR ao respectivo fluxo. Não se usa
 * taxa média nem a última taxa para todos os períodos.
 */
export function npvVariable(flowsIn: TimedFlow[], baseRate: number): Result<NpvResult> {
  if (flowsIn.length === 0) return fail('Adicione pelo menos um fluxo.')
  if (!Number.isFinite(baseRate)) return fail('Informe a taxa de desconto.')
  const flows = sortFlows(flowsIn)
  if (flows[0].time < 0) return fail('Os fluxos não podem estar antes da data-base.')
  let current = baseRate
  let factor = 1
  let prevTime = 0
  const out: DiscountedFlow[] = []
  for (const f of flows) {
    if (!Number.isFinite(f.amount) || !Number.isFinite(f.time)) return fail('Há valores inválidos na tabela.')
    if (f.rate !== null && f.rate !== undefined) {
      if (!Number.isFinite(f.rate)) return fail('Há uma taxa inválida na tabela.')
      current = f.rate
    }
    if (current <= -1) return fail('As taxas precisam ser maiores que −100% por período.')
    const dt = f.time - prevTime
    factor *= Math.exp(dt * Math.log1p(current))
    if (!Number.isFinite(factor) || factor === 0) return fail('O fator de desconto excede a capacidade numérica. Revise as taxas.')
    out.push({ time: f.time, amount: f.amount, rate: current, factor, pv: f.amount / factor })
    prevTime = f.time
  }
  const npv = out.reduce((s, x) => s + x.pv, 0)
  const pvIn = out.filter((x) => x.pv > 0).reduce((s, x) => s + x.pv, 0)
  const pvOut = -out.filter((x) => x.pv < 0).reduce((s, x) => s + x.pv, 0)
  const totalIn = flows.filter((x) => x.amount > 0).reduce((s, x) => s + x.amount, 0)
  const totalOut = -flows.filter((x) => x.amount < 0).reduce((s, x) => s + x.amount, 0)
  const last = out[out.length - 1]
  return ok({
    flows: out,
    npv,
    pvIn,
    pvOut,
    fvAtEnd: npv * last.factor,
    endTime: last.time,
    totalIn,
    totalOut,
    totalNet: totalIn - totalOut,
  })
}

/** VPL com taxa constante (sem caminho de taxas). */
export function npv(flows: TimedFlow[], rate: number): number {
  let s = 0
  const L = Math.log1p(rate)
  for (const f of flows) s += f.amount * Math.exp(-f.time * L)
  return s
}

/** Número de trocas de sinal na sequência ordenada (regra de Descartes). */
export function signChanges(flows: TimedFlow[]): number {
  let changes = 0
  let prev = 0
  for (const f of sortFlows(flows)) {
    if (f.amount === 0) continue
    const s = Math.sign(f.amount)
    if (prev !== 0 && s !== prev) changes++
    prev = s
  }
  return changes
}

export interface IrrResult {
  /** TIR principal (por período da escala de tempo). */
  irr: number
  /** Todas as TIRs encontradas no intervalo pesquisado. */
  roots: number[]
  signChanges: number
  /** Verdadeiro quando é possível afirmar unicidade (uma troca de sinal). */
  unique: boolean
}

/**
 * TIR por varredura em L = ln(1+r) + refinamento de Brent. A função é
 * reescalada (log-sum-exp) para não estourar com taxas extremas.
 */
export function irr(flowsIn: TimedFlow[]): Result<IrrResult> {
  const flows = flowsIn.filter((f) => f.amount !== 0)
  if (!flows.some((f) => f.amount > 0) || !flows.some((f) => f.amount < 0)) {
    return fail('A TIR exige pelo menos uma entrada e uma saída de caixa.')
  }
  const times = flows.map((f) => f.time)
  const amounts = flows.map((f) => f.amount)
  const f = (L: number) => {
    let m = -Infinity
    for (const t of times) m = Math.max(m, -t * L)
    let s = 0
    for (let i = 0; i < times.length; i++) s += amounts[i] * Math.exp(-times[i] * L - m)
    return s
  }
  const roots = scanRoots(f, rateSearchGrid()).map((L) => Math.expm1(L) + 0)
  const sc = signChanges(flows)
  if (roots.length === 0) {
    return fail(`O fluxo não tem TIR no intervalo pesquisado (${RATE_SEARCH_LABEL}).`)
  }
  const warnings: string[] = []
  if (roots.length > 1) {
    warnings.push(
      `Foram encontradas ${roots.length} TIRs. Com mais de uma troca de sinal no fluxo, a TIR deixa de ser um critério confiável; prefira o VPL.`,
    )
  } else if (sc > 1) {
    warnings.push(
      `O fluxo tem ${sc} trocas de sinal. Só uma TIR foi encontrada no intervalo pesquisado, mas a unicidade não é garantida.`,
    )
  }
  // Principal: a mais próxima de zero (critério estável e reprodutível).
  const main = [...roots].sort((a, b) => Math.abs(a) - Math.abs(b))[0]
  return ok({ irr: main, roots, signChanges: sc, unique: roots.length === 1 && sc === 1 }, warnings)
}

export interface DatedFlow {
  /** Data ISO (AAAA-MM-DD). */
  date: string
  amount: number
}

const MS_DAY = 86_400_000

export function dayNumber(iso: string): number {
  const [y, m, d] = iso.split('-').map(Number)
  return Math.round(Date.UTC(y, m - 1, d) / MS_DAY)
}

/** Converte fluxos datados em anos (dias/365) a partir da primeira data — convenção do Excel. */
function toYearFlows(flows: DatedFlow[]): TimedFlow[] {
  const d0 = Math.min(...flows.map((f) => dayNumber(f.date)))
  return flows.map((f) => ({ time: (dayNumber(f.date) - d0) / 365, amount: f.amount }))
}

/** XNPV do Excel: Σ FC / (1+r)^((d − d0)/365). */
export function xnpv(rate: number, flows: DatedFlow[]): Result<number> {
  if (flows.length === 0) return fail('Adicione pelo menos um fluxo.')
  if (rate <= -1) return fail('A taxa precisa ser maior que −100% a.a.')
  return ok(npv(toYearFlows(flows), rate))
}

/** XIRR do Excel (taxa anual efetiva, base 365 dias corridos). */
export function xirr(flows: DatedFlow[]): Result<IrrResult> {
  if (flows.some((f) => !/^\d{4}-\d{2}-\d{2}$/.test(f.date))) return fail('Há datas inválidas.')
  return irr(toYearFlows(flows))
}

export interface PaybackResult {
  /** Instante em que o acumulado deixa de ser negativo (null = não recupera). */
  time: number | null
  /** Instante interpolado linearmente dentro do intervalo (null = não recupera). */
  interpolated: number | null
  /** Verdadeiro se o acumulado volta a ficar negativo depois do payback. */
  relapses: boolean
  applicable: boolean
}

/** Payback sobre uma série (valores nominais ou descontados) já ordenada por tempo. */
export function payback(series: { time: number; value: number }[]): PaybackResult {
  const s = sortFlows(series.map((x) => ({ ...x }))).filter((x) => x.value !== 0)
  if (s.length === 0 || s[0].value > 0) return { time: null, interpolated: null, relapses: false, applicable: false }
  let cum = 0
  let prevTime = s[0].time
  let found: PaybackResult | null = null
  for (const x of s) {
    const before = cum
    cum += x.value
    if (!found && before < 0 && cum >= -1e-9) {
      // Interpolação linear assume o fluxo distribuído entre o fluxo anterior e este.
      const frac = x.value !== 0 ? -before / x.value : 1
      found = {
        time: x.time,
        interpolated: prevTime + frac * (x.time - prevTime),
        relapses: false,
        applicable: true,
      }
    } else if (found && cum < -1e-9) {
      found.relapses = true
    }
    prevTime = x.time
  }
  return found ?? { time: null, interpolated: null, relapses: false, applicable: true }
}

/** Índice de lucratividade: VP das entradas / VP das saídas. */
export function profitabilityIndex(pvIn: number, pvOut: number): number | null {
  return pvOut > 0 ? pvIn / pvOut : null
}
