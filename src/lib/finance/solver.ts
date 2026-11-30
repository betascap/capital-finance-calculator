/**
 * Algoritmos numéricos: método de Brent e varredura de raízes.
 * Usados por RATE, TIR, XIRR e taxas implícitas.
 */

export interface BrentResult {
  root: number
  iterations: number
}

/**
 * Método de Brent (bissecção + secante + interpolação quadrática inversa).
 * Exige f(a) e f(b) com sinais opostos. Converge sempre que há troca de sinal.
 */
export function brent(
  f: (x: number) => number,
  a: number,
  b: number,
  tol = 1e-14,
  maxIter = 300,
): BrentResult | null {
  let fa = f(a)
  let fb = f(b)
  if (!Number.isFinite(fa) || !Number.isFinite(fb)) return null
  if (fa === 0) return { root: a, iterations: 0 }
  if (fb === 0) return { root: b, iterations: 0 }
  if (fa * fb > 0) return null

  let c = a
  let fc = fa
  let d = b - a
  let e = d

  for (let i = 1; i <= maxIter; i++) {
    if (fb * fc > 0) {
      c = a
      fc = fa
      d = b - a
      e = d
    }
    if (Math.abs(fc) < Math.abs(fb)) {
      a = b
      b = c
      c = a
      fa = fb
      fb = fc
      fc = fa
    }
    const tol1 = 2 * Number.EPSILON * Math.abs(b) + 0.5 * tol
    const xm = 0.5 * (c - b)
    if (Math.abs(xm) <= tol1 || fb === 0) return { root: b, iterations: i }

    if (Math.abs(e) >= tol1 && Math.abs(fa) > Math.abs(fb)) {
      const s = fb / fa
      let p: number
      let q: number
      if (a === c) {
        p = 2 * xm * s
        q = 1 - s
      } else {
        const qq = fa / fc
        const r = fb / fc
        p = s * (2 * xm * qq * (qq - r) - (b - a) * (r - 1))
        q = (qq - 1) * (r - 1) * (s - 1)
      }
      if (p > 0) q = -q
      p = Math.abs(p)
      const min1 = 3 * xm * q - Math.abs(tol1 * q)
      const min2 = Math.abs(e * q)
      if (2 * p < Math.min(min1, min2)) {
        e = d
        d = p / q
      } else {
        d = xm
        e = d
      }
    } else {
      d = xm
      e = d
    }
    a = b
    fa = fb
    b += Math.abs(d) > tol1 ? d : xm > 0 ? tol1 : -tol1
    fb = f(b)
    if (!Number.isFinite(fb)) return null
  }
  return { root: b, iterations: maxIter }
}

/**
 * Procura todas as raízes de f em uma grade ordenada de pontos, refinando
 * cada troca de sinal com Brent. Raízes tangentes (sem troca de sinal)
 * podem não ser detectadas — limitação inerente e documentada.
 */
export function scanRoots(f: (x: number) => number, grid: number[], tol = 1e-14): number[] {
  const roots: number[] = []
  let prevX = grid[0]
  let prevF = f(prevX)
  if (prevF === 0) roots.push(prevX)
  for (let i = 1; i < grid.length; i++) {
    const x = grid[i]
    const fx = f(x)
    if (!Number.isFinite(fx)) {
      prevX = x
      prevF = fx
      continue
    }
    if (fx === 0) {
      roots.push(x)
    } else if (Number.isFinite(prevF) && prevF !== 0 && prevF * fx < 0) {
      const r = brent(f, prevX, x, tol)
      if (r) roots.push(r.root)
    }
    prevX = x
    prevF = fx
  }
  // Remove duplicatas muito próximas.
  roots.sort((p, q) => p - q)
  const out: number[] = []
  for (const r of roots) {
    if (out.length === 0 || Math.abs(r - out[out.length - 1]) > 1e-10 * Math.max(1, Math.abs(r))) out.push(r)
  }
  return out
}

let cachedRateGrid: number[] | null = null

/**
 * Grade de busca de taxas em L = ln(1 + r).
 * Cobre r de −99,99% a 1.000.000% por período, com densidade extra
 * entre −50% e 100%, onde estão quase todas as taxas práticas.
 */
export function rateSearchGrid(): number[] {
  if (cachedRateGrid) return cachedRateGrid
  const pts: number[] = []
  const lo = Math.log(1e-4)
  const hi = Math.log(1e4 + 1)
  const n = 2400
  for (let i = 0; i <= n; i++) pts.push(lo + ((hi - lo) * i) / n)
  for (let r = -0.5; r <= 1.0000001; r += 0.0005) pts.push(Math.log1p(r))
  pts.sort((a, b) => a - b)
  const uniq: number[] = []
  for (const p of pts) if (uniq.length === 0 || p - uniq[uniq.length - 1] > 1e-12) uniq.push(p)
  cachedRateGrid = uniq
  return uniq
}

export const RATE_SEARCH_LABEL = 'de −99,99% a 1.000.000% por período'
