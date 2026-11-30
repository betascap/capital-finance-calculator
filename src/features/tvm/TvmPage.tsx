import { useMemo, type ReactNode } from 'react'
import { ArrowLeftRight, Eraser, Sparkles } from 'lucide-react'
import {
  convertEffective,
  fromEffective,
  simulateInvestment,
  solveTvm,
  summarizeTvm,
  toEffective,
  tvmBalanceSeries,
  tvmEquation,
  UNIT_ADJ,
  UNIT_LABEL,
  UNIT_MONTHS,
  UNIT_SUFFIX,
  type InvestmentEvent,
  type PeriodUnit,
  type Timing,
  type TvmValues,
  type TvmVar,
} from '../../lib/finance'
import { monthsToText } from '../../lib/format'
import { useAutoHistory, useModuleState } from '../../state/store'
import { TimeChart } from '../../components/TimeChart'
import {
  CAP_OPTIONS,
  defaultTaxConfig,
  DirectionChip,
  FREQ_OPTIONS,
  fx,
  Formula,
  normalizeTax,
  RateInput,
  TaxConfigEditor,
  TaxResults,
  toRegime,
  useFmt,
  type Dir,
  type TaxConfig,
} from '../../components/finance-ui'
import {
  Button,
  cx,
  Disclosure,
  Empty,
  Field,
  Headline,
  Menu,
  Notice,
  NumberInput,
  Panel,
  Segmented,
  Select,
  SplitLayout,
  StatRow,
  Switch,
  Term,
} from '../../components/ui'

type Freq = Exclude<PeriodUnit, 'day'>

export interface TvmState {
  historyId: string | null
  target: TvmVar
  pv: number | null
  pvDir: Dir
  pmt: number | null
  pmtDir: Dir
  fv: number | null
  fvDir: Dir
  nper: number | null
  /** Taxa em % na periodicidade `rateUnit`. */
  rate: number | null
  rateUnit: PeriodUnit
  rateKind: 'effective' | 'nominal'
  cap: PeriodUnit
  freq: Freq
  timing: Timing
  taxOn: boolean
  tax: TaxConfig
}

export function initialTvm(): TvmState {
  return {
    historyId: null,
    target: 'fv',
    pv: null,
    pvDir: -1,
    pmt: null,
    pmtDir: -1,
    fv: null,
    fvDir: 1,
    nper: null,
    rate: null,
    rateUnit: 'month',
    rateKind: 'effective',
    cap: 'month',
    freq: 'month',
    timing: 'end',
    taxOn: false,
    tax: defaultTaxConfig(),
  }
}

export function normalizeTvm(raw: unknown): TvmState {
  const base = initialTvm()
  if (!raw || typeof raw !== 'object') return base
  const r = raw as Partial<TvmState>
  return { ...base, ...r, tax: normalizeTax(r.tax) }
}

const EXAMPLES: { label: string; hint: string; state: Partial<TvmState> }[] = [
  {
    label: 'Aplicação com aportes mensais',
    hint: 'R$ 10 mil iniciais + R$ 1 mil/mês a 0,9% a.m. por 10 anos',
    state: { target: 'fv', pv: 10000, pvDir: -1, pmt: 1000, pmtDir: -1, fv: null, nper: 120, rate: 0.9, rateUnit: 'month', freq: 'month', timing: 'end' },
  },
  {
    label: 'Parcela de um financiamento',
    hint: 'R$ 300 mil em 360 meses a 0,85% a.m.',
    state: { target: 'pmt', pv: 300000, pvDir: 1, pmt: null, pmtDir: -1, fv: 0, fvDir: 1, nper: 360, rate: 0.85, rateUnit: 'month', freq: 'month', timing: 'end' },
  },
  {
    label: 'Quanto aportar para chegar a R$ 1 milhão',
    hint: '25 anos a 10% a.a. efetiva, aportes no início do mês',
    state: { target: 'pmt', pv: 0, pvDir: -1, pmt: null, pmtDir: -1, fv: 1000000, fvDir: 1, nper: 300, rate: 10, rateUnit: 'year', freq: 'month', timing: 'begin' },
  },
  {
    label: 'Taxa implícita de um parcelamento',
    hint: 'Preço à vista R$ 5.000 ou 12× R$ 480',
    state: { target: 'rate', pv: 5000, pvDir: 1, pmt: 480, pmtDir: -1, fv: 0, fvDir: 1, nper: 12, rate: null, rateUnit: 'month', freq: 'month', timing: 'end' },
  },
  {
    label: 'Prazo para quitar uma dívida',
    hint: 'R$ 50 mil pagando R$ 1.500/mês a 1,2% a.m.',
    state: { target: 'nper', pv: 50000, pvDir: 1, pmt: 1500, pmtDir: -1, fv: 0, fvDir: 1, nper: null, rate: 1.2, rateUnit: 'month', freq: 'month', timing: 'end' },
  },
]

const TARGETS: { value: TvmVar; label: string }[] = [
  { value: 'pv', label: 'PV' },
  { value: 'pmt', label: 'PMT' },
  { value: 'fv', label: 'FV' },
  { value: 'nper', label: 'N' },
  { value: 'rate', label: 'i' },
]

const NAMES: Record<TvmVar, string> = {
  pv: 'Valor presente (PV)',
  pmt: 'Pagamento periódico (PMT)',
  fv: 'Valor futuro (FV)',
  nper: 'Número de períodos (N)',
  rate: 'Taxa de juros (i)',
}

/** Cálculo puro a partir do estado (sem React). */
export function computeTvm(s: TvmState) {
  const spec = { value: (s.rate ?? NaN) / 100, unit: s.rateUnit, kind: s.rateKind, capitalization: s.cap }
  const periodic = s.target === 'rate' ? NaN : toEffective(spec, s.freq)
  const money = (v: number | null, d: Dir) => (v === null ? 0 : v * d)
  const res = solveTvm(s.target, {
    timing: s.timing,
    pv: money(s.pv, s.pvDir),
    pmt: money(s.pmt, s.pmtDir),
    fv: money(s.fv, s.fvDir),
    nper: s.nper ?? NaN,
    rate: periodic,
  })
  return { res, periodic }
}

export function tvmFlows(v: TvmValues, s: TvmState): { time: number; amount: number }[] {
  const m = UNIT_MONTHS[s.freq]
  const n = Math.round(v.nper)
  if (n > 2400 || Math.abs(n - v.nper) > 1e-9) return []
  const flows: { time: number; amount: number }[] = []
  if (v.pv) flows.push({ time: 0, amount: v.pv })
  for (let k = 1; k <= n && v.pmt; k++) flows.push({ time: (s.timing === 'begin' ? k - 1 : k) * m, amount: v.pmt })
  if (v.fv) flows.push({ time: n * m, amount: v.fv })
  return flows
}

export function TvmPage() {
  const [s, setS] = useModuleState('tvm', initialTvm, normalizeTvm)
  const set = (p: Partial<TvmState>) => setS((prev) => ({ ...prev, ...p }))
  const f = useFmt()
  const { res, periodic } = useMemo(() => computeTvm(s), [s])
  const values = res.ok ? res.value.values : null
  const filled = [s.pv, s.pmt, s.fv, s.nper, s.rate].filter((x) => x !== null).length

  // Taxa resolvida, expressa no formato escolhido.
  const ratePerPeriod = values?.rate ?? periodic
  const rateDisplay =
    s.target === 'rate' && values ? fromEffective(values.rate, s.freq, { unit: s.rateUnit, kind: s.rateKind, capitalization: s.cap }) * 100 : s.rate

  const summary = values ? summarizeTvm(values) : null
  const isInvest = !!values && values.pv <= 0 && values.fv >= 0 && (values.pv < 0 || values.pmt < 0)
  const isLoan = !!values && values.pv > 0 && (values.pmt < 0 || values.fv < 0)

  /* ---------- Impostos (pós-processamento do cenário bruto) */
  const taxCalc = useMemo(() => {
    if (!s.taxOn || !values) return null
    if (!isInvest) return { error: 'A tributação se aplica a aplicações: valor presente e aportes como saída, valor futuro como entrada.' }
    const n = Math.round(values.nper)
    if (Math.abs(n - values.nper) > 1e-9) return { error: 'Para calcular impostos, o número de períodos precisa ser inteiro.' }
    if (n > 1200) return { error: 'Prazo longo demais para a simulação de impostos (máx. 1.200 períodos).' }
    const dayOf = (k: number) => (k * UNIT_MONTHS[s.freq] * 365) / 12
    const events: InvestmentEvent[] = []
    if (values.pv < 0) events.push({ day: 0, kind: 'deposit', amount: -values.pv })
    for (let k = 1; k <= n && values.pmt !== 0; k++) {
      const day = dayOf(s.timing === 'begin' ? k - 1 : k)
      events.push(values.pmt < 0 ? { day, kind: 'deposit', amount: -values.pmt } : { day, kind: 'withdrawal', amount: values.pmt })
    }
    const annual = convertEffective(values.rate, s.freq, 'year')
    const r = simulateInvestment({
      events,
      horizonDay: dayOf(n),
      annualRate: annual,
      adminFee: (s.tax.adminFee ?? 0) / 100,
      upfrontCosts: s.tax.upfrontCosts ?? 0,
      regime: toRegime(s.tax),
      timing: s.tax.timing,
    })
    return r.ok ? { result: r.value, warnings: r.warnings } : { error: r.error }
  }, [s.taxOn, s.tax, s.freq, s.timing, values, isInvest])

  /* ---------- Gráfico */
  const chart = useMemo(() => {
    if (!values || !(values.nper >= 1) || values.nper > 1200) return null
    const pts = tvmBalanceSeries(values, s.timing, 240)
    const unit = UNIT_LABEL[s.freq]
    const labels = pts.map((p) => fx(p.t, 0))
    const tip = pts.map((p) => `${unit[0].toUpperCase()}${unit.slice(1)} ${fx(p.t, 2).replace(/,00$/, '')}`)
    if (isInvest) {
      return {
        labels,
        tip,
        title: 'Evolução patrimonial',
        series: [
          { key: 'bal', label: 'Saldo', type: 'area' as const, color: 'var(--chart-1)', values: pts.map((p) => p.balance) },
          { key: 'inv', label: 'Capital investido', type: 'line' as const, color: 'var(--ink-3)', dashed: true, values: pts.map((p) => p.contributed) },
        ],
      }
    }
    if (isLoan) {
      return {
        labels,
        tip,
        title: 'Saldo devedor',
        series: [{ key: 'bal', label: 'Saldo devedor', type: 'area' as const, color: 'var(--neg)', values: pts.map((p) => -p.balance) }],
      }
    }
    return null
  }, [values, s.timing, s.freq, isInvest, isLoan])

  /* ---------- Histórico automático */
  const resultText = values ? describeTarget(s.target, values, s, f) : ''
  useAutoHistory(
    'tvm',
    s,
    setS,
    values
      ? {
          title: titleFor(s, values, f),
          summary: resultText,
          flows: tvmFlows(values, s),
          interest: summary ? Math.abs(summary.net) : null,
          taxes: taxCalc && 'result' in taxCalc && taxCalc.result ? taxCalc.result.tax : null,
        }
      : null,
  )

  const loadExample = (e: Partial<TvmState>) => setS({ ...initialTvm(), ...e, historyId: null })
  const invert = () => set({ pvDir: (s.pvDir * -1) as Dir, pmtDir: (s.pmtDir * -1) as Dir, fvDir: (s.fvDir * -1) as Dir })

  /* ---------- Campos */
  const moneyRow = (key: 'pv' | 'pmt' | 'fv', term: 'pv' | 'pmt' | 'fv') => {
    const dirKey = `${key}Dir` as 'pvDir' | 'pmtDir' | 'fvDir'
    const isTarget = s.target === key
    const computed = isTarget && values ? values[key] : null
    const dir: Dir = isTarget ? (computed !== null && computed < 0 ? -1 : 1) : s[dirKey]
    return (
      <TargetRow
        active={isTarget}
        onSelect={() => set({ target: key })}
        label={<Term k={term}>{NAMES[key]}</Term>}
        aside={(isTarget ? computed !== null && Math.abs(computed) > 1e-12 : s[key] !== null && s[key] !== 0) && (
          <DirectionChip dir={dir} readOnly={isTarget} onChange={(d) => set({ [dirKey]: d } as Partial<TvmState>)} />
        )}
      >
        <div className="relative">
          <span className="pointer-events-none absolute inset-y-0 left-2.5 flex items-center text-[12.5px] text-ink-3">R$</span>
          <NumberInput
            absolute
            value={isTarget ? computed : s[key]}
            readOnly={isTarget}
            onChange={(v) => set({ [key]: v } as Partial<TvmState>)}
            onNegativeTyped={() => set({ [dirKey]: -1 } as Partial<TvmState>)}
            placeholder={isTarget ? 'calculado' : '0,00'}
            maxDecimals={isTarget ? f.decimals.moneyDecimals : 8}
            ariaLabel={NAMES[key]}
            className={cx('pl-9', isTarget && 'font-semibold text-accent-ink!')}
          />
        </div>
      </TargetRow>
    )
  }

  const form = (
    <Panel bodyClassName="flex flex-col gap-4 p-4">
      <Field label="Calcular">
        <Segmented value={s.target} onChange={(target) => set({ target })} options={TARGETS} ariaLabel="Variável a calcular" />
      </Field>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Pagamentos" term="pmt">
          <Select value={s.freq} onChange={(freq) => set({ freq })} options={FREQ_OPTIONS} ariaLabel="Periodicidade dos pagamentos" />
        </Field>
        <Field label="Momento" term="timing">
          <Segmented
            value={s.timing}
            onChange={(timing) => set({ timing })}
            options={[
              { value: 'end', label: 'Final', title: 'END — no final de cada período' },
              { value: 'begin', label: 'Início', title: 'BEGIN — no início de cada período' },
            ]}
          />
        </Field>
      </div>

      <div className="-mx-4 flex flex-col">
        {moneyRow('pv', 'pv')}
        {moneyRow('pmt', 'pmt')}
        {moneyRow('fv', 'fv')}
        <TargetRow
          active={s.target === 'nper'}
          onSelect={() => set({ target: 'nper' })}
          label={<Term k="nper">{NAMES.nper}</Term>}
          aside={
            <span className="text-[11.5px] text-ink-3">
              {(() => {
                const n = s.target === 'nper' ? values?.nper : s.nper
                return n ? `${UNIT_ADJ[s.freq]} · ${monthsToText(n * UNIT_MONTHS[s.freq])}` : UNIT_ADJ[s.freq]
              })()}
            </span>
          }
        >
          <NumberInput
            value={s.target === 'nper' ? (values?.nper ?? null) : s.nper}
            readOnly={s.target === 'nper'}
            onChange={(nper) => set({ nper })}
            placeholder={s.target === 'nper' ? 'calculado' : '0'}
            maxDecimals={s.target === 'nper' ? 4 : 8}
            ariaLabel="Número de períodos"
            className={cx(s.target === 'nper' && 'font-semibold text-accent-ink!')}
          />
        </TargetRow>
        <TargetRow active={s.target === 'rate'} onSelect={() => set({ target: 'rate' })} label={<Term k="rate">{NAMES.rate}</Term>}>
          <RateInput
            value={s.target === 'rate' ? (rateDisplay ?? null) : s.rate}
            onChange={(rate) => set({ rate })}
            unit={s.rateUnit}
            onUnit={(rateUnit) => set({ rateUnit })}
            readOnly={s.target === 'rate'}
            placeholder={s.target === 'rate' ? 'calculada' : '0,00'}
          />
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <Segmented
              size="sm"
              value={s.rateKind}
              onChange={(rateKind) => set({ rateKind })}
              options={[
                { value: 'effective', label: 'Efetiva' },
                { value: 'nominal', label: 'Nominal' },
              ]}
            />
            {s.rateKind === 'nominal' && (
              <span className="inline-flex items-center gap-1.5 text-[12px] text-ink-3">
                capitalização
                <Select value={s.cap} onChange={(cap) => set({ cap })} options={CAP_OPTIONS} className="w-28 [&_select]:h-7 [&_select]:text-[12.5px]" />
              </span>
            )}
          </div>
        </TargetRow>
      </div>

      <div className="flex flex-wrap items-center gap-1.5">
        <Button size="sm" variant="ghost" icon={<ArrowLeftRight className="size-3.5" />} onClick={invert} title="Troca entradas por saídas em todos os valores">
          Inverter entradas e saídas
        </Button>
        <Button size="sm" variant="ghost" icon={<Eraser className="size-3.5" />} onClick={() => setS(initialTvm())}>
          Limpar
        </Button>
      </div>

      <p className="border-t border-line pt-3 text-[12px] leading-snug text-ink-3">
        <span className="font-medium text-ink-2">Convenção de sinais.</span> Dinheiro que sai do seu bolso é <span className="text-neg">saída (−)</span>;
        o que volta para você é <span className="text-pos">entrada (+)</span>. Clique na etiqueta para alternar; digitar um valor negativo marca saída. Campos de
        valor em branco contam como zero.
      </p>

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

  const result = (
    <div className="flex flex-col gap-4">
      <Panel bodyClassName="p-5">
        {!res.ok ? (
          filled < 4 ? (
            <Empty title="Preencha os campos para calcular">
              Informe quatro das cinco variáveis e escolha qual calcular. O resultado é atualizado automaticamente.
            </Empty>
          ) : (
            <Notice tone="error">{res.error}</Notice>
          )
        ) : (
          values && (
            <div className="flex flex-col gap-5">
              <TargetHeadline s={s} values={values} rateDisplay={rateDisplay ?? null} />
              {res.warnings.length > 0 && <Notice tone="warn">{res.warnings.join(' ')}</Notice>}
              {res.value.roots && res.value.roots.length > 1 && (
                <Notice tone="warn">
                  Soluções encontradas: {res.value.roots.map((r) => `${f.pct(r)} ${UNIT_SUFFIX[s.freq]}`).join(' · ')}
                </Notice>
              )}

              {summary && (
                <div>
                  {isInvest ? (
                    <>
                      <StatRow label="Capital inicial" value={f.money(-values.pv)} copy={f.moneyRaw(-values.pv)} />
                      {values.pmt !== 0 && (
                        <StatRow
                          label={values.pmt < 0 ? 'Total aportado' : 'Total retirado'}
                          sub={`${fx(values.nper, 2).replace(/,00$/, '')} × ${f.money(Math.abs(values.pmt))}`}
                          value={f.money(summary.pmtTotal)}
                          copy={f.moneyRaw(summary.pmtTotal)}
                        />
                      )}
                      <StatRow label="Total investido" value={f.money(summary.totalOut)} copy={f.moneyRaw(summary.totalOut)} />
                      <StatRow label="Juros acumulados" value={f.money(summary.net)} tone={summary.net >= 0 ? 'pos' : 'neg'} copy={f.moneyRaw(summary.net)} />
                      <StatRow label="Valor final" value={f.money(values.fv)} strong copy={f.moneyRaw(values.fv)} />
                      <StatRow label="Rentabilidade acumulada" value={summary.netPct === null ? '—' : f.pct(summary.netPct)} />
                    </>
                  ) : isLoan ? (
                    <>
                      <StatRow label="Valor recebido" value={f.money(values.pv)} copy={f.moneyRaw(values.pv)} />
                      <StatRow label="Total pago" value={f.money(summary.totalOut)} copy={f.moneyRaw(summary.totalOut)} />
                      <StatRow label="Juros pagos" value={f.money(-summary.net)} tone="neg" strong copy={f.moneyRaw(-summary.net)} />
                      <StatRow label="Juros sobre o valor recebido" value={summary.netPct === null ? '—' : f.pct(-summary.netPct)} />
                    </>
                  ) : (
                    <>
                      <StatRow label="Total de entradas" value={f.money(summary.totalIn)} tone="pos" />
                      <StatRow label="Total de saídas" value={f.money(-summary.totalOut)} tone="neg" />
                      <StatRow label="Resultado nominal" value={f.money(summary.net)} strong />
                    </>
                  )}
                  <StatRow
                    label="Taxa por período de pagamento"
                    value={`${f.pct(ratePerPeriod)} ${UNIT_SUFFIX[s.freq]}`}
                    sub={
                      s.freq === 'month'
                        ? `${f.pct(convertEffective(ratePerPeriod, 'month', 'year'))} a.a. efetiva`
                        : `${f.pct(convertEffective(ratePerPeriod, s.freq, 'month'))} a.m. efetiva`
                    }
                    term="effective"
                  />
                </div>
              )}

              {chart && (
                <TimeChart
                  title={chart.title}
                  labels={chart.labels}
                  tipLabels={chart.tip}
                  series={chart.series}
                  format={(v) => f.money(v)}
                  height={200}
                />
              )}

              <Disclosure label="Ver cálculo">
                <TvmExplain s={s} values={values} />
              </Disclosure>
            </div>
          )
        )}
      </Panel>

      {s.taxOn && res.ok && taxCalc && (
        <Panel title="Após impostos e custos">
          {'error' in taxCalc && taxCalc.error ? (
            <Notice>{taxCalc.error}</Notice>
          ) : (
            'result' in taxCalc && taxCalc.result && <TaxResults r={taxCalc.result} warnings={taxCalc.warnings} />
          )}
          <p className="mt-3 text-[11.5px] leading-snug text-ink-3">
            Simulação em dias corridos (mês = 365/12 dias) com a mesma rentabilidade bruta do cálculo acima. O valor final bruto é resgatado no vencimento.
          </p>
        </Panel>
      )}
    </div>
  )

  return (
    <>
      <div className="mb-4 flex justify-end">
        <Menu
          label="Exemplos"
          icon={<Sparkles className="size-3.5" />}
          items={EXAMPLES.map((e) => ({ label: e.label, hint: e.hint, onSelect: () => loadExample(e.state) }))}
        />
      </div>
      <SplitLayout
        form={form}
        result={result}
        summary={
          values
            ? {
                label: NAMES[s.target],
                value:
                  s.target === 'rate'
                    ? `${f.num(rateDisplay ?? NaN, f.decimals.rateDecimals)}% ${UNIT_SUFFIX[s.rateUnit]}`
                    : s.target === 'nper'
                      ? f.num(values.nper, 2)
                      : f.money(Math.abs(values[s.target])),
              }
            : null
        }
      />
    </>
  )
}

function TargetRow({
  active,
  onSelect,
  label,
  aside,
  children,
}: {
  active: boolean
  onSelect: () => void
  label: ReactNode
  aside?: ReactNode
  children: ReactNode
}) {
  return (
    <div
      className={cx(
        'relative flex flex-col gap-1.5 border-l-2 px-4 py-2.5 transition-colors duration-150',
        active ? 'border-accent bg-accent-soft' : 'border-transparent',
      )}
    >
      <div className="flex min-h-5 items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <button
            type="button"
            role="radio"
            aria-checked={active}
            onClick={onSelect}
            title={active ? 'Variável calculada' : 'Calcular esta variável'}
            className={cx(
              'flex size-3.5 items-center justify-center rounded-full border transition-colors',
              active ? 'border-accent bg-accent' : 'border-line-strong hover:border-ink-3',
            )}
          >
            {active && <span className="size-1.5 rounded-full bg-on-accent" />}
          </button>
          <span className={cx('label', active && 'text-accent-ink')}>{label}</span>
          {active && <span className="text-[11px] font-medium text-accent-ink">calculado</span>}
        </div>
        {aside}
      </div>
      {children}
    </div>
  )
}

function TargetHeadline({ s, values, rateDisplay }: { s: TvmState; values: TvmValues; rateDisplay: number | null }) {
  const f = useFmt()
  const t = s.target
  if (t === 'rate') {
    const r = values.rate
    const kind = s.rateKind === 'nominal' ? ` nominal (cap. ${CAP_OPTIONS.find((c) => c.value === s.cap)?.label})` : ' efetiva'
    return (
      <Headline
        label={NAMES.rate}
        value={`${f.num(rateDisplay ?? NaN, f.decimals.rateDecimals)}% ${UNIT_SUFFIX[s.rateUnit]}`}
        tone="accent"
        copy={f.num(rateDisplay ?? NaN, f.decimals.rateDecimals)}
        meta={`Taxa${kind}. Equivale a ${f.pct(convertEffective(r, s.freq, 'month'))} a.m. e ${f.pct(convertEffective(r, s.freq, 'year'))} a.a. efetivas.`}
      />
    )
  }
  if (t === 'nper') {
    return (
      <Headline
        label={NAMES.nper}
        value={`${f.num(values.nper, 4)} ${values.nper === 1 ? UNIT_LABEL[s.freq] : s.freq === 'month' ? 'meses' : UNIT_LABEL[s.freq] + 's'}`}
        tone="accent"
        copy={f.num(values.nper, 4)}
        meta={monthsToText(values.nper * UNIT_MONTHS[s.freq])}
      />
    )
  }
  const v = values[t]
  return (
    <Headline
      label={NAMES[t]}
      value={f.money(Math.abs(v))}
      tone="accent"
      copy={f.moneyRaw(Math.abs(v))}
      meta={
        Math.abs(v) < 1e-9 ? undefined : (
          <span className={v >= 0 ? 'text-pos' : 'text-neg'}>
            {v >= 0 ? 'Entrada' : 'Saída'}
            {t === 'pmt' ? ` ${UNIT_ADJ[s.freq]}${s.timing === 'begin' ? ', no início de cada período' : ''}` : ''}
          </span>
        )
      }
    />
  )
}

function TvmExplain({ s, values }: { s: TvmState; values: TvmValues }) {
  const f = useFmt()
  const { rate: i, nper: n, pmt, pv, fv } = values
  const k = s.timing === 'begin' ? 1 : 0
  const I = fx(i, 8)
  const N = fx(n, 4).replace(/,0000$/, '')
  const M = (x: number) => `(${fx(x, 2)})`
  const lines: { label?: string; expr: string }[] = []
  const zero = i === 0
  switch (s.target) {
    case 'fv':
      lines.push({ label: 'Fórmula', expr: zero ? 'FV = −(PV + PMT·n)' : 'FV = −[ PV·(1+i)^n + PMT·(1+i·k)·((1+i)^n − 1)/i ]' })
      lines.push({
        label: 'Valores',
        expr: zero
          ? `FV = −(${M(pv)} + ${M(pmt)}·${N})`
          : `FV = −[ ${M(pv)}·(1+${I})^${N} + ${M(pmt)}·(1+${I}·${k})·((1+${I})^${N} − 1)/${I} ]`,
      })
      break
    case 'pv':
      lines.push({ label: 'Fórmula', expr: zero ? 'PV = −(FV + PMT·n)' : 'PV = −[ FV·(1+i)^−n + PMT·(1+i·k)·(1 − (1+i)^−n)/i ]' })
      lines.push({
        label: 'Valores',
        expr: zero
          ? `PV = −(${M(fv)} + ${M(pmt)}·${N})`
          : `PV = −[ ${M(fv)}·(1+${I})^−${N} + ${M(pmt)}·(1+${I}·${k})·(1 − (1+${I})^−${N})/${I} ]`,
      })
      break
    case 'pmt':
      lines.push({ label: 'Fórmula', expr: zero ? 'PMT = −(PV + FV)/n' : 'PMT = −[ PV + FV·(1+i)^−n ] / [ (1+i·k)·(1 − (1+i)^−n)/i ]' })
      lines.push({
        label: 'Valores',
        expr: zero
          ? `PMT = −(${M(pv)} + ${M(fv)})/${N}`
          : `PMT = −[ ${M(pv)} + ${M(fv)}·(1+${I})^−${N} ] / [ (1+${I}·${k})·(1 − (1+${I})^−${N})/${I} ]`,
      })
      break
    case 'nper':
      lines.push({ label: 'Fórmula', expr: zero ? 'n = −(PV + FV)/PMT' : 'n = ln[ (PMT·(1+i·k)/i − FV) / (PMT·(1+i·k)/i + PV) ] / ln(1+i)' })
      lines.push({
        label: 'Valores',
        expr: zero
          ? `n = −(${M(pv)} + ${M(fv)})/${M(pmt)}`
          : `n = ln[ (${M(pmt)}·(1+${I}·${k})/${I} − ${M(fv)}) / (${M(pmt)}·(1+${I}·${k})/${I} + ${M(pv)}) ] / ln(1+${I})`,
      })
      break
    case 'rate':
      lines.push({ label: 'Equação resolvida', expr: 'PV·(1+i)^n + PMT·(1+i·k)·((1+i)^n − 1)/i + FV = 0' })
      lines.push({ label: 'Valores', expr: `${M(pv)}·(1+i)^${N} + ${M(pmt)}·(1+i·${k})·((1+i)^${N} − 1)/i + ${M(fv)} = 0` })
      lines.push({ label: 'Verificação (resíduo com a taxa encontrada)', expr: fx(tvmEquation(values, s.timing), 10) })
      break
  }
  const result =
    s.target === 'rate' ? `i = ${fx(i, 10)} por período` : s.target === 'nper' ? `n = ${fx(n, 6)}` : `${s.target.toUpperCase()} = ${f.money(values[s.target])}`
  lines.push({ label: 'Resultado', expr: result })
  const rateNote =
    s.target !== 'rate' && s.rate !== null && (s.rateUnit !== s.freq || s.rateKind === 'nominal')
      ? ` A taxa informada (${fx(s.rate, 4)}% ${UNIT_SUFFIX[s.rateUnit]} ${s.rateKind === 'nominal' ? 'nominal' : 'efetiva'}) foi convertida para a periodicidade dos pagamentos: i = ${fx(i * 100, 6)}% ${UNIT_SUFFIX[s.freq]}, por equivalência composta (1+i₁)^(p₁/p₂) − 1.`
      : ''
  return (
    <Formula
      lines={lines}
      note={
        <>
          k = {k} ({s.timing === 'begin' ? 'pagamentos no início — BEGIN' : 'pagamentos no final — END'}). Valores com sinal: saídas negativas,
          entradas positivas (mesma convenção do Excel e da HP 12C).{rateNote}
          {s.target === 'rate' && ' A taxa é encontrada numericamente: varredura de −99,99% a 1.000.000% por período, refinada pelo método de Brent.'}
        </>
      }
    />
  )
}

function describeTarget(t: TvmVar, v: TvmValues, s: TvmState, f: ReturnType<typeof useFmt>): string {
  if (t === 'rate') return `i = ${f.pct(v.rate)} ${UNIT_SUFFIX[s.freq]}`
  if (t === 'nper') return `N = ${f.num(v.nper, 2)} ${UNIT_LABEL[s.freq] === 'mês' ? 'meses' : 'períodos'}`
  return `${t.toUpperCase()} = ${f.money(v[t])}`
}

function titleFor(s: TvmState, v: TvmValues, f: ReturnType<typeof useFmt>): string {
  const n = `${f.num(v.nper, 0)} ${s.freq === 'month' ? 'meses' : 'períodos'}`
  if (v.pv > 0) return `Financiamento de ${f.money(v.pv)} em ${n}`
  if (v.pmt < 0 && v.pv <= 0) return `Aportes de ${f.money(-v.pmt)} por ${n}`
  if (v.pv < 0) return `Aplicação de ${f.money(-v.pv)} por ${n}`
  return `Cálculo de ${NAMES[s.target].toLowerCase()}`
}
