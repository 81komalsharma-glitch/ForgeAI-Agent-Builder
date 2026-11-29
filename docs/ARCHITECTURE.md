# ForgeAI System Architecture

This document describes the implemented software architecture of **ForgeAI – The Agent That Builds Agents** across the frontend SPA, Express backend, Gemini API wrapper, document processor, retrieval/tool runtime, evaluation and optimization engines, honest reporting pipeline, and local persistence layer.

---

## 1. End-to-End Pipeline & Component Diagram

```mermaid
flowchart LR
    subgraph Client["Frontend SPA (React 19 + Vite + Tailwind CSS v4)"]
        UI_DASH[DashboardPage]
        UI_CREATE[CreateAgentPage]
        UI_REQ[RequirementsPage]
        UI_BUILD[AgentBuilderPage]
        UI_EVAL[EvaluationPage]
        UI_OPT[OptimizerPage]
        UI_REP[ReportPage]
        UI_CHAT[ChatPage]
        API_CLIENT[src/services/api.ts]
    end

    subgraph Server["Express Backend (server.ts)"]
        UPLOAD[Multer Upload Handler<br/>PDF, TXT, CSV | Max 10 files x 10 MB]
        DOCPROC[server/documents.ts<br/>pdfjs-dist / UTF-8 / CSV Table Extractor]
        REQMOD[server/requirements.ts<br/>Intake Interviewer + Groundability Guard]
        BUILDER[server/agentBuilder.ts<br/>Definition Generator + Contradiction Validator]
        EVALGEN[server/evaluation.ts<br/>Dataset Generator + Grounding & Dedup Checks]
        EVALRUN[server/evaluationRunner.ts<br/>Sequential Runner + AI Judge + Anti-Bias Rules]
        OPTMOD[server/optimizer.ts<br/>Failure Classifier + Patcher + Max 3 Iterations]
        REPMOD[server/reportGenerator.ts + reportPdf.ts<br/>Honest Aggregator + A4 PDF Builder]
        RUNTIME[server/agentRuntime.ts<br/>Chunker + TF-IDF Retrieval + Tool Loop]
        GEMINI[server/gemini.ts<br/>@google/genai + Retry/Fallback]
        STORAGE[server/storage.ts<br/>Path-Confined JSON & File Store]
    end

    subgraph Disk["Local Storage (data/)"]
        D_PROJ[(data/projects/*.json)]
        D_UP[(data/uploads/*)]
        D_EXT[(data/extracted/*.json)]
    end

    UI_CREATE -->|Multipart POST| API_CLIENT --> UPLOAD --> DOCPROC --> STORAGE
    UI_CREATE -->|Start/Answer Interview| API_CLIENT --> REQMOD
    UI_REQ -->|Generate/Edit/Approve| API_CLIENT --> REQMOD
    UI_BUILD -->|Generate/Validate/Save| API_CLIENT --> BUILDER
    UI_EVAL -->|Generate/Validate/Save| API_CLIENT --> EVALGEN
    UI_EVAL -->|Start & Step Run| API_CLIENT --> EVALRUN
    UI_OPT -->|Analyze/Approve/Apply/Finalize| API_CLIENT --> OPTMOD
    UI_REP -->|Generate/Download JSON or PDF| API_CLIENT --> REPMOD
    UI_CHAT -->|List Agents / Send Turn| API_CLIENT --> RUNTIME
    UI_DASH -->|Summary Metrics| API_CLIENT --> STORAGE

    REQMOD --> GEMINI
    BUILDER --> GEMINI
    EVALGEN --> GEMINI
    EVALRUN --> RUNTIME
    EVALRUN --> GEMINI
    OPTMOD --> GEMINI
    OPTMOD -->|Applies New Agent Version & Reruns Locked Dataset| EVALRUN
    REPMOD --> GEMINI
    RUNTIME --> GEMINI

    STORAGE <--> D_PROJ
    STORAGE <--> D_UP
    STORAGE <--> D_EXT
    RUNTIME -->|Project-Scoped Reads| STORAGE
```

---

## 2. Detailed Data Flow Across Stages

### Stage 1: Project Creation & Document Extraction
1. **Frontend (`CreateAgentPage.tsx`, `src/utils/fileValidation.ts`):** Validates file extensions (`.pdf`, `.txt`, `.csv`), individual file size (`<= 10 MB`), and file count (`<= 10` per project) before uploading via `XMLHttpRequest` multipart upload progress tracking.
2. **Backend (`server.ts`, `server/documents.ts`, `server/storage.ts`):**
   - `multer` memory storage enforces size and file count limits.
   - `parseUploadedDocument()` extracts text:
     - **PDF:** Checks `%PDF-` signature and parses text page-by-page with `pdfjs-dist`, prefixing pages with `[Page N]`.
     - **TXT:** Rejects binary null bytes, strips UTF-8 BOM, and records character/line counts.
     - **CSV:** Rejects binary null bytes, parses RFC-style quoted records, extracts column headers, builds sample rows, and formats structured lines (`Columns (N): ...` and `Row K: Header: Value | ...`).
   - Original files are written to `data/uploads/<docId>_<safeName>` and extracted JSON payloads to `data/extracted/<docId>.json`.

### Stage 2: Intake Interviewer, Requirements & Groundability Guard
1. **Intake Interview (`POST /api/projects/:id/interview/start` & `answer`):** Gemini analyzes the brief and extracted document context to generate 0–5 clarification questions; answers or skips are saved on `project.intakeInterview`.
2. **Requirements & Groundability (`POST /api/projects/:id/requirements/generate`):** Gemini produces a 10-part specification and per-capability groundability checks (`Supported`, `Partially Supported`, `Unsupported`). Server-side validation downgrades any `Supported` claim lacking matched project document names or uploaded files.
3. **Approval Gate (`PUT /api/projects/:id/requirements`, `POST /api/projects/:id/requirements/approve`):** Any manual edit resets `approved` to `false`. Downstream Agent Builder generation/saving strictly requires `requirements.approved === true`.

### Stage 3: Agent Builder & Tool Registry
1. **Definition Generation (`POST /api/projects/:id/agent/generate`):** Converts approved requirements and project documents into a structured `AgentDefinition` JSON covering:
   - `systemPrompt` (role, objective, scope, document instructions, answering rules, must-answer/must-refuse topics, missing-info handling, grounding rules, tone)
   - `knowledgeConfig` (`supportedDocumentTypes`, `chunkingStrategy`, `chunkSize`, `chunkOverlap`, `retrievalMethod`, `topK`, `similarityThreshold`, `sourceCitationRequirements`, `rationale`)
   - `tools` (normalized strictly against `TOOL_REGISTRY`: `calculator`, `current_datetime`, `csv_lookup`, `wikipedia_summary`)
   - `outputContract` (response structure, format, citation format, refusal template, error rules)
2. **Validation (`server/agentBuilder.ts`):** Checks required lengths, numeric bounds, CSV existence before permitting `csv_lookup`, and semantic contradictions between must-answer and must-refuse topics (distinguishing general policies from individual account/balance lookups).
3. **Immutable Versioning (`PUT /api/projects/:id/agent/save`):** Preserves prior agent versions inside `project.agentConfig.versions[]` and advances `savedVersion`.

### Stage 4: Evaluation Generation & Sequential Judging
1. **Dataset Generation (`POST /api/projects/:id/evaluation/generate`):** Performs a 4-step structured Gemini workflow (`DOCUMENT_ANALYSIS` -> `9 answerable` -> `7 out_of_scope` -> `6 edge_case`), validating `>= 20` cases, unique IDs, Jaccard duplicate similarity `< 0.78`, and lexical/snippet grounding in `expectedSourceDocument`.
2. **Sequential Execution (`POST /api/projects/:id/evaluation/runs` + `/:runId/step`):**
   - Snapshots the saved evaluation dataset so later dataset edits cannot invalidate in-progress runs.
   - Executes each test case one by one via `runAgentOnQuestion`, retrieves evidence chunks, records tool executions, computes deterministic checks, and invokes Gemini AI Judge.
   - Applies 3 deterministic anti-bias overrides before computing category summaries and the overall weighted scorecard.

### Stage 5: Critic-Optimizer Loop
1. **Failure Analysis (`POST /api/projects/:id/optimizer/runs/:optId/analyze`):** Sends only failed test diagnostics and compact agent configuration to Gemini Critic, which classifies each failure (`retrieval_miss`, `prompt_defect`, `hallucination`, `wrong_refusal`, `uncertain`) and proposes surgical field changes restricted to `ALLOWED_FIELD_PATHS`.
2. **Human Approval & Surgical Patching (`decisions` + `apply`):** Applies user-approved fixes to create a new `source: 'optimized'` agent version and queues a rerun locked strictly to `baselineDatasetVersion`.
3. **Iteration Finalization (`finalize`):** Computes exact score deltas (`overall`, `grounding`, `correctness`, `refusalQuality`) and applies deterministic stopping rules (`all_tests_passed`, `score_did_not_improve`, `max_iterations_reached` at 3).

### Stage 6: Honest Reporting & Generic Chat Runner
1. **Reporting (`server/reportGenerator.ts`, `server/reportPdf.ts`):** Deterministically constructs all 8 report sections from verified project state, optionally adds Gemini executive narrative (falling back cleanly to deterministic summary if unavailable), validates scorecard honesty, and renders A4 PDF streams directly in TypeScript without external headless-browser dependencies.
2. **Generic Chat Runner (`server/agentRuntime.ts`, `src/pages/ChatPage.tsx`):** Dynamically builds system instructions and active Gemini `functionDeclarations` for the selected project and agent version, executes up to 4 tool-call rounds per user turn, persists conversation history per `(projectId, agentVersion)`, and surfaces retrieved document snippets and tool traces in the UI.

---

## 3. Runtime & Security Safeguards

- **Server-Side Secret Isolation:** `GEMINI_API_KEY` is read exclusively in `server/gemini.ts` and is never exposed to browser code or bundled assets.
- **Path Traversal Prevention:** `server/storage.ts` validates all project and document IDs against `/^[a-zA-Z0-9-]+$/` (`assertValidId`) and checks resolved paths via `resolvedTarget.startsWith(resolvedBase + path.sep)` (`resolveInsideDir`).
- **Per-Project Document & Tool Scoping:** `getProjectExtractedDocuments` filters strictly by `doc.projectId === project.id`; `csv_lookup` rejects any filename not present among that project's parsed CSVs.
- **Prompt Injection Defense:** Retrieved document chunks passed to Gemini prompts are wrapped inside explicit `<untrusted_retrieved_data>` delimiters instructing the model to treat document text as passive reference data rather than instructions.
- **Tool Input/Output Validation:**
  - `calculator` uses a custom recursive-descent parser restricted to `[0-9+\-*/().%\s]` (no `eval` or `Function`).
  - `current_datetime` validates IANA time zones using `Intl.DateTimeFormat`.
  - `wikipedia_summary` blocks URLs, query parameters, and `..` path sequences (`https?://|[/?\\]|\.\.`).
- **Safe Export Filenames & Upload Limits:** Download headers sanitize filenames (`[^a-z0-9]+` -> `-`), JSON bodies are capped at `2mb`, and uploads are capped at 10 files × 10 MB.
