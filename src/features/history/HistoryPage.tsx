import { useRef, useState } from 'react'
import { Copy, Download, FolderOpen, Pencil, Search, Star, Trash2, Upload } from 'lucide-react'
import { fmtDateTime } from '../../lib/format'
import { downloadCsv, downloadText, stamp } from '../../lib/csv'
import { navigate, type Route } from '../../lib/router'
import { createBackup, MODULE_LABEL, restoreBackup, type HistoryEntry, type ModuleKey } from '../../lib/storage'
import { applyTheme, history, kv, loadIntoModule, reloadAllFromStorage, useHistory, usePrefs } from '../../state/store'
import { PageHeader } from '../../components/Shell'
import { Button, cx, Dialog, Empty, Field, IconButton, Notice, Panel, Segmented, Select } from '../../components/ui'

const ROUTE_OF: Record<ModuleKey, [Route, string | null]> = {
  tvm: ['calculadora', null],
  invest: ['calculadora', 'aportes'],
  cashflow: ['fluxo', null],
  financing: ['financiamento', null],
  compare: ['comparador', null],
  tools: ['ferramentas', null],
}

export function open(e: HistoryEntry) {
  loadIntoModule(e.module, e.state, e.id)
  const [r, sub] = ROUTE_OF[e.module]
  navigate(r, sub)
}

export function HistoryPage() {
  const entries = useHistory()
  const [filter, setFilter] = useState<'all' | 'fav'>('all')
  const [module, setModule] = useState<ModuleKey | 'all'>('all')
  const [q, setQ] = useState('')
  const [renaming, setRenaming] = useState<string | null>(null)
  const [confirmClear, setConfirmClear] = useState(false)
  const [msg, setMsg] = useState<{ tone: 'info' | 'error'; text: string } | null>(null)
  const fileRef = useRef<HTMLInputElement>(null)
  const [prefs, setPrefs] = usePrefs()

  const list = entries
    .filter((e) => (filter === 'fav' ? e.favorite : true))
    .filter((e) => (module === 'all' ? true : e.module === module))
    .filter((e) => (q ? `${e.title} ${e.summary}`.toLowerCase().includes(q.toLowerCase()) : true))
    .sort((a, b) => Number(b.favorite) - Number(a.favorite) || b.updatedAt - a.updatedAt)

  const exportJson = () => {
    downloadText(`capital-backup-${stamp()}.json`, JSON.stringify(createBackup(kv), null, 2), 'application/json')
  }
  const importJson = async (file: File, merge: boolean) => {
    const text = await file.text()
    const r = restoreBackup(kv, text, merge)
    if (r.ok) {
      reloadAllFromStorage()
      applyTheme(JSON.parse(kv.getItem('capital:v1:prefs') ?? '{}').theme ?? 'system')
      setMsg({ tone: 'info', text: `Backup restaurado: ${r.entries} cálculos.` })
    } else setMsg({ tone: 'error', text: r.error })
  }
  const exportCsv = () =>
    downloadCsv(`historico-${stamp()}`, [
      ['Data', 'Módulo', 'Título', 'Resumo', 'Favorito'],
      ...entries.map((e) => [fmtDateTime(e.updatedAt), MODULE_LABEL[e.module], e.title, e.summary, e.favorite ? 'sim' : '']),
    ])

  return (
    <>
      <PageHeader title="Histórico" description="Cálculos salvos automaticamente neste navegador. Nada é enviado para servidores." />
      <div className="grid grid-cols-1 items-start gap-5 lg:grid-cols-[minmax(0,1fr)_300px]">
        <Panel bodyClassName="p-0">
          <div className="flex flex-wrap items-center gap-2 border-b border-line p-3">
            <div className="relative min-w-[180px] flex-1">
              <Search className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-ink-3" />
              <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Buscar" className="field pl-8" aria-label="Buscar no histórico" />
            </div>
            <Select
              value={module}
              onChange={setModule}
              ariaLabel="Filtrar por módulo"
              className="w-44"
              options={[{ value: 'all' as const, label: 'Todos os módulos' }, ...(Object.keys(MODULE_LABEL) as ModuleKey[]).filter((k) => k !== 'tools').map((k) => ({ value: k, label: MODULE_LABEL[k] }))]}
            />
            <Segmented
              value={filter}
              onChange={setFilter}
              options={[
                { value: 'all', label: 'Todos' },
                { value: 'fav', label: 'Favoritos' },
              ]}
            />
          </div>
          {list.length === 0 ? (
            <div className="px-4">
              <Empty title={entries.length ? 'Nada encontrado' : 'Nenhum cálculo ainda'}>
                {entries.length ? 'Ajuste a busca ou os filtros.' : 'Os cálculos válidos são salvos aqui automaticamente enquanto você trabalha.'}
              </Empty>
            </div>
          ) : (
            <ul>
              {list.map((e) => (
                <li key={e.id} className="group flex items-center gap-3 border-b border-line px-3 py-2.5 last:border-b-0 hover:bg-subtle/60">
                  <IconButton
                    label={e.favorite ? 'Remover dos favoritos' : 'Marcar como favorito'}
                    onClick={() => history.update(e.id, { favorite: !e.favorite })}
                    active={e.favorite}
                  >
                    <Star className={cx('size-4', e.favorite && 'fill-current')} />
                  </IconButton>
                  {renaming === e.id ? (
                    <input
                      autoFocus
                      defaultValue={e.title}
                      aria-label="Novo nome"
                      onBlur={(ev) => {
                        const t = ev.target.value.trim()
                        if (t) history.update(e.id, { title: t, titleEdited: true })
                        setRenaming(null)
                      }}
                      onKeyDown={(ev) => {
                        if (ev.key === 'Enter') (ev.target as HTMLInputElement).blur()
                        if (ev.key === 'Escape') setRenaming(null)
                      }}
                      className="field h-8 min-w-0 flex-1"
                    />
                  ) : (
                  <button type="button" onClick={() => open(e)} className="min-w-0 flex-1 text-left">
                    <div className="truncate text-[13.5px] font-medium text-ink">{e.title}</div>
                    <div className="mt-0.5 flex flex-wrap gap-x-2 text-[12px] text-ink-3">
                      <span>{MODULE_LABEL[e.module]}</span>
                      <span>·</span>
                      <span>{fmtDateTime(e.updatedAt)}</span>
                      {e.summary && (
                        <>
                          <span>·</span>
                          <span className="num text-ink-2">{e.summary}</span>
                        </>
                      )}
                    </div>
                  </button>
                  )}
                  <div className="flex shrink-0 items-center opacity-100 transition-opacity md:opacity-0 md:group-focus-within:opacity-100 md:group-hover:opacity-100">
                    <IconButton label="Abrir" onClick={() => open(e)}>
                      <FolderOpen className="size-3.5" />
                    </IconButton>
                    <IconButton
                      label="Duplicar"
                      onClick={() => {
                        const c = history.duplicate(e.id)
                        if (c) open(c)
                      }}
                    >
                      <Copy className="size-3.5" />
                    </IconButton>
                    <IconButton label="Renomear" onClick={() => setRenaming(e.id)}>
                      <Pencil className="size-3.5" />
                    </IconButton>
                    <IconButton label="Excluir" onClick={() => history.remove(e.id)}>
                      <Trash2 className="size-3.5" />
                    </IconButton>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </Panel>

        <div className="flex flex-col gap-4">
          <Panel title="Preferências" bodyClassName="flex flex-col gap-4">
            <Field label="Tema">
              <Segmented
                value={prefs.theme}
                onChange={(theme) => {
                  setPrefs({ theme })
                  applyTheme(theme)
                }}
                options={[
                  { value: 'system', label: 'Sistema' },
                  { value: 'light', label: 'Claro' },
                  { value: 'dark', label: 'Escuro' },
                ]}
              />
            </Field>
            <div className="grid grid-cols-2 gap-3">
              <Field label="Casas em valores">
                <Select
                  value={prefs.moneyDecimals}
                  onChange={(moneyDecimals) => setPrefs({ moneyDecimals })}
                  options={[0, 2, 3, 4, 6].map((n) => ({ value: n, label: String(n) }))}
                />
              </Field>
              <Field label="Casas em taxas">
                <Select
                  value={prefs.rateDecimals}
                  onChange={(rateDecimals) => setPrefs({ rateDecimals })}
                  options={[2, 3, 4, 6, 8].map((n) => ({ value: n, label: String(n) }))}
                />
              </Field>
            </div>
            <p className="text-[11.5px] text-ink-3">Afeta só a exibição. Os cálculos usam precisão total.</p>
          </Panel>

          <Panel title="Dados" bodyClassName="flex flex-col gap-2">
            {msg && <Notice tone={msg.tone === 'error' ? 'error' : 'info'}>{msg.text}</Notice>}
            <Button icon={<Download className="size-3.5" />} onClick={exportJson} className="justify-start">
              Fazer backup (JSON)
            </Button>
            <Button icon={<Upload className="size-3.5" />} onClick={() => fileRef.current?.click()} className="justify-start">
              Restaurar backup
            </Button>
            <input
              ref={fileRef}
              type="file"
              accept="application/json,.json"
              className="hidden"
              onChange={(e) => {
                const file = e.target.files?.[0]
                if (file) void importJson(file, true)
                e.target.value = ''
              }}
            />
            <Button icon={<Download className="size-3.5" />} onClick={exportCsv} className="justify-start" disabled={!entries.length}>
              Exportar lista (CSV)
            </Button>
            <Button variant="danger" icon={<Trash2 className="size-3.5" />} onClick={() => setConfirmClear(true)} className="justify-start" disabled={!entries.length}>
              Limpar histórico
            </Button>
            <p className="mt-1 text-[11.5px] leading-snug text-ink-3">
              A restauração acrescenta os cálculos do arquivo aos atuais. Favoritos nunca são descartados automaticamente; os demais ficam
              limitados aos 300 mais recentes.
            </p>
          </Panel>
        </div>
      </div>

      <Dialog
        open={confirmClear}
        onClose={() => setConfirmClear(false)}
        title="Limpar histórico?"
        footer={
          <>
            <Button variant="ghost" onClick={() => setConfirmClear(false)}>
              Cancelar
            </Button>
            <Button
              onClick={() => {
                history.clear(true)
                setConfirmClear(false)
              }}
            >
              Manter favoritos
            </Button>
            <Button
              variant="primary"
              className="bg-neg! hover:brightness-95"
              onClick={() => {
                history.clear(false)
                setConfirmClear(false)
              }}
            >
              Apagar tudo
            </Button>
          </>
        }
      >
        <p className="text-[13px] text-ink-2">Esta ação não pode ser desfeita. Faça um backup antes, se quiser guardar os cálculos.</p>
      </Dialog>
    </>
  )
}
