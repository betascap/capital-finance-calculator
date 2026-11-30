/**
 * Valor do dinheiro no tempo (TVM), com a mesma convenção do Excel / HP 12C:
 *
 *   PV·(1+i)^n + PMT·(1+i·k)·[(1+i)^n − 1]/i + FV = 0
 *
 * k = 0 para pagamentos no final do período (END) e 1 no início (BEGIN).
 * Convenção de sinais: dinheiro que sai do seu caixa é negativo; o que entra é positivo.
 */
import { RATE_SEARCH_LABEL, rateSearchGrid, scanRoots } from './solver'
import { fail, fvAnnuityFactor, growth, ok, pvAnnuityFactor, type Result } from './types'

export type Timing = 'end' | 'begin'
export type TvmVar = 'pv' | 'fv' | 'pmt' | 'nper' | 'rate'

export interface TvmValues {
  /** Taxa efetiva por período de pagamento (decimal). */
  rate: number
  nper: number
  pmt: number
  pv: number
  fv: number
}

const kOf = (t: Timing) => (t === 'begin' ? 1 : 0)

function checkRate(rate: number): string | null {
  if (!Number.isFinite(rate)) return 'Informe a taxa de juros.'
  if (rate <= -1) return 'A taxa precisa ser maior que −100% por período.'
  return null
}

function checkN(n: number): string | null {
  if (!Number.isFinite(n)) return 'Informe o número de períodos.'
  if (n < 0) return 'O número de períodos não pode ser negativo.'
  return null
}

/** Lado esquerdo da equação TVM (deve ser zero na solução). */
export function tvmEquation(v: TvmValues, timing: Timing): number {
  const { rate, nper, pmt, pv, fv } = v
  return pv * growth(rate, nper) + pmt * (1 + rate * kOf(timing)) * fvAnnuityFactor(rate, nper) + fv
}

/** Mesma equação dividida por (1+i)^n — forma de valor presente, estável para taxas altas. */
function tvmEquationPV(v: TvmValues, timing: Timing): number {
  const { rate, nper, pmt, pv, fv } = v
  return pv + pmt * (1 + rate * kOf(timing)) * pvAnnuityFactor(rate, nper) + fv * growth(rate, -nper)
}

const OVERFLOW = 'O resultado excede a capacidade numérica. Revise taxa e prazo.'

export function fv(rate: number, nper: number, pmt: number, pv: number, timing: Timing = 'end'): Result<number> {
  const e = checkRate(rate) ?? checkN(nper)
  if (e) return fail(e)
  const r = -(pv * growth(rate, nper) + pmt * (1 + rate * kOf(timing)) * fvAnnuityFactor(rate, nper))
  return Number.isFinite(r) ? ok(r + 0) : fail(OVERFLOW)
}

export function pv(rate: number, nper: number, pmt: number, fvv: number, timing: Timing = 'end'): Result<number> {
  const e = checkRate(rate) ?? checkN(nper)
  if (e) return fail(e)
  const r = -(fvv * growth(rate, -nper) + pmt * (1 + rate * kOf(timing)) * pvAnnuityFactor(rate, nper))
  return Number.isFinite(r) ? ok(r + 0) : fail(OVERFLOW)
}

export function pmt(rate: number, nper: number, pvv: number, fvv: number, timing: Timing = 'end'): Result<number> {
  const e = checkRate(rate) ?? checkN(nper)
  if (e) return fail(e)
  if (nper === 0) return fail('Com N = 0 não há pagamentos a calcular.')
  // Forma de valor presente: PMT = −(PV + FV·(1+i)^−n) / [(1+i·k)·a(n,i)]
  const denom = (1 + rate * kOf(timing)) * pvAnnuityFactor(rate, nper)
  if (denom === 0 || !Number.isFinite(denom)) return fail('Não existe pagamento que satisfaça essas condições.')
  const r = -(pvv + fvv * growth(rate, -nper)) / denom
  return Number.isFinite(r) ? ok(r + 0) : fail(OVERFLOW)
}

export function nper(rate: number, pmtv: number, pvv: number, fvv: number, timing: Timing = 'end'): Result<number> {
  const e = checkRate(rate)
  if (e) return fail(e)
  if (rate === 0) {
    if (pmtv === 0) return fail('Com taxa zero e sem pagamentos periódicos, o prazo é indeterminado.')
    const n = -(pvv + fvv) / pmtv
    if (n < 0) return fail('Não há prazo positivo que satisfaça essas condições. Verifique os sinais dos valores.')
    return ok(n + 0)
  }
  const a = (pmtv * (1 + rate * kOf(timing))) / rate
  const num = a - fvv
  const den = a + pvv
  if (den === 0 || num / den <= 0) {
    const coversInterest = Math.abs(pmtv) > Math.abs(pvv * rate)
    return fail(
      pmtv !== 0 && !coversInterest && pvv * pmtv < 0
        ? 'Sem solução: o pagamento periódico não cobre nem os juros do período, então o saldo nunca é quitado.'
        : 'Sem solução: com esses valores e sinais, o objetivo nunca é atingido.',
    )
  }
  const n = Math.log(num / den) / Math.log1p(rate)
  if (!Number.isFinite(n)) return fail('Sem solução numérica para o prazo.')
  if (n < 0) return fail('Sem solução com prazo positivo. Verifique os sinais (entradas positivas, saídas negativas).')
  return ok(n + 0)
}

export interface RateSolution {
  rate: number
  roots: number[]
}

/** Resolve a taxa por varredura + Brent. Informa se houver mais de uma solução. */
export function rate(
  nperv: number,
  pmtv: number,
  pvv: number,
  fvv: number,
  timing: Timing = 'end',
): Result<RateSolution> {
  if (!(nperv > 0)) return fail('O número de períodos precisa ser maior que zero.')
  const signs = [pvv, pmtv, fvv].filter((x) => x !== 0)
  if (!signs.some((x) => x > 0) || !signs.some((x) => x < 0)) {
    return fail('Para calcular a taxa é preciso haver entradas e saídas (valores com sinais opostos).')
  }
  const f = (L: number) => {
    const r = Math.expm1(L)
    const v = { rate: r, nper: nperv, pmt: pmtv, pv: pvv, fv: fvv }
    // As duas formas têm as mesmas raízes; usa a que não estoura numericamente.
    return L * nperv > 0 ? tvmEquationPV(v, timing) : tvmEquation(v, timing)
  }
  const roots = scanRoots(f, rateSearchGrid()).map((L) => Math.expm1(L))
  if (roots.length === 0) return fail(`Nenhuma taxa encontrada no intervalo pesquisado (${RATE_SEARCH_LABEL}).`)
  const warnings: string[] = []
  if (roots.length > 1) {
    warnings.push(`Há ${roots.length} taxas que satisfazem a equação. A exibida é a de menor valor absoluto.`)
  }
  const best = [...roots].sort((a, b) => Math.abs(a) - Math.abs(b))[0]
  return ok({ rate: best + 0, roots }, warnings)
}

export interface TvmSolveInput extends Partial<TvmValues> {
  timing: Timing
}

export interface TvmSolution {
  target: TvmVar
  values: TvmValues
  roots?: number[]
}

export const TVM_LABELS: Record<TvmVar, string> = {
  pv: 'o valor presente (PV)',
  fv: 'o valor futuro (FV)',
  pmt: 'o pagamento periódico (PMT)',
  nper: 'o número de períodos (N)',
  rate: 'a taxa de juros (i)',
}

/** Resolve a variável `target` a partir das outras quatro. */
export function solveTvm(target: TvmVar, input: TvmSolveInput): Result<TvmSolution> {
  const need = (['pv', 'fv', 'pmt', 'nper', 'rate'] as TvmVar[]).filter((v) => v !== target)
  for (const v of need) {
    const x = input[v]
    if (x === undefined || !Number.isFinite(x)) return fail(`Preencha ${TVM_LABELS[v]}.`)
  }
  const i = input as TvmValues & { timing: Timing }
  const t = input.timing
  let r: Result<number>
  let roots: number[] | undefined
  let warnings: string[] = []
  switch (target) {
    case 'fv':
      r = fv(i.rate, i.nper, i.pmt, i.pv, t)
      break
    case 'pv':
      r = pv(i.rate, i.nper, i.pmt, i.fv, t)
      break
    case 'pmt':
      r = pmt(i.rate, i.nper, i.pv, i.fv, t)
      break
    case 'nper':
      r = nper(i.rate, i.pmt, i.pv, i.fv, t)
      break
    case 'rate': {
      const s = rate(i.nper, i.pmt, i.pv, i.fv, t)
      if (!s.ok) return s
      roots = s.value.roots
      warnings = s.warnings
      r = ok(s.value.rate)
      break
    }
  }
  if (!r.ok) return r
  if (target === 'nper' && Math.abs(r.value - Math.round(r.value)) > 1e-9) {
    warnings.push(
      'O prazo calculado não é inteiro. Na prática, o último pagamento será parcial (residual) ou haverá um período a mais.',
    )
  }
  const values: TvmValues = {
    rate: i.rate,
    nper: i.nper,
    pmt: i.pmt,
    pv: i.pv,
    fv: i.fv,
    [target]: r.value,
  }
  return ok({ target, values, roots }, [...warnings, ...r.warnings])
}

export interface TvmSummary {
  /** Soma nominal de tudo que sai do caixa. */
  totalOut: number
  /** Soma nominal de tudo que entra no caixa. */
  totalIn: number
  /** totalIn − totalOut. Positivo: ganho; negativo: custo. */
  net: number
  /** net em relação ao lado "capital" (saídas se ganho, entradas se custo). */
  netPct: number | null
  /** Total dos pagamentos periódicos (|PMT|·N). */
  pmtTotal: number
}

/** Resumo nominal das entradas e saídas de uma solução TVM. */
export function summarizeTvm(v: TvmValues): TvmSummary {
  const flows = [v.pv, v.pmt * v.nper, v.fv]
  const totalOut = flows.filter((x) => x < 0).reduce((a, b) => a - b, 0)
  const totalIn = flows.filter((x) => x > 0).reduce((a, b) => a + b, 0)
  const net = totalIn - totalOut
  const base = net >= 0 ? totalOut : totalIn
  return { totalOut, totalIn, net, netPct: base > 0 ? net / base : null, pmtTotal: Math.abs(v.pmt * v.nper) }
}

/** Saldo após cada período (para gráficos de evolução). Índice 0 = início. */
export function tvmBalanceSeries(v: TvmValues, timing: Timing, maxPoints = 600): { t: number; balance: number; contributed: number }[] {
  const n = Math.max(0, Math.ceil(v.nper))
  const step = Math.max(1, Math.ceil(n / maxPoints))
  const out: { t: number; balance: number; contributed: number }[] = []
  for (let t = 0; t <= n; t += step) {
    const tt = Math.min(t, v.nper)
    // Saldo do ponto de vista da aplicação/dívida: −(PV·(1+i)^t + PMT·(1+i·k)·s(t))
    const bal = -(v.pv * growth(v.rate, tt) + v.pmt * (1 + v.rate * kOf(timing)) * fvAnnuityFactor(v.rate, tt))
    const paidCount = timing === 'begin' ? Math.min(Math.ceil(tt), Math.ceil(v.nper)) : Math.floor(tt)
    out.push({ t: tt, balance: bal, contributed: -(v.pv + v.pmt * paidCount) })
  }
  if (out.length && out[out.length - 1].t !== v.nper && Number.isFinite(v.nper)) {
    const tt = v.nper
    const bal = -(v.pv * growth(v.rate, tt) + v.pmt * (1 + v.rate * kOf(timing)) * fvAnnuityFactor(v.rate, tt))
    out.push({ t: tt, balance: bal, contributed: -(v.pv + v.pmt * Math.ceil(tt)) })
  }
  return out
}
