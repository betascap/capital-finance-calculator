import { useMemo } from 'react'
import { Download, Eraser, History, Plus, Sparkles, X } from 'lucide-react'
import { compareScenarios, convertEffective, generateSequence, type ScenarioInput } from '../../lib/finance'
import { fmtDateTime, fmtNumber, monthsToText } from '../../lib/format'
import { downloadCsv, stamp } from '../../lib/csv'
import { MODULE_LABEL, newId } from '../../lib/storage'
import { useAutoHistory, useHistory, useModuleState } from '../../state/store'
import { TimeChart } from '../../components/TimeChart'
import { PageHeader } from '../../components/Shell'
import { RateInput, useFmt } from '../../components/finance-ui'
import { Button, cx, Disclosure, Field, IconButton, Menu, Notice, NumberField, Panel, Segmented, Term } from '../../components/ui'

interface Scenario {
  id: string
  name: string
  kind: 'plan' | 'imported'
  dir: 'out' | 'in'
  down: number | null
  count: number | null
  installment: number | null
  first: number | null
  step: number | null
  balloon: number | null
  balloonEvery: number | null
  balloonStart: number | null
  adjustRate: number | null
  adjustEvery: number | null
  imported?: { flows: { time: number; amount: number }[]; source: string; interest?: number | null; taxes?: number | null }
}

export interface CompareState {
  historyId: string | null
  rate: number | null
  rateUnit: 'month' | 'year'
  objective: 'min' | 'max'
  scenarios: Scenario[]
}

const COLORS = ['var(--chart-1)', 'var(--neg)', 'var(--warn)', 'var(--ink-3)']

function blank(name: string, p: Partial<Scenario> = {}): Scenario {
  return {
    id: newId(),
    name,
    kind: 'plan',
    dir: 'out',
    down: null,
    count: null,
    installment: null,
    first: 1,
    step: 1,
    balloon: null,
    balloonEvery: 12,
    balloonStart: 12,
    adjustRate: null,
    adjustEvery: 12,
    ...p,
  }
}

export function initialCompare(): CompareState {
  return { historyId: null, rate: null, rateUnit: 'month', objective: 'min', scenarios: [blank('Alternativa A'), blank('Alternativa B')] }
}

function normalize(raw: unknown): CompareState {
  const b = initialCompare()
  if (!raw || typeof raw !== 'object') return b
  const r = raw as Partial<CompareState>
  return { ...b, ...r, scenarios: Array.isArray(r.scenarios) && r.scenarios.length ? r.scenarios.map((x) => ({ ...blank(''), ...x })) : b.scenarios }
}

const EXAMPLES: { label: string; hint: string; state: () => Partial<CompareState> }[] = [
  {
    label: 'À vista com desconto ou 10× sem juros',
    hint: 'R$ 9.500 à vista ou 10× R$ 1.000; dinheiro rende 0,9% a.m.',
    state: () => ({
      objective: 'min',
      rate: 0.9,
      rateUnit: 'month',
      scenarios: [blank('À vista', { down: 9500 }), blank('10× sem juros', { count: 10, installment: 1000 })],
    }),
  },
  {
    label: 'Receber hoje ou parcelado',
    hint: 'Venda por R$ 400 mil à vista ou R$ 100 mil + 24× R$ 14 mil',
    state: () => ({
      objective: 'max',
      rate: 12,
      rateUnit: 'year',
      scenarios: [
        blank('À vista', { dir: 'in', down: 400000 }),
        blank('Entrada + 24×', { dir: 'in', down: 100000, count: 24, installment: 14000 }),
      ],
    }),
  },
  {
    label: 'Duas propostas de imóvel',
    hint: 'Entradas, parcelas e reforços diferentes',
    state: () => ({
      objective: 'min',
      rate: 10,
      rateUnit: 'year',
      scenarios: [
        blank('Proposta 1', { down: 80000, count: 60, installment: 4500, balloon: 30000, balloonEvery: 12, balloonStart: 12, adjustRate: 5, adjustEvery: 12 }),
        blank('Proposta 2', { down: 150000, count: 48, installment: 5200, adjustRate: 5, adjustEvery: 12 }),
        blank('Proposta 3', { down: 50000, count: 72, installment: 5000 }),
      ],
    }),
  },
]

function scenarioFlows(sc: Scenario): { time: number; amount: number }[] {
  if (sc.kind === 'imported' && sc.imported) return sc.imported.flows
  const sign = sc.dir === 'out' ? -1 : 1
  const rows = generateSequence({
    start: sc.first ?? 1,
    count: sc.installment ? (sc.count ?? 0) : 0,
    step: sc.step ?? 1,
    amount: sign * (sc.installment ?? 0),
    adjustRate: (sc.adjustRate ?? 0) / 100,
    adjustEvery: sc.adjustEvery ?? 0,
    down: sc.down ? sign * sc.down : undefined,
    balloon: sc.balloon ? { amount: sign * sc.balloon, every: sc.balloonEvery ?? 12, start: sc.balloonStart ?? 12, adjust: true } : undefined,
  })
  return rows.map((r) => ({ time: r.period, amount: r.amount }))
}

export function ComparePage() {
  const [s, setS] = useModuleState('compare', initialCompare, normalize)
  const set = (p: Partial<CompareState>) => setS((prev) => ({ ...prev, ...p }))
  const setSc = (id: string, p: Partial<Scenario>) => set({ scenarios: s.scenarios.map((x) => (x.id === id ? { ...x, ...p } : x)) })
  const f = useFmt()
  const historyEntries = useHistory().filter((e) => e.flows && e.flows.length > 0 && e.module !== 'compare')

  const monthly = s.rate === null ? null : s.rateUnit === 'month' ? s.rate / 100 : convertEffective(s.rate / 100, 'year', 'month')
  const inputs: ScenarioInput[] = s.scenarios.map((sc) => ({
    id: sc.id,
    name: sc.name || 'Sem nome',
    flows: scenarioFlows(sc),
    interest: sc.imported?.interest ?? null,
    taxes: sc.imported?.taxes ?? null,
  }))
  const ready = inputs.filter((i) => i.flows.length > 0)
  const readyKey = JSON.stringify(ready)
  const cmp = useMemo(
    () => (monthly !== null && ready.length >= 2 ? compareScenarios(ready, monthly) : null),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [readyKey, monthly],
  )
  const cost = s.objective === 'min'
  const sign = cost ? -1 : 1

  useAutoHistory(
    'compare',
    s,
    setS,
    cmp
      ? {
          title: `Comparação: ${ready.map((r) => r.name).join(' × ')}`,
          summary: cmp.bestId ? `Melhor: ${cmp.metrics.find((m) => m.id === cmp.bestId)?.name}` : cmp.tie ? 'Empate técnico' : '',
        }
      : null,
  )

  const chart = useMemo(() => {
    if (!cmp) return null
    const H = Math.ceil(cmp.commonHorizon)
    if (H > 1200) return null
    const months = Array.from({ length: H + 1 }, (_, i) => i)
    return {
      labels: months.map(String),
      tip: months.map((m) => `Mês ${m}`),
      series: ready.map((r) => {
        const idx = s.scenarios.findIndex((x) => x.id === r.id)
        let acc = 0
        const byMonth = new Map<number, number>()
        for (const fl of r.flows) byMonth.set(Math.floor(fl.time), (byMonth.get(Math.floor(fl.time)) ?? 0) + fl.amount)
        return {
          key: r.id,
          label: r.name,
          type: 'line' as const,
          color: COLORS[idx % COLORS.length],
          values: months.map((m) => sign * (acc += byMonth.get(m) ?? 0)),
        }
      }),
    }
  }, [cmp, ready, s.scenarios, sign])

  const exportCsv = () => {
    if (!cmp) return
    downloadCsv(`comparacao-${stamp()}`, [
      ['Métrica', ...cmp.metrics.map((m) => m.name)],
      [cost ? 'Custo nominal' : 'Valor nominal', ...cmp.metrics.map((m) => sign * m.nominal)],
      [cost ? 'Custo em valor presente' : 'Valor presente', ...cmp.metrics.map((m) => sign * m.pv)],
      ['Valor no horizonte comum', ...cmp.metrics.map((m) => sign * m.fvCommon)],
      ['TIR (% a.m.)', ...cmp.metrics.map((m) => (m.irrMonthly === null ? '' : m.irrMonthly * 100))],
      ['Prazo (meses)', ...cmp.metrics.map((m) => m.horizon)],
      ['Diferença para a melhor (VP)', ...cmp.metrics.map((m) => m.diffToBest)],
    ])
  }

  return (
    <>
      <PageHeader
        title="Comparador de cenários"
        description="Compare até quatro alternativas na mesma data-base, com a mesma taxa de referência."
        actions={
          <>
            <Menu
              label="Exemplos"
              icon={<Sparkles className="size-3.5" />}
              items={EXAMPLES.map((e) => ({ label: e.label, hint: e.hint, onSelect: () => setS({ ...initialCompare(), ...e.state() }) }))}
            />
            <Button variant="ghost" icon={<Eraser className="size-3.5" />} onClick={() => setS(initialCompare())}>
              Limpar
            </Button>
          </>
        }
      />

      <Panel bodyClassName="grid grid-cols-1 gap-3 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] md:grid-cols-[260px_minmax(0,1fr)_auto]">
        <Field label="Taxa de referência" term="discountRate">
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
        <Field label="Objetivo">
          <Segmented
            value={s.objective}
            onChange={(objective) => set({ objective })}
            options={[
              { value: 'min', label: 'Minimizar custos' },
              { value: 'max', label: 'Maximizar recebimentos' },
            ]}
          />
        </Field>
        <div className="flex items-end">
          <Button
            icon={<Plus className="size-3.5" />}
            disabled={s.scenarios.length >= 4}
            onClick={() => set({ scenarios: [...s.scenarios, blank(`Alternativa ${String.fromCharCode(65 + s.scenarios.length)}`, { dir: cost ? 'out' : 'in' })] })}
          >
            Cenário
          </Button>
        </div>
      </Panel>

      <div className={cx('mt-4 grid grid-cols-1 gap-4', s.scenarios.length > 2 ? 'md:grid-cols-2 xl:grid-cols-4' : 'md:grid-cols-2')}>
        {s.scenarios.map((sc, i) => (
          <ScenarioCard
            key={sc.id}
            sc={sc}
            color={COLORS[i % COLORS.length]}
            best={cmp?.bestId === sc.id}
            canRemove={s.scenarios.length > 2}
            onChange={(p) => setSc(sc.id, p)}
            onRemove={() => set({ scenarios: s.scenarios.filter((x) => x.id !== sc.id) })}
            history={historyEntries.slice(0, 20).map((e) => ({
              label: e.title,
              hint: `${MODULE_LABEL[e.module]} · ${fmtDateTime(e.updatedAt)}`,
              onSelect: () =>
                setSc(sc.id, {
                  kind: 'imported',
                  name: e.title.slice(0, 40),
                  imported: { flows: e.flows!, source: MODULE_LABEL[e.module], interest: e.interest ?? null, taxes: e.taxes ?? null },
                }),
            }))}
          />
        ))}
      </div>

      <Panel
        className="mt-4"
        title="Resultado"
        actions={
          cmp && (
            <Button size="sm" variant="ghost" icon={<Download className="size-3.5" />} onClick={exportCsv}>
              CSV
            </Button>
          )
        }
      >
        {monthly === null ? (
          <Notice>Informe a taxa de referência: é ela que traz todos os cenários para a mesma data-base.</Notice>
        ) : !cmp ? (
          <Notice>Preencha pelo menos dois cenários.</Notice>
        ) : (
          <div className="flex flex-col gap-5">
            <Verdict cmp={cmp} cost={cost} />
            <div className="scroll-x">
              <table className="num w-full min-w-[560px] text-[13px]">
                <thead>
                  <tr className="border-b border-line">
                    <th className="py-2 text-left text-[11.5px] font-medium text-ink-3" />
                    {cmp.metrics.map((m) => {
                      const idx = s.scenarios.findIndex((x) => x.id === m.id)
                      return (
                        <th key={m.id} className={cx('py-2 pl-3 text-right text-[12.5px] font-semibold', cmp.bestId === m.id ? 'text-accent-ink' : 'text-ink')}>
                          <span className="inline-flex items-center gap-1.5">
                            <span className="size-2 rounded-full" style={{ background: COLORS[idx % COLORS.length] }} />
                            {m.name}
                          </span>
                        </th>
                      )
                    })}
                  </tr>
                </thead>
                <tbody>
                  <MetricRow label={cost ? 'Custo nominal' : 'Valor nominal'} values={cmp.metrics.map((m) => f.money(sign * m.nominal))} />
                  <MetricRow
                    label={<Term k="npv">{cost ? 'Custo em valor presente' : 'Valor presente'}</Term>}
                    values={cmp.metrics.map((m) => f.money(sign * m.pv))}
                    strong
                    best={cmp.metrics.map((m) => m.id === cmp.bestId)}
                  />
                  <MetricRow
                    label={`Valor no mês ${fmtNumber(cmp.commonHorizon, 2, 0)}`}
                    values={cmp.metrics.map((m) => f.money(sign * m.fvCommon))}
                  />
                  <MetricRow
                    label={cost ? 'Custo a mais que a melhor' : 'Diferença para a melhor'}
                    values={cmp.metrics.map((m) =>
                      Math.abs(m.diffToBest) < 0.005
                        ? '—'
                        : `${f.money(cost ? -m.diffToBest : m.diffToBest)}${m.diffToBestPct !== null ? ` (${fmtNumber(Math.abs(m.diffToBestPct) * 100, 2)}%)` : ''}`,
                    )}
                  />
                  <MetricRow label={<Term k="irr">TIR</Term>} values={cmp.metrics.map((m) => (m.irrMonthly === null ? '—' : `${f.pct(m.irrMonthly)} a.m.${m.irrMultiple ? ' *' : ''}`))} />
                  {cmp.metrics.some((m) => m.interest !== null) && (
                    <MetricRow label="Juros (origem)" values={cmp.metrics.map((m) => (m.interest === null ? '—' : f.money(m.interest)))} />
                  )}
                  {cmp.metrics.some((m) => m.taxes !== null) && (
                    <MetricRow label="Impostos (origem)" values={cmp.metrics.map((m) => (m.taxes === null ? '—' : f.money(m.taxes)))} />
                  )}
                  <MetricRow label="Prazo" values={cmp.metrics.map((m) => (m.horizon === 0 ? 'à vista' : monthsToText(m.horizon)))} />
                  <MetricRow label="Total de entradas / saídas" values={cmp.metrics.map((m) => `${f.money(m.totalIn)} / ${f.money(m.totalOut)}`)} muted />
                </tbody>
              </table>
            </div>
            <PvBars cmp={cmp} cost={cost} colors={s.scenarios.map((x) => COLORS[s.scenarios.indexOf(x) % COLORS.length])} ids={s.scenarios.map((x) => x.id)} />
            {chart && (
              <TimeChart
                title={cost ? 'Desembolso acumulado (nominal)' : 'Recebimento acumulado (nominal)'}
                labels={chart.labels}
                tipLabels={chart.tip}
                series={chart.series}
                format={(v) => f.money(v)}
                height={200}
              />
            )}
            {cmp.notes.map((n, i) => (
              <Notice key={i} tone="warn">
                {n}
              </Notice>
            ))}
            <p className="text-[11.5px] leading-snug text-ink-3">
              Todos os valores estão em reais nominais, trazidos à mesma data-base (mês 0) pela taxa de referência de {f.pct(monthly)} a.m. Tempo em
              meses. A TIR de cada cenário depende só dos próprios fluxos e não deve ser usada para comparar prazos diferentes.
            </p>
          </div>
        )}
      </Panel>
    </>
  )
}

function Verdict({ cmp, cost }: { cmp: ReturnType<typeof compareScenarios>; cost: boolean }) {
  const f = useFmt()
  if (cmp.tie) return <div className="text-[14px] font-medium">Empate técnico: as alternativas têm o mesmo valor presente.</div>
  const best = cmp.metrics.find((m) => m.id === cmp.bestId)
  if (!best) return null
  const second = [...cmp.metrics].sort((a, b) => b.pv - a.pv)[1]
  const gap = best.pv - second.pv
  return (
    <div>
      <div className="text-[12.5px] font-medium text-ink-2">Melhor alternativa à taxa de referência</div>
      <div className="mt-1 text-[22px] font-semibold tracking-[-0.01em] text-accent-ink">{best.name}</div>
      <div className="mt-0.5 text-[13px] text-ink-2">
        {cost ? 'Custa' : 'Vale'} <span className="num font-medium text-ink">{f.money(gap)}</span> {cost ? 'a menos' : 'a mais'} que {second.name}, em valor presente
        {!cmp.sameHorizon && ' — considerando que o dinheiro rende a taxa de referência durante todo o período'}.
      </div>
    </div>
  )
}

function MetricRow({ label, values, strong, best, muted }: { label: React.ReactNode; values: string[]; strong?: boolean; best?: boolean[]; muted?: boolean }) {
  return (
    <tr className="border-b border-line last:border-b-0">
      <td className="py-2 pr-3 text-[12.5px] text-ink-2">{label}</td>
      {values.map((v, i) => (
        <td
          key={i}
          className={cx(
            'py-2 pl-3 text-right',
            strong && 'font-semibold',
            best?.[i] && 'text-accent-ink',
            muted && 'text-[12px] text-ink-3',
          )}
        >
          {v}
        </td>
      ))}
    </tr>
  )
}

function PvBars({ cmp, cost, colors, ids }: { cmp: ReturnType<typeof compareScenarios>; cost: boolean; colors: string[]; ids: string[] }) {
  const f = useFmt()
  const vals = cmp.metrics.map((m) => (cost ? -m.pv : m.pv))
  const max = Math.max(...vals.map(Math.abs), 1e-9)
  return (
    <div className="flex flex-col gap-2">
      <div className="text-[12.5px] font-medium text-ink-2">{cost ? 'Custo em valor presente' : 'Valor presente'}</div>
      {cmp.metrics.map((m, i) => (
        <div key={m.id} className="grid grid-cols-[minmax(0,140px)_1fr_auto] items-center gap-3 text-[12.5px]">
          <span className="truncate text-ink-2">{m.name}</span>
          <div className="h-2 overflow-hidden rounded-full bg-subtle">
            <div
              className="h-full rounded-full transition-[width] duration-300"
              style={{ width: `${(Math.abs(vals[i]) / max) * 100}%`, background: colors[ids.indexOf(m.id)] }}
            />
          </div>
          <span className={cx('num', m.id === cmp.bestId ? 'font-semibold text-accent-ink' : 'text-ink')}>{f.money(vals[i])}</span>
        </div>
      ))}
    </div>
  )
}

function ScenarioCard({
  sc,
  color,
  best,
  canRemove,
  onChange,
  onRemove,
  history,
}: {
  sc: Scenario
  color: string
  best: boolean
  canRemove: boolean
  onChange: (p: Partial<Scenario>) => void
  onRemove: () => void
  history: { label: string; hint: string; onSelect: () => void }[]
}) {
  const f = useFmt()
  return (
    <section className={cx('rounded-lg border bg-surface shadow-card transition-colors', best ? 'border-accent' : 'border-line')}>
      <header className="flex items-center gap-2 border-b border-line px-3 py-2">
        <span className="size-2 shrink-0 rounded-full" style={{ background: color }} />
        <input
          value={sc.name}
          onChange={(e) => onChange({ name: e.target.value })}
          aria-label="Nome do cenário"
          className="min-w-0 flex-1 bg-transparent text-[13px] font-semibold outline-none"
        />
        {best && <span className="rounded bg-accent-soft px-1.5 py-0.5 text-[11px] font-medium text-accent-ink">Melhor</span>}
        {canRemove && (
          <IconButton label="Remover cenário" onClick={onRemove}>
            <X className="size-3.5" />
          </IconButton>
        )}
      </header>
      <div className="flex flex-col gap-3 p-3" data-nav-scope>
        {sc.kind === 'imported' && sc.imported ? (
          <div className="flex flex-col gap-2">
            <div className="text-[12.5px] text-ink-2">
              Importado de <span className="font-medium text-ink">{sc.imported.source}</span>: {sc.imported.flows.length} fluxos, total nominal{' '}
              <span className="num">{f.money(sc.imported.flows.reduce((a, x) => a + x.amount, 0))}</span>.
            </div>
            <Button size="sm" variant="ghost" className="self-start" onClick={() => onChange({ kind: 'plan', imported: undefined })}>
              Editar como plano de pagamentos
            </Button>
          </div>
        ) : (
          <>
            <Segmented
              size="sm"
              value={sc.dir}
              onChange={(dir) => onChange({ dir })}
              options={[
                { value: 'out', label: 'Eu pago' },
                { value: 'in', label: 'Eu recebo' },
              ]}
            />
            <div className="grid grid-cols-2 gap-2.5">
              <NumberField label="À vista / entrada" prefix="R$" value={sc.down} onChange={(down) => onChange({ down })} placeholder="0,00" className="col-span-2" />
              <NumberField label="Parcelas" value={sc.count} onChange={(count) => onChange({ count })} placeholder="0" />
              <NumberField label="Valor da parcela" prefix="R$" value={sc.installment} onChange={(installment) => onChange({ installment })} placeholder="0,00" />
              <NumberField label="1ª parcela no mês" value={sc.first} onChange={(first) => onChange({ first })} term="grace" />
              <NumberField label="Intervalo (meses)" value={sc.step} onChange={(step) => onChange({ step })} />
            </div>
            <Disclosure label="Reforços e reajuste" defaultOpen={!!(sc.balloon || sc.adjustRate)}>
              <div className="grid grid-cols-2 gap-2.5">
                <NumberField label="Reforço" prefix="R$" value={sc.balloon} onChange={(balloon) => onChange({ balloon })} placeholder="0,00" />
                <NumberField label="A cada (meses)" value={sc.balloonEvery} onChange={(balloonEvery) => onChange({ balloonEvery, balloonStart: balloonEvery })} />
                <NumberField label="Reajuste das parcelas" suffix="%" value={sc.adjustRate} onChange={(adjustRate) => onChange({ adjustRate })} placeholder="0" />
                <NumberField label="A cada (meses)" value={sc.adjustEvery} onChange={(adjustEvery) => onChange({ adjustEvery })} />
              </div>
            </Disclosure>
          </>
        )}
        {history.length > 0 && (
          <Menu label="Importar do histórico" icon={<History className="size-3.5" />} items={history} align="left" />
        )}
      </div>
    </section>
  )
}
