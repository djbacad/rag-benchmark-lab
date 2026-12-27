import { lazy, Suspense, useEffect, useRef, useState } from 'react'
import {
  ArrowUp,
  BookOpen,
  ChartNoAxesCombined,
  ChevronDown,
  CircleAlert,
  Columns2,
  FileText,
  FlaskConical,
  FolderClosed,
  LoaderCircle,
  Menu,
  MessageSquare,
  PanelLeft,
  Plus,
  Settings2,
  SlidersHorizontal,
  SquarePen,
  X,
} from 'lucide-react'
import { api, defaults, go, label, models, shortDoc } from './data'
import type { Batch, Catalog, Config, Doc, Question, Reference, Run, Viewer } from './data'
import { Comparison, Welcome } from './Compare'
import Documents from './Documents'
import { Analytics, Benchmarks } from './Experiments'

const Reader = lazy(() => import('./Reader'))
const nav = [
  { id: 'compare', title: 'Compare', Icon: Columns2 },
  { id: 'documents', title: 'Documents', Icon: FolderClosed },
  { id: 'benchmarks', title: 'Benchmarks', Icon: FlaskConical },
  { id: 'analytics', title: 'Analytics', Icon: ChartNoAxesCombined },
]

function Settings({
  cfg,
  configured,
  apply,
  close,
}: {
  cfg: Config
  configured: boolean
  apply: (c: Config) => void
  close: () => void
}) {
  const [form, set] = useState(cfg)
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    ref.current?.showModal()
  }, [])
  return (
    <dialog
      className="settings"
      ref={ref}
      onCancel={close}
      onClick={(e) => {
        if (e.target === ref.current) close()
      }}
    >
      <div>
        <header>
          <h2>Comparison settings</h2>
          <button className="icon push" aria-label="Close settings" onClick={close}>
            <X size={18} />
          </button>
        </header>
        <p>
          These settings apply to new comparisons and benchmarks. Saved runs keep their original
          settings.
        </p>
        <label>
          Mode
          <select
            value={form.mode}
            onChange={(e) => set({ ...form, mode: e.target.value as Config['mode'] })}
          >
            <option value="live" disabled={!configured}>
              OpenAI · live
            </option>
            <option value="preview">Local preview</option>
          </select>
        </label>
        {!configured && (
          <p>Set API_KEY_OPENAI in backend/.env and restart the server to enable live comparisons.</p>
        )}
        <label>
          Answer and navigation model
          <select
            value={form.model}
            disabled={form.mode === 'preview'}
            onChange={(e) => set({ ...form, model: e.target.value })}
          >
            {models.map((m) => (
              <option key={m}>{m}</option>
            ))}
          </select>
        </label>
        <label>
          Maximum results per method
          <select value={form.top_k} onChange={(e) => set({ ...form, top_k: Number(e.target.value) })}>
            {[2, 4, 6, 8, 10, 12].map((n) => (
              <option key={n}>{n}</option>
            ))}
          </select>
        </label>
        <label>
          Evidence token limit
          <select value={form.budget} onChange={(e) => set({ ...form, budget: Number(e.target.value) })}>
            {[1200, 2400, 4800, 8000, 12000].map((n) => (
              <option key={n}>{n}</option>
            ))}
          </select>
        </label>
        {form.mode === 'live' && (
          <label>
            Vector search
            <select
              value={form.vector_store}
              onChange={(e) => set({ ...form, vector_store: e.target.value as Config['vector_store'] })}
            >
              <option value="chroma">ChromaDB · HNSW</option>
              <option value="numpy">NumPy · exact</option>
            </select>
          </label>
        )}
        <label>
          Vector passage size
          <select value={form.chunk} onChange={(e) => set({ ...form, chunk: Number(e.target.value) })}>
            {[300, 600, 900].map((n) => (
              <option key={n} value={n}>
                {n} tokens
              </option>
            ))}
          </select>
        </label>
        <label>
          Grade benchmark answers
          <input
            type="checkbox"
            checked={form.grade}
            disabled={form.mode === 'preview'}
            onChange={(e) => set({ ...form, grade: e.target.checked })}
          />
        </label>
        <p>
          {form.mode === 'preview'
            ? 'Preview ranks PageIndex headings and text passages with TF-IDF and quotes the document. No model calls are made.'
            : 'Both indexes reuse OpenAI text-embedding-3-small vectors for the same passage size. Live runs send text to OpenAI. Grading adds a model call per answer.'}
        </p>
        <footer>
          <button className="quiet" onClick={() => set(defaultsFrom(configured))}>
            Reset defaults
          </button>
          <button
            className="primary push"
            onClick={() => {
              apply(form)
              close()
            }}
          >
            Save settings
          </button>
        </footer>
      </div>
    </dialog>
  )
}

function defaultsFrom(configured: boolean): Config {
  return { ...defaults, mode: configured ? 'live' : 'preview' }
}

function Composer({
  cfg,
  doc,
  docs,
  pick,
  configure,
  upload,
  send,
  text,
  edit,
  busy,
}: {
  cfg: Config
  doc: Doc
  docs: Doc[]
  pick: (id: string) => void
  configure: () => void
  upload: () => void
  send: () => void
  text: string
  edit: (t: string) => void
  busy: boolean
}) {
  const area = useRef<HTMLTextAreaElement>(null)
  useEffect(() => {
    if (area.current) {
      area.current.style.height = 'auto'
      area.current.style.height = Math.min(142, area.current.scrollHeight) + 'px'
    }
  }, [text])
  return (
    <div className="dock">
      <div className="composer">
        <textarea
          ref={area}
          aria-label="Question"
          maxLength={3000}
          rows={1}
          placeholder="Ask both methods about this document…"
          value={text}
          onChange={(e) => edit(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
              e.preventDefault()
              if (!busy) send()
            }
          }}
        />
        <div className="composer-row">
          <button className="icon" title="Add PDF" aria-label="Add PDF" onClick={upload}>
            <Plus size={19} />
          </button>
          <label className="choice">
            <FileText size={14} />
            <span>{shortDoc(doc)}</span>
            <ChevronDown size={13} />
            <select aria-label="Question document" value={doc.id} onChange={(e) => pick(e.target.value)}>
              {docs.map((d) => (
                <option key={d.id} value={d.id}>
                  {shortDoc(d)}
                </option>
              ))}
            </select>
          </label>
          <button className="choice model" title="Comparison settings" onClick={configure}>
            {label(cfg)}
            <ChevronDown size={13} />
          </button>
          <button
            className="send push"
            title={
              cfg.mode === 'live'
                ? 'Send question and document text to OpenAI'
                : 'Compare local excerpts'
            }
            onClick={send}
            disabled={busy || !text.trim()}
            aria-label="Compare answers"
          >
            {busy ? (
              <LoaderCircle className="spin" size={18} />
            ) : (
              <ArrowUp size={19} strokeWidth={2.25} />
            )}
          </button>
        </div>
      </div>
    </div>
  )
}

export default function App() {
  const [catalog, setCatalog] = useState<Catalog>({ configured: false, docs: [], cases: [] })
  const [loaded, setLoaded] = useState(false)
  const [cfg, setCfg] = useState<Config>(defaults)
  const [history, setHistory] = useState<Run[]>([])
  const [batches, setBatches] = useState<Batch[]>([])
  const [hash, setHash] = useState(location.hash)
  const [run, setRun] = useState<Run>()
  const [revision, setRevision] = useState(0)
  const [docId, setDocId] = useState('')
  const [text, setText] = useState('')
  const [fail, setFail] = useState('')
  const [settings, setSettings] = useState(false)
  const [collapsed, setCollapsed] = useState(false)
  const [mobile, setMobile] = useState(false)
  const [viewer, setViewer] = useState<Viewer>()
  const [busy, setBusy] = useState(false)
  const [reference, setReference] = useState<Reference>()
  const uploadField = useRef<HTMLInputElement>(null)
  const scroller = useRef<HTMLDivElement>(null)
  const [route, id] = hash.slice(1).split('/')
  const page = nav.find((n) => n.id === route) || nav[0]
  const comparing = page.id === 'compare'
  const active = route === 'compare' ? id : undefined
  const doc = catalog.docs.find((d) => d.id === docId) || catalog.docs[0]
  const shown = run && run.id === active ? run : undefined
  const source = catalog.docs.find((d) => d.id === shown?.doc) || doc
  const fresh = () => setRevision((v) => v + 1)
  const upload = () => uploadField.current?.click()
  function apply(c: Config) {
    setCfg(c)
    localStorage.setItem('lab:config', JSON.stringify(c))
  }
  async function reload() {
    const [runs, groups] = await Promise.all([api<Run[]>('runs'), api<Batch[]>('batches')])
    setHistory(runs)
    setBatches(groups)
    return runs
  }
  async function init() {
    try {
      const data = await api<Catalog>('catalog')
      setCatalog(data)
      const saved = localStorage.getItem('lab:config')
      const config: Config = { ...defaultsFrom(data.configured), ...(saved && JSON.parse(saved)) }
      setCfg(data.configured ? config : defaultsFrom(false))
      const runs = await reload()
      if (!location.hash) go(runs.length ? 'compare' : 'new', runs[0]?.id)
      setLoaded(true)
    } catch (e) {
      setFail(String(e))
    }
  }
  useEffect(() => {
    void init()
    const navigate = () => {
      setHash(location.hash)
      setMobile(false)
      setViewer(undefined)
      setFail('')
    }
    const keys = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setMobile(false)
    }
    window.addEventListener('hashchange', navigate)
    window.addEventListener('keydown', keys)
    return () => {
      window.removeEventListener('hashchange', navigate)
      window.removeEventListener('keydown', keys)
    }
  }, [])
  useEffect(() => {
    if (!loaded) return
    let cancelled = false,
      timer: number
    async function sync() {
      try {
        const groups = await api<Batch[]>('batches')
        const runs = await api<Run[]>('runs')
        if (cancelled) return
        setBatches(groups)
        setHistory(runs)
        if (groups.some((b) => !b.done) || runs.some((r) => !r.done))
          timer = window.setTimeout(sync, 1300)
      } catch (e) {
        if (!cancelled) setFail(String(e))
      }
    }
    void sync()
    return () => {
      cancelled = true
      clearTimeout(timer)
    }
  }, [revision, loaded, hash])
  useEffect(() => {
    if (!loaded) return
    scroller.current?.scrollTo(0, 0)
    setRun(undefined)
    setReference(undefined)
    setText('')
    if (route === 'question') {
      const q = catalog.cases.find((c) => c.id === id)
      if (q) {
        setText(q.question)
        setDocId(q.doc)
      }
    }
    if (route === 'new' && id) setDocId(id)
    if (route === 'documents')
      api<Catalog>('catalog')
        .then(setCatalog)
        .catch((e) => setFail(String(e)))
  }, [hash, loaded])
  useEffect(() => {
    if (!active || !loaded) return
    let cancelled = false,
      timer: number
    async function poll() {
      try {
        const r = await api<Run>('runs/' + active)
        if (cancelled) return
        setRun(r)
        if (!r.done) timer = window.setTimeout(poll, 340)
        else {
          if (r.case_id) {
            const q = await api<Reference>('cases/' + r.case_id)
            if (!cancelled) setReference(q)
          }
          if (!cancelled) void reload().catch((e) => setFail(String(e)))
        }
      } catch (e) {
        if (!cancelled) setFail(String(e))
      }
    }
    void poll()
    return () => {
      cancelled = true
      clearTimeout(timer)
    }
  }, [active, loaded, revision])
  useEffect(() => {
    if (shown) setDocId(shown.doc)
  }, [shown?.id])
  async function ask(question: string, which: string, config = cfg) {
    if (!question.trim() || busy) return
    setBusy(true)
    setFail('')
    try {
      const r = await api<{ id: string }>('runs', { question, doc: which, config })
      go('compare', r.id)
    } catch (e) {
      setFail(String(e))
    } finally {
      setBusy(false)
    }
  }
  async function addFile(file: File) {
    const data = new FormData()
    data.append('file', file)
    setBusy(true)
    try {
      const { id } = await api<{ id: string }>('documents', data)
      setCatalog(await api<Catalog>('catalog'))
      setDocId(id)
      setText('')
      go('new', id)
    } catch (e) {
      setFail(String(e))
    } finally {
      setBusy(false)
    }
  }
  const questions = catalog.cases.filter((q: Question) => q.doc === doc?.id)
  function startNew() {
    setMobile(false)
    setText('')
    go('new', doc?.id)
  }
  return (
    <div className={'shell' + (collapsed ? ' collapsed' : '') + (mobile ? ' mobile-open' : '')}>
      {mobile && (
        <button className="scrim" aria-label="Dismiss navigation" onClick={() => setMobile(false)} />
      )}
      <aside className="sidebar">
        <div className="brand">
          <img src="/mark.svg" width={30} alt="" />
          <strong>RAG Lab</strong>
          <button
            className="icon push"
            aria-label="Collapse sidebar"
            onClick={() => {
              setCollapsed(true)
              setMobile(false)
            }}
          >
            <PanelLeft size={17} />
          </button>
        </div>
        <button className="new" onClick={startNew}>
          <SquarePen size={16} />
          New comparison <Plus className="push" size={15} />
        </button>
        <h4>Workspace</h4>
        <nav>
          {nav.map(({ id, title, Icon }) => (
            <button
              key={id}
              className={page.id === id ? 'active' : ''}
              onClick={() => {
                setMobile(false)
                if (id === 'compare') {
                  if (!comparing) go(history.length ? 'compare' : 'new', history[0]?.id)
                } else go(id)
              }}
            >
              <Icon size={17} />
              {title}
              {id === 'benchmarks' && batches.some((b) => !b.done) && (
                <LoaderCircle className="spin push" size={14} />
              )}
            </button>
          ))}
        </nav>
        <h4>Recent comparisons</h4>
        <div className="history">
          {history.slice(0, 40).map((r) => (
            <button
              key={r.id}
              title={r.question}
              className={r.id === active ? 'current' : ''}
              onClick={() => {
                setMobile(false)
                go('compare', r.id)
              }}
            >
              {r.done ? <MessageSquare size={14} /> : <LoaderCircle className="spin" size={14} />}
              <span>{r.question}</span>
            </button>
          ))}
          {!history.length && <p>No comparisons yet</p>}
        </div>
        <div className="side-bottom">
          <button onClick={() => setSettings(true)}>
            <Settings2 size={17} />
            Settings
          </button>
          <div className="profile">
            <div className="avatar">
              <FlaskConical size={18} />
            </div>
            <div>
              <b>Benchmark Lab</b>
              <small>Local workspace</small>
            </div>
            <i className="push" />
          </div>
        </div>
      </aside>
      <main>
        <header className="top">
          <button className="icon mobile-toggle" aria-label="Menu" onClick={() => setMobile(true)}>
            <Menu size={20} />
          </button>
          {collapsed && (
            <button
              className="icon desktop-toggle"
              aria-label="Expand sidebar"
              onClick={() => setCollapsed(false)}
            >
              <PanelLeft size={18} />
            </button>
          )}
          <strong>{page.title}</strong>
          {comparing && source && (
            <>
              <span className="slash">/</span>
              <button
                className="file-title"
                onClick={() => go('documents', source.id)}
                title="Inspect document"
              >
                <FileText size={15} />
                <span>{shortDoc(source)}</span>
              </button>
            </>
          )}
          <div className="push" />
          {comparing && source && (
            <button
              className="soft view"
              title="View PDF"
              onClick={() => setViewer({ doc: source, page: 1 })}
            >
              <BookOpen size={15} />
              <span>View PDF</span>
            </button>
          )}
          <button className="icon" aria-label="Comparison settings" onClick={() => setSettings(true)}>
            <SlidersHorizontal size={17} />
          </button>
        </header>
        {fail && (
          <div role="alert" className="alert">
            <CircleAlert size={16} />
            {fail}
            <button className="icon push" onClick={() => setFail('')}>
              <X size={14} />
            </button>
          </div>
        )}
        <div className="scroller" ref={scroller}>
          {!loaded ? (
            <div className="empty">
              {fail ? (
                <button
                  className="soft"
                  onClick={() => {
                    setFail('')
                    void init()
                  }}
                >
                  Retry connection
                </button>
              ) : (
                <LoaderCircle className="spin" />
              )}
            </div>
          ) : !doc ? (
            <div className="empty">
              <p>Download FinanceBench with the launcher or add your own document.</p>
              <button className="primary" onClick={upload}>
                Add PDF
              </button>
            </div>
          ) : route === 'documents' ? (
            <Documents
              catalog={catalog}
              selected={id}
              open={setViewer}
              upload={upload}
              chunk={cfg.chunk}
            />
          ) : route === 'benchmarks' ? (
            <Benchmarks
              catalog={catalog}
              batches={batches}
              config={cfg}
              refresh={fresh}
              fail={setFail}
            />
          ) : route === 'analytics' ? (
            <Analytics key={id} catalog={catalog} runs={history} batches={batches} batch={id} />
          ) : active ? (
            shown ? (
              <Comparison
                key={shown.id}
                run={shown}
                doc={source}
                open={setViewer}
                reference={reference}
                refresh={fresh}
                fail={setFail}
                ask={ask}
              />
            ) : (
              <div className="empty">{!fail && <LoaderCircle className="spin" />}</div>
            )
          ) : (
            <Welcome
              doc={doc}
              questions={questions}
              fill={(q) => {
                setText(q)
                document.querySelector('textarea')?.focus()
              }}
              browse={() => go('benchmarks')}
            />
          )}
        </div>
        {comparing && doc && (
          <Composer
            cfg={cfg}
            doc={doc}
            docs={catalog.docs}
            pick={setDocId}
            configure={() => setSettings(true)}
            upload={upload}
            busy={busy}
            text={text}
            edit={setText}
            send={() => ask(text, doc.id)}
          />
        )}
      </main>
      <input
        type="file"
        ref={uploadField}
        hidden
        accept="application/pdf"
        onChange={(e) => {
          const f = e.target.files?.[0]
          if (f) void addFile(f)
          e.target.value = ''
        }}
      />
      {settings && (
        <Settings
          cfg={cfg}
          configured={catalog.configured}
          apply={apply}
          close={() => setSettings(false)}
        />
      )}
      {viewer && (
        <Suspense fallback={<div className="loading">Opening PDF…</div>}>
          <Reader target={viewer} close={() => setViewer(undefined)} />
        </Suspense>
      )}
    </div>
  )
}
