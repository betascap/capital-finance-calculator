/**
 * Persistência local (localStorage). Nada sai do navegador.
 * Todas as funções aceitam um `KV` para permitir testes sem DOM.
 */

export interface KV {
  getItem(key: string): string | null
  setItem(key: string, value: string): void
  removeItem(key: string): void
}

export const PREFIX = 'capital:v1:'
export const KEYS = {
  prefs: `${PREFIX}prefs`,
  history: `${PREFIX}history`,
  drafts: `${PREFIX}drafts`,
} as const

export type ModuleKey = 'tvm' | 'invest' | 'cashflow' | 'financing' | 'compare' | 'tools'

export const MODULE_LABEL: Record<ModuleKey, string> = {
  tvm: 'Calculadora TVM',
  invest: 'Aportes e resgates',
  cashflow: 'Fluxo de caixa',
  financing: 'Financiamento',
  compare: 'Comparador',
  tools: 'Ferramentas',
}

export interface Prefs {
  theme: 'system' | 'light' | 'dark'
  moneyDecimals: number
  rateDecimals: number
}

export const DEFAULT_PREFS: Prefs = { theme: 'system', moneyDecimals: 2, rateDecimals: 4 }

/** Fluxo exportável para o comparador (tempo em meses a partir da data-base). */
export interface ExportFlow {
  time: number
  amount: number
}

export interface HistoryEntry {
  id: string
  module: ModuleKey
  title: string
  /** Resumo curto mostrado na lista (ex.: "FV = R$ 12.345,67"). */
  summary: string
  createdAt: number
  updatedAt: number
  favorite: boolean
  /** Estado completo do módulo para reabrir o cálculo. */
  state: unknown
  /** Fluxos para importação no comparador, quando aplicável. */
  flows?: ExportFlow[]
  interest?: number | null
  taxes?: number | null
  /** Verdadeiro quando o usuário renomeou o cálculo (o título automático não o sobrescreve). */
  titleEdited?: boolean
}

export const HISTORY_LIMIT = 300

function safeParse<T>(raw: string | null, fallback: T): T {
  if (!raw) return fallback
  try {
    return JSON.parse(raw) as T
  } catch {
    return fallback
  }
}

export function loadPrefs(kv: KV): Prefs {
  const p = safeParse<Partial<Prefs>>(kv.getItem(KEYS.prefs), {})
  const clampInt = (x: unknown, lo: number, hi: number, d: number) =>
    typeof x === 'number' && Number.isInteger(x) && x >= lo && x <= hi ? x : d
  return {
    theme: p.theme === 'light' || p.theme === 'dark' ? p.theme : 'system',
    moneyDecimals: clampInt(p.moneyDecimals, 0, 6, DEFAULT_PREFS.moneyDecimals),
    rateDecimals: clampInt(p.rateDecimals, 0, 8, DEFAULT_PREFS.rateDecimals),
  }
}

export function savePrefs(kv: KV, prefs: Prefs): void {
  kv.setItem(KEYS.prefs, JSON.stringify(prefs))
}

function isEntry(x: unknown): x is HistoryEntry {
  if (!x || typeof x !== 'object') return false
  const e = x as Record<string, unknown>
  return (
    typeof e.id === 'string' &&
    typeof e.module === 'string' &&
    e.module in MODULE_LABEL &&
    typeof e.title === 'string' &&
    typeof e.createdAt === 'number' &&
    typeof e.updatedAt === 'number'
  )
}

export function loadHistory(kv: KV): HistoryEntry[] {
  const arr = safeParse<unknown[]>(kv.getItem(KEYS.history), [])
  if (!Array.isArray(arr)) return []
  return arr.filter(isEntry).map((e) => ({ ...e, favorite: !!e.favorite, summary: e.summary ?? '' }))
}

/** Mantém favoritos sempre; descarta os não favoritos mais antigos acima do limite. */
export function pruneHistory(entries: HistoryEntry[], limit = HISTORY_LIMIT): HistoryEntry[] {
  const sorted = [...entries].sort((a, b) => b.updatedAt - a.updatedAt)
  let regular = 0
  return sorted.filter((e) => e.favorite || ++regular <= limit)
}

export function saveHistory(kv: KV, entries: HistoryEntry[]): void {
  kv.setItem(KEYS.history, JSON.stringify(pruneHistory(entries)))
}

export function upsertEntry(entries: HistoryEntry[], entry: HistoryEntry): HistoryEntry[] {
  const i = entries.findIndex((e) => e.id === entry.id)
  if (i < 0) return [entry, ...entries]
  const next = [...entries]
  const prev = entries[i]
  next[i] = {
    ...entry,
    favorite: prev.favorite,
    createdAt: prev.createdAt,
    title: prev.titleEdited ? prev.title : entry.title,
    titleEdited: prev.titleEdited,
  }
  return next
}

export function loadDrafts(kv: KV): Partial<Record<ModuleKey, unknown>> {
  const d = safeParse<Record<string, unknown>>(kv.getItem(KEYS.drafts), {})
  return d && typeof d === 'object' ? d : {}
}

export function saveDrafts(kv: KV, drafts: Partial<Record<ModuleKey, unknown>>): void {
  kv.setItem(KEYS.drafts, JSON.stringify(drafts))
}

export interface Backup {
  app: 'capital'
  version: 1
  exportedAt: string
  prefs: Prefs
  history: HistoryEntry[]
  drafts: Partial<Record<ModuleKey, unknown>>
}

export function createBackup(kv: KV): Backup {
  return {
    app: 'capital',
    version: 1,
    exportedAt: new Date().toISOString(),
    prefs: loadPrefs(kv),
    history: loadHistory(kv),
    drafts: loadDrafts(kv),
  }
}

export type RestoreResult = { ok: true; entries: number } | { ok: false; error: string }

/** Restaura um backup. `merge` mantém o histórico atual e acrescenta o do arquivo. */
export function restoreBackup(kv: KV, raw: string, merge = false): RestoreResult {
  let data: unknown
  try {
    data = JSON.parse(raw)
  } catch {
    return { ok: false, error: 'O arquivo não é um JSON válido.' }
  }
  const b = data as Partial<Backup>
  if (!b || b.app !== 'capital' || b.version !== 1 || !Array.isArray(b.history)) {
    return { ok: false, error: 'Este arquivo não parece ser um backup do Capital.' }
  }
  const incoming = b.history.filter(isEntry)
  const current = merge ? loadHistory(kv) : []
  const byId = new Map(current.map((e) => [e.id, e]))
  for (const e of incoming) byId.set(e.id, e)
  saveHistory(kv, [...byId.values()])
  if (b.prefs) {
    // Reaproveita a validação de loadPrefs.
    const tmp: KV = { getItem: () => JSON.stringify(b.prefs), setItem() {}, removeItem() {} }
    savePrefs(kv, loadPrefs(tmp))
  }
  if (b.drafts && typeof b.drafts === 'object' && !merge) saveDrafts(kv, b.drafts)
  return { ok: true, entries: incoming.length }
}

export function memoryKV(): KV & { data: Map<string, string> } {
  const data = new Map<string, string>()
  return {
    data,
    getItem: (k) => data.get(k) ?? null,
    setItem: (k, v) => void data.set(k, v),
    removeItem: (k) => void data.delete(k),
  }
}

export function newId(): string {
  return Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4)
}
