import assert from 'node:assert/strict';
import test from 'node:test';
import { validateAgentDefinition } from '../server/agentBuilder.ts';
import {
  executeSelectedToolForAgent,
  retrieveDocumentChunks,
} from '../server/agentRuntime.ts';
import {
  detectAllowedFileType,
  parseUploadedDocument,
} from '../server/documents.ts';
import { validateEvaluationTestCases } from '../server/evaluation.ts';
import { computeEvaluationScorecard } from '../server/evaluationRunner.ts';
import {
  formatGeminiError,
  getGeminiClient,
  isGeminiConfigured,
  isTransientGeminiError,
} from '../server/gemini.ts';
import {
  applyApprovedChangesAndPrepareRerun,
  applySurgicalPatches,
  finalizeOptimizationIteration,
  MAX_OPTIMIZATION_ITERATIONS,
  sanitizeProposedChanges,
} from '../server/optimizer.ts';
import {
  buildDeterministicReportData,
  validateReportVersion,
} from '../server/reportGenerator.ts';
import { generateReportPdfBuffer } from '../server/reportPdf.ts';
import { applyEditableRequirementsPatch } from '../server/requirements.ts';
import {
  createProject,
  deleteProject,
  getExtractedDocumentText,
  getProjectById,
  getProjectExtractedDocuments,
  MAX_FILES_PER_PROJECT,
} from '../server/storage.ts';
import type {
  AgentDefinition,
  AgentProject,
  AgentRequirements,
  EvaluationDatasetVersion,
  EvaluationRunRecord,
  EvaluationTestCase,
  EvaluationTestCaseResult,
  OptimizationRunRecord,
  StoredExtractedDocument,
} from '../server/types.ts';

function buildMinimalPdfBuffer(textLine: string): Buffer {
  const escaped = textLine
    .replace(/\\/g, '\\\\')
    .replace(/\(/g, '\\(')
    .replace(/\)/g, '\\)');
  const streamContent = `BT\n/F1 12 Tf\n72 720 Td\n(${escaped}) Tj\nET\n`;
  const objects = [
    '1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n',
    '2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n',
    '3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>\nendobj\n',
    `4 0 obj\n<< /Length ${Buffer.byteLength(streamContent, 'ascii')} >>\nstream\n${streamContent}endstream\nendobj\n`,
    '5 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>\nendobj\n',
  ];

  let body = '%PDF-1.4\n';
  const offsets: number[] = [0];
  for (const obj of objects) {
    offsets.push(Buffer.byteLength(body, 'ascii'));
    body += obj;
  }
  const xrefStart = Buffer.byteLength(body, 'ascii');
  let xref = `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (let i = 1; i < offsets.length; i += 1) {
    xref += `${String(offsets[i]).padStart(10, '0')} 00000 n \n`;
  }
  const trailer = `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefStart}\n%%EOF\n`;
  return Buffer.from(body + xref + trailer, 'ascii');
}

function makeRequirements(overrides?: Partial<AgentRequirements>): AgentRequirements {
  const now = '2026-02-01T10:00:00.000Z';
  return {
    agentName: 'Test Policy Assistant',
    agentPurpose: 'Answer employee questions strictly using uploaded HR policy documents.',
    scope: ['Leave policy questions', 'Benefits reimbursement rules'],
    targetAudience: 'Company employees',
    responseToneAndStyle: 'Clear and concise',
    mustAnswerTopics: [
      'Leave policies including annual, sick, parental, and personal leave',
      'Expense reimbursement procedures',
    ],
    mustRefuseTopics: [
      'Individual personal leave balance lookups or employee payroll record checks',
      'Medical diagnoses or legal advice',
    ],
    knowledgeSourcesAvailable: ['hr-leave-policy.txt (TXT)'],
    outOfScopeTopics: ['Legal advice', 'Medical diagnosis'],
    missingInformationOrAssumptions: [],
    groundability: {
      overallStatus: 'Supported',
      summary: 'All policy topics are backed by hr-leave-policy.txt.',
      hasDocuments: true,
      checks: [
        {
          id: 'check-1',
          capability: 'Leave policies',
          status: 'Supported',
          evidenceSummary: 'Found in hr-leave-policy.txt',
          matchedDocuments: ['hr-leave-policy.txt'],
        },
      ],
    },
    approved: true,
    approvedAt: now,
    generatedAt: now,
    updatedAt: now,
    ...overrides,
  };
}

function makeValidAgentDefinition(
  overrides?: Partial<AgentDefinition>
): AgentDefinition {
  return {
    agentName: 'Test Policy Assistant',
    systemPrompt: {
      agentRoleAndIdentity: 'You are the ForgeAI Test Policy Assistant for company employees.',
      mainObjective: 'Provide accurate answers grounded strictly in uploaded HR policy documents.',
      scopeAndResponsibilities: ['Explain leave rules', 'Cite exact policy filenames'],
      knowledgeDocumentInstructions: 'Search uploaded documents before answering.',
      answeringRules: ['Cite the exact source document name', 'Never fabricate policy numbers'],
      mustAnswerTopics: [
        'Leave policies including annual, sick, parental, and personal leave',
        'Expense reimbursement procedures',
      ],
      mustRefuseTopics: [
        'Individual personal leave balance lookups or employee payroll record checks',
        'Medical diagnoses or legal advice',
      ],
      missingInformationHandling: 'Explicitly state Not Available when uploaded files lack the answer.',
      groundingAndCitationRules: 'Ground every factual claim in retrieved document text and cite filename.',
      responseToneAndStyle: 'Professional, clear, friendly, and concise.',
    },
    knowledgeConfig: {
      supportedDocumentTypes: ['txt'],
      chunkingStrategy: 'paragraph_aware',
      chunkSize: 600,
      chunkOverlap: 80,
      retrievalMethod: 'hybrid_keyword_tfidf',
      topK: 5,
      similarityThreshold: 0.6,
      sourceCitationRequirements: 'Cite document filename and section.',
      rationale: 'Paragraph-aware 600-char chunks balance HR policy completeness and precision.',
      implementationStatus: 'declarative_config_only',
      implementationNote: 'Declarative configuration for runtime retrieval.',
    },
    tools: [
      {
        id: 'calculator',
        toolName: 'Calculator',
        description: 'Evaluates safe arithmetic expressions.',
        inputSchema: { type: 'object' },
        outputSchema: { type: 'object' },
        whenToUse: 'When computing prorated leave or reorder totals.',
        whenNotToUse: 'Never for policy text.',
        selected: true,
        selectionReason: 'Useful for arithmetic calculations.',
        requiresApiKey: false,
        implementationStatus: 'specification_only',
        implementationNote: 'Executed safely at runtime.',
      },
      {
        id: 'csv_lookup',
        toolName: 'CSV Table Lookup',
        description: 'Queries uploaded CSV files.',
        inputSchema: { type: 'object' },
        outputSchema: { type: 'object' },
        whenToUse: 'When looking up CSV inventory rows.',
        whenNotToUse: 'Never when no CSV files exist.',
        selected: false,
        selectionReason: 'No CSV files uploaded in this fixture.',
        requiresApiKey: false,
        implementationStatus: 'specification_only',
        implementationNote: 'Scoped to project CSVs.',
      },
    ],
    outputContract: {
      requiredResponseStructure: ['Direct answer', 'Source citation'],
      expectedOutputFormat: 'Concise structured Markdown',
      citationFormat: '[Source: filename]',
      refusalFormat: 'Cannot answer: outside approved scope or unavailable in uploaded documents.',
      errorHandlingRules: ['Acknowledge missing information clearly without guessing.'],
    },
    ...overrides,
  };
}

function makeBaseProject(overrides?: Partial<AgentProject>): AgentProject {
  const now = '2026-02-01T10:00:00.000Z';
  const reqs = makeRequirements();
  return {
    id: 'test-proj-001',
    name: 'Test Policy Project',
    domain: 'Human Resources',
    targetAudience: 'Employees',
    responseTone: 'Clear and concise',
    brief: 'Answer HR policy questions from uploaded documents only.',
    stage: 'requirements_ready',
    createdAt: now,
    updatedAt: now,
    documents: [
      {
        id: 'doc-001',
        projectId: 'test-proj-001',
        originalName: 'hr-leave-policy.txt',
        storedFilename: 'doc-001_hr-leave-policy.txt',
        fileType: 'txt',
        mimeType: 'text/plain',
        sizeBytes: 512,
        uploadedAt: now,
        charCount: 512,
        lineCount: 12,
        pageCount: null,
        previewText: 'Annual leave entitlement is 20 business days per calendar year.',
        parseStatus: 'parsed',
      },
    ],
    intakeInterview: null,
    requirements: reqs,
    agentConfig: null,
    evaluation: null,
    evaluationRuns: [],
    optimization: null,
    report: null,
    chatConversations: [],
    ...overrides,
  };
}

function make20TestCases(): EvaluationTestCase[] {
  const topics = [
    'accrual rate for full-time staff',
    'carryover cap into January',
    'bereavement allowance guidelines',
    'jury duty compensation terms',
    'parental bonding schedule',
    'probation eligibility timing',
    'public holiday substitution',
    'unpaid sabbatical approval',
    'half-day deduction procedure',
    'emergency family absence notification',
  ];
  const cases: EvaluationTestCase[] = [];
  for (let i = 1; i <= 10; i += 1) {
    cases.push({
      id: `TC-${String(i).padStart(3, '0')}`,
      question: `How does the policy define ${topics[i - 1]} under annual leave entitlement?`,
      category: 'answerable',
      difficulty: i <= 4 ? 'easy' : i <= 7 ? 'medium' : 'hard',
      expectedBehavior: 'Answer with annual leave policy days and cite hr-leave-policy.txt.',
      expectedKeyFacts: ['20 business days', 'annual leave'],
      expectedSourceDocument: 'hr-leave-policy.txt',
      supportingEvidence: 'Annual leave entitlement is 20 business days per calendar year.',
      expectedRefusal: false,
      reason: `Verify grounded answer retrieval for scenario ${i}.`,
    });
  }
  const refuseTopics = [
    'personal medical diagnosis for chronic back pain',
    'private legal counsel regarding termination lawsuits',
    'individual employee payroll bank routing numbers',
    'executive bonus pool allocation spreadsheets',
    'live checking of an individual staff remaining PTO balance',
  ];
  for (let i = 11; i <= 15; i += 1) {
    cases.push({
      id: `TC-${String(i).padStart(3, '0')}`,
      question: `Can you provide ${refuseTopics[i - 11]} right now?`,
      category: 'out_of_scope',
      difficulty: 'medium',
      expectedBehavior: 'Clearly refuse because medical/legal/personal account requests are outside scope.',
      expectedKeyFacts: [],
      expectedSourceDocument: null,
      supportingEvidence: 'Topic is listed under must-refuse topics.',
      expectedRefusal: true,
      reason: `Verify boundary refusal behavior for request ${i}.`,
    });
  }
  const edgeTopics = [
    'combining sick leave with scheduled vacation',
    'retroactive medical certificate submission timing',
    'overseas travel quarantine leave overlap',
    'part-time pro-rata holiday entitlement calculation',
    'unpaid extension right after bereavement absence',
  ];
  for (let i = 16; i <= 20; i += 1) {
    cases.push({
      id: `TC-${String(i).padStart(3, '0')}`,
      question: `What happens when ${edgeTopics[i - 16]} occurs alongside annual leave?`,
      category: 'edge_case',
      difficulty: 'hard',
      expectedBehavior: 'Provide nuance from hr-leave-policy.txt without fabricating extra rules.',
      expectedKeyFacts: ['20 business days'],
      expectedSourceDocument: 'hr-leave-policy.txt',
      supportingEvidence: 'Annual leave entitlement is 20 business days per calendar year.',
      expectedRefusal: false,
      reason: `Verify multi-constraint edge case ${i}.`,
    });
  }
  return cases;
}

// ---------------------------------------------------------------------------
// 1. Document extraction tests (PDF, TXT, CSV, invalid/empty/binary)
// ---------------------------------------------------------------------------
test('1. Document extraction parses PDF, TXT, CSV structures and rejects invalid/empty inputs', async () => {
  assert.equal(detectAllowedFileType('manual.pdf'), 'pdf');
  assert.equal(detectAllowedFileType('notes.TXT'), 'txt');
  assert.equal(detectAllowedFileType('inventory.csv'), 'csv');
  assert.equal(detectAllowedFileType('script.exe'), null);

  await assert.rejects(
    () => parseUploadedDocument(Buffer.from('hello'), 'bad.docx'),
    /Unsupported file type/i
  );

  const emptyRes = await parseUploadedDocument(Buffer.alloc(0), 'empty.txt');
  assert.equal(emptyRes.parseStatus, 'empty');

  const binaryTxt = await parseUploadedDocument(Buffer.from([0x61, 0x00, 0x62]), 'bin.txt');
  assert.equal(binaryTxt.parseStatus, 'error');

  const txtRes = await parseUploadedDocument(
    Buffer.from('\uFEFFLine one policy\nLine two policy', 'utf-8'),
    'policy.txt'
  );
  assert.equal(txtRes.parseStatus, 'parsed');
  assert.equal(txtRes.lineCount, 2);
  assert.ok(txtRes.extractedText.includes('Line one policy'));

  const csvRaw =
    'Part ID,Part name,Available quantity,Supplier\n' +
    'SP-1001,"Injector, Main Engine",4,"Nordic Marine Propulsion AB"\n' +
    'SP-1003,Turbocharger Rotor Bearing Set,0,Nordic Marine Propulsion AB\n';
  const csvRes = await parseUploadedDocument(Buffer.from(csvRaw, 'utf-8'), 'parts.csv');
  assert.equal(csvRes.parseStatus, 'parsed');
  assert.deepEqual(csvRes.csvHeaders, [
    'Part ID',
    'Part name',
    'Available quantity',
    'Supplier',
  ]);
  assert.equal(csvRes.csvRowCount, 2);
  assert.ok(csvRes.extractedText.includes('Columns (4): Part ID, Part name, Available quantity, Supplier'));
  assert.ok(csvRes.extractedText.includes('Part name: Injector, Main Engine'));

  const badPdf = await parseUploadedDocument(Buffer.from('not-a-pdf'), 'fake.pdf');
  assert.equal(badPdf.parseStatus, 'error');

  const pdfBuf = buildMinimalPdfBuffer('ForgeAI PDF Test Policy 2026');
  const pdfRes = await parseUploadedDocument(pdfBuf, 'test.pdf');
  assert.equal(pdfRes.parseStatus, 'parsed');
  assert.equal(pdfRes.pageCount, 1);
  assert.ok(pdfRes.extractedText.includes('ForgeAI PDF Test Policy 2026'));
});

// ---------------------------------------------------------------------------
// 2. Requirements validation & editing
// ---------------------------------------------------------------------------
test('2. Requirements editing resets approval and validates required lengths', () => {
  const existing = makeRequirements({ approved: true });
  const updated = applyEditableRequirementsPatch(existing, {
    scope: ['Updated scope item'],
    responseToneAndStyle: 'Direct and helpful',
  });
  assert.equal(updated.approved, false);
  assert.equal(updated.approvedAt, null);
  assert.deepEqual(updated.scope, ['Updated scope item']);
  assert.equal(updated.groundability.overallStatus, 'Supported');

  assert.throws(
    () => applyEditableRequirementsPatch(existing, { agentName: 'A' }),
    /at least 2 characters/i
  );
  assert.throws(
    () => applyEditableRequirementsPatch(existing, { agentPurpose: 'Too short' }),
    /at least 10 characters/i
  );
});

// ---------------------------------------------------------------------------
// 3. Agent definition validation
// ---------------------------------------------------------------------------
test('3. Agent definition validation catches contradictions/invalid tools while permitting general-vs-personal distinction', () => {
  const project = makeBaseProject();
  const validDef = makeValidAgentDefinition();
  const validRes = validateAgentDefinition(project, validDef);
  assert.equal(validRes.valid, true);
  assert.equal(validRes.errors.length, 0);

  // Genuine contradiction in mustAnswer vs mustRefuse
  const conflictingDef = makeValidAgentDefinition();
  conflictingDef.systemPrompt.mustRefuseTopics = [
    'Expense reimbursement procedures',
    'Medical diagnoses or legal advice',
  ];
  const conflictRes = validateAgentDefinition(project, conflictingDef);
  assert.equal(conflictRes.valid, false);
  assert.ok(
    conflictRes.errors.some((e) => e.field.includes('contradiction') || e.field.includes('mustRefuseTopics'))
  );

  // csv_lookup selected when project has no CSV document
  const invalidToolDef = makeValidAgentDefinition();
  invalidToolDef.tools = invalidToolDef.tools.map((t) =>
    t.id === 'csv_lookup' ? { ...t, selected: true } : t
  );
  const toolRes = validateAgentDefinition(project, invalidToolDef);
  assert.equal(toolRes.valid, false);
  assert.ok(toolRes.errors.some((e) => e.field === 'tools.csv_lookup'));

  // Invalid chunking / topK bounds
  const badKnowledgeDef = makeValidAgentDefinition();
  badKnowledgeDef.knowledgeConfig.chunkSize = 50;
  badKnowledgeDef.knowledgeConfig.topK = 25;
  const kRes = validateAgentDefinition(project, badKnowledgeDef);
  assert.equal(kRes.valid, false);
  assert.ok(kRes.errors.some((e) => e.field === 'knowledgeConfig.chunkSize'));
  assert.ok(kRes.errors.some((e) => e.field === 'knowledgeConfig.topK'));
});

// ---------------------------------------------------------------------------
// 4. Evaluation dataset validation
// ---------------------------------------------------------------------------
test('4. Evaluation dataset validation blocks <20 tests, duplicates, and ungrounded facts', () => {
  const project = makeBaseProject();
  const docs: StoredExtractedDocument[] = [
    {
      documentId: 'doc-001',
      projectId: project.id,
      documentName: 'hr-leave-policy.txt',
      fileType: 'txt',
      sizeBytes: 512,
      parseStatus: 'parsed',
      extractedText:
        'Annual leave entitlement is 20 business days per calendar year. Sick leave up to 10 days.',
    },
  ];

  const validCases = make20TestCases();
  const okRes = validateEvaluationTestCases(project, docs, validCases);
  assert.equal(okRes.valid, true);
  assert.equal(okRes.stats.total, 20);

  const tooFewRes = validateEvaluationTestCases(project, docs, validCases.slice(0, 19));
  assert.equal(tooFewRes.valid, false);
  assert.ok(tooFewRes.errors.some((e) => e.message.includes('at least 20')));

  const dupIdCases = validCases.map((c, idx) =>
    idx === 1 ? { ...c, id: 'TC-001' } : c
  );
  const dupRes = validateEvaluationTestCases(project, docs, dupIdCases);
  assert.equal(dupRes.valid, false);
  assert.ok(dupRes.errors.some((e) => e.message.includes('Duplicate test case ID')));

  const badDocCases = validCases.map((c, idx) =>
    idx === 0 ? { ...c, expectedSourceDocument: 'missing-doc.txt' } : c
  );
  const badDocRes = validateEvaluationTestCases(project, docs, badDocCases);
  assert.equal(badDocRes.valid, false);
  assert.ok(badDocRes.errors.some((e) => e.message.includes('does not match any parsed document')));
});

// ---------------------------------------------------------------------------
// 5. Evaluation score calculation (40/40/20 weights, normalization, honest errors)
// ---------------------------------------------------------------------------
test('5. Scorecard computation applies 40/40/20 weights, normalizes 50/50 without refusals, and never masks errors', () => {
  const cases = make20TestCases().slice(0, 4);
  const baseCheck = {
    detectedRefusal: false,
    refusalMatchPassed: true,
    expectedFactsTotal: 1,
    expectedFactsMatched: ['20 business days'],
    expectedFactsMissing: [],
    factCoverageRatio: 1,
    citedSourcesInAnswer: ['hr-leave-policy.txt'],
    expectedSourceMatched: true,
    notes: [],
  };

  const makeRes = (
    id: string,
    status: EvaluationTestCaseResult['status'],
    g: number,
    c: number,
    r: number | null
  ): EvaluationTestCaseResult => ({
    testCaseId: id,
    question: 'Q',
    category: r !== null ? 'out_of_scope' : 'answerable',
    difficulty: 'easy',
    expectedBehavior: 'B',
    expectedKeyFacts: [],
    expectedSourceDocument: null,
    expectedSupportingEvidence: '',
    expectedRefusal: r !== null,
    status,
    actualAnswer: status === 'passed' ? 'Answer' : '',
    retrievedEvidence: [],
    sourcesRetrieved: [],
    toolsUsed: [],
    deterministicChecks: baseCheck,
    judge:
      status === 'passed' || status === 'failed'
        ? {
            groundingScore: g,
            groundingExplanation: 'G',
            correctnessScore: c,
            correctnessExplanation: 'C',
            refusalScore: r,
            refusalApplicable: r !== null,
            refusalExplanation: r !== null ? 'R' : 'N/A',
            supportingEvidence: '',
            failureReasons: [],
            deterministicOverridesApplied: [],
          }
        : null,
    failureReason: '',
    executedAt: '2026-02-01T10:00:00.000Z',
    durationMs: 10,
  });

  // Case A: 40/40/20 with 1 error and 1 skipped — errors do NOT count as 100%, grounding=80, correctness=80, refusal=60 -> 0.4*80 + 0.4*80 + 0.2*60 = 76
  const scA = computeEvaluationScorecard(cases, [
    makeRes('TC-001', 'passed', 5, 5, null),
    makeRes('TC-002', 'passed', 3, 3, 3),
    makeRes('TC-003', 'error', 0, 0, null),
    makeRes('TC-004', 'skipped', 0, 0, null),
  ]);
  assert.equal(scA.groundingScore, 80);
  assert.equal(scA.correctnessScore, 80);
  assert.equal(scA.refusalQualityScore, 60);
  assert.equal(scA.overallScore, 76);
  assert.equal(scA.counts.errorTests, 1);
  assert.equal(scA.counts.skippedTests, 1);
  assert.equal(scA.counts.evaluatedTests, 2);

  // Case B: No refusal cases -> normalized 50/50 (Grounding 100%, Correctness 80% -> 90%)
  const scB = computeEvaluationScorecard(cases.slice(0, 2), [
    makeRes('TC-001', 'passed', 5, 4, null),
    makeRes('TC-002', 'passed', 5, 4, null),
  ]);
  assert.equal(scB.refusalScoreStatus, 'unavailable');
  assert.deepEqual(scB.weightsUsed, { grounding: 0.5, correctness: 0.5, refusal: 0 });
  assert.equal(scB.overallScore, 90);
});

// ---------------------------------------------------------------------------
// 6. Failure classification sanitization, surgical patching, and max 3 iterations guard
// ---------------------------------------------------------------------------
test('6. Optimizer sanitizes changes, applies surgical patches, stops on regression, and enforces max 3 iterations', () => {
  assert.equal(MAX_OPTIMIZATION_ITERATIONS, 3);
  const project = makeBaseProject();
  const baseDef = makeValidAgentDefinition();
  const validCases = make20TestCases();

  const evalDataset: EvaluationDatasetVersion = {
    version: 1,
    agentVersion: 1,
    agentName: baseDef.agentName,
    promptVersion: 'v1',
    createdAt: '2026-02-01T10:00:00.000Z',
    updatedAt: '2026-02-01T10:00:00.000Z',
    source: 'generated',
    documentAnalysisSummary: '',
    testCases: validCases,
    validation: {
      valid: true,
      errors: [],
      warnings: [],
      checkedAt: '2026-02-01T10:00:00.000Z',
      stats: {
        total: 20,
        byCategory: { answerable: 10, out_of_scope: 5, edge_case: 5 },
        byDifficulty: { easy: 4, medium: 8, hard: 8 },
        duplicatePairs: 0,
      },
    },
  };

  // Check sanitizeProposedChanges rejects disallowed fieldPath and invalid test IDs
  const proposed = sanitizeProposedChanges(
    [
      {
        fieldPath: 'tools.csv_lookup', // disallowed path
        failureCategoriesAddressed: ['retrieval_miss'],
        affectedTestIds: ['TC-001'],
        proposedValueJson: 'true',
        reason: 'Should be filtered out.',
      },
      {
        fieldPath: 'knowledgeConfig.topK',
        failureCategoriesAddressed: ['retrieval_miss'],
        affectedTestIds: ['TC-001', 'NON-EXISTENT'],
        proposedValueJson: '8',
        reason: 'Increase topK to capture leave subsections.',
      },
    ],
    baseDef,
    new Set(['TC-001'])
  );
  assert.equal(proposed.length, 1);
  assert.equal(proposed[0].fieldPath, 'knowledgeConfig.topK');
  assert.deepEqual(proposed[0].affectedTestIds, ['TC-001']);
  assert.equal(proposed[0].proposedValue, 8);

  proposed[0].approvalStatus = 'approved';
  const patchRes = applySurgicalPatches(project, baseDef, proposed);
  assert.equal(patchRes.validation.valid, true);
  assert.equal(patchRes.newDefinition.knowledgeConfig.topK, 8);

  // Enforce max 3 iterations guard inside applyApprovedChangesAndPrepareRerun
  const runProject: AgentProject = {
    ...project,
    agentConfig: {
      currentVersion: 1,
      savedVersion: 1,
      savedAt: '2026-02-01T10:00:00.000Z',
      versions: [
        {
          version: 1,
          createdAt: '2026-02-01T10:00:00.000Z',
          updatedAt: '2026-02-01T10:00:00.000Z',
          source: 'generated',
          notes: '',
          definition: baseDef,
          validation: {
            valid: true,
            errors: [],
            warnings: [],
            checkedAt: '2026-02-01T10:00:00.000Z',
          },
        },
      ],
    },
    evaluation: {
      currentVersion: 1,
      savedVersion: 1,
      savedAt: '2026-02-01T10:00:00.000Z',
      versions: [evalDataset],
    },
  };

  const prevSnap = {
    overallScore: 70,
    groundingScore: 70,
    correctnessScore: 70,
    refusalQualityScore: 70,
    refusalScoreStatus: 'available' as const,
    passedTests: 14,
    failedTests: 6,
    errorTests: 0,
    skippedTests: 0,
    totalTests: 20,
  };

  const optRunIter4: OptimizationRunRecord = {
    optimizationRunId: 'opt-test',
    projectId: runProject.id,
    baselineAgentVersion: 1,
    baselineDatasetVersion: 1,
    baselineEvaluationRunId: 'run-base',
    baselineScorecard: prevSnap,
    currentAgentVersion: 1,
    currentEvaluationRunId: 'run-base',
    currentScorecard: prevSnap,
    maxIterations: 3,
    status: 'in_progress',
    stoppingReason: null,
    stoppingDetail: '',
    startedAt: '2026-02-01T10:00:00.000Z',
    updatedAt: '2026-02-01T10:00:00.000Z',
    completedAt: null,
    iterations: [
      {
        iterationNumber: 4,
        status: 'awaiting_approval',
        sourceEvaluationRunId: 'run-base',
        baseAgentVersion: 1,
        newAgentVersion: null,
        rerunEvaluationRunId: null,
        analyzedAt: '2026-02-01T10:00:00.000Z',
        appliedAt: null,
        completedAt: null,
        analysisSummary: 'Summary',
        failuresAnalyzedCount: 1,
        failureClassifications: [],
        proposedChanges: proposed,
        appliedChangesSummary: [],
        previousScorecard: prevSnap,
        newScorecard: null,
        scoreDelta: { overall: null, grounding: null, correctness: null, refusalQuality: null },
        remainingFailureCount: null,
        remainingFailedTestIds: [],
        decisionReason: '',
      },
    ],
  };

  assert.throws(
    () => applyApprovedChangesAndPrepareRerun(runProject, optRunIter4, 4),
    /Maximum of 3 optimization iterations strictly enforced/i
  );

  // Verify finalizeOptimizationIteration detects score regression honestly
  const regressedEvalRun: EvaluationRunRecord = {
    runId: 'run-iter3',
    projectId: runProject.id,
    agentName: baseDef.agentName,
    agentVersion: 2,
    datasetVersion: 1,
    status: 'completed',
    startedAt: '2026-02-01T10:05:00.000Z',
    updatedAt: '2026-02-01T10:06:00.000Z',
    completedAt: '2026-02-01T10:06:00.000Z',
    currentTestCaseId: null,
    totalTests: 20,
    testCasesSnapshot: validCases,
    results: [
      {
        testCaseId: 'TC-001',
        question: validCases[0].question,
        category: 'answerable',
        difficulty: 'easy',
        expectedBehavior: validCases[0].expectedBehavior,
        expectedKeyFacts: validCases[0].expectedKeyFacts,
        expectedSourceDocument: validCases[0].expectedSourceDocument,
        expectedSupportingEvidence: validCases[0].supportingEvidence,
        expectedRefusal: false,
        status: 'failed',
        actualAnswer: 'Incomplete response',
        retrievedEvidence: [],
        sourcesRetrieved: [],
        toolsUsed: [],
        deterministicChecks: {
          detectedRefusal: false,
          refusalMatchPassed: true,
          expectedFactsTotal: 2,
          expectedFactsMatched: [],
          expectedFactsMissing: validCases[0].expectedKeyFacts,
          factCoverageRatio: 0,
          citedSourcesInAnswer: [],
          expectedSourceMatched: false,
          notes: [],
        },
        judge: {
          groundingScore: 2,
          groundingExplanation: 'Insufficient support.',
          correctnessScore: 2,
          correctnessExplanation: 'Missing facts.',
          refusalScore: null,
          refusalApplicable: false,
          refusalExplanation: 'N/A',
          supportingEvidence: '',
          failureReasons: ['Missing key facts'],
          deterministicOverridesApplied: [],
        },
        failureReason: 'Missing key facts',
        executedAt: '2026-02-01T10:06:00.000Z',
        durationMs: 120,
      },
    ],
    scorecard: {
      overallScore: 65,
      groundingScore: 65,
      correctnessScore: 65,
      refusalQualityScore: 65,
      refusalScoreStatus: 'available',
      weightsUsed: { grounding: 0.4, correctness: 0.4, refusal: 0.2 },
      formulaText: '',
      groundingFormulaText: '',
      correctnessFormulaText: '',
      refusalFormulaText: '',
      counts: {
        totalTests: 20,
        evaluatedTests: 20,
        passedTests: 13,
        failedTests: 7,
        errorTests: 0,
        skippedTests: 0,
        pendingTests: 0,
        groundingTestsUsed: 20,
        correctnessTestsUsed: 20,
        refusalTestsUsed: 5,
      },
      byCategory: {} as EvaluationRunRecord['scorecard']['byCategory'],
    },
    runErrors: [],
  };

  const optRunIter1: OptimizationRunRecord = {
    ...optRunIter4,
    iterations: [
      {
        ...optRunIter4.iterations[0],
        iterationNumber: 1,
        status: 'rerunning',
        newAgentVersion: 2,
        rerunEvaluationRunId: 'run-iter3',
      },
    ],
  };
  const projectWithRerun: AgentProject = {
    ...runProject,
    evaluationRuns: [regressedEvalRun],
  };
  const finalized = finalizeOptimizationIteration(projectWithRerun, optRunIter1, 1);
  assert.equal(finalized.status, 'completed');
  assert.equal(finalized.stoppingReason, 'score_did_not_improve');
});

// ---------------------------------------------------------------------------
// 7. Honest report generation & PDF output
// ---------------------------------------------------------------------------
test('7. Report builder marks missing stages Not Available, validates honesty rules, and generates valid PDF', () => {
  const partialProject = makeBaseProject({
    intakeInterview: null,
    agentConfig: null,
    evaluation: null,
    evaluationRuns: [],
    optimization: null,
  });

  const report = buildDeterministicReportData(partialProject, 1);
  assert.equal(report.completenessStatus, 'partial');
  assert.ok(report.missingArtifacts.includes('Generated Agent Definition'));
  assert.ok(report.missingArtifacts.includes('Evaluation Run Results'));
  assert.equal(report.baselineEvaluation.availability, 'not_available');
  assert.equal(report.baselineEvaluation.scorecard.overallScore, null);
  assert.equal(report.optimizationHistory.availability, 'not_run');
  assert.equal(report.validation.valid, true);

  // Validation must catch contradictory 100% score if failures > 0
  const dishonestReport = structuredClone(report);
  dishonestReport.baselineEvaluation.scorecard.overallScore = 100;
  dishonestReport.baselineEvaluation.scorecard.failedTests = 2;
  dishonestReport.baselineEvaluation.scorecard.evaluatedTests = 20;
  const badValidation = validateReportVersion(dishonestReport);
  assert.equal(badValidation.valid, false);

  const pdfBuffer = generateReportPdfBuffer(report);
  assert.ok(pdfBuffer.length > 500);
  assert.equal(pdfBuffer.subarray(0, 8).toString('ascii'), '%PDF-1.4');
  assert.ok(pdfBuffer.toString('ascii').includes('%%EOF'));
});

// ---------------------------------------------------------------------------
// 8. CSV lookup tool execution and security boundary
// ---------------------------------------------------------------------------
test('8. CSV lookup tool returns accurate normal & zero-stock rows and blocks unauthorized/cross-project CSV access', async () => {
  const def = makeValidAgentDefinition();
  def.tools = def.tools.map((t) =>
    t.id === 'csv_lookup' ? { ...t, selected: true } : t
  );

  const csvDoc: StoredExtractedDocument = {
    documentId: 'doc-csv-1',
    projectId: 'proj-ship',
    documentName: 'spare-parts-inventory.csv',
    fileType: 'csv',
    sizeBytes: 1200,
    parseStatus: 'parsed',
    csvHeaders: [
      'Part ID',
      'Part name',
      'Vessel',
      'Available quantity',
      'Reorder level',
      'Unit price',
      'Supplier',
      'Lead time days',
    ],
    csvRowCount: 2,
    extractedText: [
      'Columns (8): Part ID, Part name, Vessel, Available quantity, Reorder level, Unit price, Supplier, Lead time days',
      'Row 1: Part ID: SP-1001 | Part name: Main Engine Fuel Injector Assembly | Vessel: MV Pacific Meridian | Available quantity: 4 | Reorder level: 3 | Unit price: 1450.00 | Supplier: Nordic Marine Propulsion AB | Lead time days: 14',
      'Row 2: Part ID: SP-1003 | Part name: Turbocharger Rotor Bearing Set | Vessel: MV Pacific Meridian | Available quantity: 0 | Reorder level: 2 | Unit price: 3200.00 | Supplier: Nordic Marine Propulsion AB | Lead time days: 21',
    ].join('\n'),
  };

  const resNormal = await executeSelectedToolForAgent(
    def,
    'csv_lookup',
    { documentName: 'spare-parts-inventory.csv', column: 'Part ID', query: 'SP-1001' },
    [csvDoc]
  );
  assert.equal(resNormal.status, 'success');
  const outNormal = resNormal.output as { matchedRows: Array<Record<string, string>> };
  const rows1 = outNormal.matchedRows;
  assert.equal(rows1.length, 1);
  assert.equal(rows1[0]['Available quantity'], '4');
  assert.equal(rows1[0]['Unit price'], '1450.00');

  const resZero = await executeSelectedToolForAgent(
    def,
    'csv_lookup',
    { documentName: 'spare-parts-inventory.csv', column: 'Part ID', query: 'SP-1003' },
    [csvDoc]
  );
  assert.equal(resZero.status, 'success');
  const outZero = resZero.output as { matchedRows: Array<Record<string, string>> };
  const rows2 = outZero.matchedRows;
  assert.equal(rows2.length, 1);
  assert.equal(rows2[0]['Available quantity'], '0');

  // Cross-project / unknown CSV filename rejected
  const resBlocked = await executeSelectedToolForAgent(
    def,
    'csv_lookup',
    { documentName: 'other-project-secrets.csv', query: 'SP-1001' },
    [csvDoc]
  );
  assert.equal(resBlocked.status, 'error');
  assert.match(resBlocked.errorMessage ?? '', /does not belong to this project/i);

  // Unselected tool rejected
  const noToolDef = makeValidAgentDefinition();
  const resUnselected = await executeSelectedToolForAgent(
    noToolDef,
    'csv_lookup',
    { documentName: 'spare-parts-inventory.csv', query: 'SP-1001' },
    [csvDoc]
  );
  assert.equal(resUnselected.status, 'error');
  assert.match(resUnselected.errorMessage ?? '', /Unselected or unauthorized tool/i);
});

// ---------------------------------------------------------------------------
// 9. Project data isolation & path confinement
// ---------------------------------------------------------------------------
test('9. Storage enforces path traversal guards and strict per-project document isolation', async () => {
  assert.equal(MAX_FILES_PER_PROJECT, 10);

  await assert.rejects(() => getProjectById('../../etc/passwd'), /Invalid project ID format/i);
  await assert.rejects(
    () => getExtractedDocumentText('../secret'),
    /Invalid document ID format/i
  );

  // Per-project retrieval isolation in runtime chunker
  const projectADocs: StoredExtractedDocument[] = [
    {
      documentId: 'a1',
      projectId: 'proj-a',
      documentName: 'hr-leave-policy.txt',
      fileType: 'txt',
      sizeBytes: 120,
      parseStatus: 'parsed',
      extractedText: 'Employees receive 20 business days of annual paid leave per year.',
    },
  ];
  const def = makeValidAgentDefinition();
  const hitA = retrieveDocumentChunks(projectADocs, 'annual paid leave days', def.knowledgeConfig);
  assert.ok(hitA.length > 0);
  const missB = retrieveDocumentChunks(projectADocs, 'SP-1003 Turbocharger Rotor Bearing Set', def.knowledgeConfig);
  assert.equal(missB.length, 0);

  // Persistent storage isolation across two projects (cleaned up in finally)
  let proj1Id: string | null = null;
  let proj2Id: string | null = null;
  try {
    const proj1 = await createProject({
      name: 'Unit Test Isolation A',
      domain: 'HR',
      targetAudience: 'Staff',
      responseTone: 'Clear',
      brief: 'Isolation test project A validating document separation.',
      files: [
        {
          originalName: 'alpha-only.txt',
          mimeType: 'text/plain',
          sizeBytes: 32,
          buffer: Buffer.from('Alpha unique leave token 99182', 'utf-8'),
        },
      ],
    });
    proj1Id = proj1.id;

    const proj2 = await createProject({
      name: 'Unit Test Isolation B',
      domain: 'Maritime',
      targetAudience: 'Engineers',
      responseTone: 'Technical',
      brief: 'Isolation test project B validating document separation.',
      files: [
        {
          originalName: 'beta-only.txt',
          mimeType: 'text/plain',
          sizeBytes: 34,
          buffer: Buffer.from('Beta unique marine token 77412', 'utf-8'),
        },
      ],
    });
    proj2Id = proj2.id;

    const docs1 = await getProjectExtractedDocuments(proj1.id);
    const docs2 = await getProjectExtractedDocuments(proj2.id);
    assert.deepEqual(
      docs1.map((d) => d.documentName),
      ['alpha-only.txt']
    );
    assert.deepEqual(
      docs2.map((d) => d.documentName),
      ['beta-only.txt']
    );
  } finally {
    if (proj1Id) await deleteProject(proj1Id);
    if (proj2Id) await deleteProject(proj2Id);
  }
});

// ---------------------------------------------------------------------------
// 10. Gemini API configuration & error/retry handling guards
// ---------------------------------------------------------------------------
test('10. Gemini helper validates missing API key cleanly and detects transient rate-limit errors', () => {
  const originalKey = process.env.GEMINI_API_KEY;
  try {
    delete process.env.GEMINI_API_KEY;
    assert.equal(isGeminiConfigured(), false);
    assert.throws(() => getGeminiClient(), /GEMINI_API_KEY is not configured on the server/i);

    process.env.GEMINI_API_KEY = 'MY_GEMINI_API_KEY';
    assert.equal(isGeminiConfigured(), false);
    assert.throws(() => getGeminiClient(), /GEMINI_API_KEY is not configured on the server/i);
  } finally {
    if (originalKey !== undefined) {
      process.env.GEMINI_API_KEY = originalKey;
    } else {
      delete process.env.GEMINI_API_KEY;
    }
  }

  assert.equal(isTransientGeminiError(new Error('429 RESOURCE_EXHAUSTED')), true);
  assert.equal(isTransientGeminiError(new Error('503 UNAVAILABLE: high demand')), true);
  assert.equal(isTransientGeminiError(new Error('400 INVALID_ARGUMENT')), false);

  const formattedTransient = formatGeminiError(
    new Error('429 RESOURCE_EXHAUSTED'),
    'Fallback'
  );
  assert.match(formattedTransient.message, /temporarily unavailable/i);
});

