# Protocol Analyst

Ask questions about clinical trial protocols and get answers backed by exact quotes, on your own hardware. The model, database and API run on a network with no route to the internet.

In this field a believable wrong answer is worse than a crash. So every claim must carry a quote that really exists in the document, numbers come from tested code instead of the language model, and the system refuses when it can't back an answer.

![The answer "112 subjects are planned for Part B" on the left, with the exact sentence highlighted on the real PDF page on the right](docs/screenshot.png)

## What you can do

- **Ask** a question and see each claim beside the actual PDF page, with the quote highlighted. If it refuses, you can see which passages it searched.
- **Brief** a protocol with one click: eight standard questions (design, goal, endpoint, patients, eligibility, treatment, stopping, follow-up), each line cited, ready to print. A line with no supported answer stays empty.
- **See what changed** between two versions of a protocol, word by word, with changed numbers flagged. This is a plain text comparison, so no model can invent a change.
- **Search** for exact words across every protocol with Ctrl+K. It works even while the model is loading.
- **Compare** up to six questions across every protocol in one table, open the source behind any cell, and export to CSV.
- **Add protocols** by dropping in a PDF. A 69-page file was searchable in about 13 seconds. Files stay on the machine.
- **Calculate** sample sizes from a form, with two-stage designs shown as the decisions a trial team would make.
- **Review** findings before they join the record, with a reason for each rejection and an export of approved findings.
- **Audit** every question, decision and document change, and export the full log.

### A brief for each protocol

![A brief with cited answers on the left and the highlighted source page on the right](docs/brief.png)

### What changed between two versions

The newer version here is a test copy, edited for this example.

![Two versions side by side, with 50 patients struck through and 64 patients added](docs/changes.png)

### Search every protocol

![Search results for "durable response", with the matching words highlighted and page numbers on the right](docs/search.png)

### Compare protocols

![A table with four protocols as rows and three questions as columns, each cell showing an answer and its page number](docs/compare.png)

### Home

![The question box, example questions, recent questions with their answers, and the list of protocols](docs/home.png)

## How it works

1. **Route.** A local model (Qwen3-4B on vLLM) picks a tool: search the protocols, or run a sample-size calculation.
2. **Search.** Postgres full-text search and pgvector each return 50 passages. Rank fusion merges them and a cross-encoder picks the best 6.
3. **Draft.** The model writes claims, each with a passage number and an exact quote. The output is constrained to a JSON schema.
4. **Check.** Code confirms the quote is in the passage and contains the claim's numbers. A second model call compares what the quote is about with what the claim says.
5. **Answer or refuse.** Failed claims are removed and listed. If none survive, it refuses.

Findings need a named person's approval. Questions, answers, uploads and decisions go into a hash-chained log, so later edits are detectable.

Version comparison doesn't use the model. It splits both PDFs into sections and sentences, matches sections by heading or by shared text, and ignores line breaks and renumbering. Files that share under a quarter of their sentences are reported as different protocols instead of compared.

The calculator covers Simon two-stage designs and single-arm survival trials. It rejects any input the user didn't type.

## Results

Hardware: laptop RTX 4070 (8 GB), 16 GB RAM. Full outputs, including every wrong answer, are in [`eval/results`](eval/results).

### Questions the system had never seen

20 questions written from the PDFs, frozen with a checksum, and run once. Nothing was changed afterwards.

| Measure | Score |
|---|---|
| Expected answer found | 11/14 |
| Refused when it should | 4/5 |
| Calculation exact | 1/1 |

One of the three misses is an error in my answer key: the system gave the main cohort's control rate (20%), while the key held a different cohort's (30%). The official score is left unchanged.

### Development questions, before and after fixes

The fixes were made while looking at these 30 questions, so the "after" column is optimistic.

| Measure | Before | After |
|---|---|---|
| Expected answer found | 20/24 | 23/24 |
| Fully right on manual reading (no wrong extra claim) | about 17/24 | 21/24 |
| Refused when it should | 2/3 | 3/3 |
| Calculations exact | 3/3 | 3/3 |
| Median seconds, 3 questions at once | 9.8 | 11.0 |

### Which search method works

Right passage in the top 3 / top 6, out of 24 development questions, within one protocol:

| Method | Top 3 | Top 6 |
|---|---|---|
| Keyword | 11 | 14 |
| Vector | 14 | 17 |
| Hybrid | 14 | 19 |
| **Hybrid + reranking** | **22** | **24** |

These use the corrected answer key. With the original key, searching all ten protocols at once went from 12 to 21 of 24 in the top 6, mainly by using a trial ID in the question as a filter.

## What went wrong, and what I learned

- **Real quotes, wrong claims.** The first version checked only that quotes existed. Three "correct" answers also carried a false claim, such as a scan schedule presented as survival follow-up.
- **The first fix did nothing.** Asking the model "is this supported?" scored the same as accepting everything. Making it write down what the quote and question are each about, before a verdict, caught 4 of 7 known bad claims in a 31-claim test, without rejecting a good one.
- **My answer key was wrong too.** One protocol says "the primary objective of this study is…" about a *different* study, and I used it as the answer. Original and corrected keys are both kept.
- **Lost comparison signs.** 21 "≥" and "≤" signs were stored as unreadable symbols in the PDFs. They're now decoded.
- **Memory.** Reranking 50 passages for three users at once froze Docker on a 16 GB machine. Small batches and container limits fixed it.

## Known limits

- The support check still misses wrong claims. On the unseen set it accepted a sentence about how a hazard ratio *would be* calculated as an answer about the final result. A person should read the highlighted quote.
- 50 questions is a small test. One question moves a score by several points.
- The comparison table uses the same checks but hasn't been scored separately. In one run of 30 cells, 25 were answered and 5 refused, and at least one answer (ECOG for NCT02155647, visible above) gives a definition instead of the limit.
- The brief uses the same checks and hasn't been scored either. In trial runs a line was sometimes empty although the protocol has the answer, or gave a definition instead of the limit.
- Version comparison was tested on an edited copy of one protocol, where it found all five edits, not on two real published versions. Edits to layout or tables can show up as extra changes, and figures aren't compared.
- Scanned PDFs are refused, because there is no text recognition.
- Tested only on ten oncology protocols, in English. Complex tables are read as plain text and can lose their structure.
- No user accounts: reviewer names are typed, not verified. Add authentication before any real use.
- The audit log detects edits to existing entries, but not removal of the newest ones or a full rewrite by someone with database access.
- Not for clinical decisions.

## Run it

Needs Docker with NVIDIA GPU support, 8 GB of GPU memory, 16 GB of RAM and about 45 GB of free disk space (the vLLM image alone takes about 35 GB).

```
python fetch.py
docker compose up -d --build
```

Open http://localhost:8090. The first start takes several minutes while the protocols are indexed and the model loads.

```
docker compose exec api python -m pytest -q tests
docker compose exec api python /eval/run_eval.py retrieval
docker compose exec api python /eval/run_eval.py answers
docker compose exec api python /eval/run_eval.py answers questions_new.json
```

### Check the isolation

```
docker compose exec api python -c "import socket; socket.create_connection(('1.1.1.1', 443), 3)"
```

This should fail. The same test failed from the model, API and database containers, and succeeded from an identical container on a normal network. The web container is the exception: it needs a normal network so your browser can reach it, and is published on localhost only.

## Sources and licences

Protocols are public documents from ClinicalTrials.gov, downloaded by `fetch.py` and not included here. Models: Qwen3-4B-AWQ and ms-marco-MiniLM-L6-v2 (Apache 2.0), bge-small-en-v1.5 (MIT). The interface bundles the Atkinson Hyperlegible Next font (OFL 1.1) and Lucide icons (ISC), so it loads nothing from the internet. PyMuPDF is AGPL-licensed, which matters if you build a closed-source product on this.

The interface was designed in Claude Design. Built with AI coding assistance (Claude Code).
