import { useEffect, useRef, useState } from 'react'
import { ChevronLeft, ChevronRight, ExternalLink, Minus, Plus, X } from 'lucide-react'
import { getDocument, GlobalWorkerOptions } from 'pdfjs-dist/legacy/build/pdf.mjs'
import type { PDFDocumentProxy, RenderTask } from 'pdfjs-dist'
import worker from 'pdfjs-dist/legacy/build/pdf.worker.min.mjs?url'
import { api, names, shortDoc } from './data'
import type { Viewer } from './data'

GlobalWorkerOptions.workerSrc = worker
type Row = { text: string; box: [number, number, number, number] }

export default function Reader({ target, close }: { target: Viewer; close: () => void }) {
  const { doc, method } = target
  const url = '/api/documents/' + doc.id + '/pdf'
  const [book, setBook] = useState<PDFDocumentProxy>()
  const [page, setPage] = useState(target.page)
  const [zoom, setZoom] = useState(1)
  const [rows, setRows] = useState<Row[]>([])
  const [ready, setReady] = useState(false)
  const [error, setError] = useState('')
  const canvas = useRef<HTMLCanvasElement>(null)
  const scroll = useRef<HTMLDivElement>(null)
  const dialog = useRef<HTMLDialogElement>(null)
  const atSource = page === target.page
  function move(p: number) {
    setPage(Math.min(doc.pages, Math.max(1, p)))
  }
  useEffect(() => {
    const el = dialog.current!
    el.showModal()
    const task = getDocument({ url })
    task.promise.then(setBook).catch((e) => setError(String(e)))
    return () => {
      void task.destroy()
      el.close()
    }
  }, [url])
  useEffect(() => {
    if (!book) return
    let cancelled = false,
      task: RenderTask | undefined
    setReady(false)
    setRows([])
    setError('')
    async function render() {
      const current = await book!.getPage(page)
      if (cancelled || !canvas.current) return
      const viewport = current.getViewport({ scale: 2.4 * zoom })
      const el = canvas.current
      el.width = viewport.width
      el.height = viewport.height
      task = current.render({ canvas: el, viewport })
      await task.promise
      if (cancelled) return
      const data = await api<Row[]>('documents/' + doc.id + '/pages/' + page)
      if (cancelled) return
      setRows(data)
      setReady(true)
      const focus = atSource && target.start != null ? data[target.start]?.box[1] : 0
      if (scroll.current)
        scroll.current.scrollTop = Math.max(
          0,
          el.clientHeight * (focus || 0) - scroll.current.clientHeight * 0.3,
        )
    }
    render().catch((e) => {
      if (!cancelled) setError(String(e))
    })
    return () => {
      cancelled = true
      task?.cancel()
    }
  }, [book, page, zoom, doc.id, target.start, atSource])
  return (
    <dialog
      className={'reader ' + (method || '')}
      ref={dialog}
      onCancel={close}
      onClick={(e) => {
        if (e.target === dialog.current) close()
      }}
    >
      <div className="reader-content">
        <header>
          <h2>{shortDoc(doc)}</h2>
          <a
            className="icon push"
            href={url + '#page=' + page}
            target="_blank"
            rel="noreferrer"
            aria-label="Open original PDF"
          >
            <ExternalLink size={17} />
          </a>
          <button className="icon" aria-label="Close PDF" onClick={close}>
            <X size={20} />
          </button>
        </header>
        <div className="reader-tools">
          <button
            className="icon"
            disabled={page <= 1}
            onClick={() => move(page - 1)}
            aria-label="Previous page"
          >
            <ChevronLeft size={17} />
          </button>
          <input
            aria-label="PDF page"
            key={page}
            defaultValue={page}
            type="number"
            min={1}
            max={doc.pages}
            onBlur={(e) => {
              move(Number(e.currentTarget.value) || page)
              e.currentTarget.value = String(page)
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter') e.currentTarget.blur()
            }}
          />{' '}
          / {doc.pages}
          <button
            className="icon"
            disabled={page >= doc.pages}
            onClick={() => move(page + 1)}
            aria-label="Next page"
          >
            <ChevronRight size={17} />
          </button>
          <button
            className="icon push"
            disabled={zoom <= 0.8}
            onClick={() => setZoom((z) => z - 0.2)}
            aria-label="Zoom out"
          >
            <Minus size={16} />
          </button>
          <button onClick={() => setZoom(1)}>{Math.round(zoom * 100)}%</button>
          <button
            className="icon"
            disabled={zoom >= 2}
            onClick={() => setZoom((z) => z + 0.2)}
            aria-label="Zoom in"
          >
            <Plus size={16} />
          </button>
        </div>
        {method && (
          <div className="source-caption">
            {method === 'both' ? 'Both methods' : names[method]} · page {target.page}
            {!atSource && (
              <button className="soft push" onClick={() => move(target.page)}>
                Return to evidence
              </button>
            )}
          </div>
        )}
        <div ref={scroll} className="paper-scroll">
          {error && <p className="error">{error}</p>}
          {!ready && !error && <p className="muted">Rendering page {page}…</p>}
          <div
            className="sheet"
            style={{ width: zoom * 100 + '%', visibility: ready ? 'visible' : 'hidden' }}
          >
            <canvas ref={canvas} aria-label={'PDF page ' + page} />
            {atSource &&
              target.start != null &&
              rows
                .slice(target.start, target.end)
                .map(({ box: b, text }, i) => (
                  <span
                    key={i}
                    title={text}
                    className="highlight"
                    style={{
                      left: b[0] * 100 + '%',
                      top: b[1] * 100 + '%',
                      width: (b[2] - b[0]) * 100 + '%',
                      height: (b[3] - b[1]) * 100 + '%',
                    }}
                  />
                ))}
          </div>
        </div>
        {target.quote && atSource && <div className="reader-quote">{target.quote}</div>}
      </div>
    </dialog>
  )
}
