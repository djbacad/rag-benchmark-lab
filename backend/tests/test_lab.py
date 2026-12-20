from threading import Event
from time import monotonic, sleep

import numpy as np
import pymupdf as pdf
import pytest
from fastapi.testclient import TestClient

from app import ai, engine, evaluation, jobs, library, retrieval, store, tree
from app.main import app


def test_page_row_and_citation_coordinates():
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
    result = retrieval.vector_search("doc", index, ai.Config(), "query", ai.Usage())
    assert result[0]["page"] == 2 and result[1]["score"] == 0.8
    assert calls == [["alpha", "beta"], ["query"]]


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
    if not catalog["cases"]:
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
