/**
 * Formatação e leitura de números no padrão brasileiro.
 * Arredondamento só na apresentação — o motor trabalha com precisão total.
 */

const nfCache = new Map<string, Intl.NumberFormat>()
function nf(min: number, max: number, style: 'decimal' | 'currency' = 'decimal'): Intl.NumberFormat {
  const key = `${min}|${max}|${style}`
  let f = nfCache.get(key)
  if (!f) {
    f = new Intl.NumberFormat('pt-BR', {
      minimumFractionDigits: min,
      maximumFractionDigits: max,
      ...(style === 'currency' ? { style: 'currency', currency: 'BRL' } : {}),
    })
    nfCache.set(key, f)
  }
  return f
}

const MINUS = '−'
const NBSP = new RegExp(String.fromCharCode(160), 'g')

function clean(x: number, decimals: number): number {
  // Evita "−0,00".
  const r = Number(x.toFixed(Math.min(20, decimals)))
  return Object.is(r, -0) || r === 0 ? 0 : x
}

export function fmtMoney(x: number | null | undefined, decimals = 2): string {
  if (x === null || x === undefined || !Number.isFinite(x)) return '—'
  const v = clean(x, decimals)
  const s = nf(decimals, decimals, 'currency').format(Math.abs(v)).replace(NBSP, ' ')
  return v < 0 ? `${MINUS}${s}` : s
}

export function fmtNumber(x: number | null | undefined, decimals = 2, minDecimals = decimals): string {
  if (x === null || x === undefined || !Number.isFinite(x)) return '—'
  const v = clean(x, decimals)
  const s = nf(Math.min(minDecimals, decimals), decimals).format(Math.abs(v))
  return v < 0 ? `${MINUS}${s}` : s
}

/** Taxa decimal → "1,2345%". */
export function fmtPct(x: number | null | undefined, decimals = 4, minDecimals = 2): string {
  if (x === null || x === undefined || !Number.isFinite(x)) return '—'
  return `${fmtNumber(x * 100, decimals, minDecimals)}%`
}

/** Número para edição em campo: sem separador de milhar, vírgula decimal, sem zeros inúteis. */
export function toEditable(x: number | null | undefined): string {
  if (x === null || x === undefined || !Number.isFinite(x)) return ''
  const s = Number(x.toPrecision(15)).toString()
  if (/e/i.test(s)) return x.toFixed(10).replace(/\.?0+$/, '').replace('.', ',')
  return s.replace('.', ',')
}

/** Número para exibição em campo fora de foco: "1.234,5". */
export function toDisplay(x: number | null | undefined, maxDecimals = 8): string {
  if (x === null || x === undefined || !Number.isFinite(x)) return ''
  const s = nf(0, maxDecimals).format(Math.abs(x))
  return x < 0 ? `-${s}` : s
}

/**
 * Lê um número digitado em formato brasileiro (ou internacional simples).
 * "1.234,56" → 1234.56 ; "1234,5" → 1234.5 ; "1.5" → 1.5 ; "1.500" → 1500.
 */
export function parseLocaleNumber(raw: string): number | null {
  let s = raw.trim().replace(/\s|R\$|%/g, '').replace(/[−–]/g, '-')
  if (s === '' || s === '-' || s === ',' || s === '.') return null
  const neg = s.startsWith('-')
  if (neg || s.startsWith('+')) s = s.slice(1)
  if (s.includes(',')) {
    s = s.replace(/\./g, '').replace(',', '.')
  } else {
    const dots = (s.match(/\./g) ?? []).length
    if (dots > 1 || /^\d{1,3}\.\d{3}$/.test(s)) s = s.replace(/\./g, '')
  }
  if (!/^\d*\.?\d*(e[+-]?\d+)?$/i.test(s)) return null
  const n = Number(s)
  if (!Number.isFinite(n)) return null
  return neg ? -n : n
}

/**
 * Avalia expressões aritméticas simples digitadas nos campos
 * (ex.: "2.500*12", "100000 - 20%"? não; apenas + − × ÷ e parênteses).
 */
export function evaluateExpression(raw: string): number | null {
  const src = raw.replace(/[−–]/g, '-').replace(/[×x]/gi, '*').replace(/÷/g, '/').trim()
  if (!/[+\-*/()]/.test(src.replace(/^-/, ''))) return parseLocaleNumber(src)
  const tokens: string[] = []
  const re = /\s*([0-9.,]+|[+\-*/()])\s*/y
  let m: RegExpExecArray | null
  let idx = 0
  while (idx < src.length) {
    re.lastIndex = idx
    m = re.exec(src)
    if (!m) return null
    tokens.push(m[1])
    idx = re.lastIndex
  }
  let p = 0
  const peek = () => tokens[p]
  const take = () => tokens[p++]
  const primary = (): number | null => {
    const t = take()
    if (t === undefined) return null
    if (t === '(') {
      const v = expr()
      if (take() !== ')') return null
      return v
    }
    if (t === '-') {
      const v = primary()
      return v === null ? null : -v
    }
    if (t === '+') return primary()
    return parseLocaleNumber(t)
  }
  const term = (): number | null => {
    let v = primary()
    while (v !== null && (peek() === '*' || peek() === '/')) {
      const op = take()
      const r = primary()
      if (r === null) return null
      v = op === '*' ? v * r : v / r
    }
    return v
  }
  const expr = (): number | null => {
    let v = term()
    while (v !== null && (peek() === '+' || peek() === '-')) {
      const op = take()
      const r = term()
      if (r === null) return null
      v = op === '+' ? v + r : v - r
    }
    return v
  }
  const v = expr()
  if (p !== tokens.length || v === null || !Number.isFinite(v)) return null
  return v
}

export function fmtDate(iso: string): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(iso)) return iso
  const [y, m, d] = iso.split('-')
  return `${d}/${m}/${y}`
}

/** "31/12/2025" ou "2025-12-31" → ISO; null se inválida. */
export function parseDate(raw: string): string | null {
  const s = raw.trim()
  let y: number, m: number, d: number
  let mt = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{2,4})$/.exec(s)
  if (mt) {
    d = +mt[1]
    m = +mt[2]
    y = +mt[3]
    if (y < 100) y += 2000
  } else if ((mt = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(s))) {
    y = +mt[1]
    m = +mt[2]
    d = +mt[3]
  } else return null
  const dt = new Date(Date.UTC(y, m - 1, d))
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== m - 1 || dt.getUTCDate() !== d) return null
  return `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`
}

export function fmtDateTime(ts: number): string {
  return new Intl.DateTimeFormat('pt-BR', { dateStyle: 'short', timeStyle: 'short' }).format(ts)
}

export function plural(n: number, one: string, many: string): string {
  return `${fmtNumber(n, 2, 0)} ${Math.abs(n) === 1 ? one : many}`
}

/** "37 meses" → "3 anos e 1 mês". */
export function monthsToText(months: number): string {
  if (!Number.isFinite(months)) return '—'
  const m = Math.round(months * 100) / 100
  if (m < 12) return plural(m, 'mês', 'meses')
  const y = Math.floor(m / 12)
  const r = Math.round((m - y * 12) * 100) / 100
  return r ? `${plural(y, 'ano', 'anos')} e ${plural(r, 'mês', 'meses')}` : plural(y, 'ano', 'anos')
}
