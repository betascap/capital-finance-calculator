/**
 * Peças de interface específicas de finanças: direção Entrada/Saída,
 * campo de taxa com periodicidade, configuração de impostos.
 */
import { useMemo, type ReactNode } from 'react'
import { RotateCcw } from 'lucide-react'
import {
  BR_REGRESSIVE_SOURCE,
  BR_REGRESSIVE_TABLE,
  type InvestmentResult,
  type PeriodUnit,
  type TaxRegime,
  type TaxTiming,
} from '../lib/finance'
import { fmtDate, fmtMoney, fmtNumber, fmtPct } from '../lib/format'
import { usePrefs } from '../state/store'
import { Button, cx, Disclosure, Field, InfoTip, NumberInput, Segmented, Select, StatRow, Term } from './ui'

/* ------------------------------------------------------------------ Formatação conforme preferências */

export function useFmt() {
  const [p] = usePrefs()
  return useMemo(
    () => ({
      money: (x: number | null | undefined) => fmtMoney(x, p.moneyDecimals),
      pct: (x: number | null | undefined, d = p.rateDecimals) => fmtPct(x, d, Math.min(2, d)),
      num: (x: number | null | undefined, d = 2) => fmtNumber(x, d, 0),
      moneyRaw: (x: number) => fmtNumber(x, p.moneyDecimals),
      pctRaw: (x: number) => fmtNumber(x * 100, p.rateDecimals, Math.min(2, p.rateDecimals)),
      decimals: p,
    }),
    [p],
  )
}

/* ------------------------------------------------------------------ Entrada / Saída */

export type Dir = 1 | -1

export function DirectionChip({ dir, onChange, readOnly }: { dir: Dir; onChange?: (d: Dir) => void; readOnly?: boolean }) {
  return (
    <button
      type="button"
      disabled={readOnly}
      onClick={() => onChange?.(dir === 1 ? -1 : 1)}
      title={readOnly ? undefined : 'Alternar entre entrada e saída de dinheiro'}
      className={cx(
        'inline-flex h-5 items-center gap-1 rounded px-1.5 text-[11.5px] font-medium transition-colors',
        dir === 1 ? 'bg-pos-soft text-pos' : 'bg-neg-soft text-neg',
        !readOnly && 'hover:brightness-95 dark:hover:brightness-125',
      )}
    >
      <span aria-hidden>{dir === 1 ? '+' : '−'}</span>
      {dir === 1 ? 'Entrada' : 'Saída'}
    </button>
  )
}

/* ------------------------------------------------------------------ Taxas */

export const FREQ_OPTIONS: { value: Exclude<PeriodUnit, 'day'>; label: string }[] = [
  { value: 'month', label: 'Mensal' },
  { value: 'quarter', label: 'Trimestral' },
  { value: 'semester', label: 'Semestral' },
  { value: 'year', label: 'Anual' },
]

export const RATE_UNIT_OPTIONS: { value: PeriodUnit; label: string }[] = [
  { value: 'month', label: '% a.m.' },
  { value: 'quarter', label: '% a.t.' },
  { value: 'semester', label: '% a.s.' },
  { value: 'year', label: '% a.a.' },
]

export const RATE_UNIT_OPTIONS_DAY: { value: PeriodUnit; label: string }[] = [
  { value: 'day', label: '% a.d.' },
  ...RATE_UNIT_OPTIONS,
]

export const CAP_OPTIONS: { value: PeriodUnit; label: string }[] = [
  { value: 'day', label: 'diária' },
  { value: 'month', label: 'mensal' },
  { value: 'quarter', label: 'trimestral' },
  { value: 'semester', label: 'semestral' },
  { value: 'year', label: 'anual' },
]

/** Campo de taxa: valor + periodicidade. */
export function RateInput({
  value,
  onChange,
  unit,
  onUnit,
  units = RATE_UNIT_OPTIONS,
  readOnly,
  placeholder = '0,00',
  ariaLabel = 'Taxa',
  className,
}: {
  value: number | null
  onChange: (v: number | null) => void
  unit: PeriodUnit
  onUnit: (u: PeriodUnit) => void
  units?: { value: PeriodUnit; label: string }[]
  readOnly?: boolean
  placeholder?: string
  ariaLabel?: string
  className?: string
}) {
  return (
    <div className={cx('flex gap-1.5', className)}>
      <NumberInput value={value} onChange={onChange} readOnly={readOnly} placeholder={placeholder} ariaLabel={ariaLabel} className={cx('min-w-0 flex-1', readOnly && 'font-semibold text-accent-ink!')} />
      <Select value={unit} onChange={onUnit} options={units} className="w-[92px] shrink-0" ariaLabel="Periodicidade da taxa" />
    </div>
  )
}

/* ------------------------------------------------------------------ Impostos */

export interface TaxConfig {
  regime: 'none' | 'custom' | 'regressive' | 'fixed'
  customRate: number | null
  fixedRate: number | null
  /** Tabela em % (editável). */
  table: { upToDays: number | null; rate: number }[]
  timing: TaxTiming
  adminFee: number | null
  upfrontCosts: number | null
}

export const DEFAULT_TABLE = BR_REGRESSIVE_TABLE.map((b) => ({ upToDays: b.upToDays, rate: b.rate * 100 }))

export function defaultTaxConfig(): TaxConfig {
  return {
    regime: 'none',
    customRate: null,
    fixedRate: 15,
    table: DEFAULT_TABLE.map((b) => ({ ...b })),
    timing: 'redemption',
    adminFee: null,
    upfrontCosts: null,
  }
}

export function normalizeTax(raw: unknown): TaxConfig {
  const d = defaultTaxConfig()
  if (!raw || typeof raw !== 'object') return d
  const r = raw as Partial<TaxConfig>
  return {
    ...d,
    ...r,
    table: Array.isArray(r.table) && r.table.length ? r.table : d.table,
  }
}

export function toRegime(c: TaxConfig): TaxRegime {
  switch (c.regime) {
    case 'none':
      return { kind: 'none' }
    case 'custom':
      return { kind: 'flat', rate: (c.customRate ?? 0) / 100 }
    case 'fixed':
      return { kind: 'flat', rate: (c.fixedRate ?? 0) / 100 }
    case 'regressive':
      return { kind: 'regressive', table: c.table.map((b) => ({ upToDays: b.upToDays, rate: b.rate / 100 })) }
  }
}

export function TaxConfigEditor({ value, onChange, showCosts = true }: { value: TaxConfig; onChange: (v: TaxConfig) => void; showCosts?: boolean }) {
  const set = (p: Partial<TaxConfig>) => onChange({ ...value, ...p })
  const tableChanged = JSON.stringify(value.table) !== JSON.stringify(DEFAULT_TABLE)
  return (
    <div className="flex flex-col gap-4">
      <Field label="Regime de tributação">
        <Select
          value={value.regime}
          onChange={(regime) => set({ regime })}
          options={[
            { value: 'none', label: 'Sem tributação' },
            { value: 'regressive', label: 'Tabela regressiva de renda fixa' },
            { value: 'fixed', label: 'Alíquota fixa sobre rendimentos' },
            { value: 'custom', label: 'Alíquota personalizada' },
          ]}
        />
      </Field>

      {value.regime === 'custom' && (
        <Field label="Alíquota sobre o rendimento">
          <div className="relative">
            <NumberInput value={value.customRate} onChange={(customRate) => set({ customRate })} placeholder="0" className="pr-8" />
            <span className="pointer-events-none absolute inset-y-0 right-2.5 flex items-center text-[12.5px] text-ink-3">%</span>
          </div>
        </Field>
      )}
      {value.regime === 'fixed' && (
        <Field label="Alíquota fixa" hint="Aplicada sobre todo o rendimento, independentemente do prazo.">
          <Segmented
            value={String(value.fixedRate ?? '')}
            onChange={(v) => set({ fixedRate: Number(v) })}
            options={[
              { value: '15', label: '15%' },
              { value: '17.5', label: '17,5%' },
              { value: '20', label: '20%' },
              { value: '22.5', label: '22,5%' },
            ]}
          />
        </Field>
      )}
      {value.regime === 'regressive' && (
        <div className="flex flex-col gap-2">
          <div className="flex items-center justify-between">
            <span className="label">
              <Term k="regressive">Alíquotas por prazo do aporte</Term>
            </span>
            {tableChanged && (
              <Button size="sm" variant="ghost" icon={<RotateCcw className="size-3" />} onClick={() => set({ table: DEFAULT_TABLE.map((b) => ({ ...b })) })}>
                Restaurar
              </Button>
            )}
          </div>
          <div className="overflow-hidden rounded-md border border-line">
            {value.table.map((b, i) => {
              const prev = i === 0 ? 0 : (value.table[i - 1].upToDays ?? 0) + 1
              return (
                <div key={i} className="flex items-center justify-between gap-3 border-b border-line px-3 py-1.5 last:border-b-0">
                  <span className="text-[12.5px] text-ink-2">
                    {b.upToDays === null ? `Acima de ${fmtNumber(prev - 1, 0)} dias` : i === 0 ? `Até ${b.upToDays} dias` : `${prev} a ${b.upToDays} dias`}
                  </span>
                  <div className="relative w-24">
                    <NumberInput
                      value={b.rate}
                      onChange={(r) => set({ table: value.table.map((x, j) => (j === i ? { ...x, rate: r ?? 0 } : x)) })}
                      className="h-7 pr-6"
                      ariaLabel={`Alíquota da faixa ${i + 1}`}
                    />
                    <span className="pointer-events-none absolute inset-y-0 right-2 flex items-center text-[12px] text-ink-3">%</span>
                  </div>
                </div>
              )
            })}
          </div>
          <p className="text-[11.5px] leading-snug text-ink-3">
            Fonte: {BR_REGRESSIVE_SOURCE.law} (
            <a className="underline decoration-dotted underline-offset-2 hover:text-ink-2" href={BR_REGRESSIVE_SOURCE.url} target="_blank" rel="noreferrer">
              texto no Planalto
            </a>
            ), conferida em {fmtDate(BR_REGRESSIVE_SOURCE.checkedAt)}. {BR_REGRESSIVE_SOURCE.note} As alíquotas são editáveis caso a lei mude.
          </p>
        </div>
      )}

      {value.regime !== 'none' && (
        <Field label="Momento da tributação">
          <Segmented
            value={value.timing}
            onChange={(timing) => set({ timing })}
            options={[
              { value: 'redemption', label: 'Em cada resgate', title: 'Cada resgate é tributado quando ocorre' },
              { value: 'maturity', label: 'Só no vencimento', title: 'Todo o imposto é recolhido no vencimento' },
            ]}
          />
        </Field>
      )}

      {showCosts && (
        <div className="grid grid-cols-2 gap-3">
          <Field label="Taxa de administração">
            <div className="relative">
              <NumberInput value={value.adminFee} onChange={(adminFee) => set({ adminFee })} placeholder="0" className="pr-14" />
              <span className="pointer-events-none absolute inset-y-0 right-2.5 flex items-center text-[12.5px] text-ink-3">% a.a.</span>
            </div>
          </Field>
          <Field label="Custos iniciais">
            <div className="relative">
              <NumberInput value={value.upfrontCosts} onChange={(upfrontCosts) => set({ upfrontCosts })} placeholder="0,00" className="pl-8" />
              <span className="pointer-events-none absolute inset-y-0 left-2.5 flex items-center text-[12.5px] text-ink-3">R$</span>
            </div>
          </Field>
        </div>
      )}
      {value.regime !== 'none' && (
        <p className="text-[11.5px] leading-snug text-ink-3">
          O imposto incide só sobre o rendimento. Com vários aportes, cada resgate consome primeiro os aportes mais antigos (
          <Term k="fifo">PEPS</Term>), e cada parcela usa a alíquota do prazo do seu aporte. Nenhuma regra é aplicada sem que você escolha o
          regime.
        </p>
      )}
    </div>
  )
}

/** Bloco de resultados líquidos de impostos. */
export function TaxResults({ r, warnings }: { r: InvestmentResult; warnings?: string[] }) {
  const f = useFmt()
  return (
    <div>
      <StatRow label="Capital investido" value={f.money(r.capital)} copy={f.moneyRaw(r.capital)} />
      <StatRow label="Rendimento bruto" value={f.money(r.grossGain)} tone={r.grossGain >= 0 ? 'pos' : 'neg'} copy={f.moneyRaw(r.grossGain)} />
      {r.adminFeeCost > 0 && <StatRow label="Custo da taxa de administração" value={f.money(-r.adminFeeCost)} tone="muted" />}
      {r.upfrontCosts > 0 && <StatRow label="Custos iniciais" value={f.money(-r.upfrontCosts)} tone="muted" />}
      <StatRow label="Imposto devido" value={f.money(-r.tax)} tone={r.tax > 0 ? 'neg' : 'muted'} copy={f.moneyRaw(r.tax)} />
      <StatRow label="Rendimento líquido" value={f.money(r.netGain)} tone={r.netGain >= 0 ? 'pos' : 'neg'} strong copy={f.moneyRaw(r.netGain)} />
      <StatRow label="Valor líquido final" value={f.money(r.finalNet)} strong copy={f.moneyRaw(r.finalNet)} />
      <StatRow label="Rentabilidade bruta acumulada" value={f.pct(r.grossReturn)} />
      <StatRow label="Rentabilidade líquida acumulada" value={f.pct(r.netReturn)} />
      <StatRow
        label={
          <span className="inline-flex items-center gap-1">
            Taxa efetiva equivalente após impostos
            <InfoTip>TIR anual dos fluxos líquidos (aportes, custos, resgates líquidos e imposto), base de 365 dias corridos.</InfoTip>
          </span>
        }
        value={r.netIrrAnnual === null ? '—' : `${f.pct(r.netIrrAnnual)} a.a.`}
        tone="accent"
        sub={r.netIrrMonthly === null ? undefined : `${f.pct(r.netIrrMonthly)} a.m.`}
        copy={r.netIrrAnnual === null ? undefined : f.pctRaw(r.netIrrAnnual)}
      />
      {r.grossIrrAnnual !== null && <StatRow label="TIR bruta (antes do IR)" value={`${f.pct(r.grossIrrAnnual)} a.a.`} />}
      {warnings && warnings.length > 0 && <div className="mt-2 text-[12px] text-warn">{warnings.join(' ')}</div>}
      {r.allocations.length > 0 && (
        <Disclosure label="Imposto por aporte" className="mt-3">
          <div className="scroll-x">
            <table className="num w-full min-w-[480px] text-[12px]">
              <thead className="text-ink-3">
                <tr className="border-b border-line">
                  <th className="py-1 text-left font-medium">Resgate (dia)</th>
                  <th className="py-1 text-left font-medium">Aporte (dia)</th>
                  <th className="py-1 text-right font-medium">Prazo</th>
                  <th className="py-1 text-right font-medium">Bruto</th>
                  <th className="py-1 text-right font-medium">Rendimento</th>
                  <th className="py-1 text-right font-medium">Alíquota</th>
                  <th className="py-1 text-right font-medium">IR</th>
                </tr>
              </thead>
              <tbody>
                {r.allocations.slice(0, 400).map((a, i) => (
                  <tr key={i} className="border-b border-line last:border-0">
                    <td className="py-1">{Math.round(a.redemptionDay)}</td>
                    <td className="py-1">{Math.round(a.lotDay)}</td>
                    <td className="py-1 text-right">{Math.round(a.days)} d</td>
                    <td className="py-1 text-right">{f.money(a.gross)}</td>
                    <td className="py-1 text-right">{f.money(a.gain)}</td>
                    <td className="py-1 text-right">{fmtNumber(a.rate * 100, 2)}%</td>
                    <td className="py-1 text-right">{f.money(a.tax)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            {r.allocations.length > 400 && <p className="mt-1 text-[12px] text-ink-3">Mostrando as primeiras 400 linhas.</p>}
          </div>
        </Disclosure>
      )}
    </div>
  )
}

/** Bloco "Ver cálculo": fórmula, valores substituídos e explicação. */
export function Formula({ lines, note }: { lines: { label?: string; expr: ReactNode }[]; note?: ReactNode }) {
  return (
    <div className="flex flex-col gap-2 rounded-md bg-subtle p-3">
      {lines.map((l, i) => (
        <div key={i}>
          {l.label && <div className="mb-0.5 text-[11.5px] font-medium text-ink-3">{l.label}</div>}
          <div className="num font-mono text-[12px] leading-relaxed break-words text-ink">{l.expr}</div>
        </div>
      ))}
      {note && <div className="text-[12.5px] leading-snug text-ink-2">{note}</div>}
    </div>
  )
}

/** Número com 6 casas para fórmulas. */
export function fx(x: number, d = 6): string {
  return fmtNumber(x, d, 2)
}
