import { useEffect } from 'react'
import { PageHeader, Shell } from './components/Shell'
import { Tabs } from './components/ui'
import { CashflowPage } from './features/cashflow/CashflowPage'
import { ComparePage } from './features/compare/ComparePage'
import { FinancingPage } from './features/financing/FinancingPage'
import { HistoryPage } from './features/history/HistoryPage'
import { ToolsPage } from './features/tools/ToolsPage'
import { InvestPage } from './features/tvm/InvestPage'
import { TvmPage } from './features/tvm/TvmPage'
import { navigate, useLocation } from './lib/router'
import { applyTheme, history, KEYS, reloadAllFromStorage, usePrefs } from './state/store'

const TITLES: Record<string, string> = {
  calculadora: 'Calculadora',
  fluxo: 'Fluxo de caixa',
  financiamento: 'Financiamentos',
  comparador: 'Comparador',
  ferramentas: 'Ferramentas',
  historico: 'Histórico',
}

export function App() {
  const { route, sub } = useLocation()
  const [prefs] = usePrefs()

  useEffect(() => {
    applyTheme(prefs.theme)
    if (prefs.theme !== 'system') return
    const mq = matchMedia('(prefers-color-scheme: dark)')
    const on = () => applyTheme('system')
    mq.addEventListener('change', on)
    return () => mq.removeEventListener('change', on)
  }, [prefs.theme])

  // Mantém abas diferentes do navegador sincronizadas.
  useEffect(() => {
    const on = (e: StorageEvent) => {
      if (e.key === KEYS.history) history.reload()
      else if (e.key && e.key.startsWith('capital:')) reloadAllFromStorage()
    }
    window.addEventListener('storage', on)
    return () => window.removeEventListener('storage', on)
  }, [])

  useEffect(() => {
    document.title = `${TITLES[route]} — Capital`
  }, [route])

  return (
    <Shell>
      {route === 'calculadora' && (
        <>
          <PageHeader
            title="Calculadora financeira"
            description="Valor do dinheiro no tempo: preencha quatro variáveis e calcule a quinta."
          />
          <Tabs
            className="mb-5"
            value={sub === 'aportes' ? 'aportes' : 'tvm'}
            onChange={(v) => navigate('calculadora', v === 'tvm' ? null : v)}
            tabs={[
              { value: 'tvm', label: 'PV · FV · PMT · N · i' },
              { value: 'aportes', label: 'Aportes e resgates' },
            ]}
          />
          {sub === 'aportes' ? <InvestPage /> : <TvmPage />}
        </>
      )}
      {route === 'fluxo' && <CashflowPage />}
      {route === 'financiamento' && <FinancingPage />}
      {route === 'comparador' && <ComparePage />}
      {route === 'ferramentas' && <ToolsPage sub={sub} />}
      {route === 'historico' && <HistoryPage />}
    </Shell>
  )
}
