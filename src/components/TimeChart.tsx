/**
 * Gráfico SVG leve (barras empilhadas + linhas/áreas) com tooltip.
 * Feito à mão para manter o pacote pequeno e o visual sob controle.
 */
import { useEffect, useMemo, useRef, useState } from 'react'
import { cx } from './ui'

export interface ChartSeries {
  key: string
  label: string
  type: 'bar' | 'line' | 'area'
  /** Cor CSS (aceita variáveis, ex.: var(--pos)). */
  color: string
  values: (number | null)[]
  dashed?: boolean
}

export interface TimeChartProps {
  labels: string[]
  series: ChartSeries[]
  height?: number
  format: (v: number) => string
  /** Formato compacto para o eixo Y. */
  formatAxis?: (v: number) => string
  title?: string
  className?: string
  /** Rótulos completos para o tooltip (padrão: os mesmos do eixo). */
  tipLabels?: string[]
}

function niceStep(range: number, ticks: number) {
  const raw = range / Math.max(1, ticks)
  const mag = Math.pow(10, Math.floor(Math.log10(raw)))
  const norm = raw / mag
  const step = norm <= 1 ? 1 : norm <= 2 ? 2 : norm <= 2.5 ? 2.5 : norm <= 5 ? 5 : 10
  return step * mag
}

export function compactBRL(v: number): string {
  const a = Math.abs(v)
  const sign = v < 0 ? '−' : ''
  const f = (x: number, s: string) => `${sign}${x.toLocaleString('pt-BR', { maximumFractionDigits: x < 10 ? 1 : 0 })}${s}`
  if (a >= 1e9) return f(a / 1e9, ' bi')
  if (a >= 1e6) return f(a / 1e6, ' mi')
  if (a >= 1e3) return f(a / 1e3, ' mil')
  return f(a, '')
}

export function TimeChart({ labels, series, height = 220, format, formatAxis = compactBRL, title, className, tipLabels }: TimeChartProps) {
  const wrap = useRef<HTMLDivElement>(null)
  const [width, setWidth] = useState(600)
  const [hover, setHover] = useState<number | null>(null)

  useEffect(() => {
    const el = wrap.current
    if (!el) return
    const ro = new ResizeObserver(([e]) => setWidth(Math.max(240, e.contentRect.width)))
    ro.observe(el)
    return () => ro.disconnect()
  }, [])

  const n = labels.length
  const padL = 52
  const padR = 8
  const padT = 8
  const padB = 22
  const plotW = width - padL - padR
  const plotH = height - padT - padB
  const band = n > 0 ? plotW / n : plotW

  const { min, max, ticks, stacks } = useMemo(() => {
    let lo = 0
    let hi = 0
    const bars = series.filter((s) => s.type === 'bar')
    const stacks: { key: string; y0: number; y1: number }[][] = []
    for (let i = 0; i < n; i++) {
      let pos = 0
      let neg = 0
      const segs: { key: string; y0: number; y1: number }[] = []
      for (const s of bars) {
        const v = s.values[i]
        if (v === null || v === undefined || !Number.isFinite(v) || v === 0) continue
        if (v > 0) {
          segs.push({ key: s.key, y0: pos, y1: pos + v })
          pos += v
        } else {
          segs.push({ key: s.key, y0: neg, y1: neg + v })
          neg += v
        }
      }
      hi = Math.max(hi, pos)
      lo = Math.min(lo, neg)
      stacks.push(segs)
    }
    for (const s of series) {
      if (s.type === 'bar') continue
      for (const v of s.values) {
        if (v === null || !Number.isFinite(v)) continue
        hi = Math.max(hi, v)
        lo = Math.min(lo, v)
      }
    }
    if (hi === lo) hi = lo + 1
    const step = niceStep(hi - lo, 4)
    const min = Math.floor(lo / step) * step
    const max = Math.ceil(hi / step) * step
    const ticks: number[] = []
    for (let t = min; t <= max + step / 2; t += step) ticks.push(Math.abs(t) < step / 1e6 ? 0 : t)
    return { min, max, ticks, stacks }
  }, [series, n])

  const y = (v: number) => padT + plotH - ((v - min) / (max - min)) * plotH
  const xc = (i: number) => padL + band * i + band / 2
  const barW = Math.max(1, Math.min(28, band * 0.68))

  const linePath = (vals: (number | null)[]) => {
    let d = ''
    let pen = false
    vals.forEach((v, i) => {
      if (v === null || !Number.isFinite(v)) {
        pen = false
        return
      }
      d += `${pen ? 'L' : 'M'}${xc(i).toFixed(1)},${y(v).toFixed(1)}`
      pen = true
    })
    return d
  }
  const areaPath = (vals: (number | null)[]) => {
    const pts = vals.map((v, i) => (v === null || !Number.isFinite(v) ? null : ([xc(i), y(v)] as const))).filter(Boolean) as [number, number][]
    if (pts.length === 0) return ''
    const base = y(Math.max(min, Math.min(0, max)))
    return `M${pts[0][0]},${base}` + pts.map(([a, b]) => `L${a.toFixed(1)},${b.toFixed(1)}`).join('') + `L${pts[pts.length - 1][0]},${base}Z`
  }

  const labelEvery = Math.max(1, Math.ceil(n / Math.max(2, Math.floor(plotW / 64))))
  const tipLeft = hover !== null ? xc(hover) : 0
  const flip = tipLeft > width - 190

  if (n === 0) return null

  return (
    <div className={cx('w-full', className)}>
      <div className="mb-2 flex flex-wrap items-center gap-x-4 gap-y-1">
        {title && <div className="mr-auto text-[12.5px] font-medium text-ink-2">{title}</div>}
        {series.map((s) => (
          <span key={s.key} className="inline-flex items-center gap-1.5 text-[12px] text-ink-3">
            <span
              className={cx('inline-block', s.type === 'bar' ? 'size-2 rounded-[2px]' : 'h-0.5 w-3 rounded-full')}
              style={{ background: s.color }}
            />
            {s.label}
          </span>
        ))}
      </div>
      <div ref={wrap} className="relative w-full select-none" style={{ height }}>
        <svg
          width={width}
          height={height}
          role="img"
          aria-label={title ?? 'Gráfico'}
          className="block touch-pan-y"
          onPointerMove={(e) => {
            const r = (e.currentTarget as SVGSVGElement).getBoundingClientRect()
            const i = Math.floor((e.clientX - r.left - padL) / band)
            setHover(i >= 0 && i < n ? i : null)
          }}
          onPointerLeave={() => setHover(null)}
        >
          {ticks.map((t) => (
            <g key={t}>
              <line x1={padL} x2={width - padR} y1={y(t)} y2={y(t)} stroke={t === 0 ? 'var(--line-strong)' : 'var(--chart-grid)'} />
              <text x={padL - 8} y={y(t)} dy="0.32em" textAnchor="end" className="num fill-ink-3 text-[10.5px]">
                {formatAxis(t)}
              </text>
            </g>
          ))}
          {hover !== null && (
            <rect x={padL + band * hover} y={padT} width={band} height={plotH} fill="var(--ink)" opacity={0.045} />
          )}
          {stacks.map((segs, i) =>
            segs.map((sg) => {
              const s = series.find((x) => x.key === sg.key)!
              const top = y(Math.max(sg.y0, sg.y1))
              const h = Math.max(0.5, Math.abs(y(sg.y0) - y(sg.y1)))
              return <rect key={`${i}-${sg.key}`} x={xc(i) - barW / 2} y={top} width={barW} height={h} rx={Math.min(2, barW / 4)} fill={s.color} />
            }),
          )}
          {series
            .filter((s) => s.type === 'area')
            .map((s) => (
              <path key={`a-${s.key}`} d={areaPath(s.values)} fill={s.color} opacity={0.1} />
            ))}
          {series
            .filter((s) => s.type !== 'bar')
            .map((s) => (
              <path
                key={`l-${s.key}`}
                d={linePath(s.values)}
                fill="none"
                stroke={s.color}
                strokeWidth={1.6}
                strokeDasharray={s.dashed ? '4 3' : undefined}
                strokeLinejoin="round"
                strokeLinecap="round"
              />
            ))}
          {hover !== null &&
            series
              .filter((s) => s.type !== 'bar')
              .map((s) => {
                const v = s.values[hover]
                return v === null || v === undefined || !Number.isFinite(v) ? null : (
                  <circle key={`p-${s.key}`} cx={xc(hover)} cy={y(v)} r={3} fill="var(--surface)" stroke={s.color} strokeWidth={1.6} />
                )
              })}
          {labels.map((l, i) =>
            i % labelEvery === 0 ? (
              <text key={i} x={xc(i)} y={height - 6} textAnchor="middle" className="num fill-ink-3 text-[10.5px]">
                {l}
              </text>
            ) : null,
          )}
        </svg>
        {hover !== null && (
          <div
            className="pointer-events-none absolute top-1 z-10 w-44 rounded-md border border-line bg-surface px-2.5 py-2 text-[12px] shadow-pop"
            style={flip ? { right: width - tipLeft + 10 } : { left: tipLeft + 10 }}
          >
            <div className="mb-1 font-medium text-ink">{(tipLabels ?? labels)[hover]}</div>
            {series.map((s) => {
              const v = s.values[hover]
              if (v === null || v === undefined || !Number.isFinite(v)) return null
              return (
                <div key={s.key} className="flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5 text-ink-3">
                    <span className="inline-block size-1.5 rounded-full" style={{ background: s.color }} />
                    {s.label}
                  </span>
                  <span className="num text-ink">{format(v)}</span>
                </div>
              )
            })}
          </div>
        )}
      </div>
    </div>
  )
}
