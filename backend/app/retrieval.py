"""Two retrieval strategies with the same PDF rows, context limit and provenance."""

import io
import math
import re
from collections import Counter
from functools import lru_cache
from threading import RLock
from time import perf_counter

import numpy as np

from . import ai
from .library import LAB, document_info, pages, write_atomic
from .tree import navigate, page_hint, section, tree, tree_file

_index_lock = RLock()
_OVERLAP = 0.15


def page_text(rows):
    return "\n".join(row["text"] for row in rows)


@lru_cache(maxsize=32)
def chunks(doc, size):
    """Split at line boundaries within a physical page, with up to 15% overlap."""
    result = []
    for p, rows in enumerate(pages(doc), 1):
        costs = [ai.tokens(row["text"]) + 1 for row in rows]
        first = 0
        while first < len(rows):
            last, total = first, 0
            while last < len(rows) and (last == first or total + costs[last] <= size):
                total += costs[last]
                last += 1
            result.append({"page": p, "start": first, "end": last})
            if last == len(rows):
                break
            overlap, next_start = 0, last
            while next_start > first + 1 and overlap + costs[next_start - 1] <= size * _OVERLAP:
                next_start -= 1
                overlap += costs[next_start]
            first = next_start
    return result


def rows_for(doc, hit):
    return pages(doc)[hit["page"] - 1][hit["start"] : hit["end"]]


def collection(doc, size, usage, status):
    folder = LAB / "vectors" / f"{ai.EMBED}-v1-{document_info(doc)['digest'][:32]}-{size}"
    arrays = []
    cached = True
    with _index_lock:
        items = chunks(doc, size)
        for offset in range(0, len(items), 64):
            path = folder / f"{offset}.npy"
            if not path.exists():
                cached = False
                status(f"Embedding passages · {offset} / {len(items)}")
                texts = [page_text(rows_for(doc, item)) for item in items[offset : offset + 64]]
                vectors = np.array(ai.embed(texts, usage), dtype=np.float32)
                buffer = io.BytesIO()
                np.save(buffer, vectors, allow_pickle=False)
                write_atomic(path, buffer.getvalue())
            arrays.append(np.load(path, allow_pickle=False))
    matrix = np.vstack(arrays)
    if len(matrix) != len(items):
        raise ValueError("Vector index size mismatch")
    return matrix / np.maximum(np.linalg.norm(matrix, axis=1, keepdims=True), 1e-12), cached


@lru_cache(maxsize=1)
def chroma_client(path):
    # Import only for live Chroma runs. The lab supplies all embeddings explicitly.
    import chromadb
    from chromadb.config import Settings

    return chromadb.PersistentClient(path=str(path), settings=Settings(anonymized_telemetry=False))


def chroma_collection(doc, size, usage, status):
    """Reuse the exact-search embedding cache, even when resuming an interrupted build."""
    name = f"{ai.EMBED}-v1-{document_info(doc)['digest']}-{size}"
    items = chunks(doc, size)
    with _index_lock:
        client = chroma_client(LAB / "chroma")
        index = client.get_or_create_collection(
            name=name,
            embedding_function=None,
            configuration={"hnsw": {"space": "cosine", "ef_search": 128}},
        )
        if index.count() == len(items):
            return index, True

        matrix, _ = collection(doc, size, usage, status)
        batch_size = min(512, client.get_max_batch_size())
        for start in range(0, len(items), batch_size):
            status(f"Indexing passages in ChromaDB · {start} / {len(items)}")
            end = min(start + batch_size, len(items))
            index.upsert(
                ids=[str(i) for i in range(start, end)],
                embeddings=matrix[start:end],
                metadatas=items[start:end],
            )
        if index.count() != len(items):
            raise ValueError("ChromaDB passage count mismatch")
        return index, False


def vector_search(doc, index, cfg, question, usage):
    items = chunks(doc, cfg.chunk)
    query = np.array(ai.embed([question], usage)[0], dtype=np.float32)
    if cfg.vector_store == "chroma":
        results = index.query(
            query_embeddings=[query.tolist()],
            n_results=min(cfg.top_k, len(items)),
            include=["metadatas", "distances"],
        )
        return [
            dict(**hit, score=round(1 - distance, 4))
            for hit, distance in zip(results["metadatas"][0], results["distances"][0], strict=True)
        ]

    scores = index @ (query / max(np.linalg.norm(query), 1e-12))
    return [
        dict(**items[i], score=round(float(scores[i]), 4))
        for i in np.argsort(-scores, kind="stable")[: cfg.top_k]
    ]


# The no-key preview is a separate, deliberately simple baseline. Never mix with live runs.
STOP = {
    "the",
    "what",
    "is",
    "was",
    "how",
    "were",
    "did",
    "do",
    "will",
    "would",
    "an",
    "of",
    "that",
    "details",
    "for",
    "am",
    "in",
    "its",
    "by",
    "and",
    "as",
    "or",
    "from",
    "are",
    "with",
    "to",
    "at",
    "on",
    "using",
    "answer",
    "company",
    "question",
    "statement",
    "fy",
    "please",
}


def terms(text):
    return Counter(
        w for w in re.findall(r"[a-z]+|\d+", text.lower()) if len(w) > 1 and w not in STOP
    )


def tfidf(question, texts, k):
    query = terms(question)
    docs = [terms(t) for t in texts]
    frequency = Counter(word for d in docs for word in d)

    def vector(words):
        return {
            word: (1 + math.log(count)) * (1 + math.log((1 + len(docs)) / (1 + frequency[word])))
            for word, count in words.items()
        }

    def norm(v):
        return math.sqrt(sum(x * x for x in v.values())) or 1

    q = vector(query)
    scores = []
    for i, d in enumerate(docs):
        v = vector(d)
        score = sum(x * v.get(t, 0) for t, x in q.items()) / (norm(q) * norm(v))
        if score > 0:
            scores.append((i, round(score, 4)))
    return sorted(scores, key=lambda x: -x[1])[:k]


def preview(doc, method, cfg, question):
    if method == "vector":
        choices = chunks(doc, cfg.chunk)
        texts = [page_text(rows_for(doc, c)) for c in choices]
        return [dict(**choices[i], score=score) for i, score in tfidf(question, texts, cfg.top_k)]
    nodes = tree(doc)["nodes"]
    labels = [section(nodes, i) + " " + page_hint(rows) for i, rows in enumerate(pages(doc), 1)]
    return [i + 1 for i, _ in tfidf(question, labels, cfg.top_k)]


def prepare(doc, method, cfg, status):
    usage = ai.Usage()
    start = perf_counter()
    if method == "pageindex":
        status("Reading PageIndex tree" if tree_file(doc).exists() else "Building PageIndex tree")
        cached = tree_file(doc).exists()
        index = tree(doc)
    elif cfg.mode == "live":
        status("Loading vector index")
        build = chroma_collection if cfg.vector_store == "chroma" else collection
        index, cached = build(doc, cfg.chunk, usage, status)
    else:
        status("Preparing local passages")
        index, cached = chunks(doc, cfg.chunk), False
    stats = dict(seconds=perf_counter() - start, cached=cached, **usage.as_dict())
    if method == "vector" and cfg.mode == "live":
        stats.update(
            vector_store=cfg.vector_store,
            embedding_model=ai.EMBED,
            passages=len(chunks(doc, cfg.chunk)),
            chunk_tokens=cfg.chunk,
            max_overlap_tokens=int(cfg.chunk * _OVERLAP),
        )
    return index, stats


def retrieve(doc, method, cfg, index, question, usage):
    if cfg.mode == "preview":
        hits = preview(doc, method, cfg, question)
    elif method == "pageindex":
        hits = navigate(doc, question, cfg, usage)
    else:
        hits = vector_search(doc, index, cfg, question, usage)
    if method == "pageindex":
        hits = [
            {
                "page": p,
                "start": 0,
                "end": len(pages(doc)[p - 1]),
                "path": section(index["nodes"], p),
            }
            for p in hits
        ]
    return hits


def pack(doc, hits, budget):
    """Track every ranked hit, but only allow citations to lines actually sent."""
    context, sources = "", []
    for h in hits:
        lines = [r["text"] for r in rows_for(doc, h)]
        header = f"\nSource {len(sources) + 1}, PDF page {h['page']}\n"

        def render(count, header=header, lines=lines):
            return header + "\n".join(f"{i}. {line}" for i, line in enumerate(lines[:count], 1))

        count = len(lines)
        if ai.tokens(context + render(count)) > budget:
            low, high = 0, count
            while low < high:
                mid = (low + high + 1) // 2
                if ai.tokens(context + render(mid)) <= budget:
                    low = mid
                else:
                    high = mid - 1
            count = low
        if count:
            context += render(count)
            sources.append({**h, "end": h["start"] + count, "lines": lines[:count]})
        if count < len(lines):
            break
    return context, sources


def extract(question, sources):
    """Return verbatim passages for offline exploration, without synthesising an answer."""
    excerpts = []
    for number, source in enumerate(sources, 1):
        lines = source["lines"]
        match = tfidf(question, lines, 1)
        if not match:
            continue
        i = match[0][0]
        end = min(i + 2, len(lines))
        text = " ".join(lines[i:end])
        if not any(text in excerpt for excerpt in excerpts):
            excerpts.append(f"“{text}” [{number}:{i + 1}-{end}]")
        if len(excerpts) == 2:
            break
    return "\n\n".join(excerpts) or "No matching passage in the retrieved text."
