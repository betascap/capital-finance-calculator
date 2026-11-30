/**
 * Conversão de taxas: efetivas entre periodicidades, nominal ↔ efetiva,
 * bases de dias (252 úteis, 360 comercial, 365 corridos) e equação de Fisher.
 * Todas as taxas são números decimais (1% = 0,01).
 */
import { fail, ok, type Result } from './types'

export type PeriodUnit = 'day' | 'month' | 'quarter' | 'semester' | 'year'
export type DayBase = 252 | 360 | 365

export const UNIT_LABEL: Record<PeriodUnit, string> = {
  day: 'dia',
  month: 'mês',
  quarter: 'trimestre',
  semester: 'semestre',
  year: 'ano',
}

export const UNIT_ADJ: Record<PeriodUnit, string> = {
  day: 'diária',
  month: 'mensal',
  quarter: 'trimestral',
  semester: 'semestral',
  year: 'anual',
}

export const UNIT_SUFFIX: Record<PeriodUnit, string> = {
  day: 'a.d.',
  month: 'a.m.',
  quarter: 'a.t.',
  semester: 'a.s.',
  year: 'a.a.',
}

/** Quantos períodos da unidade cabem em um ano. */
export function periodsPerYear(unit: PeriodUnit, dayBase: DayBase = 365): number {
  switch (unit) {
    case 'day':
      return dayBase
    case 'month':
      return 12
    case 'quarter':
      return 4
    case 'semester':
      return 2
    case 'year':
      return 1
  }
}

/** Duração da unidade em meses (para unidades não diárias). */
export const UNIT_MONTHS: Record<Exclude<PeriodUnit, 'day'>, number> = {
  month: 1,
  quarter: 3,
  semester: 6,
  year: 12,
}

/** Converte uma taxa efetiva de uma periodicidade para outra: (1+i)^(p_from/p_to) − 1. */
export function convertEffective(rate: number, from: PeriodUnit, to: PeriodUnit, dayBase: DayBase = 365): number {
  if (rate <= -1) return NaN
  if (from === to) return rate
  const ratio = periodsPerYear(from, dayBase) / periodsPerYear(to, dayBase)
  return Math.expm1(ratio * Math.log1p(rate))
}

/**
 * Taxa nominal (expressa por `nominalUnit`, capitalizada a cada `capUnit`)
 * → taxa efetiva por `capUnit`. Ex.: 12% a.a. capitalizada mensalmente → 1% a.m.
 */
export function nominalToPeriodic(
  nominal: number,
  nominalUnit: PeriodUnit,
  capUnit: PeriodUnit,
  dayBase: DayBase = 365,
): number {
  return (nominal * periodsPerYear(nominalUnit, dayBase)) / periodsPerYear(capUnit, dayBase)
}

export interface RateSpec {
  /** Valor decimal da taxa (0,01 = 1%). */
  value: number
  /** Periodicidade em que a taxa está expressa. */
  unit: PeriodUnit
  /** Efetiva ou nominal. */
  kind: 'effective' | 'nominal'
  /** Período de capitalização (apenas para taxas nominais). */
  capitalization?: PeriodUnit
}

/** Converte qualquer especificação de taxa para taxa efetiva em `target`. */
export function toEffective(spec: RateSpec, target: PeriodUnit, dayBase: DayBase = 365): number {
  if (spec.kind === 'nominal') {
    const cap = spec.capitalization ?? 'month'
    const periodic = nominalToPeriodic(spec.value, spec.unit, cap, dayBase)
    return convertEffective(periodic, cap, target, dayBase)
  }
  return convertEffective(spec.value, spec.unit, target, dayBase)
}

/** Operação inversa de `toEffective`: dada a efetiva em `from`, exprime no formato de `spec`. */
export function fromEffective(
  effective: number,
  from: PeriodUnit,
  spec: Omit<RateSpec, 'value'>,
  dayBase: DayBase = 365,
): number {
  if (spec.kind === 'nominal') {
    const cap = spec.capitalization ?? 'month'
    const periodic = convertEffective(effective, from, cap, dayBase)
    return (periodic * periodsPerYear(cap, dayBase)) / periodsPerYear(spec.unit, dayBase)
  }
  return convertEffective(effective, from, spec.unit, dayBase)
}

/** Equação de Fisher: (1 + nominal) / (1 + inflação) − 1. */
export function fisherReal(nominal: number, inflation: number): Result<number> {
  if (inflation <= -1) return fail('A inflação precisa ser maior que −100%.')
  if (nominal <= -1) return fail('A taxa nominal precisa ser maior que −100%.')
  return ok((1 + nominal) / (1 + inflation) - 1)
}

/** Inversa de Fisher: nominal necessária para obter uma taxa real. */
export function fisherNominal(real: number, inflation: number): number {
  return (1 + real) * (1 + inflation) - 1
}
