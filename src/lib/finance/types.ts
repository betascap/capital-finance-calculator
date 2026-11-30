/**
 * Tipos e utilitários compartilhados pelo motor financeiro.
 * Nada aqui depende de React ou do navegador.
 */

export type Result<T> =
  | { ok: true; value: T; warnings: string[] }
  | { ok: false; error: string }

export function ok<T>(value: T, warnings: string[] = []): Result<T> {
  return { ok: true, value, warnings }
}

export function fail<T = never>(error: string): Result<T> {
  return { ok: false, error }
}

export function isNum(x: unknown): x is number {
  return typeof x === 'number' && Number.isFinite(x)
}

/** (1 + r)^n de forma numericamente estável. */
export function growth(r: number, n: number): number {
  return Math.exp(n * Math.log1p(r))
}

/** ((1 + r)^n − 1) / r, com limite n quando r → 0. */
export function fvAnnuityFactor(r: number, n: number): number {
  if (r === 0) return n
  return Math.expm1(n * Math.log1p(r)) / r
}

/** (1 − (1 + r)^−n) / r, com limite n quando r → 0. */
export function pvAnnuityFactor(r: number, n: number): number {
  if (r === 0) return n
  return -Math.expm1(-n * Math.log1p(r)) / r
}

export function round2(x: number): number {
  // Arredondamento comercial (meio para cima, simétrico) ao centavo.
  const s = Math.sign(x)
  return (s * Math.round(Math.abs(x) * 100 + 1e-9)) / 100
}
