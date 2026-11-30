/** Testes de formatação, leitura de números, colagem do Excel, CSV e persistência. */
import { describe, expect, it } from 'vitest'
import { toCsv } from './csv'
import { evaluateExpression, fmtMoney, fmtPct, parseDate, parseLocaleNumber, toEditable } from './format'
import { parsePasted } from './paste'
import {
  createBackup,
  KEYS,
  loadHistory,
  loadPrefs,
  memoryKV,
  pruneHistory,
  restoreBackup,
  saveHistory,
  savePrefs,
  upsertEntry,
  type HistoryEntry,
} from './storage'

describe('formatação pt-BR', () => {
  it('moeda e porcentagem', () => {
    expect(fmtMoney(1234.567)).toBe('R$ 1.234,57')
    expect(fmtMoney(-1234.5)).toBe('−R$ 1.234,50')
    expect(fmtMoney(-0.001)).toBe('R$ 0,00')
    expect(fmtMoney(NaN)).toBe('—')
    expect(fmtMoney(Infinity)).toBe('—')
    expect(fmtPct(0.0123456, 4)).toBe('1,2346%')
  })
  it('leitura de números com vírgula decimal e milhar', () => {
    expect(parseLocaleNumber('1.234,56')).toBe(1234.56)
    expect(parseLocaleNumber('1234,5')).toBe(1234.5)
    expect(parseLocaleNumber('1.500')).toBe(1500)
    expect(parseLocaleNumber('1.5')).toBe(1.5)
    expect(parseLocaleNumber('R$ 2.000,00')).toBe(2000)
    expect(parseLocaleNumber('-3,25')).toBe(-3.25)
    expect(parseLocaleNumber('−3,25')).toBe(-3.25)
    expect(parseLocaleNumber('12%')).toBe(12)
    expect(parseLocaleNumber('abc')).toBeNull()
    expect(parseLocaleNumber('')).toBeNull()
  })
  it('expressões nos campos', () => {
    expect(evaluateExpression('2.500*12')).toBe(30000)
    expect(evaluateExpression('(100+50)/3')).toBe(50)
    expect(evaluateExpression('1.000,50 - 0,50')).toBe(1000)
    expect(evaluateExpression('-5')).toBe(-5)
    expect(evaluateExpression('2*(3')).toBeNull()
    expect(evaluateExpression('1/0')).toBeNull()
  })
  it('valor editável sem milhar e com vírgula', () => {
    expect(toEditable(1234.5)).toBe('1234,5')
    expect(toEditable(0.1 + 0.2)).toBe('0,3')
    expect(toEditable(null)).toBe('')
  })
  it('datas', () => {
    expect(parseDate('31/12/2025')).toBe('2025-12-31')
    expect(parseDate('2025-02-29')).toBeNull()
    expect(parseDate('1/2/25')).toBe('2025-02-01')
  })
})

describe('colar do Excel', () => {
  it('período + entrada + saída, ignorando cabeçalho', () => {
    const r = parsePasted('Período\tEntrada\tSaída\n0\t\t10.000,00\n1\t1.500,00\t\n2\t1.500,00\t0')
    expect(r.skipped).toBe(1)
    expect(r.rows).toHaveLength(3)
    expect(r.rows[0]).toMatchObject({ period: 0, inflow: null, outflow: 10000 })
    expect(r.rows[1]).toMatchObject({ period: 1, inflow: 1500, outflow: null })
  })
  it('data + descrição + valor líquido', () => {
    const r = parsePasted('01/01/2025\tCompra\t-50000\n15/07/2025\tVenda\t62000')
    expect(r.hasDates).toBe(true)
    expect(r.rows[0]).toMatchObject({ date: '2025-01-01', description: 'Compra', outflow: 50000 })
    expect(r.rows[1]).toMatchObject({ date: '2025-07-15', inflow: 62000 })
  })
  it('uma coluna de valores', () => {
    const r = parsePasted('-1000\n300\n400\n500')
    expect(r.rows.map((x) => (x.inflow ?? 0) - (x.outflow ?? 0))).toEqual([-1000, 300, 400, 500])
    expect(r.rows.every((x) => x.period === null)).toBe(true)
  })
})

describe('CSV para Excel brasileiro', () => {
  it('usa ponto e vírgula, vírgula decimal e BOM', () => {
    const csv = toCsv([
      ['Período', 'Valor'],
      [1, 1234.5],
      ['texto; com separador', -2],
    ])
    expect(csv.startsWith('﻿')).toBe(true)
    expect(csv).toContain('1;1234,5')
    expect(csv).toContain('"texto; com separador";-2')
  })
})

describe('persistência local', () => {
  const entry = (id: string, updatedAt: number, favorite = false): HistoryEntry => ({
    id,
    module: 'tvm',
    title: `Cálculo ${id}`,
    summary: '',
    createdAt: updatedAt,
    updatedAt,
    favorite,
    state: { x: 1 },
  })

  it('preferências: valores inválidos voltam ao padrão', () => {
    const kv = memoryKV()
    expect(loadPrefs(kv)).toEqual({ theme: 'system', moneyDecimals: 2, rateDecimals: 4 })
    savePrefs(kv, { theme: 'dark', moneyDecimals: 3, rateDecimals: 6 })
    expect(loadPrefs(kv).moneyDecimals).toBe(3)
    kv.setItem(KEYS.prefs, '{"theme":"neon","moneyDecimals":99}')
    expect(loadPrefs(kv)).toEqual({ theme: 'system', moneyDecimals: 2, rateDecimals: 4 })
    kv.setItem(KEYS.prefs, 'not json')
    expect(loadPrefs(kv).theme).toBe('system')
  })
  it('histórico: grava, lê e descarta entradas corrompidas', () => {
    const kv = memoryKV()
    saveHistory(kv, [entry('a', 1), entry('b', 2)])
    expect(loadHistory(kv).map((e) => e.id)).toEqual(['b', 'a'])
    kv.setItem(KEYS.history, JSON.stringify([entry('c', 3), { id: 1 }, null, { ...entry('d', 4), module: 'x' }]))
    expect(loadHistory(kv).map((e) => e.id)).toEqual(['c'])
  })
  it('limite do histórico preserva favoritos', () => {
    const list = Array.from({ length: 10 }, (_, i) => entry(String(i), i, i === 0))
    const pruned = pruneHistory(list, 3)
    expect(pruned.map((e) => e.id)).toEqual(['9', '8', '7', '0'])
  })
  it('atualizar uma entrada mantém favorito, data de criação e título editado', () => {
    const list = [{ ...entry('a', 1, true), title: 'Meu nome', titleEdited: true }]
    const next = upsertEntry(list, { ...entry('a', 50), title: 'Automático' })
    expect(next[0]).toMatchObject({ favorite: true, createdAt: 1, updatedAt: 50, title: 'Meu nome' })
  })
  it('backup e restauração em JSON', () => {
    const kv = memoryKV()
    saveHistory(kv, [entry('a', 1), entry('b', 2, true)])
    savePrefs(kv, { theme: 'light', moneyDecimals: 2, rateDecimals: 3 })
    const backup = JSON.stringify(createBackup(kv))
    const other = memoryKV()
    saveHistory(other, [entry('z', 9)])
    expect(restoreBackup(other, backup, true)).toEqual({ ok: true, entries: 2 })
    expect(loadHistory(other).map((e) => e.id).sort()).toEqual(['a', 'b', 'z'])
    expect(loadPrefs(other).rateDecimals).toBe(3)
    const fresh = memoryKV()
    restoreBackup(fresh, backup, false)
    expect(loadHistory(fresh)).toHaveLength(2)
  })
  it('backup inválido é recusado', () => {
    const kv = memoryKV()
    expect(restoreBackup(kv, 'xx').ok).toBe(false)
    expect(restoreBackup(kv, '{"app":"outro"}').ok).toBe(false)
  })
})
