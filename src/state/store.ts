/**
 * Estado global mínimo: preferências, histórico e rascunhos de cada módulo.
 * Implementado com useSyncExternalStore — sem bibliotecas extras.
 */
import { useCallback, useEffect, useSyncExternalStore } from 'react'
import {
  KEYS,
  loadDrafts,
  loadHistory,
  loadPrefs,
  newId,
  saveDrafts,
  saveHistory,
  savePrefs,
  upsertEntry,
  type HistoryEntry,
  type KV,
  type ModuleKey,
  type Prefs,
} from '../lib/storage'

function browserKV(): KV {
  try {
    const t = '__capital_test__'
    localStorage.setItem(t, '1')
    localStorage.removeItem(t)
    return localStorage
  } catch {
    // Navegação privada antiga ou armazenamento bloqueado: mantém em memória.
    const m = new Map<string, string>()
    return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => void m.set(k, v), removeItem: (k) => void m.delete(k) }
  }
}

export const kv = browserKV()

type Listener = () => void
function createStore<T>(initial: T) {
  let state = initial
  const listeners = new Set<Listener>()
  return {
    get: () => state,
    set(next: T) {
      state = next
      listeners.forEach((l) => l())
    },
    subscribe(l: Listener) {
      listeners.add(l)
      return () => listeners.delete(l)
    },
  }
}

/* ---------------------------------------------------------------- Preferências */

const prefsStore = createStore<Prefs>(loadPrefs(kv))

export function usePrefs(): [Prefs, (p: Partial<Prefs>) => void] {
  const prefs = useSyncExternalStore(prefsStore.subscribe, prefsStore.get)
  const update = useCallback((p: Partial<Prefs>) => {
    const next = { ...prefsStore.get(), ...p }
    savePrefs(kv, next)
    prefsStore.set(next)
  }, [])
  return [prefs, update]
}

export function applyTheme(theme: Prefs['theme']) {
  const dark = theme === 'dark' || (theme === 'system' && matchMedia('(prefers-color-scheme: dark)').matches)
  document.documentElement.classList.toggle('dark', dark)
}

/* ---------------------------------------------------------------- Histórico */

const historyStore = createStore<HistoryEntry[]>(loadHistory(kv))

function commitHistory(next: HistoryEntry[]) {
  saveHistory(kv, next)
  historyStore.set(loadHistory(kv))
}

export const history = {
  get: historyStore.get,
  upsert(entry: HistoryEntry) {
    commitHistory(upsertEntry(historyStore.get(), entry))
  },
  update(id: string, patch: Partial<HistoryEntry>) {
    commitHistory(historyStore.get().map((e) => (e.id === id ? { ...e, ...patch } : e)))
  },
  remove(id: string) {
    commitHistory(historyStore.get().filter((e) => e.id !== id))
  },
  clear(keepFavorites: boolean) {
    commitHistory(keepFavorites ? historyStore.get().filter((e) => e.favorite) : [])
  },
  duplicate(id: string): HistoryEntry | null {
    const e = historyStore.get().find((x) => x.id === id)
    if (!e) return null
    const now = Date.now()
    const copy: HistoryEntry = {
      ...e,
      id: newId(),
      title: `${e.title} (cópia)`,
      titleEdited: true,
      favorite: false,
      createdAt: now,
      updatedAt: now,
      state: withHistoryId(e.state, null),
    }
    commitHistory([copy, ...historyStore.get()])
    return copy
  },
  reload() {
    historyStore.set(loadHistory(kv))
  },
}

export function useHistory(): HistoryEntry[] {
  return useSyncExternalStore(historyStore.subscribe, historyStore.get)
}

function withHistoryId(state: unknown, id: string | null): unknown {
  return state && typeof state === 'object' ? { ...(state as object), historyId: id } : state
}

/* ---------------------------------------------------------------- Rascunhos */

const draftsStore = createStore(loadDrafts(kv))
let draftTimer: number | undefined

function persistDraftsSoon() {
  window.clearTimeout(draftTimer)
  draftTimer = window.setTimeout(() => saveDrafts(kv, draftsStore.get()), 250)
}

export function reloadAllFromStorage() {
  prefsStore.set(loadPrefs(kv))
  historyStore.set(loadHistory(kv))
  draftsStore.set(loadDrafts(kv))
}

/** Carrega um estado salvo no módulo (abre o cálculo do histórico). */
export function loadIntoModule(module: ModuleKey, state: unknown, historyId: string | null) {
  draftsStore.set({ ...draftsStore.get(), [module]: withHistoryId(state, historyId) })
  persistDraftsSoon()
}

/**
 * Estado de um módulo, persistido como rascunho. `normalize` garante que
 * estados antigos ou importados tenham todos os campos esperados.
 */
export function useModuleState<T extends { historyId: string | null }>(
  module: ModuleKey,
  initial: () => T,
  normalize: (raw: unknown) => T,
): [T, (next: T | ((prev: T) => T)) => void] {
  const raw = useSyncExternalStore(draftsStore.subscribe, () => draftsStore.get()[module])
  const value = readModule(module, raw, initial, normalize)
  const set = useCallback(
    (next: T | ((prev: T) => T)) => {
      const prevRaw = draftsStore.get()[module]
      const prev = readModule(module, prevRaw, initial, normalize)
      const v = typeof next === 'function' ? (next as (p: T) => T)(prev) : next
      normalizedCache.set(module, { raw: v, value: v })
      draftsStore.set({ ...draftsStore.get(), [module]: v })
      persistDraftsSoon()
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [module],
  )
  return [value, set]
}

/** Cache por módulo: normaliza cada estado bruto uma única vez e mantém a identidade do objeto. */
const normalizedCache = new Map<ModuleKey, { raw: unknown; value: unknown }>()

function readModule<T>(module: ModuleKey, raw: unknown, initial: () => T, normalize: (raw: unknown) => T): T {
  const c = normalizedCache.get(module)
  if (c && c.raw === raw) return c.value as T
  const value = raw === undefined ? initial() : normalize(raw)
  normalizedCache.set(module, { raw, value })
  return value
}

/* ---------------------------------------------------------------- Histórico automático */

export interface AutoHistoryPayload {
  title: string
  summary: string
  flows?: { time: number; amount: number }[]
  interest?: number | null
  taxes?: number | null
}

/**
 * Salva o cálculo no histórico quando ele fica estável por um instante.
 * Cada "sessão de cálculo" (historyId) é uma entrada; editar atualiza a mesma entrada.
 */
export function useAutoHistory<T extends { historyId: string | null }>(
  module: ModuleKey,
  state: T,
  setState: (fn: (prev: T) => T) => void,
  payload: AutoHistoryPayload | null,
  delay = 1200,
) {
  // A chave inclui o estado completo: o efeito só roda quando o cálculo muda,
  // e os valores capturados no fechamento correspondem a essa chave.
  const key = payload ? JSON.stringify([state, payload.summary]) : null
  useEffect(() => {
    if (!key) return
    const s = state
    const p = payload
    const t = window.setTimeout(() => {
      if (!p) return
      const id = s.historyId ?? newId()
      const existing = historyStore.get().find((e) => e.id === id)
      // Nada mudou (ex.: cálculo recém-aberto do histórico): não mexe na entrada.
      if (existing && JSON.stringify(existing.state) === JSON.stringify({ ...s, historyId: id })) return
      if (existing?.favorite) {
        // Favoritos não são sobrescritos: a edição vira um novo cálculo.
        const nid = newId()
        saveEntry(module, nid, s, p)
        setState((prev) => ({ ...prev, historyId: nid }))
        return
      }
      saveEntry(module, id, s, p)
      if (s.historyId !== id) setState((prev) => ({ ...prev, historyId: id }))
    }, delay)
    return () => window.clearTimeout(t)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key])
}

function saveEntry(module: ModuleKey, id: string, s: { historyId: string | null }, p: AutoHistoryPayload) {
  const now = Date.now()
  history.upsert({
    id,
    module,
    title: p.title,
    summary: p.summary,
    createdAt: now,
    updatedAt: now,
    favorite: false,
    state: { ...s, historyId: id },
    flows: p.flows,
    interest: p.interest ?? null,
    taxes: p.taxes ?? null,
  })
}

export { KEYS }
