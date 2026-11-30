import { useMemo, useState, type ClipboardEvent } from 'react'
import {
  ArrowDownUp,
  ArrowLeftRight,
  ClipboardPaste,
  Copy,
  Download,
  Eraser,
  ListPlus,
  Plus,
  Sparkles,
  Trash2,
  Wand2,
} from 'lucide-react'
import { addMonths, isIsoDate, todayIso, UNIT_LABEL, UNIT_MONTHS, UNIT_SUFFIX } from '../../lib/finance'
import { fmtDate, fmtNumber, parseDate } from '../../lib/format'
import { downloadCsv, stamp } from '../../lib/csv'
import { newId } from '../../lib/storage'
import type { PasteResult } from '../../lib/paste'
import { useAutoHistory, useModuleState } from '../../state/store'
import { TimeChart } from '../../components/TimeChart'
import { PageHeader } from '../../components/Shell'
import { FREQ_OPTIONS, RATE_UNIT_OPTIONS, useFmt } from '../../components/finance-ui'
import {
  Button,
  cx,
  Field,
  focusNext,
  Headline,
  IconButton,
  InfoTip,
  Menu,
  Notice,
  NumberInput,
  Panel,
  ResultSection,
  Segmented,
  Select,
  StatRow,
  Term,
} from '../../components/ui'
import { computeCashflow, net, type CfRow, type CfState, type Freq } from './compute'
import { GeneratorDialog, PasteDialog, type GeneratedRow } from './dialogs'

const emptyRow = (period: number | null, date = ''): CfRow => ({
  id: newId(),
  period,
  date,
  description: '',
  inflow: null,
  outflow: null,
  rate: null,
})

export function initialCashflow(): CfState {
  return {
    historyId: null,
    mode: 'period',
    periodUnit: 'month',
    rateUnit: 'month',
    baseRate: null,
    correction: null,
    rows: [emptyRow(0), emptyRow(1), emptyRow(2)],
  }
}

function normalize(raw: unknown): CfState {
  const b = initialCashflow()
  if (!raw || typeof raw !== 'object') return b
  const r = raw as Partial<CfState>
  return {
    ...b,
    ...r,
    rows: Array.isArray(r.rows) ? r.rows.map((x) => ({ ...emptyRow(null), ...x })) : b.rows,
  }
}

function seqRows(n: number, f: (i: number) => Partial<CfRow>): CfRow[] {
  return Array.from({ length: n }, (_, i) => ({ ...emptyRow(i), ...f(i) }))
}

const EXAMPLES: { label: string; hint: string; state: () => Partial<CfState> }[] = [
  {
    label: 'Projeto de investimento',
    hint: 'Investimento de R$ 100 mil com retornos crescentes',
    state: () => ({
      mode: 'period',
      periodUnit: 'year',
      rateUnit: 'year',
      baseRate: 12,
      rows: [
        { ...emptyRow(0), description: 'Investimento', outflow: 100000 },
        { ...emptyRow(1), inflow: 22000 },
        { ...emptyRow(2), inflow: 28000 },
        { ...emptyRow(3), inflow: 34000 },
        { ...emptyRow(4), inflow: 38000 },
        { ...emptyRow(5), inflow: 40000, description: 'Inclui valor residual' },
      ],
    }),
  },
  {
    label: 'Compra de imóvel na planta',
    hint: 'Entrada, 36 parcelas reajustadas e reforços anuais',
    state: () => ({
      mode: 'period',
      periodUnit: 'month',
      rateUnit: 'year',
      baseRate: 11,
      correction: null,
      rows: [
        { ...emptyRow(0), description: 'Entrada', outflow: 60000 },
        ...seqRows(36, (i) => ({
          period: i + 1,
          description: `Parcela ${i + 1}/36`,
          outflow: Math.round(3000 * Math.pow(1.05, Math.floor(i / 12)) * 100) / 100,
        })),
        ...[12, 24, 36].map((p) => ({ ...emptyRow(p), description: 'Reforço anual', outflow: 25000 })),
        { ...emptyRow(36), description: 'Chaves (saldo)', outflow: 180000 },
      ].sort((a, b) => (a.period ?? 0) - (b.period ?? 0)),
    }),
  },
  {
    label: 'Taxas diferentes ao longo do tempo',
    hint: 'Recebimentos descontados a 1% a.m. no 1º ano e 0,8% a.m. depois',
    state: () => ({
      mode: 'period',
      periodUnit: 'month',
      rateUnit: 'month',
      baseRate: 1,
      rows: seqRows(24, (i) => ({ period: i + 1, inflow: 5000, rate: i === 12 ? 0.8 : null, description: i === 12 ? 'Taxa muda a partir daqui' : '' })),
    }),
  },
  {
    label: 'Fluxo com datas irregulares',
    hint: 'XIRR e XNPV (exemplo da documentação do Excel)',
    state: () => ({
      mode: 'date',
      rateUnit: 'year',
      baseRate: 9,
      rows: [
        { ...emptyRow(null, '2008-01-01'), outflow: 10000 },
        { ...emptyRow(null, '2008-03-01'), inflow: 2750 },
        { ...emptyRow(null, '2008-10-30'), inflow: 4250 },
        { ...emptyRow(null, '2009-02-15'), inflow: 3250 },
        { ...emptyRow(null, '2009-04-01'), inflow: 2750 },
      ],
    }),
  },
  {
    label: 'Fluxo com duas TIRs',
    hint: 'Saída, entrada e nova saída (−100, +230, −132)',
    state: () => ({
      mode: 'period',
      periodUnit: 'year',
      rateUnit: 'year',
      baseRate: 15,
      rows: [
        { ...emptyRow(0), outflow: 100 },
        { ...emptyRow(1), inflow: 230 },
        { ...emptyRow(2), outflow: 132 },
      ],
    }),
  },
]

export function CashflowPage() {
  const [s, setS] = useModuleState('cashflow', initialCashflow, normalize)
  const set = (p: Partial<CfState>) => setS((prev) => ({ ...prev, ...p }))
  const f = useFmt()
  const [genOpen, setGenOpen] = useState(false)
  const [paste, setPaste] = useState<{ open: boolean; text: string }>({ open: false, text: '' })
  const calc = useMemo(() => computeCashflow(s), [s])
  const isDate = s.mode === 'date'
  const unit = UNIT_LABEL[s.periodUnit]
  const rateSuffix = UNIT_SUFFIX[s.rateUnit]

  const setRow = (id: string, p: Partial<CfRow>) => setS((prev) => ({ ...prev, rows: prev.rows.map((r) => (r.id === id ? { ...r, ...p } : r)) }))
  const nextSlot = (rows: CfRow[]) => {
    const last = rows[rows.length - 1]
    if (isDate) return emptyRow(null, last && isIsoDate(last.date) ? addMonths(last.date, 1) : todayIso())
    return emptyRow(last && last.period !== null ? last.period + 1 : 0)
  }
  const addRow = () => setS((prev) => ({ ...prev, rows: [...prev.rows, nextSlot(prev.rows)] }))
  const duplicate = (id: string) =>
    setS((prev) => {
      const i = prev.rows.findIndex((r) => r.id === id)
      const copy = { ...prev.rows[i], id: newId() }
      return { ...prev, rows: [...prev.rows.slice(0, i + 1), copy, ...prev.rows.slice(i + 1)] }
    })
  const remove = (id: string) => setS((prev) => ({ ...prev, rows: prev.rows.filter((r) => r.id !== id) }))
  const sortRows = () =>
    setS((prev) => ({
      ...prev,
      rows: [...prev.rows].sort((a, b) =>
        isDate ? (a.date || '9999').localeCompare(b.date || '9999') : (a.period ?? Infinity) - (b.period ?? Infinity),
      ),
    }))
  const invert = () => setS((prev) => ({ ...prev, rows: prev.rows.map((r) => ({ ...r, inflow: r.outflow, outflow: r.inflow })) }))

  const switchMode = (mode: 'period' | 'date') => {
    if (mode === s.mode) return
    const base = calc.baseDate ?? todayIso()
    setS((prev) => ({
      ...prev,
      mode,
      rows: prev.rows.map((r) =>
        mode === 'date'
          ? { ...r, date: r.period !== null ? addMonths(base, Math.round(r.period * UNIT_MONTHS[prev.periodUnit])) : r.date }
          : { ...r, period: isIsoDate(r.date) ? Math.round(((calc.byId.get(r.id)?.months ?? 0) / UNIT_MONTHS[prev.periodUnit]) * 100) / 100 : r.period },
      ),
    }))
  }

  const applyGenerated = (rows: GeneratedRow[], replace: boolean) => {
    const base = calc.baseDate ?? todayIso()
    const created = rows.map((g) => ({
      ...emptyRow(isDate ? null : g.period, isDate ? addMonths(base, g.period) : ''),
      description: g.description,
      inflow: g.amount > 0 ? g.amount : null,
      outflow: g.amount < 0 ? -g.amount : null,
    }))
    setS((prev) => {
      const keep = replace ? [] : prev.rows.filter((r) => net(r) !== 0 || r.description || r.rate !== null)
      const merged = [...keep, ...created]
      merged.sort((a, b) => (isDate ? a.date.localeCompare(b.date) : (a.period ?? 0) - (b.period ?? 0)))
      return { ...prev, rows: merged }
    })
  }

  const applyPaste = (p: PasteResult, replace: boolean) => {
    setS((prev) => {
      const useDates = p.hasDates
      const startPeriod = replace ? 0 : (prev.rows.reduce((m, r) => Math.max(m, r.period ?? -1), -1) + 1)
      const rows = p.rows.map((r, i) => ({
        ...emptyRow(useDates ? null : (r.period ?? startPeriod + i), r.date ?? ''),
        description: r.description,
        inflow: r.inflow,
        outflow: r.outflow,
      }))
      const keep = replace ? [] : prev.rows.filter((r) => net(r) !== 0 || r.description || r.rate !== null)
      return { ...prev, mode: useDates ? 'date' : prev.mode, rows: [...keep, ...rows] }
    })
  }

  const exportCsv = () => {
    downloadCsv(`fluxo-de-caixa-${stamp()}`, [
      [isDate ? 'Data' : 'Período', 'Descrição', 'Entrada', 'Saída', 'Líquido', `Taxa (% ${rateSuffix})`, 'Fator de desconto', 'Valor presente'],
      ...s.rows.map((r) => {
        const c = calc.byId.get(r.id)
        return [isDate ? fmtDate(r.date) : r.period, r.description, r.inflow, r.outflow, c?.amount ?? net(r), c?.rate !== null && c?.rate !== undefined ? c.rate * 100 : r.rate, c?.factor ?? null, c?.pv ?? null]
      }),
      [],
      ['VPL', calc.npv?.ok ? calc.npv.value.npv : ''],
      ['TIR (a.a.)', calc.irrAnnual !== null ? calc.irrAnnual * 100 : ''],
    ])
  }

  /* ---------- Gráfico: entradas e saídas por período + acumulado */
  const chart = useMemo(() => {
    if (calc.sorted.length < 2) return null
    const groups = new Map<number, { label: string; tip: string; inn: number; out: number }>()
    for (const c of calc.sorted) {
      const key = c.tableTime
      const g = groups.get(key) ?? {
        label: isDate ? fmtDate(addDays(calc.baseDate!, c.tableTime)).slice(0, 8) : fmtNumber(c.tableTime, 2, 0),
        tip: isDate ? fmtDate(addDays(calc.baseDate!, c.tableTime)) : `${cap(unit)} ${fmtNumber(c.tableTime, 2, 0)}`,
        inn: 0,
        out: 0,
      }
      if (c.amount > 0) g.inn += c.amount
      else g.out += c.amount
      groups.set(key, g)
    }
    const arr = [...groups.values()]
    if (arr.length > 600) return null
    let acc = 0
    const cum = arr.map((g) => (acc += g.inn + g.out))
    return {
      labels: arr.map((g) => g.label),
      tip: arr.map((g) => g.tip),
      series: [
        { key: 'in', label: 'Entradas', type: 'bar' as const, color: 'var(--pos)', values: arr.map((g) => g.inn || null) },
        { key: 'out', label: 'Saídas', type: 'bar' as const, color: 'var(--neg)', values: arr.map((g) => g.out || null) },
        { key: 'cum', label: 'Acumulado', type: 'line' as const, color: 'var(--ink-2)', values: cum },
      ],
    }
  }, [calc, isDate, unit])

  const npv = calc.npv?.ok ? calc.npv.value : null
  useAutoHistory(
    'cashflow',
    s,
    setS,
    calc.sorted.some((c) => c.amount !== 0) && (npv || calc.irrAnnual !== null)
      ? {
          title: `Fluxo de caixa · ${calc.sorted.filter((c) => c.amount !== 0).length} fluxos`,
          summary: npv ? `VPL ${f.money(npv.npv)}` : `TIR ${f.pct(calc.irrAnnual)} a.a.`,
          flows: calc.sorted.filter((c) => c.amount !== 0).map((c) => ({ time: c.months, amount: c.amount })),
        }
      : null,
  )

  const periodLabel = (t: number | null) =>
    t === null ? '—' : isDate ? `${fmtDate(addDays(calc.baseDate!, t))} (${fmtNumber(t, 0)} dias)` : `${cap(unit)} ${fmtNumber(t, 2, 0)}`

  const onTablePaste = (e: ClipboardEvent) => {
    const text = e.clipboardData.getData('text')
    if (/[\t\n]/.test(text.trim())) {
      e.preventDefault()
      setPaste({ open: true, text })
    }
  }

  /* ---------- Resultados */
  const results = (
    <div className="flex flex-col gap-4">
      <Panel bodyClassName="p-5">
        {calc.sorted.every((c) => c.amount === 0) ? (
          <div className="text-[13px] text-ink-3">Preencha entradas e saídas na tabela. Os indicadores aparecem aqui.</div>
        ) : (
          <div className="flex flex-col gap-4">
            {npv ? (
              <Headline
                label="Valor presente líquido (VPL)"
                term="npv"
                value={f.money(npv.npv)}
                tone={npv.npv >= 0 ? 'pos' : 'neg'}
                copy={f.moneyRaw(npv.npv)}
                meta={`Na data-base, à taxa de desconto informada${calc.sorted.some((c, i) => i > 0 && c.rate !== calc.sorted[0].rate) ? ' (taxas variáveis)' : ''}.`}
              />
            ) : (
              <Notice>{calc.npv && !calc.npv.ok ? calc.npv.error : 'Informe a taxa de desconto para calcular o VPL.'}</Notice>
            )}
            <div>
              {npv && (
                <>
                  <StatRow label="VP das entradas" value={f.money(npv.pvIn)} tone="pos" copy={f.moneyRaw(npv.pvIn)} />
                  <StatRow label="VP das saídas" value={f.money(-npv.pvOut)} tone="neg" copy={f.moneyRaw(-npv.pvOut)} />
                  <StatRow
                    label="Valor futuro"
                    sub={`Na data do último fluxo: ${periodLabel(calc.sorted[calc.sorted.length - 1].tableTime)}`}
                    value={f.money(npv.fvAtEnd)}
                    copy={f.moneyRaw(npv.fvAtEnd)}
                  />
                </>
              )}
              {isDate && calc.xnpv !== null && (
                <StatRow label="XNPV" term="xnpv" sub="Taxa anual equivalente, base 365 dias" value={f.money(calc.xnpv)} copy={f.moneyRaw(calc.xnpv)} />
              )}
              <StatRow
                label={isDate ? 'TIR (XIRR)' : 'TIR'}
                term={isDate ? 'xirr' : 'irr'}
                value={
                  calc.irr?.ok
                    ? isDate
                      ? `${f.pct(calc.irrAnnual)} a.a.`
                      : `${f.pct(calc.irrPerPeriod)} ${UNIT_SUFFIX[s.periodUnit]}`
                    : '—'
                }
                tone="accent"
                strong
                sub={
                  calc.irr?.ok
                    ? isDate
                      ? `${f.pct(calc.irrMonthly)} a.m. equivalente`
                      : s.periodUnit === 'year'
                        ? `${f.pct(calc.irrMonthly)} a.m. equivalente`
                        : `${f.pct(calc.irrAnnual)} a.a. equivalente`
                    : calc.irr && !calc.irr.ok
                      ? calc.irr.error
                      : 'Exige entradas e saídas'
                }
                copy={calc.irr?.ok ? f.pctRaw(isDate ? calc.irrAnnual! : calc.irrPerPeriod!) : undefined}
              />
              <StatRow
                label="Payback simples"
                term="payback"
                value={paybackText(calc.paybackSimple, periodLabel)}
                sub={calc.paybackSimple.interpolated !== null && !isDate ? `≈ ${fmtNumber(calc.paybackSimple.interpolated, 2)} ${PLURAL[s.periodUnit]} (interpolado)` : undefined}
              />
              {calc.paybackDiscounted && (
                <StatRow
                  label="Payback descontado"
                  term="discountedPayback"
                  value={paybackText(calc.paybackDiscounted, periodLabel)}
                  sub={
                    calc.paybackDiscounted.interpolated !== null && !isDate
                      ? `≈ ${fmtNumber(calc.paybackDiscounted.interpolated, 2)} ${PLURAL[s.periodUnit]} (interpolado)`
                      : undefined
                  }
                />
              )}
              {calc.pi !== null && <StatRow label="Índice de lucratividade" term="pi" value={fmtNumber(calc.pi, 4)} />}
              <StatRow label="Total de entradas" value={f.money(calc.totalIn)} />
              <StatRow label="Total de saídas" value={f.money(-calc.totalOut)} />
              <StatRow label="Total nominal líquido" value={f.money(calc.totalIn - calc.totalOut)} strong />
              {!!s.correction && npv && <StatRow label="Total líquido corrigido" value={f.money(npv.totalNet)} sub="Após correção monetária" />}
            </div>
            {calc.irr?.ok && calc.irr.warnings.length > 0 && (
              <Notice tone="warn">
                {calc.irr.warnings.join(' ')}
                {calc.irr.value.roots.length > 1 && (
                  <div className="mt-1 font-medium">
                    TIRs encontradas:{' '}
                    {calc.irr.value.roots
                      .map((r) => (isDate ? `${f.pct(r)} a.a.` : `${f.pct(r)} ${UNIT_SUFFIX[s.periodUnit]}`))
                      .join(' · ')}
                  </div>
                )}
              </Notice>
            )}
            {calc.paybackSimple.relapses && <Notice tone="warn">O acumulado volta a ficar negativo depois do payback.</Notice>}
            <p className="text-[11.5px] leading-snug text-ink-3">
              A taxa de desconto (seu custo de oportunidade) é usada no VPL. A TIR é a taxa que zera o VPL e depende só dos fluxos. Cada taxa
              da tabela vale para o intervalo entre o fluxo anterior e o da linha, proporcional à duração: VP = FC / Π(1 + iₖ)^Δtₖ.
            </p>
          </div>
        )}
      </Panel>
    </div>
  )

  return (
    <>
      <PageHeader
        title="Fluxo de caixa"
        description="VPL, TIR, XIRR, payback e índice de lucratividade para fluxos regulares ou em datas irregulares."
        actions={
          <Menu
            label="Exemplos"
            icon={<Sparkles className="size-3.5" />}
            items={EXAMPLES.map((e) => ({ label: e.label, hint: e.hint, onSelect: () => setS({ ...initialCashflow(), ...e.state(), historyId: null }) }))}
          />
        }
      />

      <div className="grid grid-cols-1 items-start gap-5 xl:grid-cols-[minmax(0,1fr)_340px]">
        <div className="flex min-w-0 flex-col gap-4">
          <Panel bodyClassName="grid grid-cols-2 gap-3 p-4 md:grid-cols-4">
            <Field label="Linha do tempo" className="col-span-2 md:col-span-1">
              <Segmented
                value={s.mode}
                onChange={switchMode}
                options={[
                  { value: 'period', label: 'Períodos' },
                  { value: 'date', label: 'Datas' },
                ]}
              />
            </Field>
            {!isDate ? (
              <Field label="Periodicidade">
                <Select value={s.periodUnit} onChange={(periodUnit: Freq) => set({ periodUnit })} options={FREQ_OPTIONS} />
              </Field>
            ) : (
              <Field label="Data-base" hint="Primeira data da tabela">
                <div className="field flex items-center text-ink-2">{calc.baseDate ? fmtDate(calc.baseDate) : '—'}</div>
              </Field>
            )}
            <Field label="Taxa de desconto" term="discountRate">
              <div className="flex gap-1.5">
                <NumberInput value={s.baseRate} onChange={(baseRate) => set({ baseRate })} placeholder="0,00" ariaLabel="Taxa de desconto" className="min-w-0 flex-1" />
                <Select value={s.rateUnit} onChange={(rateUnit) => set({ rateUnit: rateUnit as Freq })} options={RATE_UNIT_OPTIONS} className="w-[88px] shrink-0" />
              </div>
            </Field>
            <Field label="Correção monetária" term="correction">
              <div className="relative">
                <NumberInput value={s.correction} onChange={(correction) => set({ correction })} placeholder="0" className="pr-14" ariaLabel="Correção monetária" />
                <span className="pointer-events-none absolute inset-y-0 right-2.5 flex items-center text-[12.5px] text-ink-3">% a.a.</span>
              </div>
            </Field>
          </Panel>

          <Panel bodyClassName="p-0">
            <div className="flex flex-wrap items-center gap-1 border-b border-line px-2 py-2">
              <Button size="sm" variant="ghost" icon={<Plus className="size-3.5" />} onClick={addRow}>
                Linha
              </Button>
              <Button size="sm" variant="ghost" icon={<Wand2 className="size-3.5" />} onClick={() => setGenOpen(true)}>
                Gerar sequência
              </Button>
              <Button size="sm" variant="ghost" icon={<ClipboardPaste className="size-3.5" />} onClick={() => setPaste({ open: true, text: '' })}>
                Colar do Excel
              </Button>
              <Button size="sm" variant="ghost" icon={<ArrowLeftRight className="size-3.5" />} onClick={invert} title="Troca entradas e saídas em todas as linhas">
                Inverter
              </Button>
              {calc.outOfOrder && (
                <Button size="sm" variant="ghost" icon={<ArrowDownUp className="size-3.5" />} onClick={sortRows}>
                  Ordenar
                </Button>
              )}
              <div className="ml-auto flex items-center gap-1">
                <Button size="sm" variant="ghost" icon={<Download className="size-3.5" />} onClick={exportCsv}>
                  CSV
                </Button>
                <Button size="sm" variant="ghost" icon={<Eraser className="size-3.5" />} onClick={() => setS(initialCashflow())}>
                  Limpar
                </Button>
              </div>
            </div>
            <div className="scroll-x" onPaste={onTablePaste} data-nav-scope>
              <table className="w-full min-w-[760px] text-[13px]">
                <thead>
                  <tr className="border-b border-line text-left text-[11.5px] font-medium text-ink-3">
                    <th className="w-9 py-2 pl-3 font-medium">#</th>
                    <th className={cx('py-2 font-medium', isDate ? 'w-[108px]' : 'w-16')}>{isDate ? 'Data' : cap(unit)}</th>
                    <th className="py-2 font-medium">Descrição</th>
                    <th className="w-[104px] py-2 pr-1.5 text-right font-medium">Entrada</th>
                    <th className="w-[104px] py-2 pr-1.5 text-right font-medium">Saída</th>
                    <th className="w-[100px] py-2 pr-2 text-right font-medium">Líquido</th>
                    <th className="w-[84px] py-2 pr-1.5 text-right font-medium">
                      <span className="inline-flex items-center gap-1">
                        <Term k="ratePath">Taxa</Term> <span className="text-ink-3">% {rateSuffix}</span>
                      </span>
                    </th>
                    <th className="w-[104px] py-2 pr-2 text-right font-medium">VP</th>
                    <th className="w-14 py-2 pr-2" />
                  </tr>
                </thead>
                <tbody>
                  {s.rows.map((r, idx) => {
                    const c = calc.byId.get(r.id)
                    const n = c?.amount ?? net(r)
                    return (
                      <tr key={r.id} className="group border-b border-line last:border-b-0 hover:bg-subtle/60">
                        <td className="num py-1 pl-3 text-[12px] text-ink-3">{idx + 1}</td>
                        <td className="py-1 pr-1.5">
                          {isDate ? (
                            <DateCell value={r.date} onChange={(date) => setRow(r.id, { date })} />
                          ) : (
                            <NumberInput value={r.period} onChange={(period) => setRow(r.id, { period })} align="left" className="h-8 px-2" ariaLabel={`Período da linha ${idx + 1}`} />
                          )}
                        </td>
                        <td className="py-1 pr-1.5">
                          <input
                            data-nav=""
                            value={r.description}
                            onChange={(e) => setRow(r.id, { description: e.target.value })}
                            onKeyDown={(e) => e.key === 'Enter' && (e.preventDefault(), focusNext(e.currentTarget))}
                            placeholder="—"
                            aria-label={`Descrição da linha ${idx + 1}`}
                            className="field h-8 px-2"
                          />
                        </td>
                        <td className="py-1 pr-1.5">
                          <NumberInput value={r.inflow} onChange={(inflow) => setRow(r.id, { inflow: inflow === null ? null : Math.abs(inflow) })} className="h-8 px-2 text-pos" ariaLabel={`Entrada da linha ${idx + 1}`} />
                        </td>
                        <td className="py-1 pr-1.5">
                          <NumberInput value={r.outflow} onChange={(outflow) => setRow(r.id, { outflow: outflow === null ? null : Math.abs(outflow) })} className="h-8 px-2 text-neg" ariaLabel={`Saída da linha ${idx + 1}`} />
                        </td>
                        <td className={cx('num py-1 pr-2 text-right', n > 0 ? 'text-pos' : n < 0 ? 'text-neg' : 'text-ink-3')}>{n === 0 ? '—' : f.moneyRaw(n)}</td>
                        <td className="py-1 pr-1.5">
                          <NumberInput
                            value={r.rate}
                            onChange={(rate) => setRow(r.id, { rate })}
                            placeholder={c?.rate !== null && c?.rate !== undefined ? fmtNumber(c.rate * 100, 4, 0) : '—'}
                            className={cx('h-8 px-2', r.rate !== null && 'font-medium text-accent-ink')}
                            ariaLabel={`Taxa da linha ${idx + 1}`}
                            onEnter={(el) => {
                              if (idx === s.rows.length - 1) {
                                addRow()
                                setTimeout(() => focusNext(el), 30)
                              } else focusNext(el)
                            }}
                          />
                        </td>
                        <td className="num py-1 pr-2 text-right text-ink-2">{c?.pv !== null && c?.pv !== undefined && c.amount !== 0 ? f.moneyRaw(c.pv) : '—'}</td>
                        <td className="py-1 pr-2">
                          <div className="flex justify-end opacity-100 transition-opacity md:opacity-0 md:group-focus-within:opacity-100 md:group-hover:opacity-100">
                            <IconButton label="Duplicar linha" onClick={() => duplicate(r.id)}>
                              <Copy className="size-3.5" />
                            </IconButton>
                            <IconButton label="Remover linha" onClick={() => remove(r.id)}>
                              <Trash2 className="size-3.5" />
                            </IconButton>
                          </div>
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-line px-3 py-2 text-[12px] text-ink-3">
              <button type="button" onClick={addRow} className="inline-flex items-center gap-1 hover:text-ink">
                <ListPlus className="size-3.5" /> Adicionar linha
              </button>
              <span className="inline-flex items-center gap-1">
                Enter avança para o próximo campo · cole blocos do Excel direto na tabela
                <InfoTip>
                  Taxa em branco mantém a taxa vigente (mostrada em cinza). Uma taxa preenchida vale para o intervalo entre o fluxo anterior e o da
                  linha, e segue valendo até ser alterada.
                </InfoTip>
              </span>
            </div>
          </Panel>

          {calc.outOfOrder && <Notice tone="warn">Há linhas fora da ordem cronológica. Os cálculos usam a ordem cronológica.</Notice>}
          {calc.ignored > 0 && (
            <Notice tone="warn">
              {calc.ignored} {calc.ignored === 1 ? 'linha com valor foi ignorada' : 'linhas com valores foram ignoradas'} por não ter{' '}
              {isDate ? 'data válida' : 'período'}.
            </Notice>
          )}

          {chart && (
            <Panel>
              <TimeChart title="Entradas e saídas por período" labels={chart.labels} tipLabels={chart.tip} series={chart.series} format={(v) => f.money(v)} height={220} />
            </Panel>
          )}
        </div>
        <ResultSection
          className="min-w-0 xl:sticky xl:top-5"
          summary={npv ? { label: 'VPL', value: f.money(npv.npv) } : calc.irrAnnual !== null ? { label: 'TIR', value: `${f.pct(calc.irrAnnual)} a.a.` } : null}
        >
          {results}
        </ResultSection>
      </div>

      <GeneratorDialog
        open={genOpen}
        onClose={() => setGenOpen(false)}
        onApply={applyGenerated}
        unitLabel={unit}
        dateMode={isDate}
        baseDate={calc.baseDate ?? todayIso()}
      />
      <PasteDialog open={paste.open} initialText={paste.text} onClose={() => setPaste({ open: false, text: '' })} onApply={applyPaste} />
    </>
  )
}

function DateCell({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const [text, setText] = useState<string | null>(null)
  return (
    <input
      data-nav=""
      inputMode="numeric"
      placeholder="dd/mm/aaaa"
      value={text ?? (isIsoDate(value) ? fmtDate(value) : value)}
      onFocus={() => setText(isIsoDate(value) ? fmtDate(value) : value)}
      onChange={(e) => {
        setText(e.target.value)
        const d = parseDate(e.target.value)
        if (d) onChange(d)
      }}
      onBlur={() => {
        if (text !== null) {
          const d = parseDate(text)
          onChange(d ?? (text.trim() ? text : ''))
        }
        setText(null)
      }}
      onKeyDown={(e) => e.key === 'Enter' && (e.preventDefault(), focusNext(e.currentTarget))}
      className={cx('field num h-8 px-2', value && !isIsoDate(value) && 'border-neg! text-neg')}
      aria-label="Data"
    />
  )
}

function addDays(iso: string, days: number): string {
  const [y, m, d] = iso.split('-').map(Number)
  const dt = new Date(Date.UTC(y, m - 1, d + days))
  return dt.toISOString().slice(0, 10)
}

const PLURAL: Record<Freq, string> = { month: 'meses', quarter: 'trimestres', semester: 'semestres', year: 'anos' }

function cap(s: string) {
  return s.charAt(0).toUpperCase() + s.slice(1)
}

function paybackText(p: { applicable: boolean; time: number | null }, label: (t: number | null) => string) {
  if (!p.applicable) return 'Não se aplica'
  if (p.time === null) return 'Não recupera'
  return label(p.time)
}
