import type { ReactNode } from 'react'
import {
  convertEffective,
  discountReceivable,
  fisherNominal,
  fisherReal,
  implicitRate,
  minimumCashDiscount,
  perpetuity,
  periodsPerYear,
  planNominal,
  planPresentValue,
  simpleInterest,
  toEffective,
  UNIT_SUFFIX,
  type DayBase,
  type DiscountMethod,
  type PeriodUnit,
} from '../../lib/finance'
import { fmtNumber } from '../../lib/format'
import { navigate } from '../../lib/router'
import { useModuleState } from '../../state/store'
import { PageHeader } from '../../components/Shell'
import { CAP_OPTIONS, RATE_UNIT_OPTIONS, RATE_UNIT_OPTIONS_DAY, RateInput, useFmt } from '../../components/finance-ui'
import { Empty, Field, Headline, Notice, NumberField, NumberInput, Panel, Segmented, Select, SplitLayout, StatRow, Switch, Tabs, Term } from '../../components/ui'

type ToolKey = 'taxas' | 'real' | 'simples' | 'recebiveis' | 'equivalencia' | 'perpetuidade'

const TOOLS: { value: ToolKey; label: string }[] = [
  { value: 'taxas', label: 'Conversão de taxas' },
  { value: 'real', label: 'Taxa real' },
  { value: 'simples', label: 'Juros simples' },
  { value: 'recebiveis', label: 'Desconto de recebíveis' },
  { value: 'equivalencia', label: 'À vista × parcelado' },
  { value: 'perpetuidade', label: 'Perpetuidade' },
]

export interface ToolsState {
  historyId: string | null
  conv: { rate: number | null; unit: PeriodUnit; kind: 'effective' | 'nominal'; cap: PeriodUnit; dayBase: DayBase }
  real: { nominal: number | null; inflation: number | null; unit: PeriodUnit }
  simple: { principal: number | null; rate: number | null; unit: PeriodUnit; periods: number | null; periodUnit: PeriodUnit }
  recv: { nominal: number | null; days: number | null; rate: number | null; method: DiscountMethod; fees: number | null }
  equiv: {
    cash: number | null
    down: number | null
    count: number | null
    installment: number | null
    grace: number | null
    timing: 'end' | 'begin'
    rate: number | null
    rateUnit: PeriodUnit
  }
  perp: { payment: number | null; rate: number | null; growth: number | null; immediate: boolean; unit: PeriodUnit }
}

export function initialTools(): ToolsState {
  return {
    historyId: null,
    conv: { rate: null, unit: 'year', kind: 'effective', cap: 'month', dayBase: 252 },
    real: { nominal: null, inflation: null, unit: 'year' },
    simple: { principal: null, rate: null, unit: 'month', periods: null, periodUnit: 'month' },
    recv: { nominal: null, days: null, rate: null, method: 'commercial', fees: null },
    equiv: { cash: null, down: null, count: null, installment: null, grace: 0, timing: 'end', rate: null, rateUnit: 'month' },
    perp: { payment: null, rate: null, growth: null, immediate: false, unit: 'year' },
  }
}

function normalize(raw: unknown): ToolsState {
  const b = initialTools()
  if (!raw || typeof raw !== 'object') return b
  const r = raw as Partial<ToolsState>
  return {
    historyId: null,
    conv: { ...b.conv, ...r.conv },
    real: { ...b.real, ...r.real },
    simple: { ...b.simple, ...r.simple },
    recv: { ...b.recv, ...r.recv },
    equiv: { ...b.equiv, ...r.equiv },
    perp: { ...b.perp, ...r.perp },
  }
}

export function ToolsPage({ sub }: { sub: string | null }) {
  const tool = (TOOLS.some((t) => t.value === sub) ? sub : 'taxas') as ToolKey
  const [s, setS] = useModuleState('tools', initialTools, normalize)
  const patch = <K extends Exclude<keyof ToolsState, 'historyId'>>(k: K, p: Partial<ToolsState[K]>) =>
    setS((prev) => ({ ...prev, [k]: { ...prev[k], ...p } }))
  return (
    <>
      <PageHeader title="Ferramentas" description="Cálculos rápidos do dia a dia." />
      <Tabs className="mb-5" value={tool} onChange={(v) => navigate('ferramentas', v)} tabs={TOOLS} />
      {tool === 'taxas' && <RateConversion s={s.conv} set={(p) => patch('conv', p)} />}
      {tool === 'real' && <RealRate s={s.real} set={(p) => patch('real', p)} />}
      {tool === 'simples' && <Simple s={s.simple} set={(p) => patch('simple', p)} />}
      {tool === 'recebiveis' && <Receivables s={s.recv} set={(p) => patch('recv', p)} />}
      {tool === 'equivalencia' && <Equivalence s={s.equiv} set={(p) => patch('equiv', p)} />}
      {tool === 'perpetuidade' && <Perpetuity s={s.perp} set={(p) => patch('perp', p)} />}
    </>
  )
}

function Result({ children, empty }: { children: ReactNode; empty?: ReactNode }) {
  return <Panel bodyClassName="p-5">{children || <Empty title={empty ?? 'Preencha os campos'} />}</Panel>
}

/* ------------------------------------------------------------------ Conversão de taxas */

function RateConversion({ s, set }: { s: ToolsState['conv']; set: (p: Partial<ToolsState['conv']>) => void }) {
  const f = useFmt()
  const units: PeriodUnit[] = ['day', 'month', 'quarter', 'semester', 'year']
  const valid = s.rate !== null
  const eff = (u: PeriodUnit) => toEffective({ value: (s.rate ?? 0) / 100, unit: s.unit, kind: s.kind, capitalization: s.cap }, u, s.dayBase)
  const annual = valid ? eff('year') : NaN
  const nominalMonthly = valid ? eff('month') * 12 : NaN
  const nominalDaily = valid ? eff('day') * s.dayBase : NaN
  return (
    <SplitLayout
      form={
        <Panel bodyClassName="flex flex-col gap-4">
          <Field label="Taxa informada">
            <RateInput value={s.rate} onChange={(rate) => set({ rate })} unit={s.unit} onUnit={(unit) => set({ unit })} units={RATE_UNIT_OPTIONS_DAY} />
          </Field>
          <Field label="Tipo de taxa" term={s.kind === 'nominal' ? 'nominal' : 'effective'}>
            <Segmented
              value={s.kind}
              onChange={(kind) => set({ kind })}
              options={[
                { value: 'effective', label: 'Efetiva' },
                { value: 'nominal', label: 'Nominal' },
              ]}
            />
          </Field>
          {s.kind === 'nominal' && (
            <Field label="Capitalização">
              <Select value={s.cap} onChange={(cap) => set({ cap })} options={CAP_OPTIONS} />
            </Field>
          )}
          <Field label="Base de dias" hint="252 dias úteis (mercado financeiro), 360 (comercial) ou 365 (corridos)">
            <Segmented
              value={String(s.dayBase) as '252' | '360' | '365'}
              onChange={(v) => set({ dayBase: Number(v) as DayBase })}
              options={[
                { value: '252', label: '252 úteis' },
                { value: '360', label: '360' },
                { value: '365', label: '365 corridos' },
              ]}
            />
          </Field>
        </Panel>
      }
      result={
        <Result>
          {valid && Number.isFinite(annual) ? (
            <div className="flex flex-col gap-4">
              <Headline label="Taxa efetiva anual" value={`${f.pct(annual)} a.a.`} tone="accent" copy={f.pctRaw(annual)} />
              <div>
                {units.map((u) => (
                  <StatRow
                    key={u}
                    label={`Efetiva ${u === 'day' ? `diária (base ${s.dayBase})` : CAP_OPTIONS.find((c) => c.value === u)?.label}`}
                    value={`${f.pct(eff(u), Math.max(f.decimals.rateDecimals, u === 'day' ? 6 : 0))} ${UNIT_SUFFIX[u]}`}
                    copy={fmtNumber(eff(u) * 100, 8)}
                  />
                ))}
                <StatRow label="Nominal anual, capitalização mensal" term="nominal" value={`${f.pct(nominalMonthly)} a.a.`} copy={fmtNumber(nominalMonthly * 100, 8)} />
                <StatRow label={`Nominal anual, capitalização diária (${s.dayBase})`} value={`${f.pct(nominalDaily)} a.a.`} copy={fmtNumber(nominalDaily * 100, 8)} />
              </div>
              <p className="text-[11.5px] leading-snug text-ink-3">
                Equivalência composta: (1 + i₁)^(n₁/n₂) − 1. Um ano tem {s.dayBase} dias na base escolhida; as demais periodicidades usam 12 meses, 4
                trimestres e 2 semestres.
              </p>
            </div>
          ) : valid ? (
            <Notice tone="error">A taxa precisa ser maior que −100%.</Notice>
          ) : null}
        </Result>
      }
    />
  )
}

/* ------------------------------------------------------------------ Taxa real */

function RealRate({ s, set }: { s: ToolsState['real']; set: (p: Partial<ToolsState['real']>) => void }) {
  const f = useFmt()
  const r = s.nominal !== null && s.inflation !== null ? fisherReal(s.nominal / 100, s.inflation / 100) : null
  const sfx = UNIT_SUFFIX[s.unit]
  return (
    <SplitLayout
      form={
        <Panel bodyClassName="flex flex-col gap-4">
          <Field label="Periodicidade">
            <Select value={s.unit} onChange={(unit) => set({ unit })} options={RATE_UNIT_OPTIONS.map((o) => ({ ...o, label: o.label.replace('% ', '') }))} />
          </Field>
          <NumberField label="Taxa nominal" suffix={`% ${sfx}`} value={s.nominal} onChange={(nominal) => set({ nominal })} placeholder="0,00" />
          <NumberField label="Inflação do período" suffix={`% ${sfx}`} value={s.inflation} onChange={(inflation) => set({ inflation })} placeholder="0,00" />
        </Panel>
      }
      result={
        <Result>
          {r &&
            (r.ok ? (
              <div className="flex flex-col gap-4">
                <Headline label={<Term k="fisher">Taxa real</Term>} value={`${f.pct(r.value)} ${sfx}`} tone={r.value >= 0 ? 'accent' : 'neg'} copy={f.pctRaw(r.value)} />
                <div>
                  <StatRow label="Aproximação simples (nominal − inflação)" value={`${f.pct((s.nominal! - s.inflation!) / 100)} ${sfx}`} tone="muted" />
                  <StatRow label="Taxa real equivalente ao ano" value={`${f.pct(convertEffective(r.value, s.unit, 'year'))} a.a.`} />
                  <StatRow
                    label="Nominal necessária para 1% real"
                    value={`${f.pct(fisherNominal(0.01, s.inflation! / 100))} ${sfx}`}
                    sub="Referência rápida para metas de ganho real"
                  />
                </div>
                <p className="text-[11.5px] leading-snug text-ink-3">Equação de Fisher: (1 + nominal) = (1 + real) × (1 + inflação).</p>
              </div>
            ) : (
              <Notice tone="error">{r.error}</Notice>
            ))}
        </Result>
      }
    />
  )
}

/* ------------------------------------------------------------------ Juros simples */

function Simple({ s, set }: { s: ToolsState['simple']; set: (p: Partial<ToolsState['simple']>) => void }) {
  const f = useFmt()
  // Converte o prazo para a periodicidade da taxa (proporcional, regime simples).
  const n = s.periods === null ? null : (s.periods * periodsPerYear(s.unit, 360)) / periodsPerYear(s.periodUnit, 360)
  const r = s.principal !== null && s.rate !== null && n !== null ? simpleInterest(s.principal, s.rate / 100, n) : null
  return (
    <SplitLayout
      form={
        <Panel bodyClassName="flex flex-col gap-4">
          <NumberField label="Capital" prefix="R$" value={s.principal} onChange={(principal) => set({ principal })} placeholder="0,00" />
          <Field label="Taxa de juros simples">
            <RateInput value={s.rate} onChange={(rate) => set({ rate })} unit={s.unit} onUnit={(unit) => set({ unit })} units={RATE_UNIT_OPTIONS_DAY} />
          </Field>
          <Field label="Prazo">
            <div className="flex gap-1.5">
              <NumberInput value={s.periods} onChange={(periods) => set({ periods })} placeholder="0" ariaLabel="Prazo" className="min-w-0 flex-1" />
              <Select
                value={s.periodUnit}
                onChange={(periodUnit) => set({ periodUnit })}
                options={[
                  { value: 'day', label: 'dias' },
                  { value: 'month', label: 'meses' },
                  { value: 'quarter', label: 'trimestres' },
                  { value: 'semester', label: 'semestres' },
                  { value: 'year', label: 'anos' },
                ]}
                className="w-[112px] shrink-0"
              />
            </div>
          </Field>
          <p className="text-[11.5px] text-ink-3">Prazos em dias usam o ano comercial de 360 dias (mês de 30 dias).</p>
        </Panel>
      }
      result={
        <Result>
          {r &&
            (r.ok ? (
              <div className="flex flex-col gap-4">
                <Headline label="Montante" value={f.money(r.value.amount)} tone="accent" copy={f.moneyRaw(r.value.amount)} />
                <div>
                  <StatRow label="Juros" value={f.money(r.value.interest)} tone="pos" copy={f.moneyRaw(r.value.interest)} />
                  <StatRow label={`Prazo em períodos da taxa (${UNIT_SUFFIX[s.unit]})`} value={fmtNumber(n!, 4, 0)} />
                  {r.value.equivalentCompound !== null && (
                    <StatRow label="Taxa composta equivalente" value={`${f.pct(r.value.equivalentCompound)} ${UNIT_SUFFIX[s.unit]}`} sub="Mesmo montante, no mesmo prazo, com juros compostos" />
                  )}
                </div>
                <p className="text-[11.5px] leading-snug text-ink-3">J = C · i · n e M = C · (1 + i · n). Juros simples não capitalizam.</p>
              </div>
            ) : (
              <Notice tone="error">{r.error}</Notice>
            ))}
        </Result>
      }
    />
  )
}

/* ------------------------------------------------------------------ Recebíveis */

function Receivables({ s, set }: { s: ToolsState['recv']; set: (p: Partial<ToolsState['recv']>) => void }) {
  const f = useFmt()
  const r =
    s.nominal !== null && s.days !== null && s.rate !== null
      ? discountReceivable({ nominal: s.nominal, days: s.days, monthlyRate: s.rate / 100, method: s.method, fees: s.fees ?? 0 })
      : null
  return (
    <SplitLayout
      form={
        <Panel bodyClassName="flex flex-col gap-4">
          <NumberField label="Valor nominal (de face)" prefix="R$" value={s.nominal} onChange={(nominal) => set({ nominal })} placeholder="0,00" />
          <div className="grid grid-cols-2 gap-3">
            <NumberField label="Prazo até o vencimento" suffix="dias" value={s.days} onChange={(days) => set({ days })} placeholder="0" />
            <NumberField label="Taxa de desconto" suffix="% a.m." value={s.rate} onChange={(rate) => set({ rate })} placeholder="0,00" className="[&_input]:pr-14" />
          </div>
          <Field label="Modalidade" term={s.method === 'commercial' ? 'commercialDiscount' : 'rationalDiscount'}>
            <Select
              value={s.method}
              onChange={(method) => set({ method })}
              options={[
                { value: 'commercial', label: 'Desconto comercial simples (por fora)' },
                { value: 'rational', label: 'Desconto racional simples (por dentro)' },
                { value: 'compound', label: 'Desconto racional composto' },
              ]}
            />
          </Field>
          <NumberField label="Tarifas e custos da operação" prefix="R$" value={s.fees} onChange={(fees) => set({ fees })} placeholder="0,00" />
        </Panel>
      }
      result={
        <Result>
          {r &&
            (r.ok ? (
              <div className="flex flex-col gap-4">
                <Headline label="Valor líquido recebido hoje" value={f.money(r.value.netReceived)} tone="accent" copy={f.moneyRaw(r.value.netReceived)} />
                <div>
                  <StatRow label="Valor presente (antes das tarifas)" value={f.money(r.value.presentValue)} />
                  <StatRow label="Desconto" value={f.money(-r.value.discount)} tone="neg" />
                  {!!s.fees && <StatRow label="Tarifas" value={f.money(-s.fees)} tone="neg" />}
                  <StatRow label="Custo efetivo da antecipação" value={`${f.pct(r.value.effectiveMonthly)} a.m.`} tone="accent" strong sub={`${f.pct(r.value.effectiveAnnual)} a.a.`} copy={f.pctRaw(r.value.effectiveMonthly)} />
                </div>
                <p className="text-[11.5px] leading-snug text-ink-3">
                  Mês comercial de 30 dias (n = {fmtNumber(r.value.months, 4)} meses). O custo efetivo é a taxa composta que transforma o valor líquido recebido no
                  valor nominal: (N / líquido)^(1/n) − 1. No desconto comercial ele é sempre maior que a taxa nominal informada.
                </p>
              </div>
            ) : (
              <Notice tone="error">{r.error}</Notice>
            ))}
        </Result>
      }
    />
  )
}

/* ------------------------------------------------------------------ Equivalência */

function Equivalence({ s, set }: { s: ToolsState['equiv']; set: (p: Partial<ToolsState['equiv']>) => void }) {
  const f = useFmt()
  const plan = { down: s.down ?? 0, count: s.count ?? 0, installment: s.installment ?? 0, grace: s.grace ?? 0, timing: s.timing }
  const hasPlan = plan.count > 0 && plan.installment > 0
  const opp = s.rate === null ? null : convertEffective(s.rate / 100, s.rateUnit, 'month')
  const pv = hasPlan && opp !== null ? planPresentValue(plan, opp) : null
  const minDisc = hasPlan && opp !== null ? minimumCashDiscount(plan, opp) : null
  const implicit = hasPlan && s.cash ? implicitRate(s.cash, plan) : null
  const nominal = planNominal(plan)
  const offered = s.cash && nominal > 0 ? 1 - s.cash / nominal : null
  return (
    <SplitLayout
      form={
        <Panel bodyClassName="flex flex-col gap-4">
          <div className="grid grid-cols-2 gap-3">
            <NumberField label="Entrada" prefix="R$" value={s.down} onChange={(down) => set({ down })} placeholder="0,00" />
            <NumberField label="Parcelas mensais" value={s.count} onChange={(count) => set({ count })} placeholder="0" />
            <NumberField label="Valor da parcela" prefix="R$" value={s.installment} onChange={(installment) => set({ installment })} placeholder="0,00" />
            <NumberField label="Carência" suffix="meses" value={s.grace} onChange={(grace) => set({ grace })} term="grace" />
          </div>
          <Field label="Primeira parcela" term="timing">
            <Segmented
              value={s.timing}
              onChange={(timing) => set({ timing })}
              options={[
                { value: 'end', label: 'Após 1 mês (+ carência)' },
                { value: 'begin', label: 'No ato' },
              ]}
            />
          </Field>
          <NumberField label="Preço à vista oferecido" prefix="R$" value={s.cash} onChange={(cash) => set({ cash })} placeholder="opcional" hint="Para calcular a taxa implícita do parcelamento" />
          <Field label="Rendimento do seu dinheiro" term="discountRate" hint="Custo de oportunidade, de preferência já líquido de impostos">
            <RateInput value={s.rate} onChange={(rate) => set({ rate })} unit={s.rateUnit} onUnit={(rateUnit) => set({ rateUnit })} />
          </Field>
        </Panel>
      }
      result={
        <Result>
          {hasPlan && (
            <div className="flex flex-col gap-4">
              {pv?.ok ? (
                <Headline label="Valor à vista equivalente" value={f.money(pv.value)} tone="accent" copy={f.moneyRaw(pv.value)} meta={`Valor presente do parcelamento a ${f.pct(opp)} a.m.`} />
              ) : (
                <Notice>Informe o rendimento do seu dinheiro para calcular o valor equivalente.</Notice>
              )}
              <div>
                <StatRow label="Total nominal do parcelamento" value={f.money(nominal)} />
                {minDisc?.ok && (
                  <StatRow label="Desconto mínimo para pagar à vista" value={f.pct(minDisc.value, 2)} strong sub={`Sobre o total nominal de ${f.money(nominal)}`} />
                )}
                {offered !== null && <StatRow label="Desconto oferecido" value={f.pct(offered, 2)} />}
                {implicit &&
                  (implicit.ok ? (
                    <StatRow
                      label="Taxa implícita do parcelamento"
                      value={`${f.pct(implicit.value)} a.m.`}
                      sub={`${f.pct(convertEffective(implicit.value, 'month', 'year'))} a.a.`}
                      tone="accent"
                    />
                  ) : (
                    <StatRow label="Taxa implícita do parcelamento" value="—" sub={implicit.error} />
                  ))}
              </div>
              {pv?.ok && s.cash ? (
                <Notice tone={s.cash < pv.value - 0.005 ? 'info' : 'warn'}>
                  {Math.abs(s.cash - pv.value) < 0.005
                    ? 'Indiferente: o preço à vista é igual ao valor presente das parcelas.'
                    : s.cash < pv.value
                      ? `Pagar à vista compensa: economia de ${f.money(pv.value - s.cash)} em valor presente.`
                      : `Parcelar compensa: o parcelamento custa ${f.money(s.cash - pv.value)} a menos em valor presente.`}
                </Notice>
              ) : null}
              <p className="text-[11.5px] leading-snug text-ink-3">
                Pagar à vista vale a pena quando o desconto supera 1 − VP(parcelas) / total nominal. Se a taxa implícita for maior que o rendimento
                do seu dinheiro, o parcelamento embute juros acima do que você ganharia aplicando.
              </p>
            </div>
          )}
        </Result>
      }
    />
  )
}

/* ------------------------------------------------------------------ Perpetuidade */

function Perpetuity({ s, set }: { s: ToolsState['perp']; set: (p: Partial<ToolsState['perp']>) => void }) {
  const f = useFmt()
  const r =
    s.payment !== null && s.rate !== null
      ? perpetuity({ payment: s.payment, rate: s.rate / 100, growth: (s.growth ?? 0) / 100, immediate: s.immediate })
      : null
  const sfx = UNIT_SUFFIX[s.unit]
  return (
    <SplitLayout
      form={
        <Panel bodyClassName="flex flex-col gap-4">
          <Field label="Periodicidade dos pagamentos">
            <Select value={s.unit} onChange={(unit) => set({ unit })} options={RATE_UNIT_OPTIONS.map((o) => ({ ...o, label: o.label.replace('% ', '') }))} />
          </Field>
          <NumberField label="Pagamento por período" prefix="R$" value={s.payment} onChange={(payment) => set({ payment })} placeholder="0,00" hint="Primeiro pagamento ao fim do 1º período" />
          <NumberField label="Taxa de desconto" suffix={`% ${sfx}`} value={s.rate} onChange={(rate) => set({ rate })} placeholder="0,00" className="[&_input]:pr-14" />
          <NumberField label="Crescimento dos pagamentos" suffix={`% ${sfx}`} value={s.growth} onChange={(growth) => set({ growth })} placeholder="0" className="[&_input]:pr-14" />
          <Switch checked={s.immediate} onChange={(immediate) => set({ immediate })} label="Primeiro pagamento hoje" />
        </Panel>
      }
      result={
        <Result>
          {r &&
            (r.ok ? (
              <div className="flex flex-col gap-4">
                <Headline label={<Term k="perpetuity">Valor presente da perpetuidade</Term>} value={f.money(r.value)} tone="accent" copy={f.moneyRaw(r.value)} />
                <p className="text-[12.5px] leading-snug text-ink-2">
                  {s.growth ? 'VP = C / (i − g)' : 'VP = C / i'}
                  {s.immediate ? ' + C (pagamento imediato)' : ''}. Existe apenas quando a taxa de desconto é maior que o crescimento.
                </p>
              </div>
            ) : (
              <Notice tone="error">{r.error}</Notice>
            ))}
        </Result>
      }
    />
  )
}
