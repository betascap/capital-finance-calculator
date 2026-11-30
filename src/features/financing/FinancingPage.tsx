import { useMemo, useState } from 'react'
import { Download, Eraser, Plus, Sparkles, Trash2 } from 'lucide-react'
import { buildSchedule, convertEffective, effectiveLoanCost, type AmortSystem, type ExtraPayment } from '../../lib/finance'
import { fmtNumber, monthsToText } from '../../lib/format'
import { downloadCsv, stamp } from '../../lib/csv'
import { newId } from '../../lib/storage'
import { useAutoHistory, useModuleState } from '../../state/store'
import { TimeChart } from '../../components/TimeChart'
import { PageHeader } from '../../components/Shell'
import { RateInput, useFmt } from '../../components/finance-ui'
import {
  Button,
  Disclosure,
  Empty,
  Field,
  Headline,
  IconButton,
  InfoTip,
  Menu,
  Notice,
  NumberField,
  NumberInput,
  Panel,
  Segmented,
  SplitLayout,
  StatRow,
  Switch,
  Term,
} from '../../components/ui'

interface ExtraRow {
  id: string
  period: number | null
  amount: number | null
  mode: 'term' | 'installment'
  /** Repetir a cada N meses (0 = só uma vez). */
  every: number | null
}

export interface FinancingState {
  historyId: string | null
  assetValue: number | null
  down: number | null
  downMode: 'value' | 'percent'
  months: number | null
  rate: number | null
  rateUnit: 'month' | 'year'
  system: AmortSystem
  upfrontCosts: number | null
  financedCosts: number | null
  monthlyFee: number | null
  extras: ExtraRow[]
  roundToCents: boolean
}

export function initialFinancing(): FinancingState {
  return {
    historyId: null,
    assetValue: null,
    down: null,
    downMode: 'value',
    months: null,
    rate: null,
    rateUnit: 'year',
    system: 'price',
    upfrontCosts: null,
    financedCosts: null,
    monthlyFee: null,
    extras: [],
    roundToCents: true,
  }
}

function normalize(raw: unknown): FinancingState {
  const b = initialFinancing()
  if (!raw || typeof raw !== 'object') return b
  const r = raw as Partial<FinancingState>
  return { ...b, ...r, extras: Array.isArray(r.extras) ? r.extras : [] }
}

const EXAMPLES: { label: string; hint: string; state: Partial<FinancingState> }[] = [
  {
    label: 'Imóvel pelo SAC',
    hint: 'R$ 600 mil, 20% de entrada, 360 meses a 11,5% a.a.',
    state: { assetValue: 600000, down: 20, downMode: 'percent', months: 360, rate: 11.5, rateUnit: 'year', system: 'sac', upfrontCosts: 18000, monthlyFee: 120 },
  },
  {
    label: 'Veículo pela Price',
    hint: 'R$ 120 mil, R$ 40 mil de entrada, 48× a 1,59% a.m.',
    state: { assetValue: 120000, down: 40000, downMode: 'value', months: 48, rate: 1.59, rateUnit: 'month', system: 'price', financedCosts: 1500 },
  },
  {
    label: 'Amortização extra anual',
    hint: 'SAC com R$ 30 mil por ano reduzindo o prazo',
    state: {
      assetValue: 500000,
      down: 100000,
      downMode: 'value',
      months: 240,
      rate: 10.5,
      rateUnit: 'year',
      system: 'sac',
      extras: [{ id: 'e1', period: 12, amount: 30000, mode: 'term', every: 12 }],
    },
  },
]

export function FinancingPage() {
  const [s, setS] = useModuleState('financing', initialFinancing, normalize)
  const set = (p: Partial<FinancingState>) => setS((prev) => ({ ...prev, ...p }))
  const f = useFmt()
  const [showAll, setShowAll] = useState(false)

  const downValue = s.downMode === 'percent' ? ((s.assetValue ?? 0) * (s.down ?? 0)) / 100 : (s.down ?? 0)
  const principal = (s.assetValue ?? 0) - downValue + (s.financedCosts ?? 0)
  const monthly = s.rate === null ? null : s.rateUnit === 'month' ? s.rate / 100 : convertEffective(s.rate / 100, 'year', 'month')

  const calc = useMemo(() => {
    if (!s.assetValue || !s.months || monthly === null) return null
    if (downValue >= s.assetValue) return { error: 'A entrada cobre todo o valor do bem: não há o que financiar.' }
    const extras: ExtraPayment[] = []
    for (const e of s.extras) {
      if (!e.period || !e.amount) continue
      const every = e.every && e.every > 0 ? e.every : 0
      for (let p = e.period; p <= s.months && extras.length < 2000; p += every || Infinity) extras.push({ period: p, amount: e.amount, mode: e.mode })
    }
    const r = buildSchedule({
      principal,
      rate: monthly,
      periods: s.months,
      system: s.system,
      extras,
      periodicFee: s.monthlyFee ?? 0,
      roundToCents: s.roundToCents,
    })
    if (!r.ok) return { error: r.error }
    const netReceived = (s.assetValue ?? 0) - downValue - (s.upfrontCosts ?? 0)
    const cost = effectiveLoanCost(netReceived, r.value.rows, 1)
    return { schedule: r.value, cost: cost.ok ? cost.value : null, costError: cost.ok ? null : cost.error, netReceived }
  }, [s, monthly, principal, downValue])

  const sch = calc && 'schedule' in calc ? calc.schedule : null

  useAutoHistory(
    'financing',
    s,
    setS,
    sch
      ? {
          title: `${s.system === 'price' ? 'Price' : s.system === 'sac' ? 'SAC' : 'Pagamento único'} · ${f.money(principal)} em ${s.months}×`,
          summary: s.system === 'bullet' ? `Pagamento final ${f.money(sch.lastPayment)}` : `1ª parcela ${f.money(sch.firstPayment)}`,
          // Perspectiva da compra: entrada + custos à vista hoje, depois parcelas.
          flows: [
            { time: 0, amount: -(downValue + (s.upfrontCosts ?? 0)) },
            ...sch.rows.map((r) => ({ time: r.period, amount: -r.total })),
          ],
          interest: sch.totalInterest,
        }
      : null,
  )

  const chart = useMemo(() => {
    if (!sch) return null
    const rows = sch.rows
    const step = Math.max(1, Math.ceil(rows.length / 180))
    const pick = rows.filter((_, i) => i % step === 0 || i === rows.length - 1)
    return {
      labels: pick.map((r) => String(r.period)),
      tip: pick.map((r) => `Mês ${r.period}${step > 1 ? ` (a cada ${step})` : ''}`),
      balance: [
        { key: 'b', label: 'Saldo devedor', type: 'area' as const, color: 'var(--chart-1)', values: pick.map((r) => r.balance) },
        { key: 'c', label: 'Amortização acumulada', type: 'line' as const, color: 'var(--ink-3)', dashed: true, values: pick.map((r) => r.cumulativeAmortization) },
      ],
      composition:
        s.system === 'bullet'
          ? null
          : [
              { key: 'a', label: 'Amortização', type: 'bar' as const, color: 'var(--chart-2)', values: pick.map((r) => r.amortization) },
              { key: 'j', label: 'Juros', type: 'bar' as const, color: 'var(--neg)', values: pick.map((r) => r.interest) },
            ],
    }
  }, [sch, s.system])

  const setExtra = (id: string, p: Partial<ExtraRow>) => set({ extras: s.extras.map((e) => (e.id === id ? { ...e, ...p } : e)) })

  const exportCsv = () => {
    if (!sch) return
    downloadCsv(`financiamento-${s.system}-${stamp()}`, [
      ['Período', 'Parcela', 'Juros', 'Amortização', 'Amortização extra', 'Custos', 'Desembolso', 'Saldo devedor', 'Amortização acumulada'],
      ...sch.rows.map((r) => [r.period, r.payment, r.interest, r.amortization, r.extra, r.fee, r.total, r.balance, r.cumulativeAmortization]),
      [],
      ['Total pago', sch.totalPaid],
      ['Total de juros', sch.totalInterest],
    ])
  }

  const form = (
    <Panel bodyClassName="flex flex-col gap-4">
      <Field label="Sistema de amortização">
        <Segmented
          value={s.system}
          onChange={(system) => set({ system })}
          options={[
            { value: 'price', label: 'Price' },
            { value: 'sac', label: 'SAC' },
            { value: 'bullet', label: 'Pagamento único' },
          ]}
        />
      </Field>
      <div className="grid grid-cols-2 gap-3">
        <NumberField label="Valor do bem" prefix="R$" value={s.assetValue} onChange={(assetValue) => set({ assetValue })} placeholder="0,00" className="col-span-2 sm:col-span-1" />
        <Field
          label="Entrada"
          className="col-span-2 sm:col-span-1"
          aside={
            <Segmented
              size="sm"
              value={s.downMode}
              onChange={(downMode) => {
                const v = s.assetValue ?? 0
                const converted = s.down === null || !v ? s.down : downMode === 'percent' ? (s.down / v) * 100 : (s.down * v) / 100
                set({ downMode, down: converted })
              }}
              options={[
                { value: 'value', label: 'R$' },
                { value: 'percent', label: '%' },
              ]}
              className="h-6!"
            />
          }
        >
          <NumberInput value={s.down} onChange={(down) => set({ down })} placeholder={s.downMode === 'value' ? '0,00' : '0'} ariaLabel="Entrada" />
        </Field>
        <NumberField label="Prazo" suffix="meses" value={s.months} onChange={(months) => set({ months })} placeholder="0" hint={s.months ? monthsToText(s.months) : undefined} />
        <Field label="Taxa de juros" term="effective">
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

      <div className="rounded-md bg-subtle px-3 py-2 text-[12.5px] text-ink-2">
        Valor financiado: <span className="num font-medium text-ink">{f.money(Math.max(0, principal))}</span>
        {monthly !== null && (
          <span className="text-ink-3">
            {' '}
            · {s.rateUnit === 'year' ? `${f.pct(monthly)} a.m.` : `${f.pct(convertEffective(monthly, 'month', 'year'))} a.a.`} efetiva
          </span>
        )}
      </div>

      <Disclosure label="Custos adicionais" defaultOpen={!!(s.upfrontCosts || s.financedCosts || s.monthlyFee)}>
        <div className="grid grid-cols-2 gap-3">
          <NumberField label="Pagos à vista" prefix="R$" value={s.upfrontCosts} onChange={(upfrontCosts) => set({ upfrontCosts })} placeholder="0,00" hint="ITBI, avaliação, registro" />
          <NumberField label="Incorporados ao saldo" prefix="R$" value={s.financedCosts} onChange={(financedCosts) => set({ financedCosts })} placeholder="0,00" hint="Somados ao valor financiado" />
          <NumberField label="Mensais" prefix="R$" value={s.monthlyFee} onChange={(monthlyFee) => set({ monthlyFee })} placeholder="0,00" hint="Seguros e tarifas" />
        </div>
      </Disclosure>

      <Disclosure label="Amortizações extraordinárias" defaultOpen={s.extras.length > 0}>
        <div className="flex flex-col gap-2">
          {s.extras.map((e) => (
            <div key={e.id} className="flex flex-col gap-2 rounded-md border border-line p-2.5">
              <div className="grid grid-cols-[1fr_1.4fr_1fr_28px] items-end gap-1.5">
                <NumberField label="Mês" value={e.period} onChange={(period) => setExtra(e.id, { period })} placeholder="12" />
                <NumberField label="Valor" prefix="R$" value={e.amount} onChange={(amount) => setExtra(e.id, { amount })} placeholder="0,00" />
                <NumberField label="Repetir a cada" value={e.every} onChange={(every) => setExtra(e.id, { every })} placeholder="—" suffix="m" />
                <IconButton label="Remover" className="mb-1" onClick={() => set({ extras: s.extras.filter((x) => x.id !== e.id) })}>
                  <Trash2 className="size-3.5" />
                </IconButton>
              </div>
              <Segmented
                size="sm"
                value={e.mode}
                onChange={(mode) => setExtra(e.id, { mode })}
                options={[
                  { value: 'term', label: 'Reduzir prazo' },
                  { value: 'installment', label: 'Reduzir parcela' },
                ]}
              />
            </div>
          ))}
          <Button
            size="sm"
            variant="ghost"
            icon={<Plus className="size-3.5" />}
            className="self-start"
            onClick={() => set({ extras: [...s.extras, { id: newId(), period: null, amount: null, mode: 'term', every: null }] })}
          >
            Adicionar amortização
          </Button>
        </div>
      </Disclosure>

      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-line pt-3">
        <Switch checked={s.roundToCents} onChange={(roundToCents) => set({ roundToCents })} label="Arredondar ao centavo a cada mês" />
        <Button size="sm" variant="ghost" icon={<Eraser className="size-3.5" />} onClick={() => setS(initialFinancing())}>
          Limpar
        </Button>
      </div>
    </Panel>
  )

  const rows = sch ? (showAll ? sch.rows : sch.rows.slice(0, 24)) : []

  const result = (
    <div className="flex flex-col gap-4">
      <Panel bodyClassName="p-5">
        {!calc ? (
          <Empty title="Informe valor, prazo e taxa">Compare Price, SAC e pagamento único, com custos e amortizações extras.</Empty>
        ) : 'error' in calc && calc.error ? (
          <Notice tone="error">{calc.error}</Notice>
        ) : (
          sch && (
            <div className="flex flex-col gap-5">
              {s.system === 'bullet' ? (
                <Headline label="Pagamento no vencimento" term="bullet" value={f.money(sch.lastPayment)} tone="accent" copy={f.moneyRaw(sch.lastPayment)} meta={`Em ${monthsToText(sch.periods)}`} />
              ) : (
                <Headline
                  label={s.system === 'price' ? 'Parcela' : 'Primeira parcela'}
                  term={s.system}
                  value={f.money(sch.firstPayment)}
                  tone="accent"
                  copy={f.moneyRaw(sch.firstPayment)}
                  meta={
                    s.system === 'sac' || s.extras.length
                      ? `Última: ${f.money(sch.lastPayment)} · ${sch.periods} parcelas${s.monthlyFee ? ` · + ${f.money(s.monthlyFee)}/mês de custos` : ''}`
                      : `${sch.periods} parcelas${s.monthlyFee ? ` · + ${f.money(s.monthlyFee)}/mês de custos` : ''}`
                  }
                />
              )}
              <div>
                <StatRow label="Valor financiado" value={f.money(principal)} copy={f.moneyRaw(principal)} />
                <StatRow label="Total pago" sub="Parcelas, amortizações extras e custos mensais" value={f.money(sch.totalPaid)} copy={f.moneyRaw(sch.totalPaid)} />
                <StatRow label="Total de juros" value={f.money(sch.totalInterest)} tone="neg" strong copy={f.moneyRaw(sch.totalInterest)} />
                {sch.totalExtras > 0 && <StatRow label="Amortizações extras" value={f.money(sch.totalExtras)} />}
                {sch.totalFees > 0 && <StatRow label="Custos mensais (total)" value={f.money(sch.totalFees)} />}
                {sch.periods < (s.months ?? 0) && <StatRow label="Prazo efetivo" value={`${sch.periods} meses`} sub={`${(s.months ?? 0) - sch.periods} meses a menos`} tone="pos" />}
                <StatRow
                  label={
                    <span className="inline-flex items-center gap-1">
                      <Term k="effectiveCost">Taxa efetiva do fluxo</Term>
                      <InfoTip>
                        TIR do fluxo completo do ponto de vista de quem toma o crédito: recebe o valor financiado líquido dos custos à vista e
                        paga parcelas, extras e custos mensais. Não é o CET regulatório.
                      </InfoTip>
                    </span>
                  }
                  value={calc && 'cost' in calc && calc.cost ? `${f.pct(calc.cost.annual)} a.a.` : '—'}
                  sub={calc && 'cost' in calc && calc.cost ? `${f.pct(calc.cost.perPeriod)} a.m.` : (calc as { costError?: string }).costError}
                  tone="accent"
                />
              </div>
              {chart && <TimeChart title="Evolução do saldo devedor" labels={chart.labels} tipLabels={chart.tip} series={chart.balance} format={(v) => f.money(v)} height={190} />}
              {chart?.composition && (
                <TimeChart title="Composição das parcelas" labels={chart.labels} tipLabels={chart.tip} series={chart.composition} format={(v) => f.money(v)} height={170} />
              )}
            </div>
          )
        )}
      </Panel>

      {sch && (
        <Panel
          title="Tabela de amortização"
          actions={
            <Button size="sm" variant="ghost" icon={<Download className="size-3.5" />} onClick={exportCsv}>
              CSV
            </Button>
          }
          bodyClassName="p-0"
        >
          <div className="scroll-x">
            <table className="num w-full min-w-[620px] text-[12.5px]">
              <thead>
                <tr className="border-b border-line text-right text-[11.5px] text-ink-3">
                  <th className="py-2 pl-4 text-left font-medium">Mês</th>
                  <th className="py-2 font-medium">Parcela</th>
                  <th className="py-2 font-medium">Juros</th>
                  <th className="py-2 font-medium">Amortização</th>
                  {sch.totalExtras > 0 && <th className="py-2 font-medium">Extra</th>}
                  <th className="py-2 font-medium">Amort. acumulada</th>
                  <th className="py-2 pr-4 font-medium">Saldo devedor</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.period} className="border-b border-line text-right last:border-b-0">
                    <td className="py-1.5 pl-4 text-left text-ink-3">{r.period}</td>
                    <td className="py-1.5">{f.moneyRaw(r.payment)}</td>
                    <td className="py-1.5 text-ink-2">{f.moneyRaw(r.interest)}</td>
                    <td className="py-1.5 text-ink-2">{f.moneyRaw(r.amortization)}</td>
                    {sch.totalExtras > 0 && <td className="py-1.5 text-pos">{r.extra ? f.moneyRaw(r.extra) : '—'}</td>}
                    <td className="py-1.5 text-ink-2">{f.moneyRaw(r.cumulativeAmortization)}</td>
                    <td className="py-1.5 pr-4 font-medium">{f.moneyRaw(r.balance)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {sch.rows.length > 24 && (
            <div className="border-t border-line px-4 py-2">
              <Button size="sm" variant="ghost" onClick={() => setShowAll(!showAll)}>
                {showAll ? 'Mostrar só os primeiros 24 meses' : `Mostrar todos os ${fmtNumber(sch.rows.length, 0)} meses`}
              </Button>
            </div>
          )}
          {s.system === 'bullet' && (
            <p className="border-t border-line px-4 py-2 text-[11.5px] text-ink-3">No pagamento único os juros são capitalizados: a amortização fica negativa até o vencimento.</p>
          )}
        </Panel>
      )}
    </div>
  )

  return (
    <>
      <PageHeader
        title="Financiamentos"
        description="Price, SAC e pagamento único, com custos, amortizações extras e taxa efetiva do fluxo completo."
        actions={
          <Menu
            label="Exemplos"
            icon={<Sparkles className="size-3.5" />}
            items={EXAMPLES.map((e) => ({ label: e.label, hint: e.hint, onSelect: () => setS({ ...initialFinancing(), ...e.state }) }))}
          />
        }
      />
      <SplitLayout
        form={form}
        result={result}
        summary={
          sch
            ? s.system === 'bullet'
              ? { label: 'Pagamento no vencimento', value: f.money(sch.lastPayment) }
              : { label: s.system === 'price' ? 'Parcela' : '1ª parcela', value: f.money(sch.firstPayment) }
            : null
        }
      />
    </>
  )
}
