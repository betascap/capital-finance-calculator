import { useMemo } from 'react'
import { Eraser, Plus, Sparkles, Trash2 } from 'lucide-react'
import { convertEffective, simulateInvestment, type InvestmentEvent } from '../../lib/finance'
import { monthsToText } from '../../lib/format'
import { newId } from '../../lib/storage'
import { useAutoHistory, useModuleState } from '../../state/store'
import { TimeChart } from '../../components/TimeChart'
import { defaultTaxConfig, normalizeTax, RateInput, TaxConfigEditor, TaxResults, toRegime, useFmt, type TaxConfig } from '../../components/finance-ui'
import {
  Button,
  Empty,
  Field,
  Headline,
  IconButton,
  Menu,
  Notice,
  NumberField,
  NumberInput,
  Panel,
  Segmented,
  SplitLayout,
  StatRow,
  Switch,
} from '../../components/ui'

interface Extra {
  id: string
  month: number | null
  kind: 'deposit' | 'withdrawal'
  amount: number | null
  all?: boolean
}

export interface InvestState {
  historyId: string | null
  initial: number | null
  monthly: number | null
  months: number | null
  rate: number | null
  rateUnit: 'month' | 'year'
  timing: 'begin' | 'end'
  extras: Extra[]
  taxOn: boolean
  tax: TaxConfig
}

export function initialInvest(): InvestState {
  return {
    historyId: null,
    initial: null,
    monthly: null,
    months: null,
    rate: null,
    rateUnit: 'year',
    timing: 'end',
    extras: [],
    taxOn: false,
    tax: defaultTaxConfig(),
  }
}

function normalize(raw: unknown): InvestState {
  const b = initialInvest()
  if (!raw || typeof raw !== 'object') return b
  const r = raw as Partial<InvestState>
  return { ...b, ...r, extras: Array.isArray(r.extras) ? r.extras : [], tax: normalizeTax(r.tax) }
}

const EXAMPLES: { label: string; hint: string; state: Partial<InvestState> }[] = [
  {
    label: 'CDB por 2 anos',
    hint: 'R$ 50 mil a 13% a.a., tabela regressiva',
    state: { initial: 50000, monthly: 0, months: 24, rate: 13, rateUnit: 'year', taxOn: true, tax: { ...defaultTaxConfig(), regime: 'regressive' } },
  },
  {
    label: 'Aportes mensais com resgate parcial',
    hint: 'R$ 1.000/mês por 5 anos, resgate de R$ 20 mil no mês 30',
    state: {
      initial: 5000,
      monthly: 1000,
      months: 60,
      rate: 12,
      rateUnit: 'year',
      extras: [{ id: 'x1', month: 30, kind: 'withdrawal', amount: 20000 }],
      taxOn: true,
      tax: { ...defaultTaxConfig(), regime: 'regressive' },
    },
  },
  {
    label: 'Fundo com taxa de administração',
    hint: 'R$ 100 mil a 14% a.a., taxa de 1% a.a., IR 15% fixo',
    state: {
      initial: 100000,
      monthly: 0,
      months: 36,
      rate: 14,
      rateUnit: 'year',
      taxOn: true,
      tax: { ...defaultTaxConfig(), regime: 'fixed', fixedRate: 15, adminFee: 1 },
    },
  },
]

const dayOf = (m: number) => (m * 365) / 12

export function InvestPage() {
  const [s, setS] = useModuleState('invest', initialInvest, normalize)
  const set = (p: Partial<InvestState>) => setS((prev) => ({ ...prev, ...p }))
  const f = useFmt()

  const calc = useMemo(() => {
    const M = s.months
    if (!M || M <= 0 || s.rate === null) return null
    if (M > 1200) return { error: 'Prazo máximo: 1.200 meses.' }
    if (!((s.initial ?? 0) > 0 || (s.monthly ?? 0) > 0 || s.extras.some((e) => e.kind === 'deposit' && (e.amount ?? 0) > 0)))
      return null
    const annual = s.rateUnit === 'year' ? s.rate / 100 : convertEffective(s.rate / 100, 'month', 'year')
    const events: InvestmentEvent[] = []
    if (s.initial) events.push({ day: 0, kind: 'deposit', amount: s.initial })
    if (s.monthly) {
      for (let k = 1; k <= M; k++) events.push({ day: dayOf(s.timing === 'begin' ? k - 1 : k), kind: 'deposit', amount: s.monthly })
    }
    for (const e of s.extras) {
      if (e.month === null || e.month < 0 || e.month > M) continue
      if ((e.amount ?? 0) > 0) events.push({ day: dayOf(e.month), kind: e.kind, amount: e.amount! })
    }
    const r = simulateInvestment({
      events,
      horizonDay: dayOf(M),
      annualRate: annual,
      adminFee: s.taxOn ? (s.tax.adminFee ?? 0) / 100 : 0,
      upfrontCosts: s.taxOn ? (s.tax.upfrontCosts ?? 0) : 0,
      regime: s.taxOn ? toRegime(s.tax) : { kind: 'none' },
      timing: s.tax.timing,
    })
    return r.ok ? { result: r.value, warnings: r.warnings, annual } : { error: r.error }
  }, [s])

  const result = calc && 'result' in calc ? calc.result : null

  useAutoHistory(
    'invest',
    s,
    setS,
    result
      ? {
          title: `Investimento por ${monthsToText(s.months ?? 0)}`,
          summary: `Líquido final ${f.money(result.finalNet)}`,
          flows: result.flows.map((x) => ({ time: (x.day * 12) / 365, amount: x.amount })),
          interest: result.grossGain,
          taxes: result.tax,
        }
      : null,
  )

  const chart = useMemo(() => {
    if (!result) return null
    const pts = result.series
    return {
      labels: pts.map((p) => String(Math.round((p.day * 12) / 365))),
      tip: pts.map((p) => `Mês ${Math.round(((p.day * 12) / 365) * 10) / 10} · dia ${p.day}`),
      series: [
        { key: 'g', label: s.taxOn ? 'Patrimônio bruto' : 'Patrimônio', type: 'area' as const, color: 'var(--chart-1)', values: pts.map((p) => p.gross) },
        ...(s.taxOn && s.tax.regime !== 'none'
          ? [{ key: 'n', label: 'Líquido de IR', type: 'line' as const, color: 'var(--chart-2)', values: pts.map((p) => p.net) }]
          : []),
        { key: 'i', label: 'Capital investido', type: 'line' as const, color: 'var(--ink-3)', dashed: true, values: pts.map((p) => p.invested) },
      ],
    }
  }, [result, s.taxOn, s.tax.regime])

  const setExtra = (id: string, p: Partial<Extra>) => set({ extras: s.extras.map((e) => (e.id === id ? { ...e, ...p } : e)) })

  const form = (
    <Panel bodyClassName="flex flex-col gap-4">
      <div className="grid grid-cols-2 gap-3">
        <NumberField label="Aporte inicial" prefix="R$" value={s.initial} onChange={(initial) => set({ initial })} placeholder="0,00" className="col-span-2 sm:col-span-1" />
        <NumberField label="Aporte mensal" prefix="R$" value={s.monthly} onChange={(monthly) => set({ monthly })} placeholder="0,00" className="col-span-2 sm:col-span-1" />
        <NumberField
          label="Prazo"
          suffix="meses"
          value={s.months}
          onChange={(months) => set({ months })}
          placeholder="0"
          hint={s.months ? monthsToText(s.months) : undefined}
        />
        <Field label="Rentabilidade bruta" term="effective">
          <RateInput
            value={s.rate}
            onChange={(rate) => set({ rate })}
            unit={s.rateUnit}
            onUnit={(u) => set({ rateUnit: u === 'month' ? 'month' : 'year' })}
            units={[
              { value: 'month', label: '% a.m.' },
              { value: 'year', label: '% a.a.' },
            ]}
          />
        </Field>
      </div>
      {!!s.monthly && (
        <Field label="Aportes mensais" term="timing">
          <Segmented
            value={s.timing}
            onChange={(timing) => set({ timing })}
            options={[
              { value: 'end', label: 'No fim de cada mês' },
              { value: 'begin', label: 'No início de cada mês' },
            ]}
          />
        </Field>
      )}

      <div className="flex flex-col gap-2">
        <div className="flex items-center justify-between">
          <span className="label">Aportes e resgates avulsos</span>
          <Button
            size="sm"
            variant="ghost"
            icon={<Plus className="size-3.5" />}
            onClick={() => set({ extras: [...s.extras, { id: newId(), month: null, kind: 'withdrawal', amount: null }] })}
          >
            Adicionar
          </Button>
        </div>
        {s.extras.length === 0 ? (
          <p className="text-[12px] text-ink-3">Opcional. Valores de resgate são brutos (antes do imposto).</p>
        ) : (
          <div className="flex flex-col gap-1.5">
            {s.extras.map((e) => (
              <div key={e.id} className="grid grid-cols-[72px_minmax(0,1fr)_minmax(0,1.2fr)_28px] items-center gap-1.5">
                <div className="relative">
                  <NumberInput value={e.month} onChange={(month) => setExtra(e.id, { month })} placeholder="mês" ariaLabel="Mês" className="pr-1" />
                </div>
                <Segmented
                  size="sm"
                  value={e.kind}
                  onChange={(kind) => setExtra(e.id, { kind })}
                  options={[
                    { value: 'deposit', label: 'Aporte' },
                    { value: 'withdrawal', label: 'Resgate' },
                  ]}
                  className="h-9!"
                />
                <NumberInput value={e.amount} onChange={(amount) => setExtra(e.id, { amount })} placeholder="R$ 0,00" ariaLabel="Valor" />

                <IconButton label="Remover" onClick={() => set({ extras: s.extras.filter((x) => x.id !== e.id) })}>
                  <Trash2 className="size-3.5" />
                </IconButton>
              </div>
            ))}
          </div>
        )}
      </div>

      <div className="flex flex-wrap gap-1.5">
        <Button size="sm" variant="ghost" icon={<Eraser className="size-3.5" />} onClick={() => setS(initialInvest())}>
          Limpar
        </Button>
      </div>

      <div className="border-t border-line pt-3">
        <Switch checked={s.taxOn} onChange={(taxOn) => set({ taxOn })} label="Considerar impostos" />
        {s.taxOn && (
          <div className="animate-fade mt-4">
            <TaxConfigEditor value={s.tax} onChange={(tax) => set({ tax })} />
          </div>
        )}
      </div>
    </Panel>
  )

  const res = (
    <Panel bodyClassName="p-5">
      {!calc ? (
        <Empty title="Informe aportes, prazo e rentabilidade">Simule aplicações com aportes e resgates, com ou sem imposto de renda.</Empty>
      ) : 'error' in calc && calc.error ? (
        <Notice tone="error">{calc.error}</Notice>
      ) : (
        result && (
          <div className="flex flex-col gap-5">
            <Headline
              label={s.taxOn ? 'Valor líquido no vencimento' : 'Valor no vencimento'}
              value={f.money(result.finalNet)}
              tone="accent"
              copy={f.moneyRaw(result.finalNet)}
              meta={`Após ${monthsToText(s.months ?? 0)}${s.taxOn && result.tax > 0 ? ` · IR de ${f.money(result.tax)}` : ''}`}
            />
            {s.taxOn ? (
              <TaxResults r={result} warnings={calc && 'warnings' in calc ? calc.warnings : undefined} />
            ) : (
              <div>
                <StatRow label="Capital investido" value={f.money(result.capital)} copy={f.moneyRaw(result.capital)} />
                <StatRow label="Total resgatado" value={f.money(result.totalGross)} copy={f.moneyRaw(result.totalGross)} />
                <StatRow label="Rendimento" value={f.money(result.grossGain)} tone={result.grossGain >= 0 ? 'pos' : 'neg'} strong copy={f.moneyRaw(result.grossGain)} />
                <StatRow label="Rentabilidade acumulada" value={f.pct(result.grossReturn)} />
                <StatRow label="TIR" term="irr" value={result.grossIrrAnnual === null ? '—' : `${f.pct(result.grossIrrAnnual)} a.a.`} />
              </div>
            )}
            {chart && <TimeChart title="Evolução patrimonial" labels={chart.labels} tipLabels={chart.tip} series={chart.series} format={(v) => f.money(v)} height={200} />}
            <p className="text-[11.5px] leading-snug text-ink-3">
              Prazos em dias corridos (mês = 365/12 dias). Rentabilidade bruta constante, efetiva ao ano. O saldo remanescente é resgatado no último mês.
            </p>
          </div>
        )
      )}
    </Panel>
  )

  return (
    <>
      <div className="mb-4 flex justify-end">
        <Menu
          label="Exemplos"
          icon={<Sparkles className="size-3.5" />}
          items={EXAMPLES.map((e) => ({ label: e.label, hint: e.hint, onSelect: () => setS({ ...initialInvest(), ...e.state }) }))}
        />
      </div>
      <SplitLayout
        form={form}
        result={res}
        summary={result ? { label: s.taxOn ? 'Valor líquido final' : 'Valor final', value: f.money(result.finalNet) } : null}
      />
    </>
  )
}
