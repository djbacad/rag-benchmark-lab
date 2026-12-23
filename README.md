# RAG Benchmark Lab

Demo comparing [PageIndex](https://github.com/VectifyAI/PageIndex) and vector RAG on financial reports. Ask both the same question and click the citations to see where each answer came from.

![PageIndex cites page 60 and vector RAG cites page 46 for 3M’s 2018 capital spending.](screenshots/comparison.png)

Both answers are right. 3M reports the same $1,577 million in capital spending on pages 46 and 60. [FinanceBench](https://github.com/patronus-ai/financebench) only lists page 60.

The [page selector](backend/app/tree.py) uses an LLM to pick pages from the tree built by PageIndex Flash. [Vector RAG](backend/app/retrieval.py) ranks passages using `text-embedding-3-small` and cosine similarity in NumPy. Both use the same answer model, prompt and context limit.

## Try the demo

- In **Benchmarks → FinanceBench**, select the 3M 2018 10-K and try the capital expenditure question.
- Switch to [Lab 60](datasets/lab_questions_v1.jsonl) and run the ten questions for one report. Two ask for information the report leaves out.
- Open **Analytics** to compare accuracy, citation support, response time and cost by question type.

## Run locally

Use Python 3.12 and Node.js 22.12 or newer on Windows. Run the launcher from the project root in PowerShell.

```powershell
.\start.ps1
```

Open [RAG Benchmark Lab](http://127.0.0.1:8050). Without an API key, **Local preview** uses TF-IDF to show matching excerpts.

For live comparisons, copy [backend/.env.example](backend/.env.example) to `backend/.env`, set `OPENAI_API_KEY` and restart. Live runs send your question and document text to OpenAI. [API charges apply](https://developers.openai.com/api/docs/pricing/).

The six sample PDFs and 28 FinanceBench questions come from [Patronus AI](https://github.com/patronus-ai/financebench) ([CC BY-NC 4.0](https://creativecommons.org/licenses/by-nc/4.0/)).
