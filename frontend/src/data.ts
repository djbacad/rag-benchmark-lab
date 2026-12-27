export type Method = 'pageindex' | 'vector'
export type Arm = Method | 'reference'
export const methods: Method[] = ['pageindex', 'vector']
export const names = { pageindex: 'PageIndex', vector: 'Vector RAG', reference: 'Reference' }
export interface Config {
  mode: 'live' | 'preview'
  model: string
  top_k: number
  chunk: number
  vector_store?: 'chroma' | 'numpy' // Older snapshots used NumPy.
  budget: number
  grade: boolean
}
export const defaults: Config = {
  mode: 'live',
  model: 'gpt-5.4-mini',
  top_k: 6,
  chunk: 600,
  vector_store: 'chroma',
  budget: 4800,
  grade: true,
}
export const models = ['gpt-5.4-mini', 'gpt-5.4-nano', 'gpt-5.4']
export const vectorStoreName = (cfg: Config) => (cfg.vector_store === 'chroma' ? 'ChromaDB' : 'NumPy')
export const label = (cfg: Config) =>
  cfg.mode === 'preview' ? 'Local preview' : cfg.model.replace('gpt-', 'GPT-')
export interface Doc {
  id: string
  name: string
  pages: number
  size: number
  indexed: boolean
}
export interface Question {
  id: string
  dataset: string
  doc: string
  question: string
  category: string
  split: string
}
export interface Reference extends Question {
  answerable: boolean
  answer: string
  justification?: string
  evidence: { page: number; text?: string; first_line?: number; last_line?: number; anchor?: string }[]
}
export interface Catalog {
  configured: boolean
  docs: Doc[]
  cases: Question[]
}
export type Hit = { page: number; start: number; end: number; path?: string; score?: number }
export type Source = Hit & { lines: string[] }
export type Cite = {
  tag: string
  source: number
  page: number
  start: number
  end: number
  quote: string
}
type Usage = { tokens: number; input: number; output: number; usd: number }
export interface Result {
  status: string
  done?: boolean
  error?: string
  answer?: string
  hits?: Hit[]
  sources?: Source[]
  citations?: Cite[]
  index?: Usage & {
    seconds: number
    cached: boolean
    embedding_model?: string
    passages?: number
    max_overlap_tokens?: number
  }
  usage?: Usage
  retrieval_usage?: Usage
  context_tokens?: number
  seconds?: number
  retrieval_s?: number
  recall?: number | null
  context_recall?: number | null
  cited_recall?: number | null
  evidence_recall?: number | null
  grade_error?: string
  grade?: {
    correct: boolean
    grounded: boolean
    abstained?: boolean
    fully_cited?: boolean
    supported_correct?: boolean | null
    citation_precision?: number | null
    explanation: string
    model: string
    usage: Usage
  }
}
export interface Run {
  id: string
  dataset?: string
  split?: string | null
  answerable?: boolean | null
  doc: string
  created: string
  question: string
  category: string
  config: Config
  case_id?: string
  batch?: string
  done: boolean
  error?: string
  results: Record<Method, Result> & { reference?: Result }
  vote?: string
}
export interface Batch {
  id: string
  created: string
  config: Config
  total: number
  cases: string[]
  runs: string[]
  done: boolean
  current?: string
  cancelled?: boolean
  error?: string
  failed: number
}
export type Viewer = {
  doc: Doc
  page: number
  method?: Arm | 'both'
  start?: number
  end?: number
  quote?: string
}
export type OpenPDF = (v: Viewer) => void
export type RunQuestion = (question: string, doc: string, cfg?: Config) => void
export const pct = (n?: number | null) => (n == null ? '—' : Math.round(n * 100) + '%')
export const secs = (n?: number) =>
  n == null ? '—' : n < 0.1 ? Math.round(n * 1000) + ' ms' : n.toFixed(2) + 's'
export const usd = (n?: number) => (n == null ? '—' : '$' + n.toFixed(n && n < 0.0001 ? 6 : 4))
export const date = (d: string) =>
  new Date(d).toLocaleString('en-GB', {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  })
export const shortDoc = (d: Doc) => d.name.replace(' • ', ' ')
export async function api<T>(url: string, data?: unknown): Promise<T> {
  const form = data instanceof FormData
  const response = await fetch(
    '/api/' + url,
    data === undefined
      ? {}
      : {
          method: 'POST',
          headers: form ? { 'X-Lab': '1' } : { 'X-Lab': '1', 'Content-Type': 'application/json' },
          body: form ? data : JSON.stringify(data),
        },
  )
  if (!response.ok) {
    const body = await response.json().catch(() => ({}))
    throw new Error(
      typeof body.detail === 'string' ? body.detail : 'Request failed (' + response.status + ')',
    )
  }
  return response.json()
}
export const go = (page: string, id = '') => {
  location.hash = page + (id ? '/' + id : '')
}
export const uniquePages = (hits?: { page: number }[]) => [...new Set(hits?.map((h) => h.page) || [])]
