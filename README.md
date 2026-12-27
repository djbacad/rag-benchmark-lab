# RAG Benchmark Lab

Demo comparing [PageIndex](https://github.com/VectifyAI/PageIndex) and vector RAG on financial reports. Ask both the same question and click the citations to see where each answer came from.

![PageIndex cites page 60 and vector RAG cites page 46 for 3M’s 2018 capital spending.](screenshots/comparison.png)

Both answers are right. 3M reports the same $1,577 million in capital spending on pages 46 and 60. [FinanceBench](https://github.com/patronus-ai/financebench) only lists page 60.

Both methods read the same PDF and use the same answer prompt, model and evidence limit (4,800 tokens by default).

- **PageIndex** uses PageIndex Flash to build the section tree locally. A [custom selector](backend/app/tree.py) sees the outline and page openings in one model call and selects up to six pages. This tests that specific retrieval strategy. [Mafin 2.5](https://github.com/VectifyAI/Mafin2.5-FinanceBench) is a separate system with its own evaluation.
- **[Vector RAG](backend/app/retrieval.py)** keeps whole lines on a single page, targeting 600 tokens with up to 90 tokens of overlap by default. The same OpenAI key embeds passages and questions with **text-embedding-3-small**. The six closest passages are ranked by cosine similarity. The answer model sees only the evidence that fits the limit.
- **Comparison settings → Vector search** selects local ChromaDB (HNSW, approximate) or NumPy (exact). Both reuse the passage embeddings in **.lab/vectors**. ChromaDB persists vectors with page and line offsets in **.lab/chroma**, keyed by PDF digest, model, chunking version and passage size. Switching indexes reuses existing vectors. Changing passage size requires new embeddings. Older runs used NumPy and stay separate in Analytics.

Answer accuracy counts answers the model grader accepts against the reference. Page recall measures the fraction of annotated pages retrieved, even if a different page also supports the answer. Query costs include retrieval and answer generation. The lab records indexing and grading costs separately.

## Recorded comparison

I ran **Benchmarks → FinanceBench → All** on the six starter reports with the default settings. This combines the practice and test questions. For this comparison, GPT-5.4 mini selected pages, generated answers and graded each answer in separate calls. The reference answer was available only to the grader.

| Metric across 28 questions | ChromaDB vector search | PageIndex Flash + page selector |
| --- | ---: | ---: |
| Answers accepted by the grader | 14/28 | 20/28 |
| Mean reference page recall | 53.6% | 56.5% |
| Mean tokens per query | 3,698 | 13,780 |
| Mean query time | 2.34 s | 4.23 s |
| Mean estimated query cost | $0.0040 | $0.0127 |

The ChromaDB results matched the exact NumPy top six in order on all 28 questions using the same query vectors. The grader accepted both answers on 12 questions, only PageIndex on eight, only vector search on two, and neither on six. On FinanceBench question 01328 both answers reported zero, but the grader scored them differently. These are automated grades on a small sample. Review the answers and citations before drawing conclusions.

To see the same scope in Analytics, open the batch under **Benchmark runs → Results** and use **FinanceBench · Practice + Test** with **Answer accuracy**. Separate split views remain available.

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
