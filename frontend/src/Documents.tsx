import { useEffect, useState } from 'react'
import { ArrowUpRight, FileText, FolderTree, Layers3, LoaderCircle, Search, Upload } from 'lucide-react'
import { api, go, shortDoc } from './data'
import type { Catalog, Doc, Hit, OpenPDF } from './data'

interface TabData {
  nodes: { title: string; start: number; end: number; depth: number }[]
  passages: (Hit & { text: string })[]
  seconds: number
  source: string
}

function IndexBrowser({ doc, open, size }: { doc: Doc; open: OpenPDF; size: number }) {
  const [data, setData] = useState<TabData>()
  const [error, setError] = useState('')
  const [passages, setPassages] = useState(false)
  const [search, setSearch] = useState('')
  useEffect(() => {
    let current = true
    api<TabData>('documents/' + doc.id + '/index?size=' + size)
      .then((d) => {
        if (current) setData(d)
      })
      .catch((e) => {
        if (current) setError(String(e))
      })
    return () => {
      current = false
    }
  }, [doc.id, size])
  const match = (s: string) => s.toLowerCase().includes(search.toLowerCase())
  if (error) return <p className="error">{error}</p>
  if (!data)
    return (
      <div className="pending">
        <LoaderCircle className="spin" size={16} /> Building the local PageIndex tree and passages. Long
        PDFs can take a few minutes.
      </div>
    )
  const nodes = data.nodes.filter((n) => match(n.title))
  const chunks = data.passages.filter((c) => match(c.text))
  return (
    <section>
      <div className="tabs">
        <button aria-pressed={!passages} onClick={() => setPassages(false)}>
          <FolderTree size={16} /> PageIndex · {nodes.length}
        </button>
        <button aria-pressed={passages} onClick={() => setPassages(true)}>
          <Layers3 size={16} /> Passages · {chunks.length}
        </button>
      </div>
      <div className="toolbar">
        <label className="search">
          <Search size={16} />
          <input
            placeholder="Find text in index"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </label>
        <small>
          {passages
            ? size + ' tokens · up to 15% overlap'
            : data.source + ' · ' + data.seconds.toFixed(1) + 's to build'}
        </small>
      </div>
      <div className="index-rows">
        {passages
          ? chunks.map((c, i) => (
              <button key={i} onClick={() => open({ doc, method: 'vector', ...c })}>
                <span>{c.text}</span>
                <small>p. {c.page}</small>
              </button>
            ))
          : nodes.map((n, i) => (
              <button
                key={i}
                onClick={() => open({ doc, page: n.start, method: 'pageindex' })}
                style={{ paddingLeft: (search ? 0 : Math.min(5, n.depth) * 16) + 12 }}
              >
                <span>
                  {n.depth > 0 && !search ? '↳ ' : ''}
                  {n.title}
                </span>
                <small>
                  p. {n.start}
                  {n.start !== n.end ? '–' + n.end : ''}
                </small>
              </button>
            ))}
        {!(passages ? chunks : nodes).length && <p className="muted">No matching text.</p>}
      </div>
    </section>
  )
}

export default function Documents({
  catalog,
  open,
  upload,
  selected,
  chunk,
}: {
  catalog: Catalog
  open: OpenPDF
  upload: () => void
  selected?: string
  chunk: number
}) {
  const doc = catalog.docs.find((d) => d.id === selected)
  if (doc)
    return (
      <div className="workspace">
        <button className="quiet" onClick={() => go('documents')}>
          ← All documents
        </button>
        <div className="title-row">
          <h1>{shortDoc(doc)}</h1>
          <button className="soft" onClick={() => open({ doc, page: 1 })}>
            <FileText size={16} />
            View PDF
          </button>
          <button className="primary" onClick={() => go('new', doc.id)}>
            Ask a question
          </button>
        </div>
        <IndexBrowser doc={doc} open={open} size={chunk} key={doc.id + chunk} />
      </div>
    )
  return (
    <div className="workspace">
      <div className="title-row">
        <h1>Documents</h1>
        <button className="primary" onClick={upload}>
          <Upload size={16} />
          Add PDF
        </button>
      </div>
      <p>Inspect a document’s sections and passages before asking a question.</p>
      <div className="records">
        {catalog.docs.map((d) => (
          <div className="doc-row" key={d.id}>
            <span className="file-icon">
              <FileText size={20} />
            </span>
            <button className="item" onClick={() => go('documents', d.id)}>
              <b>{shortDoc(d)}</b>
              <small>
                {d.pages} pages · {(d.size / 1048576).toFixed(1)} MB ·{' '}
                {catalog.cases.filter((q) => q.doc === d.id).length} questions
              </small>
            </button>
            <button className="soft" onClick={() => open({ doc: d, page: 1 })}>
              PDF <ArrowUpRight size={14} />
            </button>
            <button className="soft" onClick={() => go('documents', d.id)}>
              {d.indexed ? 'Inspect' : 'Build'} index
            </button>
          </div>
        ))}
      </div>
      <p className="fine">
        Text PDFs up to 30 MB. Files stay in this workspace. Live runs send document text to OpenAI for
        embeddings, navigation and answers.
      </p>
      <a
        className="external"
        href="https://github.com/patronus-ai/financebench"
        rel="noreferrer"
        target="_blank"
      >
        FinanceBench by Patronus AI · CC BY-NC 4.0 <ArrowUpRight size={14} />
      </a>
    </div>
  )
}
