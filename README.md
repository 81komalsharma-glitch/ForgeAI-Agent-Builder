# ForgeAI – The Agent That Builds Agents

ForgeAI is a full-stack web application that guides a builder from a natural-language project brief and uploaded reference documents through structured requirements engineering, groundability checking, declarative agent generation, automated evaluation, targeted failure optimization, transparent reporting, and interactive runtime chat.

---

## A. Project Introduction

### Problem Statement
Building reliable, domain-grounded AI assistants is difficult to do systematically. Ad-hoc prompt writing often leads to:
- Ambiguous requirements that promise capabilities unsupported by available reference documents.
- Hallucinated policy or inventory details when agents guess instead of refusing out-of-scope questions.
- Unmeasured prompt edits with no regression baseline or objective scorecard.
- Lack of auditability around which document snippets, tools, and system instructions produced an answer.

### Project Objectives
ForgeAI addresses these gaps by enforcing a structured, versioned, and transparent lifecycle:
1. Clarify ambiguous briefs through a bounded AI intake interview before generating specifications.
2. Verify every requested capability against actual uploaded documents via a **Groundability Guard**.
3. Convert approved requirements into a validated, versioned declarative JSON agent definition.
4. Automatically synthesize a balanced evaluation dataset (minimum 20 test cases) grounded in the project's documents.
5. Execute each test case against the agent and judge outputs with an AI Judge plus deterministic anti-bias checks.
6. Diagnose failures, apply human-approved surgical configuration patches in a **Critic-Optimizer** loop (strictly capped at 3 iterations), and track baseline-vs-final deltas on the exact same locked dataset.
7. Generate honest JSON and PDF project reports that surface missing stages, execution errors, and remaining failures without hiding regressions.
8. Run any saved agent version dynamically inside a generic multi-turn chat runner.

### Key Features
- Real PDF, TXT, and CSV document ingestion and text/table extraction.
- AI Intake Interviewer (up to 5 targeted clarification questions, skippable).
- Editable 10-part Structured Requirements Specification with approval gating and Groundability Guard.
- Declarative Agent Builder with contradiction checks and a built-in Tool Registry.
- Automatic Evaluation Dataset Generator (answerable, out-of-scope/refusal, and edge cases).
- Sequential Evaluation Runner and Hybrid Judge (AI Judge + deterministic fact/refusal/citation checks).
- Human-in-the-loop Critic-Optimizer (maximum 3 iterations).
- Honest Report Generator with downloadable JSON and A4 PDF exports.
- Generic Agent Chat Runner supporting any saved or optimized agent version.

### Technologies Used
- **Frontend:** React 19, TypeScript, Vite, Tailwind CSS v4, Lucide React, Motion
- **Backend:** Node.js, Express, Multer, `tsx`, `dotenv`
- **AI & Parsing:** `@google/genai` (server-side Gemini API integration), `pdfjs-dist`
- **Testing & Persistence:** `node:test` offline unit suite, local JSON and file storage under `data/`

---

## B. Core Features

1. **AI-Powered Intake Interviewer** (`server/requirements.ts`, `src/pages/CreateAgentPage.tsx`)
   - Collects agent name, domain, target audience, desired response tone, initial brief, and uploaded knowledge documents.
   - Uses Gemini to generate up to 5 necessary clarification questions avoiding already-provided details; users can answer or skip individual questions.

2. **Structured Requirements Generation** (`server/requirements.ts`, `src/pages/RequirementsPage.tsx`)
   - Produces a 10-part specification covering agent name, purpose, scope, target audience, tone/style, must-answer topics, must-refuse topics, available knowledge sources, out-of-scope topics, and missing information/assumptions.
   - Users can edit requirements directly; any edit resets approval until explicitly re-approved.

3. **Groundability Guard** (`server/requirements.ts`, `src/pages/RequirementsPage.tsx`)
   - Evaluates requested capabilities against the project's actual parsed documents and labels each item as `Supported`, `Partially Supported`, or `Unsupported`, listing matched filenames, gap explanations, and safer alternatives.
   - Server-side post-processing prevents `Supported` status when zero readable documents exist or no uploaded filename matches.

4. **Declarative Agent Generation** (`server/agentBuilder.ts`, `src/pages/AgentBuilderPage.tsx`)
   - Locked until requirements are approved.
   - Generates a versioned JSON `AgentDefinition` containing the System Prompt, Knowledge Configuration, Tool Registry selections, and Output Contract.
   - Supports per-section regeneration, manual JSON editing, backend contradiction validation, and immutable version saving.

5. **Knowledge Retrieval Configuration** (`server/agentBuilder.ts`, `server/agentRuntime.ts`)
   - Stores declarative retrieval parameters (`supportedDocumentTypes`, `chunkingStrategy`, `chunkSize`, `chunkOverlap`, `retrievalMethod`, `topK`, `similarityThreshold`, `sourceCitationRequirements`, `rationale`).
   - *Implementation note:* At evaluation and chat runtime, `server/agentRuntime.ts` uses an in-memory chunker and hybrid keyword/TF-IDF lexical scorer rather than an external vector database. This limitation is explicitly disclosed in `knowledgeConfig.implementationStatus` (`declarative_config_only`) and in generated project reports.

6. **Tool Registry** (`server/agentBuilder.ts`, `server/agentRuntime.ts`)
   - Provides four built-in tools with JSON input/output schemas and usage boundaries:
     - `calculator`: Safe recursive-descent arithmetic expression evaluator (`+`, `-`, `*`, `/`, `%`, parentheses).
     - `current_datetime`: Current date/time formatter supporting validated IANA time zones.
     - `csv_lookup`: Queries structured rows of uploaded CSV documents strictly belonging to the current project.
     - `wikipedia_summary`: Fetches a Wikipedia REST API summary for plain topic strings (external HTTPS lookup to `en.wikipedia.org`; URLs and path traversal characters are blocked).
   - Tools not explicitly selected (`selected: true`) in the saved agent definition are rejected at runtime.

7. **Automatic Evaluation Generation** (`server/evaluation.ts`, `src/pages/EvaluationPage.tsx`)
   - Requires approved requirements and a valid saved agent definition.
   - Generates at least 20 test cases across three categories (by default 9 `answerable`, 7 `out_of_scope`, and 6 `edge_case` = 22 test cases) with difficulty tags, expected key facts, source document citations, and supporting evidence.
   - Validates uniqueness, Jaccard near-duplicate prevention (`>= 0.78`), minimum count (`>= 20`), and source-document grounding overlap; supports single-case regeneration and optional Gemini semantic audit.

8. **AI Judge and Deterministic Checks** (`server/evaluationRunner.ts`, `src/components/evaluation/EvaluationResultsPanel.tsx`)
   - Sequentially runs each test case through `runAgentOnQuestion`, records retrieved document chunks and executed tools, computes deterministic checks (refusal pattern detection, key-fact token/numeric coverage, citation filename matching), and scores via Gemini Judge on a 1–5 integer scale (`groundingScore`, `correctnessScore`, `refusalScore`).
   - Applies deterministic anti-bias overrides so missed expected refusals, false refusals on answerable cases, or zero key-fact matches cannot receive inflated passing scores.

9. **Critic-Optimizer (Max 3 Iterations)** (`server/optimizer.ts`, `src/pages/OptimizerPage.tsx`)
   - Classifies every failed test case (`retrieval_miss`, `prompt_defect`, `hallucination`, `wrong_refusal`, `uncertain`) and proposes targeted surgical configuration changes strictly within an allowlisted set of prompt, knowledge, and output-contract paths.
   - Requires explicit user approval/rejection per proposed change before creating a new immutable agent version (`v2`, `v3`, ...) and rerunning against the **unchanged baseline evaluation dataset**.
   - Strictly enforces `MAX_OPTIMIZATION_ITERATIONS = 3` and halts automatically on `all_tests_passed`, `no_meaningful_fix_identified`, `score_did_not_improve`, `max_iterations_reached`, `all_changes_rejected`, or execution errors.

10. **Honest Report Generation** (`server/reportGenerator.ts`, `server/reportPdf.ts`, `src/pages/ReportPage.tsx`)
    - Compiles project overview, interview/requirements/groundability summary, agent configuration history, evaluation methodology, baseline vs. final scorecard comparison, optimization history, remaining known failures, and limitations/future improvements.
    - Marks any uncompleted artifact as `Not Available`, never fabricates missing scores, validates scorecard honesty before export, falls back deterministically if Gemini synthesis fails, and exports both JSON and A4 PDF (`%PDF-1.4`).

11. **Generic Agent Chat Runner** (`server/agentRuntime.ts`, `src/pages/ChatPage.tsx`)
    - Dynamically loads any saved or optimized agent version from any project, applies its saved system prompt, retrieval settings, enabled tools, and output contract, and persists multi-turn conversations per `(projectId, agentVersion)`.

12. **HR Policy Assistant Demo** (`demo-docs/hr-*.txt`)
    - Uses three synthetic policy files for fictional company *Northbridge Logistics Ltd.* (`hr-leave-policy.txt`, `hr-attendance-wfh-policy.txt`, `hr-benefits-reimbursement-policy.txt`).
    - *Current workspace status:* Project `HR Policy Assistant` (`eaddebbf-6ccd-47a6-b079-c0531e269f86`) has been created with the 3 uploaded documents, completed intake interview, approved requirements with Groundability Guard analysis, and initial generated agent definition (`v1`). Saving `v1`, generating/running evaluations, running optimization, generating the final report, and testing chat remain to be executed with live Gemini calls.

13. **Ship-Spares Procurement Assistant Demo** (`demo-docs/spare-parts-inventory.csv`, `demo-docs/procurement-procedure.txt`, `demo-docs/spare-parts-specifications.txt`)
    - Synthetic maritime fleet dataset for fictional operator *Harborline Maritime Co.* designed to demonstrate `csv_lookup` tool invocation alongside TXT policy/specification retrieval and zero-stock vs. unlisted-part honesty.
    - *Current workspace status:* Synthetic source documents are prepared and verified in `demo-docs/`; the full interactive project workflow in ForgeAI has not yet been executed in `data/projects/`.

---

## C. System Architecture

ForgeAI runs as a unified Node.js + Express server (`server.ts`) that serves REST endpoints under `/api/*`, executes server-side Gemini API calls (`@google/genai`), manages uploaded documents and project state on disk (`data/`), and mounts the Vite React SPA in development (or serves compiled static files from `dist/` in production).

```mermaid
flowchart TB
    U[User Brief and Inputs] --> DOCS[Document Upload: PDF, TXT, CSV]
    DOCS --> EXTRACT[Document Extractor<br/>pdfjs-dist / UTF-8 TXT / CSV Table Parser]
    EXTRACT --> STORE[(Project & Document Storage<br/>data/projects, data/uploads, data/extracted)]

    U --> INTAKE[Intake Interviewer<br/>Max 5 Clarification Questions]
    EXTRACT --> INTAKE
    INTAKE --> REQ[Structured Requirements Generator]
    EXTRACT --> REQ
    REQ --> GUARD[Groundability Guard<br/>Supported / Partial / Unsupported Checks]

    GUARD -->|User Approves Requirements| BUILDER[Agent Generator<br/>System Prompt, Knowledge Config, Tools, Output Contract]
    BUILDER --> REGISTRY[Tool Registry<br/>calculator, current_datetime, csv_lookup, wikipedia_summary]

    BUILDER -->|Saved Valid Agent| EVALGEN[Evaluation Generator<br/>Min 20 Answerable, Out-of-Scope, Edge Cases]
    EXTRACT --> EVALGEN

    EVALGEN -->|Saved Valid Dataset| RUNNER[Evaluation Runner & Runtime<br/>In-Memory TF-IDF Retrieval + Tool Execution]
    EXTRACT --> RUNNER
    REGISTRY --> RUNNER
    RUNNER --> JUDGE[AI Judge + Deterministic Checks<br/>40% Grounding, 40% Correctness, 20% Refusal]

    JUDGE --> OPT[Critic-Optimizer Loop<br/>Failure Classification + Human-Approved Patches<br/>Max 3 Iterations]
    OPT -->|New Agent Version on Locked Dataset| RUNNER

    STORE --> REPORT[Honest Report Generator<br/>JSON & A4 PDF Export]
    JUDGE --> REPORT
    OPT --> REPORT

    BUILDER -->|Any Valid Saved/Optimized Version| CHAT[Generic Agent Chat Runner<br/>Multi-Turn Dynamic Execution]
    EXTRACT --> CHAT
    REGISTRY --> CHAT
```

### Subsystem Responsibilities
- **Frontend (`src/`):** React 19 SPA with sidebar navigation across `Dashboard`, `Create Agent`, `Requirements`, `Agent Builder`, `Evaluation`, `Critic-Optimizer`, `Final Report`, and `Agent Chat`, backed by typed REST helpers in `src/services/api.ts`.
- **Backend (`server.ts`, `server/`):** Express server handling file uploads (`multer`, max 10 files per project, max 10 MB per file), JSON validation (`2mb` body cap), path-confinement checks (`assertValidId`, `resolveInsideDir`), and all pipeline stages.
- **Gemini API Integration (`server/gemini.ts`):** Server-side wrapper around `@google/genai` with `GEMINI_API_KEY` read strictly from `process.env`, structured JSON schema enforcement, and automatic transient-error retry/fallback (`gemini-4-hydrogen` -> `gemini-3.1-flash-lite`).
- **Document Processing (`server/documents.ts`):** Validates `.pdf`, `.txt`, and `.csv` types both by extension and content checks (PDF `%PDF-` header check, binary null-byte rejection for TXT/CSV), extracts PDF text per page via `pdfjs-dist`, preserves CSV headers/rows as structured text, and returns sample rows.
- **Retrieval & Tools (`server/agentRuntime.ts`):** Chunks text with configurable `chunkSize`, `chunkOverlap`, and PDF `[Page N]` awareness; scores chunks using BM25-like TF-IDF + exact-phrase bonuses calibrated against `similarityThreshold`; wraps retrieved context in `<untrusted_retrieved_data>` tags; enforces tool selection allowlists and input/output schema validation.
- **Storage & Persistence (`server/storage.ts`):** Persists per-project JSON snapshots (`data/projects/<projectId>.json`), original uploaded binaries (`data/uploads/`), and extracted text JSON records (`data/extracted/<docId>.json`).

Detailed diagrams and endpoint tables are documented in [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md).

---

## D. Technology Stack

All dependencies below match `package.json` directly:

| Layer | Technology | Version in `package.json` | Purpose |
|---|---|---|---|
| Frontend UI | React / React DOM | `^19.0.1` | Component UI and state management |
| Styling | Tailwind CSS + `@tailwindcss/vite` | `^4.3.3` | Utility-first UI styling |
| Icons & Motion | `lucide-react`, `motion` | `^0.546.0`, `^12.23.24` | UI iconography and subtle transitions |
| Build Tooling | Vite, `@vitejs/plugin-react`, TypeScript | `^8.3.0`, `^6.1.1`, `^7.0.2` | Dev server middleware and production SPA bundle |
| Backend Runtime | Express, `tsx`, `dotenv` | `^4.21.2`, `^4.21.0`, `^17.2.3` | API routing, TypeScript execution, env loading |
| File Upload & PDF | `multer`, `pdfjs-dist` | `^2.5.0`, `^6.5.438` | Multipart uploads and PDF text extraction |
| AI SDK | `@google/genai` | `^2.4.0` | Server-side Gemini structured JSON & tool-calling |

---

## E. Installation and Setup

### Prerequisites
- Node.js 20+ (with `npm`)
- A Gemini API key configured as `GEMINI_API_KEY` (required for AI interview, requirements, agent generation, evaluation, optimization, Gemini report narrative, and runtime chat).

### Local Setup Steps

1. **Clone the GitHub repository:**
   ```bash
   git clone <YOUR_GITHUB_REPOSITORY_URL>
   ```

2. **Open the project folder:**
   ```bash
   cd <repository-folder>
   ```

3. **Install dependencies:**
   ```bash
   npm install
   ```

4. **Configure environment variables:**
   Copy `.env.example` to `.env` and set your `GEMINI_API_KEY`:
   ```bash
   cp .env.example .env
   ```
   Edit `.env`:
   ```env
   GEMINI_API_KEY="your-real-gemini-api-key"
   APP_URL="http://localhost:3000"
   PORT="3000"
   ```
   *(Never commit `.env` or share real API keys in source files.)*

5. **Start the application:**
   ```bash
   npm run dev
   ```
   For a production build and run:
   ```bash
   npm run build
   NODE_ENV=production npm start
   ```

6. **Open the local application URL:**
   Open [http://localhost:3000](http://localhost:3000) in your browser.

### Verification Commands
```bash
npm run lint    # Runs tsc --noEmit
npm test        # Runs offline deterministic unit tests (tests/unit.test.ts)
npm run build   # Builds frontend bundle into dist/
```

---

## F. Project Structure

```text
.
├── .env.example                    # Placeholder environment variable template
├── .gitignore                      # Ignores node_modules, dist, .env*, data/, tmp files
├── README.md                       # Project overview, setup, and documentation index
├── demo-docs/                      # Synthetic fictional documents for both demo projects
│   ├── hr-attendance-wfh-policy.txt
│   ├── hr-benefits-reimbursement-policy.txt
│   ├── hr-leave-policy.txt
│   ├── procurement-procedure.txt
│   ├── spare-parts-inventory.csv
│   └── spare-parts-specifications.txt
├── docs/                           # Detailed technical and presentation documentation
│   ├── ARCHITECTURE.md
│   ├── DEMO_SCRIPT.md
│   ├── EVALUATION.md
│   └── USER_GUIDE.md
├── index.html                      # SPA HTML entry point and fonts
├── metadata.json                   # AI Studio app metadata
├── package.json                    # Scripts and dependencies
├── server.ts                       # Express API server and Vite dev/prod middleware
├── server/                         # Backend domain modules
│   ├── agentBuilder.ts             # Agent definition generation, validation, tool registry
│   ├── agentRuntime.ts             # Chunking, hybrid retrieval, tool execution, chat runtime
│   ├── documents.ts                # PDF, TXT, CSV extraction and validation
│   ├── evaluation.ts               # Evaluation test case generation and grounding checks
│   ├── evaluationRunner.ts         # Sequential test runner, AI Judge, deterministic overrides
│   ├── gemini.ts                   # Server-side @google/genai client and retry logic
│   ├── optimizer.ts                # Failure classification, patch coercion, 3-iter loop
│   ├── reportGenerator.ts          # Honest report builder and Gemini summary synthesis
│   ├── reportPdf.ts                # Pure-JS A4 PDF report generator
│   ├── requirements.ts             # Intake interviewer and requirements/groundability engine
│   ├── storage.ts                  # Per-project JSON, uploads, and extracted text storage
│   ├── types.ts                    # Shared backend TypeScript contracts
│   └── prompts/                    # Versioned prompt templates for eval, judge, optimizer, report
│       ├── evaluationPrompts.ts
│       ├── judgePrompts.ts
│       ├── optimizerPrompts.ts
│       └── reportPrompts.ts
├── src/                            # React frontend SPA
│   ├── App.tsx                     # Root navigation shell and active project loader
│   ├── index.css                   # Tailwind CSS v4 import and typography styles
│   ├── main.tsx                    # React mount point
│   ├── components/
│   │   ├── common/ModulePendingView.tsx
│   │   ├── evaluation/EvaluationResultsPanel.tsx
│   │   ├── layout/Sidebar.tsx
│   │   ├── layout/TopBar.tsx
│   │   └── projects/ProjectDetailModal.tsx
│   ├── pages/
│   │   ├── AgentBuilderPage.tsx
│   │   ├── ChatPage.tsx
│   │   ├── CreateAgentPage.tsx
│   │   ├── DashboardPage.tsx
│   │   ├── EvaluationPage.tsx
│   │   ├── OptimizerPage.tsx
│   │   ├── ReportPage.tsx
│   │   └── RequirementsPage.tsx
│   ├── services/api.ts             # Typed REST client and upload progress helper
│   ├── types/agent.ts              # Frontend TypeScript interfaces
│   └── utils/
│       ├── fileValidation.ts       # Frontend PDF/TXT/CSV size & count validation
│       └── format.ts               # Formatting helpers
├── tests/
│   └── unit.test.ts                # Offline deterministic unit test suite (9 test blocks)
├── tsconfig.json                   # TypeScript configuration
└── vite.config.ts                  # Vite React + Tailwind build configuration
```

---

## G. How to Use ForgeAI

1. **Create a project:** Open **Create Agent** from the sidebar and enter Agent Name, Domain, Target Audience, Desired Response Tone, and Project Brief (at least 20 characters).
2. **Upload knowledge documents:** Attach up to 10 `.pdf`, `.txt`, or `.csv` files (max 10 MB each). Inspect extracted previews and parse status after upload.
3. **Complete the intake interview:** Click **Start Intake Interview** to generate up to 5 clarification questions; answer or skip each question.
4. **Review and approve requirements:** Navigate to **Requirements**, generate the 10-part specification and Groundability Guard report, inspect `Supported` / `Partially Supported` / `Unsupported` statuses, optionally edit fields, and click **Approve Requirements**.
5. **Generate an agent:** Open **Agent Builder**, click **Generate Agent Definition**, inspect System Prompt, Retrieval Settings, Tool Registry selections, and Output Contract, validate, and click **Save Agent**.
6. **Generate evaluation cases:** Open **Evaluation**, generate at least 20 grounded test cases (`answerable`, `out_of_scope`, `edge_case`), validate or regenerate individual cases if needed, and save the dataset.
7. **Run evaluations:** Start an evaluation run to execute all saved test cases sequentially against the saved agent and inspect the scorecard, category breakdown, retrieved chunks, tools used, deterministic checks, and AI Judge reasoning.
8. **Optimize failures:** Open **Critic-Optimizer**, start an optimization run from the completed evaluation, review failure classifications and proposed configuration patches, approve or reject individual fixes, apply changes to create a new agent version, and rerun against the locked evaluation dataset (up to 3 iterations).
9. **Generate the report:** Open **Final Report**, generate a versioned project report, review missing-stage disclosures and baseline-vs-final deltas, and export JSON or PDF.
10. **Chat with the generated agent:** Open **Agent Chat**, select any saved or optimized agent version, inspect its loaded definition, and run multi-turn conversations with source citations and tool call visibility.

For full UI instructions, see [`docs/USER_GUIDE.md`](docs/USER_GUIDE.md).

---

## H. Demonstration Projects

> **Important Notice:** All demonstration documents in `demo-docs/` represent **fictional companies, fictional policies, and synthetic figures** created exclusively for testing ForgeAI.

### 1. HR Policy Assistant (Fictional: Northbridge Logistics Ltd.)
- **Use Case:** Helps employees and HR support staff query company leave entitlements, attendance/WFH rules, medical/401(k)/tuition benefits, and business expense reimbursement procedures with strict document citations and refusal of legal/medical advice or private employee balance lookups.
- **Synthetic Documents (`demo-docs/`):**
  - `hr-leave-policy.txt` (annual, sick, parental, bereavement, jury duty, unpaid leave)
  - `hr-attendance-wfh-policy.txt` (core hours, hybrid anchor days, tardiness, home-office stipends)
  - `hr-benefits-reimbursement-policy.txt` (medical HMO/PPO plans, 401(k) match, tuition, expense caps)
- **Current Workspace State:** Created in local storage (`eaddebbf-6ccd-47a6-b079-c0531e269f86`) with 3 parsed documents, completed intake interview, approved requirements (`Groundability: Partially Supported`), and initial Agent Builder definition (`v1`) awaiting validation/save and live evaluation/optimization/report/chat execution.

### 2. Ship-Spares Procurement Assistant (Fictional: Harborline Maritime Co.)
- **Use Case:** Assists marine procurement engineers with vessel spare-part inventory lookups, zero-stock vs. unlisted-part differentiation, reorder quantity formulas, approval tiers, and technical specifications using both structured CSV data and TXT manuals (`csv_lookup` + retrieval).
- **Synthetic Documents (`demo-docs/`):**
  - `spare-parts-inventory.csv` (12 synthetic spare part rows across *MV Pacific Meridian*, *MV Coral Star*, and *MV Northern Horizon*, including zero-stock parts such as `SP-1003` and `SP-2003`)
  - `procurement-procedure.txt` (low-stock/stockout rules, reorder formula, Tier 1/2/3 approval limits, emergency expedite surcharge)
  - `spare-parts-specifications.txt` (OEM part codes, operating pressures/temperatures, handling warnings)
- **Current Workspace State:** All three synthetic source files exist in `demo-docs/` and have been verified for clean formatting; the end-to-end project creation, evaluation, optimization, report, and chat run have not yet been executed in `data/projects/`.

---

## I. Evaluation and Optimization

ForgeAI's evaluation methodology separates generation, execution, judging, optimization, and reporting into auditable stages (see [`docs/EVALUATION.md`](docs/EVALUATION.md) for complete formulas and safeguards):

- **Test Categories:** `answerable`, `out_of_scope` (expected refusal), and `edge_case` (multi-constraint or boundary scenarios), minimum **20 validated test cases** per saved dataset.
- **Scoring Formula:**
  - Each evaluated test case receives integer scores from `0` to `5` for **Grounding**, **Correctness**, and (when applicable) **Refusal Quality**.
  - Category averages convert to `0–100%` (`(avgScore / 5) * 100`).
  - Default overall weighted formula: `0.40 × Grounding + 0.40 × Correctness + 0.20 × Refusal Quality` (normalized to `0.50 × Grounding + 0.50 × Correctness` when zero refusal cases apply).
  - Execution `error` and `skipped` tests are counted separately and never treated as passing or 100%.
- **Judge Anti-Bias Safeguards:** Deterministic rules check refusal patterns, expected key-fact token/numeric coverage, and document citations, capping judge scores automatically when expected refusals are missed, answerable queries are falsely refused, or zero key facts appear.
- **Failure Classification & Optimization:** Failures are classified into `retrieval_miss`, `prompt_defect`, `hallucination`, `wrong_refusal`, or `uncertain`. Proposed patches target allowlisted configuration fields only, require user approval, evaluate against the exact same locked baseline dataset, and stop strictly at or before **3 iterations**.
- **Honest Reporting:** Incomplete evaluations, regressions, and unimplemented stages are explicitly surfaced rather than masked.

### Actual Verified Testing Results
- **Offline Deterministic Unit Suite (`npm test` -> `tsx --test tests/unit.test.ts`):** **9 / 9 test blocks passed** covering:
  1. Document extraction (PDF, TXT, CSV structured formatting, empty/binary/invalid rejection).
  2. Requirements editing & approval invalidation.
  3. Agent definition validation (contradictions, invalid `csv_lookup` selection without CSVs, retrieval bounds).
  4. Evaluation dataset validation (`< 20` block, duplicate IDs, missing source documents, near-duplicates).
  5. Scorecard weights (`40/40/20`, `50/50` normalization, error/skip exclusion).
  6. Critic-Optimizer patch sanitization, surgical patch application, regression stopping, and strict 3-iteration enforcement.
  7. Honest report generation (`Not Available` handling, contradictory 100% check) and valid `%PDF-1.4` PDF output.
  8. `csv_lookup` tool execution (normal & zero-stock `SP-1003` rows, cross-project filename & unselected-tool rejection).
  9. Storage path-traversal rejection (`../`) and strict per-project document isolation.
- **Static & Build Checks:** `npm run lint` (`tsc --noEmit`) passed with 0 errors; `vite build` compiled cleanly; `bun audit` reported 0 vulnerabilities across 278 packages.
- **Live Gemini Evaluation Scores:** Live multi-case evaluation runs and Critic-Optimizer runs for *HR Policy Assistant* and *Ship-Spares Procurement Assistant* have **not yet been completed**, so no live agent benchmark scores are reported here.

---

## J. Screenshots

*(Placeholders — capture screenshots from your running local or hosted instance before publishing.)*

- **Dashboard:** `<!-- Add screenshot: docs/screenshots/dashboard.png -->`
- **Requirements Page & Groundability Guard:** `<!-- Add screenshot: docs/screenshots/requirements.png -->`
- **Agent Builder & Tool Registry:** `<!-- Add screenshot: docs/screenshots/agent-builder.png -->`
- **Evaluation Dashboard & AI Judge:** `<!-- Add screenshot: docs/screenshots/evaluation.png -->`
- **Critic-Optimizer:** `<!-- Add screenshot: docs/screenshots/optimizer.png -->`
- **Final Honest Report:** `<!-- Add screenshot: docs/screenshots/report.png -->`
- **Generic Agent Chat Runner:** `<!-- Add screenshot: docs/screenshots/chat-runner.png -->`

---

## K. Limitations and Future Improvements

### Known Limitations
- **Local File Persistence:** Projects, uploaded documents, extracted text, evaluations, and chat conversations are stored as local JSON and binary files under `data/`, without multi-user authentication or a relational/cloud database.
- **In-Memory Lexical/TF-IDF Retrieval:** Evaluation and chat runtime chunk text in memory and rank chunks using BM25-style TF-IDF and exact-phrase matching; external vector databases and semantic embeddings are not connected (`implementationStatus: 'declarative_config_only'`).
- **Built-In Tool Scope:** Only `calculator`, `current_datetime`, `csv_lookup`, and `wikipedia_summary` execute at runtime; custom external enterprise API connectors require external deployment.
- **Single-Turn Evaluation Runner:** Automated evaluation runs single-turn test questions; multi-turn conversational robustness is verified interactively in the Chat Runner rather than in automated batch scoring.
- **Sequential Evaluation Latency:** Because each evaluation test case runs agent inference followed by AI Judge scoring sequentially over Gemini API calls, a 20+ case evaluation run takes noticeable wall-clock time.
- **No Headless Browser UI Automation Installed:** Verification in this environment covered unit tests, TypeScript checks, Vite bundling, and live API endpoints; automated headless browser UI click-through tests were not available.

### Realistic Future Improvements
- Connect an embedding index or persistent vector store matching `knowledgeConfig` settings for semantic retrieval alongside lexical matching.
- Add multi-turn conversational evaluation test cases and batch concurrency controls with rate-limit backoff.
- Add user authentication and cloud-backed project/document storage for shared team deployments.
- Add automated Playwright/end-to-end browser UI regression tests in CI.

---

## L. Submission Information

- **GitHub Repository URL:** `<ADD_GITHUB_REPOSITORY_URL>`
- **Hosted Application URL:** `<ADD_HOSTED_APPLICATION_URL>`
- **Demo Video URL:** `<ADD_DEMO_VIDEO_URL>`
