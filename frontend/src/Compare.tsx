import { useState } from 'react'
import Markdown from 'react-markdown'
import remarkGfm from 'remark-gfm'
import {
  ArrowUpRight,
  BadgeCheck,
  BookOpen,
  Check,
  ChevronDown,
  ChevronRight,
  CircleCheck,
  CircleX,
  Clock3,
  Copy,
  Database,
  FileText,
  GitFork,
  Layers,
  LoaderCircle,
  Network,
  RotateCw,
  ScanText,
  Telescope,
  Waypoints,
} from 'lucide-react'
import {
  api,
  methods,
  names,
  pct,
  secs,
  shortDoc,
  uniquePages,
  usd,
  label,
  vectorStoreName,
} from './data'
import type {
  Arm,
  Cite,
  Config,
  Doc,
  Hit,
  OpenPDF,
  Question,
  Reference,
  Result,
  Run,
  RunQuestion,
} from './data'

export function MethodIcon({ method }: { method: Arm }) {
  const Icon = method === 'pageindex' ? Network : method === 'vector' ? Waypoints : BookOpen
  return (
    <span className={'method-icon ' + method}>
      <Icon size={20} strokeWidth={1.8} />
    </span>
  )
}

function Details({
  result: r,
  method,
  doc,
  open,
  cfg,
}: {
  result: Result
  method: Arm
  doc: Doc
  open: OpenPDF
  cfg: Config
}) {
  const hits = r.hits || []
  const preview = cfg.mode === 'preview'
  return (
    <details className="steps">
      <summary>
        <ChevronRight size={15} />
        Retrieval details <span className="count">{hits.length}</span>
      </summary>
      <div className="steps-body">
        <p>
          {method === 'pageindex'
            ? 'PageIndex Flash · ' +
              (preview
                ? 'TF-IDF on section titles and page openings'
                : 'Custom model selection from the tree and page openings')
            : method === 'vector'
              ? (preview ? 'TF-IDF' : r.index?.embedding_model || 'text-embedding-3-small') +
                ' · cosine similarity · ' +
                cfg.chunk +
                ' tokens per passage (target) · up to ' +
                (r.index?.max_overlap_tokens ?? cfg.chunk * 0.15) +
                ' tokens of overlap on the same page'
              : 'Pages supplied by the benchmark'}
        </p>
        {hits.map((h, i) => {
          const source = r.sources?.find((x) => x.page === h.page && x.start === h.start)
          const cited = r.citations?.some(
            (x) => x.page === h.page && x.start >= h.start && x.start < h.end,
          )
          return (
            <div key={i} className="hit">
              <button className="hit-link" onClick={() => open({ doc, method, ...h })}>
                <span>#{i + 1}</span> Page {h.page}{' '}
                {h.score != null && <span>· {h.score.toFixed(3)}</span>}
                <ArrowUpRight size={14} />
                <small>{cited ? 'Cited' : source ? 'In context' : 'Outside budget'}</small>
              </button>
              {h.path && (
                <div className="branch">
                  <GitFork size={13} />
                  {h.path}
                </div>
              )}
              {source && (
                <details>
                  <summary>View supplied text · {source.lines.length} lines</summary>
                  <ol>
                    {source.lines.map((s, j) => (
                      <li key={j}>{s}</li>
                    ))}
                  </ol>
                </details>
              )}
            </div>
          )
        })}
        <dl className="metrics">
          {r.index && (
            <>
              <dt>Index preparation</dt>
              <dd>{r.index.cached ? 'Cached' : secs(r.index.seconds) + ' · ' + usd(r.index.usd)}</dd>
            </>
          )}
          {r.index?.passages != null && (
            <>
              <dt>Indexed passages</dt>
              <dd>{r.index.passages.toLocaleString()}</dd>
            </>
          )}
          <dt>Retrieval</dt>
          <dd>
            {secs(r.retrieval_s)} {preview ? '' : ' · ' + usd(r.retrieval_usage?.usd)}
          </dd>
          <dt>Context tokens</dt>
          <dd>
            {r.context_tokens?.toLocaleString()} / {cfg.budget.toLocaleString()}
          </dd>
          {!preview && (
            <>
              <dt>Input / output tokens</dt>
              <dd>
                {r.usage?.input.toLocaleString()} / {r.usage?.output.toLocaleString()}
              </dd>
            </>
          )}
          {r.grade && (
            <>
              <dt>Grading</dt>
              <dd>{usd(r.grade.usage.usd)}</dd>
            </>
          )}
        </dl>
      </div>
    </details>
  )
}

function Answer({
  r,
  method,
  doc,
  open,
  cfg,
}: {
  r: Result
  method: Arm
  doc: Doc
  open: OpenPDF
  cfg: Config
}) {
  const [copied, setCopied] = useState(false)
  const [shown, setShown] = useState(false)
  const preview = cfg.mode === 'preview'
  const citations = r.citations || []
  const hit = (cite: Cite) => open({ doc, method, ...cite })
  const text = (r.answer || '').replace(/\[\d+(?::\d+(?:[-–]\d+)?)?\]/g, (tag) => {
    const index = citations.findIndex((c) => c.tag === tag)
    return index < 0
      ? r.done
        ? '[unverified]'
        : ''
      : '[p. ' + citations[index].page + '](#cite-' + index + ')'
  })
  async function copy() {
    await navigator.clipboard.writeText(
      (r.answer || '').replace(/\[\d+:[^\]]+\]/g, (t) => {
        const c = citations.find((x) => x.tag === t)
        return c ? '[p. ' + c.page + ']' : t
      }),
    )
    setCopied(true)
    setTimeout(() => setCopied(false), 1600)
  }
  return (
    <article className={'answer ' + method}>
      <header>
        <MethodIcon method={method} />
        <div>
          <h3>{method === 'reference' ? 'Using reference pages' : names[method]}</h3>
          <span>
            {method === 'pageindex'
              ? preview
                ? 'Tree preview'
                : 'Flash tree · custom page selection'
              : method === 'vector'
                ? preview
                  ? 'TF-IDF preview'
                  : vectorStoreName(cfg) +
                    (cfg.vector_store === 'chroma' ? ' · HNSW' : ' · exact search')
                : label(cfg)}
          </span>
        </div>
        {!r.done && <LoaderCircle className="spin push" size={17} />}
        {r.done && !r.error && (
          <span className="time push">
            <Clock3 size={14} />
            {secs(r.seconds)}
          </span>
        )}
      </header>
      {r.error ? (
        <p className="error">{r.error}</p>
      ) : (
        <>
          {!r.done && <div className="pending">{r.status}…</div>}
          <div className="prose">
            <Markdown
              remarkPlugins={[remarkGfm]}
              components={{
                img: () => null,
                a: ({ href, children }) => {
                  const c = href?.startsWith('#cite-') && citations[Number(href.slice(6))]
                  return c ? (
                    <button className="cite" title={c.quote} onClick={() => hit(c)}>
                      {children}
                    </button>
                  ) : (
                    <>{children}</>
                  )
                },
              }}
            >
              {text}
            </Markdown>
          </div>
          {citations.length > 0 && (
            <div className="citation-row">
              <button className="evidence-link" onClick={() => setShown(!shown)} aria-expanded={shown}>
                <ScanText size={16} /> {shown ? 'Hide evidence' : 'View evidence'}{' '}
                <ChevronDown size={14} className={shown ? 'flip' : ''} />
              </button>
              <button className="icon push" onClick={copy} aria-label="Copy answer" title="Copy answer">
                {copied ? <Check size={15} /> : <Copy size={15} />}
              </button>
            </div>
          )}
          {shown && (
            <div className="quotes">
              {citations.map((c, i) => (
                <button key={i} onClick={() => hit(c)}>
                  <span>
                    Page {c.page} <ArrowUpRight size={14} />
                  </span>
                  {c.quote}
                </button>
              ))}
            </div>
          )}
          {r.done && !citations.length && <small className="muted">No verified line citation</small>}
          {r.done && (
            <footer>
              <Details result={r} method={method} doc={doc} open={open} cfg={cfg} />
              <div className="usage">
                <span>
                  {preview
                    ? r.context_tokens?.toLocaleString() + ' in context'
                    : r.usage?.tokens.toLocaleString() + ' tokens'}
                </span>
                {!preview && (
                  <span title="Estimated query cost, excluding indexing and grading">
                    {usd(r.usage?.usd)}
                  </span>
                )}
              </div>
            </footer>
          )}
        </>
      )}
      {r.grade_error && <small className="error">Grading failed. {r.grade_error}</small>}
    </article>
  )
}

function EvidenceMap({
  doc,
  run,
  open,
  reference,
}: {
  doc: Doc
  run: Run
  open: OpenPDF
  reference?: Reference
}) {
  const [focus, setFocus] = useState<number>()
  const results = run.results
  const refs = uniquePages(reference?.evidence)
  const ranked = {
    pageindex: uniquePages(results.pageindex.hits),
    vector: uniquePages(results.vector.hits),
  }
  const marked = new Set([...ranked.pageindex, ...ranked.vector, ...refs])
  function method(p: number) {
    return ranked.pageindex.includes(p)
      ? ranked.vector.includes(p)
        ? 'both'
        : 'pageindex'
      : ranked.vector.includes(p)
        ? 'vector'
        : refs.includes(p)
          ? 'reference'
          : undefined
  }
  function show(p: number) {
    const picked = method(p)
    const result = picked === 'vector' ? results.vector : results.pageindex
    const location: Hit | undefined =
      result.citations?.find((c) => c.page === p) || result.hits?.find((h) => h.page === p)
    open({ doc, method: picked, page: p, start: location?.start, end: location?.end })
  }
  const pos = (p: number) => ((p - 0.5) / doc.pages) * 100 + '%'
  const pages = Array.from({ length: doc.pages }, (_, i) => i + 1)
  const focusLabel =
    focus &&
    (method(focus) === 'both'
      ? 'Both methods'
      : method(focus) === 'vector'
        ? 'Vector RAG'
        : method(focus) === 'pageindex'
          ? 'PageIndex'
          : refs.includes(focus)
            ? 'Reference'
            : '')
  return (
    <section className="map">
      <div className="map-title">
        <h3>Evidence map</h3>
        <span className="muted">{doc.pages} pages</span>
        <div className="legend push">
          <span className="pageindex">PageIndex</span>
          <span className="vector">Vector RAG</span>
          <span className="both">Both</span>
          {refs.length > 0 && <span className="reference">Reference</span>}
        </div>
      </div>
      <div className="track" onMouseLeave={() => setFocus(undefined)}>
        {pages.map((p) => (
          <button
            key={p}
            tabIndex={marked.has(p) ? 0 : -1}
            className={(method(p) || '') + (refs.includes(p) ? ' ref-mark' : '')}
            onMouseEnter={() => setFocus(p)}
            onFocus={() => setFocus(p)}
            onBlur={() => setFocus(undefined)}
            onClick={() => show(p)}
            aria-label={'Open page ' + p + ' ' + (method(p) || '')}
          />
        ))}
        {focus && (
          <span className="map-tip" style={{ left: 'clamp(72px,' + pos(focus) + ',100% - 72px)' }}>
            p. {focus} {focusLabel && ' · ' + focusLabel}
          </span>
        )}
      </div>
      <div className="ticks">
        {[...new Set([1, ...[1, 2, 3].map((i) => Math.round((doc.pages * i) / 4)), doc.pages])].map(
          (p) => (
            <button key={p} onClick={() => show(p)}>
              {p}
            </button>
          ),
        )}
      </div>
      <div className="map-links">
        {methods.map((m) => (
          <div key={m} className={m}>
            <span>{names[m]}</span>
            {ranked[m].length === 0
              ? '—'
              : ranked[m].map((p) => (
                  <button key={p} onClick={() => show(p)}>
                    p. {p}
                  </button>
                ))}
          </div>
        ))}
      </div>
    </section>
  )
}

function Review({
  run,
  doc,
  open,
  reference,
  refresh,
  fail,
}: {
  run: Run
  doc: Doc
  open: OpenPDF
  reference?: Reference
  refresh: () => void
  fail: (msg: string) => void
}) {
  const [busy, setBusy] = useState(false)
  const [expanded, setExpanded] = useState(false)
  async function action(path: string, data: object = {}) {
    setBusy(true)
    try {
      await api('runs/' + run.id + '/' + path, data)
      refresh()
    } catch (e) {
      fail(String(e))
    } finally {
      setBusy(false)
    }
  }
  return (
    <>
      {reference && (
        <div className="review">
          <button
            className="review-toggle"
            aria-expanded={expanded}
            onClick={() => setExpanded(!expanded)}
          >
            <BadgeCheck size={18} />
            {expanded ? 'Hide evaluation' : 'Reference answer & evaluation'}
            <ChevronDown className={'push ' + (expanded ? 'flip' : '')} size={16} />
          </button>
          {expanded && (
            <div className="reference-body">
              <small>
                {reference.dataset} · {reference.split} reference
              </small>
              <p>{reference.answer}</p>
              {reference.justification && <p className="muted">{reference.justification}</p>}
              {reference.evidence.length > 0 && (
                <div className="reference-actions">
                  {reference.evidence
                    .filter(
                      (e, i, items) =>
                        e.first_line != null || items.findIndex((x) => x.page === e.page) === i,
                    )
                    .map((e) => (
                      <button
                        className="soft reference"
                        key={e.page + '-' + e.first_line}
                        title={e.anchor}
                        onClick={() =>
                          open({
                            doc,
                            page: e.page,
                            method: 'reference',
                            start: e.first_line == null ? undefined : e.first_line - 1,
                            end: e.last_line,
                          })
                        }
                      >
                        <FileText size={14} /> Page {e.page}
                        {e.first_line != null &&
                          ' · L' +
                            e.first_line +
                            (e.last_line === e.first_line ? '' : '–' + e.last_line)}
                      </button>
                    ))}
                  <button
                    className="soft"
                    disabled={busy || !run.done}
                    onClick={() => action('reference')}
                  >
                    <RotateCw size={14} />
                    Retry with reference pages
                  </button>
                </div>
              )}
              <p className="muted">
                {reference.answerable
                  ? 'Page recall checks the annotated pages. Other pages can also support a correct answer.'
                  : 'The model should explain that the requested information is missing. Page recall does not apply.'}
                {run.config.mode === 'preview'
                  ? ' Preview does not grade answers.'
                  : ' Model grades are estimates.'}
              </p>
              <div className="pair">
                {methods.map((m) => {
                  const r = run.results[m],
                    g = r.grade
                  return (
                    <div key={m} className={m}>
                      <h3>{names[m]}</h3>
                      <dl className="metrics">
                        {reference.answerable && (
                          <>
                            <dt>Page recall</dt>
                            <dd>{pct(r.recall)}</dd>
                            <dt>In context</dt>
                            <dd>{pct(r.context_recall)}</dd>
                            <dt>Cited</dt>
                            <dd>{pct(r.cited_recall)}</dd>
                            {r.evidence_recall != null && (
                              <>
                                <dt>Evidence coverage</dt>
                                <dd>{pct(r.evidence_recall)}</dd>
                              </>
                            )}
                          </>
                        )}
                        {!reference.answerable && !g && (
                          <>
                            <dt>Abstention</dt>
                            <dd>Ungraded</dd>
                          </>
                        )}
                        {g && (
                          <>
                            <dt>Answer</dt>
                            <dd>{g.correct ? 'Correct' : 'Incorrect'}</dd>
                            {g.abstained != null && (
                              <>
                                <dt>Abstained</dt>
                                <dd>{g.abstained ? 'Yes' : 'No'}</dd>
                              </>
                            )}
                            {reference.answerable && (
                              <>
                                <dt>Grounded</dt>
                                <dd>{g.grounded ? 'Yes' : 'No'}</dd>
                                <dt>Citation precision</dt>
                                <dd>{pct(g.citation_precision)}</dd>
                                {g.fully_cited != null && (
                                  <>
                                    <dt>All claims cited</dt>
                                    <dd>{g.fully_cited ? 'Yes' : 'No'}</dd>
                                  </>
                                )}
                              </>
                            )}
                          </>
                        )}
                      </dl>
                      {g && (
                        <p>
                          <span className="grade-icon">
                            {g.correct ? <CircleCheck size={14} /> : <CircleX size={14} />}
                          </span>
                          {g.explanation}
                        </p>
                      )}
                    </div>
                  )
                })}
              </div>
              {run.results.reference && (
                <Answer
                  r={run.results.reference}
                  method="reference"
                  doc={doc}
                  open={open}
                  cfg={run.config}
                />
              )}
            </div>
          )}
        </div>
      )}
      <div className="vote">
        <span>Which answer was better?</span>
        {['pageindex', 'vector', 'tie', 'neither'].map((v, i) => (
          <button
            key={v}
            disabled={busy || !run.done}
            aria-pressed={run.vote === v}
            onClick={() => action('vote', { vote: v === run.vote ? null : v })}
          >
            {run.vote === v && <Check size={13} />}
            {['PageIndex', 'Vector RAG', 'Tie', 'Neither'][i]}
          </button>
        ))}
      </div>
    </>
  )
}

export function Comparison({
  run,
  doc,
  open,
  reference,
  refresh,
  fail,
  ask,
}: {
  run: Run
  doc: Doc
  open: OpenPDF
  reference?: Reference
  refresh: () => void
  fail: (msg: string) => void
  ask: RunQuestion
}) {
  const [main, ...extra] = run.question.split(/(?<=\?)\s+/)
  return (
    <div className="comparison">
      <div className="meta">
        <span className="tag">{run.dataset || (run.case_id ? 'FinanceBench' : 'Custom question')}</span>
        <span>{run.category}</span>
        <i />
        {label(run.config)}
        <button
          className="quiet push"
          disabled={!run.done}
          title="Repeat using current settings"
          onClick={() => ask(run.question, doc.id)}
        >
          <RotateCw size={14} /> Run again
        </button>
      </div>
      <h1>{main}</h1>
      {extra.length > 0 && <p className="sub">{extra.join(' ')}</p>}
      {run.config.mode === 'preview' && (
        <p className="notice">
          Offline preview shows matching excerpts. Live mode uses model navigation, embeddings and
          generated answers.
        </p>
      )}
      {run.error && <p className="error">{run.error}</p>}
      <div className="pair answers">
        {methods.map((m) => (
          <Answer key={m} method={m} r={run.results[m]} doc={doc} open={open} cfg={run.config} />
        ))}
      </div>
      {methods.some((m) => run.results[m].hits?.length) && (
        <EvidenceMap run={run} open={open} doc={doc} reference={reference} />
      )}
      {(run.done || run.results.reference) && !run.error && (
        <Review run={run} open={open} doc={doc} reference={reference} refresh={refresh} fail={fail} />
      )}
    </div>
  )
}

export function Welcome({
  doc,
  questions,
  fill,
  browse,
}: {
  doc: Doc
  questions: Question[]
  fill: (s: string) => void
  browse: () => void
}) {
  return (
    <div className="welcome">
      <div className="welcome-icon">
        <MethodIcon method="pageindex" />
        <span />
        <MethodIcon method="vector" />
      </div>
      <h1>What would you like to compare?</h1>
      <p>Ask one question and inspect the evidence behind both answers.</p>
      {doc.id.startsWith('upload_') && (
        <p className="fine">
          Live mode sends document text to OpenAI. Choose local preview in settings to keep it on this
          device.
        </p>
      )}
      <div className="examples">
        <div>
          <Database size={15} />
          {shortDoc(doc)}
        </div>
        {questions.slice(0, 3).map((q) => (
          <button key={q.id} onClick={() => fill(q.question)}>
            <Telescope size={17} />
            <span>{q.question}</span>
            <ArrowUpRight size={15} />
          </button>
        ))}
        <button onClick={browse}>
          <Layers size={17} />
          <span>Browse benchmark questions</span>
          <ArrowUpRight size={15} />
        </button>
      </div>
    </div>
  )
}
