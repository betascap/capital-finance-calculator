/**
 * Componentes de interface. Discretos, densos e consistentes:
 * bordas finas, raios pequenos, foco visível, números tabulares.
 */
import {
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type ButtonHTMLAttributes,
  type ReactNode,
} from 'react'
import { Check, ChevronDown, Copy, Info, X } from 'lucide-react'
import { evaluateExpression, toDisplay, toEditable } from '../lib/format'
import { GLOSSARY, type GlossaryKey } from '../lib/glossary'

export function cx(...c: unknown[]) {
  return c.filter((x): x is string => typeof x === 'string' && x !== '').join(' ')
}

/* ------------------------------------------------------------------ Botões */

type ButtonVariant = 'primary' | 'secondary' | 'ghost' | 'danger'

export function Button({
  variant = 'secondary',
  size = 'md',
  icon,
  children,
  className,
  ...rest
}: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: ButtonVariant; size?: 'sm' | 'md'; icon?: ReactNode }) {
  return (
    <button
      type="button"
      {...rest}
      className={cx(
        'inline-flex shrink-0 items-center justify-center gap-1.5 rounded-md font-medium whitespace-nowrap transition-colors duration-150 select-none disabled:opacity-45',
        size === 'sm' ? 'h-7 px-2 text-[12.5px]' : 'h-8.5 px-3 text-[13px]',
        variant === 'primary' && 'bg-accent text-on-accent hover:bg-accent-hover',
        variant === 'secondary' && 'border border-line bg-surface text-ink shadow-card hover:border-line-strong hover:bg-subtle',
        variant === 'ghost' && 'text-ink-2 hover:bg-hover hover:text-ink',
        variant === 'danger' && 'text-neg hover:bg-neg-soft',
        className,
      )}
    >
      {icon}
      {children}
    </button>
  )
}

export function IconButton({
  label,
  children,
  className,
  active,
  ...rest
}: ButtonHTMLAttributes<HTMLButtonElement> & { label: string; active?: boolean }) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      {...rest}
      className={cx(
        'inline-flex size-7 shrink-0 items-center justify-center rounded-md text-ink-3 transition-colors duration-150 hover:bg-hover hover:text-ink disabled:opacity-40',
        active && 'text-accent-ink',
        className,
      )}
    >
      {children}
    </button>
  )
}

/* ------------------------------------------------------------------ Navegação por Enter */

/** Move o foco para o próximo campo navegável do mesmo escopo (comportamento de planilha). */
export function focusNext(from: HTMLElement) {
  const scope = from.closest('[data-nav-scope]') ?? document.body
  const els = [...scope.querySelectorAll<HTMLElement>('[data-nav]:not([disabled]):not([readonly])')].filter(
    (e) => e.offsetParent !== null,
  )
  const i = els.indexOf(from)
  if (i >= 0 && i + 1 < els.length) {
    els[i + 1].focus()
    if (els[i + 1] instanceof HTMLInputElement) (els[i + 1] as HTMLInputElement).select()
  } else from.blur()
}

/* ------------------------------------------------------------------ Campos */

export interface NumberInputProps {
  value: number | null
  onChange: (v: number | null) => void
  placeholder?: string
  readOnly?: boolean
  className?: string
  align?: 'left' | 'right'
  maxDecimals?: number
  ariaLabel?: string
  id?: string
  onEnter?: (el: HTMLInputElement) => void
  /** Exibe o valor absoluto (o sinal é controlado por fora, p.ex. Entrada/Saída). */
  absolute?: boolean
  onNegativeTyped?: () => void
  nav?: boolean
}

/**
 * Campo numérico pt-BR: aceita vírgula decimal, separador de milhar e
 * expressões simples (ex.: 2500*12). Fora de foco, exibe formatado.
 */
export function NumberInput({
  value,
  onChange,
  placeholder,
  readOnly,
  className,
  align = 'right',
  maxDecimals = 8,
  ariaLabel,
  id,
  onEnter,
  absolute,
  onNegativeTyped,
  nav = true,
}: NumberInputProps) {
  const shown = absolute && value !== null ? Math.abs(value) : value
  const [focused, setFocused] = useState(false)
  const [text, setTextState] = useState(toEditable(shown))
  const textRef = useRef(text)
  const setText = (t: string) => {
    textRef.current = t
    setTextState(t)
  }
  const [invalid, setInvalid] = useState(false)

  // Sincroniza quando o valor muda por fora (ex.: exemplo carregado, inverter sinais).
  const lastEmitted = useRef<number | null>(shown)
  useEffect(() => {
    if (!focused && shown !== lastEmitted.current) {
      textRef.current = toEditable(shown)
      setTextState(textRef.current)
      lastEmitted.current = shown
      setInvalid(false)
    }
  }, [shown, focused])

  /** final = Enter/blur. Um "−" inicial em campos com direção marca o valor como saída. */
  const commit = (raw: string, final: boolean) => {
    let s = raw
    if (absolute && /^\s*[-−]/.test(s)) {
      if (!final) return
      s = s.replace(/^\s*[-−]/, '')
      setText(s)
      onNegativeTyped?.()
    }
    if (s.trim() === '') {
      setInvalid(false)
      lastEmitted.current = null
      onChange(null)
      return
    }
    const v = evaluateExpression(s)
    if (v === null) {
      if (final) setInvalid(true)
      return
    }
    setInvalid(false)
    lastEmitted.current = v
    onChange(v)
  }

  return (
    <input
      id={id}
      aria-label={ariaLabel}
      aria-invalid={invalid || undefined}
      data-nav={nav && !readOnly ? '' : undefined}
      inputMode="decimal"
      autoComplete="off"
      spellCheck={false}
      readOnly={readOnly}
      tabIndex={readOnly ? -1 : undefined}
      placeholder={placeholder}
      value={focused && !readOnly ? text : value === null ? '' : toDisplay(shown, maxDecimals)}
      onFocus={(e) => {
        if (readOnly) return
        setFocused(true)
        setText(toEditable(shown))
        const el = e.currentTarget
        requestAnimationFrame(() => el.select())
      }}
      onBlur={() => {
        if (readOnly) return
        setFocused(false)
        commit(textRef.current, true)
      }}
      onChange={(e) => {
        setText(e.target.value)
        // Recalcula enquanto digita quando o texto já é um número simples.
        if (/^\s*[-−]?[\d.,]*\s*$/.test(e.target.value)) commit(e.target.value, false)
      }}
      onKeyDown={(e) => {
        if (e.key === 'Enter') {
          e.preventDefault()
          commit(textRef.current, true)
          if (onEnter) onEnter(e.currentTarget)
          else focusNext(e.currentTarget)
        } else if (e.key === 'Escape') {
          setText(toEditable(shown))
          e.currentTarget.blur()
        }
      }}
      className={cx(
        'field num',
        align === 'right' && 'text-right',
        invalid && 'border-neg! text-neg',
        readOnly && 'cursor-default bg-subtle',
        className,
      )}
    />
  )
}

export function Field({
  label,
  term,
  hint,
  children,
  className,
  htmlFor,
  aside,
}: {
  label: ReactNode
  term?: GlossaryKey
  hint?: ReactNode
  children: ReactNode
  className?: string
  htmlFor?: string
  aside?: ReactNode
}) {
  return (
    <div className={cx('flex min-w-0 flex-col gap-1.5', className)}>
      <div className="flex min-h-4 items-center justify-between gap-2">
        <label htmlFor={htmlFor} className="label">
          {term ? <Term k={term}>{label}</Term> : label}
        </label>
        {aside}
      </div>
      {children}
      {hint && <div className="text-[12px] text-ink-3">{hint}</div>}
    </div>
  )
}

/** Campo numérico com rótulo e sufixo/prefixo. */
export function NumberField({
  label,
  term,
  hint,
  prefix,
  suffix,
  className,
  aside,
  inputClassName,
  ...input
}: Omit<NumberInputProps, 'className'> & {
  className?: string
  inputClassName?: string
  label: ReactNode
  term?: GlossaryKey
  hint?: ReactNode
  prefix?: ReactNode
  suffix?: ReactNode
  aside?: ReactNode
}) {
  const id = useId()
  return (
    <Field label={label} term={term} hint={hint} className={className} htmlFor={id} aside={aside}>
      <Affix prefix={prefix} suffix={suffix}>
        <NumberInput
          id={id}
          {...input}
          className={cx(
            prefix && 'pl-9',
            suffix && (typeof suffix === 'string' && suffix.length > 4 ? 'pr-16' : 'pr-12'),
            inputClassName,
          )}
        />
      </Affix>
    </Field>
  )
}

export function Affix({ prefix, suffix, children }: { prefix?: ReactNode; suffix?: ReactNode; children: ReactNode }) {
  return (
    <div className="relative">
      {prefix && (
        <span className="pointer-events-none absolute inset-y-0 left-2.5 flex items-center text-[12.5px] text-ink-3">
          {prefix}
        </span>
      )}
      {children}
      {suffix && (
        <span className="pointer-events-none absolute inset-y-0 right-2.5 flex items-center text-[12.5px] text-ink-3">
          {suffix}
        </span>
      )}
    </div>
  )
}

export function TextInput({
  value,
  onChange,
  placeholder,
  className,
  ariaLabel,
  type = 'text',
  nav = true,
}: {
  value: string
  onChange: (v: string) => void
  placeholder?: string
  className?: string
  ariaLabel?: string
  type?: string
  nav?: boolean
}) {
  return (
    <input
      type={type}
      aria-label={ariaLabel}
      data-nav={nav ? '' : undefined}
      value={value}
      placeholder={placeholder}
      onChange={(e) => onChange(e.target.value)}
      onKeyDown={(e) => {
        if (e.key === 'Enter') {
          e.preventDefault()
          focusNext(e.currentTarget)
        }
      }}
      className={cx('field', className)}
    />
  )
}

export function Select<T extends string | number>({
  value,
  onChange,
  options,
  className,
  ariaLabel,
}: {
  value: T
  onChange: (v: T) => void
  options: { value: T; label: string }[]
  className?: string
  ariaLabel?: string
}) {
  return (
    <div className={cx('relative', className)}>
      <select
        aria-label={ariaLabel}
        value={String(value)}
        onChange={(e) => {
          const o = options.find((x) => String(x.value) === e.target.value)
          if (o) onChange(o.value)
        }}
        className="field appearance-none pr-7"
      >
        {options.map((o) => (
          <option key={String(o.value)} value={String(o.value)}>
            {o.label}
          </option>
        ))}
      </select>
      <ChevronDown className="pointer-events-none absolute top-1/2 right-2 size-3.5 -translate-y-1/2 text-ink-3" />
    </div>
  )
}

export function Segmented<T extends string>({
  value,
  onChange,
  options,
  size = 'md',
  className,
  ariaLabel,
}: {
  value: T
  onChange: (v: T) => void
  options: { value: T; label: ReactNode; title?: string }[]
  size?: 'sm' | 'md'
  className?: string
  ariaLabel?: string
}) {
  return (
    <div
      role="radiogroup"
      aria-label={ariaLabel}
      className={cx('inline-flex rounded-md border border-line bg-subtle p-0.5', size === 'sm' ? 'h-7' : 'h-9', className)}
    >
      {options.map((o) => {
        const on = o.value === value
        return (
          <button
            key={o.value}
            type="button"
            role="radio"
            aria-checked={on}
            title={o.title}
            onClick={() => onChange(o.value)}
            className={cx(
              'flex-1 rounded-[5px] px-2.5 font-medium whitespace-nowrap transition-colors duration-150',
              size === 'sm' ? 'text-[12px]' : 'text-[12.5px]',
              on ? 'bg-surface text-ink shadow-card' : 'text-ink-3 hover:text-ink-2',
            )}
          >
            {o.label}
          </button>
        )
      })}
    </div>
  )
}

export function Switch({
  checked,
  onChange,
  label,
  className,
}: {
  checked: boolean
  onChange: (v: boolean) => void
  label: ReactNode
  className?: string
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      onClick={() => onChange(!checked)}
      className={cx('group inline-flex items-center gap-2 text-[13px] text-ink-2 hover:text-ink', className)}
    >
      <span
        className={cx(
          'relative inline-block h-4 w-7 rounded-full transition-colors duration-150',
          checked ? 'bg-accent' : 'bg-line-strong',
        )}
      >
        <span
          className={cx(
            'absolute top-0.5 left-0.5 size-3 rounded-full bg-surface shadow-sm transition-transform duration-150',
            checked && 'translate-x-3',
          )}
        />
      </span>
      {label}
    </button>
  )
}

/* ------------------------------------------------------------------ Tooltips */

export function Tooltip({ content, children, className }: { content: ReactNode; children: ReactNode; className?: string }) {
  const [open, setOpen] = useState(false)
  const ref = useRef<HTMLSpanElement>(null)
  const [pos, setPos] = useState<'left' | 'right'>('left')
  useLayoutEffect(() => {
    if (open && ref.current) {
      const r = ref.current.getBoundingClientRect()
      setPos(r.left + 260 > window.innerWidth ? 'right' : 'left')
    }
  }, [open])
  useEffect(() => {
    if (!open) return
    const close = (e: Event) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false)
    }
    document.addEventListener('pointerdown', close)
    return () => document.removeEventListener('pointerdown', close)
  }, [open])
  return (
    <span
      ref={ref}
      className={cx('relative inline-flex', className)}
      onMouseEnter={() => setOpen(true)}
      onMouseLeave={() => setOpen(false)}
      onFocus={() => setOpen(true)}
      onBlur={() => setOpen(false)}
      onClick={(e) => {
        e.preventDefault()
        setOpen((o) => !o)
      }}
    >
      {children}
      {open && (
        <span
          role="tooltip"
          className={cx(
            'animate-pop absolute bottom-full z-50 mb-1.5 w-64 rounded-md bg-ink px-2.5 py-2 text-left text-[12px] leading-snug font-normal text-canvas shadow-pop',
            pos === 'left' ? 'left-0' : 'right-0',
          )}
        >
          {content}
        </span>
      )}
    </span>
  )
}

/** Termo financeiro com explicação no hover/toque. */
export function Term({ k, children }: { k: GlossaryKey; children: ReactNode }) {
  return (
    <Tooltip content={GLOSSARY[k]}>
      <span
        tabIndex={0}
        className="cursor-help underline decoration-ink-3/40 decoration-dotted underline-offset-[3px] hover:decoration-ink-3"
      >
        {children}
      </span>
    </Tooltip>
  )
}

export function InfoTip({ children }: { children: ReactNode }) {
  return (
    <Tooltip content={children}>
      <span tabIndex={0} className="inline-flex cursor-help text-ink-3 hover:text-ink-2" aria-label="Mais informações">
        <Info className="size-3.5" />
      </span>
    </Tooltip>
  )
}

/* ------------------------------------------------------------------ Estrutura */

export function Panel({
  title,
  actions,
  children,
  className,
  bodyClassName,
}: {
  title?: ReactNode
  actions?: ReactNode
  children: ReactNode
  className?: string
  bodyClassName?: string
}) {
  return (
    <section className={cx('rounded-lg border border-line bg-surface shadow-card', className)}>
      {(title || actions) && (
        <header className="flex min-h-11 items-center justify-between gap-3 border-b border-line px-4 py-2">
          <h2 className="text-[13px] font-semibold text-ink">{title}</h2>
          {actions && <div className="flex items-center gap-1">{actions}</div>}
        </header>
      )}
      <div className={cx('p-4', bodyClassName)}>{children}</div>
    </section>
  )
}

export function SectionLabel({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={cx('text-[11.5px] font-semibold tracking-wide text-ink-3 uppercase', className)}>{children}</div>
}

export function Disclosure({
  label,
  children,
  defaultOpen = false,
  className,
}: {
  label: ReactNode
  children: ReactNode
  defaultOpen?: boolean
  className?: string
}) {
  const [open, setOpen] = useState(defaultOpen)
  return (
    <div className={className}>
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
        className="inline-flex items-center gap-1 text-[13px] font-medium text-ink-2 hover:text-ink"
      >
        <ChevronDown className={cx('size-3.5 transition-transform duration-150', !open && '-rotate-90')} />
        {label}
      </button>
      <div
        className={cx('grid transition-[grid-template-rows] duration-200 ease-out', open ? 'grid-rows-[1fr]' : 'grid-rows-[0fr]')}
      >
        <div className="overflow-hidden">{open && <div className="animate-fade pt-3">{children}</div>}</div>
      </div>
    </div>
  )
}

/* ------------------------------------------------------------------ Resultados */

export function CopyButton({ text, label = 'Copiar valor', className }: { text: string; label?: string; className?: string }) {
  const [done, setDone] = useState(false)
  return (
    <IconButton
      label={label}
      className={cx('size-6', className)}
      onClick={async (e) => {
        e.stopPropagation()
        try {
          await navigator.clipboard.writeText(text)
        } catch {
          const ta = document.createElement('textarea')
          ta.value = text
          document.body.appendChild(ta)
          ta.select()
          document.execCommand('copy')
          ta.remove()
        }
        setDone(true)
        setTimeout(() => setDone(false), 1200)
      }}
    >
      {done ? <Check className="size-3.5 text-pos" /> : <Copy className="size-3.5" />}
    </IconButton>
  )
}

export type Tone = 'default' | 'pos' | 'neg' | 'accent' | 'muted'

const toneClass: Record<Tone, string> = {
  default: 'text-ink',
  pos: 'text-pos',
  neg: 'text-neg',
  accent: 'text-accent-ink',
  muted: 'text-ink-3',
}

export function StatRow({
  label,
  value,
  term,
  tone = 'default',
  copy,
  sub,
  strong,
}: {
  label: ReactNode
  value: ReactNode
  term?: GlossaryKey
  tone?: Tone
  copy?: string
  sub?: ReactNode
  strong?: boolean
}) {
  return (
    <div className="group flex items-baseline justify-between gap-4 border-b border-line py-2 last:border-b-0">
      <div className="min-w-0 text-[13px] text-ink-2">
        {term ? <Term k={term}>{label}</Term> : label}
        {sub && <div className="text-[11.5px] text-ink-3">{sub}</div>}
      </div>
      <div className="flex items-center gap-1">
        <span className={cx('num text-right text-[13.5px] whitespace-nowrap', strong ? 'font-semibold' : 'font-medium', toneClass[tone])}>{value}</span>
        {copy !== undefined && (
          <CopyButton text={copy} className="opacity-100 transition-opacity md:opacity-0 md:group-hover:opacity-100 md:focus:opacity-100" />
        )}
      </div>
    </div>
  )
}

/** Resultado principal em destaque. */
export function Headline({
  label,
  value,
  tone = 'default',
  copy,
  meta,
  term,
}: {
  label: ReactNode
  value: ReactNode
  tone?: Tone
  copy?: string
  meta?: ReactNode
  term?: GlossaryKey
}) {
  return (
    <div className="animate-fade">
      <div className="text-[12.5px] font-medium text-ink-2">{term ? <Term k={term}>{label}</Term> : label}</div>
      <div className="mt-1 flex items-center gap-2">
        <div className={cx('num text-[28px] leading-tight font-semibold tracking-[-0.02em] md:text-[32px]', toneClass[tone])}>
          {value}
        </div>
        {copy !== undefined && <CopyButton text={copy} />}
      </div>
      {meta && <div className="mt-1 text-[12.5px] text-ink-3">{meta}</div>}
    </div>
  )
}

export function Notice({
  tone = 'info',
  children,
  className,
}: {
  tone?: 'info' | 'warn' | 'error'
  children: ReactNode
  className?: string
}) {
  return (
    <div
      role={tone === 'error' ? 'alert' : undefined}
      className={cx(
        'flex gap-2 rounded-md px-3 py-2 text-[12.5px] leading-snug',
        tone === 'info' && 'bg-subtle text-ink-2',
        tone === 'warn' && 'bg-warn-soft text-warn',
        tone === 'error' && 'bg-neg-soft text-neg',
        className,
      )}
    >
      <Info className="mt-px size-3.5 shrink-0" />
      <div className="min-w-0">{children}</div>
    </div>
  )
}

export function Empty({ title, children }: { title: ReactNode; children?: ReactNode }) {
  return (
    <div className="flex flex-col items-start gap-1 py-6">
      <div className="text-[13.5px] font-medium text-ink">{title}</div>
      {children && <div className="max-w-sm text-[13px] text-ink-3">{children}</div>}
    </div>
  )
}

/* ------------------------------------------------------------------ Diálogo e menu */

export function Dialog({
  open,
  onClose,
  title,
  children,
  footer,
  wide,
}: {
  open: boolean
  onClose: () => void
  title: ReactNode
  children: ReactNode
  footer?: ReactNode
  wide?: boolean
}) {
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
    document.addEventListener('keydown', onKey)
    const prev = document.activeElement as HTMLElement | null
    requestAnimationFrame(() => ref.current?.querySelector<HTMLElement>('input,textarea,select,button')?.focus())
    const overflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => {
      document.removeEventListener('keydown', onKey)
      document.body.style.overflow = overflow
      prev?.focus?.()
    }
  }, [open, onClose])
  if (!open) return null
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center sm:items-center sm:p-6" role="dialog" aria-modal="true">
      <div className="absolute inset-0 bg-ink/25 backdrop-blur-[1px] dark:bg-black/50" onClick={onClose} />
      <div
        ref={ref}
        className={cx(
          'animate-pop relative flex max-h-[92dvh] w-full flex-col rounded-t-xl border border-line bg-surface shadow-pop sm:rounded-xl',
          wide ? 'sm:max-w-2xl' : 'sm:max-w-md',
        )}
        data-nav-scope
      >
        <header className="flex items-center justify-between border-b border-line px-4 py-3">
          <h2 className="text-[14px] font-semibold">{title}</h2>
          <IconButton label="Fechar" onClick={onClose}>
            <X className="size-4" />
          </IconButton>
        </header>
        <div className="overflow-y-auto px-4 py-4">{children}</div>
        {footer && <footer className="pb-safe flex justify-end gap-2 border-t border-line px-4 py-3">{footer}</footer>}
      </div>
    </div>
  )
}

export function Menu({
  label,
  icon,
  items,
  align = 'right',
  variant = 'ghost',
}: {
  label: ReactNode
  icon?: ReactNode
  items: { label: ReactNode; hint?: ReactNode; onSelect: () => void; danger?: boolean }[]
  align?: 'left' | 'right'
  variant?: ButtonVariant
}) {
  const [open, setOpen] = useState(false)
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!open) return
    const close = (e: Event) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false)
    }
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false)
    document.addEventListener('pointerdown', close)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('pointerdown', close)
      document.removeEventListener('keydown', onKey)
    }
  }, [open])
  return (
    <div ref={ref} className="relative">
      <Button variant={variant} icon={icon} onClick={() => setOpen(!open)} aria-expanded={open} aria-haspopup="menu">
        {label}
        <ChevronDown className="size-3.5 text-ink-3" />
      </Button>
      {open && (
        <div
          role="menu"
          className={cx(
            'animate-pop absolute top-full z-40 mt-1 max-h-[60vh] w-72 overflow-y-auto rounded-lg border border-line bg-surface p-1 shadow-pop',
            align === 'right' ? 'right-0' : 'left-0',
          )}
        >
          {items.map((it, i) => (
            <button
              key={i}
              role="menuitem"
              type="button"
              onClick={() => {
                setOpen(false)
                it.onSelect()
              }}
              className={cx(
                'flex w-full flex-col items-start rounded-md px-2.5 py-1.5 text-left text-[13px] hover:bg-hover',
                it.danger ? 'text-neg' : 'text-ink',
              )}
            >
              {it.label}
              {it.hint && <span className="text-[12px] text-ink-3">{it.hint}</span>}
            </button>
          ))}
        </div>
      )}
    </div>
  )
}

export function Tabs<T extends string>({
  value,
  onChange,
  tabs,
  className,
}: {
  value: T
  onChange: (v: T) => void
  tabs: { value: T; label: ReactNode }[]
  className?: string
}) {
  return (
    <div role="tablist" className={cx('scroll-x flex gap-4 border-b border-line', className)}>
      {tabs.map((t) => (
        <button
          key={t.value}
          role="tab"
          type="button"
          aria-selected={t.value === value}
          onClick={() => onChange(t.value)}
          className={cx(
            '-mb-px border-b-2 pt-1 pb-2 text-[13px] font-medium whitespace-nowrap transition-colors duration-150',
            t.value === value ? 'border-accent text-ink' : 'border-transparent text-ink-3 hover:text-ink-2',
          )}
        >
          {t.label}
        </button>
      ))}
    </div>
  )
}

/** Duas colunas no desktop: formulário à esquerda, resultados à direita. */
export function SplitLayout({
  form,
  result,
  summary,
}: {
  form: ReactNode
  result: ReactNode
  /** Resultado principal mostrado numa barra fixa no celular enquanto o painel de resultados não está visível. */
  summary?: { label: ReactNode; value: ReactNode } | null
}) {
  return (
    <div className="grid grid-cols-1 items-start gap-5 lg:grid-cols-[minmax(0,440px)_minmax(0,1fr)] xl:gap-6">
      <div className="min-w-0" data-nav-scope>
        {form}
      </div>
      <ResultSection className="min-w-0 lg:sticky lg:top-5" summary={summary}>
        {result}
      </ResultSection>
    </div>
  )
}

/**
 * Área de resultados. No celular, enquanto ela não está visível, mostra o
 * resultado principal numa barra fixa acima da navegação (toque leva até ela).
 */
export function ResultSection({
  children,
  summary,
  className,
}: {
  children: ReactNode
  summary?: { label: ReactNode; value: ReactNode } | null
  className?: string
}) {
  const ref = useRef<HTMLDivElement>(null)
  const [visible, setVisible] = useState(true)
  useEffect(() => {
    const el = ref.current
    if (!el || typeof IntersectionObserver === 'undefined') return
    const io = new IntersectionObserver(([e]) => setVisible(e.isIntersecting), { rootMargin: '0px 0px -80px 0px' })
    io.observe(el)
    return () => io.disconnect()
  }, [])
  return (
    <>
      <div ref={ref} className={cx('scroll-mt-16', className)}>
        {children}
      </div>
      {summary && !visible && (
        <button
          type="button"
          onClick={() => ref.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })}
          className="animate-pop fixed inset-x-3 bottom-[calc(64px+env(safe-area-inset-bottom))] z-20 flex items-center justify-between gap-3 rounded-lg border border-line bg-surface/95 px-3.5 py-2.5 text-left shadow-pop backdrop-blur-sm lg:hidden"
        >
          <span className="text-[12.5px] text-ink-2">{summary.label}</span>
          <span className="num text-[15px] font-semibold text-accent-ink">{summary.value}</span>
        </button>
      )}
    </>
  )
}
