# ForgeAI Demo Video Script (Target: ~6 Minutes)

This script is written for a **3–8 minute** live walkthrough of **ForgeAI – The Agent That Builds Agents**. It uses a straightforward, student-builder tone and highlights only real, implemented capabilities and synthetic demonstration data.

**Before recording:**
- Run `npm run dev` and open `http://localhost:3000`.
- Ensure `GEMINI_API_KEY` is configured in `.env`.
- Keep the synthetic files in `demo-docs/` ready if demonstrating a fresh upload (`hr-leave-policy.txt`, `hr-attendance-wfh-policy.txt`, `hr-benefits-reimbursement-policy.txt`, or `spare-parts-inventory.csv`, `procurement-procedure.txt`, `spare-parts-specifications.txt`).

---

## 1. Introduction to ForgeAI (`0:00 – 0:30`)
- **On Screen:** ForgeAI **Dashboard** showing saved projects and pipeline metrics.
- **Narration:**
  > "Hi everyone, this is ForgeAI — a full-stack application I built to treat AI agent creation like a structured engineering workflow rather than guesswork. Instead of jumping straight into a single prompt box, ForgeAI takes a user brief and reference documents through clarification, groundability checking, declarative configuration, automated evaluation, targeted optimization, honest reporting, and interactive chat."

## 2. Problem Statement (`0:30 – 1:00`)
- **On Screen:** Stay on **Dashboard** or briefly gesture across the sidebar stages (`Create Agent` -> `Requirements` -> `Agent Builder` -> `Evaluation` -> `Optimizer` -> `Report` -> `Chat`).
- **Narration:**
  > "When people build document-based AI assistants, three common problems happen: requirements don't match what's actually in the uploaded files, agents hallucinate answers instead of refusing out-of-scope questions, and prompt tweaks happen without any baseline test suite or regression tracking. ForgeAI solves that by gating every stage and making evidence and scores visible."

## 3. Dashboard and Project Creation (`1:00 – 1:35`)
- **On Screen:** Click **Create Agent** in the sidebar. Show the form fields (Agent Name, Domain, Target Audience, Desired Response Tone, Project Brief) or switch to the existing *HR Policy Assistant* project.
- **Narration:**
  > "We start on the Create Agent page. Here you enter the agent's name, domain, target audience, response tone, and a plain-language brief. For demonstration, all company documents I'm using are fictional synthetic datasets—such as Northbridge Logistics for an HR Policy Assistant, and Harborline Maritime for a Ship-Spares Procurement Assistant."

## 4. Upload Knowledge Documents (`1:35 – 2:10`)
- **On Screen:** Drag/select the `.txt` / `.csv` files (mentioning `.pdf`, `.txt`, `.csv` support, max 10 files, max 10 MB each). Click an uploaded file to show the extracted text / CSV table preview.
- **Narration:**
  > "Next, we upload knowledge documents—ForgeAI validates PDF, TXT, and CSV files on both the frontend and backend. On the server, `pdfjs-dist` extracts PDF text page by page, TXT files are validated as UTF-8, and CSV files preserve column headers and structured rows. You can click any uploaded file right here to inspect what the parser actually extracted."

## 5. Intake Interview and Requirements (`2:10 – 3:05`)
- **On Screen:** Show the AI **Intake Interview** (up to 5 questions, with Answer / Skip controls), then switch to **Requirements** to show the 10-part specification and the **Groundability Guard** panel.
- **Narration:**
  > "Once the brief is submitted, Gemini acts as an Intake Interviewer and asks at most five clarification questions—skipping anything already stated in the brief, and letting you skip questions if needed. From those answers and the actual uploaded text, ForgeAI generates a 10-part specification and runs the Groundability Guard. Every capability is labeled Supported, Partially Supported, or Unsupported with exact matched filenames. Notice that editing any requirement resets approval—you have to explicitly approve requirements before Agent Builder unlocks."

## 6. Agent Generation (`3:05 – 3:45`)
- **On Screen:** Open **Agent Builder**. Scroll briefly through **System Prompt**, **Knowledge Configuration**, **Tool Registry** (`calculator`, `current_datetime`, `csv_lookup`, `wikipedia_summary`), and **Output Contract**. Show **Validate** and **Save Agent**.
- **Narration:**
  > "In Agent Builder, Gemini converts the approved requirements into a versioned declarative JSON definition. It includes structured answering and refusal rules, retrieval settings like chunk size and top-K, an output contract, and a Tool Registry—for instance, `csv_lookup` is only allowed when the project actually has a parsed CSV file. The backend also checks for contradictions between must-answer and must-refuse topics before saving a version."

## 7. Evaluation Dataset Generation (`3:45 – 4:15`)
- **On Screen:** Open **Evaluation**, showing generated test cases grouped across `answerable`, `out_of_scope`, and `edge_case` (minimum 20 test cases) plus the dataset validation banner.
- **Narration:**
  > "Next, the Evaluation Generator analyzes the documents and builds at least 20 test cases across answerable questions, out-of-scope refusals, and tricky edge cases. The validator blocks datasets under 20 cases, flags near-duplicate questions, and verifies that answerable test facts actually exist in the cited project document."

## 8. Evaluation Results (`4:15 – 4:50`)
- **On Screen:** Show an evaluation run scorecard (`Grounding 40%`, `Correctness 40%`, `Refusal Quality 20%`) and expand one test case to show retrieved chunks, deterministic checks, and AI Judge explanations.
- **Narration:**
  > "When we run the evaluation, each question runs sequentially through the agent's real retrieval and tool pipeline, and then an independent Gemini Judge plus deterministic checks score Grounding, Correctness, and Refusal Quality. Deterministic safeguards cap scores automatically if the agent misses an expected refusal or leaves out key facts, and any execution errors or skipped tests are counted separately instead of being hidden."

## 9. Critic-Optimizer (`4:50 – 5:20`)
- **On Screen:** Open **Optimizer**. Point to failure classifications (`retrieval_miss`, `prompt_defect`, `hallucination`, `wrong_refusal`, `uncertain`), Approve/Reject toggles, version increment, and the max-3-iteration limit.
- **Narration:**
  > "If any tests fail, Critic-Optimizer diagnoses each failure and proposes targeted configuration fixes within an allowlisted set of prompt, retrieval, and output-contract fields. You inspect and approve or reject each fix before ForgeAI creates a new agent version and reruns the exact same baseline dataset. Optimization is strictly capped at three iterations and stops early if all tests pass or if scores don't improve."

## 10. Final Report (`5:20 – 5:45`)
- **On Screen:** Open **Report**. Scroll briefly through Baseline vs. Final comparison, Limitations & Future Improvements, and point to **Download JSON** and **Download PDF**.
- **Narration:**
  > "The Report module pulls all project artifacts together—overview, groundability, baseline vs. final deltas, optimization history, and remaining failures. Any incomplete stage is honestly marked Not Available rather than invented, and you can export the full report as JSON or a formatted A4 PDF."

## 11. Generic Chat Runner (`5:45 – 6:15`)
- **On Screen:** Open **Chat**. Select the saved agent and version from the dropdowns, click **Inspect Agent Config**, ask one grounded question and one out-of-scope question, and expand **Retrieved Sources** / **Tools Used**.
- **Narration:**
  > "Finally, the Generic Agent Chat Runner dynamically loads any saved or optimized agent version from any project without hardcoding domain logic. When I ask a question, we can expand the retrieved chunks and executed tool traces underneath the reply to verify citations—and verify that out-of-scope requests are refused cleanly."

## 12. Closing Summary (`6:15 – 6:30`)
- **On Screen:** Return to **Dashboard** showing project overview.
- **Narration:**
  > "To wrap up, ForgeAI combines grounded requirements checking, versioned declarative agent definitions, hybrid deterministic-plus-LLM evaluation, bounded optimization, and honest reporting in one end-to-end workspace. Thanks for watching!"
