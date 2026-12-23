"""Run both independent arms. Never pass an annotated answer into retrieval or generation."""

import logging
from concurrent.futures import ThreadPoolExecutor
from time import perf_counter
from traceback import extract_tb

from . import ai, evaluation, retrieval
from .library import pages

METHODS = ("pageindex", "vector")
logger = logging.getLogger(__name__)


def report_error(exc):
    # Avoid logging API responses or local variables.
    trace = extract_tb(exc.__traceback__)
    logger.error("%s: %s", type(exc).__name__, " > ".join(f"{e.name}:{e.lineno}" for e in trace))
    return ai.safe_error(exc)


def arm(doc, question, cfg, method, case, publish):
    usage = ai.Usage()
    step = "Preparing index"

    def status(value):
        nonlocal step
        step = value
        publish(status=value)

    try:
        if method == "reference":
            index_stats = None
        else:
            index, index_stats = retrieval.prepare(doc, method, cfg, status)
        publish(index=index_stats)
        start = perf_counter()
        if method == "reference":
            hits = [
                {"page": p, "start": 0, "end": len(pages(doc)[p - 1])}
                for p in dict.fromkeys(e["page"] for e in case["evidence"])
            ]
        else:
            status("Navigating sections" if method == "pageindex" else "Ranking passages")
            hits = retrieval.retrieve(doc, method, cfg, index, question, usage)
        context, sources = retrieval.pack(doc, hits, cfg.budget)
        retrieval_time = perf_counter() - start
        retrieval_usage = usage.as_dict()
        publish(
            hits=hits,
            sources=sources,
            retrieval_s=retrieval_time,
            context_tokens=ai.tokens(context),
            retrieval_usage=retrieval_usage,
        )
        if not sources:
            answer = "No supporting passage was retrieved."
        elif cfg.mode == "preview":
            answer = retrieval.extract(question, sources)
        else:
            status("Writing answer")
            answer = ai.generate(cfg.model, question, context, usage, lambda s: publish(answer=s))
        elapsed = perf_counter() - start
        cited = evaluation.citations(answer, sources)
        metrics = {}
        if case:
            metrics["evidence_recall"] = evaluation.evidence_recall(case["evidence"], sources)
            for name, items in (
                ("recall", hits),
                ("context_recall", sources),
                ("cited_recall", cited),
            ):
                metrics[name] = evaluation.page_recall(case["evidence"], items)
        publish(answer=answer, citations=cited, seconds=elapsed, usage=usage.as_dict(), **metrics)
        if cfg.grade and case and cfg.mode == "live":
            status("Checking answer")
            try:
                publish(grade=evaluation.judge(case, answer, context, cited, ai.Usage()))
            except Exception as exc:  # noqa: BLE001 - preserve answers even if the judge fails
                publish(grade_error=report_error(exc))
        publish(status="Complete", done=True)
    except Exception as exc:  # noqa: BLE001 - isolate the two providers at the worker boundary
        publish(
            status="Failed", done=True, error=f"{step}. {report_error(exc)}", usage=usage.as_dict()
        )


def compare(run, cfg, case, update):
    pages(run["doc"])
    with ThreadPoolExecutor(max_workers=2) as pool:
        futures = [
            pool.submit(
                arm,
                run["doc"],
                run["question"],
                cfg,
                method,
                case,
                lambda key=method, **data: update(key, data),
            )
            for method in METHODS
        ]
        for future in futures:
            future.result()
