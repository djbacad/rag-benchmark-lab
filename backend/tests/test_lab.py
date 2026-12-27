import csv
import io
import json
from collections import Counter
from threading import Event
from time import monotonic, sleep

import numpy as np
import pytest
from fastapi.testclient import TestClient

from app import ai, engine, evaluation, jobs, library, retrieval, store, tree
from app.main import app


def test_page_row_and_citation_coordinates():
    import pymupdf as pdf

    with pdf.open() as doc:
        page = doc.new_page()
        page.insert_text((60, 120), "Sales")
        page.insert_text((260, 120), "123")
        page.insert_text((60, 150), "Expenses")
        rows = library.page_lines(page)
    assert rows[0]["text"] == "Sales | 123"
    assert 0 < rows[0]["box"][0] < rows[0]["box"][2] < 1
    sources = [{"page": 5, "start": 10, "lines": [r["text"] for r in rows]}]
    cites = evaluation.citations("Sales [1:1] [1:1-2] [1:2-1] [2:1] [1:0] [1:3] [1]", sources)
    assert [c["quote"] for c in cites] == ["Sales | 123", "Sales | 123 Expenses"]
    assert cites[1]["start"] == 10 and cites[1]["end"] == 12


def test_page_recall_is_not_citation_correctness():
    assert evaluation.page_recall([{"page": 60}], [{"page": 46}]) == 0
    assert evaluation.page_recall([{"page": 5}, {"page": 6}], [{"page": 5}] * 2) == 0.5
    assert evaluation.page_recall([], []) is None


def test_evidence_requires_full_lines_in_context():
    evidence = [
        {"page": 2, "first_line": 3, "last_line": 6},
        {"page": 5, "first_line": 1, "last_line": 1},
    ]
    sources = [{"page": 2, "start": 2, "end": 4}, {"page": 5, "start": 1, "end": 6}]
    assert evaluation.page_recall(evidence, sources) == 1
    assert evaluation.evidence_recall(evidence, sources) == 0
    sources.append({"page": 2, "start": 4, "end": 6})
    assert evaluation.evidence_recall(evidence, sources * 2) == 0.5
    sources.append({"page": 5, "start": 0, "end": 1})
    assert evaluation.evidence_recall(evidence, sources) == 1
    assert evaluation.evidence_recall([], sources) is None
    assert evaluation.evidence_recall([{"page": 2}], sources) is None


@pytest.mark.parametrize(
    "answerable,abstained,reply,correct,supported",
    [
        (True, False, "75 [1:1]", True, True),
        (True, False, "75 [1:1] [4:7]", True, False),
        (True, False, "75", True, False),
        (True, True, "Insufficient evidence.", False, False),
        (False, True, "Insufficient evidence.", True, None),
        (False, False, "75 [1:1]", False, None),
    ],
)
def test_judging_rules(monkeypatch, answerable, abstained, reply, correct, supported):
    case = {"question": "How many?", "answer": "test", "answerable": answerable}
    sources = [{"page": 12, "start": 16, "lines": ["75 facilities"]}]
    cited = evaluation.citations(reply, sources)

    def fake_grader(model, prompt, data, schema, usage):
        assert json.loads(data)["answerable"] is answerable
        constraints = schema.model_json_schema()["properties"]["supported"]
        assert constraints["minItems"] == constraints["maxItems"] == len(cited)
        return schema(
            correct=True,
            grounded=True,
            fully_cited=True,
            abstained=abstained,
            supported=[True] * len(cited),
            explanation="Test grade.",
        )

    monkeypatch.setattr(ai, "structured", fake_grader)
    grade = evaluation.judge(case, reply, "75 facilities", cited, ai.Usage())
    assert grade["correct"] is correct
    assert grade["supported_correct"] is supported
    if "4:7" in reply:
        assert grade["citation_precision"] == 0.5


def test_lab_questions_balanced_and_unique():
    questions = list(library.lab_cases())
    types = ("Lookup", "Reasoning", "Calculation", "Multi-page", "Unanswerable")
    assert len(questions) == len({q["id"] for q in questions}) == 60
    assert Counter((q["doc"], q["category"]) for q in questions) == {
        (doc, kind): 2 for doc in library.STARTER for kind in types
    }
    prompts = {q["question"].casefold() for q in questions}
    assert len(prompts) == 60
    assert prompts.isdisjoint(q["question"].casefold() for q in library.finance_cases())
    for q in questions:
        assert q["split"] == ("Test" if q["doc"] in library.TEST else "Practice")
        assert q["answer"] and q["justification"]
        assert q["answerable"] == bool(q["evidence"]) == (q["category"] != "Unanswerable")
        assert (len({e["page"] for e in q["evidence"]}) > 1) == (q["category"] == "Multi-page")


@pytest.mark.parametrize("doc", library.STARTER)
def test_lab_answer_key_matches_freshly_extracted_pdf(doc):
    import pymupdf as pdf

    path = library.pdf_path(doc)
    if not path.is_file():
        pytest.skip("Download the starter reports with python -m app.library")
    with pdf.open(path) as book:
        for q in library.lab_cases():
            if q["doc"] != doc:
                continue
            for e in q["evidence"]:
                assert 1 <= e["page"] <= len(book), q["id"]
                rows = library.page_lines(book[e["page"] - 1])
                assert 1 <= e["first_line"] <= e["last_line"] <= len(rows), q["id"]
                supplied = rows[e["first_line"] - 1 : e["last_line"]]
                assert e["anchor"] and e["anchor"] in " ".join(r["text"] for r in supplied), q["id"]


def test_structure_preserves_nested_labels():
    outline = [
        {
            "title": "Part",
            "start_index": 1,
            "end_index": 4,
            "nodes": [{"title": "Note", "start_index": 2, "end_index": 3}],
        }
    ]
    nodes = list(tree.flatten(outline))
    assert tree.section(nodes, 2) == "Part › Note"
    assert tree.section(nodes, 4) == "Part"


def test_vector_ranking_and_persistent_cache(monkeypatch, tmp_path):
    monkeypatch.setattr(retrieval, "LAB", tmp_path)
    monkeypatch.setattr(retrieval, "document_info", lambda d: {"digest": "abc"})
    monkeypatch.setattr(retrieval, "pages", lambda d: [[{"text": "alpha"}], [{"text": "beta"}]])
    retrieval.chunks.cache_clear()
    calls = []

    def embed(texts, usage):
        calls.append(texts)
        return [[30, 40] if text == "alpha" else [0, 2] for text in texts]

    monkeypatch.setattr(ai, "embed", embed)
    index, cached = retrieval.collection("doc", 600, ai.Usage(), lambda s: None)
    assert not cached and np.allclose(index[0], [0.6, 0.8])
    assert retrieval.collection("doc", 600, ai.Usage(), lambda s: None)[1]
    cfg = ai.Config(vector_store="numpy")
    result = retrieval.vector_search("doc", index, cfg, "query", ai.Usage())
    assert result[0]["page"] == 2 and result[1]["score"] == 0.8
    assert calls == [["alpha", "beta"], ["query"]]


def test_chroma_reuses_embeddings_and_preserves_citations(monkeypatch, tmp_path):
    monkeypatch.setattr(retrieval, "LAB", tmp_path)
    monkeypatch.setattr(retrieval, "document_info", lambda doc: {"digest": doc})
    monkeypatch.setattr(retrieval, "pages", lambda doc: [[{"text": "a"}], [{"text": "b"}]])
    retrieval.chunks.cache_clear()
    calls = []

    def embed(texts, usage):
        calls.append(texts)
        return [[3, 4] if text == "a" else [0, 1] for text in texts]

    monkeypatch.setattr(ai, "embed", embed)
    cfg = ai.Config()
    exact = ai.Config(vector_store="numpy")
    assert cfg.vector_store == "chroma"

    def prepare(config):
        return retrieval.prepare("test-doc", "vector", config, lambda s: None)

    def close():
        retrieval.chroma_client(tmp_path / "chroma").close()
        retrieval.chroma_client.cache_clear()

    try:
        matrix, _ = prepare(exact)
        idx, stats = prepare(cfg)
        assert not stats["cached"] and stats["embedding_model"] == ai.EMBED
        assert stats["passages"] == 2 and stats["max_overlap_tokens"] == 90
        assert calls == [["a", "b"]]
        close()
        idx, stats = prepare(cfg)
        assert stats["cached"] and idx.count() == 2
        hits = retrieval.retrieve("test-doc", "vector", cfg, idx, "query", ai.Usage())
        assert hits == retrieval.vector_search("test-doc", matrix, exact, "query", ai.Usage())
        assert hits[0]["page"] == 2 and hits[1]["score"] == 0.8
        _, sources = retrieval.pack("test-doc", hits, cfg.budget)
        assert sources[0]["lines"] == ["b"] and sources[1]["lines"] == ["a"]
        other, _ = prepare(ai.Config(chunk=300))
        assert other.name != idx.name
        assert calls == [["a", "b"], ["query"], ["query"], ["a", "b"]]
    finally:
        close()
        retrieval.chunks.cache_clear()


def test_both_arms_have_fixed_budget_and_no_reference_leak(monkeypatch):
    cfg = ai.Config(budget=1000, grade=False)
    case = {"evidence": [{"page": 2}], "answer": "secret benchmark answer"}
    monkeypatch.setattr(engine, "pages", lambda d: [])
    monkeypatch.setattr(retrieval, "prepare", lambda *args: (None, None))
    monkeypatch.setattr(
        retrieval,
        "retrieve",
        lambda *args: [{"page": 1, "start": 0, "end": 50}, {"page": 2, "start": 0, "end": 50}],
    )
    monkeypatch.setattr(retrieval, "rows_for", lambda d, h: [{"text": "public text " * 25}] * 50)
    output = {key: {} for key in engine.METHODS}
    inputs = []

    def answer(model, question, context, usage, stream):
        inputs.append((model, question, context))
        return "Public [1:1]"

    monkeypatch.setattr(ai, "generate", answer)
    engine.compare(
        {"question": "test", "doc": "doc"}, cfg, case, lambda key, data: output[key].update(data)
    )
    assert len(inputs) == 2 and inputs[0] == inputs[1]
    assert "secret" not in repr(inputs)
    for result in output.values():
        assert result["status"] == "Complete"
        assert result["context_tokens"] <= 1000
        assert result["recall"] == 1 and result["context_recall"] == 0


@pytest.fixture
def client(tmp_path, monkeypatch):
    monkeypatch.setattr(store, "LAB", tmp_path)
    monkeypatch.setattr(ai, "configured", lambda: False)
    monkeypatch.setattr(ai, "client", lambda: pytest.fail("No network calls in tests"))
    with TestClient(app, headers={"X-Lab": "1"}) as http:
        yield http


def completed(client, path, key):
    deadline = monotonic() + 60
    while monotonic() < deadline:
        record = client.get(path).json()
        if isinstance(record, list):
            record = next(r for r in record if r["id"] == key)
        if record["done"]:
            assert not record.get("error")
            return record
        sleep(0.1)
    pytest.fail("Timed out waiting for job")


def test_api_blocks_unavailable_models_or_invalid_inputs(client):
    assert (
        client.post("/api/runs", json={"doc": "x", "question": "q", "config": {}}).status_code
        == 400
    )
    assert client.post("/api/documents", files={"file": ("bad.pdf", b"no")}).status_code == 422
    assert (
        client.post("/api/runs", json={"doc": "x", "question": "", "config": {}}).status_code == 422
    )
    assert client.get("/api/documents/bad/pdf").status_code == 404
    assert client.post("/api/runs", headers={"X-Lab": ""}, json={}).status_code == 403
    assert "key" not in client.get("/api/catalog").json()


def test_upload_stays_local(client, monkeypatch, tmp_path):
    import pymupdf as pdf

    monkeypatch.setattr(library, "DATA", tmp_path)
    with pdf.open() as book:
        book.new_page().insert_text((50, 60), "Test passage")
        data = book.tobytes()
    response = client.post("/api/documents", files={"file": ("../sample.pdf", data)})
    doc_id = response.json()["id"]
    assert doc_id.startswith("upload_")
    assert client.get("/api/documents/" + doc_id + "/pdf").content == data
    assert client.get("/api/documents/" + doc_id + "/pages/1").json()[0]["text"] == "Test passage"


def test_batch_cancel_before_first_question(monkeypatch, tmp_path):
    monkeypatch.setattr(store, "LAB", tmp_path)
    store.initialize()
    event = Event()
    event.set()
    record = {"id": "example", "created": store.now()}
    jobs.process(record, [{}], ai.Config(), event)
    assert store.get("example", "batches")["cancelled"]
    assert store.history() == []


def test_financebench_data_and_preview(client):
    catalog = client.get("/api/catalog").json()
    if not any(q["id"].endswith("03029") for q in catalog["cases"]):
        pytest.skip("Run python -m app.library to test FinanceBench")
    q = next(q for q in catalog["cases"] if q["id"].endswith("03029"))
    assert "answer" not in q
    assert client.get("/api/cases/" + q["id"]).json()["evidence"][0]["page"] == 60
    assert "1,577" in str(client.get("/api/documents/3M_2018_10K/pages/60").json())
    if not tree.tree_file(q["doc"]).exists():
        pytest.skip("Run python -m app.tree to prebuild PageIndex trees")
    key = client.post(
        "/api/batches", json={"cases": [q["id"]] * 2, "config": {"mode": "preview"}}
    ).json()["id"]
    batch = completed(client, "/api/batches", key)
    assert len(batch["runs"]) == 1 and batch["failed"] == 0
    path = "/api/runs/" + batch["runs"][0]
    run = client.get(path).json()
    assert all(r["citations"] and not r.get("grade") for r in run["results"].values())
    assert client.post(path + "/vote", json={"vote": "tie"}).json()["vote"] == "tie"
    assert client.post(path + "/reference").status_code == 200
    assert completed(client, path, run["id"])["results"]["reference"]["context_recall"] == 1
    assert client.get("/api/runs?batch=" + key).json()[0]["vote"] == "tie"


def test_lab_downloads(client):
    url = "/api/datasets/lab_questions_v1"
    raw = client.get(url + ".jsonl")
    assert raw.content == library.LAB_QUESTIONS.read_bytes()
    csv_file = client.get(url + ".csv")
    rows = list(csv.DictReader(io.StringIO(csv_file.content.decode("utf-8-sig"))))
    assert len(rows) == 60
    assert rows[0]["pdf_pages_and_lines"] == "p. 12 lines 17-17"
    assert [r["question"] for r in rows] == [q["question"] for q in library.lab_cases()]
    assert sum(not r["pdf_pages_and_lines"] for r in rows) == 12


def test_unanswerable_no_reference_replay(client):
    questions = client.get("/api/catalog").json()["cases"]
    q = next((q for q in questions if q["category"] == "Unanswerable"), None)
    if not q or not tree.tree_file(q["doc"]).exists():
        pytest.skip("Prebuild the starter trees to exercise the benchmark")
    assert q["dataset"] == "Lab 60" and "answer" not in q and "evidence" not in q
    payload = {"question": q["question"], "doc": q["doc"], "config": {"mode": "preview"}}
    key = client.post("/api/runs", json=payload).json()["id"]
    path = "/api/runs/" + key
    run = completed(client, path, key)
    assert run["case_id"] == q["id"] and run["answerable"] is False
    assert all(
        r["recall"] is None and r["evidence_recall"] is None for r in run["results"].values()
    )
    assert client.post(path + "/reference").status_code == 409
    assert client.get(path).json() == run
