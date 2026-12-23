"""Run one experiment at a time, with two parallel retrievers and resumable cached indexes."""

from concurrent.futures import ThreadPoolExecutor
from threading import Event

from . import ai, engine, store

pool = ThreadPoolExecutor(max_workers=1, thread_name_prefix="lab")
cancels: dict[str, Event] = {}


def create(doc, question, cfg, case=None, batch=None):
    record = {
        "id": store.new_id(),
        "created": store.now(),
        "doc": doc,
        "question": question,
        "config": cfg.model_dump(),
        "case_id": case["id"] if case else None,
        "dataset": case["dataset"] if case else "Custom",
        "split": case["split"] if case else None,
        "answerable": case["answerable"] if case else None,
        "category": case["category"] if case else "Custom",
        "batch": batch,
        "results": {key: {"status": "Queued"} for key in engine.METHODS},
        "done": False,
    }
    store.save(record)
    return record


def execute(run, case, reference=False):
    key = run["id"]
    cfg = ai.Config(**run["config"])
    with store.LOCK:
        store.active[key] = run

    def update(method, data):
        with store.LOCK:
            run["results"][method].update(data)

    try:
        if reference:
            engine.arm(
                run["doc"],
                run["question"],
                cfg,
                "reference",
                case,
                lambda **data: update("reference", data),
            )
        else:
            engine.compare(run, cfg, case, update)
    except Exception as exc:  # noqa: BLE001 - persist the failure for the polling client
        run["error"] = engine.report_error(exc)
    finally:
        with store.LOCK:
            run["done"] = True
            store.save(run)
            del store.active[key]


def submit(cases, cfg):
    batch = {
        "id": store.new_id(),
        "created": store.now(),
        "config": cfg.model_dump(),
        "total": len(cases),
        "runs": [],
        "done": False,
        "failed": 0,
        "cases": [c["id"] for c in cases],
    }
    event = Event()
    cancels[batch["id"]] = event
    store.save(batch, "batches")
    pool.submit(process, batch, cases, cfg, event)
    return batch["id"]


def process(batch, cases, cfg, event):
    try:
        for case in cases:
            if event.is_set():
                batch["cancelled"] = True
                break
            run = create(case["doc"], case["question"], cfg, case, batch["id"])
            batch["current"] = run["id"]
            store.save(batch, "batches")
            execute(run, case)
            batch["runs"].append(run["id"])
            batch["current"] = None
            if run.get("error") or any(r.get("error") for r in run["results"].values()):
                batch["failed"] += 1
            if batch["failed"] >= 2 and batch["failed"] == len(batch["runs"]):
                batch["error"] = (
                    "The first two comparisons failed. Check the run details before retrying."
                )
                break
    except Exception as exc:  # noqa: BLE001 - finish a failed batch with a readable status
        batch["error"] = engine.report_error(exc)
    finally:
        batch["done"] = True
        store.save(batch, "batches")
        cancels.pop(batch["id"], None)
