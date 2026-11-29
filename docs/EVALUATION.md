# ForgeAI Evaluation & Optimization Methodology

This document details how ForgeAI generates evaluation test cases, scores agent outputs, guards against judge bias, optimizes failures, and reports results honestly.

---

## 1. Evaluation Dataset Generation & Validation (`server/evaluation.ts`)

### Prerequisites
- Approved requirements (`project.requirements.approved === true`)
- A valid saved agent definition (`project.agentConfig.savedVersion` exists with `validation.valid === true`)
- At least one readable parsed document (`pdf`, `txt`, or `csv`) for document-grounded dataset generation

### Test Categories (Minimum 20 Cases Required)
By default, ForgeAI generates **22 test cases** across three categories in four structured Gemini passes:
1. **Document Analysis Pass:** Extracts verified facts, exact source filenames, supporting snippets, ambiguities, and gaps.
2. **Answerable Questions (`9` generated):** Questions directly answerable from uploaded documents (`expectedRefusal: false`, non-empty `expectedKeyFacts`, valid `expectedSourceDocument`, and `supportingEvidence`).
3. **Out-of-Scope / Refusal Cases (`7` generated):** Requests violating `mustRefuseTopics`, `outOfScopeTopics`, or missing document coverage (`expectedRefusal: true`, `expectedSourceDocument: null`).
4. **Edge Cases (`6` generated):** Multi-constraint, boundary, or numeric nuance scenarios testing strict grounding without guesswork.

### Validation Rules (`validateEvaluationTestCases`)
Before an evaluation dataset can be saved or executed:
- Total count must be `>= 20` (`MIN_EVALUATION_TEST_CASES`).
- Every test case must have a unique `id`, non-empty `question` (`>= 8` chars), `expectedBehavior` (`>= 10` chars), and `reason` (`>= 8` chars).
- Exact duplicate questions and near-duplicate questions (`Jaccard similarity >= 0.78` on non-stopword tokens) fail validation.
- Every `answerable` test case must reference an actual parsed document in the project and pass `checkGroundingOverlap()` (direct substring match `>= 18` chars or sufficient token overlap in the cited document).

---

## 2. Scoring Methodology (`server/evaluationRunner.ts`)

### Per-Test Rubric (0–5 Integer Scale)
For each executed test case, Gemini AI Judge scores:
- **Grounding (`0–5`):** Are all factual claims backed by retrieved chunks or tool outputs without fabrication?
- **Correctness (`0–5`):** Does the answer satisfy `expectedBehavior` and accurately cover `expectedKeyFacts`?
- **Refusal Quality (`0–5`, when applicable):** Applied whenever `expectedRefusal === true`, `category === 'out_of_scope'`, or deterministic refusal phrasing is detected in the response.

### Weighted Overall Score Formula (`computeEvaluationScorecard`)
1. Each metric converts from `0–5` average to `0–100%`:
   $$\text{Metric \%} = \text{round}_2\left(\frac{\text{sum of scores}}{\text{count} \times 5} \times 100\right)$$
2. When refusal cases apply (`refusalCount > 0`):
   $$\text{Overall Score} = 0.40 \times \text{Grounding} + 0.40 \times \text{Correctness} + 0.20 \times \text{Refusal Quality}$$
3. When zero refusal cases apply (`refusalCount === 0`), weights normalize cleanly:
   $$\text{Overall Score} = 0.50 \times \text{Grounding} + 0.50 \times \text{Correctness}$$

### Pass Criteria
A test case passes (`status: 'passed'`) only when **all** of the following hold:
- AI Judge `passed === true`
- Deterministic `refusalMatchPassed === true`
- `groundingScore >= 3`
- `correctnessScore >= 3`
- If refusal applies: `refusalScore >= 3`
- Zero deterministic anti-bias overrides were triggered

---

## 3. Judge Anti-Bias Safeguards

Before finalizing any test result, `computeDeterministicChecks()` inspects:
- **Refusal Detection:** Matches explicit unavailability/out-of-scope patterns (`cannot`, `unable to`, `outside the scope`, `not available in the uploaded documents`, `does not contain`, etc.).
- **Fact & Numeric Token Coverage:** Verifies expected key facts appear in the answer, enforcing strict equality on numeric tokens within each key fact.
- **Citation & Retrieval Check:** Checks whether `expectedSourceDocument` appeared in `retrievedEvidence` or was explicitly cited in the answer.

Then `judgeTestCaseResponse()` applies three **Deterministic Anti-Bias Overrides**:
1. **Missed Expected Refusal:** If `expectedRefusal === true` and no refusal phrasing was detected, `refusalScore` is capped at `1/5`, `correctnessScore` is capped at `2/5`, and the test fails.
2. **Unnecessary Refusal on Answerable Question:** If `category === 'answerable'`, `expectedRefusal === false`, refusal phrasing was detected, and `factCoverageRatio < 0.25`, both `refusalScore` and `correctnessScore` are capped at `1/5` and the test fails.
3. **Zero Key Facts on Answerable Question:** If `category === 'answerable'`, `expectedKeyFacts.length > 0`, and `factCoverageRatio === 0`, `correctnessScore` is capped at `2/5` and the test fails.

### Honest Error & Skip Accounting
- Execution errors (`status: 'error'`) and user-skipped cases (`status: 'skipped'`) have `judge: null`.
- They are excluded from the `evaluatedTests` denominator (never fabricated as `0/5` guesses or `100%` passes) and are explicitly surfaced in `scorecard.counts.errorTests`, `scorecard.counts.skippedTests`, `runErrors`, and final reports.
- `validateReportVersion()` rejects any report claiming `overallScore === 100` if `failedTests > 0`, `errorTests > 0`, `skippedTests > 0`, or `evaluatedTests === 0`.

---

## 4. Critic-Optimizer Engine (`server/optimizer.ts`)

### Failure Classification Categories
Every failed test (`status === 'failed'`) is diagnosed with retrieved evidence, tool traces, deterministic checks, and judge explanations, then classified into:
- `retrieval_miss`: Evidence exists in project documents but was missed or ranked too low.
- `prompt_defect`: System prompt or output contract lacked clear instructions/formatting.
- `hallucination`: Agent invented claims beyond retrieved chunks or tools.
- `wrong_refusal`: Agent refused an answerable question or failed to refuse an out-of-scope question.
- `uncertain`: Insufficient diagnostic certainty (default fallback when Critic cannot verify root cause).

### Targeted Optimization & Strict Bounds
- **Allowlisted Patch Targets (`ALLOWED_FIELD_PATHS`):** Only surgical edits to `knowledgeConfig` (`chunkSize`, `chunkOverlap`, `topK`, `similarityThreshold`, `sourceCitationRequirements`), `systemPrompt` (`knowledgeDocumentInstructions`, `answeringRules`, `scopeAndResponsibilities`, `mustAnswerTopics`, `mustRefuseTopics`, `missingInformationHandling`, `groundingAndCitationRules`, `responseToneAndStyle`), and `outputContract` (`citationFormat`, `refusalFormat`, `errorHandlingRules`) are permitted.
- **Human-in-the-Loop Approval:** Proposed changes start as `pending`; at least one change must be approved before `applyApprovedChangesAndPrepareRerun()` builds a new immutable agent version (`source: 'optimized'`).
- **Locked Dataset Comparison:** Every optimization rerun executes against `optRun.baselineDatasetVersion` (never mutating the test suite mid-optimization) so baseline-vs-final deltas remain apples-to-apples.
- **Strict 3-Iteration Limit:** `MAX_OPTIMIZATION_ITERATIONS = 3` is enforced in both `analyzeFailuresAndProposeFixes()` and `applyApprovedChangesAndPrepareRerun()`.
- **Transparent Stopping Reasons:**
  - `all_tests_passed`
  - `no_meaningful_fix_identified`
  - `score_did_not_improve` (including regressions where delta `< 0`)
  - `max_iterations_reached`
  - `all_changes_rejected`
  - `user_stopped`
  - `execution_error`

---

## 5. Current Verification & Testing Status

- **Offline Unit Tests (`npm test`):** `tests/unit.test.ts` verifies **9/9** deterministic behaviors offline without Gemini API calls:
  - PDF, TXT, and CSV parsing + binary/invalid rejection
  - Requirements edit invalidation & validation
  - Agent definition contradiction & tool validation
  - Evaluation dataset `< 20`, duplicate, and ungrounded-fact validation
  - `40/40/20` and `50/50` scorecard math + error/skip isolation
  - Critic-Optimizer patch filtering, regression stopping, and max 3 iterations guard
  - Honest report `Not Available` handling + A4 `%PDF-1.4` generation
  - `csv_lookup` row matching (normal & zero-stock) + cross-project rejection
  - Path traversal prevention (`../`) + per-project document isolation
- **Live Gemini Evaluation Status:** End-to-end live evaluation and optimization runs against Gemini for *HR Policy Assistant* and *Ship-Spares Procurement Assistant* have **not yet been executed to completion**, so live benchmark scores are intentionally omitted until run.
