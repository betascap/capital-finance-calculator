import { useState, type ReactNode } from 'react'
import { Calculator, Clock3, GitCompareArrows, Landmark, Menu as MenuIcon, Monitor, Moon, Sun, Waypoints, Wrench } from 'lucide-react'
import { href, useLocation, type Route } from '../lib/router'
import { applyTheme, usePrefs } from '../state/store'
import { cx } from './ui'

interface NavItem {
  route: Route
  label: string
  short: string
  icon: typeof Calculator
}

const PRIMARY: NavItem[] = [
  { route: 'calculadora', label: 'Calculadora', short: 'Calcular', icon: Calculator },
  { route: 'fluxo', label: 'Fluxo de caixa', short: 'Fluxo', icon: Waypoints },
  { route: 'financiamento', label: 'Financiamentos', short: 'Financiar', icon: Landmark },
  { route: 'comparador', label: 'Comparador', short: 'Comparar', icon: GitCompareArrows },
]
const SECONDARY: NavItem[] = [
  { route: 'ferramentas', label: 'Ferramentas', short: 'Ferramentas', icon: Wrench },
  { route: 'historico', label: 'Histórico', short: 'Histórico', icon: Clock3 },
]

export function Logo({ className }: { className?: string }) {
  return (
    <span className={cx('inline-flex items-center gap-2', className)}>
      <svg viewBox="0 0 32 32" className="size-[22px]" aria-hidden>
        <rect width="32" height="32" rx="8" fill="var(--accent)" />
        <path d="M21.5 11.2A7 7 0 1 0 21.5 20.8" fill="none" stroke="var(--on-accent)" strokeWidth="2.6" strokeLinecap="round" />
      </svg>
      <span className="text-[14.5px] font-semibold tracking-[-0.01em]">Capital</span>
    </span>
  )
}

function ThemeToggle({ compact }: { compact?: boolean }) {
  const [prefs, setPrefs] = usePrefs()
  const order: ('system' | 'light' | 'dark')[] = ['system', 'light', 'dark']
  const label = { system: 'Tema do sistema', light: 'Tema claro', dark: 'Tema escuro' }[prefs.theme]
  const Icon = { system: Monitor, light: Sun, dark: Moon }[prefs.theme]
  return (
    <button
      type="button"
      title={`${label} — clique para alternar`}
      aria-label={label}
      onClick={() => {
        const next = order[(order.indexOf(prefs.theme) + 1) % order.length]
        setPrefs({ theme: next })
        applyTheme(next)
      }}
      className={cx(
        'inline-flex items-center gap-2 rounded-md text-[13px] text-ink-3 transition-colors hover:bg-hover hover:text-ink',
        compact ? 'size-8 justify-center' : 'h-8 w-full px-2.5',
      )}
    >
      <Icon className="size-4" />
      {!compact && label}
    </button>
  )
}

function SideLink({ item, active }: { item: NavItem; active: boolean }) {
  const Icon = item.icon
  return (
    <a
      href={href(item.route)}
      aria-current={active ? 'page' : undefined}
      className={cx(
        'flex h-8 items-center gap-2.5 rounded-md px-2.5 text-[13.5px] transition-colors duration-150',
        active ? 'bg-surface font-medium text-ink shadow-card' : 'text-ink-2 hover:bg-hover hover:text-ink',
      )}
    >
      <Icon className={cx('size-4', active ? 'text-accent-ink' : 'text-ink-3')} strokeWidth={1.8} />
      {item.label}
    </a>
  )
}

export function Shell({ children }: { children: ReactNode }) {
  const { route } = useLocation()
  const [more, setMore] = useState(false)
  return (
    <div className="min-h-dvh lg:flex">
      {/* Navegação lateral (desktop) */}
      <aside className="sticky top-0 hidden h-dvh w-[216px] shrink-0 flex-col border-r border-line px-3 py-4 lg:flex">
        <a href={href('calculadora')} className="mb-6 px-2.5">
          <Logo />
        </a>
        <nav className="flex flex-col gap-0.5" aria-label="Principal">
          {PRIMARY.map((i) => (
            <SideLink key={i.route} item={i} active={route === i.route} />
          ))}
          <div className="my-3 h-px bg-line" />
          {SECONDARY.map((i) => (
            <SideLink key={i.route} item={i} active={route === i.route} />
          ))}
        </nav>
        <div className="mt-auto flex flex-col gap-2">
          <ThemeToggle />
          <p className="px-2.5 text-[11.5px] leading-snug text-ink-3">Dados salvos só neste navegador.</p>
        </div>
      </aside>

      {/* Topo (celular/tablet) */}
      <header className="pt-safe sticky top-0 z-30 flex h-12 items-center justify-between border-b border-line bg-canvas/90 px-4 backdrop-blur-sm lg:hidden">
        <a href={href('calculadora')}>
          <Logo />
        </a>
        <ThemeToggle compact />
      </header>

      <main className="min-w-0 flex-1 px-4 pt-5 pb-28 sm:px-6 lg:px-8 lg:pt-7 lg:pb-12">
        <div className="mx-auto max-w-[1180px]">{children}</div>
      </main>

      {/* Barra inferior (celular/tablet) */}
      <nav
        aria-label="Principal"
        className="pb-safe fixed inset-x-0 bottom-0 z-30 border-t border-line bg-surface/95 backdrop-blur-sm lg:hidden"
      >
        {more && (
          <div className="animate-pop absolute right-2 bottom-full mb-2 w-48 rounded-lg border border-line bg-surface p-1 shadow-pop">
            {SECONDARY.map((i) => (
              <a
                key={i.route}
                href={href(i.route)}
                onClick={() => setMore(false)}
                className={cx(
                  'flex h-10 items-center gap-2.5 rounded-md px-3 text-[14px]',
                  route === i.route ? 'bg-subtle font-medium' : 'text-ink-2',
                )}
              >
                <i.icon className="size-4 text-ink-3" />
                {i.label}
              </a>
            ))}
          </div>
        )}
        <div className="mx-auto grid h-14 max-w-xl grid-cols-5">
          {PRIMARY.map((i) => {
            const active = route === i.route
            return (
              <a
                key={i.route}
                href={href(i.route)}
                onClick={() => setMore(false)}
                aria-current={active ? 'page' : undefined}
                className={cx('flex flex-col items-center justify-center gap-0.5 text-[10.5px]', active ? 'text-accent-ink' : 'text-ink-3')}
              >
                <i.icon className="size-[19px]" strokeWidth={active ? 2 : 1.7} />
                {i.short}
              </a>
            )
          })}
          <button
            type="button"
            onClick={() => setMore(!more)}
            aria-expanded={more}
            className={cx(
              'flex flex-col items-center justify-center gap-0.5 text-[10.5px]',
              SECONDARY.some((s) => s.route === route) ? 'text-accent-ink' : 'text-ink-3',
            )}
          >
            <MenuIcon className="size-[19px]" strokeWidth={1.7} />
            Mais
          </button>
        </div>
      </nav>
    </div>
  )
}

export function PageHeader({ title, description, actions }: { title: string; description?: ReactNode; actions?: ReactNode }) {
  return (
    <div className="mb-5 flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
      <div className="min-w-0">
        <h1 className="text-[19px] font-semibold tracking-[-0.015em] text-ink">{title}</h1>
        {description && <p className="mt-0.5 max-w-2xl text-[13px] text-ink-3">{description}</p>}
      </div>
      {actions && <div className="no-print flex flex-wrap items-center gap-1.5">{actions}</div>}
    </div>
  )
}
