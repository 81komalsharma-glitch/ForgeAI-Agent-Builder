# ForgeAI User Guide

This guide explains how to operate **ForgeAI – The Agent That Builds Agents** from initial brief submission to final reporting and interactive chat.

---

## 1. Prerequisites
- The ForgeAI server is running (`npm run dev` on [http://localhost:3000](http://localhost:3000)).
- `GEMINI_API_KEY` is configured in `.env` (or AI Studio Secrets) so the server can run Gemini interview, requirements, agent builder, evaluation, judge, optimizer, and chat steps. *(Note: Local document upload/extraction, dashboard browsing, and JSON/PDF report viewing work even without making new AI calls.)*

---

## 2. Navigation Overview
The left sidebar provides eight workflow views, and the top bar shows the currently selected project and lets you switch projects at any time:
1. **Dashboard** — View all projects, cross-project metrics (documents, baseline vs. latest scores, optimization iterations, reports, chats), and project detail modal.
2. **Create Agent** — Submit an initial brief, upload knowledge documents, and complete the AI clarification interview.
3. **Requirements** — Review the 10-part specification and Groundability Guard report, edit fields if needed, and approve requirements.
4. **Agent Builder** — Generate, edit, validate, and save versioned agent definitions and select tools.
5. **Evaluation** — Generate `>= 20` grounded test cases, validate the dataset, run sequential evaluations, and inspect AI Judge + deterministic results.
6. **Optimizer** — Classify failed tests, inspect/approve surgical configuration patches, and rerun on the locked dataset (up to 3 iterations).
7. **Report** — Generate an honest multi-section project report and download JSON or A4 PDF exports.
8. **Chat** — Load any saved or optimized agent version and test multi-turn conversations with citations and tool inspection.

---

## 3. Step-by-Step Workflow

### Step 1: Create a Project & Upload Knowledge Documents
1. Open **Create Agent** from the sidebar.
2. Fill in:
   - **Agent Name** (2–120 characters)
   - **Domain** (e.g., `Human Resources`, `Maritime Procurement`, `Customer Support`)
   - **Target Audience**
   - **Desired Response Tone**
   - **Project Purpose / Brief** (minimum 20 characters)
3. Drag and drop or select reference files:
   - **Allowed formats:** `.pdf`, `.txt`, `.csv`
   - **Limits:** Maximum **10 files per project**, maximum **10 MB per file**.
4. Submit to create the project. You can also add or remove documents later on the project's document panel, and click any uploaded file to inspect its extracted text or CSV column/row preview.

### Step 2: Complete the Intake Clarification Interview
1. Click **Start Intake Interview**. ForgeAI analyzes your brief and extracted documents and asks between **0 and 5** targeted clarification questions.
2. Enter concise answers for each question, or click **Skip** if a detail is intentionally undecided.
3. Once all questions are answered or skipped, the interview status changes to `completed` (or `skipped` if 0 questions were needed).

### Step 3: Review Requirements & Groundability Guard
1. Navigate to **Requirements** and click **Generate Requirements & Groundability**.
2. Inspect the 10-part structured specification and the **Groundability Guard** panel:
   - `Supported`: Directly backed by matched uploaded document(s).
   - `Partially Supported`: Relevant content exists, but gaps or ambiguities remain (with `saferAlternative` guidance).
   - `Unsupported`: No supporting evidence exists in uploaded files.
3. Optionally edit scope, must-answer topics, must-refuse topics, tone, or assumptions.
   - *Note:* Saving edits automatically clears prior approval (`approved: false`) so you review changes before approving.
4. Click **Approve Requirements** to unlock Agent Builder.

### Step 4: Build, Validate, and Save the Agent Definition
1. Navigate to **Agent Builder** and click **Generate Agent Definition**.
2. Review the four declarative sections:
   - **System Prompt:** Role, objective, scope, document instructions, answering rules, must-answer/must-refuse boundaries, missing-info handling, citation rules, and tone.
   - **Knowledge Configuration:** Supported types (`pdf`, `txt`, `csv`), chunk size (`100–4000`), overlap (`< chunkSize`), retrieval method, `topK` (`1–20`), `similarityThreshold` (`0.0–1.0`), and rationale.
   - **Tool Registry:** Toggle built-in tools (`calculator`, `current_datetime`, `csv_lookup`, `wikipedia_summary`). *`csv_lookup` can only be selected when at least one parsed CSV document exists in the project.*
   - **Output Contract:** Response structure, format, citation syntax, refusal format, and error-handling rules.
3. Use section-level regeneration or JSON editing if adjustments are needed, click **Validate**, and then click **Save Agent** to create an immutable version (`v1`, `v2`, ...).

### Step 5: Generate & Validate the Evaluation Dataset
1. Open **Evaluation** and click **Generate Evaluation Dataset**. ForgeAI extracts verified facts from your uploaded documents and generates **22 test cases** (`>= 20` required) across `answerable`, `out_of_scope`, and `edge_case`.
2. Review or edit individual test cases, or click **Regenerate Case** on any weak or duplicate item.
3. Run **Validate** (plus optional **AI Semantic Audit**) to verify:
   - At least 20 test cases exist.
   - Zero duplicate IDs or near-duplicate questions (`Jaccard >= 0.78`).
   - Answerable cases map to real parsed project documents with verified lexical/snippet overlap.
4. Click **Save Dataset** to lock in a validated evaluation version.

### Step 6: Execute Evaluation Runs
1. Click **Start Evaluation Run** against your saved agent version and saved evaluation dataset.
2. ForgeAI executes each test case sequentially—retrieving document chunks, invoking any selected tools, applying deterministic refusal/fact/citation checks, and running the Gemini AI Judge.
3. If an individual step encounters a transient API error, you can retry that test case or explicitly skip it; skipped and errored items remain flagged honestly in the scorecard.
4. Inspect per-case retrieved chunks, tools used, deterministic notes, and judge explanations in the results panel, or export the full run JSON.

### Step 7: Run the Critic-Optimizer (Up to 3 Iterations)
1. Open **Optimizer** and start an optimization run from a completed evaluation run.
2. Click **Analyze Failures** for Iteration 1:
   - Failed tests are classified as `retrieval_miss`, `prompt_defect`, `hallucination`, `wrong_refusal`, or `uncertain`.
   - Targeted fixes are proposed strictly within allowed prompt, knowledge, and output-contract fields.
3. Explicitly **Approve** or **Reject** each proposed change, then click **Apply & Rerun**.
   - ForgeAI saves a new agent version (preserving the baseline version intact) and reruns the **exact same baseline evaluation dataset**.
4. Click **Finalize Iteration** to view exact score deltas (`overall`, `grounding`, `correctness`, `refusalQuality`).
5. Continue up to **3 iterations maximum**. The loop automatically stops early if all tests pass, if no meaningful fix is found, if all fixes are rejected, or if the overall score fails to improve.

### Step 8: Generate & Export the Honest Project Report
1. Open **Report** and click **Generate Report**.
2. Inspect Sections A–H (Project Overview, Requirements & Groundability, Agent Definition, Methodology, Baseline Evaluation, Optimization History, Final Results & Comparison, Limitations & Future Improvements).
3. Any uncompleted stage is clearly labeled `Not Available`.
4. Download the validated **JSON Report** or **A4 PDF Report** using the export buttons.

### Step 9: Chat with Any Saved Agent Version
1. Open **Chat** (`Agent Chat`).
2. Select the project and pick any saved version (baseline, manually edited, or optimized) from the **Agent Version** dropdown.
3. Click **Inspect Agent Config** at any time to confirm the loaded system prompt, retrieval settings, enabled tools, and project documents.
4. Ask domain questions, out-of-scope questions, or calculation/CSV lookup queries. Expand **Retrieved Sources** or **Tools Used** beneath assistant messages to audit grounding and tool execution.
