# RAG Benchmark Lab

Ask the same question about a PDF using PageIndex and vector retrieval. Compare answers, click a page citation to see the highlighted lines in the report, and inspect exactly what each method sent to the answering model.

![A live 3M comparison with two correct answers citing different pages](screenshots/comparison.png)

The screenshot uses a public [FinanceBench](https://github.com/patronus-ai/financebench) question from Patronus AI under [CC BY-NC 4.0](https://creativecommons.org/licenses/by-nc/4.0/). It shows a single run. Timings, prices and answers can vary.

## Start on Windows

Use Python 3.12 and Node 22.12 or newer. From the project root in PowerShell, run

```powershell
.\start.ps1
```

Open [the lab](http://127.0.0.1:8050). The launcher checks the Python environment, downloads the starter reports and tokenizer files, builds the frontend and runs FastAPI on loopback. The first use of a report builds its PageIndex tree locally. A long report can take several minutes. Later runs reuse cached indexes.

- To enable live runs, set either `API_KEY_OPENAI` or `OPENAI_API_KEY` in `backend/.env` and restart. Use [the example file](backend/.env.example) on a fresh checkout. The browser never needs the key.
- With no key, **Local preview** ranks section headings and passages with TF-IDF and displays extracts. Use this to learn the interface and test page mapping offline after setup. These results are kept separate from live experiments.
- **Live mode** sends document text and the question to OpenAI. Embedding the report on first use, selecting pages, generating answers and grading them can incur charges. Use public or approved documents. Changing the passage size creates another embedding cache.
- Use `.\start.ps1 -SkipSetup` after setup to serve the existing build, or `.\start.ps1 -Port 8060` to change the port. Stop with Ctrl+C. Use one backend worker per workspace.

## First experiment

1. Open **Benchmarks**, select **FinanceBench**, choose the **3M 2018 10-K** report, and use the arrow beside the capital expenditure question to load it into **Compare**. Press Enter. You can reopen a saved comparison from the sidebar without making another model call.
2. Click the page number inside each answer. The report lists the same 2018 spending on [page 46](https://investors.3m.com/financials/sec-filings/content/0001558370-19-000470/0001558370-19-000470.pdf#page=46) and [page 60](https://investors.3m.com/financials/sec-filings/content/0001558370-19-000470/0001558370-19-000470.pdf#page=60). FinanceBench labels only page 60. A system can give the correct figure, cite support and still score zero on annotated page recall.
3. Expand **Retrieval details**. Inspect the selected section paths and ranked vector passages. Compare the full set of hits, the numbered lines that fit in context and the lines actually cited. **Documents** shows the entire tree and the overlapping passages.
4. Open **Reference answer & evaluation**. If an answer looks wrong, **Retry with reference pages** supplies the annotated pages to the same answering model with the saved evidence limit. This reruns generation and, if enabled, grading. The model never receives the reference answer during generation. A correct retry suggests a retrieval or context-selection issue.
5. For a small controlled experiment, select the same practice questions twice. Change only the passage size between runs. Open **Analytics**, choose each batch and compare answer quality, recall, latency and query cost. Filter the outcome list to investigate disagreements. Reserve the test report for evaluating the settings you chose.

## Run a paired benchmark

[Lab 60](datasets/lab_questions_v1.jsonl) adds ten original questions per starter PDF. Open [Benchmarks](http://127.0.0.1:8050/#benchmarks) and select **Lab 60**. Download all questions and the answer key as [CSV](http://127.0.0.1:8050/api/datasets/lab_questions_v1.csv) or [JSONL](http://127.0.0.1:8050/api/datasets/lab_questions_v1.jsonl) while the lab is running. Both files include the test answers. Keep them out of the retrieval index and prompts.

| Question type | Practice | Test | Example task |
| --- | ---: | ---: | --- |
| Lookup | 10 | 2 | Find the number of 3M facilities and states |
| Reasoning | 10 | 2 | Explain the opposite effects of two adjustments to PepsiCo operating profit |
| Calculation | 10 | 2 | Combine the two AMD acquisition amortization expenses |
| Multi-page | 10 | 2 | Compare Ulta's annual earnings per share with the midpoint of its next-year outlook |
| Unanswerable | 10 | 2 | Ask for actual sales where Ulta only provided an outlook |

1. **Start small.** Filter Practice to one report and run its ten questions. Local preview checks the PDF links and grading inputs with TF-IDF. Switch to Live with grading for the actual comparison. Live calls incur charges.
2. **Control the inputs.** Use the same question, report, answer model, instructions and context budget for both methods. Start with the defaults of six results, 600-token vector passages and a 4,800-token evidence limit. Six pages and six passages can contain very different amounts of text. Inspect actual context tokens and evidence coverage after truncation. Track indexing time and cost separately from queries.
3. **Choose settings on Practice.** Evaluate the same 50 questions for each configuration. Vary one setting at a time. Decide which accuracy, latency and cost trade-offs you will accept before opening Test. If repeating a batch, compare the same question across runs and summarize variation before averaging across questions.
4. **Freeze the settings and run Test.** All ten Lab 60 test cases use the Boeing report. Keep Boeing out of tuning, including the seven FinanceBench questions. In **Analytics**, select a single batch and compare supported accuracy by question type. Compare safe abstention separately. Use the paired counts and inspect the questions where only one method got the answer right. Two test examples per type are enough for a demonstration. Use more held-out companies before drawing broader conclusions.
5. **Check the grader.** Inspect disagreements and a sample of agreements against the source, ideally with the method names hidden during review. A missed annotation can coexist with a well-supported answer. If the answer is wrong, try **Retry with reference pages** and check whether the needed lines fit. This diagnostic is separate from the two measured answers.

## What is being compared

Both methods start with the question and one known document. Each runs in a separate worker. They use the same PDF rows, answer instructions, model, maximum evidence tokens and citation format. A navigation call is part of PageIndex query time and cost. The first index build and independent grading calls are timed or priced separately.

| Step | PageIndex | Vector RAG |
| --- | --- | --- |
| Index | [PageIndex Flash](https://github.com/VectifyAI/PageIndex) extracts the local layout tree with generated summaries and expansion disabled | Page-bounded passages with up to 15% overlap are embedded with text-embedding-3-small |
| Retrieve | The selected model ranks physical pages from the tree and short page openings in one structured call | NumPy calculates exact cosine similarity between the embedded query and every passage |
| Context | Ranked pages | Ranked passages |
| Generate | Independent streamed model response | Independent streamed model response |

This measures the VectifyAI PageIndex Flash tree with the lab's own single-call page selector. The vendor's full chat agent, cross-document discovery, scanned PDFs, OCR, chart interpretation, hybrid retrieval and rerankers are outside this first experiment.

### How to read the metrics

- **Supported accuracy** is the primary score for answerable questions. A pass requires a correct answer, grounded claims, citations for every factual claim and 100% citation precision. An uncited answer fails this check even if its number is right. **Answer accuracy** checks correctness alone. The outcome filters use correctness, including appropriate abstentions on unanswerable cases.
- **Correct abstention** measures how often the model explains that the evidence is insufficient and avoids guessing on unanswerable questions. **False refusal** measures how often it declines an answerable question. A model that refuses every question would score 100% on both rates. Lower false refusal is better.
- **Evidence coverage** averages the fraction of annotated line ranges fully supplied per question. Multiple passages can jointly cover one range. **All evidence supplied** is the percentage of questions for which all annotated ranges reached the answer model. Both use Lab 60 answerable questions only.
- **Page recall** is the fraction of distinct annotated pages found. The same calculation is repeated for pages included in context and pages cited. The orange diamond marks a reference page. Purple, blue and green mark retrieval by PageIndex, vector search and both.
- **Correctness**, **grounding**, **abstention** and **citation support** come from a separate GPT-5.4 mini call. The grader sees the question, reference answer, answerability, evidence, output and validated citation spans. It can share biases with the generator. **Citation precision** averages the fraction of recognized citation tags supporting their claims per answer, counting invalid line references as unsupported. This metric needs citations on both sides. A missing grade is excluded from paired quality scores. Check **Pipeline failure rate** and the number of pairs alongside every quality result.
- **Median and p95 answer time** show typical and slower responses. With ten questions the reported p95 is the slowest response. Compare query cost and latency at similar levels of supported accuracy.
- **Analytics** groups comparable settings and reports the number of completed pairs for each metric. Each run counts once, including repeats. Custom questions have no reference grades. Filter to a specific batch for a reproducible question set. Time is measured after index preparation through answer completion. Cost uses standard uncached input and output rates, including query embeddings and model navigation. Indexing and grading costs appear separately under retrieval details. These estimates can differ from invoices.
- The [model rate table](backend/app/ai.py) uses the published rates for [GPT-5.4 mini](https://developers.openai.com/api/docs/models/gpt-5.4-mini), [GPT-5.4 nano](https://developers.openai.com/api/docs/models/gpt-5.4-nano), [GPT-5.4](https://developers.openai.com/api/docs/models/gpt-5.4) and [text-embedding-3-small](https://developers.openai.com/api/docs/models/text-embedding-3-small). Update the constants when pricing changes.

## Data and storage

The starter library has **88 questions across six PDFs**. Lab 60 supplies 48 answerable questions and 12 controls where the requested fact appears absent. These are local teaching annotations and deserve human review before publication. Each record includes a stable ID, document ID, split, category, question, answerability, answer, justification and evidence. Pages count from the first PDF page. Line numbers use the lab's extracted rows, starting at one and including both endpoints. Each evidence range includes a short text anchor for automated checks against the PDF. An empty evidence list means page recall is undefined.

The Ulta PDF named `ULTABEAUTY_2023Q4_EARNINGS` was published in March 2023 and covers fiscal 2022. Lab 60 follows the report's fiscal labels. The original FinanceBench wording and file IDs are preserved so you can examine any discrepancies.

The downloader uses a [pinned FinanceBench revision](https://github.com/patronus-ai/financebench/tree/cc39aeb4afdf33909ee1412188bf89035950c2eb). The [dataset card](https://huggingface.co/datasets/PatronusAI/financebench) lists CC BY-NC 4.0. The sample contains 21 practice questions across 3M, AMD, PepsiCo and Ulta Beauty, plus seven test questions about Boeing. This split and the simplified categories are local teaching choices. Multi-page questions take priority, with other labels derived from question reasoning or assigned manually for unlabeled starter questions. The split is small and the test report represents one company. Avoid generalizing from it.

The ignored `.lab/` directory holds local PDFs, parsed rows, tokenizer files, trees, embedding arrays and `runs.sqlite3`. The app stores questions, answers, supplied passages and votes in that database. **Export metrics** downloads a JSON summary that includes question text. User uploads must have selectable text, fit within 30 MB and have at most 500 pages. The viewer highlights the location of extracted rows. Multi-column layouts and tables can produce imperfect row alignment.

To fetch the PDFs for all 150 public cases, run `.\.venv\Scripts\python.exe -m app.library --full` from `backend`. To prebuild just the six starter trees locally, run `.\.venv\Scripts\python.exe -X utf8 -m app.tree` in the same folder. Neither command starts a paid benchmark.

## Read the code

| File | What to follow |
| --- | --- |
| [library.py](backend/app/library.py) | Downloading, one-based PDF page numbers and normalized highlight rectangles |
| [tree.py](backend/app/tree.py) | Layout extraction, tree flattening and page selection |
| [retrieval.py](backend/app/retrieval.py) | Passage boundaries, vector caching, ranking and context truncation |
| [engine.py](backend/app/engine.py) | Running the comparison and measuring each phase |
| [evaluation.py](backend/app/evaluation.py) | Checking source line references, calculating recall and grading |
| [Compare.tsx](frontend/src/Compare.tsx) | Inspectable answers, page map and review |
| [Experiments.tsx](frontend/src/Experiments.tsx) | Batch selection, paired metrics and outcome filters |

## Development and verification

Run the following from the root after setup. The browser workflow starts a separate key-free backend on port 8051 and uses temporary history. It expects the starter dataset, a built frontend and Playwright Chromium.

```powershell
.\start.ps1 -SetupOnly
Push-Location backend
.\.venv\Scripts\python.exe -m pytest -q
Pop-Location
Push-Location frontend
npx playwright install chromium
npm run test:e2e
Pop-Location
```

For hot reload, leave the backend on port 8050 and run `npm run dev` from `frontend`. Vite proxies API requests to FastAPI. The interface uses the [Inter typeface](frontend/public/fonts/Inter-LICENSE.txt).
