import csv
import io
import mimetypes
from contextlib import asynccontextmanager
from typing import Literal

from fastapi import FastAPI, HTTPException, UploadFile
from fastapi.responses import FileResponse, Response
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field
from starlette.middleware.trustedhost import TrustedHostMiddleware

from . import ai, jobs, store
from .library import LAB_QUESTIONS, ROOT, lab_cases, library, pages, pdf_path, upload
from .retrieval import chunks, page_text, rows_for
from .tree import tree, tree_file


@asynccontextmanager
async def lifespan(app):
    store.initialize()
    yield


app = FastAPI(title="RAG Benchmark Lab", lifespan=lifespan)
app.add_middleware(TrustedHostMiddleware, allowed_hosts=["127.0.0.1", "localhost", "testserver"])


@app.middleware("http")
async def local_writes(request, call_next):
    # Browsers cannot issue cross-origin API writes with this header without a CORS preflight.
    if request.method == "POST" and request.headers.get("x-lab") != "1":
        from fastapi.responses import JSONResponse

        return JSONResponse({"detail": "Missing X-Lab header."}, status_code=403)
    return await call_next(request)


def check_config(cfg):
    if cfg.mode == "live" and not ai.configured():
        raise HTTPException(
            400, "Configure an OpenAI API key in backend/.env or select local preview."
        )


def find_doc(doc):
    if doc not in library()[0]:
        raise HTTPException(404, "Unknown document.")
    return doc


def find_run(key):
    run = store.get(key)
    if not run:
        raise HTTPException(404, "Comparison not found.")
    return run


@app.get("/api/catalog")
def catalog():
    docs, cases = library()
    return {
        "configured": ai.configured(),
        "docs": [dict(**d, indexed=tree_file(d["id"]).exists()) for d in docs.values()],
        "cases": [
            {k: q[k] for k in ("id", "doc", "question", "category", "split", "dataset")}
            for q in cases.values()
        ],
    }


@app.get("/api/datasets/lab_questions_v1.jsonl")
def lab_jsonl():
    return FileResponse(
        LAB_QUESTIONS, media_type="application/x-ndjson", filename=LAB_QUESTIONS.name
    )


@app.get("/api/datasets/lab_questions_v1.csv")
def lab_csv():
    output = io.StringIO(newline="")
    columns = [
        "id",
        "doc",
        "split",
        "category",
        "question",
        "answerable",
        "answer",
        "justification",
    ]
    writer = csv.writer(output)
    writer.writerow([*columns, "pdf_pages_and_lines"])
    for q in lab_cases():
        spans = " | ".join(
            f"p. {e['page']} lines {e['first_line']}-{e['last_line']}" for e in q["evidence"]
        )
        writer.writerow([*(q[k] for k in columns), spans])
    return Response(
        output.getvalue().encode("utf-8-sig"),
        media_type="text/csv",
        headers={"Content-Disposition": 'attachment; filename="lab_questions_v1.csv"'},
    )


@app.get("/api/cases/{key}")
def reference(key: str):
    q = library()[1].get(key)
    if not q:
        raise HTTPException(404, "Question not found.")
    return q


@app.post("/api/documents")
def add_pdf(file: UploadFile):
    data = file.file.read(30 * 1024 * 1024 + 1)
    if len(data) > 30 * 1024 * 1024:
        raise HTTPException(413, "Maximum PDF size is 30 MB.")
    try:
        return {"id": upload(data, file.filename or "Document.pdf")}
    except ValueError as exc:
        raise HTTPException(422, str(exc)) from exc


@app.get("/api/documents/{doc}/pdf")
def pdf_file(doc: str):
    return FileResponse(pdf_path(find_doc(doc)), media_type="application/pdf")


@app.get("/api/documents/{doc}/pages/{page}")
def lines(doc: str, page: int):
    rows = pages(find_doc(doc))
    if not 1 <= page <= len(rows):
        raise HTTPException(404, "Page out of bounds.")
    return rows[page - 1]


@app.get("/api/documents/{doc}/index")
def inspect_index(doc: str, size: int = 600):
    if size not in (300, 600, 900):
        raise HTTPException(400, "Invalid chunk size.")
    doc = find_doc(doc)
    return dict(
        **tree(doc),
        passages=[dict(**c, text=page_text(rows_for(doc, c))) for c in chunks(doc, size)],
    )


class Request(BaseModel):
    doc: str
    question: str = Field(min_length=1, max_length=3000)
    config: ai.Config


@app.post("/api/runs")
def ask(payload: Request):
    check_config(payload.config)
    doc = find_doc(payload.doc)
    question = payload.question.strip()
    if not question:
        raise HTTPException(422, "Enter a question.")
    case = next(
        (q for q in library()[1].values() if q["doc"] == doc and q["question"] == question), None
    )
    run = jobs.create(doc, question, payload.config, case)
    jobs.pool.submit(jobs.execute, run, case)
    return {"id": run["id"]}


@app.get("/api/runs")
def runs(batch: str | None = None):
    return store.history(batch=batch)


@app.get("/api/runs/{key}")
def read_run(key: str):
    return find_run(key)


class Vote(BaseModel):
    vote: Literal["pageindex", "vector", "tie", "neither"] | None


@app.post("/api/runs/{key}/vote")
def vote(key: str, payload: Vote):
    with store.LOCK:
        run = find_run(key)
        if not run["done"]:
            raise HTTPException(409, "Wait for the comparison to finish.")
        run["vote"] = payload.vote
        store.save(run)
    return run


@app.post("/api/runs/{key}/reference")
def replay(key: str):
    with store.LOCK:
        run = find_run(key)
        if not run["done"] or not run["case_id"]:
            raise HTTPException(409, "Choose a finished benchmark run.")
        case = reference(run["case_id"])
        if not case["evidence"]:
            raise HTTPException(409, "This question has no reference pages to replay.")
        check_config(ai.Config(**run["config"]))
        run["done"] = False
        run["results"]["reference"] = {"status": "Queued"}
        store.save(run)
    jobs.pool.submit(jobs.execute, run, case, True)
    return {"id": key}


class Batch(BaseModel):
    cases: list[str] = Field(min_length=1, max_length=150)
    config: ai.Config


@app.post("/api/batches")
def launch(payload: Batch):
    check_config(payload.config)
    cases = library()[1]
    if not all(key in cases for key in payload.cases):
        raise HTTPException(404, "One of these questions is unavailable.")
    return {"id": jobs.submit([cases[key] for key in dict.fromkeys(payload.cases)], payload.config)}


@app.get("/api/batches")
def batches():
    return store.history("batches")


@app.post("/api/batches/{key}/cancel")
def cancel(key: str):
    event = jobs.cancels.get(key)
    if event:
        event.set()
    return {"id": key}


dist = ROOT / "frontend" / "dist"
if dist.is_dir():
    # Windows registry may associate .mjs with plain text, blocking the PDF worker.
    mimetypes.add_type("text/javascript", ".mjs")
    app.mount("/", StaticFiles(directory=dist, html=True), name="frontend")
