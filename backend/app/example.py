"""Optional single paid smoke test using only a public 3M report."""

from . import ai, jobs, store
from .library import library


def main():
    if not ai.configured():
        raise SystemExit("Set OPENAI_API_KEY or API_KEY_OPENAI in backend/.env first.")
    store.initialize()
    case = library()[1]["financebench_id_03029"]
    run = jobs.create(case["doc"], case["question"], ai.Config(), case)
    jobs.execute(run, case)
    print("Saved", run["id"])
    if run.get("error"):
        raise SystemExit(run["error"])
    for name, result in run["results"].items():
        print(
            name,
            result.get("status"),
            result.get("error"),
            result.get("grade_error"),
            result.get("usage"),
            result.get("recall"),
            result.get("grade"),
        )
        print(result.get("answer", ""))
    if any(r.get("error") or r.get("grade_error") for r in run["results"].values()):
        raise SystemExit(1)


if __name__ == "__main__":
    main()
