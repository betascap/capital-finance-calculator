import { useState } from 'react'
import { generateSequence } from '../../lib/finance'
import { fmtDate } from '../../lib/format'
import { parsePasted, type PasteResult } from '../../lib/paste'
import { Button, Field, NumberField, Segmented, TextInput } from '../../components/ui'
import { DirectionChip, useFmt, type Dir } from '../../components/finance-ui'
import { Dialog } from '../../components/ui'

export interface GeneratedRow {
  period: number
  description: string
  amount: number
}

interface GenState {
  dir: Dir
  amount: number | null
  count: number | null
  start: number | null
  step: number | null
  adjustRate: number | null
  adjustEvery: number | null
  growth: number | null
  down: number | null
  balloon: number | null
  balloonEvery: number | null
  balloonStart: number | null
  balloonAdjust: boolean
  description: string
  replace: boolean
}

const INITIAL: GenState = {
  dir: -1,
  amount: null,
  count: null,
  start: 1,
  step: 1,
  adjustRate: null,
  adjustEvery: 12,
  growth: null,
  down: null,
  balloon: null,
  balloonEvery: 12,
  balloonStart: 12,
  balloonAdjust: true,
  description: '',
  replace: false,
}

export function GeneratorDialog({
  open,
  onClose,
  onApply,
  unitLabel,
  dateMode,
  baseDate,
}: {
  open: boolean
  onClose: () => void
  onApply: (rows: GeneratedRow[], replace: boolean) => void
  unitLabel: string
  dateMode: boolean
  baseDate: string
}) {
  const [g, setG] = useState<GenState>(INITIAL)
  const f = useFmt()
  const set = (p: Partial<GenState>) => setG((x) => ({ ...x, ...p }))
  const rows =
    g.amount && g.count
      ? generateSequence({
          start: g.start ?? 1,
          count: g.count,
          step: g.step ?? 1,
          amount: g.dir * g.amount,
          adjustRate: (g.adjustRate ?? 0) / 100,
          adjustEvery: g.adjustEvery ?? 0,
          growthRate: (g.growth ?? 0) / 100,
          down: g.down ? g.dir * g.down : undefined,
          balloon: g.balloon ? { amount: g.dir * g.balloon, every: g.balloonEvery ?? 12, start: g.balloonStart ?? 12, adjust: g.balloonAdjust } : undefined,
          description: g.description,
        })
      : []
  const total = rows.reduce((s, r) => s + r.amount, 0)
  const u = dateMode ? 'mês' : unitLabel

  return (
    <Dialog
      open={open}
      onClose={onClose}
      title="Gerar sequência de fluxos"
      wide
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancelar
          </Button>
          <Button
            variant="primary"
            disabled={rows.length === 0}
            onClick={() => {
              onApply(rows, g.replace)
              onClose()
            }}
          >
            {g.replace ? 'Substituir tabela' : 'Acrescentar'} ({rows.length} linhas)
          </Button>
        </>
      }
    >
      <div className="grid grid-cols-2 gap-x-3 gap-y-4 sm:grid-cols-3">
        <NumberField
          label="Valor da parcela"
          prefix="R$"
          value={g.amount}
          onChange={(amount) => set({ amount })}
          aside={<DirectionChip dir={g.dir} onChange={(dir) => set({ dir })} />}
          absolute
          onNegativeTyped={() => set({ dir: -1 })}
          className="col-span-2 sm:col-span-1"
        />
        <NumberField label="Quantidade" value={g.count} onChange={(count) => set({ count })} placeholder="60" />
        <NumberField
          label={`Intervalo (${dateMode ? 'meses' : 'períodos'})`}
          value={g.step}
          onChange={(step) => set({ step })}
          hint={dateMode ? '1 = mensal; 12 = anual' : `1 = a cada ${u}`}
        />
        <NumberField
          label={dateMode ? 'Primeira parcela no mês' : 'Primeira parcela no período'}
          value={g.start}
          onChange={(start) => set({ start })}
          hint={dateMode ? `0 = ${fmtDate(baseDate)}` : 'Use valores maiores para carência'}
          term="grace"
        />
        <NumberField label="Entrada na data-base" prefix="R$" value={g.down} onChange={(down) => set({ down })} placeholder="0,00" />
        <Field label="Descrição">
          <TextInput value={g.description} onChange={(description) => set({ description })} placeholder="Parcela" />
        </Field>
        <NumberField label="Reajuste" suffix="%" value={g.adjustRate} onChange={(adjustRate) => set({ adjustRate })} placeholder="0" hint="Correção das parcelas" />
        <NumberField label={`Reajustar a cada (${dateMode ? 'meses' : 'períodos'})`} value={g.adjustEvery} onChange={(adjustEvery) => set({ adjustEvery })} />
        <NumberField label="Crescimento por parcela" suffix="%" value={g.growth} onChange={(growth) => set({ growth })} placeholder="0" hint="Composto, parcela a parcela" />
      </div>
      <div className="mt-5 border-t border-line pt-4">
        <div className="label mb-3">Reforços (balões)</div>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          <NumberField label="Valor do reforço" prefix="R$" value={g.balloon} onChange={(balloon) => set({ balloon })} placeholder="0,00" className="col-span-2 sm:col-span-1" />
          <NumberField label="A cada" suffix={dateMode ? 'meses' : 'per.'} value={g.balloonEvery} onChange={(balloonEvery) => set({ balloonEvery })} />
          <NumberField label="Primeiro em" suffix={dateMode ? 'mês' : 'per.'} value={g.balloonStart} onChange={(balloonStart) => set({ balloonStart })} />
          <Field label="Reajustar reforços">
            <Segmented
              value={g.balloonAdjust ? 'y' : 'n'}
              onChange={(v) => set({ balloonAdjust: v === 'y' })}
              options={[
                { value: 'y', label: 'Sim' },
                { value: 'n', label: 'Não' },
              ]}
            />
          </Field>
        </div>
      </div>
      <div className="mt-5 flex flex-wrap items-center justify-between gap-3 rounded-md bg-subtle px-3 py-2.5">
        <div className="text-[12.5px] text-ink-2">
          {rows.length > 0 ? (
            <>
              {rows.length} fluxos · total nominal <span className="num font-medium text-ink">{f.money(total)}</span>
              {rows.length > 1 && (
                <>
                  {' '}
                  · último em {dateMode ? `mês ${rows[rows.length - 1].period}` : `período ${rows[rows.length - 1].period}`}
                </>
              )}
            </>
          ) : (
            'Informe valor e quantidade.'
          )}
        </div>
        <Segmented
          size="sm"
          value={g.replace ? 'r' : 'a'}
          onChange={(v) => set({ replace: v === 'r' })}
          options={[
            { value: 'a', label: 'Acrescentar' },
            { value: 'r', label: 'Substituir' },
          ]}
        />
      </div>
    </Dialog>
  )
}

export function PasteDialog({
  open,
  initialText,
  onClose,
  onApply,
}: {
  open: boolean
  initialText: string
  onClose: () => void
  onApply: (r: PasteResult, replace: boolean) => void
}) {
  const [text, setText] = useState(initialText)
  const [replace, setReplace] = useState(true)
  const [prevInitial, setPrevInitial] = useState(initialText)
  if (initialText !== prevInitial) {
    setPrevInitial(initialText)
    setText(initialText)
  }
  const parsed = text.trim() ? parsePasted(text) : null
  return (
    <Dialog
      open={open}
      onClose={onClose}
      title="Colar dados do Excel"
      wide
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancelar
          </Button>
          <Button
            variant="primary"
            disabled={!parsed || parsed.rows.length === 0}
            onClick={() => {
              if (parsed) onApply(parsed, replace)
              onClose()
            }}
          >
            Importar {parsed?.rows.length ?? 0} linhas
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-3">
        <p className="text-[12.5px] text-ink-2">
          Copie as células no Excel e cole abaixo. Colunas aceitas, nesta ordem: período ou data (opcional), descrição (opcional), e
          um valor líquido (positivo = entrada, negativo = saída) ou duas colunas de entrada e saída. Cabeçalhos são ignorados.
        </p>
        <textarea
          value={text}
          onChange={(e) => setText(e.target.value)}
          rows={9}
          spellCheck={false}
          placeholder={'0\t\t100.000,00\n1\t2.500,00\t\n2\t2.500,00\t'}
          className="field num h-auto resize-y py-2 font-mono text-[12.5px]"
        />
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="text-[12.5px] text-ink-3">
            {parsed
              ? `${parsed.rows.length} linhas reconhecidas${parsed.skipped ? `, ${parsed.skipped} ignoradas` : ''}${parsed.hasDates ? ' · com datas' : ''}`
              : 'Nada colado ainda.'}
          </div>
          <Segmented
            size="sm"
            value={replace ? 'r' : 'a'}
            onChange={(v) => setReplace(v === 'r')}
            options={[
              { value: 'r', label: 'Substituir' },
              { value: 'a', label: 'Acrescentar' },
            ]}
          />
        </div>
      </div>
    </Dialog>
  )
}
