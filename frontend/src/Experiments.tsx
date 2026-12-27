import { useMemo, useState } from 'react'
import {
  ArrowUpRight,
  BarChart3,
  CheckCheck,
  ChevronRight,
  Download,
  LoaderCircle,
  Play,
  Search,
  Square,
} from 'lucide-react'
import { api, date, go, label, methods, pct, secs, shortDoc, usd, vectorStoreName } from './data'
import type { Batch, Catalog, Config, Method, Run } from './data'

interface Props {
  catalog: Catalog
  batches: Batch[]
  config: Config
  refresh: () => void
  fail: (message: string) => void
}

function progress(b: Batch) {
  return b.cancelled
    ? 'Stopped'
    : b.error
      ? 'Stopped'
      : b.done
        ? 'Complete'
        : b.current
          ? 'Running'
          : 'Queued'
}

const financeCombined = 'FinanceBench · Practice + Test'

function batchSample(batch: Batch, catalog: Catalog) {
  const groups = new Set(
    catalog.cases.filter((q) => batch.cases.includes(q.id)).map((q) => q.dataset + ' · ' + q.split),
  )
  if (groups.size === 2 && groups.has('FinanceBench · Practice') && groups.has('FinanceBench · Test'))
    return financeCombined
  return groups.size > 1 ? 'Mixed sets' : [...groups][0] || 'Archived set'
}

function BatchRuns({ batches, catalog, refresh, fail }: Omit<Props, 'config'>) {
  async function stop(b: Batch) {
    try {
      await api('batches/' + b.id + '/cancel', {})
      refresh()
    } catch (e) {
      fail(String(e))
    }
  }
  if (!batches.length) return null
  return (
    <section className="batches">
      <h3>Benchmark runs</h3>
      {batches.slice(0, 5).map((b) => (
        <div key={b.id} className="batch">
          <BarChart3 size={18} />
          <div className="item">
            <b>
              {batchSample(b, catalog)} · {comparisonLabel(b.config)} · {date(b.created)}
            </b>
            <small>
              {progress(b)} · {b.runs.length}/{b.total} questions{' '}
              {b.failed > 0 && '· ' + b.failed + ' failed'}
            </small>
            {b.error && <small className="error">{b.error}</small>}
          </div>
          {!b.done && (
            <>
              <LoaderCircle size={16} className="spin" />
              <button className="soft" onClick={() => stop(b)} title="Stop after the current comparison">
                <Square size={12} />
                Stop
              </button>
            </>
          )}
          <button className="soft" onClick={() => go('analytics', b.id)}>
            Results <ArrowUpRight size={14} />
          </button>
        </div>
      ))}
    </section>
  )
}

export function Benchmarks({ catalog, batches, config, refresh, fail }: Props) {
  const datasets = [...new Set(catalog.cases.map((q) => q.dataset))]
  const [chosenDataset, setDataset] = useState('')
  const dataset = chosenDataset || (datasets.includes('Lab 60') ? 'Lab 60' : datasets[0])
  const cases = catalog.cases.filter((q) => q.dataset === dataset)
  const [split, setSplit] = useState('Practice')
  const [doc, setDoc] = useState('')
  const [category, setCategory] = useState('')
  const [query, setQuery] = useState('')
  const [chosen, setChosen] = useState<string[]>([])
  const [busy, setBusy] = useState(false)
  const splits = dataset === 'FinanceBench' ? ['Practice', 'Test', 'All'] : ['Practice', 'Test']
  const visible = cases.filter((q) => split === 'All' || q.split === split)
  const filtered = visible.filter(
    (q) =>
      (!doc || q.doc === doc) &&
      (!category || q.category === category) &&
      q.question.toLowerCase().includes(query.toLowerCase()),
  )
  const selected = filtered.filter((q) => chosen.includes(q.id))
  const all = selected.length === filtered.length && !!selected.length
  function clearFilters() {
    setChosen([])
    setDoc('')
    setQuery('')
    setCategory('')
  }
  async function launch() {
    setBusy(true)
    try {
      await api('batches', { cases: selected.map((c) => c.id), config })
      setChosen([])
      refresh()
    } catch (e) {
      fail(String(e))
    } finally {
      setBusy(false)
    }
  }
  return (
    <div className="workspace">
      <div className="title-row">
        <h1>Benchmarks</h1>
        <button className="primary" disabled={!selected.length || busy} onClick={launch}>
          <Play size={14} />
          Run {selected.length || ''} {selected.length === 1 ? 'question' : 'questions'}
        </button>
      </div>
      <p>
        {comparisonLabel(config)} · Top {config.top_k} · {config.budget.toLocaleString()} context tokens
        {config.mode === 'live'
          ? config.grade
            ? ' · Automatic grading · Uses paid API calls'
            : ' · Uses paid API calls'
          : ' · Retrieval only'}
      </p>
      <BatchRuns batches={batches} catalog={catalog} refresh={refresh} fail={fail} />
      <div className="toolbar">
        <select
          aria-label="Question set"
          value={dataset || ''}
          onChange={(e) => {
            setDataset(e.target.value)
            setSplit('Practice')
            clearFilters()
          }}
        >
          {datasets.map((name) => (
            <option key={name}>{name}</option>
          ))}
        </select>
        {dataset === 'Lab 60' && (
          <div className="downloads push">
            <span className="fine">Questions &amp; answer key</span>
            {['csv', 'jsonl'].map((ext) => (
              <a key={ext} className="external" download href={'/api/datasets/lab_questions_v1.' + ext}>
                <Download size={14} /> {ext.toUpperCase()}
              </a>
            ))}
          </div>
        )}
      </div>
      {dataset === 'Lab 60' && (
        <p>
          Each report has ten questions across five categories. Eight have highlighted PDF evidence and
          two test whether the model avoids guessing.
        </p>
      )}
      <div className="tabs">
        {splits.map((s) => (
          <button
            key={s}
            aria-pressed={split === s}
            onClick={() => {
              setSplit(s)
              clearFilters()
            }}
          >
            {s} · {s === 'All' ? cases.length : cases.filter((q) => q.split === s).length}
          </button>
        ))}
      </div>
      {split === 'All' && (
        <p className="notice">
          Includes practice and test questions. Use this for a combined comparison after tuning.
        </p>
      )}
      {split === 'Test' && (
        <p className="notice">
          Reserved Boeing questions. Use these after tuning the settings on practice questions.
        </p>
      )}
      <div className="toolbar">
        <label className="search">
          <Search size={16} />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search questions"
          />
        </label>
        <select aria-label="Filter by report" value={doc} onChange={(e) => setDoc(e.target.value)}>
          <option value="">All reports</option>
          {catalog.docs
            .filter((d) => visible.some((q) => q.doc === d.id))
            .map((d) => (
              <option key={d.id} value={d.id}>
                {shortDoc(d)}
              </option>
            ))}
        </select>
        <select
          aria-label="Filter category"
          value={category}
          onChange={(e) => setCategory(e.target.value)}
        >
          <option value="">All categories</option>
          {[...new Set(visible.map((q) => q.category))].map((s) => (
            <option key={s}>{s}</option>
          ))}
        </select>
      </div>
      <label className="select-all">
        <input
          type="checkbox"
          checked={all}
          onChange={() => setChosen(all ? [] : filtered.map((q) => q.id))}
        />
        Select all {filtered.length} visible questions
      </label>
      {filtered.map((q) => (
        <div key={q.id} className="question-row">
          <label>
            <input
              type="checkbox"
              checked={chosen.includes(q.id)}
              onChange={(e) =>
                setChosen(e.target.checked ? [...chosen, q.id] : chosen.filter((id) => id !== q.id))
              }
            />
            <div className="item">
              <small>
                {catalog.docs.find((d) => d.id === q.doc)?.name} · {q.category}
              </small>
              {q.question}
            </div>
          </label>
          <button
            className="icon"
            aria-label="Load in Compare"
            title="Load in Compare"
            onClick={() => go('question', q.id)}
          >
            <ArrowUpRight size={17} />
          </button>
        </div>
      ))}
      {!filtered.length && <p>No matching questions.</p>}
    </div>
  )
}

const metrics = {
  supported_correct: 'Supported accuracy',
  correct: 'Answer accuracy',
  abstention: 'Correct abstention',
  false_refusal: 'False refusal',
  evidence_recall: 'Evidence coverage',
  all_evidence: 'All evidence supplied',
  recall: 'Retrieved page recall',
  context_recall: 'Context page recall',
  cited_recall: 'Cited page recall',
  grounded: 'Grounded answers',
  citation_precision: 'Citation precision',
  seconds: 'Median answer time',
  p95: '95th percentile time',
  retrieval_s: 'Median retrieval time',
  tokens: 'Mean API tokens',
  usd: 'Mean query cost',
  failure: 'Pipeline failure rate',
}
type Metric = keyof typeof metrics
const description: Record<Metric, string> = {
  supported_correct:
    'Answerable questions with a correct, grounded answer and valid supporting citations for every factual claim.',
  correct:
    'Answerable questions with a correct answer, including the requested units and rounding. Check citation quality separately.',
  abstention: 'Questions the report cannot answer where the model explicitly declined to guess.',
  false_refusal: 'Answerable questions where the model declined to answer. Lower is better.',
  evidence_recall:
    'Average fraction of annotated line ranges fully supplied to the model after the token limit. Available for Lab 60.',
  all_evidence:
    'Questions where every annotated line range fit in the supplied context. Especially useful for multi-page questions.',
  recall:
    'Fraction of annotated PDF pages that appear among the top results. Several passages can come from the same page.',
  context_recall: 'Fraction of annotated pages still represented after applying the context limit.',
  cited_recall:
    'Fraction of annotated pages cited with valid line references. Other pages can also support the answer.',
  grounded:
    'Answers whose factual claims follow from the supplied evidence. Only answerable questions count.',
  citation_precision:
    'Mean fraction of citation tags supporting the associated claim. Both answers must have citation tags.',
  seconds: 'Median retrieval and answer time. Excludes index preparation and grading.',
  p95: 'Time within which 95% of responses finished. Small samples mostly reflect the slowest run.',
  retrieval_s: 'Median time to select evidence and fit it into the context budget.',
  tokens:
    'Mean input and output tokens for retrieval and generation, including page selection or query embedding.',
  usd: 'Estimated cost per query including retrieval and generation. Indexing and grading are separate.',
  failure:
    'Completed attempts that ended with a pipeline error. Missing grades are excluded from quality metrics.',
}
function value(run: Run, m: Method, key: Metric): number | undefined {
  const r = run.results[m]
  if (!run.done) return
  if (key === 'failure') return Number(Boolean(run.error || r.error))
  if (run.error || !r.done || r.error) return
  if (key === 'abstention')
    return run.answerable === false && r.grade ? Number(r.grade.correct) : undefined
  if (key === 'false_refusal')
    return run.answerable && r.grade?.abstained != null ? Number(r.grade.abstained) : undefined
  if (key === 'correct' || key === 'grounded' || key === 'supported_correct') {
    const grade = r.grade?.[key]
    return run.answerable !== false && grade != null ? Number(grade) : undefined
  }
  if (key === 'all_evidence')
    return r.evidence_recall == null ? undefined : Number(r.evidence_recall === 1)
  if (key === 'citation_precision')
    return run.answerable === false ? undefined : (r.grade?.citation_precision ?? undefined)
  if (key === 'tokens' || key === 'usd') return run.config.mode === 'live' ? r.usage?.[key] : undefined
  return r[key === 'p95' ? 'seconds' : key] ?? undefined
}
function aggregate(rows: Run[], key: Metric) {
  const valid = rows.filter((row) => methods.every((m) => value(row, m, key) != null))
  const vals = methods.map((m) => {
    const numbers = valid.map((r) => value(r, m, key)!).sort((a, b) => a - b)
    if (!numbers.length) return undefined
    if (key === 'p95') return numbers[Math.ceil(0.95 * numbers.length) - 1]
    if (key === 'seconds' || key === 'retrieval_s')
      return (
        (numbers[Math.floor(numbers.length / 2)] + numbers[Math.floor((numbers.length - 1) / 2)]) / 2
      )
    return numbers.reduce((a, b) => a + b, 0) / numbers.length
  })
  return { vals, count: valid.length }
}
function display(n: number | undefined, key: Metric) {
  if (n == null) return '—'
  if (key === 'usd') return usd(n)
  if (key === 'seconds' || key === 'retrieval_s' || key === 'p95') return secs(n)
  if (key === 'tokens') return Math.round(n).toLocaleString()
  return pct(n)
}
function comparisonLabel(c: Config) {
  return c.mode === 'live' ? label(c) + ' · ' + vectorStoreName(c) : label(c)
}

function signature(c: Config) {
  return (
    comparisonLabel(c) +
    ' · top ' +
    c.top_k +
    ' · ' +
    c.chunk +
    ' chunk · ' +
    c.budget +
    ' context' +
    (c.mode === 'live' && c.grade ? ' · graded' : '')
  )
}

const outcomes = ['Both correct', 'PageIndex only', 'Vector RAG only', 'Both missed']
function outcome(r: Run) {
  const left = r.results.pageindex.grade?.correct,
    right = r.results.vector.grade?.correct
  if (left == null || right == null) return 'Ungraded'
  return outcomes[(left ? 0 : 2) + (right ? 0 : 1)]
}

export function Analytics({
  catalog,
  runs,
  batches,
  batch,
}: {
  catalog: Catalog
  runs: Run[]
  batches: Batch[]
  batch?: string
}) {
  const [category, setCategory] = useState('')
  const [doc, setDoc] = useState('')
  const [selected, setSelected] = useState('')
  const [metric, setKey] = useState<Metric>()
  const [filter, setFilter] = useState('')
  const [sample, setSample] = useState('')
  const attempts = runs.filter((r) => !batch || r.batch === batch)
  const byId = new Map(catalog.cases.map((q) => [q.id, q]))
  function group(r: Run) {
    if (!r.case_id) return 'Custom questions'
    const q = byId.get(r.case_id)
    return (r.dataset || q?.dataset || 'FinanceBench') + ' · ' + (r.split || q?.split || 'Unknown split')
  }
  const samples = [...new Set(attempts.map(group))]
  if (samples.includes('FinanceBench · Practice') && samples.includes('FinanceBench · Test')) {
    if (batch && samples.length === 2) samples.unshift(financeCombined)
    else samples.push(financeCombined)
  }
  const active = samples.includes(sample) ? sample : samples[0]
  const pool = attempts.filter((r) =>
    active === financeCombined ? group(r).startsWith('FinanceBench · ') : group(r) === active,
  )
  const configs = [...new Set(pool.map((r) => signature(r.config)))]
  const config = configs.includes(selected) ? selected : configs[0]
  const rows = pool.filter(
    (r) =>
      signature(r.config) === config &&
      (!category || r.category === category) &&
      (!doc || r.doc === doc),
  )
  const graded = rows.filter((r) => outcome(r) !== 'Ungraded')
  const preferred: Metric[] =
    active === financeCombined
      ? ['correct', 'supported_correct', 'recall']
      : ['supported_correct', 'correct', 'abstention', 'evidence_recall', 'recall']
  const key = metric || preferred.find((k) => aggregate(rows, k).count > 0) || 'seconds'
  const filtered = rows.filter((r) => !filter || outcome(r) === filter)
  const groups = useMemo(
    () =>
      [...new Set(rows.map((r) => r.category))].map((name) => ({
        name,
        ...aggregate(
          rows.filter((r) => r.category === name),
          key,
        ),
      })),
    [rows, key],
  )
  const grouped = aggregate(rows, key)
  const best = Math.max(
    ...grouped.vals.map((n) => n || 0),
    ...groups.flatMap((g) => g.vals.map((n) => n || 0)),
    0.00001,
  )
  const current = batches.find((b) => b.id === batch)
  function download() {
    const a = document.createElement('a')
    a.href = URL.createObjectURL(new Blob([JSON.stringify(rows, null, 2)], { type: 'application/json' }))
    a.download = 'rag-lab-results.json'
    a.click()
    setTimeout(() => URL.revokeObjectURL(a.href), 1000)
  }
  return (
    <div className="workspace analytics">
      <div className="title-row">
        <h1>Analytics</h1>
        <button className="soft" disabled={!rows.length} onClick={download}>
          <Download size={15} />
          Export metrics
        </button>
      </div>
      <p>
        Each metric counts completed pairs with both measurements. Choose a single batch to avoid
        counting repeated questions twice.
      </p>
      <div className="toolbar">
        <select
          aria-label="Run group"
          value={batch || ''}
          onChange={(e) => go('analytics', e.target.value)}
        >
          <option value="">All runs</option>
          {batches.map((b) => (
            <option key={b.id} value={b.id}>
              {batchSample(b, catalog)} · {date(b.created)} · {b.total} questions
            </option>
          ))}
        </select>
        <select
          aria-label="Dataset and split"
          value={active || ''}
          onChange={(e) => {
            setSample(e.target.value)
            setDoc('')
            setCategory('')
            setFilter('')
            setKey(undefined)
          }}
        >
          {samples.map((s) => (
            <option key={s}>{s}</option>
          ))}
        </select>
        <select
          aria-label="Configuration"
          value={config || ''}
          onChange={(e) => {
            setSelected(e.target.value)
            setKey(undefined)
            setFilter('')
          }}
        >
          {configs.map((c) => (
            <option key={c}>{c}</option>
          ))}
        </select>
        <select aria-label="Document filter" value={doc} onChange={(e) => setDoc(e.target.value)}>
          <option value="">All reports</option>
          {catalog.docs
            .filter((d) => pool.some((r) => r.doc === d.id))
            .map((d) => (
              <option key={d.id} value={d.id}>
                {shortDoc(d)}
              </option>
            ))}
        </select>
        <select
          aria-label="Category filter"
          value={category}
          onChange={(e) => setCategory(e.target.value)}
        >
          <option value="">All categories</option>
          {[...new Set(pool.map((q) => q.category))].map((s) => (
            <option key={s}>{s}</option>
          ))}
        </select>
      </div>
      {current && (
        <p>
          {progress(current)} · {current.runs.length}/{current.total} complete · {current.failed} failed{' '}
          {current.error}
        </p>
      )}
      {!rows.length ? (
        <div className="empty">
          <CheckCheck size={30} />
          <p>No comparisons in this selection.</p>
          <button className="soft" onClick={() => go('benchmarks')}>
            Browse benchmarks
          </button>
        </div>
      ) : (
        <>
          {rows[0].config.mode === 'preview' && (
            <p className="notice">
              Offline preview uses TF-IDF for both methods. Use live mode with grading to compare model
              answers and citations.
            </p>
          )}
          <div className="analytics-box">
            <div className="toolbar">
              <h3>By question type</h3>
              <select
                className="push"
                aria-label="Chart metric"
                value={key}
                onChange={(e) => setKey(e.target.value as Metric)}
              >
                {Object.entries(metrics).map(([v, n]) => (
                  <option key={v} value={v}>
                    {n}
                  </option>
                ))}
              </select>
            </div>
            <p>{description[key]}</p>
            <div className="legend">
              <span className="pageindex">PageIndex</span>
              <span className="vector">Vector RAG</span>
            </div>
            {groups.map((g) => (
              <div className="bar-row" key={g.name}>
                <span>
                  {g.name} <small>n = {g.count}</small>
                </span>
                <div>
                  {methods.map((m, i) => (
                    <div className={'bar ' + m} key={m}>
                      <div>
                        <i
                          style={{
                            width:
                              (100 * (g.vals[i] || 0)) /
                                (key === 'usd' ||
                                best > 1 ||
                                key === 'seconds' ||
                                key === 'retrieval_s' ||
                                key === 'p95'
                                  ? best
                                  : 1) +
                              '%',
                          }}
                        />
                      </div>
                      {display(g.vals[i], key)}
                    </div>
                  ))}
                </div>
              </div>
            ))}
            {!grouped.count && (
              <p className="muted">
                No paired measurements for this metric. Select another metric or run a graded live
                benchmark.
              </p>
            )}
          </div>
          <div className="table-scroll">
            <table>
              <thead>
                <tr>
                  <th>Metric</th>
                  <th>Pairs</th>
                  <th>PageIndex</th>
                  <th>Vector RAG</th>
                </tr>
              </thead>
              <tbody>
                {(Object.keys(metrics) as Metric[]).map((k) => {
                  const a = aggregate(rows, k)
                  if (!a.count && k !== key) return null
                  return (
                    <tr key={k}>
                      <td>{metrics[k]}</td>
                      <td>{a.count}</td>
                      {a.vals.map((v, i) => (
                        <td key={i}>{display(v, k)}</td>
                      ))}
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
          <h3>Comparisons · {filtered.length}</h3>
          {(graded.length > 0 || filter) && (
            <div className="outcomes">
              {['', ...outcomes, 'Ungraded'].map((o) => (
                <button
                  className="soft"
                  key={o}
                  aria-pressed={o === filter}
                  onClick={() => setFilter(o)}
                >
                  {o || 'All'} · {o ? rows.filter((r) => outcome(r) === o).length : rows.length}
                </button>
              ))}
            </div>
          )}
          {!filtered.length && <p>No comparisons match this outcome.</p>}
          {filtered.map((r) => (
            <button className="run-link" key={r.id} onClick={() => go('compare', r.id)}>
              <span className="item">
                <small>
                  {date(r.created)} · {r.category} ·{' '}
                  {r.done
                    ? r.error || methods.some((m) => r.results[m].error)
                      ? 'Failed'
                      : outcome(r)
                    : 'Running'}
                </small>
                {r.question}
              </span>
              <ChevronRight size={16} />
            </button>
          ))}
          <p className="fine">
            Page and line coverage measure overlap with annotations. Other pages can also support an
            answer. Correctness, abstention and citation support are model judgments. Review
            disagreements in the PDF.
          </p>
        </>
      )}
    </div>
  )
}
