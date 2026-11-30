/** Roteamento por hash (#/rota): funciona no GitHub Pages sem configuração de servidor. */
import { useSyncExternalStore } from 'react'

export type Route = 'calculadora' | 'fluxo' | 'financiamento' | 'comparador' | 'ferramentas' | 'historico'

const ROUTES: Route[] = ['calculadora', 'fluxo', 'financiamento', 'comparador', 'ferramentas', 'historico']

export interface Location {
  route: Route
  sub: string | null
}

function parse(): Location {
  const h = window.location.hash.replace(/^#\/?/, '')
  const [first, second] = h.split('/')
  const route = (ROUTES as string[]).includes(first) ? (first as Route) : 'calculadora'
  return { route, sub: second || null }
}

let current = parse()
const listeners = new Set<() => void>()
window.addEventListener('hashchange', () => {
  current = parse()
  listeners.forEach((l) => l())
  window.scrollTo({ top: 0 })
})

export function useLocation(): Location {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l)
      return () => listeners.delete(l)
    },
    () => current,
  )
}

export function navigate(route: Route, sub?: string | null) {
  const target = `#/${route}${sub ? `/${sub}` : ''}`
  if (window.location.hash !== target) window.location.hash = target
}

export function href(route: Route, sub?: string | null) {
  return `#/${route}${sub ? `/${sub}` : ''}`
}
