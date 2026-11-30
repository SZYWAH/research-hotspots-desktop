import fs from "node:fs";
import { createHash } from "node:crypto";
import path from "node:path";
import process from "node:process";

const root = process.cwd();
const docsRoot = path.join(root, "docs");
const requiredDocs = [
  "PROJECT.md",
  "ROADMAP.md",
  "STATUS.md",
  "ARCHITECTURE.md",
  "DECISIONS.md",
  "DEVELOPMENT.md",
];

const checks = [];
const addCheck = (name, passed, detail) => {
  checks.push({ name, passed: Boolean(passed), detail });
};

const readDoc = (name) => {
  const filePath = path.join(docsRoot, name);
  const exists = fs.existsSync(filePath);
  addCheck(`document exists: ${name}`, exists, filePath);
  return exists ? fs.readFileSync(filePath, "utf8") : "";
};

const docs = Object.fromEntries(requiredDocs.map((name) => [name, readDoc(name)]));

const requireText = (name, pattern, description) => {
  const value = docs[name] ?? "";
  const passed = typeof pattern === "string" ? value.includes(pattern) : pattern.test(value);
  addCheck(`${name}: ${description}`, passed, String(pattern));
};

const readEvidenceJson = (fileName) => {
  const filePath = path.join(docsRoot, "evidence", fileName);
  try {
    const value = JSON.parse(fs.readFileSync(filePath, "utf8"));
    addCheck(`evidence JSON parses: ${fileName}`, true, filePath);
    return value;
  } catch (error) {
    addCheck(`evidence JSON parses: ${fileName}`, false, String(error));
    return null;
  }
};

const readingActionsR2 = readEvidenceJson("sidera-agent-reading-actions-r2-2026-10-05.json");
const projectEvidenceR3 = readEvidenceJson("sidera-agent-project-evidence-r3-2026-10-05.json");
addCheck("Agent project evidence R3 executes production mock checks without promoting unaccepted R2/native gates",
  projectEvidenceR3?.automaticVerification?.projectEvidence?.status === "PASS"
    && projectEvidenceR3.automaticVerification.projectEvidence.groups === 24
    && projectEvidenceR3?.userAcceptanceFeedback?.text === "尚未验收"
    && projectEvidenceR3?.acceptance?.developmentNativeAcceptance === "UNVERIFIED"
    && projectEvidenceR3?.acceptance?.answerQuality === "UNVERIFIED"
    && projectEvidenceR3?.acceptance?.performance === "UNVERIFIED",
  "production SQL and callbacks/JSX mocked; user did not accept R2 or native R3");
addCheck("Agent project evidence R3 retains read-only storage and single-composer reuse",
  projectEvidenceR3?.implementation?.pageSize === 30
    && projectEvidenceR3?.implementation?.readOnlyProjectQueryCommands?.length === 2
    && projectEvidenceR3?.implementation?.missingStorageCreatesDatabase === false
    && projectEvidenceR3?.implementation?.fullTextOrAnchorResolutionDuringList === false
    && projectEvidenceR3?.implementation?.questionAutomaticallySent === false
    && projectEvidenceR3?.implementation?.storedRecordIsCurrentTurnReadOrVerified === false
    && projectEvidenceR3?.implementation?.draftAndScopeUpdatedAtomically === true
    && projectEvidenceR3?.boundaries?.evidenceSchemaVersionChanged === false
    && projectEvidenceR3?.boundaries?.paidModelCalls === 0,
  "no database preparation, fulltext scan, automatic model call or saved-record evidence promotion");
addCheck("Agent project evidence R3 bounds requests and separates core/build checks from native acceptance",
  projectEvidenceR3?.implementation?.listAndDetailTimeoutSeconds === 15
    && projectEvidenceR3?.implementation?.questionPreparationTimeoutSeconds === 60
    && projectEvidenceR3?.implementation?.oneMountedTool === true
    && projectEvidenceR3?.automaticVerification?.rustTests?.status === "PASS"
    && projectEvidenceR3?.automaticVerification?.rustTests?.executed === 5
    && projectEvidenceR3?.automaticVerification?.rustTests?.passed === 5
    && projectEvidenceR3?.automaticVerification?.rustTests?.exitCode === 0
    && projectEvidenceR3?.automaticVerification?.rustTests?.singleTask === true
    && projectEvidenceR3?.automaticVerification?.rustTests?.offline === true
    && projectEvidenceR3?.automaticVerification?.rustTests?.lowestSampledAvailableGiB >= 2
    && projectEvidenceR3?.automaticVerification?.rustTests?.stoppedForMemory === false
    && projectEvidenceR3?.automaticVerification?.rustTests?.tauriHostRun === false
    && projectEvidenceR3?.acceptance?.desktopCommandCompilation === "PASS"
    && projectEvidenceR3?.acceptance?.developmentBackendUpdated === true,
  "five approved core tests and desktop compilation passed; native gates remain independent");
addCheck("Agent project evidence R3 records guarded development build and exact fresh-window launch only",
  projectEvidenceR3?.automaticVerification?.developmentBuild?.status === "PASS"
    && projectEvidenceR3?.automaticVerification?.developmentBuild?.exitCode === 0
    && projectEvidenceR3?.automaticVerification?.developmentBuild?.singleTask === true
    && projectEvidenceR3?.automaticVerification?.developmentBuild?.offline === true
    && projectEvidenceR3?.automaticVerification?.developmentBuild?.lowestSampledAvailableGiB >= 2
    && projectEvidenceR3?.automaticVerification?.developmentBuild?.stoppedForMemory === false
    && projectEvidenceR3?.automaticVerification?.developmentBuild?.desktopCommandWrappersCompiled === true
    && /^[a-f0-9]{64}$/.test(projectEvidenceR3?.automaticVerification?.developmentBuild?.executableSha256 ?? "")
    && projectEvidenceR3?.developmentLifecycle?.exactFreshExecutablePathVerified === true
    && projectEvidenceR3?.developmentLifecycle?.nativeWindowHandle > 0
    && projectEvidenceR3?.developmentLifecycle?.nativeResponding === true
    && projectEvidenceR3?.developmentLifecycle?.existingIsolatedLibraryBound === true
    && projectEvidenceR3?.developmentLifecycle?.libraryCopyReadOnlyPreflightPaperCount === 25463
    && projectEvidenceR3?.developmentLifecycle?.questionAutomaticallySent === false
    && projectEvidenceR3?.developmentLifecycle?.nativeFunctionalityTested === false
    && projectEvidenceR3?.developmentFrontend?.newModuleHttpStatus?.length === 3
    && projectEvidenceR3.developmentFrontend.newModuleHttpStatus.every((item) => item.status === 200 && item.newInterfacePresent === true)
    && projectEvidenceR3?.boundaries?.productionBuild === false
    && projectEvidenceR3?.boundaries?.gpuStressOrPerformanceMeasurement === false,
  "single-job offline build and loopback modules/fresh window passed; no native flow, model call, installer or GPU benchmark");
for (const name of ["PROJECT.md", "ROADMAP.md", "STATUS.md"]) {
  requireText(name, "Agent 研究工作区 R3", "project evidence R3 source work is tracked");
  requireText(name, "DEVELOPMENT BUILD PASS / DEVELOPMENT WINDOW LAUNCH PASS", "approved fresh development update is separate from native acceptance");
  requireText(name, "尚未验收", "user's unaccepted baseline is preserved");
}
addCheck("Agent reading R2 has real-handler mock checks without upgrading native or quality acceptance",
  readingActionsR2?.automaticVerification?.readingActions?.status === "PASS"
    && readingActionsR2.automaticVerification.readingActions.groups === 26
    && readingActionsR2?.acceptance?.readingActionsNative === "UNVERIFIED"
    && readingActionsR2?.acceptance?.answerQuality === "UNVERIFIED"
    && readingActionsR2?.acceptance?.performance === "UNVERIFIED"
    && readingActionsR2?.boundaries?.paidModelCalls === 0,
  "production functions and JSX are tested; native/provider/quality/performance remain independent");
addCheck("Agent reading R2 preserves draft, scope, explicit saves and backend boundaries",
  readingActionsR2?.implementation?.preparedDraftAutomaticallySent === false
    && readingActionsR2?.implementation?.draftIntentPersistent === false
    && readingActionsR2?.implementation?.draftAndScopeAcceptedAtomically === true
    && readingActionsR2?.implementation?.citationConsumedBeforeActualPositioning === false
    && readingActionsR2?.implementation?.modelAnswerAutoSavedAsOriginalEvidence === false
    && readingActionsR2?.boundaries?.backendEventsSchemaModelDependenciesChanged === false,
  "one composer, one-shot transient reading intent, exact citation and explicit original-evidence store");
for (const name of ["PROJECT.md", "ROADMAP.md", "STATUS.md"]) {
  requireText(name, "Agent 研究工作区 R2", "reading R2 implementation is tracked");
  requireText(name, "ANSWER QUALITY UNVERIFIED", "reading R2 has not claimed provider answer quality");
}

const artSample = readEvidenceJson("sidera-stage8-r2-art-sample-2026-09-23.json");
const deepSpaceGateA = readEvidenceJson("sidera-stage8-r2-deep-space-gate-a-2026-09-24.json");
const gateAClarity = readEvidenceJson("sidera-stage8-r2-gate-a-clarity-2026-09-24.json");
addCheck("Gate A clarity is isolated from live pipeline and user approval",
  gateAClarity?.acceptance?.automatedTechnical === "PASS"
    && gateAClarity?.acceptance?.staticVisual === "UNVERIFIED"
    && gateAClarity?.acceptance?.performance === "UNVERIFIED"
    && gateAClarity?.boundaries?.livePipelineChanged === false
    && gateAClarity?.boundaries?.newAnimationEnabled === false
    && gateAClarity?.implementation?.additionalVertexAttributes === 0,
  "GPU carrier budget fixed; static clarity remains separate from user visual and performance acceptance");
addCheck("Gate A clarity screenshots exist and same-camera AB distances agree",
  gateAClarity?.browserObservation?.screenshots?.length === 6
    && gateAClarity.browserObservation.screenshots.every((name) => fs.existsSync(path.join(
      docsRoot, "evidence", gateAClarity.browserObservation.screenshotsDirectory, name)))
    && ["primary1920x1080", "global1920x1080"].every((key) => {
      const pair = gateAClarity?.browserObservation?.[key];
      return pair && pair.beforeDistance === pair.afterDistance && pair.settledOverlapCount === 0;
    }),
  "six original-size images; no claim that fewer points means user visual approval");
for (const name of ["PROJECT.md", "ROADMAP.md", "STATUS.md"]) {
  requireText(name, "STATIC VISUAL UNVERIFIED", "phase-6 Gate A is not user-approved");
  requireText(name, "WAITING GATE A APPROVAL", "motion gates wait for static art approval");
}
addCheck("phase-6 recovered technical checks do not imply user visual approval",
  deepSpaceGateA?.verification?.automatedTechnical === "PASS"
    && deepSpaceGateA?.verification?.staticVisual === "UNVERIFIED"
    && deepSpaceGateA?.resourceSafety?.historicalHoldPreserved === true
    && deepSpaceGateA?.resourceSafety?.resumedMemoryGiBSamples?.every((value) => value >= 2)
    && deepSpaceGateA?.boundaries?.livePipelineChanged === false
    && deepSpaceGateA?.boundaries?.newOrbitAndSelfRotationEnabled === false,
  "resource hold preserved; resumed checks, static user gate unverified, B/C and live integration not started");
addCheck("phase-6 screenshots and rendered-camera coverage have separate evidence",
  deepSpaceGateA?.browserObservation?.primaryCoverageP90 >= 0.50
    && deepSpaceGateA?.browserObservation?.primaryCoverageP90 <= 0.60
    && deepSpaceGateA?.browserObservation?.identityReplacementCount === 0
    && deepSpaceGateA?.browserObservation?.screenshots?.length === 4
    && deepSpaceGateA.browserObservation.screenshots.every((name) => fs.existsSync(path.join(
      docsRoot, "evidence", deepSpaceGateA.browserObservation.screenshotsDirectory, name)))
    && deepSpaceGateA?.verification?.performance === "UNVERIFIED",
  "four browser static images; not subjective art approval or performance acceptance");
for (const name of ["PROJECT.md", "ROADMAP.md", "STATUS.md"]) {
  requireText(name, "USER SAMPLE APPROVAL UNVERIFIED", "art sample visual gate remains user-owned");
  requireText(name, "WAITING USER SAMPLE APPROVAL", "live art integration waits for sample approval");
}
addCheck("art sample is real anonymous geometry with immutable semantic source",
  artSample?.fixture?.paperCount === 25463 && artSample?.fixture?.hotspotCount === 160
    && artSample?.fixture?.previewCount === 6401 && artSample?.fixture?.includesTextPathsCredentials === false,
  "real copy geometry, no paper text, database path or credentials");
addCheck("art sample projection evidence uses actual rendered camera",
  artSample?.browserObservation?.primaryCoverageP90 >= 0.50
    && artSample?.browserObservation?.primaryCoverageP90 <= 0.60
    && artSample?.browserObservation?.identityReplacementCount === 0,
  "real Three camera and uploaded particle positions, not solver-only fit");
addCheck("art sample screenshots exist without claiming native or performance acceptance",
  artSample?.browserObservation?.screenshots?.every((name) => fs.existsSync(path.join(
    docsRoot, "evidence", artSample.browserObservation.screenshotsDirectory, name)))
    && artSample?.acceptance?.developmentNativeAcceptance === "UNVERIFIED"
    && artSample?.acceptance?.pairedFixedCameraPerformance === "UNVERIFIED",
  "browser replay is not real modeling or paired native GPU performance");

const expectedUpdateDate = {
  "PROJECT.md": "2026-09-15",
  "ROADMAP.md": "2026-09-15",
  "STATUS.md": "2026-09-15",
  "DEVELOPMENT.md": "2026-09-09",
  "ARCHITECTURE.md": "2026-09-08",
  "DECISIONS.md": "2026-09-08",
};

for (const name of requiredDocs) {
  requireText(name, `更新时间：${expectedUpdateDate[name]}`, "current update date");
  requireText(name, "P1c-R2", "current native research and side browser package");
  requireText(name, "NATIVE SPLIT WORKSPACE UNVERIFIED", "native split workspace gate");
  requireText(name, "P1c-R3", "main window ownership repair package");
  requireText(name, "P2a", "file-first import review package");
  requireText(name, "P2a-R1", "WHU background search and native review package");
  requireText(name, "P2a-R2", "authoritative snapshot and cross-view continuity package");
  requireText(name, "NATIVE PARTIAL PASS / CROSS-VIEW CONTINUITY FAIL", "development 009 native partial-pass baseline");
  requireText(name, "NATIVE CONTINUITY UNVERIFIED", "development 010 native continuity gate");
  requireText(name, "P2b", "controlled main-library commit package");
  requireText(name, "开发 011", "development 011 controlled import package");
  requireText(name, "PRODUCT UNVERIFIED", "development 011 product gate");
  requireText(name, "NATIVE CONTROLLED IMPORT PASS", "development 011 native completion gate");
  requireText(name, "P2b-R1", "early v14 compatibility package");
  requireText(name, "开发 011-R1", "development 011-R1 compatibility package");
  requireText(name, "PRODUCT FAIL / SUPERSEDED", "development 011 native failure baseline");
  requireText(name, "known-precontract-v14", "known early v14 contract class");
  requireText(name, "unknown-invalid-v14", "unknown invalid v14 contract class");
  requireText(name, "开发 011-R2", "controlled import closure and explicit local search package");
  requireText(name, "NATIVE CONTROLLED IMPORT PARTIAL PASS", "native controlled import partial-pass fact");
  requireText(name, "NATIVE LOCAL SEARCH UNVERIFIED", "native explicit local-search gate");
  requireText(name, "NATIVE CONTROLLED IMPORT AND LOCAL SEARCH PASS", "combined controlled import and local-search completion gate");
  requireText(name, "开发 012 / F1a", "single-document immutable acquisition package");
  requireText(name, "documents-v1.sqlite", "independent immutable document ledger");
  requireText(name, "AcquisitionRecord", "document acquisition record model");
  requireText(name, "DocumentVersion", "immutable document version model");
  requireText(name, "NATIVE SINGLE-DOCUMENT ACQUISITION PASS", "single-document native completion gate");
  requireText(name, "开发 012-R2", "real dynamic startup first-frame package");
  requireText(name, "开发 012-R3", "post-import dynamic visual-source package");
  requireText(name, "NATIVE STARTUP PASS", "012-R3 actual Tauri startup gate");
  requireText(name, "USER VISUAL ACCEPTANCE UNVERIFIED", "remaining user visual acceptance boundary");
  requireText(name, "开发 013", "workbench first-screen and sustained-performance package");
  requireText(name, "NATIVE PERFORMANCE UNVERIFIED", "native workbench performance gate");
  requireText(name, "USER PERFORMANCE ACCEPTANCE UNVERIFIED", "development 013 historical evidence-snapshot boundary");
  requireText(name, "USER PERFORMANCE ACCEPTANCE PASS (BOUNDED)", "development 013 bounded user feedback");
  requireText(name, "开发 014", "institution workspace R1 package");
  requireText(name, "IMPLEMENTED / AUTOMATED TECHNICAL PASS / NATIVE AUTH PARTIAL PASS / NATIVE SEARCH TRUTH PARTIAL PASS / NATIVE UX PARTIAL PASS / USER EXPERIENCE PARTIAL PASS", "development 014 split native verification gates");
  requireText(name, "TEST-HOST UNAVAILABLE", "development 014 desktop test-host boundary");
  requireText(name, 'windows_subsystem = "windows"', "development 014 no-visible-CMD Windows entry boundary");
  requireText(name, "NATIVE AUTH PARTIAL PASS", "development 014 bounded native authentication observation");
  requireText(name, "开发 014-R3", "pure-black overlay, theory truth, and import notice repair package");
  requireText(name, "IMPLEMENTED / AUTOMATED TECHNICAL PASS / NATIVE APPEARANCE PASS (BOUNDED) / NATIVE INPUT OWNERSHIP HISTORICAL FAIL / INPUT FIX IMPLEMENTED / INPUT FIX NATIVE RETEST PASS / NATIVE LIBRARY AUTH FIRST-TRANSACTION RETEST PASS / NATIVE IMPORT READ PASS / USER INPUT+AUTH EXPERIENCE PASS_BOUNDED", "development 014-R3 historical input baseline, current retests, import-read, and bounded input/auth UX gates");
  requireText(name, "NATIVE APPEARANCE PASS (BOUNDED)", "development 014-R3 bounded native appearance fact");
  requireText(name, "NATIVE INPUT OWNERSHIP HISTORICAL FAIL", "development 014-R3 historical native input baseline");
  requireText(name, "INPUT FIX IMPLEMENTED", "development 014-R3 input repair implementation state");
  requireText(name, "INPUT FIX NATIVE RETEST PASS", "development 014-R3 post-repair native input retest gate");
  requireText(name, "FIRST-TRANSACTION HISTORICAL FAIL", "development 014-R3 personal-library first-transaction historical failure");
  requireText(name, "SECOND-ENTRY PASS_BOUNDED", "development 014-R3 personal-library second-entry bounded result");
  requireText(name, "FIRST-TRANSACTION RETEST PASS", "development 014-R3 repaired first-transaction native result");
  requireText(name, "59ms", "development 014-R3 native import history notice appearance timing");
  requireText(name, "+4003ms", "development 014-R3 native import history notice still-visible timing");
  requireText(name, "+8304ms", "development 014-R3 native import history notice dismissal timing");
  requireText(name, "50.8ms", "development 014-R3 successful import reread recovery timing");
  requireText(name, "USER INPUT+AUTH EXPERIENCE PASS_BOUNDED", "development 014-R3 bounded current input and authentication experience");
  requireText(name, "clientRequestId", "institution WebView visibility ordering fence");
  requireText(name, "开发 014-R4", "task-bound discovery authentication and search-truth hardening package");
  requireText(name, "IMPLEMENTED / AUTOMATED TECHNICAL PASS / NATIVE DISCOVERY AUTH PASS / NATIVE SEARCH TRUTH PARTIAL PASS / NATIVE UX PASS_BOUNDED", "development 014-R4 split native verification gates");
  requireText(name, "开发 014-R5", "fair multi-facet pagination and continuation-truth package");
  requireText(name, "IMPLEMENTED / AUTOMATED TECHNICAL PASS / NATIVE PAGINATION TRUTH PASS_BOUNDED / NATIVE SEARCH TRUTH PARTIAL PASS / NATIVE UX PASS_BOUNDED", "development 014-R5 bounded pagination, search-truth, and UX gates");
  requireText(name, "targetReached", "local result-target truth");
  requireText(name, "hasMore", "nullable remote-continuation truth");
  requireText(name, "observed", "observed retrieval-position basis");
  requireText(name, "synthesized", "synthesized retrieval-position basis");
  requireText(name, "开发 015", "native document reader R1 package");
  requireText(name, "IMPLEMENTED / AUTOMATED TECHNICAL PASS / NATIVE READER PASS (CODEX VISIBLE DESKTOP) / USER EXPERIENCE UNVERIFIED", "development 015 automated, visible-desktop, and user-experience gates");
  requireText(name, "document-derived-v1.sqlite", "independent rebuildable document-derived store");
  requireText(name, "user_version=2", "document-derived schema v2 contract");
  requireText(name, "active parse", "reader reopen active-parse recovery hardening");
  requireText(name, "document-reader-viewport", "single outer reader scroll owner");
  requireText(name, "CORS", "document protocol error-response visibility");
  requireText(name, /request_tasks|请求幂等历史/, "bounded research request-task history");
  requireText(name, "LRU 定向测试 1/1", "latest core request-task LRU targeted-test result");
  requireText(name, "sidera_pi_runtime_protocol", "unrelated desktop integration-target blocker");
  requireText(name, "sidera_rag", "first missing integration module");
  requireText(name, "sidera_stream_gate", "second missing integration module");
  requireText(name, "sidera_document_protocol::tests", "filtered desktop document-protocol lib-test scope");
  requireText(name, "0xC0000139 / STATUS_ENTRYPOINT_NOT_FOUND", "Windows desktop test-host exit status");
  requireText(name, "TaskDialogIndirect", "missing Windows test-host entry point");
  requireText(name, "协议断言", "document-protocol assertion boundary");
  requireText(name, "13 条既有 `dead_code` warning", "latest desktop cargo-check warning baseline");
  requireText(name, "开发 016", "document evidence workbench R2 package");
  requireText(name, "IMPLEMENTED / AUTOMATED TECHNICAL PASS / WINDOWS STANDALONE TEST HOST PASS / NATIVE EVIDENCE UX PASS / ROTATED TEXTLAYER FIX NATIVE RETEST PASS / NATIVE INDEX PASS / USER EXPERIENCE PASS", "development 016 complete automated, host, native, index, and user gates");
  requireText(name, "document-evidence-v1.sqlite", "non-rebuildable document evidence store");
  requireText(name, "user_version=4", "document-derived schema v4 index contract");
  requireText(name, "开发 017", "current OCR and document-evidence Agent package");
  requireText(name, "user_version=5", "document-derived schema v5 OCR contract");
  requireText(name, "selected-anchor / current-page / document-retrieval", "three turn-scoped document evidence modes");
  requireText(name, "IMPLEMENTED / AUTOMATED TECHNICAL PASS / NATIVE OCR PASS / USER OCR ACCEPTANCE PASS", "development 017-R1 implementation, native OCR, and user gates");
  requireText(name, "IMPLEMENTED / AUTOMATED TECHNICAL PASS / REAL PROVIDER EVIDENCE PASS / NATIVE AGENT UX PASS / USER EXPERIENCE PASS", "development 017-R2 verified provider, native, and user gates");
  requireText(name, "sidera-017-ocr-evidence-agent-2026-08-25.json", "development 017 canonical acceptance evidence");
  requireText(name, "PARTIAL / ADAPTER DEFERRED", "P1 adapter boundary");
  requireText(name, "WOS", "manual-only WOS boundary");
  requireText(name, "CNKI", "manual-only CNKI boundary");
  requireText(name, "Scopus", "manual-only Scopus boundary");
}

for (const name of ["STATUS.md", "DEVELOPMENT.md"]) {
  requireText(name, "117/117", "latest institution workspace audit count");
  requireText(name, "cargo check --tests", "supplemental integration-target boundary");
  requireText(name, "sidera_pi_runtime_protocol", "pre-existing integration module reference drift");
  requireText(name, "--no-run", "desktop lib test binary compile-only boundary");
  requireText(name, "P0/P1/P2=0", "independent close-verification review result");
}

for (const name of ["PROJECT.md", "ROADMAP.md", "STATUS.md"]) {
  requireText(name, "阶段 8-R1", "stage 8-R1 foundation status");
  requireText(
    name,
    "STAGE 8-R1 FOUNDATION IMPLEMENTED / AUTOMATED TECHNICAL PASS / CANVAS INTEGRATION UNVERIFIED",
    "stage 8-R1 automated and Canvas verification boundary",
  );
  requireText(
    name,
    "sidera-stage8-r1-foundation-2026-09-17.json",
    "stage 8-R1 foundation evidence link",
  );
}

const stage8R1FoundationEvidence = readEvidenceJson("sidera-stage8-r1-foundation-2026-09-17.json");
addCheck(
  "stage 8-R1 foundation keeps identity replacement at zero",
  stage8R1FoundationEvidence?.implementation?.visualState?.identityReplacementCount === 0,
  "stable paper identity must not be replaced before Canvas integration",
);
addCheck(
  "stage 8-R1 foundation preserves Canvas boundary",
  stage8R1FoundationEvidence?.verificationBoundaries?.canvasIntegration === "UNVERIFIED",
  "automated data ownership checks do not prove native Canvas integration",
);

for (const name of ["PROJECT.md", "ROADMAP.md", "STATUS.md"]) {
  requireText(name, "阶段 8-R1 第二阶段", "stage 8-R1 Canvas mapping status");
  requireText(
    name,
    "STAGE 8-R1 CANVAS MAPPING IMPLEMENTED / AUTOMATED TECHNICAL PASS / DEVELOPMENT NATIVE ACCEPTANCE UNVERIFIED",
    "stage 8-R1 Canvas mapping automated and native verification boundary",
  );
  requireText(
    name,
    "sidera-stage8-r1-canvas-mapping-2026-09-17.json",
    "stage 8-R1 Canvas mapping evidence link",
  );
}

const stage8R1CanvasEvidence = readEvidenceJson("sidera-stage8-r1-canvas-mapping-2026-09-17.json");
addCheck(
  "stage 8-R1 Canvas observer retains one render owner",
  stage8R1CanvasEvidence?.implementation?.canvasOwnership?.rendererPerObserver === 1
    && stage8R1CanvasEvidence?.implementation?.canvasOwnership?.canvasPerObserver === 1
    && stage8R1CanvasEvidence?.implementation?.canvasOwnership?.rafOwnerPerObserver === 1
    && stage8R1CanvasEvidence?.implementation?.canvasOwnership?.paperPointsPerObserver === 1,
  "the birth observer must reuse one renderer, Canvas, RAF owner, and paper Points layer",
);
addCheck(
  "stage 8-R1 exact snapshot handoff preserves camera ownership",
  stage8R1CanvasEvidence?.implementation?.handoff?.exactSnapshotIdRequired === true
    && stage8R1CanvasEvidence?.implementation?.handoff?.cameraReset === false,
  "formal handoff must require the committed snapshot without resetting the camera",
);
addCheck(
  "stage 8-R1 Canvas identity replacement remains zero",
  stage8R1CanvasEvidence?.automatedChecks?.some(
    (check) => check?.command === "pnpm audit:galaxy-birth-canvas"
      && check?.status === "PASS"
      && check?.identityReplacementCount === 0,
  ),
  "sampled preview papers must retain their stable particle identity",
);
addCheck(
  "stage 8-R1 preserves native and delivery boundaries",
  stage8R1CanvasEvidence?.verificationBoundaries?.developmentNativeAcceptance === "UNVERIFIED"
    && stage8R1CanvasEvidence?.developmentLaunch?.status === "PASS_BOUNDED"
    && stage8R1CanvasEvidence?.developmentLaunch?.existingUserLibraryTouched === false
    && stage8R1CanvasEvidence?.delivery?.isolatedDevelopmentAppStarted === true
    && stage8R1CanvasEvidence?.delivery?.userLibraryModified === false
    && stage8R1CanvasEvidence?.delivery?.installerBuilt === false
    && stage8R1CanvasEvidence?.delivery?.commitCreated === false
    && stage8R1CanvasEvidence?.delivery?.pushed === false,
  "automated Canvas checks must not be reported as native acceptance or delivery",
);

for (const name of ["PROJECT.md", "ROADMAP.md", "STATUS.md"]) {
  requireText(name, "阶段 8-R2", "stage 8-R2 incremental birth status");
  requireText(
    name,
    "STAGE 8-R2 INCREMENTAL BIRTH IMPLEMENTED / AUTOMATED TECHNICAL PASS / DEVELOPMENT NATIVE ACCEPTANCE UNVERIFIED / PERFORMANCE UNVERIFIED",
    "stage 8-R2 automated, native and performance boundary",
  );
  requireText(
    name,
    "sidera-stage8-r2-incremental-birth-2026-09-18.json",
    "stage 8-R2 incremental birth evidence link",
  );
}

const stage8R2Evidence = readEvidenceJson("sidera-stage8-r2-incremental-birth-2026-09-18.json");
addCheck(
  "stage 8-R2 publishes only atomic real-vector checkpoints",
  stage8R2Evidence?.implementation?.protocol?.layoutCheckpoint?.atomicBatchPublication === true
    && stage8R2Evidence?.implementation?.protocol?.layoutCheckpoint?.maximumProvisionalCheckpoints === 12
    && stage8R2Evidence?.implementation?.protocol?.layoutCheckpoint?.minimumIntervalMs === 500
    && stage8R2Evidence?.implementation?.protocol?.layoutCheckpoint?.minimumHotspotCount === 4
    && stage8R2Evidence?.implementation?.protocol?.layoutCheckpoint?.vectorsSentAcrossTauriEvents === false,
  "incremental layout must remain bounded, atomic and vector-private",
);
addCheck(
  "stage 8-R2 keeps one observer owner and stable identity",
  stage8R2Evidence?.implementation?.observer?.rendererPerObserver === 1
    && stage8R2Evidence?.implementation?.observer?.canvasPerObserver === 1
    && stage8R2Evidence?.implementation?.observer?.rafOwnerPerObserver === 1
    && stage8R2Evidence?.implementation?.observer?.paperPointsPerObserver === 1
    && stage8R2Evidence?.implementation?.identity?.identityReplacementCount === 0,
  "application fill must not create a second rendering owner or replace paper identity",
);
addCheck(
  "stage 8-R2 preserves native, performance and delivery boundaries",
  stage8R2Evidence?.verificationBoundaries?.developmentNativeAcceptance === "UNVERIFIED"
    && stage8R2Evidence?.verificationBoundaries?.modelingDurationRegressionWithin20Percent === "UNVERIFIED"
    && stage8R2Evidence?.verificationBoundaries?.checkpointPeakMemoryUnder256MiB === "UNVERIFIED"
    && stage8R2Evidence?.verificationBoundaries?.throughput25K100K === "UNVERIFIED"
    && stage8R2Evidence?.delivery?.userLibraryModified === false
    && stage8R2Evidence?.delivery?.installerBuilt === false
    && stage8R2Evidence?.delivery?.commitCreated === false
    && stage8R2Evidence?.delivery?.pushed === false,
  "automated incremental checks must not be reported as native, performance or delivery acceptance",
);

requireText("PROJECT.md", "## 最终目标", "final goal section");
requireText("DECISIONS.md", "D-167", "native input ownership and WebView visibility decision");
requireText("DECISIONS.md", "D-168", "task-bound discovery authentication and search-truth decision");
requireText("DECISIONS.md", "D-169", "immutable original and derived native-reader decision");
requireText("PROJECT.md", "M1.3g", "current work package");
requireText("PROJECT.md", "M1.3g-R9", "current repair package");
requireText("PROJECT.md", "M1.3g-R10", "single cruise resume package");
requireText("PROJECT.md", "M1.3h", "superseded dual focus package");
requireText("PROJECT.md", "M1.3i", "current explicit evidence focus package");
requireText("PROJECT.md", "M1.3j", "current direct focus package");
requireText("PROJECT.md", "M1.3l", "current dual immersive style package");
requireText("PROJECT.md", "M1.3m", "current unified spatial shell package");
requireText("PROJECT.md", "M1.3n", "current Agent run center package");
requireText("PROJECT.md", "M2.0a Pi 基础会话链路", "current Pi basic conversation package");
requireText("PROJECT.md", "M2.0b–R3", "completed M2.0b through R3 packages");
requireText("PROJECT.md", "M2.0b-R4", "current conversations, tools, and Liquid Glass package");
requireText("PROJECT.md", "M2.0b-R4-R1", "current conversation store and readiness repair package");
requireText("PROJECT.md", "M2.0b-R4-R2", "current background continuity and optical glass repair package");
requireText("PROJECT.md", "M2.0b-R4-R3", "current long-cache and true-streaming repair package");
requireText("PROJECT.md", "M2.0c-L0", "current WHU institution probe package");
requireText("PROJECT.md", "M2.0c-L0-R1", "current WHU official SSO repair package");
requireText("PROJECT.md", "M2.0c-L0-R2", "current WHU dynamic SSO configuration repair package");
requireText("PROJECT.md", "M2.0c-L1a", "current in-app institution session and search package");
requireText("PROJECT.md", "M2.0c-L1a-R1", "current in-app institution authentication repair package");
requireText("PROJECT.md", "M2.0c-L1a-R2", "current real institution popup and first-navigation repair package");
requireText("PROJECT.md", "M2.0c-L1a-R3", "current native institution closed-loop package");
requireText("PROJECT.md", "M2.0c-L1a-R3-R1", "current real institution search adapter package");
requireText("PROJECT.md", "M2.0c-L1a-R4", "current academic discovery and catalog downgrade package");
requireText("PROJECT.md", "P1b", "current native academic discovery closure package");
requireText("PROJECT.md", "P1b-R1", "task-bound academic result WebView repair package");
requireText("PROJECT.md", "P1b-R2", "managed discovery authentication and task resume package");
requireText("PROJECT.md", "开发 004 / P1c", "shared institution browser kernel package");
requireText("PROJECT.md", "开发 006 / P1c-R2", "native research and side browser package");
requireText("PROJECT.md", "开发 005 / P1c-R1", "previous popup and fixed viewport package");
requireText("PROJECT.md", "开发 007 / P1c-R3", "main window ownership repair package");
requireText("PROJECT.md", "开发 008 / P2a", "file-first import review package");
requireText("PROJECT.md", "开发 009 / P2a-R1", "WHU background search and native review package");
requireText("PROJECT.md", "开发 010 / P2a-R2", "authoritative snapshot and cross-view continuity package");
requireText("PROJECT.md", "开发 011 / P2b", "controlled main-library commit package");
requireText("PROJECT.md", "开发 011-R1 / P2b-R1", "early v14 compatibility package");
requireText("PROJECT.md", "whu-academic-discovery-v2", "background academic discovery connector");
requireText("PROJECT.md", "PARTIAL / ADAPTER DEFERRED", "P1 partial and adapter-deferred status");
requireText("PROJECT.md", "Sidera/import-review-v1.sqlite", "independent import review store");
requireText("PROJECT.md", "institution-shared-v1", "shared institution browser profile");
requireText("PROJECT.md", "外部 aTrust", "external aTrust session boundary");
requireText("PROJECT.md", "Sidera", "Agent product working name");
requireText("ROADMAP.md", "## 里程碑", "milestone section");
requireText("ROADMAP.md", "M1.3e 沉浸流动与理论恒星材质修订", "M1.3e stage");
requireText("ROADMAP.md", "M1.3f Agent 理论背景纵深与深空层次调整", "M1.3f stage");
requireText("ROADMAP.md", "M1.3g Agent 理论外围巡航与观测尺度恒星 LOD", "M1.3g stage");
requireText("ROADMAP.md", "M1.3g-R10", "R10 stage");
requireText("ROADMAP.md", "M1.3h 双背景动态语义聚焦闭环", "superseded M1.3h stage");
requireText("ROADMAP.md", "M1.3i Sidera 回答后显式证据聚焦", "current M1.3i stage");
requireText("ROADMAP.md", "M1.3j Sidera 一键直达聚焦与论文恒星近景", "current M1.3j stage");
requireText("ROADMAP.md", "M1.3k Sidera 桌面产品壳、启动页与默认入口", "current M1.3k stage");
requireText("ROADMAP.md", "M1.3l Sidera 双沉浸样式与流动知识星河", "current M1.3l stage");
requireText("ROADMAP.md", "M1.3l-R1 Sidera 全局星空导航壳", "current M1.3l-R1 stage");
requireText("ROADMAP.md", "M1.3m 统一星空外壳与空间页面", "current M1.3m stage");
requireText("ROADMAP.md", "M1.3m-R1 工作台可读性与全局控件安全区修订", "current M1.3m-R1 stage");
requireText("ROADMAP.md", "M1.3m-R3 科研星图顶部工具化、边缘导航与详情轨道修复", "frozen M1.3m-R3 stage");
requireText("ROADMAP.md", "已完成工作包：M1.3n Sidera Agent 运行中心", "completed M1.3n stage");
requireText("ROADMAP.md", "已完成工作包：M2.0b-R4-R3 Agent 长缓存默认与真实首段流式修复", "completed M2.0b-R4-R3 stage");
requireText("ROADMAP.md", "### 开发 006 / P1c-R2 原生研究双栏与侧边机构浏览器收口", "current P1c-R2 stage");
requireText("ROADMAP.md", "### 开发 007 / P1c-R3 主窗口所有权窄修", "main window ownership repair stage");
requireText("ROADMAP.md", "### 开发 009 / P2a-R1 武大后台检索连接器与原生审查闭环", "current background search and review stage");
requireText("ROADMAP.md", "### 开发 010 / P2a-R2 后台检索快照权威化与跨页连续性修复", "current authoritative snapshot and continuity stage");
requireText("ROADMAP.md", "### 前序开发 011 / P2b 受控主库提交与来源治理", "previous controlled main-library commit stage");
requireText("ROADMAP.md", "### 开发 011-R1 / P2b-R1 早期 v14 兼容识别与安全补全", "early v14 compatibility stage");
requireText("ROADMAP.md", "### 前序开发 008 / P2a 文件题录审查与身份基座", "previous import review stage");
requireText("ROADMAP.md", "### 开发 005 / P1c-R1 真实弹窗语义与固定浏览器视口修复", "previous P1c-R1 stage");
requireText("ROADMAP.md", "### 前序 P1c 通用机构浏览器内核、应用内认证与下载基座", "previous P1c stage");
requireText("ROADMAP.md", "### 前序 P1b-R2 统一发现认证回写与任务恢复闭环", "previous P1b-R2 stage");
requireText("ROADMAP.md", "### P1b-R1 统一发现真实分面与原生快照闭环", "previous P1b-R1 stage");
requireText("ROADMAP.md", "前序工作包：M2.0c-L1a-R4 论文级统一发现与馆藏目录降级修复", "superseded M2.0c-L1a-R4 stage");
requireText("ROADMAP.md", "### L1b 受控题录导入", "controlled metadata import follow-up");
requireText("ROADMAP.md", "### L1a 应用内机构会话与多库检索预览", "L1a in-app discovery route");
requireText("STATUS.md", "当前分支：`codex/sidera-m2-rag`", "current branch");
requireText("STATUS.md", "M1.3g 收口与 M1.3h 启动", "R10 closure and M1.3h handoff");
requireText("STATUS.md", "IN_PROGRESS / PRODUCT UNVERIFIED", "current status");
requireText("STATUS.md", /M1\.3k[\s\S]*桌面产品壳/, "M1.3k desktop shell status");
requireText("STATUS.md", "M1.3l 双沉浸样式与流动知识星河（用户视觉 PASS）", "completed M1.3l status");
requireText("STATUS.md", "## 2026-08-01 M1.3m 统一星空外壳与空间页面", "M1.3m architecture status");
requireText("STATUS.md", "M1.3m-R3 及 M1.3m 据此记录为技术与用户视觉 `PASS`", "frozen M1.3m-R3 status");
requireText("STATUS.md", "## 2026-08-05 开发 010 / P2a-R2 后台检索快照权威化与跨页连续性修复", "previous authoritative snapshot and continuity status");
requireText("STATUS.md", "## 2026-08-05 开发 011-R1 / P2b-R1 早期 v14 兼容识别与安全补全", "current early v14 compatibility status");
requireText("STATUS.md", "## 2026-08-06 开发 011-R2 / P2b-R2 受控入库收口与本地检索性能修复", "current controlled import and explicit local search status");
requireText("STATUS.md", "## 2026-08-06 开发 012 / F1a 单篇文档身份与不可变获取基座", "current immutable single-document status");
requireText("ARCHITECTURE.md", "## 开发 011-R1 / P2b-R1 早期 v14 兼容识别与安全补全", "early v14 compatibility architecture");
requireText("ARCHITECTURE.md", "## 开发 011-R2 / P2b-R2 提交账本权威与本地显式检索", "controlled import ledger and explicit local-search architecture");
requireText("ARCHITECTURE.md", "## 开发 012 / F1a 单篇不可变文档基座", "immutable single-document architecture");
requireText("DECISIONS.md", "D-158：v14 必须先按完整契约分类", "early v14 compatibility decision");
requireText("DECISIONS.md", "D-159：提交结果以主库账本为权威；本地文献检索必须由用户显式执行", "authoritative commit ledger and explicit local-search decision");
requireText("DECISIONS.md", "D-160：全文文件采用独立获取账本与SHA-256不可变版本，不写回题录主表", "immutable document ledger decision");
requireText("STATUS.md", "开发 008 / P2a", "current import review status");
requireText("STATUS.md", "PARTIAL / ADAPTER DEFERRED", "P1 partial and adapter-deferred status");
requireText("STATUS.md", "已有网页滚动实机`PASS`继续保留", "accepted embedded browser scrolling result");
requireText("STATUS.md", "产品构图与原生功能连续性为`FAIL`", "accepted pre-P1c-R2 composition failure");
requireText("DEVELOPMENT.md", "PROVIDER ACCESS PASS / POPUP ROUTING FAIL / EMBEDDED BROWSER PERFORMANCE FAIL", "historical P1c-R1 native baseline");
requireText("STATUS.md", "P1 继续冻结为 `PARTIAL / ADAPTER DEFERRED`", "P1 partial closure with adapter deferred");
requireText("STATUS.md", "DISCOVERY AUTH CALLBACK/STATE SYNC FAIL", "latest native discovery authentication fact");
requireText("STATUS.md", "NATIVE IN-APP INSTITUTION AUTH FAIL / SUPERSEDED", "superseded M2.0c-L1a-R1 native failure result");
requireText("STATUS.md", "NATIVE IN-APP SEARCH FAIL / SUPERSEDED", "superseded M2.0c-L1a native failure result");
requireText("STATUS.md", "NATIVE ACCESS PROBE PASS", "accepted L0-R2 native probe result");
requireText("PROJECT.md", "### 产品定位：不是图书馆网页套壳", "native research workflow product positioning");
requireText("PROJECT.md", "### 最终用户闭环", "final user loop");
requireText("PROJECT.md", "### 最终表现形态", "final product surfaces");
requireText("ROADMAP.md", "### 面向最终产品的统一实施序列", "unified product delivery sequence");
requireText("ROADMAP.md", "P2 受控题录导入与论文身份", "next controlled metadata import stage");
requireText("ARCHITECTURE.md", "## 现有基础", "as-built architecture section");
requireText("ARCHITECTURE.md", "## 最终产品目标架构（规划，不代表当前已实现）", "planned final product architecture");
requireText("DECISIONS.md", "D-033", "GPGPU flow decision");
requireText("DECISIONS.md", "D-034", "analytic fallback decision");
requireText("DECISIONS.md", "D-035", "stellar material decision");
requireText("DECISIONS.md", "D-036", "documentation governance decision");
requireText("DECISIONS.md", "D-144：Sidera 拥有原生科研工作流", "native research workflow ownership decision");
requireText("DECISIONS.md", "D-145：机构资源必须以统一发现、数据库直达、馆藏目录三个产品表面呈现", "institution three-surface decision");
requireText("DECISIONS.md", "D-146：统一发现的资源类型限制必须由页面确认", "academic filter confirmation decision");
requireText("DECISIONS.md", "D-147：active search 必须拥有任务绑定结果 WebView", "task-bound academic result WebView decision");
requireText("DECISIONS.md", "D-037", "Agent theory depth decision");
requireText("DECISIONS.md", "D-038", "deep-field layer decision");
requireText("DECISIONS.md", "D-039", "ambient co-orbit decision");
requireText("DECISIONS.md", "D-042", "perimeter cruise decision");
requireText("DECISIONS.md", "D-043", "Explore return decision");
requireText("DECISIONS.md", "D-044", "observational stellar LOD decision");
requireText("DECISIONS.md", "D-045", "runtime WebGL readiness and coordinate-unit decision");
requireText("DECISIONS.md", "D-046", "screen-space LOD and Explore pivot decision");
requireText("DECISIONS.md", "D-047", "interaction hot-path isolation decision");
requireText("DECISIONS.md", "D-055", "continuous visibility floor decision");
requireText("DECISIONS.md", "D-056", "perceptible hotspot energy decision");
requireText("DECISIONS.md", "D-057", "frozen Explore return anchor decision");
requireText("DECISIONS.md", "D-058", "exact Explore anchor return decision");
requireText("DECISIONS.md", "D-059", "unified camera LOD and dialog return decision");
requireText("DECISIONS.md", "D-060", "continuous Agent theory label decision");
requireText("DECISIONS.md", "D-061", "hierarchical Agent theory navigation decision");
requireText("DECISIONS.md", "D-062", "cruise liveness proof decision");
requireText("DECISIONS.md", "D-063", "Agent theory system paper visibility decision");
requireText("DECISIONS.md", "D-064", "live guard cruise proof decision");
requireText("DECISIONS.md", "D-065", "second system paper visibility decision");
requireText("DECISIONS.md", "D-066", "non-blocking visibility guidance decision");
requireText("DECISIONS.md", "D-067", "continuous cruise randomness decision");
requireText("DECISIONS.md", "D-068", "worker cruise guidance decision");
requireText("DECISIONS.md", "D-072", "single cruise resume decision");
requireText("DECISIONS.md", "D-073", "dual focus identity decision");
requireText("DECISIONS.md", "D-074", "immersive focus decision");
requireText("DECISIONS.md", "D-075", "theory focus decision");
requireText("DECISIONS.md", "D-076", "theory focus lifecycle ownership decision");
requireText("DECISIONS.md", "D-077", "streaming answer background stability decision");
requireText("DECISIONS.md", "D-078", "explicit evidence stage decision");
requireText("DECISIONS.md", "D-079", "no immersive context relocation decision");
requireText("DECISIONS.md", "D-080", "opposite-side evidence card decision");
requireText("DECISIONS.md", "D-081", "Sidera working-name decision");
requireText("DECISIONS.md", "D-082", "single timeline direct focus decision");
requireText("DECISIONS.md", "D-083", "single target carousel decision");
requireText("DECISIONS.md", "D-084", "fixed dialog geometry decision");
requireText("DECISIONS.md", "D-085", "real paper photosphere decision");
requireText("DECISIONS.md", "D-086", "in-flight direct-route ownership decision");
requireText("DECISIONS.md", "D-087", "Sidera default desktop shell decision");
requireText("DECISIONS.md", "D-088", "Sidera startup and window chrome decision");
requireText("DECISIONS.md", "D-089", "dual immersive style decision");
requireText("DECISIONS.md", "D-090", "stable star-river composition decision");
requireText("DECISIONS.md", "D-091", "unified transparent Agent navigation decision");
requireText("DECISIONS.md", "D-092", "global transparent navigation decision");
requireText("DECISIONS.md", "D-093", "workbench star-river decision");
requireText("DECISIONS.md", "D-094", "exclusive research galaxy decision");
requireText("DECISIONS.md", "D-095", "pipeline spatial ownership decision");
requireText("DECISIONS.md", "D-096", "workbench navigation reserve decision");
requireText("DECISIONS.md", "D-097", "titlebar navigation ownership decision");
requireText("DECISIONS.md", "D-098", "research galaxy fullscreen ownership decision");
requireText("DECISIONS.md", "D-099", "research galaxy original-screen mode handoff decision");
requireText("DECISIONS.md", "D-100", "research galaxy single context rail decision");
requireText("DECISIONS.md", "D-101", "research galaxy titlebar tool ownership decision");
requireText("DECISIONS.md", "D-102", "edge navigation decision");
requireText("DECISIONS.md", "D-103", "discriminated context rail state decision");
requireText("DECISIONS.md", "D-104", "frozen unified shell baseline decision");
requireText("DECISIONS.md", "D-105", "internal Agent run center view decision");
requireText("DECISIONS.md", "D-106", "inbox-first run center decision");
requireText("DECISIONS.md", "D-107", "research-report-only creation decision");
requireText("DECISIONS.md", "D-108", "Rust managed Pi RPC decision");
requireText("DECISIONS.md", "D-109", "tool-free in-memory Pi stage decision");
requireText("DECISIONS.md", "D-110", "no silent legacy chat fallback decision");
requireText("DECISIONS.md", "D-111", "Sidera-only Pi tools decision");
requireText("DECISIONS.md", "D-112", "hybrid E5 and LIKE retrieval decision");
requireText("DECISIONS.md", "D-113", "turn evidence closure decision");
requireText("DECISIONS.md", "D-114", "untrusted database content decision");
requireText("DECISIONS.md", "D-118", "measured Agent focus composition decision");
requireText("DECISIONS.md", "D-119", "single research-galaxy spatial timeline decision");
requireText("DECISIONS.md", "D-120", "physical-canvas research-galaxy center decision");
requireText("DECISIONS.md", "D-121", "canonical overview orbit pivot decision");
requireText("DECISIONS.md", "D-122", "fixed Agent reading dialog decision");
requireText("DECISIONS.md", "D-123", "dual UI and Pi session persistence decision");
requireText("DECISIONS.md", "D-124", "centered history drawer composition decision");
requireText("DECISIONS.md", "D-125", "Rust audited system tools decision");
requireText("DECISIONS.md", "D-126", "auto and long cache policy decision");
requireText("DECISIONS.md", "D-127", "static Liquid Glass material decision");
requireText("DECISIONS.md", "D-128", "non-destructive conversation schema repair decision");
requireText("DECISIONS.md", "D-129", "background Agent turn ownership decision");
requireText("DECISIONS.md", "D-130", "clear optical glass material decision");
requireText("DECISIONS.md", "D-131", "long cache default and one-time migration decision");
requireText("DECISIONS.md", "D-132", "event-driven streaming gate decision");
requireText("DECISIONS.md", "D-133", "WHU external aTrust and discovery-first decision");
requireText("DECISIONS.md", "D-134", "WHU official SSO navigation decision");
requireText("DECISIONS.md", "D-135", "WHU dynamic official configuration parsing decision");
requireText("DECISIONS.md", "D-136", "Rust-owned isolated institution WebView decision");
requireText("DECISIONS.md", "D-137", "same-WebView institution authentication popup decision");
requireText("DECISIONS.md", "D-138", "shared-environment institution authentication popup decision");
requireText("DECISIONS.md", "D-139", "institution navigation evidence and DOM readiness decision");
requireText("DECISIONS.md", "D-140", "open institution network navigation decision");
requireText("DECISIONS.md", "D-141", "authenticated MetaERS landing handoff decision");
requireText("DECISIONS.md", "D-142", "real query submission and result identity decision");
requireText("DECISIONS.md", "D-143", "paper-first academic discovery and auxiliary catalog decision");
requireText("DECISIONS.md", "D-148", "independent discovery authentication and managed resume decision");
requireText("DECISIONS.md", "D-149", "shared institution browser ownership decision");
requireText("DECISIONS.md", "D-150", "compatibility-first popup decision");
requireText("DECISIONS.md", "D-151", "fixed browser viewport and geometry decision");
requireText("DECISIONS.md", "D-152", "native research and side browser presentation decision");
requireText("DECISIONS.md", "D-153", "real main window ownership decision");
requireText("DECISIONS.md", "D-154", "P1 partial closure and file-first P2 decision");
requireText("DECISIONS.md", "D-155", "background search to native review pipeline decision");
requireText("ARCHITECTURE.md", "whu-academic-discovery-v1", "current WHU academic discovery adapter architecture");
requireText("ARCHITECTURE.md", "whu-opac-catalog-v3", "current WHU auxiliary catalog adapter architecture");
requireText("ARCHITECTURE.md", "P1c-R1 兼容优先 popup bridge 与固定浏览器视口", "current P1c-R1 browser architecture");
requireText("ARCHITECTURE.md", "P1c-R2 原生研究双栏与侧边机构浏览器", "current P1c-R2 browser architecture");
requireText("ARCHITECTURE.md", "P1c-R3 真实主窗口宿主与应用自有窗口所有权", "main window ownership architecture");
requireText("ARCHITECTURE.md", "P2a 文件题录审查与身份解析基座", "file import review architecture");
requireText("ARCHITECTURE.md", "P2a-R1 武大后台检索连接器与原生审查闭环", "background search and native review architecture");
requireText("ARCHITECTURE.md", "P2a-R2 后台检索单一状态权威与跨页连续性", "authoritative snapshot and cross-view lifecycle architecture");
requireText("ARCHITECTURE.md", "whu-academic-discovery-v2", "background academic discovery connector architecture");
requireText("ARCHITECTURE.md", "前序 P1c 共享机构浏览器、认证模态与下载暂存", "previous P1c browser architecture");
requireText("ARCHITECTURE.md", "P1b-R2 统一发现认证状态、受管弹窗与可暂停任务恢复", "previous P1b-R2 architecture");
requireText("DECISIONS.md", "D-156：后台检索展示快照与活动尝试分离；普通页面导航不拥有任务生命周期", "authoritative snapshot and navigation lifecycle decision");
requireText(
  "STATUS.md",
  "agent-m1.3g-r10-single-cruise-resume-2026-07-30.json",
  "R10 evidence link",
);
requireText(
  "STATUS.md",
  "agent-m1.3h-dual-semantic-focus-2026-07-30.json",
  "M1.3h technical evidence link",
);
requireText(
  "STATUS.md",
  "agent-m1.3i-explicit-evidence-focus-2026-07-30.json",
  "M1.3i evidence link",
);
requireText(
  "STATUS.md",
  "agent-m1.3j-direct-focus-photosphere-2026-07-31.json",
  "M1.3j evidence link",
);
requireText(
  "STATUS.md",
  "sidera-m1.3m-unified-spatial-shell-2026-08-01.json",
  "M1.3m evidence link",
);
requireText(
  "STATUS.md",
  "sidera-m1.3m-r1-workbench-navigation-2026-08-01.json",
  "M1.3m-R1 evidence link",
);
requireText(
  "STATUS.md",
  "sidera-m1.3m-r2-galaxy-camera-spatial-ui-2026-08-01.json",
  "M1.3m-R2 evidence link",
);
requireText(
  "STATUS.md",
  "sidera-m1.3m-r3-titlebar-edge-navigation-context-rail-2026-08-01.json",
  "M1.3m-R3 evidence link",
);
requireText(
  "STATUS.md",
  "sidera-m1.3n-agent-run-center-2026-08-01.json",
  "M1.3n evidence link",
);
requireText(
  "STATUS.md",
  "sidera-m2.0a-pi-basic-conversation-2026-08-01.json",
  "M2.0a evidence link",
);
requireText(
  "STATUS.md",
  "sidera-m2.0b-pi-local-paper-rag-2026-08-02.json",
  "M2.0b evidence link",
);
requireText(
  "STATUS.md",
  "sidera-m2.0b-r3-conversation-experience-2026-08-02.json",
  "M2.0b-R3 evidence link",
);
requireText(
  "STATUS.md",
  "sidera-m2.0b-r4-agent-conversations-tools-liquid-glass-2026-08-02.json",
  "M2.0b-R4 evidence link",
);
requireText(
  "STATUS.md",
  "sidera-m2.0b-r4-r1-conversation-store-readiness-2026-08-02.json",
  "M2.0b-R4-R1 evidence link",
);
requireText(
  "STATUS.md",
  "sidera-m2.0b-r4-r2-background-continuity-optical-glass-2026-08-02.json",
  "M2.0b-R4-R2 evidence link",
);
requireText(
  "STATUS.md",
  "sidera-m2.0b-r4-r3-cache-default-true-streaming-2026-08-03.json",
  "M2.0b-R4-R3 evidence link",
);
requireText(
  "STATUS.md",
  "sidera-m2.0c-l0-whu-institution-probe-2026-08-03.json",
  "M2.0c-L0 evidence link",
);
requireText(
  "STATUS.md",
  "sidera-m2.0c-l0-r1-whu-sso-route-2026-08-03.json",
  "M2.0c-L0-R1 evidence link",
);
requireText(
  "STATUS.md",
  "sidera-m2.0c-l0-r2-whu-dynamic-sso-config-2026-08-03.json",
  "M2.0c-L0-R2 evidence link",
);
requireText(
  "STATUS.md",
  "sidera-m2.0c-l1a-in-app-institution-search-2026-08-03.json",
  "M2.0c-L1a evidence link",
);
requireText(
  "STATUS.md",
  "sidera-m2.0c-l1a-r1-in-app-auth-navigation-2026-08-03.json",
  "M2.0c-L1a-R1 evidence link",
);
requireText(
  "STATUS.md",
  "sidera-m2.0c-l1a-r2-real-auth-popup-first-navigation-2026-08-03.json",
  "M2.0c-L1a-R2 evidence link",
);
requireText(
  "STATUS.md",
  "sidera-m2.0c-l1a-r3-native-closed-loop-candidate-2026-08-03.json",
  "M2.0c-L1a-R3 evidence link",
);
requireText(
  "STATUS.md",
  "sidera-m2.0c-l1a-r3-r1-real-search-adapter-2026-08-04.json",
  "M2.0c-L1a-R3-R1 evidence link",
);
requireText(
  "STATUS.md",
  "sidera-m2.0c-l1a-r4-academic-discovery-2026-08-04.json",
  "M2.0c-L1a-R4 evidence link",
);
requireText(
  "STATUS.md",
  "sidera-p1b-whu-native-academic-discovery-2026-08-04.json",
  "P1b evidence link",
);
requireText(
  "STATUS.md",
  "sidera-p1b-r1-native-snapshot-2026-08-04.json",
  "P1b-R1 evidence link",
);
requireText(
  "STATUS.md",
  "sidera-p1b-r2-discovery-auth-resume-2026-08-04.json",
  "P1b-R2 evidence link",
);
requireText(
  "STATUS.md",
  "sidera-p1c-institution-browser-kernel-2026-08-04.json",
  "P1c evidence link",
);
requireText(
  "STATUS.md",
  "sidera-p1c-r1-popup-focus-viewport-2026-08-05.json",
  "P1c-R1 evidence link",
);
requireText(
  "STATUS.md",
  "sidera-p1c-r2-native-split-browser-2026-08-05.json",
  "P1c-R2 evidence link",
);
requireText(
  "STATUS.md",
  "sidera-p2a-r2-native-continuity-2026-08-05.json",
  "P2a-R2 native continuity evidence link",
);
requireText(
  "STATUS.md",
  "sidera-p2b-controlled-import-2026-08-05.json",
  "P2b controlled import evidence link",
);
requireText(
  "STATUS.md",
  "sidera-p2b-v14-compatibility-r1-2026-08-05.json",
  "P2b-R1 v14 compatibility evidence link",
);
requireText(
  "STATUS.md",
  "sidera-p2b-r2-controlled-import-local-search-2026-08-06.json",
  "P2b-R2 controlled import and local-search evidence link",
);
requireText(
  "STATUS.md",
  "sidera-f1a-single-document-acquisition-2026-08-06.json",
  "F1a single-document acquisition evidence link",
);
addCheck(
  "M1.3m evidence exists",
  fs.existsSync(path.join(docsRoot, "evidence", "sidera-m1.3m-unified-spatial-shell-2026-08-01.json")),
  "docs/evidence/sidera-m1.3m-unified-spatial-shell-2026-08-01.json",
);
addCheck(
  "M1.3m-R1 evidence exists",
  fs.existsSync(path.join(docsRoot, "evidence", "sidera-m1.3m-r1-workbench-navigation-2026-08-01.json")),
  "docs/evidence/sidera-m1.3m-r1-workbench-navigation-2026-08-01.json",
);
addCheck(
  "M1.3m-R2 evidence exists",
  fs.existsSync(path.join(docsRoot, "evidence", "sidera-m1.3m-r2-galaxy-camera-spatial-ui-2026-08-01.json")),
  "docs/evidence/sidera-m1.3m-r2-galaxy-camera-spatial-ui-2026-08-01.json",
);
addCheck(
  "M1.3m-R3 evidence exists",
  fs.existsSync(path.join(docsRoot, "evidence", "sidera-m1.3m-r3-titlebar-edge-navigation-context-rail-2026-08-01.json")),
  "docs/evidence/sidera-m1.3m-r3-titlebar-edge-navigation-context-rail-2026-08-01.json",
);
addCheck(
  "M1.3n evidence exists",
  fs.existsSync(path.join(docsRoot, "evidence", "sidera-m1.3n-agent-run-center-2026-08-01.json")),
  "docs/evidence/sidera-m1.3n-agent-run-center-2026-08-01.json",
);
addCheck(
  "M2.0a evidence exists",
  fs.existsSync(path.join(docsRoot, "evidence", "sidera-m2.0a-pi-basic-conversation-2026-08-01.json")),
  "docs/evidence/sidera-m2.0a-pi-basic-conversation-2026-08-01.json",
);
addCheck(
  "M2.0b evidence exists",
  fs.existsSync(path.join(docsRoot, "evidence", "sidera-m2.0b-pi-local-paper-rag-2026-08-02.json")),
  "docs/evidence/sidera-m2.0b-pi-local-paper-rag-2026-08-02.json",
);
addCheck(
  "M2.0b-R1 evidence exists",
  fs.existsSync(path.join(docsRoot, "evidence", "sidera-m2.0b-r1-conversation-evidence-ui-2026-08-02.json")),
  "docs/evidence/sidera-m2.0b-r1-conversation-evidence-ui-2026-08-02.json",
);
addCheck(
  "M2.0b-R2 evidence exists",
  fs.existsSync(path.join(docsRoot, "evidence", "sidera-m2.0b-r2-spatial-composition-2026-08-02.json")),
  "docs/evidence/sidera-m2.0b-r2-spatial-composition-2026-08-02.json",
);
addCheck(
  "M2.0b-R3 evidence exists",
  fs.existsSync(path.join(docsRoot, "evidence", "sidera-m2.0b-r3-conversation-experience-2026-08-02.json")),
  "docs/evidence/sidera-m2.0b-r3-conversation-experience-2026-08-02.json",
);
addCheck(
  "M2.0b-R4 evidence exists",
  fs.existsSync(path.join(docsRoot, "evidence", "sidera-m2.0b-r4-agent-conversations-tools-liquid-glass-2026-08-02.json")),
  "docs/evidence/sidera-m2.0b-r4-agent-conversations-tools-liquid-glass-2026-08-02.json",
);
addCheck(
  "M2.0b-R4-R1 evidence exists",
  fs.existsSync(path.join(docsRoot, "evidence", "sidera-m2.0b-r4-r1-conversation-store-readiness-2026-08-02.json")),
  "docs/evidence/sidera-m2.0b-r4-r1-conversation-store-readiness-2026-08-02.json",
);
addCheck(
  "M2.0b-R4-R2 evidence exists",
  fs.existsSync(path.join(docsRoot, "evidence", "sidera-m2.0b-r4-r2-background-continuity-optical-glass-2026-08-02.json")),
  "docs/evidence/sidera-m2.0b-r4-r2-background-continuity-optical-glass-2026-08-02.json",
);
addCheck(
  "M2.0b-R4-R3 evidence exists",
  fs.existsSync(path.join(docsRoot, "evidence", "sidera-m2.0b-r4-r3-cache-default-true-streaming-2026-08-03.json")),
  "docs/evidence/sidera-m2.0b-r4-r3-cache-default-true-streaming-2026-08-03.json",
);
addCheck(
  "M2.0c-L0 evidence exists",
  fs.existsSync(path.join(docsRoot, "evidence", "sidera-m2.0c-l0-whu-institution-probe-2026-08-03.json")),
  "docs/evidence/sidera-m2.0c-l0-whu-institution-probe-2026-08-03.json",
);
addCheck(
  "M2.0c-L0-R1 evidence exists",
  fs.existsSync(path.join(docsRoot, "evidence", "sidera-m2.0c-l0-r1-whu-sso-route-2026-08-03.json")),
  "docs/evidence/sidera-m2.0c-l0-r1-whu-sso-route-2026-08-03.json",
);
addCheck(
  "M2.0c-L0-R2 evidence exists",
  fs.existsSync(path.join(docsRoot, "evidence", "sidera-m2.0c-l0-r2-whu-dynamic-sso-config-2026-08-03.json")),
  "docs/evidence/sidera-m2.0c-l0-r2-whu-dynamic-sso-config-2026-08-03.json",
);
addCheck(
  "M2.0c-L1a evidence exists",
  fs.existsSync(path.join(docsRoot, "evidence", "sidera-m2.0c-l1a-in-app-institution-search-2026-08-03.json")),
  "docs/evidence/sidera-m2.0c-l1a-in-app-institution-search-2026-08-03.json",
);
addCheck(
  "M2.0c-L1a-R1 evidence exists",
  fs.existsSync(path.join(docsRoot, "evidence", "sidera-m2.0c-l1a-r1-in-app-auth-navigation-2026-08-03.json")),
  "docs/evidence/sidera-m2.0c-l1a-r1-in-app-auth-navigation-2026-08-03.json",
);
addCheck(
  "M2.0c-L1a-R2 evidence exists",
  fs.existsSync(path.join(docsRoot, "evidence", "sidera-m2.0c-l1a-r2-real-auth-popup-first-navigation-2026-08-03.json")),
  "docs/evidence/sidera-m2.0c-l1a-r2-real-auth-popup-first-navigation-2026-08-03.json",
);
addCheck(
  "M2.0c-L1a-R3 evidence exists",
  fs.existsSync(path.join(docsRoot, "evidence", "sidera-m2.0c-l1a-r3-native-closed-loop-candidate-2026-08-03.json")),
  "docs/evidence/sidera-m2.0c-l1a-r3-native-closed-loop-candidate-2026-08-03.json",
);
addCheck(
  "M2.0c-L1a-R3-R1 evidence exists",
  fs.existsSync(path.join(docsRoot, "evidence", "sidera-m2.0c-l1a-r3-r1-real-search-adapter-2026-08-04.json")),
  "docs/evidence/sidera-m2.0c-l1a-r3-r1-real-search-adapter-2026-08-04.json",
);
addCheck(
  "M2.0c-L1a-R4 evidence exists",
  fs.existsSync(path.join(docsRoot, "evidence", "sidera-m2.0c-l1a-r4-academic-discovery-2026-08-04.json")),
  "docs/evidence/sidera-m2.0c-l1a-r4-academic-discovery-2026-08-04.json",
);
addCheck(
  "P1b evidence exists",
  fs.existsSync(path.join(docsRoot, "evidence", "sidera-p1b-whu-native-academic-discovery-2026-08-04.json")),
  "docs/evidence/sidera-p1b-whu-native-academic-discovery-2026-08-04.json",
);
addCheck(
  "P1b-R1 evidence exists",
  fs.existsSync(path.join(docsRoot, "evidence", "sidera-p1b-r1-native-snapshot-2026-08-04.json")),
  "docs/evidence/sidera-p1b-r1-native-snapshot-2026-08-04.json",
);
addCheck(
  "P1b-R2 evidence exists",
  fs.existsSync(path.join(docsRoot, "evidence", "sidera-p1b-r2-discovery-auth-resume-2026-08-04.json")),
  "docs/evidence/sidera-p1b-r2-discovery-auth-resume-2026-08-04.json",
);
addCheck(
  "P1c evidence exists",
  fs.existsSync(path.join(docsRoot, "evidence", "sidera-p1c-institution-browser-kernel-2026-08-04.json")),
  "docs/evidence/sidera-p1c-institution-browser-kernel-2026-08-04.json",
);
addCheck(
  "P1c-R1 evidence exists",
  fs.existsSync(path.join(docsRoot, "evidence", "sidera-p1c-r1-popup-focus-viewport-2026-08-05.json")),
  "docs/evidence/sidera-p1c-r1-popup-focus-viewport-2026-08-05.json",
);
addCheck(
  "P1c-R2 evidence exists",
  fs.existsSync(path.join(docsRoot, "evidence", "sidera-p1c-r2-native-split-browser-2026-08-05.json")),
  "docs/evidence/sidera-p1c-r2-native-split-browser-2026-08-05.json",
);
addCheck(
  "P1c-R3 evidence exists",
  fs.existsSync(path.join(docsRoot, "evidence", "sidera-p1c-r3-main-window-ownership-2026-08-05.json")),
  "docs/evidence/sidera-p1c-r3-main-window-ownership-2026-08-05.json",
);
addCheck(
  "P2a evidence exists",
  fs.existsSync(path.join(docsRoot, "evidence", "sidera-p2a-import-review-2026-08-05.json")),
  "docs/evidence/sidera-p2a-import-review-2026-08-05.json",
);
addCheck(
  "P2a-R1 evidence exists",
  fs.existsSync(path.join(docsRoot, "evidence", "sidera-p2a-r1-background-search-review-2026-08-05.json")),
  "docs/evidence/sidera-p2a-r1-background-search-review-2026-08-05.json",
);
addCheck(
  "P2a-R2 native continuity evidence exists",
  fs.existsSync(path.join(docsRoot, "evidence", "sidera-p2a-r2-native-continuity-2026-08-05.json")),
  "docs/evidence/sidera-p2a-r2-native-continuity-2026-08-05.json",
);
addCheck(
  "P2b controlled import evidence exists",
  fs.existsSync(path.join(docsRoot, "evidence", "sidera-p2b-controlled-import-2026-08-05.json")),
  "docs/evidence/sidera-p2b-controlled-import-2026-08-05.json",
);
addCheck(
  "P2b-R1 v14 compatibility evidence exists",
  fs.existsSync(path.join(docsRoot, "evidence", "sidera-p2b-v14-compatibility-r1-2026-08-05.json")),
  "docs/evidence/sidera-p2b-v14-compatibility-r1-2026-08-05.json",
);
addCheck(
  "P2b-R2 controlled import and local-search evidence exists",
  fs.existsSync(path.join(docsRoot, "evidence", "sidera-p2b-r2-controlled-import-local-search-2026-08-06.json")),
  "docs/evidence/sidera-p2b-r2-controlled-import-local-search-2026-08-06.json",
);
addCheck(
  "F1a single-document acquisition evidence exists",
  fs.existsSync(path.join(docsRoot, "evidence", "sidera-f1a-single-document-acquisition-2026-08-06.json")),
  "docs/evidence/sidera-f1a-single-document-acquisition-2026-08-06.json",
);

for (const heading of [
  "## 最终目标摘要",
  "## 阶段事实",
  "## M1.3k Sidera 桌面产品壳、启动页与默认入口",
  "## M1.3l Sidera 双沉浸样式与流动知识星河",
  "## M1.3l-R1 Sidera 全局星空导航壳",
  "## 当前工作包：M1.3m 统一星空外壳与空间页面",
  "## M1.3j Sidera 一键直达聚焦与论文恒星近景",
  "### 1. 工作包",
  "### 2. 计划步骤与完成条件",
  "### 3. 实际开发日志",
  "### 4. 测试与证据",
  "### 5. 当前进度",
  "### 6. 边界与遗留",
  "## 开发总账更新规则",
]) {
  requireText("DEVELOPMENT.md", heading, heading);
}

requireText(
  "DEVELOPMENT.md",
  "220a5c4",
  "current baseline commit",
);
requireText(
  "DEVELOPMENT.md",
  "ea5c8b843dc94f328caa25e32b358150b38c1518",
  "M1.3e technical checkpoint commit",
);
requireText("DEVELOPMENT.md", "M1.3h 双背景动态语义聚焦闭环", "superseded development package");
requireText("DEVELOPMENT.md", "M1.3j Sidera 一键直达聚焦", "current development package");
requireText("DEVELOPMENT.md", "M1.3k Sidera 桌面产品壳", "current desktop shell development package");
requireText("DEVELOPMENT.md", "M1.3l Sidera 双沉浸样式与流动知识星河", "current dual immersive development package");
requireText("DEVELOPMENT.md", "M1.3l-R1 Sidera 全局星空导航壳", "current unified navigation development package");
requireText("DEVELOPMENT.md", "M1.3m 统一星空外壳与空间页面", "current unified spatial shell development package");
requireText("DEVELOPMENT.md", "M1.3m-R2 科研星图相机稳定与空间面板整合", "current research galaxy spatial development package");
requireText("DEVELOPMENT.md", "M1.3m-R3 科研星图顶部工具化、边缘导航与详情轨道修复", "current research galaxy titlebar development package");
requireText("DEVELOPMENT.md", "M1.3n Sidera Agent 运行中心", "current Agent run center development package");
requireText("DEVELOPMENT.md", "IMPLEMENTED / TECHNICAL PASS / PRODUCT UNVERIFIED", "current M1.3n status");
requireText("DEVELOPMENT.md", "M2.0a Pi 基础会话链路", "current Pi conversation development package");
requireText("DEVELOPMENT.md", "IMPLEMENTED / TECHNICAL PASS / USER ACCEPTANCE UNVERIFIED", "current M2.0a status");
requireText("DEVELOPMENT.md", "M2.0b Pi 本地论文轻量混合 RAG", "current local paper RAG development package");
requireText("DEVELOPMENT.md", "IMPLEMENTED / AUTOMATED TECHNICAL PASS / PRODUCT UNVERIFIED", "current M2.0b status");
requireText("DEVELOPMENT.md", "M2.0b-R1 对话编排、阅读面板与证据闭环", "current conversation evidence repair package");
requireText("DEVELOPMENT.md", "M2.0b-R2 对话控件与空间构图连续性", "current spatial composition repair package");
requireText("DEVELOPMENT.md", "已完成工作包：M2.0b-R4-R3 Agent 长缓存默认与真实首段流式修复", "completed long-cache and true-streaming repair package");
requireText("DEVELOPMENT.md", "当前工作包：开发 011-R1 / Sidera-P2b-R1 早期 v14 兼容识别与安全补全", "current early v14 compatibility package");
requireText("DEVELOPMENT.md", "最近完成工作包：开发 017｜按需 OCR 与页码证据 Agent", "completed OCR and document evidence Agent package");
requireText("DEVELOPMENT.md", "前序工作包：开发 016｜全文证据台 R2", "completed document evidence workbench package");
requireText("DEVELOPMENT.md", "前序工作包：开发 015｜文档原生阅读台 R1", "previous native document reader package");
requireText("DEVELOPMENT.md", "前序工作包：开发 014-R4｜任务绑定发现认证与检索真值加固", "previous discovery authentication and search-truth package");
requireText("DEVELOPMENT.md", "当前窄修：开发 014-R5｜多分面公平分页与远端继续性真值", "current fair pagination and continuation-truth repair");
requireText("DEVELOPMENT.md", "前序工作包：开发 014-R3｜纯黑浮层、星图状态与题录通知修复", "previous visual truth and notice repair package");
requireText("DEVELOPMENT.md", "前序工作包：开发 014｜机构资源工作台 R1", "previous institution workspace R1 package");
requireText("DEVELOPMENT.md", "前序工作包：开发 013｜文献工作台首屏与持续卡顿治理", "previous workbench performance package");
requireText("DEVELOPMENT.md", "前序工作包：开发 012-R3 / 冷启动动态快照重建闭环", "previous post-import dynamic visual-source package");
requireText("STATUS.md", "sidera-012-r2-dynamic-startup-first-frame-2026-08-06.json", "dynamic startup first-frame evidence");
requireText("STATUS.md", "sidera-012-r3-cold-start-dynamic-snapshot-2026-08-06.json", "post-import dynamic snapshot native evidence");
requireText("STATUS.md", "sidera-013-workbench-performance-2026-08-07.json", "workbench performance evidence");
requireText("STATUS.md", "sidera-014-institution-workspace-r1-2026-08-08.json", "institution workspace R1 evidence");
requireText("STATUS.md", "sidera-014-r4-auth-search-truth-2026-08-09.json", "task-bound discovery authentication evidence");
requireText("STATUS.md", "sidera-014-r5-pagination-truth-2026-08-28.json", "fair pagination and continuation-truth evidence");
requireText("STATUS.md", "sidera-015-document-reader-r1-2026-08-09.json", "native document reader evidence");
requireText("STATUS.md", "sidera-016-document-evidence-r2-2026-08-12.json", "document evidence workbench evidence");
requireText("STATUS.md", "sidera-016-r1-native-closure-2026-08-12.json", "document evidence native closure evidence");
requireText("PROJECT.md", "sidera-014-r3-visual-truth-and-notice-2026-08-08.json", "visual truth and notice evidence");
requireText("ROADMAP.md", "开发 014-R3 纯黑浮层、星图状态与题录通知修复", "visual truth and notice roadmap package");
requireText("STATUS.md", "sidera-014-r3-visual-truth-and-notice-2026-08-08.json", "visual truth and notice status evidence");
requireText("ARCHITECTURE.md", "TheoryAvailabilityState", "theory availability state architecture");
requireText("ARCHITECTURE.md", "READ_ONLY + query_only", "prepared read-only import architecture");
requireText("DECISIONS.md", "D-166", "theory availability and import read-only decision");
requireText("DECISIONS.md", "D-170", "headless protocol and Windows test-host decision");
requireText("DECISIONS.md", "D-171", "stable page evidence and persistent annotations decision");
requireText("DECISIONS.md", "D-172", "on-demand OCR and minimal evidence Agent decision");
requireText("DECISIONS.md", "D-173", "fair multi-facet pagination and remote-continuation truth decision");
requireText("PROJECT.md", "sidera-014-r6-structured-pagination-2026-09-01.json", "structured pagination evidence");
requireText("PROJECT.md", "sidera-014-r7-session-restore-2026-09-01.json", "silent session restore evidence");
requireText("ROADMAP.md", "NATIVE STRUCTURED PAGINATION PASS", "structured pagination native gate");
requireText("ROADMAP.md", "EFFECTIVE SAVED SESSION RESTORE UNVERIFIED", "authenticated saved-session restore awaits a verified before-and-after capability pair");
requireText("ROADMAP.md", "USER EXPERIENCE UNVERIFIED", "complete saved-session user gate remains open");
requireText("STATUS.md", "OFFICIAL_LIBRARY_LOGIN_LANDING", "stable personal-library login landing classification");
requireText("STATUS.md", "NATIVE CANCELLATION PASS", "structured search cancellation native gate");
requireText("STATUS.md", "NATIVE SILENT LIFECYCLE PASS", "silent restore lifecycle native gate");
requireText("ARCHITECTURE.md", "expectedNextPage", "response-derived next-page architecture");
requireText("ARCHITECTURE.md", "institution-webview-v1/whu", "fixed institution profile architecture");
requireText("DECISIONS.md", "D-174", "structured response and official pagination decision");
requireText("DECISIONS.md", "D-175", "silent institution session restore decision");
requireText("DEVELOPMENT.md", "当前工作包：开发 014-R7", "current silent restore work package");
requireText("DEVELOPMENT.md", "最近完成工作包：开发 014-R6", "completed structured pagination work package");
requireText("DEVELOPMENT.md", "all-skip", "v14 synthetic fixture correction evidence");
addCheck(
  "dynamic startup first-frame evidence exists",
  fs.existsSync(path.join(docsRoot, "evidence", "sidera-012-r2-dynamic-startup-first-frame-2026-08-06.json")),
  "development 012-R2 evidence must be present",
);
addCheck(
  "post-import dynamic snapshot native evidence exists",
  fs.existsSync(path.join(docsRoot, "evidence", "sidera-012-r3-cold-start-dynamic-snapshot-2026-08-06.json")),
  "development 012-R3 native evidence must be present",
);
addCheck(
  "workbench performance evidence exists",
  fs.existsSync(path.join(docsRoot, "evidence", "sidera-013-workbench-performance-2026-08-07.json")),
  "development 013 workbench performance evidence must be present",
);
addCheck(
  "institution workspace R1 evidence exists",
  fs.existsSync(path.join(docsRoot, "evidence", "sidera-014-institution-workspace-r1-2026-08-08.json")),
  "development 014 institution workspace evidence must be present",
);
addCheck(
  "visual truth and notice evidence exists",
  fs.existsSync(path.join(docsRoot, "evidence", "sidera-014-r3-visual-truth-and-notice-2026-08-08.json")),
  "development 014-R3 visual truth and notice evidence must be present",
);
addCheck(
  "task-bound discovery authentication evidence exists",
  fs.existsSync(path.join(docsRoot, "evidence", "sidera-014-r4-auth-search-truth-2026-08-09.json")),
  "development 014-R4 authentication and search-truth evidence must be present",
);
addCheck(
  "fair pagination and continuation-truth evidence exists",
  fs.existsSync(path.join(docsRoot, "evidence", "sidera-014-r5-pagination-truth-2026-08-28.json")),
  "development 014-R5 pagination-truth evidence must be present",
);
addCheck(
  "native document reader evidence exists",
  fs.existsSync(path.join(docsRoot, "evidence", "sidera-015-document-reader-r1-2026-08-09.json")),
  "development 015 native-reader evidence must be present",
);
addCheck(
  "document evidence workbench evidence exists",
  fs.existsSync(path.join(docsRoot, "evidence", "sidera-016-document-evidence-r2-2026-08-12.json")),
  "development 016 document evidence workbench evidence must be present",
);
addCheck(
  "document evidence native closure exists",
  fs.existsSync(path.join(docsRoot, "evidence", "sidera-016-r1-native-closure-2026-08-12.json")),
  "development 016-R1 native closure evidence must be present",
);
const paginationTruthEvidence = readEvidenceJson("sidera-014-r5-pagination-truth-2026-08-28.json");
readEvidenceJson("sidera-014-r6-structured-pagination-2026-09-01.json");
readEvidenceJson("sidera-014-r7-session-restore-2026-09-01.json");
addCheck(
  "014-R5 pagination truth is bounded PASS",
  paginationTruthEvidence?.status?.nativePaginationTruth === "PASS_BOUNDED"
    && paginationTruthEvidence?.nativeClosure?.englishMatrix?.pagesScanned === 2
    && paginationTruthEvidence?.nativeClosure?.englishMatrix?.hasMore === false
    && paginationTruthEvidence?.nativeClosure?.englishMatrix?.completionReason === "source-exhausted",
  "the corrected English matrix must report two observed pages and a proven exhausted source",
);
addCheck(
  "014-R5 preserves partial search-truth boundaries",
  paginationTruthEvidence?.status?.nativeSearchTruth === "PARTIAL PASS"
    && String(paginationTruthEvidence?.nativeClosure?.localInteraction?.crossPageSelection ?? "").startsWith("UNVERIFIED")
    && paginationTruthEvidence?.safety?.realPaperLibraryAccessed === false
    && paginationTruthEvidence?.safety?.otherProcessesAffected === false,
  "result target and cross-page truth stay partial while the real library and other processes remain untouched",
);
const visualTruthEvidence = readEvidenceJson("sidera-014-r3-visual-truth-and-notice-2026-08-08.json");
addCheck(
  "014-R3 native import-read gate is PASS",
  visualTruthEvidence?.nativeGates?.importRead?.status === "PASS"
    && visualTruthEvidence?.nativeImportRead === "PASS",
  "normal reads plus the isolated native fault-notice fixture must support NATIVE IMPORT READ PASS",
);
addCheck(
  "014-R3 import fault fixture preserves stable target codes",
  visualTruthEvidence?.nativeGates?.importRead?.faultNoticeFixture?.stableErrorCodes?.batchList
      === "SIDERA_IMPORT_READ_FIXTURE_BATCH_LIST_FAILED"
    && visualTruthEvidence?.nativeGates?.importRead?.faultNoticeFixture?.stableErrorCodes?.commitStatus
      === "SIDERA_IMPORT_READ_FIXTURE_COMMIT_STATUS_FAILED"
    && visualTruthEvidence?.nativeGates?.importRead?.faultNoticeFixture?.stableErrorCodes?.commitHistory
      === "SIDERA_IMPORT_READ_FIXTURE_COMMIT_HISTORY_FAILED",
  "batch/status/history fault targets must retain their stable error codes",
);
addCheck(
  "014-R3 import notice timing and recovery evidence is exact",
  visualTruthEvidence?.nativeGates?.importRead?.faultNoticeFixture?.historyToastLifecycle?.appearedAtMs === 59
    && visualTruthEvidence?.nativeGates?.importRead?.faultNoticeFixture?.historyToastLifecycle?.stillVisibleAtMs === 4003
    && visualTruthEvidence?.nativeGates?.importRead?.faultNoticeFixture?.historyToastLifecycle?.absentAtMs === 8304
    && visualTruthEvidence?.nativeGates?.importRead?.faultNoticeFixture?.explicitClose?.absentAfterClickMs === 100
    && visualTruthEvidence?.nativeGates?.importRead?.faultNoticeFixture?.leaveImportReview?.absentAfterNavigationMs === 150
    && visualTruthEvidence?.nativeGates?.importRead?.faultNoticeFixture?.successfulReread?.recoveredInMs === 50.8
    && visualTruthEvidence?.nativeGates?.importRead?.faultNoticeFixture?.successfulReread?.toastVisibleAfterRecovery === false,
  "59/4003/8304ms lifecycle, X, leave, and successful reread facts must remain distinct",
);
addCheck(
  "014-R3 sticky blocking-error notice remains separately unverified",
  visualTruthEvidence?.nativeGates?.importRead?.faultNoticeFixture?.blockingCommitRollbackStickyNotice?.status
    === "UNVERIFIED",
  "commit/rollback blocking failures were not separately injected and must not be overclaimed",
);
const final014Fingerprint = visualTruthEvidence?.authoritativeLibrary?.latestImportReadNoticeRetestFingerprint;
addCheck(
  "014-R3 final immutable paper-library fingerprint is preserved",
  final014Fingerprint?.sha256 === "B546C505F6FAD89C9D4C6429DBBA8FACC7838D5F66CC9367E24A2824EFDCA8FA"
    && final014Fingerprint?.fileSizeBytes === 214532096
    && final014Fingerprint?.schemaVersion === 14
    && final014Fingerprint?.paperCount === 25473
    && final014Fingerprint?.libraryRevision === 1
    && final014Fingerprint?.activeV20Rows === 0
    && final014Fingerprint?.readySnapshots === 4
    && final014Fingerprint?.mainWalShmMetadataBeforeAfterUnchanged === true,
  "final immutable+query_only hash, size, schema, counts, revision, V20 state, and metadata must match",
);
const readerEvidence = readEvidenceJson("sidera-015-document-reader-r1-2026-08-09.json");
addCheck(
  "015 final reader hardening markers are recorded",
  readerEvidence?.implementation?.finalHardening?.readerReopenDuringActiveParse?.presentOnDisk === true
    && readerEvidence?.implementation?.finalHardening?.singleOuterScrollOwner?.owner
      === "document-reader-viewport"
    && readerEvidence?.protocol?.errorResponseCors?.presentOnDisk === true
    && readerEvidence?.implementation?.finalHardening?.researchRequestTaskHistory?.maximumEntries === 32,
  "active parse restore, single scroll owner, protocol error CORS, and bounded request-task history must be recorded",
);
const documentEvidence = readEvidenceJson("sidera-016-document-evidence-r2-2026-08-12.json");
addCheck(
  "016 automated and native gates remain split",
  documentEvidence?.status?.implementation === "IMPLEMENTED"
    && documentEvidence?.status?.automatedTechnical === "PARTIAL_PASS"
    && documentEvidence?.status?.windowsDesktopLibTestHost === "TEST-HOST UNAVAILABLE"
    && documentEvidence?.status?.nativeEvidenceUx === "UNVERIFIED"
    && documentEvidence?.status?.nativeIndex === "UNVERIFIED"
    && documentEvidence?.status?.development017 === "NOT_STARTED",
  "implementation, automatic, Windows host, native, and development 017 gates must remain independent",
);
addCheck(
  "016 core and frontend automatic evidence is recorded",
  documentEvidence?.automatedTechnical?.coreTests?.documentDerived?.passed === 23
    && documentEvidence?.automatedTechnical?.coreTests?.documentEvidence?.passed === 8
    && documentEvidence?.automatedTechnical?.coreTests?.documentIndex?.passed === 11
    && documentEvidence?.automatedTechnical?.coreTests?.documentProtocol?.passed === 7
    && documentEvidence?.automatedTechnical?.coreTests?.piProtocol?.passed === 8
    && documentEvidence?.automatedTechnical?.coreTests?.researchSearch?.passed === 25
    && documentEvidence?.automatedTechnical?.frontend?.documentReaderR1?.checks === 105
    && documentEvidence?.automatedTechnical?.frontend?.documentReaderR2?.status === "STATIC PASS"
    && documentEvidence?.automatedTechnical?.frontend?.productionBuild?.status === "PASS"
    && documentEvidence?.automatedTechnical?.rustCompilation?.cargoCheckTestsJ2 === "PASS"
    && documentEvidence?.automatedTechnical?.rustCompilation?.cargoCheckJ2 === "PASS",
  "core targets, frontend audits/build, and both cargo checks must be recorded without upgrading native gates",
);
addCheck(
  "016 Windows desktop host failure stops before assertions",
  documentEvidence?.automatedTechnical?.windowsDesktopLibTestHost?.status === "TEST-HOST UNAVAILABLE"
    && documentEvidence?.automatedTechnical?.windowsDesktopLibTestHost?.assertionsStarted === false
    && documentEvidence?.automatedTechnical?.windowsDesktopLibTestHost?.missingEntryPoint === "TaskDialogIndirect"
    && documentEvidence?.automatedTechnical?.windowsDesktopLibTestHost?.repeatedExecutionStopped === true
    && documentEvidence?.automatedTechnical?.windowsDesktopLibTestHost?.productFailure === false
    && documentEvidence?.automatedTechnical?.windowsDesktopLibTestHost?.dev016AssertionFailure === false,
  "the unavailable host must not be reported as a product or development 016 assertion failure",
);
addCheck(
  "016 preserves safety and development 017 stop gate",
  documentEvidence?.safety?.realPaperLibraryOpened === false
    && documentEvidence?.safety?.realPaperLibraryWritten === false
    && documentEvidence?.safety?.v20Rebuilt === false
    && documentEvidence?.safety?.networkUsed === false
    && documentEvidence?.safety?.providerUsed === false
    && documentEvidence?.safety?.otherProcessesInspectedOrModified === false
    && documentEvidence?.development017Boundary?.status === "NOT_STARTED",
  "real data, network, provider, other processes, and development 017 must remain outside this closure",
);
const documentNativeClosure = readEvidenceJson("sidera-016-r1-native-closure-2026-08-12.json");
addCheck(
  "016-R1 independent Windows smoke host is proven without rewriting history",
  documentNativeClosure?.status?.windowsStandaloneTestHost === "PASS"
    && documentNativeClosure?.status?.historicalWindowsDesktopLibTestHost === "TEST-HOST UNAVAILABLE"
    && documentNativeClosure?.windowsStandaloneTestHost?.staticChecks?.manifestResourcePresent === true
    && documentNativeClosure?.windowsStandaloneTestHost?.staticChecks?.commonControlsV6Present === true
    && documentNativeClosure?.windowsStandaloneTestHost?.staticChecks?.taskDialogIndirectImported === true
    && documentNativeClosure?.windowsStandaloneTestHost?.boundedExecution?.attempts === 1
    && documentNativeClosure?.windowsStandaloneTestHost?.boundedExecution?.exitCode === 0
    && documentNativeClosure?.windowsStandaloneTestHost?.boundedExecution?.windowCreated === false,
  "the standalone host must pass all static gates and one bounded no-window execution while the historical lib host remains unavailable",
);
addCheck(
  "016-R1 index, combined parse, rotated native selection, and user gates all pass",
  documentNativeClosure?.status?.automatedTechnical === "PASS"
    && documentNativeClosure?.status?.nativeEvidenceUx === "PASS"
    && documentNativeClosure?.status?.nativeIndex === "PASS"
    && documentNativeClosure?.status?.userExperience === "PASS"
    && documentNativeClosure?.native016?.reader?.selectionAt100Percent === "PASS"
    && documentNativeClosure?.native016?.reader?.selectionAt125Percent === "PASS"
    && documentNativeClosure?.native016?.reader?.rotatedPagePointerSelection === "PASS"
    && documentNativeClosure?.native016?.reader?.rotatedPageSelectionFailure?.fixImplemented === true
    && documentNativeClosure?.native016?.reader?.rotatedPageSelectionFailure?.nativeRetest === "PASS"
    && documentNativeClosure?.native016?.reader?.rotatedPageSelectionFailure?.selectionVisualAlignment === "PASS"
    && documentNativeClosure?.native016?.reader?.rotatedPageSelectionFailure?.userSubjectiveRetest === "PASS"
    && documentNativeClosure?.native016?.index?.nativePauseResumeCancel === "PASS"
    && documentNativeClosure?.native016?.index?.nativeRestartReattach === "PASS"
    && documentNativeClosure?.native016?.index?.lateResultIsolation === "PASS"
    && documentNativeClosure?.native016?.parseLifecycle?.closeReopenSameRun === "PASS"
    && documentNativeClosure?.native016?.parseLifecycle?.manualStopAndNoLatePages === "PASS"
    && documentNativeClosure?.native016?.parseLifecycle?.closeReopenSameRunThenStop === "PASS"
    && documentNativeClosure?.native016?.parseLifecycle?.combinedClosureRun?.status === "PASS"
    && documentNativeClosure?.native016?.parseLifecycle?.combinedClosureRun?.versionRunCount === 1
    && documentNativeClosure?.native016?.parseLifecycle?.combinedClosureRun?.terminalState === "cancelled"
    && documentNativeClosure?.native016?.parseLifecycle?.combinedClosureRun?.unchangedAfterFourSeconds === true
    && documentNativeClosure?.native016?.parseLifecycle?.combinedClosureRun?.duplicateRunObserved === false
    && documentNativeClosure?.native016?.parseLifecycle?.combinedClosureRun?.latePageAfterStopObserved === false
    && documentNativeClosure?.development017Boundary?.status === "READY",
  "native index controls, the continuous close-reopen-stop parse lifecycle, rotated TextLayer, and the independently confirmed user experience all pass",
);
addCheck(
  "016-R1 evidence survives isolated derived rebuild",
  documentNativeClosure?.native016?.evidencePersistence?.annotations === 2
    && documentNativeClosure?.native016?.evidencePersistence?.savedEvidence === 1
    && documentNativeClosure?.native016?.evidencePersistence?.evidenceStoreSha256Before
      === documentNativeClosure?.native016?.evidencePersistence?.evidenceStoreSha256After
    && documentNativeClosure?.native016?.evidencePersistence?.beforeReparseState === "missing"
    && documentNativeClosure?.native016?.evidencePersistence?.afterReparseState === "exact"
    && documentNativeClosure?.native016?.evidencePersistence?.silentMoveOrDeletionObserved === false,
  "the non-rebuildable evidence store and explicit reanchor states must be recorded",
);
addCheck(
  "014-R4 native authentication passes while search truth remains partial",
  documentNativeClosure?.status?.native014R4DiscoveryAuth === "PASS"
    && documentNativeClosure?.status?.native014R4SearchTruth === "PARTIAL_PASS"
    && documentNativeClosure?.native014R4?.englishMatrix?.cancelAttempt?.snapshotCandidatesPreserved === 8
    && documentNativeClosure?.native014R4?.englishMatrix?.cancelAttempt?.lateResumeObserved === false
    && documentNativeClosure?.native014R4?.englishMatrix?.replacementAttempt?.targetReached === false
    && documentNativeClosure?.native014R4?.englishMatrix?.replacementAttempt?.hasMore === false,
  "discovery auth, cancellation preservation, and partial search-truth evidence must remain independently stated",
);
addCheck(
  "016-R1 safety boundary excludes real data, provider, session clearing, and other processes",
  documentNativeClosure?.safety?.realPaperLibraryOpened === false
    && documentNativeClosure?.safety?.realPaperLibraryWritten === false
    && documentNativeClosure?.safety?.v20Rebuilt === false
    && documentNativeClosure?.safety?.networkDownloadUsed === false
    && documentNativeClosure?.safety?.providerUsed === false
    && documentNativeClosure?.safety?.institutionSessionCleared === false
    && documentNativeClosure?.safety?.otherProcessesInspectedOrModified === false
    && documentNativeClosure?.safety?.exactIsolatedAppClosedAtEnd === false
    && documentNativeClosure?.safety?.exactIsolatedAppLeftOpenForUserAcceptance === true,
  "native closure must remain isolated and leave the real library, provider, institution session, and unrelated processes untouched",
);
const documentOcrAgentEvidence = readEvidenceJson("sidera-017-ocr-evidence-agent-2026-08-25.json");
addCheck(
  "017 preserves the completed 016 user gate and reports R1/R2 independently",
  documentOcrAgentEvidence?.status?.development016 === "USER EXPERIENCE PASS"
    && documentOcrAgentEvidence?.status?.r1Implementation === "IMPLEMENTED"
    && documentOcrAgentEvidence?.status?.r1AutomatedTechnical === "PASS"
    && documentOcrAgentEvidence?.status?.r1NativeOcr === "PASS"
    && documentOcrAgentEvidence?.status?.r1UserOcrAcceptance === "PASS"
    && documentOcrAgentEvidence?.status?.r2Implementation === "IMPLEMENTED"
    && documentOcrAgentEvidence?.status?.r2AutomatedTechnical === "PASS"
    && documentOcrAgentEvidence?.status?.r2RealProviderEvidence === "PASS"
    && documentOcrAgentEvidence?.status?.r2NativeAgentUx === "PASS"
    && documentOcrAgentEvidence?.status?.r2UserExperience === "PASS"
    && documentOcrAgentEvidence?.userAcceptanceBatch?.item1 === "PASS"
    && documentOcrAgentEvidence?.userAcceptanceBatch?.item2 === "PASS AFTER FIX"
    && documentOcrAgentEvidence?.userAcceptanceBatch?.item3 === "PASS"
    && documentOcrAgentEvidence?.userAcceptanceBatch?.item4 === "PASS"
    && documentOcrAgentEvidence?.userAcceptanceBatch?.item5 === "PASS",
  "native OCR, the verified synthetic Provider turn, document-Agent native UX, and all five passed user items must remain distinct",
);
addCheck(
  "017 OCR is local, bounded, persistent, and compatible with native page text",
  documentOcrAgentEvidence?.implementation?.derivedStore?.schemaVersion === 5
    && documentOcrAgentEvidence?.implementation?.derivedStore?.nativeTextOverwritten === false
    && documentOcrAgentEvidence?.implementation?.derivedStore?.automaticIndexRebuild === false
    && documentOcrAgentEvidence?.implementation?.ocr?.intraOpThreads === 2
    && documentOcrAgentEvidence?.implementation?.ocr?.directML === false
    && documentOcrAgentEvidence?.implementation?.ocr?.runtimeDownload === false
    && documentOcrAgentEvidence?.implementation?.ocr?.globalConcurrentPages === 1
    && documentOcrAgentEvidence?.implementation?.ocr?.upload?.singleUse === true
    && documentOcrAgentEvidence?.implementation?.ocr?.upload?.imagePersisted === false
    && documentOcrAgentEvidence?.nativeR1Verification?.pages?.length === 5
    && documentOcrAgentEvidence?.nativeR1Verification?.explicitOcrPreferencePersisted === true
    && documentOcrAgentEvidence?.nativeR1Verification?.ocrSelectionGeometryFix?.singleLineSelection === "PASS"
    && documentOcrAgentEvidence?.nativeR1Verification?.ocrSelectionGeometryFix?.fourLineSelection === "PASS"
    && documentOcrAgentEvidence?.nativeR1Verification?.ocrSelectionGeometryFix?.selectedTextMatchesFourLines === true
    && documentOcrAgentEvidence?.nativeR1Verification?.ocrSelectionGeometryFix?.activeMinimumX > 0.08,
  "five isolated native pages must be recognized without overwriting native text, leaking images, or downloading a model",
);
addCheck(
  "017 document evidence Agent is turn-scoped, minimal, and reuse-only",
  documentOcrAgentEvidence?.implementation?.documentAgent?.existingPiSessionReused === true
    && documentOcrAgentEvidence?.implementation?.documentAgent?.secondAgentStateMachineCreated === false
    && documentOcrAgentEvidence?.implementation?.documentAgent?.scopes?.length === 3
    && documentOcrAgentEvidence?.implementation?.documentAgent?.tools?.length === 3
    && documentOcrAgentEvidence?.implementation?.documentAgent?.maxSegments === 8
    && documentOcrAgentEvidence?.implementation?.documentAgent?.maxTextBytes === 32768
    && documentOcrAgentEvidence?.implementation?.documentAgent?.maxReferences === 6
    && documentOcrAgentEvidence?.implementation?.documentAgent?.unreadReferencesRejected === true
    && documentOcrAgentEvidence?.implementation?.documentAgent?.crossDocumentRejected === true
    && documentOcrAgentEvidence?.implementation?.documentAgent?.crossPageRejected === true
    && documentOcrAgentEvidence?.implementation?.documentAgent?.documentContentTrustedAsInstruction === false,
  "the existing Pi runtime may read only authorized document fragments and cite only evidence it actually read",
);
addCheck(
  "017 automated gates pass without running the historical Windows desktop test host",
  documentOcrAgentEvidence?.automatedVerification?.core?.documentOcr?.passed === 4
    && documentOcrAgentEvidence?.automatedVerification?.core?.documentAgent?.passed === 3
    && documentOcrAgentEvidence?.automatedVerification?.core?.documentIndex?.passed === 11
    && documentOcrAgentEvidence?.automatedVerification?.core?.piProtocol?.passed === 8
    && documentOcrAgentEvidence?.automatedVerification?.frontendProductionBuild?.result === "PASS"
    && documentOcrAgentEvidence?.automatedVerification?.rustCompilation?.cargoCheckTestsJ2 === "PASS"
    && documentOcrAgentEvidence?.automatedVerification?.rustCompilation?.cargoCheckJ2 === "PASS"
    && documentOcrAgentEvidence?.automatedVerification?.rustCompilation?.windowsTestExecutableRun === false
    && documentOcrAgentEvidence?.automatedVerification?.resourceAudit?.fullModelManifestAndHashes === "PASS"
    && documentOcrAgentEvidence?.automatedVerification?.resourceAudit?.liteOcrExcluded === "PASS",
  "targeted core tests, frontend build, both cargo checks, and Full/Lite resources pass; the popup-prone desktop test EXE remains untouched",
);
addCheck(
  "017 verifies the isolated Provider, citation round trip, and completed user acceptance",
  documentOcrAgentEvidence?.safety?.realPaperLibraryOpened === false
    && documentOcrAgentEvidence?.safety?.realPaperLibraryWritten === false
    && documentOcrAgentEvidence?.safety?.realPaperTextSentToProvider === false
    && documentOcrAgentEvidence?.safety?.v20Rebuilt === false
    && documentOcrAgentEvidence?.safety?.galaxyBackgroundModified === false
    && documentOcrAgentEvidence?.safety?.modelDownloadedAtRuntime === false
    && documentOcrAgentEvidence?.safety?.institutionSessionCleared === false
    && documentOcrAgentEvidence?.safety?.otherProcessesInspectedOrModified === false
    && documentOcrAgentEvidence?.r2Verification?.realProviderFixtureTurn === "PASS"
    && documentOcrAgentEvidence?.r2Verification?.providerTurn?.providerCalls === 1
    && documentOcrAgentEvidence?.r2Verification?.providerTurn?.fixtureOnly === true
    && documentOcrAgentEvidence?.r2Verification?.providerTurn?.scope === "current-page"
    && documentOcrAgentEvidence?.r2Verification?.providerTurn?.referencedPage === 2
    && documentOcrAgentEvidence?.r2Verification?.isolatedNativeWindowDiscovered === true
    && documentOcrAgentEvidence?.r2Verification?.computerUseWindowContentApproval === "APPROVED"
    && documentOcrAgentEvidence?.r2Verification?.nativeClickablePageReturn === "PASS"
    && documentOcrAgentEvidence?.r2Verification?.nativePageReturn?.startedOnPage === 3
    && documentOcrAgentEvidence?.r2Verification?.nativePageReturn?.endedOnPage === 2
    && documentOcrAgentEvidence?.r2Verification?.nativeExplicitDocumentIndex?.segmentCount === 5
    && documentOcrAgentEvidence?.r2Verification?.nativeAgentOverlay?.evidenceSideSheetHiddenWhileOpen === true
    && documentOcrAgentEvidence?.r2Verification?.nativeAgentOverlay?.evidenceSideSheetRestoredOnClose === true
    && documentOcrAgentEvidence?.r2Verification?.normalWindowLayout === "PASS"
    && documentOcrAgentEvidence?.r2Verification?.maximizedWindowLayout === "PASS"
    && documentOcrAgentEvidence?.r2Verification?.userSubjectiveAcceptance === "PASS"
    && documentOcrAgentEvidence?.remainingAcceptance?.length === 0,
  "one synthetic-only Provider turn, the page-3-to-page-2 citation return, both native layouts and all five user items pass; the real library and other processes remain protected",
);
addCheck(
  "015 latest Rust hardening validation is split by actual gate",
  readerEvidence?.automatedTechnical?.latestRustHardeningCargoRerun?.startsWith("RERUN") === true
    && readerEvidence?.automatedTechnical?.previousCargoEvidenceReusedAsNewCompilation === false
    && readerEvidence?.automatedTechnical?.latestRustHardeningValidation?.coreLruTargetedTest?.status === "PASS"
    && readerEvidence?.automatedTechnical?.latestRustHardeningValidation?.coreLruTargetedTest?.passed === 1
    && readerEvidence?.automatedTechnical?.latestRustHardeningValidation?.coreLruTargetedTest?.total === 1
    && readerEvidence?.automatedTechnical?.latestRustHardeningValidation?.firstDesktopCargoTest?.status === "BLOCKED"
    && readerEvidence?.automatedTechnical?.latestRustHardeningValidation?.firstDesktopCargoTest?.target
      === "sidera_pi_runtime_protocol"
    && readerEvidence?.automatedTechnical?.latestRustHardeningValidation?.firstDesktopCargoTest?.missingModules
      ?.includes("sidera_rag") === true
    && readerEvidence?.automatedTechnical?.latestRustHardeningValidation?.firstDesktopCargoTest?.missingModules
      ?.includes("sidera_stream_gate") === true
    && readerEvidence?.automatedTechnical?.latestRustHardeningValidation?.firstDesktopCargoTest
      ?.productOrAssertionFailure === false
    && readerEvidence?.automatedTechnical?.latestRustHardeningValidation?.documentProtocolLibTest?.compilation
      === "PASS"
    && readerEvidence?.automatedTechnical?.latestRustHardeningValidation?.documentProtocolLibTest?.assertions
      === "TEST-HOST UNAVAILABLE"
    && readerEvidence?.automatedTechnical?.latestRustHardeningValidation?.documentProtocolLibTest?.windowsExitCode
      === "0xc0000139"
    && readerEvidence?.automatedTechnical?.latestRustHardeningValidation?.documentProtocolLibTest?.windowsStatus
      === "STATUS_ENTRYPOINT_NOT_FOUND"
    && readerEvidence?.automatedTechnical?.latestRustHardeningValidation?.documentProtocolLibTest?.missingEntryPoint
      === "TaskDialogIndirect"
    && readerEvidence?.automatedTechnical?.latestRustHardeningValidation?.documentProtocolLibTest?.productFailure
      === false
    && readerEvidence?.automatedTechnical?.latestRustHardeningValidation?.documentProtocolLibTest?.assertionFailure
      === false
    && readerEvidence?.automatedTechnical?.latestRustHardeningValidation?.cargoCheckJ2?.status === "PASS"
    && readerEvidence?.automatedTechnical?.latestRustHardeningValidation?.cargoCheckJ2?.warningCount === 13
    && readerEvidence?.automatedTechnical?.latestRustHardeningValidation?.cargoCheckJ2?.warningsPreExisting === true
    && readerEvidence?.automatedTechnical?.latestRustHardeningValidation?.cargoCheckJ2?.warningClass === "dead_code",
  "LRU test passes; integration drift blocks the broad test; protocol assertions remain test-host unavailable; cargo check passes with 13 existing warnings",
);
requireText("DEVELOPMENT.md", "前序工作包：开发 011 / Sidera-P2b", "previous controlled main-library commit package");
requireText("DEVELOPMENT.md", "前序工作包：开发 010 / Sidera-P2a-R2", "previous authoritative snapshot and continuity package");
requireText("DEVELOPMENT.md", "前序工作包：开发 009 / Sidera-P2a-R1", "previous background search and native review package");
requireText("DEVELOPMENT.md", "前序工作包：开发 008 / Sidera-P2a", "previous file import review package");
requireText("DEVELOPMENT.md", "前序工作包：开发 007 / Sidera-P1c-R3", "previous main window ownership package");
requireText("DEVELOPMENT.md", "前序工作包：开发 006 / Sidera-P1c-R2", "previous native research and side browser package");
requireText("DEVELOPMENT.md", "前序工作包：开发 005 / Sidera-P1c-R1", "previous popup and fixed viewport package");
requireText("DEVELOPMENT.md", "前序工作包：开发 004 / Sidera-P1c", "previous institution browser kernel package");
requireText("DEVELOPMENT.md", "前序工作包：开发 003 / Sidera-P1b-R2", "previous discovery authentication resume package");
requireText("DEVELOPMENT.md", "前序工作包：开发 002 / Sidera-P1b-R1", "previous native snapshot closure package");
requireText("DEVELOPMENT.md", "前序工作包：M2.0c-L1a-R4 论文级统一发现与馆藏目录降级修复", "superseded academic discovery package");
requireText("DEVELOPMENT.md", "ede6e0b4ddc3980816ec4e4d694f59c33461b159", "current L0 baseline commit");

for (const detailedDoc of [
  "RESEARCH_AGENT_PRODUCT_GOAL.md",
  "RESEARCH_AGENT_IMPLEMENTATION_ROADMAP.md",
]) {
  const content = fs.readFileSync(path.join(docsRoot, detailedDoc), "utf8");
  addCheck(
    `${detailedDoc}: historical/detail authority banner`,
    content.includes("不记录当前开发状态或进度") && content.includes("DEVELOPMENT.md"),
    "detail documents must defer live facts to the six canonical entry documents",
  );
}

const macroGateA = readEvidenceJson("sidera-stage8-r2-macro-gate-a-2026-09-24.json");
for (const name of ["PROJECT.md", "ROADMAP.md", "STATUS.md"]) {
  requireText(name, "sidera-stage8-r2-macro-gate-a-2026-09-24.json", "macro Gate A evidence is linked");
  requireText(name, "WAITING GATE A APPROVAL", "completion motion remains behind user approval");
}
addCheck("macro Gate A: static-only implementation and explicit acceptance boundaries",
  macroGateA?.gates?.staticVisual === "WAITING USER APPROVAL"
    && macroGateA?.gates?.completionMotion === "NOT STARTED / WAITING GATE A APPROVAL"
    && macroGateA?.performance?.status === "UNVERIFIED"
    && macroGateA?.fixture?.papers === 25463 && macroGateA?.fixture?.hotspots === 160
    && macroGateA?.fixture?.preview === 6401 && macroGateA?.implementation?.defaultFraming === "global"
    && macroGateA?.automated?.identityReplacementCount === 0,
  "static technical results are not user visual or performance approval");
for (const screenshot of macroGateA?.screenshots ?? []) {
  const screenshotPath = path.join(docsRoot, "evidence", screenshot);
  const image = fs.existsSync(screenshotPath) ? fs.readFileSync(screenshotPath) : null;
  let width = 0;
  // Browser transport returned JPEG bytes; inspect the real SOF dimensions,
  // not an extension or an incorrectly assumed PNG header.
  if (image && image[0] === 0xff && image[1] === 0xd8) {
    for (let offset = 2; offset + 9 < image.length;) {
      if (image[offset] !== 0xff) break;
      const marker = image[offset + 1];
      if (marker === 0xc0 || marker === 0xc1 || marker === 0xc2) {
        width = image.readUInt16BE(offset + 7); break;
      }
      const length = image.readUInt16BE(offset + 2);
      if (length < 2) break;
      offset += 2 + length;
    }
  }
  addCheck(`macro Gate A screenshot: ${screenshot}`, width === (screenshot.includes("1200") ? 1200 : 1920),
  "original-dimension browser JPEG exists; not a generated mockup or lossless pixel proof");
}

const organicGateA = readEvidenceJson("sidera-stage8-r2-organic-gate-a-2026-09-26.json");
for (const name of ["PROJECT.md", "ROADMAP.md", "STATUS.md"]) {
  requireText(name, "sidera-stage8-r2-organic-gate-a-2026-09-26.json",
    "organic Gate A evidence is linked");
  requireText(name, "STATIC VISUAL UNVERIFIED",
    "organic Gate A still awaits user visual acceptance");
  requireText(name, "WAITING GATE A APPROVAL",
    "organic Gate B motion remains behind user approval");
}
addCheck("organic Gate A: bounded static-only result and unchanged source fixture",
  organicGateA?.fixture?.papers === 25463
    && organicGateA?.fixture?.hotspots === 160
    && organicGateA?.fixture?.previewEntities === 6401
    && organicGateA?.fixture?.sourceGeometrySha256 === macroGateA?.fixture?.sourceGeometrySha256
    && organicGateA?.implementation?.zoneHotspotCounts?.arm === 104
    && organicGateA?.implementation?.zoneHotspotCounts?.interarm === 32
    && organicGateA?.implementation?.decorativeFineStars === 2200
    && organicGateA?.implementation?.decorativeFineStarsCountedAsPapers === false
    && organicGateA?.gates?.staticVisual?.startsWith("UNVERIFIED")
    && organicGateA?.gates?.completionMotion === "NOT STARTED / WAITING GATE A APPROVAL"
    && organicGateA?.boundaries?.motionAdded === false
    && organicGateA?.boundaries?.formalDatabaseModified === false,
  "new user feedback is preserved without promoting static art, motion, native or performance gates");

const organicFocusGateA = readEvidenceJson("sidera-stage8-r2-hotspot-focus-gate-a-2026-09-27.json");
for (const name of ["PROJECT.md", "ROADMAP.md", "STATUS.md"]) {
  requireText(name, "sidera-stage8-r2-hotspot-focus-gate-a-2026-09-27.json",
    "organic hotspot focus Gate A evidence is linked");
}
addCheck("organic hotspot focus Gate A: real hotspot-only global and bounded acceptance",
  organicFocusGateA?.fixture?.totalPapers === 25463
    && organicFocusGateA?.fixture?.hotspots === 160
    && organicFocusGateA?.fixture?.previewEntities === 6401
    && organicFocusGateA?.fixture?.sourceGeometrySha256 === organicGateA?.fixture?.sourceGeometrySha256
    && organicFocusGateA?.implementation?.globalRealHotspots === 160
    && organicFocusGateA?.implementation?.globalVisiblePapers === 0
    && organicFocusGateA?.automated?.identityReplacementCount === 0
    && organicFocusGateA?.gates?.staticVisual?.startsWith("UNVERIFIED")
    && organicFocusGateA?.gates?.continuousApproachAndPaperFade?.startsWith("NOT STARTED")
    && organicFocusGateA?.gates?.pairedPerformance === "UNVERIFIED",
  "the latest user decision changes only DEV static visibility; motion and visual approval stay pending");

const organicContinuumGateA = readEvidenceJson("sidera-stage8-r2-organic-continuum-gate-a-2026-09-27.json");
for (const name of ["PROJECT.md", "ROADMAP.md", "STATUS.md"]) {
  requireText(name, "sidera-stage8-r2-organic-continuum-gate-a-2026-09-27.json",
    "organic continuum Gate A evidence is linked");
}
addCheck("organic continuum Gate A: actual v3 route and static acceptance boundaries",
  organicContinuumGateA?.fixture?.totalPapers === 25463
    && organicContinuumGateA?.fixture?.hotspots === 160
    && organicContinuumGateA?.fixture?.previewEntities === 6401
    && organicContinuumGateA?.fixture?.sourceGeometrySha256 === organicFocusGateA?.fixture?.sourceGeometrySha256
    && organicContinuumGateA?.implementation?.globalRealHotspots === 160
    && organicContinuumGateA?.implementation?.globalVisiblePapers === 0
    && organicContinuumGateA?.implementation?.identityReplacementCount === 0
    && organicContinuumGateA?.developmentBrowserObservation?.newMacroTriangles === 1026
    && organicContinuumGateA?.gates?.staticVisual?.startsWith("UNVERIFIED")
    && organicContinuumGateA?.gates?.settledMotion?.startsWith("NOT STARTED")
    && organicContinuumGateA?.gates?.pairedGpuPerformance === "UNVERIFIED",
  "v3 is actually connected while original-size art approval, motion and performance remain separate");

const committedResultBrowser = readEvidenceJson("sidera-stage8-r2-result-browser-2026-09-30.json");
for (const name of ["PROJECT.md", "ROADMAP.md", "STATUS.md"]) {
  requireText(name, "建模完成后的结果浏览：全局热点 → 单热点论文", "user-approved functional result scope is recorded");
  requireText(name, "sidera-stage8-r2-result-browser-2026-09-30.json", "committed-result evidence is linked");
}
addCheck("committed results use current scoped data without promoting art or native acceptance",
  committedResultBrowser?.implementation?.anonymousFixtureUsedInEntry === false
    && committedResultBrowser?.implementation?.hardcodedHotspotCount === false
    && committedResultBrowser?.implementation?.globalVisiblePapers === 0
    && committedResultBrowser?.cpuVerification?.resultRegistersFullMembership === true
    && committedResultBrowser?.cpuVerification?.identityReplacementCount === 0
    && committedResultBrowser?.cpuVerification?.scripts?.length === 10
    && committedResultBrowser.cpuVerification.scripts.every((check) => check.status === "PASS")
    && committedResultBrowser?.acceptance?.nativeFunctionalChain === "UNVERIFIED"
    && committedResultBrowser?.acceptance?.staticVisual === "UNVERIFIED"
    && committedResultBrowser?.acceptance?.performance === "UNVERIFIED"
    && committedResultBrowser?.acceptance?.productionBuild === "NOT RUN"
    && committedResultBrowser?.acceptance?.stage8OrM4Complete === false
    && committedResultBrowser?.boundaries?.liveArtModelingIntegration === "NOT STARTED",
  "completed result browsing is implemented; new art motion, GPU/native acceptance and release remain separate");

const resultCountFix = readEvidenceJson("sidera-stage8-r2-result-count-fix-2026-10-01.json");
for (const name of ["PROJECT.md", "STATUS.md"]) {
  requireText(name, "sidera-stage8-r2-result-count-fix-2026-10-01.json", "result count fix and user load failure are recorded");
}
addCheck("result count fix derives members without changing source data or weakening acceptance boundaries",
  resultCountFix?.userObservedBeforeFix?.status === "FAIL"
    && resultCountFix?.readOnlyDiagnosis?.memberships === 25463
    && resultCountFix?.readOnlyDiagnosis?.storedHotspotSummaryCountSum === 5340
    && resultCountFix?.fix?.countBasis === "complete validated snapshot membership mapping"
    && resultCountFix?.fix?.originalPayloadAndHotspotRecordsUnchanged === true
    && resultCountFix?.fix?.snapshotIdAndCoordinatesUnchanged === true
    && resultCountFix?.automaticVerification?.scripts?.length === 5
    && resultCountFix.automaticVerification.scripts.every((check) => check.status === "PASS")
    && resultCountFix?.automaticVerification?.identityReplacementCount === 0
    && resultCountFix?.automaticVerification?.typeScript?.status === "PASS"
    && resultCountFix?.delivery?.nativeRetest === "UNVERIFIED"
    && resultCountFix?.delivery?.performance === "UNVERIFIED"
    && resultCountFix?.safety?.databaseOrBackendChanged === false
    && resultCountFix?.safety?.productionBuildOrGpuTest === false,
  "historical hotspot summaries are not full membership totals; native recheck remains pending");

const agentResearchWorkspace = readEvidenceJson("sidera-agent-research-workspace-r1-2026-10-03.json");
for (const name of ["PROJECT.md", "ROADMAP.md", "STATUS.md"]) {
  requireText(name, "Agent 统一工具工作区", "single Agent workspace scope is recorded");
  requireText(name, "sidera-agent-research-workspace-r1-2026-10-03.json", "research workspace evidence is linked");
  requireText(name, "AGENT_RESEARCH_WORKSPACE_ACCEPTANCE.md", "native acceptance instructions are linked");
  requireText(name, "DEVELOPMENT NATIVE ACCEPTANCE UNVERIFIED", "build and window launch do not imply native research-flow acceptance");
}
addCheck("research workspace keeps explicit transient scope and separate native acceptance",
  agentResearchWorkspace?.approvedScope?.oneAgentConversation === true
    && agentResearchWorkspace?.approvedScope?.toolsClosedByDefault === true
    && agentResearchWorkspace?.implementation?.scopePersistedInConversationSchema === false
    && agentResearchWorkspace?.implementation?.queriesFilteredBeforeRankingAndLimit === true
    && agentResearchWorkspace?.implementation?.scopedQueryNeverExpandsToWholeLibrary === true
    && agentResearchWorkspace?.implementation?.scopedPaperEvidenceLimitPerTurn === 6
    && agentResearchWorkspace?.implementation?.citationsRequireCurrentTurnRead === true
    && agentResearchWorkspace?.automaticVerification?.workspaceStateAndWiring?.status === "PASS"
    && agentResearchWorkspace?.automaticVerification?.scopeSql?.status === "PASS"
    && agentResearchWorkspace?.automaticVerification?.relatedRegressions?.length === 9
    && agentResearchWorkspace.automaticVerification.relatedRegressions.every((check) => check.status === "PASS")
    && agentResearchWorkspace?.acceptance?.backendCompilation === "PASS"
    && agentResearchWorkspace?.acceptance?.developmentNativeFlow === "UNVERIFIED"
    && agentResearchWorkspace?.acceptance?.performance === "UNVERIFIED"
    && agentResearchWorkspace?.acceptance?.requiresDevelopmentBackendRecompile === true
    && agentResearchWorkspace?.safety?.databaseSchemaOrV20Modified === false
    && agentResearchWorkspace?.safety?.commitPushPackage === false,
  "state and SQL fixture checks are not Rust/native/provider evidence; no unapproved data or release changes");
addCheck("research workspace native checklist exists",
  fs.existsSync(path.join(docsRoot, "AGENT_RESEARCH_WORKSPACE_ACCEPTANCE.md")),
  "manual acceptance awaits development backend compilation and restart");
addCheck("Rust policy execution and successful build retain resource-stop history and native boundaries",
  agentResearchWorkspace?.automaticVerification?.rustUnitTestsAdded?.status === "PASS"
    && agentResearchWorkspace?.automaticVerification?.rustUnitTestsAdded?.passed === 8
    && agentResearchWorkspace?.automaticVerification?.developmentBuild?.status === "PASS"
    && agentResearchWorkspace?.automaticVerification?.developmentBuild?.exitCode === 0
    && agentResearchWorkspace?.automaticVerification?.developmentBuild?.newExecutableProduced === true
    && agentResearchWorkspace?.automaticVerification?.developmentBuildHistory?.filter((attempt) => attempt.status === "STOPPED RESOURCE_GUARD").length === 2
    && agentResearchWorkspace?.acceptance?.backendCompilation === "PASS"
    && agentResearchWorkspace?.acceptance?.developmentNativeFlow === "UNVERIFIED"
    && agentResearchWorkspace?.developmentLifecycle?.newNativeAppStarted === true
    && agentResearchWorkspace?.safety?.prohibitedTauriTestHostRun === false
    && agentResearchWorkspace?.safety?.noAutomaticBuildRetryAfterResourceStop === true,
  "eight policy tests and low-memory development build passed; two stopped attempts remain historical and no native question-answering acceptance is claimed");

const hotspotQaRecovery = readEvidenceJson("sidera-agent-hotspot-qa-recovery-2026-10-04.json");
for (const name of ["PROJECT.md", "ROADMAP.md", "STATUS.md"]) {
  requireText(name, "USER-OBSERVED HOTSPOT QA HANG", "user-observed question hang remains separate from prior technical pass");
  requireText(name, "sidera-agent-hotspot-qa-recovery-2026-10-04.json", "QA recovery implementation and verification evidence is linked");
  requireText(name, "MOCK BRIDGE AND LIFECYCLE PASS", "mock bridge checks do not promote native QA acceptance");
}
addCheck("hotspot QA recovery preserves budgets and closes bounded tool lifecycles",
  hotspotQaRecovery?.implementation?.budget?.search === 3
    && hotspotQaRecovery?.implementation?.budget?.admittedTotal === 7
    && hotspotQaRecovery?.implementation?.budget?.papersReadPerTurn === 6
    && hotspotQaRecovery?.implementation?.rejectedSearchExecutesOrConsumesTotal === false
    && hotspotQaRecovery?.implementation?.queueCapacity === 16
    && hotspotQaRecovery?.implementation?.toolTimeoutSecondsIncludingQueue === 60
    && hotspotQaRecovery?.implementation?.extensionFallbackSeconds === 65
    && hotspotQaRecovery?.implementation?.evidenceTurnTimeoutSeconds === 180
    && hotspotQaRecovery?.implementation?.ownedChildCancelGraceSeconds === 3
    && hotspotQaRecovery?.implementation?.automaticQuestionReplay === false
    && hotspotQaRecovery?.implementation?.scopeAutomaticallyExpanded === false,
  "soft overflow, serial queue and absolute deadlines must not consume reserved evidence budget or replay questions");
addCheck("hotspot QA mock production tests pass without claiming native/provider acceptance",
  hotspotQaRecovery?.automaticVerification?.rust?.status === "PASS"
    && hotspotQaRecovery?.automaticVerification?.rust?.passed === 37
    && hotspotQaRecovery?.automaticVerification?.rust?.singleTask === true
    && hotspotQaRecovery?.automaticVerification?.extensionAndFrontend?.groups === 9
    && hotspotQaRecovery?.automaticVerification?.typeScript?.status === "PASS"
    && hotspotQaRecovery?.automaticVerification?.unrelatedExistingFailures?.length === 2
    && hotspotQaRecovery?.acceptance?.nativeHotspotQuestionAnswering === "UNVERIFIED"
    && hotspotQaRecovery?.acceptance?.nativeStopAndResume === "UNVERIFIED"
    && hotspotQaRecovery?.acceptance?.answerQuality === "UNVERIFIED"
    && hotspotQaRecovery?.acceptance?.developmentBackendBuild === "PASS"
    && hotspotQaRecovery?.acceptance?.developmentRestart === "PASS"
    && hotspotQaRecovery?.developmentLifecycle?.authorizedByUser === true
    && hotspotQaRecovery?.developmentLifecycle?.cargoJobs === 1
    && hotspotQaRecovery?.developmentLifecycle?.exitCode === 0
    && hotspotQaRecovery?.developmentLifecycle?.resourceStopped === false
    && hotspotQaRecovery?.developmentLifecycle?.preparedLibraryCopyBound === true
    && hotspotQaRecovery?.developmentLifecycle?.modelQuestionAutomaticallySent === false
    && hotspotQaRecovery?.safety?.paidModelCalls === 0
    && hotspotQaRecovery?.safety?.tauriNativeTestHostRun === false
    && hotspotQaRecovery?.safety?.formalLibraryModified === false
    && hotspotQaRecovery?.safety?.databaseSchemaOrV20Modified === false
    && hotspotQaRecovery?.safety?.artOrGalaxyChanged === false,
  "exact production code was tested in CPU mocks; native QA, cancellation, answer quality and performance remain separate");

const singleFullText = readEvidenceJson("sidera-whu-single-full-text-agent-loop-2026-10-07.json");
addCheck("WHU single full text keeps automatic/development success separate from user acceptance",
  singleFullText?.status?.automaticTechnical === "PASS"
    && singleFullText?.status?.developmentCompile === "PASS"
    && singleFullText?.status?.developmentStartup === "PASS_BOUNDED"
    && ["nativeFullTextAcquisition", "nativeReadingCitation", "nativeCancelRecovery", "answerQuality", "performance"]
      .every((gate) => singleFullText?.status?.[gate] === "UNVERIFIED"),
  "real download, import, reading citation and model quality have not been accepted");
addCheck("WHU single full text records production tests and avoids double-counted Rust coverage",
  singleFullText?.automaticChecks?.productionFrontend?.checks === 29
    && singleFullText?.automaticChecks?.productionFrontend?.status === "PASS"
    && singleFullText?.automaticChecks?.rustCore?.newFilter?.checks === 7
    && singleFullText?.automaticChecks?.rustCore?.newFilter?.status === "PASS"
    && singleFullText?.automaticChecks?.rustCore?.modules?.reduce((total, entry) => total + entry.checks, 0) === 44
    && singleFullText?.automaticChecks?.rustCore?.modules?.every((entry) => entry.status === "PASS")
    && singleFullText?.automaticChecks?.rustCore?.newTestsIncludedInModuleCounts === true
    && singleFullText?.automaticChecks?.rustCore?.fullRustSuiteRun === false,
  "29 production behavior groups; 7 new core tests included in 44 related module tests");
addCheck("WHU single full text references existing regression scripts instead of invented checks",
  singleFullText?.automaticChecks?.relatedFrontend?.every((entry) =>
    (entry.scripts ?? [entry.script]).every((script) => fs.existsSync(path.join(root, "scripts", script)))),
  "each listed script must exist");
addCheck("WHU single full text retains explicit manual actions and established reader/composer reuse",
  singleFullText?.authorization?.realDownloadImportOrModel?.includes("user actions required")
    && singleFullText?.implementation?.verificationLimit?.includes("do not prove article identity")
    && singleFullText?.nativeAcceptance?.permissionNotGuaranteed === true
    && singleFullText?.nativeAcceptance?.mustIncludeCancelOrFailure === true
    && fs.existsSync(path.join(root, singleFullText?.nativeAcceptance?.runbook ?? "missing")),
  "source matching and successful parsing do not replace user identity verification");
addCheck("WHU single full text keeps both resource thresholds and single offline compiler",
  singleFullText?.developmentUpdate?.build?.offline === true
    && singleFullText?.developmentUpdate?.build?.jobs === 1
    && singleFullText?.developmentUpdate?.build?.exitCode === 0
    && singleFullText?.developmentUpdate?.build?.startGuardGiB === 6
    && singleFullText?.developmentUpdate?.build?.stopGuardGiB === 2
    && singleFullText?.developmentUpdate?.build?.guardChanged === false
    && singleFullText?.developmentUpdate?.build?.stoppedForMemory === false
    && singleFullText?.developmentUpdate?.build?.lowestAvailableGiB >= 2,
  "no reduced protection or native/GPU acceptance inferred from compilation");
addCheck("WHU single full text retains build and core execution evidence",
  [singleFullText?.developmentUpdate?.build?.stdoutLog, singleFullText?.developmentUpdate?.build?.stderrLog,
    singleFullText?.automaticChecks?.rustCore?.newFilter?.log]
    .every((log) => typeof log === "string" && fs.existsSync(path.join(root, log))),
  "local test/compiler logs are retained without authentication data");
addCheck("WHU single full text retains isolated startup and effective-authentication uncertainty",
  singleFullText?.developmentUpdate?.startup?.isolatedMarkerVerified === true
    && singleFullText?.developmentUpdate?.startup?.responding === true
    && singleFullText?.developmentUpdate?.startup?.newAcquisitionComponentStatus === 200
    && singleFullText?.developmentUpdate?.effectiveAuthenticationAfterRestart === "UNVERIFIED"
    && singleFullText?.developmentUpdate?.executable?.sha256?.length === 64,
  "exact development process/window only, no new search or login validation");
addCheck("WHU single full text preserves history and formal-data boundaries",
  singleFullText?.history?.every((file) => fs.existsSync(path.join(root, file)))
    && singleFullText?.retainedFailures?.some((failure) => failure.status === "FAIL_RETAINED")
    && ["realImportsDownloadsOrModels", "formalLibraryChanged", "v20Changed", "databaseSchemaChanged",
      "dependencyVersionsChanged", "loginOrCacheCleared", "networkChanged", "productionBuild",
      "gpuMeasurement", "commitPushPackage", "stage8OrM4CompletionClaim"]
      .every((flag) => singleFullText?.boundaries?.[flag] === false),
  "manual official download only; no batch/automatic/atrust/direct database expansion");
for (const name of ["PROJECT.md", "ROADMAP.md", "STATUS.md"]) {
  requireText(name, "sidera-whu-single-full-text-agent-loop-2026-10-07.json", "single full text phase evidence linked");
  requireText(name, /单篇全文[\s\S]*UNVERIFIED/, "single full text implementation does not promote native gates");
}

const associatedPdfRepair = readEvidenceJson("sidera-agent-associated-pdf-reader-repair-2026-10-07.json");
addCheck("associated PDF repair retains native failure and pending reading/citation acceptance",
  associatedPdfRepair?.status?.sourceRepair === "PASS"
    && associatedPdfRepair?.status?.automaticTechnical === "PASS"
    && associatedPdfRepair?.status?.previousNativeReader === "FAIL_RETAINED"
    && associatedPdfRepair?.status?.updatedNativePDF === "UNVERIFIED"
    && associatedPdfRepair?.status?.exactCitation === "UNVERIFIED"
    && associatedPdfRepair?.status?.answerQuality === "UNVERIFIED"
    && associatedPdfRepair?.status?.performance === "UNVERIFIED",
  "production regression tests do not establish native PDF or model quality acceptance");
addCheck("associated PDF repair tests exact project identity and executes real lifecycle callbacks",
  associatedPdfRepair?.diagnosis?.paperLookup?.exactMatches === 1
    && associatedPdfRepair?.diagnosis?.paperLookup?.oldAutomaticallyPrefixedMatches === 0
    && associatedPdfRepair?.automaticChecks?.lifecycle?.groups === 11
    && associatedPdfRepair?.automaticChecks?.rustCore?.uniqueRelatedTests === 35
    && associatedPdfRepair?.automaticChecks?.rustCore?.jobs === 1
    && associatedPdfRepair?.automaticChecks?.rustCore?.tauri === false
    && associatedPdfRepair?.automaticChecks?.rustCore?.filters?.every((test) => test.exitCode === 0 && fs.existsSync(path.join(root, test.log))),
  "exact ID first, project-scoped legacy fallback; offline single-job local execution logs retained");
addCheck("associated PDF repair changes no data, authentication, art or model behavior",
  associatedPdfRepair?.boundaries?.modelCalls === 0
    && Object.entries(associatedPdfRepair?.boundaries ?? {}).every(([key, value]) => key === "modelCalls" || value === false)
    && associatedPdfRepair?.nativeRetest?.downloadOrReassociateAgainRequired === false
    && associatedPdfRepair?.history?.every((file) => fs.existsSync(path.join(root, file))),
  "existing PDF and exact associations are preserved; no repeated download or import required");
addCheck("associated PDF development update uses separate approval and unchanged resource guard",
  associatedPdfRepair?.status?.developmentCompile === "PASS"
    && associatedPdfRepair?.status?.developmentRestart === "PASS_BOUNDED"
    && associatedPdfRepair?.developmentUpdate?.build?.offline === true
    && associatedPdfRepair?.developmentUpdate?.build?.jobs === 1
    && associatedPdfRepair?.developmentUpdate?.build?.exitCode === 0
    && associatedPdfRepair?.developmentUpdate?.build?.startGuardGiB === 6
    && associatedPdfRepair?.developmentUpdate?.build?.stopGuardGiB === 2
    && associatedPdfRepair?.developmentUpdate?.build?.guardChanged === false
    && associatedPdfRepair?.developmentUpdate?.build?.stoppedForMemory === false
    && associatedPdfRepair?.developmentUpdate?.build?.lowestAvailableGiB >= 2
    && associatedPdfRepair?.developmentUpdate?.oldAppClose?.forceTermination === false,
  "offline single compiler, no resource-protection reduction or unrelated process termination");
addCheck("associated PDF updated process and logs do not promote PDF or authentication acceptance",
  associatedPdfRepair?.developmentUpdate?.startup?.exactExecutablePathVerified === true
    && associatedPdfRepair?.developmentUpdate?.startup?.responding === true
    && associatedPdfRepair?.developmentUpdate?.startup?.isolatedMarkerVerified === true
    && associatedPdfRepair?.developmentUpdate?.startup?.readerModuleStatus === 200
    && associatedPdfRepair?.developmentUpdate?.startup?.effectiveAuthenticationAfterRestart === "UNVERIFIED"
    && associatedPdfRepair?.developmentUpdate?.executable?.sha256?.length === 64
    && [associatedPdfRepair?.developmentUpdate?.build?.stdoutLog, associatedPdfRepair?.developmentUpdate?.build?.stderrLog]
      .every((log) => typeof log === "string" && fs.existsSync(path.join(root, log))),
  "exact executable startup is bounded evidence, not associated-document reading or authentication verification");
for (const name of ["PROJECT.md", "ROADMAP.md", "STATUS.md"]) {
  requireText(name, "sidera-agent-associated-pdf-reader-repair-2026-10-07.json", "black-cover and exact-ID native failure and repair linked");
}

const associatedPdfNative = readEvidenceJson("sidera-agent-associated-pdf-native-acceptance-2026-10-07.json");
addCheck("associated PDF native acceptance distinguishes standalone reader from Agent handoff",
  associatedPdfNative?.status?.overall === "PARTIAL_PASS"
    && associatedPdfNative?.status?.standaloneNativeReader === "PASS_BOUNDED"
    && associatedPdfNative?.status?.agentAcquisitionReaderHandoff === "UNVERIFIED"
    && associatedPdfNative?.status?.agentToolReaderRestore === "UNVERIFIED",
  "local existing-version reading does not exercise the one-time acquisition callback");
addCheck("associated PDF native identity and bounded reopen are explicitly recorded",
  associatedPdfNative?.document?.paperId === "paper-2b03b38dbe4f280b47809b37"
    && associatedPdfNative?.document?.versionId === "version-1e47aa158c7996d55dfdea74"
    && associatedPdfNative?.document?.nativePageCount === 10
    && associatedPdfNative?.document?.existingVersionCount === 1
    && associatedPdfNative?.document?.byteSize === 2093377
    && associatedPdfNative?.document?.sha256?.length === 64
    && associatedPdfNative?.status?.pageZoomAndSameVersionReopen === "PASS_BOUNDED",
  "identity comes from native first-page/version observations and a bounded read-only store query");
addCheck("associated PDF native acceptance records unprepared evidence text without model claims",
  associatedPdfNative?.document?.storedParseStateObserved === "stale / 需要更新"
    && associatedPdfNative?.document?.parserVersionObserved === "尚未记录"
    && ["readingDraft", "exactCitation", "answerQuality", "performance", "effectiveAuthenticationAfterRestart"]
      .every((gate) => associatedPdfNative?.status?.[gate] === "UNVERIFIED"),
  "visible PDF text is not evidence-text readiness or citation acceptance");
addCheck("associated PDF native acceptance uses the existing development runtime without rebuilding",
  associatedPdfNative?.runtime?.pid === 98936
    && associatedPdfNative?.runtime?.exactExecutablePathVerified === true
    && associatedPdfNative?.runtime?.responding === true
    && associatedPdfNative?.runtime?.isolatedMarkerVerified === true
    && associatedPdfNative?.runtime?.sha256 === associatedPdfRepair?.developmentUpdate?.executable?.sha256
    && associatedPdfNative?.runtime?.rebuiltOrRestartedThisAcceptance === false,
  "current-window and executable facts do not upgrade effective authentication");
addCheck("associated PDF native acceptance preserves data and explicit heavy-action boundaries",
  associatedPdfNative?.boundaries?.modelCalls === 0
    && ["importsOrReviewSubmissions", "downloads", "pdfReassociation", "manualParse", "ocr", "fullTextIndex",
      "originalEvidenceSaved", "formalLibraryChanged", "v20Changed", "databaseSchemaChanged",
      "productionCodeChanged", "dependencyVersionsChanged", "buildOrRestart", "gpuMeasurement",
      "loginOrCacheCleared", "authenticationOperated", "networkChanged", "commitPushPackage",
      "stage8OrM4CompletionClaim"].every((flag) => associatedPdfNative?.boundaries?.[flag] === false)
    && associatedPdfNative?.boundaries?.readerUIPositionUpdated === true
    && associatedPdfNative?.history?.every((file) => fs.existsSync(path.join(root, file))),
  "reader position and acceptance records only; historical repair failure retained");
for (const name of ["PROJECT.md", "ROADMAP.md", "STATUS.md"]) {
  requireText(name, "sidera-agent-associated-pdf-native-acceptance-2026-10-07.json", "bounded local PDF acceptance and remaining Agent gate linked");
}

const existingPdfReading = readEvidenceJson("sidera-agent-existing-pdf-reading-2026-10-07.json");
addCheck("existing PDF Agent reading separates automatic tests from all native gates",
  existingPdfReading?.status?.automaticTechnical === "PASS"
    && ["existingVersionAgentEntry", "nativeTextPreparation", "nativeReadingPositionRestore", "readingDraft",
      "exactCitation", "nativeCancelRecovery", "answerQuality", "performance"]
      .every((gate) => existingPdfReading?.status?.[gate] === "UNVERIFIED")
    && existingPdfReading?.nativeAcceptance?.executed === false,
  "mock immediate cancellation and HTTP 200 do not imply native acceptance or performance");
addCheck("existing PDF Agent preparation is bounded, shared and native-only",
  existingPdfReading?.implementation?.deadlineMs === 60000
    && existingPdfReading?.implementation?.limits?.bytes === 50 * 1024 * 1024
    && existingPdfReading?.implementation?.limits?.pages === 300
    && existingPdfReading?.tests?.some((test) => test.script === "scripts/sidera_agent_existing_pdf_reading_audit.mjs"
      && test.status === "PASS" && test.checks === 30)
    && existingPdfReading?.tests?.some((test) => test.command?.includes("tsc --noEmit") && test.status === "PASS"),
  "production service/queue/hook/callback checks plus offline PDF.js fixture extraction");
addCheck("existing PDF Agent supplement retains exact document and prior failures",
  existingPdfReading?.document?.paperId === associatedPdfNative?.document?.paperId
    && existingPdfReading?.document?.versionId === associatedPdfNative?.document?.versionId
    && existingPdfReading?.document?.sha256 === associatedPdfNative?.document?.sha256
    && existingPdfReading?.history?.length >= 3
    && existingPdfReading.history.every((file) => fs.existsSync(path.join(root, file))),
  "no fresh download/review/association is used to replace the existing-version gate");
addCheck("existing PDF Agent supplement preserves user data and execution boundaries",
  existingPdfReading?.boundaries?.modelCalls === 0
    && existingPdfReading?.boundaries?.fixtureNativeTextExtracted === true
    && ["userPdfParsed", "downloads", "reviewSubmissions", "pdfReassociated", "ocrStarted", "e5OrVectorIndexStarted",
      "formalLibraryChanged", "v20Changed", "databaseSchemaChanged", "dependencyVersionsChanged", "loginOrCacheCleared",
      "originalEvidenceSaved", "rustCompiled", "productionBuild", "developmentRestarted", "gpuMeasured", "artChanged",
      "committedPushedPackaged", "stage8OrM4CompletionClaim"].every((flag) => existingPdfReading?.boundaries?.[flag] === false),
  "only front-end/service supplementation and isolated offline fixture tests");
const citationNavigation = readEvidenceJson("sidera-agent-citation-navigation-continuity-2026-10-10.json");
const citationSpacing = readEvidenceJson("sidera-document-citation-spacing-repair-2026-10-10.json");
const citationRegion = readEvidenceJson("sidera-document-citation-region-repair-2026-10-10.json");
const positionContext = readEvidenceJson("sidera-document-position-context-2026-10-11.json");
const readerContinuity = readEvidenceJson("sidera-reader-workspace-continuity-2026-10-11.json");
const toolFrameRepair = readEvidenceJson("sidera-agent-tool-frame-seam-2026-10-12.json");
const institutionAbstractR1 = readEvidenceJson("sidera-agent-institution-abstract-r1-2026-10-12.json");
const institutionRustRetry = readEvidenceJson("sidera-agent-institution-rust-retry-2026-10-12.json");
const institutionNativeRepair = readEvidenceJson("sidera-agent-institution-native-repair-2026-10-13.json");
const institutionAuthHandoff = readEvidenceJson("sidera-agent-institution-auth-handoff-turn-attribution-repair-2026-10-13.json");
const institutionStatistics = readEvidenceJson("sidera-agent-institution-statistics-semantics-repair-2026-10-14.json");
const institutionReadRecovery = readEvidenceJson("sidera-agent-institution-cross-turn-read-recovery-repair-2026-10-14.json");
const institutionReadVerification = readEvidenceJson("sidera-agent-institution-cross-turn-read-recovery-local-verification-2026-10-14.json");
const institutionReadDevelopment = readEvidenceJson("sidera-agent-institution-cross-turn-read-recovery-development-update-2026-10-14.json");
const backgroundConversations = readEvidenceJson("sidera-agent-background-conversations-repair-2026-10-16.json");
const backgroundConversationVerification = readEvidenceJson("sidera-agent-background-conversations-local-verification-2026-10-16.json");
const backgroundConversationRetry = readEvidenceJson("sidera-agent-background-conversations-local-verification-retry-2026-10-16.json");
const backgroundDevelopment = readEvidenceJson("sidera-agent-background-conversations-development-update-2026-10-16.json");
const backgroundDualActive = readEvidenceJson("sidera-agent-background-conversations-dual-active-stop-native-acceptance-2026-10-16.json");
const backgroundNaturalCompletion = readEvidenceJson("sidera-agent-background-conversations-natural-completion-native-acceptance-2026-10-17.json");
const backgroundReverseStop = readEvidenceJson("sidera-agent-background-conversations-reverse-stop-native-acceptance-2026-10-17.json");
const backgroundApprovalWait = readEvidenceJson("sidera-agent-background-conversations-approval-wait-native-acceptance-2026-10-17.json");
const approvalExecution = readEvidenceJson("sidera-agent-approval-execution-native-acceptance-2026-10-17.json");
const rejectionExecution = readEvidenceJson("sidera-agent-rejection-native-acceptance-2026-10-19.json");
const remainingAcceptance = readEvidenceJson("sidera-remaining-functional-acceptance-2026-10-19.json");
const remainingBuild = readEvidenceJson("sidera-remaining-development-update-2026-10-20.json");
const remainingBuildDocumentationPaths = new Set([
  "docs/PROJECT.md", "docs/ROADMAP.md", "docs/STATUS.md", "scripts/project_documentation_audit.mjs",
]);
const remainingBuildPredecessor = "docs/evidence/sidera-remaining-functional-acceptance-2026-10-19.json";
const remainingBuildCheckpointMatches = remainingBuild?.predecessor?.path === remainingBuildPredecessor
  && remainingBuild.predecessor.sha256 === "b4732cfb26af113c2f08f6e89366220d8f3b163167de94d45b1ca1820a353b4d"
  && createHash("sha256").update(fs.readFileSync(path.join(root, remainingBuildPredecessor))).digest("hex") === remainingBuild.predecessor.sha256
  && remainingBuild.productionSourceChanged === false && remainingBuild.historicalFailuresRewritten === false
  && remainingBuild.build?.status === "PASS" && remainingBuild.build.exitCode === 0
  && remainingBuild.startup?.status === "PASS_BOUNDED"
  && remainingBuild.gates?.stage8OrM4Complete === false;
const remainingWorkspaceNative = readEvidenceJson("sidera-remaining-workspace-native-acceptance-2026-10-21.json");
const referenceFocusRepair = readEvidenceJson("sidera-agent-reference-focus-diagnostic-repair-2026-10-21.json");
const projectApprovalCancellation = readEvidenceJson("sidera-remaining-project-approval-cancellation-native-2026-10-21.json");
const libraryApprovalCancellation = readEvidenceJson("sidera-remaining-library-approval-cancellation-native-2026-10-21.json");
const referenceFocusRepairPredecessor = "docs/evidence/sidera-remaining-workspace-native-acceptance-2026-10-21.json";
const referenceFocusRepairPreviousPaths = new Set([...remainingBuildDocumentationPaths,
  "src/components/AgentDualBackgroundPage.tsx", "scripts/sidera_agent_research_workspace_audit.mjs"]);
const referenceFocusRepairTestPredecessor = "docs/evidence/sidera-agent-institution-abstract-r1-2026-10-12.json";
const referenceFocusRepairSourcePaths = new Set([...referenceFocusRepairPreviousPaths,
  "src/components/AgentReferenceFocusNotice.tsx", "scripts/sidera_agent_reference_focus_status_audit.mjs",
  "scripts/sidera_agent_research_workspace_audit.mjs",
]);
const libraryApprovalPredecessor = "docs/evidence/sidera-agent-reference-focus-diagnostic-repair-2026-10-21.json";
const libraryApprovalFrozenRecords = new Map([
  ["docs/evidence/sidera-remaining-project-approval-cancellation-native-2026-10-21.json", "9f446d42a844c8bd7d360f0b3239ece988a27c3eee8680a9bcf827c601076fca"],
  ["docs/evidence/sidera-remaining-workspace-continuation-resource-stop-2026-10-21.json", "5a20430bd5a80ebb9a3a792c899f0617b1c8337eebe254015804ce6a719a6b08"],
  ["docs/evidence/sidera-remaining-workspace-native-acceptance-2026-10-21.json", "68ded658a7f6c2b3b251a652cef5587aac05284324d77c4dea525d5db818b156"],
]);
const sixItemCloseout = readEvidenceJson("sidera-remaining-six-item-closeout-native-2026-10-21.json");
const sixItemCloseoutPredecessor = "docs/evidence/sidera-remaining-library-approval-cancellation-native-2026-10-21.json";
const authenticationStopRetry = readEvidenceJson("sidera-remaining-authentication-stop-retry-native-2026-10-22.json");
const authenticationStopRetryPredecessor = "docs/evidence/sidera-remaining-six-item-closeout-native-2026-10-21.json";
const noBuildRestartPolicy = readEvidenceJson("sidera-remaining-no-build-restart-resource-policy-2026-10-22.json");
const noBuildRestartPolicyPredecessor = "docs/evidence/sidera-remaining-authentication-stop-retry-native-2026-10-22.json";
const developmentMemoryPolicy = readEvidenceJson("sidera-development-memory-admission-policy-2026-10-22.json");
const developmentMemoryPolicyPredecessor = "docs/evidence/sidera-remaining-no-build-restart-resource-policy-2026-10-22.json";
const developmentMemoryHelperPredecessor = "docs/evidence/sidera-agent-institution-rust-retry-2026-10-12.json";
const developmentMemoryHelperPath = "scripts/sidera_guarded_cargo.ps1";
const normalRestartNative = readEvidenceJson("sidera-remaining-normal-restart-native-2026-10-22.json");
const normalRestartNativePredecessor = "docs/evidence/sidera-development-memory-admission-policy-2026-10-22.json";
const readingCitationRepair = readEvidenceJson("sidera-reading-citation-integrity-repair-2026-10-22.json");
const readingCitationFailure = readEvidenceJson("sidera-remaining-reading-citation-drift-native-2026-10-22.json");
const readingCitationContinuation = readEvidenceJson("sidera-reading-citation-local-check-continuation-2026-10-22.json");
const readingCitationContinuationPredecessor = "docs/evidence/sidera-reading-citation-integrity-repair-2026-10-22.json";
const readingDesktopBuild = readEvidenceJson("sidera-reading-citation-desktop-build-success-2026-10-23.json");
const readingLaunchDiagnostic = readEvidenceJson("sidera-launch-policy-diagnostic-2026-10-23.json");
const readingLocalMaintenance = readEvidenceJson("sidera-local-validation-maintenance-2026-10-23.json");
const readingMaintenanceFrozenRecords = new Map([
  ["docs/evidence/sidera-reading-citation-integrity-repair-2026-10-22.json", "449c8624d832fd1eaf9004a47b25f1dd96d7dbf4fb9f9ade81ecf99ac8963e34"],
  ["docs/evidence/sidera-reading-citation-local-check-continuation-2026-10-22.json", "bb7141cff9714c350fa744078cb1c69964feb7205c0cc81011a4ae732b524aac"],
  ["docs/evidence/sidera-reading-citation-desktop-build-success-2026-10-23.json", "a380dc80feda8228c696e225380d4bfdae0475e55013ce65eef8d149798cc909"],
  ["docs/evidence/sidera-launch-policy-diagnostic-2026-10-23.json", "c25f3d16c5bd3d11b832926c59f740101d2e6c1fb61ef086a0b8a1b7ed86cdea"],
  ["docs/evidence/sidera-remaining-functional-acceptance-2026-10-19.json", "b4732cfb26af113c2f08f6e89366220d8f3b163167de94d45b1ca1820a353b4d"],
  ["docs/evidence/sidera-remaining-reading-citation-drift-native-2026-10-22.json", "9d5f5ad49a059e7dc2bd0e3c0cedc3cd80e8d21e6d8e06f3281c2f8f3dc2eacb"],
  ["docs/evidence/sidera-agent-institution-cross-turn-read-recovery-local-verification-2026-10-14.json", "87eda3a37324f6306166ef6907722fadcd5a7d807ce4aa3e1e894a656f8f5990"],
  ["docs/evidence/sidera-agent-institution-abstract-r1-2026-10-12.json", "fc5e97932a8c55357219fa97b991f37011d6e4400f32d52cc5fc94a5dc7eb73b"],
]);
const readingMaintenanceTestPaths = new Set([
  "src-tauri/conversation-store-test-harness/src/bridge_tests.rs",
  "scripts/sidera_pi_conversation_evidence_ui_audit.mjs",
  "scripts/sidera_agent_conversation_r4_r3_audit.mjs",
  "scripts/sidera_pi_local_paper_rag_audit.mjs",
]);
const readingMaintenanceRevisionPaths = new Set([...remainingBuildDocumentationPaths, ...readingMaintenanceTestPaths]);
const readingMaintenanceNewPaths = new Set([
  "scripts/sidera_stream_gate_wiring_fixture.mjs", "scripts/sidera_stream_gate_wiring_audit.mjs",
  "scripts/sidera_assistant_replacement_fixture.mjs",
]);
const readingMaintenanceHistoricalPaths = new Set([
  ...Object.keys(readingCitationRepair?.capturedPreRepairProductionFingerprints ?? {}),
  "src-tauri/resources/sidera_pi_paper_tools.ts",
  "src-tauri/conversation-store-test-harness/src/bridge_tests.rs",
  "scripts/sidera_agent_background_conversations_audit.mjs",
  "scripts/sidera_pi_local_paper_rag_audit.mjs",
]);
const readingMaintenanceRawHash = file => fs.existsSync(path.join(root, file))
  ? createHash("sha256").update(fs.readFileSync(path.join(root, file))).digest("hex") : null;
// BEGIN_EXPLANATION_GUIDANCE_SUCCESSION
const explanationGuidanceVerification = readEvidenceJson("sidera-explanation-guidance-local-verification-2026-10-28.json");
const explanationGuidanceNative = readEvidenceJson("sidera-remaining-reading-explanation-native-2026-10-24.json");
const explanationGuidanceFrozen = new Map([
  ["docs/evidence/sidera-local-validation-maintenance-2026-10-23.json", "83dae5505bc17bd3e4aed4c0807c942a394d35371ecb47749dbd4661d82cfed2"],
  ["docs/evidence/sidera-local-validation-maintenance-results-2026-10-23.json", "e19ca535bd3f616fd5fbb5d749fbcd5bc6e24c2c54da1480d4c175ceb9192509"],
  ["docs/evidence/sidera-remaining-reading-citation-drift-native-2026-10-22.json", "9d5f5ad49a059e7dc2bd0e3c0cedc3cd80e8d21e6d8e06f3281c2f8f3dc2eacb"],
  ["docs/evidence/sidera-remaining-reading-explanation-native-2026-10-24.json", "3abea5323ac514803cb12204bbf48eaf51f675f1936343f92e6ba0ab0393c685"],
  ["docs/evidence/sidera-remaining-reading-explanation-native-checks-2026-10-24.json", "0ccad81ceb2b628476b31f5ab4925cfc2776eb32ee6237fd88f62d6be7b0f02f"],
  ["docs/evidence/sidera-reading-explanation-guidance-repair-2026-10-24.json", "182e8725e7f5593c727b4bde9da27f37a363819bd939baf95776502ebc14eeac"],
  ["docs/evidence/sidera-explanation-guidance-checks-resource-hold-2026-10-24-2130.json", "6fc313a3a2ba2a761deccf6678f34fbf6277b0b3743d9391bbe6477c3108b21e"],
  ["docs/evidence/sidera-explanation-guidance-bridge-resource-stop-2026-10-24-2144.json", "534f31f05b74bc01822dd9d9e00ea2f818865acc38b06a94518fb4d396663dba"],
]);
const explanationGuidanceParents = new Map([
  ["src/lib/agentReadingActions.ts", "c8b6dfcdb058c1ee5039a1a0f245358c8a0beed7d97344979c72b45f3739e79b"],
  ["src-tauri/src/sidera_rag.rs", "f2a47ed4afdfe610a58965a0634a44260418499abae81150f63555b20b382c04"],
  ["src-tauri/resources/sidera_pi_paper_tools.ts", "3f6f30e88f6300a98b27af1c4088baf1f4726c89966b8d63ed5e7abfa9965630"],
  ...readingLocalMaintenance.sourceRevisions.filter(item => remainingBuildDocumentationPaths.has(item.path))
    .map(item => [item.path, item.currentSha256]),
]);
const explanationGuidanceOldToolPosition = "pageRegion is computed from normalized page geometry: header = upper margin, body = main-page area, footer = lower margin; it does not establish the semantic role of the text. Use the supplied position in answer prose and relationSummary, not extraction order or previous answers. Never call a footer passage a header. For mixed, unknown or missing metadata use neutral wording, such as publication information when the text supports it, or this passage. pageIndex is zero-based internal metadata: use pageNumber (one-based PDF page) or a verified pageLabel for human page numbers. No new evidence limit is introduced.";
function explanationGuidanceReplace(source, prefix, suffix, previous) {
  const start = source.indexOf(prefix);
  if (start < 0 || source.indexOf(prefix, start + prefix.length) >= 0 || typeof previous !== "string") return null;
  const end = source.indexOf(suffix, start + prefix.length);
  return end < 0 ? null : source.slice(0, start + prefix.length) + previous + source.slice(end);
}
function explanationGuidanceStripBlock(source, name) {
  const begin = "// BEGIN_" + name;
  const end = "// END_" + name;
  const start = source.indexOf(begin), finish = source.indexOf(end, start);
  if (start < 0 || finish < 0 || source.indexOf(begin, start + begin.length) >= 0) return null;
  const after = finish + end.length;
  return source.slice(0, start) + source.slice(after + (source.slice(after, after + 2) === "\r\n" ? 2 : 1));
}
function explanationGuidanceOriginalHash(file) {
  let source = fs.readFileSync(path.join(root, file), "utf8");
  if (file === "src/lib/agentReadingActions.ts") {
    source = explanationGuidanceReplace(source, '  "explain-selection": "', '",', explanationGuidanceNative.workflow.generatedEditablePrompt);
  } else if (file === "src-tauri/src/sidera_rag.rs") {
    const read = explanationGuidanceNative.nativeSource.extractedMessages
      .find(item => item.toolName === "sidera_get_document_segments_by_ids").details.result;
    source = explanationGuidanceReplace(source, 'pub const DOCUMENT_PAGE_REGION_GUIDANCE: &str = "', '";', read.layoutGuidance);
    if (source !== null) source = explanationGuidanceReplace(source, 'pub const DOCUMENT_CITATION_GUIDANCE: &str = "', '";', read.citationGuidance);
  } else if (file === "src-tauri/resources/sidera_pi_paper_tools.ts") {
    source = explanationGuidanceReplace(source, 'const documentPositionGuidance = "', '";', explanationGuidanceOldToolPosition);
  } else if (file === "scripts/project_documentation_audit.mjs") {
    source = explanationGuidanceStripBlock(source, "EXPLANATION_GUIDANCE_SUCCESSION");
    if (source !== null) source = explanationGuidanceStripBlock(source, "EXPLANATION_GUIDANCE_CHECKS");
    if (source !== null) source = source.replace(/^  actual = explanationGuidancePreviousHash\(file, actual\);\r?\n/gm, "")
      .replaceAll("explanationGuidancePreviousHash(item.path, readingMaintenanceRawHash(item.path))", "readingMaintenanceRawHash(item.path)");
  } else {
    const start = source.indexOf("\n## 2026-10-23 ");
    source = start < 0 ? null : source.slice(0, source.indexOf("\n")).replace(/\r$/, "") + "\n\n" + source.slice(start + 1);
  }
  return source === null ? null : createHash("sha256").update(source).digest("hex");
}
function explanationGuidanceTestsMatch(name) {
  const item = explanationGuidanceVerification.checks[name];
  const mode = name === "bridge" ? "Bridge" : "TypeScript";
  const expression = new RegExp("^\\.diagnostics/agent-research-workspace-r1/ExplanationRepair-" + mode
    + "-20261028-[0-9]{6}\\.(stdout\\.log|stderr\\.log|result\\.json)$");
  if (item?.status !== "PASS" || !Array.isArray(item.files) || item.files.length !== 3
    || new Set(item.files.map(value => value.path)).size !== 3
    || !item.files.every(value => expression.test(value.path) && readingMaintenanceRawHash(value.path) === value.sha256
      && fs.statSync(path.join(root, value.path)).size === value.bytes)) return false;
  const run = JSON.parse(fs.readFileSync(path.join(root, item.files.find(value => value.path.endsWith(".result.json")).path), "utf8").replace(/^\uFEFF/, ""));
  const stdout = item.files.find(value => value.path.endsWith(".stdout.log")).path;
  const stderr = item.files.find(value => value.path.endsWith(".stderr.log")).path;
  const relative = value => path.relative(root, value).replaceAll("\\", "/");
  if (run.Mode !== mode || run.ExitCode !== 0 || run.StopReason !== null || run.LowestAvailableGiB < 2
    || run.DesktopBuildOrRestart !== false || run.ModelCalls !== 0 || !Array.isArray(run.Command)
    || relative(run.Stdout) !== stdout || relative(run.Stderr) !== stderr) return false;
  return name === "bridge"
    ? item.passed === 79 && run.Command.includes("--offline") && run.Command.includes("sidera-conversation-store-test-harness")
      && run.Command.includes("--test-threads=1") && run.Command[run.Command.indexOf("-j") + 1] === "1"
      && fs.readFileSync(path.join(root, stdout), "utf8").includes("test result: ok. 79 passed; 0 failed")
    : run.Command.includes("--noEmit") && run.Command.includes("tsconfig.app.json")
      && fs.readFileSync(path.join(root, stdout), "utf8").trim() === ""
      && fs.readFileSync(path.join(root, stderr), "utf8").trim() === "";
}
const explanationGuidanceCheckpointMatches = (() => {
  try {
    const record = explanationGuidanceVerification;
    return record?.status === "LOCAL_CHECKS_PASS_NATIVE_RETEST_PENDING"
      && record.nativeStatus === "FAIL_RETAINED_REPAIR_NATIVE_UNVERIFIED"
      && record.modelBudget.submittedTotal === 6 && record.modelBudget.remainingScheduledRounds === 2
      && record.memoryPolicy.stopGiB === 2 && record.memoryPolicy.numericStopWaived === false
      && record.boundaries.desktopBuilt === false && record.boundaries.desktopStarted === false
      && record.boundaries.modelSubmissions === 0 && record.boundaries.stage8OrM4Complete === false
      && explanationGuidanceNative.verdict === "FAIL" && explanationGuidanceNative.referenceVerification.status === "PASS_BOUNDED"
      && Array.isArray(record.predecessors) && record.predecessors.length === explanationGuidanceFrozen.size
      && new Set(record.predecessors.map(item => item.path)).size === explanationGuidanceFrozen.size
      && record.predecessors.every(item => explanationGuidanceFrozen.get(item.path) === item.sha256
        && readingMaintenanceRawHash(item.path) === item.sha256)
      && Array.isArray(record.sourceRevisions) && record.sourceRevisions.length === explanationGuidanceParents.size
      && new Set(record.sourceRevisions.map(item => item.path)).size === explanationGuidanceParents.size
      && record.sourceRevisions.every(item => explanationGuidanceParents.get(item.path) === item.previousSha256
        && item.currentSha256 === readingMaintenanceRawHash(item.path)
        && explanationGuidanceOriginalHash(item.path) === item.previousSha256)
      && explanationGuidanceTestsMatch("bridge") && explanationGuidanceTestsMatch("typescript")
      && readingMaintenanceRawHash("src-tauri/target/debug/research-hotspots-desktop.exe") === "93a360f912dff0b5d0c3d20552a8c89641dda344c97bed00e327c0d9ffc16e25";
  } catch { return false; }
})();
function explanationGuidancePreviousHash(file, actual) {
  if (!explanationGuidanceCheckpointMatches || !explanationGuidanceParents.has(file)) return actual;
  const revision = explanationGuidanceVerification.sourceRevisions.find(item => item.path === file && item.currentSha256 === actual);
  return revision?.previousSha256 ?? actual;
}
// END_EXPLANATION_GUIDANCE_SUCCESSION
const readingMaintenanceFrozenMatches = [...readingMaintenanceFrozenRecords].every(([file, hash]) => readingMaintenanceRawHash(file) === hash);
const readingMaintenancePreviousHash = file => remainingBuildDocumentationPaths.has(file)
  ? readingLaunchDiagnostic.documentationRevisions.find(item => item.path === file)?.currentSha256
  : file === "src-tauri/conversation-store-test-harness/src/bridge_tests.rs"
    ? readingCitationRepair.implementedSourceFingerprints[file]
    : file === "scripts/sidera_pi_conversation_evidence_ui_audit.mjs"
      ? "e344c4cc3937a2348e7f55e65469f3f9a1dea181ee59fca4c7741f4778477d7b"
      : file === "scripts/sidera_agent_conversation_r4_r3_audit.mjs"
        ? "07dbc2211005b54c9a6d9bff435c06561af76513fe16c25be7142fd53dc342fb"
        : file === "scripts/sidera_pi_local_paper_rag_audit.mjs"
          ? "dea7450e92118d67f8ff3777219796d56d9835368d8b266f948e1158ca8c0d9f" : null;
const readingMaintenanceExactPaths = (items, paths) => Array.isArray(items) && items.length === paths.size
  && new Set(items.map(item => item.path)).size === paths.size && items.every(item => paths.has(item.path));
const readingMaintenanceCheckpointsMatch = readingMaintenanceFrozenMatches
  && readingLocalMaintenance?.productionSourceChanged === false && readingLocalMaintenance.historicalFailuresRewritten === false
  && readingLocalMaintenance.status === "LOCAL_TESTS_PASS_NATIVE_FAIL_RETAINED"
  && readingMaintenanceExactPaths(readingLocalMaintenance.checkpoints, new Set(readingMaintenanceFrozenRecords.keys()))
  && readingLocalMaintenance.checkpoints.every(item => readingMaintenanceFrozenRecords.get(item.path) === item.sha256)
  && readingMaintenanceExactPaths(readingLocalMaintenance.sourceRevisions, readingMaintenanceRevisionPaths)
  && readingLocalMaintenance.sourceRevisions.every(item => item.previousSha256 === readingMaintenancePreviousHash(item.path)
    && item.currentSha256 === explanationGuidancePreviousHash(item.path, readingMaintenanceRawHash(item.path)))
  && readingMaintenanceExactPaths(readingLocalMaintenance.newSources, readingMaintenanceNewPaths)
  && readingLocalMaintenance.newSources.every(item => item.sha256 === readingMaintenanceRawHash(item.path))
  && readingMaintenanceExactPaths(readingDesktopBuild.sourceRevisions, remainingBuildDocumentationPaths)
  && readingDesktopBuild.sourceRevisions.every(item => item.previousSha256 === readingCitationContinuation.sourceFingerprints[item.path]
    && item.currentSha256 === readingDesktopBuild.sourceFingerprints[item.path])
  && readingMaintenanceExactPaths(readingLaunchDiagnostic.documentationRevisions, remainingBuildDocumentationPaths)
  && readingLaunchDiagnostic.documentationRevisions.every(item => item.previousSha256 === readingDesktopBuild.sourceFingerprints[item.path])
  && readingMaintenanceExactPaths(readingLocalMaintenance.historicalSourceRevisions, readingMaintenanceHistoricalPaths)
  && readingLocalMaintenance.historicalSourceRevisions.every(item => item.currentSha256 === explanationGuidancePreviousHash(item.path, readingMaintenanceRawHash(item.path))
    && item.previousSha256 === (readingCitationRepair.capturedPreRepairProductionFingerprints[item.path]
      ?? (item.path === "src-tauri/resources/sidera_pi_paper_tools.ts"
        ? institutionReadVerification.sourceFingerprints[item.path]
        : item.path === "scripts/sidera_pi_local_paper_rag_audit.mjs"
          ? institutionAbstractR1.sourceFingerprints.find(value => value.path === item.path)?.sha256
          : remainingAcceptance.sourceFingerprints[item.path])))
  && readingDesktopBuild.implementation.inputSources.every(item => item.sha256 === explanationGuidancePreviousHash(item.path, readingMaintenanceRawHash(item.path)))
  && readingDesktopBuild.exe.after.sha256 === readingMaintenanceRawHash(readingDesktopBuild.exe.after.path)
  && readingLocalMaintenance.localChecks?.bridge?.exitCode === 0 && readingLocalMaintenance.localChecks.bridge.passed === 79
  && readingLocalMaintenance.localChecks.core?.exitCode === 0 && readingLocalMaintenance.localChecks.core.passed === 16
  && readingLocalMaintenance.localChecks.typescript?.exitCode === 0
  && readingLocalMaintenance.logs?.length >= 12 && readingLocalMaintenance.logs.every(item =>
    item.path.startsWith(".diagnostics/agent-research-workspace-r1/LocalMaintenance")
    && readingMaintenanceRawHash(item.path) === item.sha256 && fs.statSync(path.join(root, item.path)).size === item.bytes)
  && fs.readFileSync(path.join(root, readingLocalMaintenance.localChecks.bridge.stdout), "utf8").includes("test result: ok. 79 passed; 0 failed")
  && fs.readFileSync(path.join(root, readingLocalMaintenance.localChecks.core.stdout), "utf8").includes("test result: ok. 16 passed; 0 failed")
  && ["production_message_update_stream_gate_retracts_once_and_hides_tool_prose",
    "production_message_update_stream_gate_waits_for_verified_finalization",
    "production_message_update_stream_gate_ignores_stale_epoch_and_settled_turn"].every(name =>
    fs.readFileSync(path.join(root, readingLocalMaintenance.localChecks.bridge.stdout), "utf8").includes(`${name} ... ok`))
  && readingLocalMaintenance.boundaries?.desktopBuilds === 0 && readingLocalMaintenance.boundaries.desktopStarts === 0
  && readingLocalMaintenance.boundaries.modelSubmissions === 0 && readingLocalMaintenance.boundaries.stage8OrM4Complete === false;

// A historical checkpoint is not current validation. Rewind only these exact,
// now separately tested successors; every new source and EXE is checked RAW
// above. The frozen native failure and earlier resource/audit failures stay put.
function readingMaintenanceAtContinuationHash(file, actual) {
  actual = explanationGuidancePreviousHash(file, actual);
  if (!readingMaintenanceCheckpointsMatch || !remainingBuildDocumentationPaths.has(file)) return actual;
  const newest = readingLocalMaintenance.sourceRevisions.find(item => item.path === file);
  const diagnostic = readingLaunchDiagnostic.documentationRevisions.find(item => item.path === file);
  const build = readingDesktopBuild.sourceRevisions.find(item => item.path === file);
  if (actual === newest.currentSha256) actual = newest.previousSha256;
  if (actual === diagnostic.currentSha256) actual = diagnostic.previousSha256;
  if (actual === build.currentSha256) actual = build.previousSha256;
  return actual;
}
function readingMaintenanceHistoricalSourceHash(file, actual) {
  actual = explanationGuidancePreviousHash(file, actual);
  if (!readingMaintenanceCheckpointsMatch || !readingMaintenanceHistoricalPaths.has(file)) return actual;
  const revision = readingLocalMaintenance.historicalSourceRevisions.find(item => item.path === file && item.currentSha256 === actual);
  return revision?.previousSha256 ?? actual;
}
function readingMaintenanceHistoricalExeHash(file, actual) {
  return readingMaintenanceCheckpointsMatch && path.resolve(root, file) === path.resolve(root, readingDesktopBuild.exe.after.path)
    && actual === readingDesktopBuild.exe.after.sha256 ? readingDesktopBuild.exe.before.sha256 : actual;
}
const readingCitationContinuationCheckpointMatches = readingCitationContinuation?.predecessor?.path === readingCitationContinuationPredecessor
  && readingCitationContinuation.predecessor.sha256 === "449c8624d832fd1eaf9004a47b25f1dd96d7dbf4fb9f9ade81ecf99ac8963e34"
  && createHash("sha256").update(fs.readFileSync(path.join(root, readingCitationContinuationPredecessor))).digest("hex") === readingCitationContinuation.predecessor.sha256
  && readingCitationContinuation.productionSourceChanged === false && readingCitationContinuation.historicalFailuresRewritten === false
  && readingCitationContinuation.sourceRevisions?.length === remainingBuildDocumentationPaths.size
  && new Set(readingCitationContinuation.sourceRevisions.map(item => item.path)).size === remainingBuildDocumentationPaths.size
  && Object.keys(readingCitationContinuation.sourceFingerprints ?? {}).length === remainingBuildDocumentationPaths.size
  && readingCitationContinuation.sourceRevisions.every(item => remainingBuildDocumentationPaths.has(item.path)
    && item.predecessor === readingCitationContinuationPredecessor
    && item.previousSha256 === readingCitationRepair.sourceFingerprints[item.path]
    && item.currentSha256 === readingCitationContinuation.sourceFingerprints[item.path]
    && readingMaintenanceAtContinuationHash(item.path,
      createHash("sha256").update(fs.readFileSync(path.join(root, item.path))).digest("hex")) === item.currentSha256);
function readingCitationContinuationPreviousDocumentationHash(file, actual) {
  actual = readingMaintenanceAtContinuationHash(file, actual);
  if (!readingCitationContinuationCheckpointMatches || !remainingBuildDocumentationPaths.has(file)) return actual;
  const revision = readingCitationContinuation.sourceRevisions.find(item => item.path === file && item.currentSha256 === actual);
  return revision?.previousSha256 ?? actual;
}
const readingCitationRepairPredecessor = "docs/evidence/sidera-remaining-normal-restart-native-2026-10-22.json";
const readingCitationRepairCheckpointMatches = readingCitationRepair?.predecessor?.path === readingCitationRepairPredecessor
  && readingCitationRepair.predecessor.sha256 === "2e0a0775a86c6ee1e173159361bc389ebf0e467af6a286f9d4403d770e11fbd8"
  && createHash("sha256").update(fs.readFileSync(path.join(root, readingCitationRepairPredecessor))).digest("hex") === readingCitationRepair.predecessor.sha256
  && readingCitationRepair.historicalFailuresRewritten === false
  && readingCitationRepair.sourceRevisions?.length === remainingBuildDocumentationPaths.size
  && new Set(readingCitationRepair.sourceRevisions.map(item => item.path)).size === remainingBuildDocumentationPaths.size
  && Object.keys(readingCitationRepair.sourceFingerprints ?? {}).length === remainingBuildDocumentationPaths.size
  && readingCitationRepair.sourceRevisions.every(item => remainingBuildDocumentationPaths.has(item.path)
    && item.predecessor === readingCitationRepairPredecessor
    && item.previousSha256 === normalRestartNative.sourceFingerprints[item.path]
    && item.currentSha256 === readingCitationRepair.sourceFingerprints[item.path]
    && fs.existsSync(path.join(root, item.path))
    && readingCitationContinuationPreviousDocumentationHash(item.path,
      createHash("sha256").update(fs.readFileSync(path.join(root, item.path))).digest("hex")) === item.currentSha256);
// This checkpoint rewinds only its four documentation revisions. The later
// maintenance checkpoint separately validates exact raw production successors;
// neither checkpoint promotes old evidence into a repaired native answer.
function readingCitationRepairPreviousDocumentationHash(file, actual) {
  actual = readingCitationContinuationPreviousDocumentationHash(file, actual);
  if (!readingCitationRepairCheckpointMatches || !remainingBuildDocumentationPaths.has(file)) return actual;
  const revision = readingCitationRepair.sourceRevisions.find(item => item.path === file && item.currentSha256 === actual);
  return revision?.previousSha256 ?? actual;
}
const normalRestartNativeCheckpointMatches = normalRestartNative?.predecessor?.path === normalRestartNativePredecessor
  && normalRestartNative.predecessor.sha256 === "3ee31eae6f35fd4895bd5bb6a8ba46a39ae2d44119fe92200382fb3d60374c36"
  && createHash("sha256").update(fs.readFileSync(path.join(root, normalRestartNativePredecessor))).digest("hex") === normalRestartNative.predecessor.sha256
  && normalRestartNative.productionSourceChanged === false && normalRestartNative.historicalFailuresRewritten === false
  && normalRestartNative.sourceRevisions?.length === remainingBuildDocumentationPaths.size
  && new Set(normalRestartNative.sourceRevisions.map(item => item.path)).size === remainingBuildDocumentationPaths.size
  && Object.keys(normalRestartNative.sourceFingerprints ?? {}).length === remainingBuildDocumentationPaths.size
  && normalRestartNative.sourceRevisions.every(item => remainingBuildDocumentationPaths.has(item.path)
    && item.predecessor === normalRestartNativePredecessor
    && item.previousSha256 === developmentMemoryPolicy.sourceFingerprints[item.path]
    && item.currentSha256 === normalRestartNative.sourceFingerprints[item.path]
    && fs.existsSync(path.join(root, item.path))
    && readingCitationRepairPreviousDocumentationHash(item.path,
      createHash("sha256").update(fs.readFileSync(path.join(root, item.path))).digest("hex")) === item.currentSha256);
function normalRestartNativePreviousDocumentationHash(file, actual) {
  actual = readingCitationRepairPreviousDocumentationHash(file, actual);
  if (!normalRestartNativeCheckpointMatches || !remainingBuildDocumentationPaths.has(file)) return actual;
  const revision = normalRestartNative.sourceRevisions.find(item => item.path === file && item.currentSha256 === actual);
  return revision?.previousSha256 ?? actual;
}
const developmentMemoryPolicyCheckpointMatches = developmentMemoryPolicy?.predecessor?.path === developmentMemoryPolicyPredecessor
  && developmentMemoryPolicy.predecessor.sha256 === "02b3778306b829976d3e4dc57fa2832b1612c53c9250869c7b1309b3509de30b"
  && createHash("sha256").update(fs.readFileSync(path.join(root, developmentMemoryPolicyPredecessor))).digest("hex") === developmentMemoryPolicy.predecessor.sha256
  && developmentMemoryPolicy.productionSourceChanged === false && developmentMemoryPolicy.historicalFailuresRewritten === false
  && developmentMemoryPolicy.sourceRevisions?.length === remainingBuildDocumentationPaths.size
  && new Set(developmentMemoryPolicy.sourceRevisions.map(item => item.path)).size === remainingBuildDocumentationPaths.size
  && Object.keys(developmentMemoryPolicy.sourceFingerprints ?? {}).length === remainingBuildDocumentationPaths.size
  && developmentMemoryPolicy.sourceRevisions.every(item => remainingBuildDocumentationPaths.has(item.path)
    && item.predecessor === developmentMemoryPolicyPredecessor
    && item.previousSha256 === noBuildRestartPolicy.sourceFingerprints[item.path]
    && item.currentSha256 === developmentMemoryPolicy.sourceFingerprints[item.path]
    && fs.existsSync(path.join(root, item.path))
    && normalRestartNativePreviousDocumentationHash(item.path,
      createHash("sha256").update(fs.readFileSync(path.join(root, item.path))).digest("hex")) === item.currentSha256)
  && developmentMemoryPolicy.helperRevision?.path === developmentMemoryHelperPath
  && developmentMemoryPolicy.helperRevision.predecessor === developmentMemoryHelperPredecessor
  && developmentMemoryPolicy.helperRevision.predecessorSha256 === "83458482604228c657d21f069413d2072751db1786497518db4e2623c97d0b9e"
  && createHash("sha256").update(fs.readFileSync(path.join(root, developmentMemoryHelperPredecessor))).digest("hex") === developmentMemoryPolicy.helperRevision.predecessorSha256
  && institutionRustRetry.sourceFingerprints.some(item => item.path === developmentMemoryHelperPath
    && item.sha256 === developmentMemoryPolicy.helperRevision.previousSha256)
  && createHash("sha256").update(fs.readFileSync(path.join(root, developmentMemoryHelperPath))).digest("hex") === developmentMemoryPolicy.helperRevision.currentSha256;
// Rewind only the four exact documentation revisions and this one recorded
// development helper. The helper change cannot upgrade a production/native gate.
function developmentMemoryPolicyPreviousHash(file, actual) {
  actual = normalRestartNativePreviousDocumentationHash(file, actual);
  if (!developmentMemoryPolicyCheckpointMatches) return actual;
  const revision = file === developmentMemoryHelperPath ? developmentMemoryPolicy.helperRevision
    : remainingBuildDocumentationPaths.has(file) ? developmentMemoryPolicy.sourceRevisions.find(item => item.path === file) : null;
  return revision?.currentSha256 === actual ? revision.previousSha256 : actual;
}
const noBuildRestartPolicyCheckpointMatches = noBuildRestartPolicy?.predecessor?.path === noBuildRestartPolicyPredecessor
  && noBuildRestartPolicy.predecessor.sha256 === "00d544ff81378744fe93cbafcd9cdb7e23241027be3658c7f84c97847d0009a6"
  && createHash("sha256").update(fs.readFileSync(path.join(root, noBuildRestartPolicyPredecessor))).digest("hex") === noBuildRestartPolicy.predecessor.sha256
  && noBuildRestartPolicy.productionSourceChanged === false && noBuildRestartPolicy.historicalFailuresRewritten === false
  && noBuildRestartPolicy.sourceRevisions?.length === remainingBuildDocumentationPaths.size
  && new Set(noBuildRestartPolicy.sourceRevisions.map(item => item.path)).size === remainingBuildDocumentationPaths.size
  && Object.keys(noBuildRestartPolicy.sourceFingerprints ?? {}).length === remainingBuildDocumentationPaths.size
  && noBuildRestartPolicy.sourceRevisions.every(item => remainingBuildDocumentationPaths.has(item.path)
    && item.predecessor === noBuildRestartPolicyPredecessor
    && item.previousSha256 === authenticationStopRetry.sourceFingerprints[item.path]
    && item.currentSha256 === noBuildRestartPolicy.sourceFingerprints[item.path]
    && fs.existsSync(path.join(root, item.path))
    && developmentMemoryPolicyPreviousHash(item.path,
      createHash("sha256").update(fs.readFileSync(path.join(root, item.path))).digest("hex")) === item.currentSha256);
// Preserve the exact stopped-auth checkpoint; only four documentation files advance.
function noBuildRestartPolicyPreviousDocumentationHash(file, actual) {
  actual = developmentMemoryPolicyPreviousHash(file, actual);
  if (!noBuildRestartPolicyCheckpointMatches || !remainingBuildDocumentationPaths.has(file)) return actual;
  const revision = noBuildRestartPolicy.sourceRevisions.find(item => item.path === file && item.currentSha256 === actual);
  return revision?.previousSha256 ?? actual;
}
const authenticationStopRetryCheckpointMatches = authenticationStopRetry?.predecessor?.path === authenticationStopRetryPredecessor
  && authenticationStopRetry.predecessor.sha256 === "f1b0c7cbe3b45b5557acae0df811b8db86b8dcfa4d253f27d2f117716ac6bbaa"
  && createHash("sha256").update(fs.readFileSync(path.join(root, authenticationStopRetryPredecessor))).digest("hex") === authenticationStopRetry.predecessor.sha256
  && authenticationStopRetry.productionSourceChanged === false && authenticationStopRetry.historicalFailuresRewritten === false
  && authenticationStopRetry.sourceRevisions?.length === remainingBuildDocumentationPaths.size
  && new Set(authenticationStopRetry.sourceRevisions.map(item => item.path)).size === remainingBuildDocumentationPaths.size
  && Object.keys(authenticationStopRetry.sourceFingerprints ?? {}).length === remainingBuildDocumentationPaths.size
  && authenticationStopRetry.sourceRevisions.every(item => remainingBuildDocumentationPaths.has(item.path)
    && item.predecessor === authenticationStopRetryPredecessor
    && item.previousSha256 === sixItemCloseout.sourceFingerprints[item.path]
    && item.currentSha256 === authenticationStopRetry.sourceFingerprints[item.path]
    && fs.existsSync(path.join(root, item.path))
    && noBuildRestartPolicyPreviousDocumentationHash(item.path,
      createHash("sha256").update(fs.readFileSync(path.join(root, item.path))).digest("hex")) === item.currentSha256);
// A documentation-only successor; no production hash or earlier native result can be replaced.
function authenticationStopRetryPreviousDocumentationHash(file, actual) {
  actual = noBuildRestartPolicyPreviousDocumentationHash(file, actual);
  if (!authenticationStopRetryCheckpointMatches || !remainingBuildDocumentationPaths.has(file)) return actual;
  const revision = authenticationStopRetry.sourceRevisions.find(item => item.path === file && item.currentSha256 === actual);
  return revision?.previousSha256 ?? actual;
}
const sixItemCloseoutCheckpointMatches = sixItemCloseout?.predecessor?.path === sixItemCloseoutPredecessor
  && sixItemCloseout.predecessor.sha256 === "906de2059f5ef0ad625bfcc40afc1ba085887d8c215a34e02b9952524a7d25cd"
  && createHash("sha256").update(fs.readFileSync(path.join(root, sixItemCloseoutPredecessor))).digest("hex") === sixItemCloseout.predecessor.sha256
  && sixItemCloseout.productionSourceChanged === false && sixItemCloseout.historicalFailuresRewritten === false
  && sixItemCloseout.sourceRevisions?.length === remainingBuildDocumentationPaths.size
  && new Set(sixItemCloseout.sourceRevisions.map(item => item.path)).size === remainingBuildDocumentationPaths.size
  && Object.keys(sixItemCloseout.sourceFingerprints ?? {}).length === remainingBuildDocumentationPaths.size
  && sixItemCloseout.sourceRevisions.every(item => remainingBuildDocumentationPaths.has(item.path)
    && item.predecessor === sixItemCloseoutPredecessor
    && item.previousSha256 === libraryApprovalCancellation.sourceFingerprints[item.path]
    && item.currentSha256 === sixItemCloseout.sourceFingerprints[item.path]
    && fs.existsSync(path.join(root, item.path))
    && authenticationStopRetryPreviousDocumentationHash(item.path,
      createHash("sha256").update(fs.readFileSync(path.join(root, item.path))).digest("hex")) === item.currentSha256);
// This successor advances only the same exact four documentation/audit files.
// It does not reinterpret the frozen missed timing, native failures or production hashes.
function sixItemCloseoutPreviousDocumentationHash(file, actual) {
  actual = authenticationStopRetryPreviousDocumentationHash(file, actual);
  if (!sixItemCloseoutCheckpointMatches || !remainingBuildDocumentationPaths.has(file)) return actual;
  const revision = sixItemCloseout.sourceRevisions.find(item => item.path === file && item.currentSha256 === actual);
  return revision?.previousSha256 ?? actual;
}
const libraryApprovalDocumentationCheckpointMatches = libraryApprovalCancellation?.predecessor?.path === libraryApprovalPredecessor
  && libraryApprovalCancellation.predecessor.sha256 === "352fafdbabd96225f3d38e73cc3192daad31476db3fae9f46d73b5620799534b"
  && createHash("sha256").update(fs.readFileSync(path.join(root, libraryApprovalPredecessor))).digest("hex") === libraryApprovalCancellation.predecessor.sha256
  && libraryApprovalCancellation.productionSourceChanged === false && libraryApprovalCancellation.historicalFailuresRewritten === false
  && libraryApprovalCancellation.frozenRecords?.length === libraryApprovalFrozenRecords.size
  && new Set(libraryApprovalCancellation.frozenRecords.map(item => item.path)).size === libraryApprovalFrozenRecords.size
  && libraryApprovalCancellation.frozenRecords.every(item => libraryApprovalFrozenRecords.get(item.path) === item.sha256
    && fs.existsSync(path.join(root, item.path))
    && createHash("sha256").update(fs.readFileSync(path.join(root, item.path))).digest("hex") === item.sha256)
  && libraryApprovalCancellation.sourceRevisions?.length === remainingBuildDocumentationPaths.size
  && new Set(libraryApprovalCancellation.sourceRevisions.map(item => item.path)).size === remainingBuildDocumentationPaths.size
  && Object.keys(libraryApprovalCancellation.sourceFingerprints ?? {}).length === remainingBuildDocumentationPaths.size
  && libraryApprovalCancellation.sourceRevisions.every(item => remainingBuildDocumentationPaths.has(item.path)
    && item.predecessor === libraryApprovalPredecessor
    && item.previousSha256 === referenceFocusRepair.sourceFingerprints[item.path]
    && item.currentSha256 === libraryApprovalCancellation.sourceFingerprints[item.path]
    && fs.existsSync(path.join(root, item.path))
    && sixItemCloseoutPreviousDocumentationHash(item.path,
      createHash("sha256").update(fs.readFileSync(path.join(root, item.path))).digest("hex")) === item.currentSha256);
// This native result advances only the exact four documentation/audit files.
// It cannot replace production hashes, revise the old failures or normalize bytes.
function libraryApprovalPreviousDocumentationHash(file, actual) {
  actual = sixItemCloseoutPreviousDocumentationHash(file, actual);
  if (!libraryApprovalDocumentationCheckpointMatches || !remainingBuildDocumentationPaths.has(file)) return actual;
  const revision = libraryApprovalCancellation.sourceRevisions.find(item => item.path === file && item.currentSha256 === actual);
  return revision?.previousSha256 ?? actual;
}
const referenceFocusRepairCheckpointMatches = referenceFocusRepair?.predecessor?.path === referenceFocusRepairPredecessor
  && referenceFocusRepair.predecessor.sha256 === "68ded658a7f6c2b3b251a652cef5587aac05284324d77c4dea525d5db818b156"
  && createHash("sha256").update(fs.readFileSync(path.join(root, referenceFocusRepairPredecessor))).digest("hex") === referenceFocusRepair.predecessor.sha256
  && referenceFocusRepair.testMaintenance.predecessor?.path === referenceFocusRepairTestPredecessor
  && referenceFocusRepair.testMaintenance.predecessor.sha256 === "fc5e97932a8c55357219fa97b991f37011d6e4400f32d52cc5fc94a5dc7eb73b"
  && createHash("sha256").update(fs.readFileSync(path.join(root, referenceFocusRepairTestPredecessor))).digest("hex") === referenceFocusRepair.testMaintenance.predecessor.sha256
  && institutionAbstractR1.sourceFingerprints.some(item => item.path === "scripts/sidera_agent_research_workspace_audit.mjs"
    && item.sha256 === referenceFocusRepair.testMaintenance.previousSha256)
  && referenceFocusRepair.sourceRevisions?.length === referenceFocusRepairPreviousPaths.size
  && new Set(referenceFocusRepair.sourceRevisions.map(item => item.path)).size === referenceFocusRepairPreviousPaths.size
  && Object.keys(referenceFocusRepair.sourceFingerprints ?? {}).length === referenceFocusRepairSourcePaths.size
  && Object.entries(referenceFocusRepair.sourceFingerprints).every(([file, hash]) => referenceFocusRepairSourcePaths.has(file)
    && fs.existsSync(path.join(root, file)) && libraryApprovalPreviousDocumentationHash(file,
      createHash("sha256").update(fs.readFileSync(path.join(root, file))).digest("hex")) === hash)
  && referenceFocusRepair.sourceRevisions.every(item => referenceFocusRepairPreviousPaths.has(item.path)
    && item.currentSha256 === referenceFocusRepair.sourceFingerprints[item.path]
    && item.predecessor === (remainingBuildDocumentationPaths.has(item.path)
      ? referenceFocusRepairPredecessor : item.path === "scripts/sidera_agent_research_workspace_audit.mjs"
        ? referenceFocusRepairTestPredecessor : "docs/evidence/sidera-remaining-development-update-2026-10-20.json")
    && item.previousSha256 === (remainingBuildDocumentationPaths.has(item.path)
      ? remainingWorkspaceNative.sourceFingerprints[item.path] : item.path === "scripts/sidera_agent_research_workspace_audit.mjs"
        ? referenceFocusRepair.testMaintenance.previousSha256 : remainingBuild.sourceFingerprints[item.path]));
// Exactly one frontend production file supersedes the old build checkpoint;
// new helper/tests and all four documentation files have their own raw hashes.
// Frozen native failures remain failures in their original records.
function referenceFocusRepairPreviousHash(file, actual) {
  actual = readingMaintenanceHistoricalSourceHash(file, actual);
  actual = libraryApprovalPreviousDocumentationHash(file, actual);
  if (!referenceFocusRepairCheckpointMatches || !referenceFocusRepairPreviousPaths.has(file)) return actual;
  const revision = referenceFocusRepair.sourceRevisions.find(item => item.path === file && item.currentSha256 === actual);
  return revision?.previousSha256 ?? actual;
}
const remainingWorkspaceNativePredecessor = "docs/evidence/sidera-remaining-development-update-2026-10-20.json";
const remainingWorkspaceNativeCheckpointMatches = remainingWorkspaceNative?.buildCheckpoint?.path === remainingWorkspaceNativePredecessor
  && remainingWorkspaceNative.buildCheckpoint.sha256 === "deee6f468bc93a6fec7db91be42c8e49b5a4ef2c2b1e1acbb66d596db7bd0afc"
  && createHash("sha256").update(fs.readFileSync(path.join(root, remainingWorkspaceNativePredecessor))).digest("hex") === remainingWorkspaceNative.buildCheckpoint.sha256
  && remainingWorkspaceNative.productionSourceChanged === false && remainingWorkspaceNative.historicalFailuresRewritten === false
  && remainingWorkspaceNative.sourceRevisions?.length === remainingBuildDocumentationPaths.size
  && new Set(remainingWorkspaceNative.sourceRevisions.map(item => item.path)).size === remainingBuildDocumentationPaths.size
  && Object.keys(remainingWorkspaceNative.sourceFingerprints ?? {}).length === remainingBuildDocumentationPaths.size
  && remainingWorkspaceNative.sourceRevisions.every(item => remainingBuildDocumentationPaths.has(item.path)
    && item.predecessor === remainingWorkspaceNativePredecessor
    && item.previousSha256 === remainingBuild.sourceFingerprints[item.path]
    && item.currentSha256 === remainingWorkspaceNative.sourceFingerprints[item.path]
    && fs.existsSync(path.join(root, item.path))
    && referenceFocusRepairPreviousHash(item.path,
      createHash("sha256").update(fs.readFileSync(path.join(root, item.path))).digest("hex")) === item.currentSha256);
// This exact four-file documentation successor does not replace production
// fingerprints, reclassify the frozen native gates, or normalize file bytes.
function remainingWorkspaceNativePreviousDocumentationHash(file, actual) {
  actual = referenceFocusRepairPreviousHash(file, actual);
  if (!remainingWorkspaceNativeCheckpointMatches || !remainingBuildDocumentationPaths.has(file)) return actual;
  const revision = remainingWorkspaceNative.sourceRevisions.find(item => item.path === file && item.currentSha256 === actual);
  return revision?.previousSha256 ?? actual;
}
// Rewind this checkpoint's four documentation paths. Later production/test
// successors have their own exact raw validation above, never a blanket pass.
function remainingBuildPreviousDocumentationHash(file, actual) {
  actual = developmentMemoryPolicyPreviousHash(file, actual);
  actual = remainingWorkspaceNativePreviousDocumentationHash(file, actual);
  if (!remainingBuildCheckpointMatches || !remainingBuildDocumentationPaths.has(file)
    || remainingBuild.sourceFingerprints?.[file] !== actual) return actual;
  const revision = remainingBuild.sourceRevisions?.find(item => item.path === file
    && item.predecessor === remainingBuildPredecessor && item.currentSha256 === actual
    && item.previousSha256 === remainingAcceptance.sourceFingerprints?.[file]);
  return revision?.previousSha256 ?? actual;
}
const remainingHistoryPaths = new Set([
  "docs/PROJECT.md", "docs/ROADMAP.md", "docs/STATUS.md", "scripts/project_documentation_audit.mjs",
  "src/App.tsx", "src/components/AgentDualBackgroundPage.tsx", "src/components/useConversationDraft.ts",
  "src-tauri/src/lib.rs", "src-tauri/src/sidera_pi_runtime.rs", "src-tauri/src/sidera_conversations.rs",
  "src-tauri/conversation-store-test-harness/src/lib.rs", "src-tauri/conversation-store-test-harness/src/bridge_tests.rs",
  "scripts/sidera_agent_background_conversations_audit.mjs", "scripts/sidera_agent_reading_actions_r2_audit.mjs",
  "src-tauri/src/sidera_institution_runtime.rs", "src-tauri/src/sidera_institution_browser.rs",
  "src/lib/agentResearchWorkspace.ts", "src/lib/desktop.ts",
]);
const remainingHistoryCheckpoints = new Map([
  ["docs/evidence/sidera-agent-rejection-native-acceptance-2026-10-19.json", "cb62a0ed4b8328424279d5b7e359a3e7c2cff83c297a9e44f2895ecce18faf22"],
  ["docs/evidence/sidera-agent-institution-cross-turn-read-recovery-development-update-2026-10-14.json", "6d51f1e2c3dd76773d341874157dd2b99c3509e6efd468b5f892bf53815724e1"],
  ["docs/evidence/sidera-whu-single-full-text-agent-loop-2026-10-07.json", "621c7aa544ef463c61bd49b23870ff36999b9f6a112d0dc3a91d808fc3657918"],
  ["docs/evidence/sidera-agent-institution-abstract-r1-2026-10-12.json", "fc5e97932a8c55357219fa97b991f37011d6e4400f32d52cc5fc94a5dc7eb73b"],
]);
// Historical tests continue to validate their original source lineage, not the
// new implementation. Only a recorded, exact, immutable successor can supply a
// previous hash. The new source is checked against RAW bytes separately below;
// this neither blesses the new EXE nor upgrades any old native/quality gate.
function historicalSourceHash(file, actual) {
  actual ??= createHash("sha256").update(fs.readFileSync(path.join(root, file))).digest("hex");
  actual = explanationGuidancePreviousHash(file, actual);
  actual = remainingBuildPreviousDocumentationHash(file, actual);
  if (!remainingHistoryPaths.has(file) || remainingAcceptance?.status !== "IMPLEMENTED_LOCAL_CHECKS_PASS_NATIVE_PENDING"
    || remainingAcceptance.gates?.stage8OrM4Complete !== false || remainingAcceptance.gates?.visual !== "DEFERRED_NOT_ACCEPTED"
    || remainingAcceptance.sourceFingerprints?.[file] !== actual) return actual;
  const revision = remainingAcceptance.sourceRevisions?.find(item => item.path === file && item.currentSha256 === actual);
  const expected = remainingHistoryCheckpoints.get(revision?.predecessor);
  if (!expected || !fs.existsSync(path.join(root, revision.predecessor))
    || createHash("sha256").update(fs.readFileSync(path.join(root, revision.predecessor))).digest("hex") !== expected) return actual;
  const previous = JSON.parse(fs.readFileSync(path.join(root, revision.predecessor), "utf8"));
  const fingerprints = previous.sourceFingerprints;
  const oldHash = Array.isArray(fingerprints) ? fingerprints.find(item => item.path === file)?.sha256 : fingerprints?.[file];
  return oldHash === revision.previousSha256 && oldHash !== actual ? oldHash : actual;
}
const backgroundDualActiveRevisionPaths = new Set([
  "docs/PROJECT.md", "docs/ROADMAP.md", "docs/STATUS.md", "scripts/project_documentation_audit.mjs",
]);
function rejectionExecutionSupersedes(file, previous, current) {
  const predecessor = "docs/evidence/sidera-agent-approval-execution-native-acceptance-2026-10-17.json";
  return backgroundDualActiveRevisionPaths.has(file)
    && rejectionExecution?.status === "NATIVE_EXPLICIT_REJECTION_FOLLOWUP_PASS_BOUNDED"
    && rejectionExecution.productionSourceChanged === false
    && rejectionExecution.predecessor?.path === predecessor
    && rejectionExecution.predecessor.sha256 === "c27859d10b8bb6019e386742e904fd875c42cde256522cf14ad32e2da49aa5fe"
    && fs.existsSync(path.join(root, predecessor))
    && createHash("sha256").update(fs.readFileSync(path.join(root, predecessor))).digest("hex") === rejectionExecution.predecessor.sha256
    && approvalExecution?.sourceFingerprints?.[file] === previous
    && rejectionExecution.sourceFingerprints?.[file] === current
    && rejectionExecution.sourceRevisions?.some(item => item.path === file && item.predecessor === predecessor
      && item.previousSha256 === previous && item.currentSha256 === current && previous !== current);
}
function approvalExecutionSupersedes(file, previous, current) {
  const acceptedExecutionHash = approvalExecution?.sourceFingerprints?.[file];
  if (rejectionExecutionSupersedes(file, acceptedExecutionHash, current)) current = acceptedExecutionHash;
  const predecessor = "docs/evidence/sidera-agent-background-conversations-approval-wait-native-acceptance-2026-10-17.json";
  return backgroundDualActiveRevisionPaths.has(file)
    && approvalExecution?.status === "NATIVE_APPROVAL_EXECUTION_PASS_BOUNDED"
    && approvalExecution.productionSourceChanged === false
    && approvalExecution.predecessor?.path === predecessor
    && approvalExecution.predecessor.sha256 === "9b32bc13076c2326a376018de8f0822eb316dfd05655db2d10cef91a071b7761"
    && fs.existsSync(path.join(root, predecessor))
    && createHash("sha256").update(fs.readFileSync(path.join(root, predecessor))).digest("hex") === approvalExecution.predecessor.sha256
    && backgroundApprovalWait?.sourceFingerprints?.[file] === previous
    && approvalExecution.sourceFingerprints?.[file] === current
    && approvalExecution.sourceRevisions?.some(item => item.path === file && item.predecessor === predecessor
      && item.previousSha256 === previous && item.currentSha256 === current && previous !== current);
}
function backgroundApprovalWaitSupersedes(file, previous, current) {
  const acceptedWaitHash = backgroundApprovalWait?.sourceFingerprints?.[file];
  if (approvalExecutionSupersedes(file, acceptedWaitHash, current)) current = acceptedWaitHash;
  const predecessor = "docs/evidence/sidera-agent-background-conversations-reverse-stop-native-acceptance-2026-10-17.json";
  return backgroundDualActiveRevisionPaths.has(file)
    && backgroundApprovalWait?.status === "NATIVE_APPROVAL_WAIT_ISOLATION_CANCEL_PASS_BOUNDED"
    && backgroundApprovalWait.productionSourceChanged === false
    && backgroundApprovalWait.predecessor?.path === predecessor
    && backgroundApprovalWait.predecessor.sha256 === "7ab8aa7404ad5814500149696a2ae240d22d513486f1571578b2fb690a70634c"
    && fs.existsSync(path.join(root, predecessor))
    && createHash("sha256").update(fs.readFileSync(path.join(root, predecessor))).digest("hex") === backgroundApprovalWait.predecessor.sha256
    && backgroundReverseStop?.sourceFingerprints?.[file] === previous
    && backgroundApprovalWait.sourceFingerprints?.[file] === current
    && backgroundApprovalWait.sourceRevisions?.some(item => item.path === file && item.predecessor === predecessor
      && item.previousSha256 === previous && item.currentSha256 === current && previous !== current);
}
function backgroundReverseStopSupersedes(file, previous, current) {
  const acceptedReverseStopHash = backgroundReverseStop?.sourceFingerprints?.[file];
  if (backgroundApprovalWaitSupersedes(file, acceptedReverseStopHash, current)) current = acceptedReverseStopHash;
  const predecessor = "docs/evidence/sidera-agent-background-conversations-natural-completion-native-acceptance-2026-10-17.json";
  return backgroundDualActiveRevisionPaths.has(file)
    && backgroundReverseStop?.status === "NATIVE_REVERSE_STOP_A_PASS_BOUNDED"
    && backgroundReverseStop.productionSourceChanged === false
    && backgroundReverseStop.predecessor?.path === predecessor
    && backgroundReverseStop.predecessor.sha256 === "5af000b1eca72e15a493efd5f51c2ab02a74215ab4afd871fcb26fe27bd9bec4"
    && fs.existsSync(path.join(root, predecessor))
    && createHash("sha256").update(fs.readFileSync(path.join(root, predecessor))).digest("hex") === backgroundReverseStop.predecessor.sha256
    && backgroundNaturalCompletion?.sourceFingerprints?.[file] === previous
    && backgroundReverseStop.sourceFingerprints?.[file] === current
    && backgroundReverseStop.sourceRevisions?.some(item => item.path === file && item.predecessor === predecessor
      && item.previousSha256 === previous && item.currentSha256 === current && previous !== current);
}
function backgroundNaturalCompletionSupersedes(file, previous, current) {
  const acceptedNaturalHash = backgroundNaturalCompletion?.sourceFingerprints?.[file];
  if (backgroundReverseStopSupersedes(file, acceptedNaturalHash, current)) current = acceptedNaturalHash;
  const predecessor = "docs/evidence/sidera-agent-background-conversations-dual-active-stop-native-acceptance-2026-10-16.json";
  return backgroundDualActiveRevisionPaths.has(file)
    && backgroundNaturalCompletion?.status === "NATIVE_NATURAL_COMPLETION_PASS_REVERSE_STOP_PENDING"
    && backgroundNaturalCompletion.productionSourceChanged === false
    && backgroundNaturalCompletion.predecessor?.path === predecessor
    && backgroundNaturalCompletion.predecessor.sha256 === "564edaba4961ab0a7a0433dd05e9c0ee4f47749866a449ceb894de337cd04f2d"
    && fs.existsSync(path.join(root, predecessor))
    && createHash("sha256").update(fs.readFileSync(path.join(root, predecessor))).digest("hex") === backgroundNaturalCompletion.predecessor.sha256
    && backgroundDualActive?.sourceFingerprints?.[file] === previous
    && backgroundNaturalCompletion.sourceFingerprints?.[file] === current
    && backgroundNaturalCompletion.sourceRevisions?.some(item => item.path === file && item.predecessor === predecessor
      && item.previousSha256 === previous && item.currentSha256 === current && previous !== current);
}
function backgroundDualActiveSupersedes(file, previous, current) {
  const acceptedNativeHash = backgroundDualActive?.sourceFingerprints?.[file];
  if (backgroundNaturalCompletionSupersedes(file, acceptedNativeHash, current)) current = acceptedNativeHash;
  const predecessor = "docs/evidence/sidera-agent-background-conversations-development-update-2026-10-16.json";
  return backgroundDualActiveRevisionPaths.has(file)
    && backgroundDualActive?.status === "NATIVE_DUAL_ACTIVE_TARGETED_STOP_PASS_BOUNDED"
    && backgroundDualActive.productionSourceChanged === false
    && backgroundDualActive.predecessor?.path === predecessor
    && backgroundDualActive.predecessor.sha256 === "60a0c877c6313ee0a228fac9104aae5a2fc2145a88f35c4ed8e93b9f40f9ab86"
    && fs.existsSync(path.join(root, predecessor))
    && createHash("sha256").update(fs.readFileSync(path.join(root, predecessor))).digest("hex") === backgroundDualActive.predecessor.sha256
    && backgroundDevelopment?.sourceFingerprints?.[file] === previous
    && backgroundDualActive.sourceFingerprints?.[file] === current
    && backgroundDualActive.sourceRevisions?.some(item => item.path === file && item.predecessor === predecessor
      && item.previousSha256 === previous && item.currentSha256 === current && previous !== current);
}
const backgroundDevelopmentRevisionPaths = new Set([
  "src/App.tsx", "scripts/sidera_agent_background_conversations_audit.mjs",
  "docs/PROJECT.md", "docs/ROADMAP.md", "docs/STATUS.md", "scripts/project_documentation_audit.mjs",
]);
function backgroundDevelopmentSupersedes(file, previous, current) {
  const deployedHash = backgroundDevelopment?.sourceFingerprints?.[file];
  if (backgroundDualActiveSupersedes(file, deployedHash, current)) current = deployedHash;
  const predecessor = "docs/evidence/sidera-agent-background-conversations-local-verification-retry-2026-10-16.json";
  return backgroundDevelopmentRevisionPaths.has(file)
    && backgroundDevelopment?.status === "DEVELOPMENT_UPDATED_NATIVE_PARTIAL_RECOVERY_REPAIRED"
    && backgroundDevelopment.predecessor?.path === predecessor
    && fs.existsSync(path.join(root, predecessor))
    && createHash("sha256").update(fs.readFileSync(path.join(root, predecessor))).digest("hex") === backgroundDevelopment.predecessor.sha256
    && backgroundConversationRetry?.sourceFingerprints?.[file] === previous
    && backgroundDevelopment.sourceFingerprints?.[file] === current
    && backgroundDevelopment.sourceRevisions?.some(item => item.path === file && item.predecessor === predecessor
      && item.previousSha256 === previous && item.currentSha256 === current && previous !== current);
}
const backgroundConversationRetryPredecessors = new Map([
  ...["docs/STATUS.md", "scripts/project_documentation_audit.mjs"]
    .map(file => [file, "docs/evidence/sidera-agent-background-conversations-local-verification-2026-10-16.json"]),
  ...["docs/PROJECT.md", "docs/ROADMAP.md", "docs/ARCHITECTURE.md", "docs/DECISIONS.md"]
    .map(file => [file, "docs/evidence/sidera-agent-background-conversations-repair-2026-10-16.json"]),
]);
function backgroundRetrySupersedes(file, previous, current) {
  const verifiedHash = backgroundConversationRetry?.sourceFingerprints?.[file];
  if (backgroundDevelopmentSupersedes(file, verifiedHash, current)) current = verifiedHash;
  const predecessor = backgroundConversationRetryPredecessors.get(file);
  if (!predecessor || backgroundConversationRetry?.productionSourceChanged !== false
    || backgroundConversationRetry.sourceFingerprints?.[file] !== current) return false;
  const checkpoint = backgroundConversationRetry.previousCheckpoints?.find(item => item.path === predecessor);
  return checkpoint && fs.existsSync(path.join(root, predecessor))
    && createHash("sha256").update(fs.readFileSync(path.join(root, predecessor))).digest("hex") === checkpoint.sha256
    && readEvidenceJson(path.basename(predecessor))?.sourceFingerprints?.[file] === previous
    && backgroundConversationRetry.sourceRevisions?.some(item => item.path === file && item.predecessor === predecessor
      && item.previousSha256 === previous && item.currentSha256 === current && previous !== current);
}
const backgroundConversationVerificationPaths = new Set(["docs/STATUS.md", "scripts/project_documentation_audit.mjs"]);
function backgroundVerificationSupersedes(file, previous, current) {
  if (backgroundDevelopmentSupersedes(file, previous, current)) return true;
  if (backgroundRetrySupersedes(file, previous, current)) return true;
  const resourceCheckpointHash = backgroundConversationVerification?.sourceFingerprints?.[file];
  if (backgroundRetrySupersedes(file, resourceCheckpointHash, current)) current = resourceCheckpointHash;
  const predecessor = "docs/evidence/sidera-agent-background-conversations-repair-2026-10-16.json";
  return backgroundConversationVerificationPaths.has(file)
    && backgroundConversations?.sourceFingerprints?.[file] === previous
    && backgroundConversationVerification?.predecessor?.path === predecessor
    && fs.existsSync(path.join(root, predecessor))
    && createHash("sha256").update(fs.readFileSync(path.join(root, predecessor))).digest("hex")
      === backgroundConversationVerification.predecessor.sha256
    && backgroundConversationVerification.sourceFingerprints?.[file] === current
    && backgroundConversationVerification.sourceRevisions?.some(item => item.path === file
      && item.previousSha256 === previous && item.currentSha256 === current && previous !== current);
}
const backgroundConversationRevisionPredecessors = new Map([
  ...["src/App.tsx", "src/components/AgentDualBackgroundPage.tsx", "src-tauri/src/sidera_pi_runtime.rs",
    "src-tauri/conversation-store-test-harness/src/bridge_tests.rs", "scripts/project_documentation_audit.mjs"]
    .map(file => [file, "docs/evidence/sidera-agent-conversation-switch-confirmation-native-acceptance-2026-10-16.json"]),
  ...["src-tauri/src/lib.rs", "src-tauri/src/sidera_conversations.rs", "scripts/sidera_agent_reading_actions_r2_audit.mjs"]
    .map(file => [file, "docs/evidence/sidera-agent-institution-abstract-r1-2026-10-12.json"]),
  ["src/lib/sideraPi.ts", "docs/evidence/sidera-agent-institution-auth-handoff-turn-attribution-repair-2026-10-13.json"],
  ["scripts/sidera_agent_conversation_history_audit.mjs", "docs/evidence/sidera-agent-citation-navigation-continuity-2026-10-10.json"],
]);
// Source succession is independent of acceptance. Validate an exact recorded
// predecessor and then run the original validator against that older hash;
// pending Rust/native gates never turn historical failures into passes.
function backgroundConversationSupersedes(fingerprint, current, verifyPrevious) {
  const recordedPrevious = historicalSourceHash(fingerprint.path, current);
  if (recordedPrevious !== current) return verifyPrevious(recordedPrevious);
  const implementedHash = backgroundConversations?.sourceFingerprints?.[fingerprint.path];
  if (backgroundVerificationSupersedes(fingerprint.path, implementedHash, current)) current = implementedHash;
  const predecessor = backgroundConversationRevisionPredecessors.get(fingerprint.path);
  if (!predecessor || backgroundConversations?.implementation?.sourceStatus !== "IMPLEMENTED"
    || backgroundConversations.sourceFingerprints?.[fingerprint.path] !== current) return false;
  const revision = backgroundConversations.sourceRevisions?.find(item => item.path === fingerprint.path
    && item.predecessor === predecessor && item.currentSha256 === current && item.previousSha256 !== current);
  if (!revision) return false;
  const checkpoint = backgroundConversations.previousCheckpoints?.find(item => item.path === predecessor);
  if (!checkpoint || !fs.existsSync(path.join(root, predecessor))
    || createHash("sha256").update(fs.readFileSync(path.join(root, predecessor))).digest("hex") !== checkpoint.sha256) return false;
  const previous = readEvidenceJson(path.basename(predecessor));
  const hashes = [previous?.sourceFingerprints, previous?.frontendReviewed].flatMap(values => Array.isArray(values)
    ? values.filter(item => item.path === fingerprint.path).map(item => item.sha256)
    : [values?.[fingerprint.path]].filter(Boolean));
  return hashes.includes(revision.previousSha256) && verifyPrevious(revision.previousSha256);
}
function institutionReadDevelopmentCheckpointMatches() {
  const predecessor = "docs/evidence/sidera-agent-institution-cross-turn-read-recovery-local-verification-2026-10-14.json";
  return institutionReadDevelopment?.previousCheckpoints?.some((item) => item.path === predecessor
    && fs.existsSync(path.join(root, item.path))
    && createHash("sha256").update(fs.readFileSync(path.join(root, item.path))).digest("hex") === item.sha256);
}
function currentOrInstitutionReadDevelopmentFingerprint(fingerprint, current) {
  if (backgroundConversationSupersedes(fingerprint, current,
    previous => previous === fingerprint.sha256 || currentOrInstitutionReadDevelopmentFingerprint(fingerprint, previous))) return true;
  const revision = institutionReadDevelopment?.sourceRevision;
  return fingerprint.path === "scripts/project_documentation_audit.mjs"
    && institutionReadDevelopment?.overallStatus === "DEVELOPMENT_UPDATE_PASS_NATIVE_ACCEPTANCE_PENDING"
    && institutionReadDevelopmentCheckpointMatches()
    && institutionReadVerification?.sourceFingerprints?.[fingerprint.path] === fingerprint.sha256
    && revision?.path === fingerprint.path && revision.previousSha256 === fingerprint.sha256
    && revision.currentSha256 === current
    && institutionReadDevelopment.sourceFingerprints?.[fingerprint.path] === current;
}
function institutionReadDevelopmentSupersedesDesktop(item, current) {
  current = readingMaintenanceHistoricalExeHash(item.path, current);
  if (remainingBuildCheckpointMatches
    && path.resolve(root, item.path) === path.resolve(root, remainingBuild.startup.exePath)
    && remainingBuild.startup.exeSha256 === current
    && remainingBuild.preflight.oldExeSha256 === backgroundDevelopment?.startup?.exeSha256) {
    // The old native observations remain attached to the old EXE, never to the
    // newly compiled binary. The latter has its own raw fingerprint below.
    current = remainingBuild.preflight.oldExeSha256;
  }
  const oldDevelopment = "docs/evidence/sidera-agent-institution-cross-turn-read-recovery-development-update-2026-10-14.json";
  if (backgroundDevelopment?.build?.status === "PASS" && backgroundDevelopment.build.exitCode === 0
    && backgroundDevelopment.startup?.status === "PASS_BOUNDED"
    && backgroundDevelopment.startup.exeSha256 === current
    && backgroundDevelopment.preflight?.oldExeSha256 === institutionReadDevelopment?.startup?.exeSha256
    && backgroundDevelopment.previousCheckpoints?.some(checkpoint => checkpoint.path === oldDevelopment
      && fs.existsSync(path.join(root, checkpoint.path))
      && createHash("sha256").update(fs.readFileSync(path.join(root, checkpoint.path))).digest("hex") === checkpoint.sha256)) {
    current = institutionReadDevelopment.startup.exeSha256;
  }
  return institutionReadDevelopment?.overallStatus === "DEVELOPMENT_UPDATE_PASS_NATIVE_ACCEPTANCE_PENDING"
    && institutionReadDevelopmentCheckpointMatches()
    && item.path === institutionReadVerification?.runtimeBaseline?.desktop?.path
    && item.sha256 === institutionReadDevelopment.preflight?.oldExeSha256
    && institutionReadDevelopment.build?.result === "PASS" && institutionReadDevelopment.build.exitCode === 0
    && institutionReadDevelopment.startup?.result === "PASS_BOUNDED"
    && institutionReadDevelopment.startup.exeSha256 === current;
}
const institutionReadVerificationRevisionPaths = new Set([
  "src-tauri/conversation-store-test-harness/src/bridge_tests.rs", "scripts/project_documentation_audit.mjs",
]);
function currentOrInstitutionReadVerificationFingerprint(fingerprint, current) {
  if (backgroundConversationSupersedes(fingerprint, current,
    previous => previous === fingerprint.sha256 || currentOrInstitutionReadVerificationFingerprint(fingerprint, previous))) return true;
  if (currentOrInstitutionReadDevelopmentFingerprint(fingerprint, current)) return true;
  const predecessor = "docs/evidence/sidera-agent-institution-cross-turn-read-recovery-repair-2026-10-14.json";
  return institutionReadVerification?.overall === "LOCAL_VERIFICATION_PASS_NATIVE_PENDING"
    && institutionReadVerificationRevisionPaths.has(fingerprint.path)
    && institutionReadRecovery?.sourceFingerprints?.[fingerprint.path] === fingerprint.sha256
    && institutionReadVerification.predecessor?.path === predecessor
    && fs.existsSync(path.join(root, predecessor))
    && createHash("sha256").update(fs.readFileSync(path.join(root, predecessor))).digest("hex")
      === institutionReadVerification.predecessor.sha256
    && institutionReadVerification.sourceRevisions?.some((revision) => revision.predecessor === predecessor
      && revision.path === fingerprint.path && revision.previousSha256 === fingerprint.sha256
      && (revision.currentSha256 === current || currentOrInstitutionReadDevelopmentFingerprint(
        { path: fingerprint.path, sha256: revision.currentSha256 }, current)))
    && (institutionReadVerification.sourceFingerprints?.[fingerprint.path] === current || currentOrInstitutionReadDevelopmentFingerprint(
      { path: fingerprint.path, sha256: institutionReadVerification.sourceFingerprints?.[fingerprint.path] }, current));
}
const institutionReadRecoveryRevisionPredecessors = new Map([
  ...["src-tauri/core/src/institution_agent.rs", "src-tauri/src/sidera_pi_runtime.rs",
    "src-tauri/conversation-store-test-harness/src/bridge_tests.rs", "src-tauri/resources/sidera_pi_paper_tools.ts",
    "scripts/project_documentation_audit.mjs"]
    .map((file) => [file, "docs/evidence/sidera-agent-institution-statistics-semantics-repair-2026-10-14.json"]),
  ...["src-tauri/src/sidera_rag.rs", "src-tauri/src/sidera_institution_runtime.rs"]
    .map((file) => [file, "docs/evidence/sidera-agent-institution-auth-handoff-turn-attribution-repair-2026-10-13.json"]),
]);
const institutionReadRecoveryPredecessors = new Map([
  ["docs/evidence/sidera-agent-institution-statistics-semantics-repair-2026-10-14.json", institutionStatistics],
  ["docs/evidence/sidera-agent-institution-auth-handoff-turn-attribution-repair-2026-10-13.json", institutionAuthHandoff],
]);
function currentOrInstitutionReadRecoveryFingerprint(fingerprint, current) {
  if (backgroundConversationSupersedes(fingerprint, current,
    previous => previous === fingerprint.sha256 || currentOrInstitutionReadRecoveryFingerprint(fingerprint, previous))) return true;
  if (currentOrInstitutionReadVerificationFingerprint(fingerprint, current)) return true;
  const predecessor = institutionReadRecoveryRevisionPredecessors.get(fingerprint.path);
  return institutionReadRecovery?.implementation?.sourceStatus === "IMPLEMENTED"
    && predecessor !== undefined
    && institutionReadRecoveryPredecessors.get(predecessor)?.sourceFingerprints?.[fingerprint.path] === fingerprint.sha256
    && institutionReadRecovery.previousCheckpoints?.some((item) => item.path === predecessor
      && fs.existsSync(path.join(root, item.path))
      && createHash("sha256").update(fs.readFileSync(path.join(root, item.path))).digest("hex") === item.sha256)
    && institutionReadRecovery.sourceRevisions?.some((revision) => revision.predecessor === predecessor
      && revision.path === fingerprint.path && revision.previousSha256 === fingerprint.sha256
      && (revision.currentSha256 === current || currentOrInstitutionReadVerificationFingerprint(
        { path: fingerprint.path, sha256: revision.currentSha256 }, current)))
    && (institutionReadRecovery.sourceFingerprints?.[fingerprint.path] === current || currentOrInstitutionReadVerificationFingerprint(
      { path: fingerprint.path, sha256: institutionReadRecovery.sourceFingerprints?.[fingerprint.path] }, current));
}
const institutionStatisticsRevisionPredecessors = new Map([
  ...["src-tauri/core/src/institution_agent.rs", "src-tauri/src/sidera_pi_runtime.rs",
    "src-tauri/conversation-store-test-harness/src/bridge_tests.rs", "scripts/project_documentation_audit.mjs"]
    .map((file) => [file, "docs/evidence/sidera-agent-institution-auth-handoff-turn-attribution-repair-2026-10-13.json"]),
  ["src-tauri/resources/sidera_pi_paper_tools.ts", "docs/evidence/sidera-agent-institution-rust-retry-2026-10-12.json"],
]);
const institutionStatisticsFingerprintPaths = [
  ...institutionStatisticsRevisionPredecessors.keys(),
  "scripts/sidera_institution_statistics_audit.mjs", "src-tauri/core/test-fixtures/institution_search_statistics.json",
];
const institutionStatisticsPredecessors = new Map([
  ["docs/evidence/sidera-agent-institution-auth-handoff-turn-attribution-repair-2026-10-13.json", institutionAuthHandoff],
  ["docs/evidence/sidera-agent-institution-rust-retry-2026-10-12.json", institutionRustRetry],
]);
function currentOrInstitutionStatisticsFingerprint(fingerprint, current) {
  if (backgroundConversationSupersedes(fingerprint, current,
    previous => previous === fingerprint.sha256 || currentOrInstitutionStatisticsFingerprint(fingerprint, previous))) return true;
  if (currentOrInstitutionReadRecoveryFingerprint(fingerprint, current)) return true;
  const predecessor = institutionStatisticsRevisionPredecessors.get(fingerprint.path);
  const previous = institutionStatisticsPredecessors.get(predecessor)?.sourceFingerprints;
  const previousHash = Array.isArray(previous) ? previous.find((item) => item.path === fingerprint.path)?.sha256 : previous?.[fingerprint.path];
  return institutionStatistics?.implementation?.sourceStatus === "IMPLEMENTED"
    && predecessor !== undefined && previousHash === fingerprint.sha256
    && institutionStatistics.previousCheckpoints?.some((checkpoint) => checkpoint.path === predecessor
      && fs.existsSync(path.join(root, checkpoint.path))
      && createHash("sha256").update(fs.readFileSync(path.join(root, checkpoint.path))).digest("hex") === checkpoint.sha256)
    && institutionStatistics.sourceRevisions?.some((revision) => revision.predecessor === predecessor
      && revision.path === fingerprint.path && revision.previousSha256 === fingerprint.sha256
      && (revision.currentSha256 === current || currentOrInstitutionReadRecoveryFingerprint(
        { path: fingerprint.path, sha256: revision.currentSha256 }, current)))
    && (institutionStatistics.sourceFingerprints?.[fingerprint.path] === current || currentOrInstitutionReadRecoveryFingerprint(
      { path: fingerprint.path, sha256: institutionStatistics.sourceFingerprints?.[fingerprint.path] }, current));
}
const institutionAuthHandoffRevisionPredecessors = new Map([
  ...["src-tauri/core/src/institution_agent.rs", "src-tauri/src/sidera_institution_runtime.rs",
    "scripts/sidera_agent_institution_abstract_r1_audit.mjs", "scripts/project_documentation_audit.mjs"]
    .map((file) => [file, "docs/evidence/sidera-agent-institution-native-repair-2026-10-13.json"]),
  ...["src-tauri/src/sidera_pi_runtime.rs", "src-tauri/src/sidera_rag.rs",
    "src-tauri/conversation-store-test-harness/src/bridge_tests.rs", "src/lib/sideraPi.ts"]
    .map((file) => [file, "docs/evidence/sidera-agent-institution-rust-retry-2026-10-12.json"]),
]);
const institutionAuthHandoffFingerprintPaths = [
  ...institutionAuthHandoffRevisionPredecessors.keys(), "src-tauri/core/src/institution_connection.rs",
];
const institutionAuthHandoffPredecessors = new Map([
  ["docs/evidence/sidera-agent-institution-native-repair-2026-10-13.json", institutionNativeRepair],
  ["docs/evidence/sidera-agent-institution-rust-retry-2026-10-12.json", institutionRustRetry],
]);
function currentOrInstitutionAuthHandoffFingerprint(fingerprint, current) {
  if (backgroundConversationSupersedes(fingerprint, current,
    previous => previous === fingerprint.sha256 || currentOrInstitutionAuthHandoffFingerprint(fingerprint, previous))) return true;
  if (currentOrInstitutionStatisticsFingerprint(fingerprint, current)) return true;
  const predecessor = institutionAuthHandoffRevisionPredecessors.get(fingerprint.path);
  const previous = institutionAuthHandoffPredecessors.get(predecessor);
  return institutionAuthHandoff?.overall === "SOURCE_FIX_IMPLEMENTED_AUTOMATED_PASS"
    && institutionAuthHandoff.automated?.institutionCore?.result === "PASS"
    && institutionAuthHandoff.automated?.productionBridge?.result === "PASS"
    && predecessor !== undefined
    && institutionAuthHandoff.previousCheckpoints?.some((checkpoint) => checkpoint.path === predecessor
      && fs.existsSync(path.join(root, checkpoint.path))
      && createHash("sha256").update(fs.readFileSync(path.join(root, checkpoint.path))).digest("hex") === checkpoint.sha256)
    && previous?.sourceFingerprints?.some((item) => item.path === fingerprint.path && item.sha256 === fingerprint.sha256)
    && institutionAuthHandoff.sourceRevisions?.some((revision) => revision.predecessor === predecessor
      && revision.path === fingerprint.path && revision.previousSha256 === fingerprint.sha256
      && (revision.currentSha256 === current || currentOrInstitutionStatisticsFingerprint(
        { path: fingerprint.path, sha256: revision.currentSha256 }, current)))
    && (institutionAuthHandoff.sourceFingerprints?.[fingerprint.path] === current || currentOrInstitutionStatisticsFingerprint(
      { path: fingerprint.path, sha256: institutionAuthHandoff.sourceFingerprints?.[fingerprint.path] }, current));
}
const institutionNativeRepairRevisionPaths = new Set([
  "src-tauri/core/src/institution_agent.rs", "src-tauri/src/sidera_institution_runtime.rs",
  "src/components/AgentInstitutionResources.tsx", "scripts/sidera_agent_institution_abstract_r1_audit.mjs",
  "scripts/project_documentation_audit.mjs",
]);
const institutionRetryRevisionPaths = new Set([
  "src-tauri/src/sidera_rag.rs", "scripts/project_documentation_audit.mjs",
]);
const institutionFingerprintPaths = [
  "src-tauri/core/src/institution_agent.rs", "src-tauri/core/src/lib.rs", "src-tauri/core/src/pi_protocol.rs",
  "src-tauri/core/src/document_agent.rs", "src-tauri/core/src/research_search.rs", "src-tauri/src/lib.rs",
  "src-tauri/src/sidera_rag.rs", "src-tauri/src/sidera_pi_runtime.rs", "src-tauri/src/sidera_tool_lifecycle.rs",
  "src-tauri/src/sidera_institution_runtime.rs", "src-tauri/src/sidera_conversations.rs",
  "src-tauri/conversation-store-test-harness/src/bridge_tests.rs", "src-tauri/resources/sidera_pi_paper_tools.ts",
  "src/App.tsx", "src/components/AgentWorkspace.tsx", "src/components/AgentDualBackgroundPage.tsx",
  "src/components/AgentResearchTools.tsx", "src/components/AgentResearchToolLauncher.tsx", "src/components/AgentInstitutionResources.tsx",
  "src/lib/agentInstitution.ts", "src/lib/agentResearchWorkspace.ts", "src/lib/sideraFocus.ts", "src/lib/sideraPi.ts",
  "src/lib/sideraInstitution.ts", "src/lib/desktop.ts", "src/lib/singlePaperAcquisition.ts",
  "scripts/sidera_agent_institution_abstract_r1_audit.mjs", "scripts/sidera_agent_reading_actions_r2_audit.mjs",
  "scripts/sidera_agent_research_workspace_audit.mjs", "scripts/sidera_pi_local_paper_rag_audit.mjs",
  "scripts/sidera_document_agent_r2_audit.mjs", "scripts/sidera_agent_project_evidence_r3_audit.mjs",
  "scripts/sidera_guarded_cargo.ps1", "scripts/project_documentation_audit.mjs",
];
const institutionPredecessors = new Map([
  ["docs/evidence/sidera-reader-workspace-continuity-2026-10-11.json", readerContinuity],
  ["docs/evidence/sidera-document-position-context-2026-10-11.json", positionContext],
  ["docs/evidence/sidera-agent-tool-frame-seam-2026-10-12.json", toolFrameRepair],
  ["docs/evidence/sidera-document-citation-spacing-repair-2026-10-10.json", citationSpacing],
  ["docs/evidence/sidera-document-citation-region-repair-2026-10-10.json", citationRegion],
  ["docs/evidence/sidera-document-reading-budget-repair-2026-10-09.json", readEvidenceJson("sidera-document-reading-budget-repair-2026-10-09.json")],
  ["docs/evidence/sidera-agent-citation-navigation-continuity-2026-10-10.json", citationNavigation],
]);
const institutionRevisionPaths = new Map([
  ["docs/evidence/sidera-reader-workspace-continuity-2026-10-11.json", new Set([
    "src/App.tsx", "src/lib/agentResearchWorkspace.ts", "src/components/AgentResearchTools.tsx",
    "src/components/AgentDualBackgroundPage.tsx", "scripts/sidera_agent_reading_actions_r2_audit.mjs",
    "scripts/sidera_agent_research_workspace_audit.mjs"])],
  ["docs/evidence/sidera-document-position-context-2026-10-11.json", new Set([
    "src-tauri/core/src/document_agent.rs", "src-tauri/src/sidera_rag.rs", "src-tauri/src/sidera_pi_runtime.rs",
    "src-tauri/resources/sidera_pi_paper_tools.ts", "src-tauri/conversation-store-test-harness/src/bridge_tests.rs"])],
  ["docs/evidence/sidera-agent-tool-frame-seam-2026-10-12.json", new Set(["scripts/project_documentation_audit.mjs"])],
  ["docs/evidence/sidera-document-citation-spacing-repair-2026-10-10.json", new Set(["scripts/sidera_guarded_cargo.ps1"])],
  ["docs/evidence/sidera-document-citation-region-repair-2026-10-10.json", new Set(["scripts/sidera_guarded_cargo.ps1"])],
  ["docs/evidence/sidera-document-reading-budget-repair-2026-10-09.json", new Set(["src/lib/sideraPi.ts"])],
  ["docs/evidence/sidera-agent-citation-navigation-continuity-2026-10-10.json", new Set(["scripts/sidera_document_agent_r2_audit.mjs"])],
]);
function currentOrInstitutionNativeRepairFingerprint(fingerprint, current) {
  if (backgroundConversationSupersedes(fingerprint, current,
    previous => previous === fingerprint.sha256 || currentOrInstitutionNativeRepairFingerprint(fingerprint, previous))) return true;
  if (currentOrInstitutionAuthHandoffFingerprint(fingerprint, current)) return true;
  return institutionNativeRepair?.status?.localRustExecution === "PASS"
    && institutionNativeRepairRevisionPaths.has(fingerprint.path)
    && institutionRustRetry?.sourceFingerprints?.some((item) => item.path === fingerprint.path && item.sha256 === fingerprint.sha256)
    && institutionNativeRepair.sourceRevisions?.some((revision) =>
      revision.predecessor === "docs/evidence/sidera-agent-institution-rust-retry-2026-10-12.json"
      && revision.path === fingerprint.path && revision.previousSha256 === fingerprint.sha256
      && (revision.currentSha256 === current || currentOrInstitutionAuthHandoffFingerprint(
        { path: fingerprint.path, sha256: revision.currentSha256 }, current)))
    && institutionNativeRepair.sourceFingerprints?.some((item) => item.path === fingerprint.path
      && (item.sha256 === current || currentOrInstitutionAuthHandoffFingerprint(item, current)));
}
function currentOrInstitutionRetryFingerprint(fingerprint, current) {
  if (backgroundConversationSupersedes(fingerprint, current,
    previous => previous === fingerprint.sha256 || currentOrInstitutionRetryFingerprint(fingerprint, previous))) return true;
  if (current === fingerprint.sha256) return true;
  if (currentOrInstitutionNativeRepairFingerprint(fingerprint, current)) return true;
  return institutionRustRetry?.status?.localRustExecution === "PASS"
    && institutionRetryRevisionPaths.has(fingerprint.path)
    && institutionAbstractR1?.sourceFingerprints?.some((item) =>
      item.path === fingerprint.path && item.sha256 === fingerprint.sha256)
    && institutionRustRetry.sourceRevisions?.some((revision) =>
      revision.predecessor === "docs/evidence/sidera-agent-institution-abstract-r1-2026-10-12.json"
      && revision.path === fingerprint.path && revision.previousSha256 === fingerprint.sha256
      && (revision.currentSha256 === current || currentOrInstitutionNativeRepairFingerprint(
        { path: fingerprint.path, sha256: revision.currentSha256 }, current)))
    && institutionRustRetry.sourceFingerprints?.some((item) =>
      item.path === fingerprint.path && (item.sha256 === current || currentOrInstitutionNativeRepairFingerprint(item, current)));
}
function currentOrInstitutionFingerprint(fingerprint, predecessor) {
  const file = path.join(root, fingerprint.path);
  if (!fs.existsSync(file)) return false;
  const current = createHash("sha256").update(fs.readFileSync(file)).digest("hex");
  if (currentOrInstitutionRetryFingerprint(fingerprint, current)) return true;
  return institutionAbstractR1?.status?.frontendMock === "PASS"
    && institutionRevisionPaths.get(predecessor)?.has(fingerprint.path)
    && institutionPredecessors.get(predecessor)?.sourceFingerprints?.some((item) =>
      item.path === fingerprint.path && item.sha256 === fingerprint.sha256)
    && institutionAbstractR1.sourceRevisions?.some((revision) => revision.predecessor === predecessor
      && revision.path === fingerprint.path && revision.previousSha256 === fingerprint.sha256
      && institutionAbstractR1.sourceFingerprints?.some((item) =>
        item.path === fingerprint.path && item.sha256 === revision.currentSha256)
      && currentOrInstitutionRetryFingerprint({ path: fingerprint.path, sha256: revision.currentSha256 }, current));
}
addCheck("online abstract R1 exact source coverage preserves immutable predecessor evidence",
  institutionAbstractR1?.sourceFingerprints?.length === institutionFingerprintPaths.length
    && new Set(institutionAbstractR1.sourceFingerprints.map((item) => item.path)).size === institutionFingerprintPaths.length
    && institutionFingerprintPaths.every((file) => institutionAbstractR1.sourceFingerprints.some((item) =>
      item.path === file && currentOrInstitutionFingerprint(item, "current")))
    && institutionAbstractR1.sourceRevisions?.length === 16
    && institutionAbstractR1.sourceRevisions.every((revision) => institutionRevisionPaths.get(revision.predecessor)?.has(revision.path)
      && institutionPredecessors.get(revision.predecessor)?.sourceFingerprints?.some((item) =>
        item.path === revision.path && item.sha256 === revision.previousSha256)
      && institutionAbstractR1.sourceFingerprints.some((item) => item.path === revision.path && item.sha256 === revision.currentSha256)),
  "only exact recorded online-source revisions supersede old hashes; historical technical/native claims are unchanged");
addCheck("online abstract R1 differentiates frontend execution, Rust syntax and pending backend/native acceptance",
  institutionAbstractR1?.status?.frontendMock === "PASS" && institutionAbstractR1.status.typescript === "PASS"
    && institutionAbstractR1.status.rustSyntax === "PASS" && institutionAbstractR1.status.rustExecution === "UNVERIFIED"
    && ["nativeOnlineQuestion", "nativeAuthenticationResume", "nativeCancelRecovery", "answerQuality", "performance"]
      .every((gate) => institutionAbstractR1.status[gate] === "UNVERIFIED")
    && institutionAbstractR1.status.developmentUpdate === "NOT_RUN"
    && institutionAbstractR1.tests.some((test) => test.script === "scripts/sidera_agent_institution_abstract_r1_audit.mjs"
      && test.status === "PASS" && test.checks === 11 && test.method === "PRODUCTION_CODE_BEHAVIOR")
    && institutionAbstractR1.pendingRustTests?.newTests === 15,
  "mock handlers and parser-only Rust checks cannot establish Rust types, shared native worker execution or model quality");
addCheck("online abstract R1 preserves explicit source, history, authentication and acquisition boundaries",
  institutionAbstractR1?.implementation?.tools?.length === 3
    && institutionAbstractR1.implementation.requestDeadlineSeconds === 95
    && institutionAbstractR1.implementation.turnDeadlineSeconds === 180
    && institutionAbstractR1.implementation.authenticationPause === "exact-owned-official-auth-only"
    && institutionAbstractR1.implementation.localPaperCountQuotasApplied === false
    && institutionAbstractR1.implementation.singleComposer === true
    && institutionAbstractR1.implementation.historyIsCurrentTurnEvidence === false
    && institutionAbstractR1.implementation.historyReloadReadOnly === true
    && institutionAbstractR1.boundaries.modelCalls === 0 && institutionAbstractR1.boundaries.institutionNetworkCalls === 0
    && ["automaticDownload", "automaticReviewSubmission", "pdfReassociated", "userPdfParsed", "formalLibraryOrV20Changed",
      "schemaOrDependenciesChanged", "loginCacheOrHistoryCleared", "artChanged", "rustCompiled", "developmentRestarted",
      "productionBuilt", "gpuMeasured", "committedPushedPackaged", "stage8OrM4CompletionClaim"]
      .every((flag) => institutionAbstractR1.boundaries[flag] === false),
  "candidate/metadata is not evidence, saved capture time is not freshness, and full text requires an explicit user action");
for (const name of ["PROJECT.md", "ROADMAP.md", "STATUS.md"]) {
  requireText(name, "sidera-agent-institution-abstract-r1-2026-10-12.json", "online abstract implementation and pending backend/native gates linked");
}
const institutionRetrySuccesses = institutionRustRetry?.attempts?.filter((attempt) => attempt.status === "PASS") ?? [];
addCheck("online Rust retry keeps immutable resource-stop and exact-assertion failure records",
  institutionRustRetry?.priorCheckpoints?.length === 2
    && institutionRustRetry.priorCheckpoints.every((item) => fs.existsSync(path.join(root, item.path))
      && createHash("sha256").update(fs.readFileSync(path.join(root, item.path))).digest("hex") === item.sha256)
    && institutionRustRetry.attempts?.some((attempt) => attempt.status === "FAIL_COMPILE_ASSERTION_DRIFT"
      && attempt.cargoExitCode === 101 && attempt.testsPassed === 0
      && attempt.logs?.some((log) => fs.readFileSync(path.join(root, log.path), "utf8").includes("error[E0277]")))
    && institutionRustRetry.retainedFailures?.includes("FIRST_ATTEMPT_RESOURCE_STOP"),
  "original records are not rewritten; a stale seven-tool test failed compilation before the precise ten-tool fix");
addCheck("online Rust retry executes guarded portable tests without a Tauri desktop host",
  institutionRetrySuccesses.length === 5
    && institutionRetrySuccesses.reduce((sum, attempt) => sum + attempt.testsPassed, 0) === 128
    && institutionRustRetry.attempts?.every((attempt) => attempt.offline === true && attempt.jobs === 1
      && attempt.testThreads === 1 && attempt.resourceStopped === false
      && attempt.lowestAvailableGiB >= 2 && attempt.logs?.length === 2
      && attempt.logs.every((log) => fs.existsSync(path.join(root, log.path))
        && fs.statSync(path.join(root, log.path)).size === log.bytes
        && createHash("sha256").update(fs.readFileSync(path.join(root, log.path))).digest("hex") === log.sha256))
    && institutionRetrySuccesses.every((attempt) => attempt.cargoExitCode === 0
      && attempt.logs.some((log) => fs.readFileSync(path.join(root, log.path), "utf8")
        .includes(`test result: ok. ${attempt.testsPassed} passed; 0 failed;`)))
    && institutionRustRetry.newTests?.total === 15
    && institutionRustRetry.status.localRustExecution === "PASS",
  "seven online core, fifty-two lifecycle/session, twenty-four institution, twenty-nine search and sixteen document tests ran sequentially");
addCheck("online Rust retry source changes are precisely linked, never blanket hash exemptions",
  institutionRustRetry?.sourceFingerprints?.length === institutionFingerprintPaths.length
    && new Set(institutionRustRetry.sourceFingerprints.map((item) => item.path)).size === institutionFingerprintPaths.length
    && institutionRustRetry.sourceFingerprints.every((item) => institutionFingerprintPaths.includes(item.path)
      && fs.existsSync(path.join(root, item.path))
      && currentOrInstitutionRetryFingerprint(item, createHash("sha256").update(fs.readFileSync(path.join(root, item.path))).digest("hex")))
    && institutionRustRetry.sourceRevisions?.length === institutionRetryRevisionPaths.size
    && new Set(institutionRustRetry.sourceRevisions.map((item) => item.path)).size === institutionRetryRevisionPaths.size
    && institutionRustRetry.sourceRevisions.every((revision) => institutionRetryRevisionPaths.has(revision.path)
      && institutionAbstractR1.sourceFingerprints.some((item) =>
        item.path === revision.path && item.sha256 === revision.previousSha256)
      && institutionRustRetry.sourceFingerprints.some((item) =>
        item.path === revision.path && item.sha256 === revision.currentSha256))
    && institutionAbstractR1.sourceFingerprints.every((item) => currentOrInstitutionFingerprint(item, "current")),
  "only the exact whitelist test and this evidence validator changed after the implementation checkpoint");
addCheck("online Rust retry separates local type/execution success from desktop and paid native acceptance",
  institutionRustRetry?.status?.desktopRuntimeTypeCheck === "UNVERIFIED"
    && institutionRustRetry.status.developmentUpdate === "NOT_RUN"
    && ["nativeOnlineQuestion", "nativeAuthenticationResume", "nativeCancelRecovery", "nativeConversationIsolation",
      "nativeHistoricalReferences", "nativeFullTextHandoff", "answerQuality", "performance"]
      .every((gate) => institutionRustRetry.status[gate] === "UNVERIFIED")
    && institutionRustRetry.boundaries?.modelCalls === 0 && institutionRustRetry.boundaries.institutionNetworkCalls === 0
    && ["userPdfParsed", "formalLibraryOrV20Changed", "schemaOrDependenciesChanged", "loginCacheOrHistoryCleared",
      "productionRuntimeChanged", "developmentRestarted", "productionBuilt", "gpuMeasured", "committedPushedPackaged",
      "stage8OrM4CompletionClaim"].every((flag) => institutionRustRetry.boundaries[flag] === false),
  "Tauri-owned institutional worker is outside this portable harness; desktop update still requires separate permission");
addCheck("online Rust retry frontend behavior and TypeScript are independently rechecked",
  institutionRustRetry?.rechecks?.some((test) => test.script === "scripts/sidera_agent_institution_abstract_r1_audit.mjs"
      && test.status === "PASS" && test.checks === 11 && test.method === "PRODUCTION_CODE_BEHAVIOR")
    && institutionRustRetry.rechecks.some((test) => test.command === "node_modules/typescript/bin/tsc --noEmit -p tsconfig.app.json"
      && test.status === "PASS" && test.method === "TYPE_CHECK_ONLY"),
  "static registration and document contracts remain labelled static; no real provider was invoked");
for (const name of ["PROJECT.md", "ROADMAP.md", "STATUS.md"]) {
  requireText(name, "sidera-agent-institution-rust-retry-2026-10-12.json", "renewed guarded Rust test results and pending desktop/native gate linked");
}
addCheck("online native repair preserves the previous manual partial result and unresolved first cancellation",
  institutionNativeRepair?.nativeObservation?.secondTurn === "PASS_BOUNDED_ABSTRACT_LINK"
    && institutionNativeRepair.nativeObservation.firstTurn === "CANCELLED_NO_ANSWER"
    && institutionNativeRepair.nativeObservation.firstCancellationOrigin === "UNVERIFIED"
    && institutionNativeRepair.nativeObservation.paginationCode === "SIDERA_RESEARCH_STRUCTURED_PAGINATION_REGRESSED"
    && institutionNativeRepair.nativeObservation.acceptedCandidates === 8
    && institutionNativeRepair.nativeObservation.readAbstracts === 3
    && institutionNativeRepair.nativeObservation.officialHasMore === true
    && institutionNativeRepair.nativeObservation.providerCoverageIsPercent === false,
  "a successful manual second turn does not prove first-turn auth continuity or complete retrieval");
addCheck("online native repair source lineage is exact and local Rust logs execute real production helpers",
  institutionNativeRepair?.sourceFingerprints?.length === 8
    && institutionNativeRepair.sourceFingerprints.every((item) => fs.existsSync(path.join(root, item.path))
      && (createHash("sha256").update(fs.readFileSync(path.join(root, item.path))).digest("hex") === item.sha256
        || currentOrInstitutionAuthHandoffFingerprint(item,
          createHash("sha256").update(fs.readFileSync(path.join(root, item.path))).digest("hex"))))
    && institutionNativeRepair.sourceRevisions?.length === institutionNativeRepairRevisionPaths.size
    && institutionNativeRepair.sourceRevisions.every((revision) => institutionNativeRepairRevisionPaths.has(revision.path)
      && institutionRustRetry.sourceFingerprints.some((item) => item.path === revision.path && item.sha256 === revision.previousSha256)
      && institutionNativeRepair.sourceFingerprints.some((item) => item.path === revision.path && item.sha256 === revision.currentSha256))
    && institutionNativeRepair.previousCheckpoints?.every((item) => fs.existsSync(path.join(root, item.path))
      && createHash("sha256").update(fs.readFileSync(path.join(root, item.path))).digest("hex") === item.sha256)
    && institutionNativeRepair.rustTests?.length === 5
    && institutionNativeRepair.rustTests.reduce((sum, test) => sum + test.testsPassed, 0) === 134
    && institutionNativeRepair.rustTests.every((test) => test.status === "PASS" && test.offline && test.jobs === 1
      && test.testThreads === 1 && test.lowestAvailableGiB >= 2 && !test.resourceStopped && test.logs.length === 2
      && test.logs.every((log) => fs.existsSync(path.join(root, log.path))
        && createHash("sha256").update(fs.readFileSync(path.join(root, log.path))).digest("hex") === log.sha256)
      && test.logs.some((log) => fs.readFileSync(path.join(root, log.path), "utf8")
        .includes(`test result: ok. ${test.testsPassed} passed; 0 failed;`))),
  "immutable historical evidence stays linked; no source-hash exception outside this exact repair");
addCheck("online native repair keeps desktop, authentication, model quality and performance as separate gates",
  institutionNativeRepair?.status?.frontendBehavior === "PASS" && institutionNativeRepair.status.typescript === "PASS"
    && institutionNativeRepair.status.localRustExecution === "PASS" && institutionNativeRepair.status.desktopRuntimeTypeCheck === "UNVERIFIED"
    && institutionNativeRepair.status.developmentUpdate === "NOT_RUN"
    && ["nativeAuthenticationResume", "nativePagination", "nativeCancelRecovery", "nativeReferences", "answerQuality", "performance"]
      .every((gate) => institutionNativeRepair.status[gate] === "UNVERIFIED")
    && institutionNativeRepair.boundaries?.modelCalls === 0 && institutionNativeRepair.boundaries.institutionNetworkCalls === 0
    && ["formalLibraryOrV20Changed", "loginOrCacheCleared", "newCountQuotas", "automaticResend", "automaticDownload",
      "desktopRestarted", "productionBuilt", "gpuMeasured", "schemaOrDependenciesChanged", "committedPushedPackaged",
      "stage8OrM4CompletionClaim"].every((flag) => institutionNativeRepair.boundaries[flag] === false),
  "source-only fixes and portable tests do not claim that the currently running older desktop was updated");
for (const name of ["PROJECT.md", "ROADMAP.md", "STATUS.md"]) {
  requireText(name, "sidera-agent-institution-native-repair-2026-10-13.json", "manual partial acceptance, targeted repair and remaining native gates linked");
}
addCheck("auth handoff repair retains immutable historical failure and exact source succession",
  institutionAuthHandoff?.overall === "SOURCE_FIX_IMPLEMENTED_AUTOMATED_PASS"
    && Object.keys(institutionAuthHandoff.sourceFingerprints ?? {}).length === institutionAuthHandoffFingerprintPaths.length
    && institutionAuthHandoffFingerprintPaths.every((file) => {
      if (!fs.existsSync(path.join(root, file))) return false;
      const current = historicalSourceHash(file);
      return current === institutionAuthHandoff.sourceFingerprints[file]
        || currentOrInstitutionStatisticsFingerprint({ path: file, sha256: institutionAuthHandoff.sourceFingerprints[file] }, current);
    })
    && institutionAuthHandoff.sourceRevisions?.length === institutionAuthHandoffRevisionPredecessors.size
    && new Set(institutionAuthHandoff.sourceRevisions.map((item) => item.path)).size === institutionAuthHandoffRevisionPredecessors.size
    && institutionAuthHandoff.sourceRevisions.every((revision) =>
      institutionAuthHandoffRevisionPredecessors.get(revision.path) === revision.predecessor
        && currentOrInstitutionAuthHandoffFingerprint({ path: revision.path, sha256: revision.previousSha256 }, revision.currentSha256))
    && institutionAuthHandoff.predecessor === "sidera-agent-institution-native-auth-resume-acceptance-2026-10-13.json"
    && createHash("sha256").update(fs.readFileSync(path.join(root, "docs/evidence", institutionAuthHandoff.predecessor))).digest("hex")
      === institutionAuthHandoff.predecessorSha256
    && institutionAuthHandoff.diagnosis.nativeExactBranch === "UNVERIFIED",
  "only eight exact recorded before/after revisions supersede historical hashes; original native failure remains unresolved");
addCheck("institution statistics source changes have exact immutable predecessors and fixture coverage",
  institutionStatistics?.implementation?.sourceStatus === "IMPLEMENTED"
    && Object.keys(institutionStatistics.sourceFingerprints ?? {}).length === institutionStatisticsFingerprintPaths.length
    && institutionStatisticsFingerprintPaths.every((file) => fs.existsSync(path.join(root, file))
      && (() => { const current = historicalSourceHash(file);
        return current === institutionStatistics.sourceFingerprints[file]
          || currentOrInstitutionReadRecoveryFingerprint({ path: file, sha256: institutionStatistics.sourceFingerprints[file] }, current); })())
    && institutionStatistics.sourceRevisions?.length === institutionStatisticsRevisionPredecessors.size
    && new Set(institutionStatistics.sourceRevisions.map((revision) => revision.path)).size === institutionStatisticsRevisionPredecessors.size
    && institutionStatistics.sourceRevisions.every((revision) => institutionStatisticsRevisionPredecessors.get(revision.path) === revision.predecessor
      && currentOrInstitutionStatisticsFingerprint({ path: revision.path, sha256: revision.previousSha256 }, revision.currentSha256))
    && institutionStatistics.implementation.rawTruthOrEvidenceHashChanged === false
    && institutionStatistics.implementation.newCountQuotas === false,
  "only five exact source revisions are accepted; original stored truth, evidence identity and quotas are retained");
addCheck("institution statistics transport tests remain distinct from pending Rust and native gates",
  institutionStatistics?.automated?.extensionContract?.result === "PASS"
    && institutionStatistics.automated.extensionContract.checks === 6
    && institutionStatistics.automated.existingOnlineBehavior.checks === 14
    && institutionStatistics.automated.existingOnlineBehavior.result === "PASS"
    && institutionStatistics.automated.typescript.result === "PASS"
    && ["NOT_RUN_PENDING_AUTHORIZATION", "PASS"].includes(institutionStatistics.automated.rustCore.result)
    && ["NOT_RUN_PENDING_AUTHORIZATION", "PASS"].includes(institutionStatistics.automated.productionBridge.result)
    && institutionStatistics.native.statisticsAnswerCorrectness === "UNVERIFIED"
    && institutionStatistics.native.performance === "UNVERIFIED"
    && institutionStatistics.native.developmentUpdate === "NOT_RUN",
  "fixture transport and syntax checks cannot stand in for Rust execution, a desktop update or real model quality");
addCheck("institution statistics repair retains the native statistics failure without altering user data",
  institutionStatistics?.predecessor === "docs/evidence/sidera-agent-institution-auth-resume-reference-acceptance-2026-10-14.json"
    && fs.existsSync(path.join(root, institutionStatistics.predecessor))
    && createHash("sha256").update(fs.readFileSync(path.join(root, institutionStatistics.predecessor))).digest("hex") === institutionStatistics.predecessorSha256
    && readEvidenceJson("sidera-agent-institution-auth-resume-reference-acceptance-2026-10-14.json")?.status?.answerStatistics === "FAIL_BOUNDED"
    && institutionStatistics.boundaries?.modelCalls === 0 && institutionStatistics.boundaries.institutionNetworkCalls === 0
    && ["formalLibraryOrV20Changed", "loginOrCacheCleared", "automaticResend", "desktopRestarted", "productionBuilt",
      "gpuMeasured", "schemaOrDependenciesChanged", "committedPushedPackaged", "stage8OrM4CompletionClaim"]
      .every((flag) => institutionStatistics.boundaries[flag] === false),
  "native failure is retained, source-only implementation does not claim a corrected live answer");
for (const name of ["PROJECT.md", "ROADMAP.md", "STATUS.md"]) {
  requireText(name, "sidera-agent-institution-statistics-semantics-repair-2026-10-14.json", "statistics source fix, pending Rust approval and native gates linked");
}
addCheck("cross-turn read repair retains exact source succession and original native failure",
  institutionReadRecovery?.sourceRevisions?.length === institutionReadRecoveryRevisionPredecessors.size
    && new Set(institutionReadRecovery.sourceRevisions.map((item) => item.path)).size === institutionReadRecoveryRevisionPredecessors.size
    && institutionReadRecovery.sourceRevisions.every((revision) => institutionReadRecoveryRevisionPredecessors.get(revision.path) === revision.predecessor
      && currentOrInstitutionReadRecoveryFingerprint({ path: revision.path, sha256: revision.previousSha256 }, revision.currentSha256))
    && institutionReadRecovery.originalNativeFailure?.status === "FAIL_BOUNDED"
    && fs.existsSync(path.join(root, institutionReadRecovery.originalNativeFailure.path))
    && createHash("sha256").update(fs.readFileSync(path.join(root, institutionReadRecovery.originalNativeFailure.path))).digest("hex")
      === institutionReadRecovery.originalNativeFailure.sha256,
  "seven exact revisions supersede only their recorded predecessors, not the actual failed native turn");
addCheck("cross-turn read repair covers every changed source and the new behavioral extension check",
  Object.keys(institutionReadRecovery?.sourceFingerprints ?? {}).length === institutionReadRecoveryRevisionPredecessors.size + 1
    && [...institutionReadRecoveryRevisionPredecessors.keys(), "scripts/sidera_institution_read_recovery_audit.mjs"]
      .every((file) => {
        if (!fs.existsSync(path.join(root, file))) return false;
        const current = historicalSourceHash(file);
        return current === institutionReadRecovery.sourceFingerprints[file]
          || currentOrInstitutionReadVerificationFingerprint({ path: file, sha256: institutionReadRecovery.sourceFingerprints[file] }, current);
      })
    && institutionReadRecovery.automated?.extensionBehavior?.status === "PASS"
    && institutionReadRecovery.automated.extensionBehavior.checks === 6
    && institutionReadRecovery.automated.onlineBehavior?.status === "PASS"
    && institutionReadRecovery.automated.onlineBehavior.checks === 14,
  "real shipped TypeScript handlers execute with controlled replies; Rust and native gates are not inferred");
addCheck("cross-turn read repair preserves history identity, isolation and explicit execution boundaries",
  institutionReadRecovery?.implementation?.newCountQuotas === false
    && institutionReadRecovery.implementation.exactOwnedPreviousSearchOnly === true
    && institutionReadRecovery.implementation.previousSearchIsFresh === false
    && institutionReadRecovery.implementation.evidenceDigestOrSchemaChanged === false
    && institutionReadRecovery.implementation.securityIntegrityCancellationStillFatal === true
    && ["NOT_RUN_PENDING_AUTHORIZATION", "PASS"].includes(institutionReadRecovery.automated?.rustCore?.status)
    && ["NOT_RUN_PENDING_AUTHORIZATION", "PASS"].includes(institutionReadRecovery.automated?.productionBridge?.status)
    && institutionReadRecovery.native?.developmentUpdate === "NOT_RUN"
    && ["mixedPreviousRead", "stopResend", "targetedAnswerQuality", "performance"]
      .every((gate) => institutionReadRecovery.native[gate] === "UNVERIFIED")
    && institutionReadRecovery.boundaries?.modelCalls === 0 && institutionReadRecovery.boundaries.institutionNetworkCalls === 0
    && ["automaticQuestionResend", "downloadsOrImports", "formalLibraryV20OrSchemaChanged", "loginOrCacheCleared",
      "desktopRestarted", "commitPushOrPackage", "stage8OrM4Complete"].every((flag) => institutionReadRecovery.boundaries[flag] === false),
  "source correction adds no usage quota and does not claim a paid retry, updated desktop or completed milestone");
for (const name of ["PROJECT.md", "ROADMAP.md", "STATUS.md"]) {
  requireText(name, "sidera-agent-institution-cross-turn-read-recovery-repair-2026-10-14.json",
    "cross-turn read correction and separately pending Rust and native validation linked");
}
function institutionReadVerificationLogsMatch(test) {
  return test?.logs?.length === 2 && test.logs.every((log) => fs.existsSync(path.join(root, log.path))
    && fs.statSync(path.join(root, log.path)).size === log.bytes
    && createHash("sha256").update(fs.readFileSync(path.join(root, log.path))).digest("hex") === log.sha256);
}
addCheck("cross-turn local verification allows only the recorded test and documentation succession",
  institutionReadVerification?.sourceRevisions?.length === institutionReadVerificationRevisionPaths.size
    && new Set(institutionReadVerification.sourceRevisions.map((item) => item.path)).size === institutionReadVerificationRevisionPaths.size
    && institutionReadVerification.sourceRevisions.every((revision) =>
      currentOrInstitutionReadVerificationFingerprint({ path: revision.path, sha256: revision.previousSha256 }, revision.currentSha256))
    && Object.keys(institutionReadVerification.sourceFingerprints ?? {}).length === 8
    && Object.entries(institutionReadVerification.sourceFingerprints).every(([file, hash]) => {
      if (!fs.existsSync(path.join(root, file))) return false;
      const current = historicalSourceHash(file);
      return current === hash || currentOrInstitutionReadDevelopmentFingerprint({ path: file, sha256: hash }, current);
    })
    && institutionReadVerification.productionSourceChangesThisTurn?.length === 0,
  "the original repair checkpoint is immutable; runtime sources are unchanged by the new test correction");
addCheck("cross-turn core and production bridge execute real local tests with preserved guarded logs",
  [["rustCore", 25], ["productionBridge", 59]].every(([key, count]) => {
    const test = institutionReadVerification?.automated?.[key];
    return test?.status === "PASS" && test.testsPassed === count && test.testsFailed === 0 && test.exitCode === 0
      && test.offline === true && test.jobs === 1 && test.testThreads === 1 && test.noTauri === true
      && test.stoppedForMemory === false && test.lowestAvailableGiB >= 2 && institutionReadVerificationLogsMatch(test)
      && test.logs.some((log) => fs.readFileSync(path.join(root, log.path), "utf8")
        .includes(`test result: ok. ${count} passed; 0 failed;`));
  }),
  "25 core and 59 controlled production bridge/conversation/lifecycle tests, not a Tauri or provider execution");
addCheck("cross-turn bridge retains the initial failure and does not claim native process renewal",
  institutionReadVerification?.automated?.productionBridge?.firstAttempt?.status === "FAIL"
    && institutionReadVerification.automated.productionBridge.firstAttempt.testsPassed === 58
    && institutionReadVerification.automated.productionBridge.firstAttempt.testsFailed === 1
    && institutionReadVerification.automated.productionBridge.firstAttempt.exitCode === 101
    && institutionReadVerificationLogsMatch(institutionReadVerification.automated.productionBridge.firstAttempt)
    && institutionReadVerification.automated.productionBridge.firstAttempt.logs.some((log) =>
      fs.readFileSync(path.join(root, log.path), "utf8").includes("test result: FAILED. 58 passed; 1 failed;"))
    && institutionReadVerification.testCorrection?.classification === "NEW_TEST_EXPECTATION_DRIFT"
    && institutionReadVerification.testCorrection.productionRuntimeChanged === false
    && institutionReadVerification.testCorrection.directReuseRejected === true
    && institutionReadVerification.testCorrection.modelsExplicitSessionRenewalOnly === true
    && institutionReadVerification.testCorrection.actualPiProcessReplacementExercised === false,
  "the stopped process stays fenced; an echo-harness renewal gate is not real Pi replacement or native resend acceptance");
addCheck("cross-turn application and shipped extension TypeScript checks actually complete",
  ["typescriptApp", "typescriptExtension"].every((key) => {
    const test = institutionReadVerification?.automated?.[key];
    return test?.status === "PASS" && test.exitCode === 0 && test.stoppedForMemory === false
      && test.lowestAvailableGiB >= 2 && institutionReadVerificationLogsMatch(test)
      && test.logs.every((log) => log.bytes === 0);
  }),
  "both compiler processes complete without diagnostics; the earlier 1.89 GiB stop remains historical");
addCheck("cross-turn final source retains extension, statistics, online and lifecycle behavior regressions",
  [["extensionBehavior", 6], ["statisticsRegression", 6], ["onlineBehavior", 14], ["evidenceLifecycle", 9]]
    .every(([key, count]) => institutionReadVerification?.automated?.[key]?.status === "PASS"
      && institutionReadVerification.automated[key].checks === count),
  "real shipped handlers and frontend functions are exercised with controlled replies and clocks, without network or models");
addCheck("cross-turn verification retains the original low-memory stop, native failure and old desktop",
  institutionReadRecovery?.automated?.typescriptApp?.status === "STOPPED_LOW_MEMORY"
    && institutionReadRecovery.automated.typescriptApp.lowestAvailableGiB === 1.89
    && institutionReadRecovery.originalNativeFailure?.status === "FAIL_BOUNDED"
    && [institutionReadVerification?.runtimeBaseline?.guard, institutionReadVerification?.runtimeBaseline?.desktop,
      institutionReadVerification?.retainedHistory?.nativeFailure].every((item) => {
        if (!item?.path || !fs.existsSync(path.join(root, item.path))) return false;
        const current = historicalSourceHash(item.path);
        return current === item.sha256 || institutionReadDevelopmentSupersedesDesktop(item, current);
      })
    && institutionReadVerification.runtimeBaseline.desktop.unchanged === true
    && institutionReadVerification.retainedHistory.nativeFailure.sha256 === institutionReadRecovery.originalNativeFailure.sha256,
  "new local execution does not erase a prior resource stop or turn an older executable into an updated native build");
addCheck("cross-turn local verification preserves the separate desktop, native and user-data gates",
  institutionReadVerification?.native?.developmentBuild === "NOT_RUN"
    && institutionReadVerification.native.developmentRestart === "NOT_RUN"
    && ["desktopRuntimeTypecheck", "mixedPreviousRead", "stopResend", "realPiChildReplacement", "targetedAnswerQuality", "performance"]
      .every((key) => institutionReadVerification.native[key] === "UNVERIFIED")
    && institutionReadVerification.native.visual === "DEFERRED_NOT_ACCEPTED"
    && institutionReadVerification.boundaries?.modelCalls === 0 && institutionReadVerification.boundaries.institutionNetworkCalls === 0
    && ["automaticQuestionResend", "downloadsOrImports", "formalLibraryV20OrSchemaChanged", "loginOrCacheCleared",
      "desktopBuiltOrRestarted", "dependencyVersionsChanged", "userPdfProcessed", "cssChanged", "unrelatedProcessesTerminated",
      "guardThresholdsChanged", "commitPushOrPackage", "stage8OrM4Complete"]
      .every((key) => institutionReadVerification.boundaries[key] === false),
  "only approved local checks run, not a desktop update, provider question, login change, visual acceptance or milestone completion");
for (const name of ["PROJECT.md", "ROADMAP.md", "STATUS.md"]) {
  requireText(name, "sidera-agent-institution-cross-turn-read-recovery-local-verification-2026-10-14.json",
    "actual local verification, retained failed attempt and separately pending desktop/native gates linked");
}
addCheck("cross-turn desktop update retains guarded offline single-job build logs",
  institutionReadDevelopment?.build?.result === "PASS" && institutionReadDevelopment.build.exitCode === 0
    && institutionReadDevelopment.build.offline === true && institutionReadDevelopment.build.jobs === 1
    && institutionReadDevelopment.build.startAvailableMemoryGiB >= 6
    && institutionReadDevelopment.build.lowestAvailableMemoryGiB >= 2
    && institutionReadDevelopment.build.stoppedForMemory === false
    && institutionReadVerificationLogsMatch(institutionReadDevelopment.build)
    && institutionReadDevelopment.build.logs.some((log) => fs.readFileSync(path.join(root, log.path), "utf8")
      .includes("profile [unoptimized + debuginfo]")),
  "actual desktop target compiles the Tauri adapter; prior core/bridge checks are not substituted for the build");
addCheck("cross-turn desktop update has one responsive window, original frontend and isolated-library launch",
  institutionReadDevelopment?.startup?.result === "PASS_BOUNDED"
    && institutionReadDevelopment.startup.identityVerified === true
    && institutionReadDevelopment.startup.appProcessCount === 1 && institutionReadDevelopment.startup.compilerProcessCount === 0
    && institutionReadDevelopment.startup.responding === true && institutionReadDevelopment.startup.mainWindowHandle > 0
    && institutionReadDevelopment.startup.httpChecks?.length === 5
    && institutionReadDevelopment.startup.httpChecks.every((item) => item.status === 200)
    && institutionReadDevelopment.startup.isolatedMarkerVerified === true
    && institutionReadDevelopment.startup.frontendRestarted === false
    && institutionReadDevelopment.startup.freshProcessOverrideAbsent === true
    && institutionReadDevelopment.startup.userEnvironmentUnchanged === true
    && institutionReadDevelopment.startup.machineEnvironmentUnchanged === true
    && institutionReadDevelopment.startup.launchProcessEnvironmentRestored === false
    && institutionReadDevelopment.startup.environmentOutcome === "NO_PERSISTENT_CHANGE_EPHEMERAL_EMPTY_VALUE"
    && institutionReadDevelopment.startup.logs?.length === 2
    && institutionReadDevelopment.startup.logs.every((log) => log.bytesAtCheck === 0 && log.panicOrFatalObserved === false),
  "the ephemeral shell restored an absent variable as empty, then exited; fresh shell and persistent settings remain unchanged, without another restart");
addCheck("cross-turn desktop update supersedes only the exact binary and documentation audit source",
  institutionReadDevelopmentCheckpointMatches()
    && Object.keys(institutionReadDevelopment?.builtSourceFingerprints ?? {}).length === 8
    && Object.entries(institutionReadDevelopment.builtSourceFingerprints).every(([file, hash]) =>
      institutionReadVerification?.sourceFingerprints?.[file] === hash)
    && Object.entries(institutionReadDevelopment.sourceFingerprints ?? {}).length === 8
    && Object.entries(institutionReadDevelopment.sourceFingerprints).every(([file, hash]) =>
      fs.existsSync(path.join(root, file)) && (() => {
        const current = historicalSourceHash(file);
        return current === hash || backgroundConversationSupersedes({ path: file, sha256: hash }, current,
          previous => previous === hash);
      })())
    && institutionReadDevelopment.sourceRevision?.path === "scripts/project_documentation_audit.mjs"
    && currentOrInstitutionReadDevelopmentFingerprint({ path: institutionReadDevelopment.sourceRevision.path,
      sha256: institutionReadDevelopment.sourceRevision.previousSha256 }, institutionReadDevelopment.sourceRevision.currentSha256)
    && institutionReadDevelopment.boundaries?.runtimeSourceChanged === false
    && institutionReadDevelopmentSupersedesDesktop(institutionReadVerification.runtimeBaseline.desktop,
      createHash("sha256").update(fs.readFileSync(path.join(root, institutionReadVerification.runtimeBaseline.desktop.path))).digest("hex")),
  "immutable local verification fingerprints remain the compiled checkpoint; only the audit records this exact later successor");
addCheck("cross-turn desktop update retains resource preflight and separately pending native acceptance",
  institutionReadDevelopment?.previousCheckpoints?.every((item) => fs.existsSync(path.join(root, item.path))
    && createHash("sha256").update(fs.readFileSync(path.join(root, item.path))).digest("hex") === item.sha256)
    && institutionReadDevelopment?.retainedResourcePreflight?.availableGiB === 5.64
    && institutionReadDevelopment.retainedResourcePreflight.buildStarted === false
    && institutionReadDevelopment.native?.desktopRuntimeTypecheck === "PASS"
    && ["mixedPreviousRead", "stopResend", "targetedAnswerQuality", "effectiveAuthenticationAfterRestart", "performance"]
      .every((key) => institutionReadDevelopment.native[key] === "UNVERIFIED")
    && institutionReadDevelopment.boundaries?.modelRequestsInitiatedByAssistant === 0
    && institutionReadDevelopment.boundaries.institutionRequestsInitiatedByAssistant === 0
    && ["guardThresholdsChanged", "unrelatedProcessTerminated", "automaticRetry", "loginOrCacheCleared", "userPdfProcessed",
      "downloadsOrImports", "formalLibraryV20OrSchemaChanged", "dependencyVersionsChanged", "historicalEvidenceRewritten",
      "productionPackageBuilt", "committedOrPushed", "stage8OrM4Complete"]
      .every((key) => institutionReadDevelopment.boundaries[key] === false),
  "build/startup does not imply a paid native question, stop/resend, authentication, quality or performance acceptance");
for (const name of ["PROJECT.md", "ROADMAP.md", "STATUS.md"]) {
  requireText(name, "sidera-agent-institution-cross-turn-read-recovery-development-update-2026-10-14.json",
    "authorized desktop update, resource history and pending native mixed-read/stop-resend acceptance linked");
}
addCheck("auth handoff core and production bridge tests retain actual local execution logs",
  [["institutionCore", 17], ["productionBridge", 54]].every(([key, count]) => {
    const test = institutionAuthHandoff?.automated?.[key];
    return test?.result === "PASS" && test.testsPassed === count && test.exitCode === 0
      && test.offline === true && test.jobs === 1 && test.testThreads === 1 && test.tauriTestHost === false
      && test.stoppedForMemory === false && test.lowestAvailableGiB >= 2 && test.logs?.length === 2
      && test.logs.every((log) => fs.existsSync(path.join(root, log.path))
        && createHash("sha256").update(fs.readFileSync(path.join(root, log.path))).digest("hex") === log.sha256)
      && test.logs.some((log) => fs.readFileSync(path.join(root, log.path), "utf8")
        .includes(`test result: ok. ${count} passed; 0 failed;`));
  }) && institutionAuthHandoff.automated.frontendFirstRun?.finalSourceRecheck === "PASS"
    && institutionAuthHandoff.automated.typescript?.result === "PASS",
  "production handlers and controlled JSONL/clock tests pass without Tauri or a real model; final frontend source is rechecked");
addCheck("auth handoff verification preserves the low-memory stop and native acceptance boundary",
  institutionAuthHandoff?.resourceObservation?.availableGiB === 0.95
    && institutionAuthHandoff.resourceObservation.cargoRustcProcessCount === 0
    && institutionAuthHandoff.resourceObservation.automaticRetry === false
    && institutionAuthHandoff.verificationRetry?.userAuthorization === "释放内存后再尝试一次"
    && institutionAuthHandoff.verificationRetry.automaticRetry === false
    && institutionAuthHandoff.verificationRetry.unrelatedProcessesTerminated === false
    && institutionAuthHandoff.verificationRetry.minimumAvailableGiB >= 2
    && institutionAuthHandoff.implementation.newSearchOrPaperCountQuota === false
    && institutionAuthHandoff.implementation.manualAuthenticationDeadlineAdded === false
    && ["authenticationResume", "freshSearch", "answerTurnAttribution", "cancelRecovery", "answerQuality", "performance"]
      .every((gate) => institutionAuthHandoff.native[gate] === "UNVERIFIED")
    && institutionAuthHandoff.native.developmentBuildUpdated === "NOT_EXECUTED"
    && institutionAuthHandoff.native.developmentRestart === "NOT_EXECUTED"
    && institutionAuthHandoff.automated.desktopRuntimeTypeCheck === "UNVERIFIED"
    && institutionAuthHandoff.boundaries.modelsCalled === 0
    && institutionAuthHandoff.boundaries.institutionNetworkRequests === 0
    && ["credentialsReadStoredOrPrinted", "loginOrCacheCleared", "questionsAutomaticallyResent",
      "formalLibraryV20OrSchemaChanged", "commitPushOrPackage"]
      .every((flag) => institutionAuthHandoff.boundaries[flag] === false),
  "resource release authorizes one local retry, not desktop update, authentication automation, fresh search or stage completion");
for (const name of ["PROJECT.md", "ROADMAP.md", "STATUS.md"]) {
  requireText(name, "sidera-agent-institution-auth-handoff-turn-attribution-repair-2026-10-13.json",
    "owned authentication handoff, turn attribution and separately pending native acceptance linked");
}
const toolFramePredecessor = "docs/evidence/sidera-reader-workspace-continuity-2026-10-11.json";
const toolFrameRevisionPaths = new Set(["src/components/agentResearchWorkspace.css", "scripts/project_documentation_audit.mjs"]);
function currentOrToolFrameFingerprint(fingerprint, predecessor) {
  const file = path.join(root, fingerprint.path);
  if (!fs.existsSync(file)) return false;
  const current = createHash("sha256").update(fs.readFileSync(file)).digest("hex");
  if (current === fingerprint.sha256 || currentOrInstitutionFingerprint(fingerprint, predecessor)) return true;
  return predecessor === toolFramePredecessor && toolFrameRevisionPaths.has(fingerprint.path)
    && toolFrameRepair?.status?.automaticTechnical === "PASS"
    && readerContinuity?.sourceFingerprints?.some((item) => item.path === fingerprint.path && item.sha256 === fingerprint.sha256)
    && toolFrameRepair.sourceRevisions?.some((revision) => revision.predecessor === predecessor
      && revision.path === fingerprint.path && revision.previousSha256 === fingerprint.sha256
      && toolFrameRepair.sourceFingerprints?.some((item) => item.path === fingerprint.path && item.sha256 === revision.currentSha256
        && currentOrInstitutionFingerprint(item, "docs/evidence/sidera-agent-tool-frame-seam-2026-10-12.json")));
}
const continuityFingerprintPaths = ["src/App.tsx", "src/lib/agentResearchWorkspace.ts",
  "src/components/AgentResearchTools.tsx", "src/components/AgentResearchReader.tsx",
  "src/components/DocumentReaderShell.tsx", "src/components/DocumentReaderShell.css",
  "src/components/useDocumentNativeTextPreparation.ts", "src/components/AgentDualBackgroundPage.tsx",
  "src/components/agentResearchWorkspace.css", "src/lib/documentViewportContinuity.ts",
  "src/lib/conversationViewportContinuity.ts", "src/components/useConversationViewportContinuity.ts",
  "scripts/sidera_frontend_continuity_fixture.mjs", "scripts/sidera_reader_workspace_continuity_audit.mjs",
  "scripts/sidera_agent_citation_navigation_audit.mjs", "scripts/sidera_agent_reading_actions_r2_audit.mjs",
  "scripts/sidera_document_citation_geometry_audit.mjs", "scripts/sidera_document_citation_region_audit.mjs",
  "scripts/sidera_agent_research_workspace_audit.mjs", "scripts/sidera_agent_explore_history_audit.mjs",
  "scripts/project_documentation_audit.mjs"];
const continuityRevisionPaths = new Set(continuityFingerprintPaths);
const continuityPredecessors = new Map([
  ["docs/evidence/sidera-agent-existing-pdf-reading-2026-10-07.json", existingPdfReading],
  ["docs/evidence/sidera-agent-citation-navigation-continuity-2026-10-10.json", citationNavigation],
  ["docs/evidence/sidera-document-citation-region-repair-2026-10-10.json", citationRegion],
  ["docs/evidence/sidera-document-position-context-2026-10-11.json", positionContext],
]);
function currentOrContinuityFingerprint(fingerprint, predecessor) {
  const file = path.join(root, fingerprint.path);
  if (!fs.existsSync(file)) return false;
  const current = createHash("sha256").update(fs.readFileSync(file)).digest("hex");
  if (current === fingerprint.sha256 || currentOrToolFrameFingerprint(fingerprint, predecessor)) return true;
  return continuityRevisionPaths.has(fingerprint.path)
    && readerContinuity?.status?.targetedAutomaticTechnical === "PASS"
    && continuityPredecessors.get(predecessor)?.sourceFingerprints?.some((item) =>
      item.path === fingerprint.path && item.sha256 === fingerprint.sha256)
    && readerContinuity.sourceRevisions?.some((revision) => revision.predecessor === predecessor
      && revision.path === fingerprint.path && revision.previousSha256 === fingerprint.sha256
      && readerContinuity.sourceFingerprints?.some((item) => item.path === fingerprint.path && item.sha256 === revision.currentSha256
        && currentOrToolFrameFingerprint(item, toolFramePredecessor)));
}
const positionRevisionPaths = new Set(["src-tauri/core/src/document_agent.rs", "src-tauri/src/sidera_rag.rs",
  "src-tauri/src/sidera_pi_runtime.rs", "src-tauri/resources/sidera_pi_paper_tools.ts",
  "src-tauri/conversation-store-test-harness/src/bridge_tests.rs",
  "scripts/project_documentation_audit.mjs"]);
function currentOrPositionFingerprint(fingerprint, predecessor) {
  const file = path.join(root, fingerprint.path);
  if (!fs.existsSync(file)) return false;
  const current = createHash("sha256").update(fs.readFileSync(file)).digest("hex");
  if (currentOrContinuityFingerprint(fingerprint, predecessor)) return true;
  return positionRevisionPaths.has(fingerprint.path) && positionContext?.status?.automaticTechnical === "PASS"
    && positionContext.sourceRevisions?.some((revision) => revision.predecessor === predecessor
      && revision.path === fingerprint.path && revision.previousSha256 === fingerprint.sha256
      && positionContext.sourceFingerprints?.some((item) => item.path === fingerprint.path && item.sha256 === revision.currentSha256)
      && currentOrContinuityFingerprint({ path: fingerprint.path, sha256: revision.currentSha256 },
        "docs/evidence/sidera-document-position-context-2026-10-11.json"));
}
const regionRevisionPaths = new Set(["src/App.tsx", "src/lib/agentResearchWorkspace.ts", "src/components/AgentResearchTools.tsx",
  "src/components/AgentResearchReader.tsx", "src/components/DocumentReaderShell.tsx", "src/lib/documentEvidenceNavigation.ts",
  "src-tauri/core/src/document_agent.rs", "scripts/sidera_document_citation_geometry_audit.mjs",
  "scripts/sidera_agent_citation_navigation_audit.mjs", "scripts/sidera_agent_reading_actions_r2_audit.mjs",
  "scripts/project_documentation_audit.mjs"]);
function historicalOrRegionFingerprint(fingerprint, predecessor) {
  const file = path.join(root, fingerprint.path);
  if (!fs.existsSync(file)) return false;
  const current = createHash("sha256").update(fs.readFileSync(file)).digest("hex");
  if (currentOrPositionFingerprint(fingerprint, predecessor)) return true;
  return regionRevisionPaths.has(fingerprint.path) && citationRegion?.status?.automaticTechnical === "PASS"
    && citationRegion.sourceRevisions?.some((revision) => revision.predecessor === predecessor
      && revision.path === fingerprint.path && revision.previousSha256 === fingerprint.sha256
      && citationRegion.sourceFingerprints?.some((item) => item.path === fingerprint.path && item.sha256 === revision.currentSha256)
      && currentOrPositionFingerprint({ path: fingerprint.path, sha256: revision.currentSha256 },
        "docs/evidence/sidera-document-citation-region-repair-2026-10-10.json"));
}
const spacingRevisionPaths = new Set(["src/lib/documentEvidenceNavigation.ts", "scripts/sidera_guarded_cargo.ps1",
  "scripts/project_documentation_audit.mjs"]);
function historicalOrSpacingFingerprint(fingerprint, predecessor) {
  const file = path.join(root, fingerprint.path);
  if (!fs.existsSync(file)) return false;
  const current = createHash("sha256").update(fs.readFileSync(file)).digest("hex");
  if (current === fingerprint.sha256) return true;
  if (backgroundConversationSupersedes(fingerprint, current, previous => previous === fingerprint.sha256)) return true;
  return historicalOrRegionFingerprint(fingerprint, predecessor)
    || spacingRevisionPaths.has(fingerprint.path) && citationSpacing?.status?.automaticTechnical === "PASS"
    && citationSpacing.sourceRevisions?.some((revision) => revision.predecessor === predecessor
      && revision.path === fingerprint.path && revision.previousSha256 === fingerprint.sha256
      && citationSpacing.sourceFingerprints?.some((item) => item.path === fingerprint.path && item.sha256 === revision.currentSha256)
      && historicalOrRegionFingerprint({ path: fingerprint.path, sha256: revision.currentSha256 },
        "docs/evidence/sidera-document-citation-spacing-repair-2026-10-10.json"));
}
// Earlier evidence remains immutable. A changed source is current only when
// this later delivery records both the exact predecessor and current hash.
const citationRevisionPaths = new Set(["src/components/AgentResearchReader.tsx", "src/components/DocumentReaderShell.tsx",
  "src/lib/documentPdfJsAdapter.ts", "scripts/sidera_agent_reading_actions_r2_audit.mjs", "scripts/sidera_document_agent_r2_audit.mjs"]);
function historicalOrCitationFingerprint(fingerprint, predecessor) {
  const file = path.join(root, fingerprint.path);
  if (!fs.existsSync(file)) return false;
  const current = createHash("sha256").update(fs.readFileSync(file)).digest("hex");
  if (current === fingerprint.sha256) return true;
  return historicalOrSpacingFingerprint(fingerprint, predecessor)
    || citationRevisionPaths.has(fingerprint.path) && citationNavigation?.status?.automaticTechnical === "PASS"
    && citationNavigation.sourceRevisions?.some((revision) => revision.predecessor === predecessor
      && revision.path === fingerprint.path && revision.previousSha256 === fingerprint.sha256
      && citationNavigation.sourceFingerprints?.some((item) => item.path === fingerprint.path && item.sha256 === revision.currentSha256)
      && historicalOrSpacingFingerprint({ path: fingerprint.path, sha256: revision.currentSha256 },
        "docs/evidence/sidera-agent-citation-navigation-continuity-2026-10-10.json"));
}
addCheck("existing PDF reading source fingerprints are unchanged or explicitly superseded by citation delivery",
  existingPdfReading?.sourceFingerprints?.length === 14
    && existingPdfReading.sourceFingerprints.every((fingerprint) => historicalOrCitationFingerprint(fingerprint,
      "docs/evidence/sidera-agent-existing-pdf-reading-2026-10-07.json")),
  "historical hashes retained; only exact recorded front-end revisions may supersede them");
for (const name of ["PROJECT.md", "ROADMAP.md", "STATUS.md"]) {
  requireText(name, "sidera-agent-existing-pdf-reading-2026-10-07.json", "existing version Agent recovery and pending native acceptance linked");
}

const documentReadingRepair = readEvidenceJson("sidera-document-reading-budget-repair-2026-10-09.json");
addCheck("document summary native failure retained with the verified eight-plus-one cause",
  documentReadingRepair?.observedFailure?.status === "FAIL_RETAINED"
    && documentReadingRepair.observedFailure.firstReadSegments === 8
    && documentReadingRepair.observedFailure.firstReadTextCharacters === 509
    && documentReadingRepair.observedFailure.nextReadNewSegments === 1
    && documentReadingRepair.observedFailure.questionAutomaticallyResent === false,
  "fixed drawing-span quota was a local document policy failure, not a model connectivity failure");
addCheck("document repair removes fixed count quotas without removing evidence and resource safety",
  documentReadingRepair?.implementation?.fixedDocumentSegmentReadCitationQuotas === null
    && documentReadingRepair.implementation.fixedDocumentToolCallQuotas === null
    && documentReadingRepair.implementation.uniqueTextBytes === 32768
    && documentReadingRepair.implementation.timeoutMs.turn === 180000
    && documentReadingRepair.implementation.paperHotspotBudgetsChanged === false
    && documentReadingRepair.implementation.identityScopeAndUntrustedDataGatesRetained === true,
  "continuous canonical passages, partial read results and explicit page coverage");
addCheck("document core and production JSONL bridge passed while native answer remains unverified",
  documentReadingRepair?.status?.coreBehavior === "PASS"
    && documentReadingRepair.status.productionRustBridge === "PASS"
    && documentReadingRepair.tests.some((test) => test.checks === 7 && test.status === "PASS")
    && documentReadingRepair.tests.some((test) => test.checks === 42 && test.status === "PASS")
    && ["nativeSummary", "exactCitation", "nativeStopAndResume", "answerQuality", "performance"]
      .every((gate) => documentReadingRepair.status[gate] === "UNVERIFIED")
    && documentReadingRepair.status.developmentUpdate === "NOT_RUN",
  "no test success implies the running old Rust binary was updated or a real model answer passed");
addCheck("document bridge resource stop preserved and retry explicitly authorized",
  documentReadingRepair?.compilation?.firstBridgeAttempt?.resourceStopped === true
    && documentReadingRepair.compilation.firstBridgeAttempt.lowestAvailableGiB < 2
    && documentReadingRepair.compilation.bridge.explicitUserRetryApproval === true
    && documentReadingRepair.compilation.bridge.jobs === 1
    && documentReadingRepair.compilation.bridge.offline === true
    && documentReadingRepair.compilation.bridge.resourceStopped === false
    && documentReadingRepair.compilation.bridge.exitCode === 0
    && documentReadingRepair.compilation.automaticResourceRetry === false,
  "user approved retry only after releasing memory; protection thresholds unchanged");
addCheck("document repair source fingerprints are unchanged or explicitly superseded by citation delivery",
  documentReadingRepair?.sourceFingerprints?.length === 10
    && documentReadingRepair.sourceFingerprints.every((fingerprint) => historicalOrCitationFingerprint(fingerprint,
      "docs/evidence/sidera-document-reading-budget-repair-2026-10-09.json")),
  "historical Rust repair is retained; later UI audit and local-test guard changes require exact predecessor hashes");
addCheck("document repair preserves formal data, user files and unpaid-model boundaries",
  documentReadingRepair?.boundaries?.modelCalls === 0
    && ["gpuMeasured", "userPdfParsed", "downloadsOrPdfAssociation", "ocrOrVectorIndex", "formalLibraryOrV20Changed",
      "databaseSchemaOrDependenciesChanged", "loginCacheOrHistoryCleared", "artOrProductizationChanged",
      "productionBuild", "developmentRestarted", "committedPushedPackaged", "stage8OrM4CompletionClaim"]
      .every((flag) => documentReadingRepair.boundaries[flag] === false),
  "actual production functions tested on disposable fixtures, not on the user's PDF or formal library");
for (const name of ["PROJECT.md", "ROADMAP.md", "STATUS.md"]) {
  requireText(name, "sidera-document-reading-budget-repair-2026-10-09.json", "document count-limit repair and pending native gates linked");
}

const documentReadingUpdate = readEvidenceJson("sidera-document-reading-development-update-2026-10-09.json");
addCheck("citation navigation executes behavior checks while keeping native continuity and performance pending",
  citationNavigation?.status?.automaticTechnical === "PASS"
    && citationNavigation.status.nativeContinuity === "UNVERIFIED"
    && citationNavigation.status.performance === "UNVERIFIED"
    && citationNavigation.tests?.some((test) => test.script === "scripts/sidera_agent_citation_navigation_audit.mjs"
      && test.status === "PASS" && test.checks === 19)
    && citationNavigation.observed.userFeedbackStatus === "PASS_USER_REPORTED_BOUNDED",
  "component/hooks/lifecycle execution is not a native pixel or latency measurement");
addCheck("citation navigation separates document lifetime, overlay paint and exact request consumption",
  citationNavigation?.implementation?.readerKeyIncludesNavigationNonce === false
    && citationNavigation.implementation.sameVersionRetainsView === true
    && citationNavigation.implementation.highlightUpdatesRepaintPdf === false
    && citationNavigation.implementation.waitsForTargetPaint === true
    && citationNavigation.implementation.consumeAfterSuccessfulPosition === true
    && citationNavigation.implementation.latestRequestWins === true
    && citationNavigation.implementation.newBusinessQuotas === false,
  "exact identity/text/anchor validation is retained without new usage restrictions");
addCheck("citation current-source coverage and historical predecessor hashes are explicit",
  citationNavigation?.sourceFingerprints?.length === 12
    && new Set(citationNavigation.sourceFingerprints.map((item) => item.path)).size === 12
    && citationNavigation.sourceFingerprints.every((item) => historicalOrSpacingFingerprint(item,
      "docs/evidence/sidera-agent-citation-navigation-continuity-2026-10-10.json"))
    && citationNavigation.sourceRevisions.length === 5
    && citationNavigation.history.every((file) => fs.existsSync(path.join(root, file))),
  "old evidence is not rewritten to pretend it described the current source");
addCheck("citation update preserves the existing PDF and scope without build, model, data or art expansion",
  citationNavigation?.boundaries?.modelCalls === 0
    && ["userPdfParsed", "downloadsOrPdfAssociation", "ocrOrVectorIndex", "formalLibraryOrV20Changed",
      "databaseSchemaOrDependenciesChanged", "loginCacheOrHistoryCleared", "artOrProductizationChanged",
      "rustCompiled", "productionBuild", "developmentRestarted", "gpuMeasured", "committedPushedPackaged",
      "stage8OrM4CompletionClaim"].every((flag) => citationNavigation.boundaries[flag] === false),
  "local HTTP and offline synthetic fixture checks do not imply native acceptance");
for (const name of ["PROJECT.md", "ROADMAP.md", "STATUS.md"]) {
  requireText(name, "sidera-agent-citation-navigation-continuity-2026-10-10.json", "citation continuity repair and pending native check linked");
}
addCheck("citation spacing native failure and the actual seven-anchor replay are separately retained",
  citationSpacing?.observedFailure?.status === "FAIL_RETAINED"
    && citationSpacing.observedFailure.nativeReferences === 7
    && citationSpacing.observedFailure.nativeFailures === 5
    && citationSpacing.observedFailure.zeroHeightSpans === 138
    && citationSpacing.observedFailure.invalidRealGlyphSpans === 0
    && citationSpacing.replay?.status === "PASS_BOUNDED"
    && citationSpacing.replay.references?.length === 7
    && citationSpacing.replay.references.every((item) => item.status === "PASS" && item.identityAndQuoteUnchanged === true)
    && citationSpacing.replay.databaseHashesUnchanged === true && citationSpacing.replay.readOnly === true,
  "read-only validation of saved anchors is not native highlighting or a new model answer");
addCheck("citation geometry repairs only verified zero-area whitespace and preserves the evidence contract",
  citationSpacing?.implementation?.exactStoredGeometryRequiredForLegacyRepair === true
    && citationSpacing.implementation.completeQuoteAndUtf16OffsetsRetained === true
    && citationSpacing.implementation.anchorIdAndHashRetained === true
    && citationSpacing.implementation.invalidRealTextGeometryStillRejected === true
    && citationSpacing.implementation.normalizedBoundsRelaxed === false
    && citationSpacing.implementation.storedTextOrSpansRewritten === false
    && citationSpacing.implementation.newBusinessQuotas === false
    && citationSpacing.implementation.readerRemountOrPdfRepaintAdded === false,
  "zero-area spacing is not drawable text; no invented boxes, reparse or scope expansion");
addCheck("citation geometry executes frontend and real Rust core behavior checks",
  citationSpacing?.status?.automaticTechnical === "PASS" && citationSpacing.status.coreBehavior === "PASS"
    && citationSpacing.tests?.some((test) => test.script === "scripts/sidera_document_citation_geometry_audit.mjs"
      && test.status === "PASS" && test.checks === 20)
    && citationSpacing.tests.some((test) => test.script === "scripts/sidera_agent_citation_navigation_audit.mjs"
      && test.status === "PASS" && test.checks === 19)
    && ["DocumentDerivedTests", "DocumentEvidenceTests", "DocumentAgentTests"].every((action) =>
      citationSpacing.compilation?.some((test) => test.action === action && test.exitCode === 0 && test.offline === true
        && test.jobs === 1 && test.stoppedForMemory === false && test.lowestAvailableGiB >= 2
        && test.explicitUserApproval === true && test.logs.every((log) => fs.existsSync(path.join(root, log))))),
  "approved offline single-job core tests use disposable fixtures, not the user PDF");
addCheck("citation geometry keeps native highlighting, quality, performance and desktop update distinct",
  ["nativeSevenCitationHighlights", "nativeContinuity", "answerQuality", "performance"]
    .every((gate) => citationSpacing?.status?.[gate] === "UNVERIFIED")
    && citationSpacing.status.desktopBuild === "NOT_RUN" && citationSpacing.status.desktopRestart === "NOT_RUN"
    && citationSpacing.frontendModule?.status === 200 && citationSpacing.frontendModule.hasSpacingCompatibility === true
    && citationSpacing.frontendModule.nativeClicksRun === false,
  "current frontend compatibility can validate old answers without claiming the desktop Rust binary changed");
const spacingFingerprintPaths = ["src/lib/documentEvidenceNavigation.ts", "src-tauri/core/src/document_derived.rs",
  "src-tauri/core/src/document_agent.rs", "src/components/DocumentReaderShell.tsx",
  "scripts/sidera_document_citation_geometry_audit.mjs", "scripts/sidera_agent_citation_navigation_audit.mjs",
  "scripts/sidera_guarded_cargo.ps1", "scripts/project_documentation_audit.mjs"];
addCheck("citation spacing source coverage and three exact historical revisions are current",
  citationSpacing?.sourceFingerprints?.length === spacingFingerprintPaths.length
    && new Set(citationSpacing.sourceFingerprints.map((item) => item.path)).size === spacingFingerprintPaths.length
    && spacingFingerprintPaths.every((file) => citationSpacing.sourceFingerprints.some((item) => item.path === file
      && historicalOrRegionFingerprint(item, "docs/evidence/sidera-document-citation-spacing-repair-2026-10-10.json")))
    && citationSpacing.sourceRevisions?.length === 3
    && citationSpacing.sourceRevisions.every((revision) => {
      const previous = readEvidenceJson(path.basename(revision.predecessor));
      return spacingRevisionPaths.has(revision.path)
        && previous?.sourceFingerprints?.some((item) => item.path === revision.path && item.sha256 === revision.previousSha256)
        && citationSpacing.sourceFingerprints.some((item) => item.path === revision.path && item.sha256 === revision.currentSha256);
    }),
  "later delivery explicitly supersedes only the changed source hashes; old evidence is immutable");
addCheck("citation spacing preserves user data, model and restart boundaries",
  citationSpacing?.boundaries?.modelCalls === 0
    && ["userPdfParsed", "userDatabasesWritten", "downloadsOrPdfAssociation", "ocrOrVectorIndex",
      "formalLibraryOrV20Changed", "databaseSchemaOrDependenciesChanged", "loginCacheOrHistoryCleared",
      "artOrProductizationChanged", "productionBuild", "developmentRestarted", "gpuMeasured",
      "committedPushedPackaged", "stage8OrM4CompletionClaim"].every((flag) => citationSpacing.boundaries[flag] === false)
    && citationSpacing.history.every((file) => fs.existsSync(path.join(root, file))),
  "new tests close the spacing-fixture gap without erasing earlier native failures or automatic passes");
for (const name of ["PROJECT.md", "ROADMAP.md", "STATUS.md"]) {
  requireText(name, "sidera-document-citation-spacing-repair-2026-10-10.json", "seven-citation geometry repair and pending native check linked");
}
addCheck("publication citation mixed-range failure is distinct from the earlier spacing failure",
  citationRegion?.observedFailure?.status === "FAIL_RETAINED"
    && citationRegion.observedFailure.citationIndex === 7
    && citationRegion.observedFailure.drawableRectCount === 23
    && citationRegion.observedFailure.originalFocusY < 0.8
    && citationRegion.history.includes("docs/evidence/sidera-document-citation-spacing-repair-2026-10-10.json"),
  "prior geometry PASS did not prove semantic precision; historical answer and failure remain intact");
addCheck("publication presentation preserves the complete saved evidence and separates display only",
  citationRegion?.implementation?.completeQuoteAndIdentityRetained === true
    && citationRegion.implementation.presentationWithinVerifiedCanonicalRects === true
    && citationRegion.implementation.uniquePublicationLineRequired === true
    && citationRegion.implementation.headerWordsMustMatchSummary === true
    && citationRegion.implementation.agentFooterKeepsActualPageNumber === true
    && citationRegion.implementation.standalonePageTrackingChanged === false
    && citationRegion.implementation.localEvidenceScopeUnchanged === true
    && citationRegion.implementation.storedTextOrHistoryRewritten === false
    && citationRegion.implementation.newBusinessQuotas === false
    && citationRegion.implementation.readerRemountOrPdfRepaintAdded === false,
  "summary is inert navigation data, not evidence authority; no new quota or reparse");
addCheck("publication replay focuses footer and header without figure or copyright boxes",
  citationRegion?.replay?.status === "PASS_BOUNDED" && citationRegion.replay.readOnly === true
    && citationRegion.replay.references.length === 7
    && citationRegion.replay.references.every((item) => item.identityAndQuoteUnchanged === true)
    && citationRegion.replay.references.slice(0, 6).every((item) => item.presentationUnchanged === true)
    && citationRegion.replay.references[6].displayRectCount === 12
    && citationRegion.replay.references[6].displayRegions.publication === 10
    && citationRegion.replay.references[6].displayRegions.header === 2
    && citationRegion.replay.references[6].displayRegions.figure === 0
    && citationRegion.replay.references[6].displayRegions.copyright === 0
    && citationRegion.replay.references[6].focusY > 0.94,
  "actual saved data is validated read-only; native scroll and pixel quality remain pending");
addCheck("new canonical passages retain all original text while separating layout regions",
  citationRegion?.status?.automaticTechnical === "PASS" && citationRegion.status.coreBehavior === "PASS"
    && citationRegion.implementation.regionPassagesRetainAllText === true
    && citationRegion.implementation.parseOrSchemaChanged === false
    && citationRegion.tests.some((test) => test.script === "scripts/sidera_document_citation_region_audit.mjs"
      && test.checks === 24 && test.status === "PASS" && test.productionCodeExecuted === true)
    && citationRegion.compilation.some((test) => test.action === "DocumentAgentTests" && test.testsPassed === 11),
  "production App/reader/highlight lifecycle and Rust segmentation are exercised, not just source strings");
addCheck("publication local compilation is separately approved offline single-job and resource guarded",
  ["DocumentAgentTests", "DocumentDerivedTests", "DocumentEvidenceTests"].every((action) => citationRegion?.compilation?.some((test) =>
    test.action === action && test.exitCode === 0 && test.explicitUserApproval === true && test.noTauri === true
      && test.offline === true && test.jobs === 1 && test.stoppedForMemory === false && test.lowestAvailableGiB >= 2
      && test.logs.every((log) => fs.existsSync(path.join(root, log)))))
    && citationRegion.resourceProtection.automaticRetry === false && citationRegion.resourceProtection.thresholdsChanged === false,
  "no desktop build, model call or user PDF processing is implied by core tests");
addCheck("publication repair keeps native position, continuity, quality and performance unverified",
  ["nativePublicationHighlight", "nativeContinuity", "answerQuality", "performance"]
    .every((gate) => citationRegion?.status?.[gate] === "UNVERIFIED")
    && citationRegion.status.desktopBuild === "NOT_RUN" && citationRegion.status.desktopRestart === "NOT_RUN"
    && citationRegion.nativeAcceptance.executedAfterRepair === false,
  "existing answers need no new question, reparse, download or association");
const regionFingerprintPaths = [...regionRevisionPaths, "scripts/sidera_document_citation_region_audit.mjs",
  "src-tauri/core/src/document_derived.rs", "scripts/sidera_guarded_cargo.ps1"];
const regionPredecessors = new Set(["docs/evidence/sidera-agent-existing-pdf-reading-2026-10-07.json",
  "docs/evidence/sidera-document-reading-budget-repair-2026-10-09.json",
  "docs/evidence/sidera-agent-citation-navigation-continuity-2026-10-10.json",
  "docs/evidence/sidera-document-citation-spacing-repair-2026-10-10.json"]);
addCheck("publication current-source coverage and immutable predecessor fingerprints are exact",
  citationRegion?.sourceFingerprints?.length === regionFingerprintPaths.length
    && new Set(citationRegion.sourceFingerprints.map((item) => item.path)).size === regionFingerprintPaths.length
    && regionFingerprintPaths.every((file) => citationRegion.sourceFingerprints.some((item) => item.path === file
      && currentOrPositionFingerprint(item, "docs/evidence/sidera-document-citation-region-repair-2026-10-10.json")))
    && citationRegion.sourceRevisions.length > 0
    && citationRegion.sourceRevisions.every((revision) => {
      const previous = readEvidenceJson(path.basename(revision.predecessor));
      return regionPredecessors.has(revision.predecessor) && regionRevisionPaths.has(revision.path)
        && previous?.sourceFingerprints?.some((item) => item.path === revision.path && item.sha256 === revision.previousSha256)
        && citationRegion.sourceFingerprints.some((item) => item.path === revision.path && item.sha256 === revision.currentSha256);
    }),
  "only task-scoped paths with verified old/current hashes supersede earlier sources; no historical JSON rewritten");
addCheck("document position context preserves geometric uncertainty without new quotas or rewritten anchors",
  positionContext?.status?.automaticTechnical === "PASS"
    && positionContext.status.coreBehavior === "PASS" && positionContext.status.productionBridge === "PASS"
    && positionContext.implementation.pageRegions.join(",") === "header,body,footer,mixed,unknown"
    && positionContext.implementation.geometryNotSemanticRole === true
    && positionContext.implementation.quoteIdentityAndGeometryChanged === false
    && positionContext.implementation.originalAnswersRewritten === false
    && positionContext.implementation.newCallOrReadLimits === false
    && positionContext.implementation.unknownOrMixedUsesNeutralWording === true,
  "only additive computed position hints and model wording guidance; full original anchors and existing scope/budget remain");
addCheck("document position context current fingerprints have exact immutable predecessors",
  positionContext?.sourceRevisions?.length === 6
    && positionContext.sourceFingerprints.length === 7
    && new Set(positionContext.sourceFingerprints.map((item) => item.path)).size === 7
    && positionContext.sourceFingerprints.every((item) => currentOrContinuityFingerprint(item,
      "docs/evidence/sidera-document-position-context-2026-10-11.json"))
    && positionContext.sourceRevisions.every((revision) => {
      const predecessor = readEvidenceJson(path.basename(revision.predecessor));
      return positionRevisionPaths.has(revision.path)
        && ["docs/evidence/sidera-document-citation-region-repair-2026-10-10.json",
          "docs/evidence/sidera-document-reading-budget-repair-2026-10-09.json"].includes(revision.predecessor)
        && predecessor?.sourceFingerprints?.some((item) => item.path === revision.path && item.sha256 === revision.previousSha256)
        && positionContext.sourceFingerprints.some((item) => item.path === revision.path && item.sha256 === revision.currentSha256);
    }),
  "exact before/after source lineage, never weakening historical checks or rewriting old evidence");
addCheck("document position guidance separates automatic behavior from native wording and performance",
  positionContext?.tests?.some((test) => test.script === "scripts/sidera_document_position_context_audit.mjs" && test.checks === 7 && test.status === "PASS")
    && positionContext.tests.some((test) => test.scope === "document_agent::tests" && test.checks === 16 && test.status === "PASS")
    && positionContext.tests.some((test) => test.scope === "production-bridge-and-lifecycle" && test.status === "PASS")
    && positionContext.status.nativeAnswerWording === "UNVERIFIED" && positionContext.status.answerQuality === "UNVERIFIED"
    && positionContext.status.performance === "UNVERIFIED" && positionContext.status.developmentUpdate === "NOT_RUN"
    && positionContext.boundaries.modelCalls === 0 && positionContext.boundaries.userPdfParsed === false
    && positionContext.boundaries.databaseSchemaChanged === false && positionContext.boundaries.formalLibraryOrV20Changed === false,
  "authorized offline single-job core and real bridge tests do not constitute native or model quality acceptance");
for (const name of ["PROJECT.md", "ROADMAP.md", "STATUS.md"]) {
  requireText(name, "sidera-document-position-context-2026-10-11.json", "additive document position guidance and pending real wording acceptance linked");
}
addCheck("reader continuity source coverage and exact immutable predecessors are current",
  readerContinuity?.sourceFingerprints?.length === continuityFingerprintPaths.length
    && new Set(readerContinuity.sourceFingerprints.map((item) => item.path)).size === continuityFingerprintPaths.length
    && continuityFingerprintPaths.every((file) => readerContinuity.sourceFingerprints.some((item) => item.path === file
      && currentOrToolFrameFingerprint(item, toolFramePredecessor)))
    && readerContinuity.sourceRevisions?.length === 12
    && readerContinuity.sourceRevisions.every((revision) => continuityRevisionPaths.has(revision.path)
      && continuityPredecessors.get(revision.predecessor)?.sourceFingerprints?.some((item) =>
        item.path === revision.path && item.sha256 === revision.previousSha256)
      && readerContinuity.sourceFingerprints.some((item) =>
        item.path === revision.path && item.sha256 === revision.currentSha256)),
  "new local changes supersede only exact recorded paths and predecessor hashes; historical evidence remains immutable");
addCheck("reader continuity has behavior tests and bounded native checks without broad acceptance claims",
  readerContinuity?.automaticVerification?.readerWorkspaceContinuity?.status === "PASS"
    && readerContinuity.automaticVerification.readerWorkspaceContinuity.checks === 20
    && ["sameTargetNativeReopen", "sampledCitationContinuity", "adjacentPage3Paint",
      "latestChatViewport", "manualHistoricalViewport"].every((gate) => readerContinuity.status?.[gate] === "PASS_BOUNDED")
    && readerContinuity.status.performance === "UNVERIFIED"
    && readerContinuity.status.wholeWorkspaceNativeAcceptance === "UNVERIFIED"
    && readerContinuity.status.backgroundBlackTransition === "RETAINED"
    && readerContinuity.automaticVerification.legacyFailures?.length === 2
    && readerContinuity.automaticVerification.legacyFailures.every((item) => item.status === "FAIL_ASSERTION_DRIFT")
    && readerContinuity.nativeVerification.nativeModelQuestionsSent === 0
    && readerContinuity.boundaries.newLimits === false
    && readerContinuity.boundaries.pdfExtractionOcrIndexDownloadOrAssociation === false,
  "existing PDF and saved answer only; retained black transition and legacy audit failures are not promoted to pass");
for (const name of ["PROJECT.md", "ROADMAP.md", "STATUS.md"]) {
  requireText(name, "sidera-reader-workspace-continuity-2026-10-11.json", "bounded reader and chat continuity repair linked");
}
addCheck("tool frame styling keeps exact source lineage and separates CSS from native acceptance",
  toolFrameRepair?.status?.automaticTechnical === "PASS"
    && toolFrameRepair.status.nativeFrameAppearance === "PASS_BOUNDED"
    && toolFrameRepair.status.wholeWorkspaceNativeAcceptance === "UNVERIFIED"
    && toolFrameRepair.status.performance === "UNVERIFIED"
    && toolFrameRepair.sourceFingerprints?.length === 3
    && new Set(toolFrameRepair.sourceFingerprints.map((item) => item.path)).size === 3
    && toolFrameRepair.sourceFingerprints.every((item) => currentOrInstitutionFingerprint(item,
      "docs/evidence/sidera-agent-tool-frame-seam-2026-10-12.json"))
    && toolFrameRepair.sourceRevisions?.length === 2
    && toolFrameRepair.sourceRevisions.every((revision) => toolFrameRevisionPaths.has(revision.path)
      && revision.predecessor === toolFramePredecessor
      && readerContinuity.sourceFingerprints.some((item) => item.path === revision.path && item.sha256 === revision.previousSha256)
      && toolFrameRepair.sourceFingerprints.some((item) => item.path === revision.path && item.sha256 === revision.currentSha256))
    && toolFrameRepair.tests?.some((test) => test.script === "scripts/sidera_agent_tool_frame_audit.mjs"
      && test.status === "PASS" && test.checks === 8 && test.verification === "CSS_AST_CONTRACTS")
    && toolFrameRepair.boundaries?.modelCalls === 0 && toolFrameRepair.boundaries?.readerLifecycleChanged === false,
  "only two exact predecessor revisions; original continuity evidence remains immutable, no functional or performance upgrade");
requireText("STATUS.md", "sidera-agent-tool-frame-seam-2026-10-12.json", "small frame repair recorded without changing the roadmap");
addCheck("publication repair preserves data, draft, scope and unpaid model boundaries",
  citationRegion?.boundaries?.modelCalls === 0
    && ["userPdfParsed", "userDatabasesWritten", "downloadsOrPdfAssociation", "ocrOrVectorIndex",
      "formalLibraryOrV20Changed", "databaseSchemaOrDependenciesChanged", "loginCacheOrHistoryCleared",
      "artOrProductizationChanged", "productionBuild", "developmentRestarted", "gpuMeasured",
      "committedPushedPackaged", "stage8OrM4CompletionClaim"].every((flag) => citationRegion.boundaries[flag] === false)
    && citationRegion.history.every((file) => fs.existsSync(path.join(root, file))),
  "legacy complete evidence retained; projection is not a new source or an automatically submitted draft");
for (const name of ["PROJECT.md", "ROADMAP.md", "STATUS.md"]) {
  requireText(name, "sidera-document-citation-region-repair-2026-10-10.json", "publication citation repair and pending native check linked");
}
addCheck("document reading desktop update is separately approved and preserves the source checkpoint",
  documentReadingUpdate?.authorization?.separateUserApproval === true
    && documentReadingUpdate.sourceEvidence === "docs/evidence/sidera-document-reading-budget-repair-2026-10-09.json"
    && documentReadingUpdate.sourceVerification.fingerprintsChecked === 10
    && documentReadingUpdate.sourceVerification.mismatches === 0
    && documentReadingUpdate.sourceVerification.sourceCodeChangedDuringUpdate === false
    && documentReadingUpdate.sourceVerification.historicalSourceCheckpointPreserved === true,
  "historical source-only NOT_RUN remains intact; this separate evidence records the later authorized update");
addCheck("document reading development compilation retains the offline single-job resource guard",
  documentReadingUpdate?.status?.developmentBuild === "PASS"
    && documentReadingUpdate.build.offline === true
    && documentReadingUpdate.build.jobs === 1
    && documentReadingUpdate.build.exitCode === 0
    && documentReadingUpdate.build.startGuardGiB === 6
    && documentReadingUpdate.build.stopGuardGiB === 2
    && documentReadingUpdate.build.guardChanged === false
    && documentReadingUpdate.build.stoppedForMemory === false
    && documentReadingUpdate.build.automaticRetry === false
    && documentReadingUpdate.build.lowestAvailableGiB >= 2,
  "incremental desktop compilation is not a release, benchmark or automatic resource retry");
addCheck("document reading restart follows normal exit of only the exact old application",
  documentReadingUpdate?.oldAppClose?.exactExecutablePathVerified === true
    && documentReadingUpdate.oldAppClose.compileStartedBeforeExit === false
    && documentReadingUpdate.oldAppClose.secondNormalCloseAfterFreshIdentityCheck === true
    && documentReadingUpdate.oldAppClose.secondWaitExited === true
    && documentReadingUpdate.oldAppClose.forceTermination === false
    && documentReadingUpdate.oldAppClose.unrelatedProcessesClosed === false,
  "retained first close timeout was checked afresh; no broad process termination");
addCheck("document reading updated executable has bounded process and module evidence",
  documentReadingUpdate?.status?.startup === "PASS_BOUNDED"
    && documentReadingUpdate.executable.sha256.length === 64
    && documentReadingUpdate.executable.sha256 !== documentReadingUpdate.executable.previousSha256
    && documentReadingUpdate.startup.exactExecutablePathVerified === true
    && documentReadingUpdate.startup.responding === true
    && documentReadingUpdate.startup.isolatedMarkerVerified === true
    && documentReadingUpdate.startup.httpChecks.length === 3
    && documentReadingUpdate.startup.httpChecks.every((check) => check.status === 200)
    && documentReadingUpdate.startup.documentErrorFormatterPresent === true
    && documentReadingUpdate.startup.fatalPatternObserved === false,
  "process/HTTP checks do not claim native rendering, active login or successful answers");
addCheck("document reading development logs are retained",
  [documentReadingUpdate?.build?.stdoutLog, documentReadingUpdate?.build?.stderrLog,
    documentReadingUpdate?.startup?.stdoutLog, documentReadingUpdate?.startup?.stderrLog]
    .every((log) => typeof log === "string" && fs.existsSync(path.join(root, log))),
  "compiler and startup logs remain local without copying authentication or PDF text");
addCheck("document reading update leaves real-model and native-quality gates unverified",
  documentReadingUpdate?.nativeAcceptance?.executedAfterUpdate === false
    && documentReadingUpdate.nativeAcceptance.questionAutomaticallyResent === false
    && ["nativeSummary", "exactCitation", "nativeStopAndResume", "answerQuality", "performance", "effectiveAuthenticationAfterRestart"]
      .every((gate) => documentReadingUpdate.status[gate] === "UNVERIFIED")
    && fs.existsSync(path.join(root, documentReadingUpdate.nativeAcceptance.runbook)),
  "manual exact-version page-2 summary, citation and cancellation remain the next native gate");
addCheck("document reading update preserves formal data and existing PDF without productization",
  documentReadingUpdate?.boundaries?.modelCalls === 0
    && ["userPdfParsed", "downloadsOrPdfAssociation", "ocrOrVectorIndex", "formalLibraryOrV20Changed",
      "databaseSchemaOrDependenciesChanged", "loginCacheOrHistoryCleared", "artOrProductizationChanged",
      "networkSettingsChanged", "nativeGuiAutomation", "gpuMeasured", "productionBuild",
      "committedPushedPackaged", "stage8OrM4CompletionClaim"]
      .every((flag) => documentReadingUpdate.boundaries[flag] === false)
    && documentReadingUpdate.retainedFailures.length === 4,
  "build and restart do not erase prior native failures or expand implementation scope");
for (const name of ["PROJECT.md", "ROADMAP.md", "STATUS.md"]) {
  requireText(name, "sidera-document-reading-development-update-2026-10-09.json", "later authorized desktop update and pending native acceptance linked");
}

addCheck("background conversation navigation preserves the newly requested task ownership rule",
  backgroundConversations?.implementation?.sourceStatus === "IMPLEMENTED"
    && backgroundConversations.implementation.ordinaryNavigationCancelsWork === false
    && backgroundConversations.implementation.independentConversationSubmissions === true
    && backgroundConversations.implementation.explicitStopIsConversationOwned === true
    && backgroundConversations.implementation.backgroundCheckpointChangesSelection === false
    && backgroundConversations.implementation.newConversationOrQuestionQuotas === false,
  "navigation is not cancellation authority; B does not replace A or acquire A's state");
addCheck("background conversation source succession proves exact immutable predecessors",
  backgroundConversations?.sourceRevisions?.length === backgroundConversationRevisionPredecessors.size
    && backgroundConversations.sourceRevisions.every(revision => backgroundConversationSupersedes(
      { path: revision.path, sha256: revision.previousSha256 }, revision.currentSha256, previous => previous === revision.previousSha256))
    && Object.entries(backgroundConversations.sourceFingerprints ?? {}).length >= 15
    && Object.entries(backgroundConversations.sourceFingerprints).every(([file, hash]) => fs.existsSync(path.join(root, file))
      && (() => { const current = historicalSourceHash(file);
        return current === hash || backgroundVerificationSupersedes(file, hash, current); })()),
  "new source hashes do not rewrite or exempt old implementation, native failure or compiled evidence");
addCheck("background conversation automated execution does not claim unperformed runtime acceptance",
  backgroundConversations?.tests?.some(test => test.script === "scripts/sidera_agent_background_conversations_audit.mjs"
    && test.status === "PASS" && test.checks === 27 && test.method === "PRODUCTION_CODE_BEHAVIOR")
    && backgroundConversations.validation?.rustExecution === "NOT_RUN"
    && backgroundConversations.validation.fullTypeScript === "INTERRUPTED_NOT_PASS"
    && backgroundConversations.validation.nativeBackgroundConversations === "UNVERIFIED"
    && backgroundConversations.validation.developmentBuild === "NOT_RUN"
    && backgroundConversations.validation.developmentRestart === "NOT_RUN"
    && backgroundConversations.validation.performance === "UNVERIFIED"
    && backgroundConversations.validation.visual === "DEFERRED_NOT_ACCEPTED",
  "mock CPU execution and Rust syntax parsing are not Rust type checking or native/background proof");
for (const name of ["PROJECT.md", "ROADMAP.md", "STATUS.md", "ARCHITECTURE.md", "DECISIONS.md"]) {
  requireText(name, "sidera-agent-background-conversations-repair-2026-10-16.json", "background execution rule and unverified deployment gates linked");
}
addCheck("background conversation Rust resource stop retains approval logs and unfinished gates",
  backgroundConversationVerification?.status === "RESOURCE_STOPPED_NOT_PASS"
    && backgroundConversationVerification.attempt?.offline === true && backgroundConversationVerification.attempt.jobs === 1
    && backgroundConversationVerification.attempt.noTauri === true && backgroundConversationVerification.attempt.stoppedForMemory === true
    && backgroundConversationVerification.attempt.lowestAvailableGiB < 2
    && backgroundConversationVerification.attempt.testResultReported === false
    && backgroundConversationVerification.attempt.logs?.length === 2
    && backgroundConversationVerification.attempt.logs.every(log => log.bytes === 0 && fs.existsSync(path.join(root, log.path))
      && fs.statSync(path.join(root, log.path)).size === log.bytes
      && createHash("sha256").update(fs.readFileSync(path.join(root, log.path))).digest("hex") === log.sha256)
    && backgroundConversationVerification.cleanup?.remainingCompilerCount === 0
    && backgroundConversationVerification.cleanup.ownedCargoStillRunning === false
    && backgroundConversationVerification.automaticRetry === false
    && backgroundConversationVerification.productionSourceChanged === false
    && backgroundConversationVerification.sourceRevisions?.length === backgroundConversationVerificationPaths.size
    && backgroundConversationVerification.sourceRevisions.every(item => backgroundVerificationSupersedes(item.path, item.previousSha256, item.currentSha256))
    && backgroundConversationVerification.validation?.rustExecution === "UNVERIFIED"
    && backgroundConversationVerification.validation.developmentBuild === "NOT_RUN"
    && backgroundConversationVerification.validation.nativeBackgroundConversations === "UNVERIFIED",
  "resource termination and empty logs cannot prove Rust compilation or native background execution");
requireText("STATUS.md", "sidera-agent-background-conversations-local-verification-2026-10-16.json", "approved resource stop and explicit retry gate retained");
addCheck("background conversation retry proves real local test execution without rewriting prior resource stops",
  backgroundConversationRetry?.status === "LOCAL_VERIFICATION_PASS_NATIVE_PENDING"
    && backgroundConversationRetry.rustTests?.status === "PASS" && backgroundConversationRetry.rustTests.exitCode === 0
    && backgroundConversationRetry.rustTests.testsPassed === 63 && backgroundConversationRetry.rustTests.testsFailed === 0
    && backgroundConversationRetry.rustTests.offline === true && backgroundConversationRetry.rustTests.jobs === 1
    && backgroundConversationRetry.rustTests.testThreads === 1 && backgroundConversationRetry.rustTests.noTauri === true
    && backgroundConversationRetry.rustTests.stoppedForMemory === false
    && backgroundConversationRetry.rustTests.lowestAvailableGiB >= 2
    && backgroundConversationRetry.rustTests.logs?.length === 2
    && backgroundConversationRetry.rustTests.logs.every(log => fs.existsSync(path.join(root, log.path))
      && fs.statSync(path.join(root, log.path)).size === log.bytes
      && createHash("sha256").update(fs.readFileSync(path.join(root, log.path))).digest("hex") === log.sha256)
    && backgroundConversationRetry.rustTests.logs.some(log => fs.readFileSync(path.join(root, log.path), "utf8")
      .includes("test result: ok. 63 passed; 0 failed;"))
    && backgroundConversationRetry.appTypeScript?.status === "PASS" && backgroundConversationRetry.appTypeScript.exitCode === 0
    && backgroundConversationRetry.appTypeScript.stoppedForMemory === false
    && backgroundConversationRetry.appTypeScript.lowestAvailableGiB >= 2
    && backgroundConversationRetry.appTypeScript.logs?.length === 2
    && backgroundConversationRetry.appTypeScript.logs.every(log => log.bytes === 0 && fs.existsSync(path.join(root, log.path))
      && fs.statSync(path.join(root, log.path)).size === 0
      && createHash("sha256").update(fs.readFileSync(path.join(root, log.path))).digest("hex") === log.sha256),
  "an uninterrupted approved retry has its own logs; original empty-log resource stop remains NOT PASS");
addCheck("background conversation local verification changes only exact documentation successors and leaves native gates pending",
  backgroundConversationRetry?.sourceRevisions?.length === backgroundConversationRetryPredecessors.size
    && backgroundConversationRetry.sourceRevisions.every(item => backgroundRetrySupersedes(item.path, item.previousSha256, item.currentSha256))
    && backgroundConversationRetry.productionSourceChanged === false
    && backgroundConversationRetry.boundaries?.modelCalls === 0 && backgroundConversationRetry.boundaries.institutionSearches === 0
    && backgroundConversationRetry.validation?.desktopRuntimeTypecheck === "UNVERIFIED"
    && backgroundConversationRetry.validation.developmentBuild === "NOT_RUN"
    && backgroundConversationRetry.validation.developmentRestart === "NOT_RUN"
    && backgroundConversationRetry.validation.nativeBackgroundConversations === "UNVERIFIED"
    && backgroundConversationRetry.validation.realPiChildReplacement === "UNVERIFIED"
    && backgroundConversationRetry.validation.performance === "UNVERIFIED"
    && backgroundConversationRetry.validation.visual === "DEFERRED_NOT_ACCEPTED",
  "no-Tauri/mock/TypeScript success is not a desktop build, model request, performance proof or native A/B acceptance");
for (const name of ["PROJECT.md", "ROADMAP.md", "STATUS.md", "ARCHITECTURE.md", "DECISIONS.md"]) {
  requireText(name, "sidera-agent-background-conversations-local-verification-retry-2026-10-16.json", "actual local verification and pending native update linked");
}

addCheck("background development successor is exact and retains prior local and native failures",
  backgroundDevelopment?.sourceRevisions?.length === backgroundDevelopmentRevisionPaths.size
    && backgroundDevelopment.sourceRevisions.every(item => backgroundDevelopmentSupersedes(item.path, item.previousSha256, item.currentSha256))
    && backgroundDevelopment.sourceRevisions.every(item => fs.existsSync(path.join(root, item.path))
      && (() => {
        const actual = historicalSourceHash(item.path);
        return actual === item.currentSha256 || backgroundDualActiveSupersedes(item.path, item.currentSha256, actual);
      })())
    && backgroundDevelopment.historicalFailuresRewritten === false,
  "only App recovery, its behavior tests and three current-status docs/audit changed; immutable predecessors remain intact");
addCheck("background desktop build proves offline single-job cache correction and preserves failed linking",
  backgroundDevelopment?.build?.status === "PASS" && backgroundDevelopment.build.exitCode === 0
    && backgroundDevelopment.build.offline === true && backgroundDevelopment.build.jobs === 1
    && backgroundDevelopment.build.lowestAvailableGiB >= 2 && backgroundDevelopment.build.stoppedForMemory === false
    && backgroundDevelopment.failedBuild?.status === "FAILED_LINKER" && backgroundDevelopment.failedBuild.exitCode === 101
    && backgroundDevelopment.build.newDependencyDownloads === 0
    && backgroundDevelopment.logs?.every(log => fs.existsSync(path.join(root, log.path))
      && fs.statSync(path.join(root, log.path)).size === log.bytes
      && createHash("sha256").update(fs.readFileSync(path.join(root, log.path))).digest("hex") === log.sha256)
    && backgroundDevelopment.logs.some(log => log.path.includes("183728.stderr")
      && fs.readFileSync(path.join(root, log.path), "utf8").includes("OrtGetApiBase"))
    && backgroundDevelopment.logs.some(log => log.path.includes("184043.stderr")
      && fs.readFileSync(path.join(root, log.path), "utf8").includes("Finished `dev` profile")),
  "no new dependency, driver, GPU/model test or persistent configuration change");
addCheck("first-stop stale context failure is retained and production behavior/native continuation are separately verified",
  backgroundDevelopment?.recovery?.nativeBefore?.status === "FAIL"
    && backgroundDevelopment.recovery.nativeBefore.exactSessionFileExists === true
    && backgroundDevelopment.recovery.testsBefore.failed === 4
    && backgroundDevelopment.recovery.testsAfter.status === "PASS" && backgroundDevelopment.recovery.testsAfter.checks === 35
    && backgroundDevelopment.recovery.nativeAfter.status === "PASS_BOUNDED"
    && backgroundDevelopment.recovery.nativeAfter.sameConversation === true
    && backgroundDevelopment.recovery.exactOwnerReadOnlyRevalidation === true
    && backgroundDevelopment.recovery.automaticRetry === false && backgroundDevelopment.recovery.replacementConversation === false
    && backgroundDevelopment.typeScript.status === "PASS" && backgroundDevelopment.typeScript.exitCode === 0
    && backgroundDevelopment.typeScript.stoppedForMemory === false && backgroundDevelopment.typeScript.lowestAvailableGiB >= 2,
  "false cached summary is rechecked once; genuine missing or foreign context still fails; cancelled/late ownership stays fenced");
addCheck("native background navigation is proved by strict timing but does not claim dual-active stopping",
  backgroundDevelopment?.native?.backgroundNavigation?.status === "PASS_BOUNDED"
    && Date.parse(backgroundDevelopment.native.backgroundNavigation.selectedBAt) < Date.parse(backgroundDevelopment.native.backgroundNavigation.aCompletedAt)
    && Date.parse(backgroundDevelopment.native.backgroundNavigation.aCompletedAt) < Date.parse(backgroundDevelopment.native.bSubmittedAt)
    && backgroundDevelopment.native.dualActiveStop === "UNVERIFIED"
    && backgroundDevelopment.native.missedActiveSwitchAttempts === 3
    && backgroundDevelopment.native.allParallelAcceptanceComplete === false,
  "A continued after selecting B; B started after A ended, so per-active-worker stop isolation remains unverified");
addCheck("background completion retains five independently opened exact historical abstract references",
  backgroundDevelopment?.native?.references?.length === 5
    && backgroundDevelopment.native.references.every(ref => ref.clicked === true && ref.title && ref.doi
      && ref.originalCapturedAtMs > 0 && ref.observedCaptureLabel && ref.snapshotNotFreshSearch === true)
    && backgroundDevelopment.native.finalInputEmpty === true && backgroundDevelopment.native.finalGenerating === false
    && backgroundDevelopment.native.originalAPrefixUnchanged === true,
  "publication identity and original capture labels were checked in the native panel; full quality and performance are independent");
addCheck("background update leaves visual, quality, performance and stage completion independent",
  backgroundDevelopment?.boundaries?.institutionSearches === 0 && backgroundDevelopment.boundaries.downloads === 0
    && backgroundDevelopment.boundaries.imports === 0 && backgroundDevelopment.boundaries.userPdfProcessed === false
    && backgroundDevelopment.boundaries.directUserDatabaseWrites === false
    && backgroundDevelopment.validation?.visual === "DEFERRED_NOT_ACCEPTED"
    && backgroundDevelopment.validation.performance === "UNVERIFIED" && backgroundDevelopment.validation.fullAnswerQuality === "UNVERIFIED"
    && backgroundDevelopment.validation.stage8OrM4Complete === false,
  "no package, commit, push, model reconfiguration or login/cache cleanup; test history and original failures retained");
for (const name of ["PROJECT.md", "ROADMAP.md", "STATUS.md"]) {
  requireText(name, "sidera-agent-background-conversations-development-update-2026-10-16.json", "current development/native partial and remaining dual-active gate linked");
}

// This dated supplement advances one native gate, not the immutable prior
// UNVERIFIED record. Validate captured JSONL prefixes as well as the UI notes.
function backgroundDualActiveMessages(snapshot) {
  if (!snapshot?.path || !fs.existsSync(path.join(root, snapshot.path))) return null;
  const bytes = fs.readFileSync(path.join(root, snapshot.path));
  if (bytes.length < snapshot.bytes || snapshot.baselineBytes >= snapshot.bytes
    || createHash("sha256").update(bytes.subarray(0, snapshot.bytes)).digest("hex") !== snapshot.sha256
    || createHash("sha256").update(bytes.subarray(0, snapshot.baselineBytes)).digest("hex") !== snapshot.baselineSha256) return null;
  try {
    return bytes.subarray(snapshot.baselineBytes, snapshot.bytes).toString("utf8").trim().split(/\r?\n/).map(line => JSON.parse(line));
  } catch { return null; }
}
const dualActiveA = backgroundDualActiveMessages(backgroundDualActive?.sessions?.a);
const dualActiveB = backgroundDualActiveMessages(backgroundDualActive?.sessions?.b);
const dualActiveGate = backgroundDualActive?.native;
addCheck("dual-active supplement changes only four exact documentation successors and preserves production sources",
  backgroundDualActive?.status === "NATIVE_DUAL_ACTIVE_TARGETED_STOP_PASS_BOUNDED"
    && backgroundDualActive.historicalFailuresRewritten === false && backgroundDualActive.productionSourceChanged === false
    && backgroundDualActive.sourceRevisions?.length === backgroundDualActiveRevisionPaths.size
    && backgroundDualActive.sourceRevisions.every(item => backgroundDualActiveSupersedes(item.path, item.previousSha256, item.currentSha256))
    && Object.keys(backgroundDualActive.sourceFingerprints ?? {}).length === 22
    && Object.entries(backgroundDualActive.sourceFingerprints ?? {}).every(([file, hash]) => fs.existsSync(path.join(root, file))
      && (() => {
        const actual = historicalSourceHash(file);
        return actual === hash || backgroundNaturalCompletionSupersedes(file, hash, actual);
      })()
      && (backgroundDualActiveRevisionPaths.has(file) || backgroundDevelopment.sourceFingerprints?.[file] === hash)),
  "immutable deployment evidence remains byte-identical; no production/CSS/runtime build change in this supplement");
addCheck("native dual-active gate is backed by two append-only real Pi turns with strict stop ordering",
  dualActiveA?.length === 6 && dualActiveB?.length === 2
    && dualActiveA.filter(item => item.message?.role === "user").length === 1
    && dualActiveB.filter(item => item.message?.role === "user").length === 1
    && Date.parse(dualActiveA[0].timestamp) === Date.parse(dualActiveGate?.aStartedAt)
    && Date.parse(dualActiveB[0].timestamp) === Date.parse(dualActiveGate?.bStartedAt)
    && Date.parse(dualActiveA.at(-1).timestamp) === Date.parse(dualActiveGate?.aCompletedAt)
    && Date.parse(dualActiveB.at(-1).timestamp) === Date.parse(dualActiveGate?.bAbortedAt)
    && dualActiveA.at(-1).message?.stopReason === "stop" && dualActiveB.at(-1).message?.stopReason === "aborted"
    && Date.parse(dualActiveGate.aStartedAt) < Date.parse(dualActiveGate.bStartedAt)
    && Date.parse(dualActiveGate.bStartedAt) < Date.parse(dualActiveGate.stopBClickedAt)
    && Date.parse(dualActiveGate.stopBClickedAt) <= Date.parse(dualActiveGate.bAbortedAt)
    && Date.parse(dualActiveGate.bAbortedAt) < Date.parse(dualActiveGate.aCompletedAt)
    && Date.parse(dualActiveGate.bAbortedAt) - Date.parse(dualActiveGate.bStartedAt) === dualActiveGate.activeOverlapMs
    && dualActiveGate.activeOverlapMs === 7757
    && Date.parse(dualActiveGate.aCompletedAt) - Date.parse(dualActiveGate.bAbortedAt) === dualActiveGate.aContinuedAfterBCancelMs
    && dualActiveGate.aContinuedAfterBCancelMs === 1885
    && dualActiveGate.bAwaitedFirstText === true && dualActiveGate.dualTokenStreamsObserved === false
    && dualActiveB.at(-1).message.content.every(item => item.type !== "text" || !item.text),
  "7.757s is real concurrent activity; 9.642s includes the subsequent 1.885s of A-only continuation, not two token streams");
addCheck("dual-active saved owners and five native reference identities remain isolated after targeted stopping",
  backgroundDualActive?.savedTurns?.length === 2
    && backgroundDualActive.savedTurns.some(turn => turn.id === backgroundDualActive.sessions.a.turnId
      && turn.conversationId === backgroundDualActive.sessions.a.conversationId && turn.status === "complete"
      && turn.markdownChars === 10558 && turn.evidenceGateStatus === "evidence-verified" && turn.references?.length === 5
      && turn.references.every(ref => dualActiveGate.references?.some(item => item.index === ref.citationIndex && item.evidenceId === ref.entityId)))
    && backgroundDualActive.savedTurns.some(turn => turn.id === backgroundDualActive.sessions.b.turnId
      && turn.conversationId === backgroundDualActive.sessions.b.conversationId && turn.status === "cancelled"
      && turn.markdownChars === 0 && turn.references?.length === 0 && turn.evidenceGateStatus === "invalid")
    && dualActiveGate.references?.length === 5 && dualActiveGate.references.every(ref => ref.clicked === true
      && ref.observed.some(line => line.includes(ref.title)) && ref.observed.some(line => line.includes(ref.doi))
      && ref.observed.some(line => line.includes(ref.observedCaptureLabel))
      && ref.observed.some(line => line.includes("历史摘要快照，不是本次重新检索")))
    && dualActiveGate.bFinal?.aScopePresent === false && dualActiveGate.bFinal.citationButtonCount === 0
    && dualActiveGate.bRefillMatches === true && dualActiveGate.refilledQuestionSubmitted === false
    && dualActiveGate.finalUi?.generating === false && dualActiveGate.finalUi.scopePresent === true
    && dualActiveGate.finalUi.inputLines?.every(line => !line.includes(" Value:")),
  "native clicks checked title, DOI and original capture label; refill restored only B's draft and did not auto-send");
addCheck("dual-active supplement does not add searches, retries, build work or claim other untested gates",
  backgroundDualActive?.boundaries?.modelSubmissions === 2 && backgroundDualActive.boundaries.institutionSearches === 0
    && backgroundDualActive.boundaries.downloads === 0 && backgroundDualActive.boundaries.imports === 0
    && backgroundDualActive.boundaries.automaticRetries === 0 && backgroundDualActive.boundaries.directUserDatabaseWrites === false
    && backgroundDualActive.boundaries.developmentRestart === false && backgroundDualActive.boundaries.compilation === false
    && backgroundDualActive.validation?.targetedStopB === "PASS_BOUNDED"
    && ["reverseStopA", "bothNaturalCompletions", "authenticationAndApprovalWait", "fullAnswerQuality", "performance"]
      .every(gate => backgroundDualActive.validation[gate] === "UNVERIFIED")
    && backgroundDualActive.validation.visual === "DEFERRED_NOT_ACCEPTED"
    && backgroundDualActive.validation.allParallelAcceptanceComplete === false && backgroundDualActive.validation.stage8OrM4Complete === false,
  "two bounded native submits only; stopping a first-response wait is not proof of all concurrency, quality or performance");
for (const name of ["PROJECT.md", "ROADMAP.md", "STATUS.md"]) {
  requireText(name, "sidera-agent-background-conversations-dual-active-stop-native-acceptance-2026-10-16.json", "bounded dual-active native gate and remaining branches linked");
}

const naturalCompletionA = backgroundDualActiveMessages(backgroundNaturalCompletion?.sessions?.a);
const naturalCompletionB = backgroundDualActiveMessages(backgroundNaturalCompletion?.sessions?.b);
const naturalGate = backgroundNaturalCompletion?.native;
addCheck("natural-completion supplement has exact four-file documentation succession without altering production or accepted history",
  backgroundNaturalCompletion?.sourceRevisions?.length === backgroundDualActiveRevisionPaths.size
    && backgroundNaturalCompletion.sourceRevisions.every(item => backgroundNaturalCompletionSupersedes(item.path, item.previousSha256, item.currentSha256))
    && backgroundNaturalCompletion.productionSourceChanged === false && backgroundNaturalCompletion.historicalFailuresRewritten === false
    && Object.keys(backgroundNaturalCompletion.sourceFingerprints ?? {}).length === 22
    && Object.entries(backgroundNaturalCompletion.sourceFingerprints ?? {}).every(([file, hash]) => fs.existsSync(path.join(root, file))
      && (() => {
        const actual = historicalSourceHash(file);
        return actual === hash || backgroundReverseStopSupersedes(file, hash, actual);
      })()
      && (backgroundDualActiveRevisionPaths.has(file) || backgroundDualActive.sourceFingerprints?.[file] === hash)),
  "the prior stop-B gate and its original UNVERIFIED branches remain immutable; only the dated four-file supplement advances");
addCheck("two real overlapping turns finish naturally under their own owners without any stop click",
  naturalCompletionA?.length === 6 && naturalCompletionB?.length === 2
    && naturalCompletionA.filter(item => item.message?.role === "user").length === 1
    && naturalCompletionB.filter(item => item.message?.role === "user").length === 1
    && naturalCompletionA.at(-1).message?.stopReason === "stop" && naturalCompletionB.at(-1).message?.stopReason === "stop"
    && Date.parse(naturalCompletionB[0].timestamp) === Date.parse(naturalGate?.bStartedAt)
    && Date.parse(naturalCompletionA[0].timestamp) === Date.parse(naturalGate?.aStartedAt)
    && Date.parse(naturalCompletionA.at(-1).timestamp) === Date.parse(naturalGate?.aCompletedAt)
    && Date.parse(naturalCompletionB.at(-1).timestamp) === Date.parse(naturalGate?.bCompletedAt)
    && Date.parse(naturalGate.bStartedAt) < Date.parse(naturalGate.aStartedAt)
    && Date.parse(naturalGate.aCompletedAt) < Date.parse(naturalGate.bCompletedAt)
    && Date.parse(naturalGate.aCompletedAt) - Date.parse(naturalGate.aStartedAt) === naturalGate.activeOverlapMs
    && naturalGate.activeOverlapMs === 23025
    && Date.parse(naturalGate.bCompletedAt) - Date.parse(naturalGate.aCompletedAt) === naturalGate.bContinuedAfterACompletionMs
    && naturalGate.bContinuedAfterACompletionMs === 87276
    && naturalGate.stopClicks === 0 && naturalGate.ui.actions.filter(item => /submit/.test(item.action)).length === 2,
  "completion is a distinct gate: A was already complete before stopping could be attempted, so reverse stopping is not accepted");
addCheck("natural completion preserves two verified historical references and an uncited generic B answer with native isolation",
  backgroundNaturalCompletion?.savedTurns?.some(turn => turn.id === backgroundNaturalCompletion.sessions.a.turnId
    && turn.status === "complete" && turn.markdownChars === 6050 && turn.evidenceGateStatus === "evidence-verified"
    && turn.references?.length === 2 && turn.references.every(ref => naturalGate.references?.some(item => item.index === ref.citationIndex && item.evidenceId === ref.entityId)))
    && backgroundNaturalCompletion.savedTurns.some(turn => turn.id === backgroundNaturalCompletion.sessions.b.turnId
      && turn.status === "complete" && turn.markdownChars === 22197 && turn.references?.length === 0 && turn.evidenceGateStatus === "undecided")
    && naturalCompletionB.every(item => item.message?.content?.every(content => content.type !== "toolCall"))
    && naturalGate.references?.length === 2 && naturalGate.references.every(ref => ref.clicked === true
      && ref.observed.some(line => line.includes(ref.title)) && ref.observed.some(line => line.includes(ref.doi))
      && ref.observed.some(line => line.includes(ref.observedCaptureLabel))
      && ref.observed.some(line => line.includes("历史摘要快照，不是本次重新检索")))
    && naturalGate.ui.bFinal.scopePresent === false && naturalGate.ui.bFinal.citationButtonCount === 0
    && naturalGate.ui.bFinal.generating === false && naturalGate.ui.bFinal.lastArticle.some(line => line.includes("回答完成"))
    && naturalGate.ui.finalUi.scopePresent === true && naturalGate.ui.finalUi.generating === false
    && naturalGate.ui.finalUi.input.every(line => !line.includes(" Value:")),
  "B's generic test proposal is complete but has no evidence claim; A's new references retain their original identities and capture times");
addCheck("memory cleanup is authorized, bounded and separate from native acceptance and remaining reverse-stop proof",
  backgroundNaturalCompletion?.cleanup?.qqForceExplicitlyApproved === true && backgroundNaturalCompletion.cleanup.qqRemaining === 0
    && backgroundNaturalCompletion.cleanup.nonProjectNonQqProcessesTerminated === false
    && backgroundNaturalCompletion.cleanup.filesDeleted === false && backgroundNaturalCompletion.cleanup.loginOrCacheCleared === false
    && backgroundNaturalCompletion.boundaries?.modelSubmissions === 2 && backgroundNaturalCompletion.boundaries.institutionSearches === 0
    && backgroundNaturalCompletion.boundaries.downloads === 0 && backgroundNaturalCompletion.boundaries.imports === 0
    && backgroundNaturalCompletion.boundaries.compilation === false && backgroundNaturalCompletion.boundaries.restartDuringNative === false
    && backgroundNaturalCompletion.validation?.bothNaturalCompletions === "PASS_BOUNDED"
    && backgroundNaturalCompletion.validation.reverseStopA === "UNVERIFIED" && naturalGate.stopClicks === 0
    && backgroundNaturalCompletion.validation.performance === "UNVERIFIED"
    && backgroundNaturalCompletion.validation.visual === "DEFERRED_NOT_ACCEPTED"
    && backgroundNaturalCompletion.validation.stage8OrM4Complete === false,
  "QQ force exit followed separate risk approval; source/identity/2GB guards remain, no system service or driver changes");
for (const name of ["PROJECT.md", "ROADMAP.md", "STATUS.md"]) {
  requireText(name, "sidera-agent-background-conversations-natural-completion-native-acceptance-2026-10-17.json", "memory cleanup and bounded natural completions linked; reverse stopping retained pending");
}

const reverseStopA = backgroundDualActiveMessages(backgroundReverseStop?.sessions?.a);
const reverseStopB = backgroundDualActiveMessages(backgroundReverseStop?.sessions?.b);
const reverseGate = backgroundReverseStop?.native;
addCheck("reverse-stop supplement advances only four exact documentation hashes and preserves previous evidence",
  backgroundReverseStop?.productionSourceChanged === false && backgroundReverseStop.historicalFailuresRewritten === false
    && backgroundReverseStop.sourceRevisions?.length === backgroundDualActiveRevisionPaths.size
    && backgroundReverseStop.sourceRevisions.every(item => backgroundReverseStopSupersedes(item.path, item.previousSha256, item.currentSha256))
    && Object.keys(backgroundReverseStop.sourceFingerprints ?? {}).length === 22
    && Object.entries(backgroundReverseStop.sourceFingerprints ?? {}).every(([file, hash]) => fs.existsSync(path.join(root, file))
      && (() => {
        const actual = historicalSourceHash(file);
        return actual === hash || backgroundApprovalWaitSupersedes(file, hash, actual);
      })()
      && (backgroundDualActiveRevisionPaths.has(file) || backgroundNaturalCompletion.sourceFingerprints?.[file] === hash)),
  "the earlier natural-completion record remains byte-identical and retains its original reverse-stop UNVERIFIED result");
addCheck("real overlapping turns prove A aborted after native stopping while B continued to its natural completion",
  reverseStopA?.length === 6 && reverseStopB?.length === 2
    && reverseStopA.filter(item => item.message?.role === "user").length === 1
    && reverseStopB.filter(item => item.message?.role === "user").length === 1
    && reverseStopA.at(-1).message?.stopReason === "aborted" && reverseStopB.at(-1).message?.stopReason === "stop"
    && Date.parse(reverseStopA[0].timestamp) === Date.parse(reverseGate?.aStartedAt)
    && Date.parse(reverseStopB[0].timestamp) === Date.parse(reverseGate?.bStartedAt)
    && Date.parse(reverseStopA.at(-1).timestamp) === Date.parse(reverseGate?.aAbortedAt)
    && Date.parse(reverseStopB.at(-1).timestamp) === Date.parse(reverseGate?.bCompletedAt)
    && Date.parse(reverseGate.bStartedAt) < Date.parse(reverseGate.aStartedAt)
    && Date.parse(reverseGate.aStartedAt) < Date.parse(reverseGate.stopAClickedAt)
    && Date.parse(reverseGate.stopAClickedAt) <= Date.parse(reverseGate.aAbortedAt)
    && Date.parse(reverseGate.aAbortedAt) < Date.parse(reverseGate.bCompletedAt)
    && Date.parse(reverseGate.aAbortedAt) - Date.parse(reverseGate.aStartedAt) === reverseGate.activeOverlapMs
    && reverseGate.activeOverlapMs === 17297
    && Date.parse(reverseGate.bCompletedAt) - Date.parse(reverseGate.aAbortedAt) === reverseGate.bContinuedAfterACancelMs
    && reverseGate.bContinuedAfterACancelMs === 4077 && reverseGate.stopClicks === 1
    && reverseGate.ui.actions.filter(item => ["B-submit", "A-submit-while-B-running"].includes(item.action)).length === 2
    && reverseGate.aHadPartialText === true && reverseGate.dualTokenStreamsObserved === false,
  "17.297 seconds is active overlap; B's later natural stop proves continuation, not simultaneous token-stream or speed acceptance");
addCheck("tool-level finalized evidence is not published by a cancelled A turn and generic B remains independently uncited",
  backgroundReverseStop?.savedTurns?.some(turn => turn.id === backgroundReverseStop.sessions.a.turnId
    && turn.conversationId === backgroundReverseStop.sessions.a.conversationId && turn.status === "cancelled"
    && turn.markdownChars === 5159 && turn.evidenceGateStatus === "invalid" && turn.references?.length === 0)
    && backgroundReverseStop.savedTurns.some(turn => turn.id === backgroundReverseStop.sessions.b.turnId
      && turn.conversationId === backgroundReverseStop.sessions.b.conversationId && turn.status === "complete"
      && turn.markdownChars === 14611 && turn.evidenceGateStatus === "undecided" && turn.references?.length === 0)
    && reverseStopA.at(-1).message.content.filter(item => item.type === "text").reduce((sum, item) => sum + item.text.length, 0) === 5159
    && reverseStopB.every(item => item.message?.content?.every(content => content.type !== "toolCall"))
    && backgroundReverseStop.sessions.a.readResults?.some(item => item.tool === "sidera_get_institution_papers_by_ids"
      && item.records?.length === 2 && item.turnContext?.messageId === backgroundReverseStop.sessions.a.turnId
      && item.turnContext.freshSearchCount === 0 && item.coverage === "complete-request")
    && backgroundReverseStop.sessions.a.readResults.some(item => item.tool === "sidera_finalize_institution_evidence" && item.accepted === 2),
  "A's two saved abstracts were actually re-read and finalized before cancellation; saved/UI cancellation still suppresses new citations");
addCheck("native stopped and completed states preserve independent scope and restore only A's editable unsent question",
  reverseGate?.ui.bFinal?.lastArticleStart.includes("回答完成") && reverseGate.ui.bFinal.scopePresent === false
    && reverseGate.ui.bFinal.referenceButtons === 0 && reverseGate.ui.bFinal.stopControls?.length === 0
    && !reverseGate.ui.bFinal.input.includes(" Value:")
    && reverseGate.ui.aFinal?.lastArticleStart.includes("已停止") && reverseGate.ui.aFinal.cancelNotice === true
    && reverseGate.ui.aFinal.scopePresent === true && reverseGate.ui.aFinal.noStopControl === true
    && !reverseGate.ui.aFinal.input.includes(" Value:") && reverseGate.ui.aFinal.ownTestDraftCleared === true
    && reverseGate.ui.refillMatches === true && reverseGate.ui.refilledQuestionSubmitted === false,
  "history showed stopped A and completed B; A refill matched the original question exactly and was cleared without a third submit");
addCheck("reverse-stop acceptance is bounded to two submits and the same existing build without broadening remaining gates",
  backgroundReverseStop?.boundaries?.modelSubmissions === 2 && backgroundReverseStop.boundaries.institutionSearches === 0
    && backgroundReverseStop.boundaries.downloads === 0 && backgroundReverseStop.boundaries.imports === 0
    && backgroundReverseStop.boundaries.automaticRetries === 0 && backgroundReverseStop.boundaries.directUserDatabaseWrites === false
    && backgroundReverseStop.boundaries.compilation === false && backgroundReverseStop.boundaries.restartDuringNative === false
    && backgroundReverseStop.runtime?.sameDesktopDuringNative === true && backgroundReverseStop.runtime.desktopPid === 125336
    && backgroundReverseStop.runtime.exeSha256 === backgroundNaturalCompletion.runtime.exeSha256
    && backgroundReverseStop.validation?.targetedStopA === "PASS_BOUNDED"
    && ["authenticationAndApprovalWait", "crossLibraryOrProject", "fullAnswerQuality", "performance"]
      .every(gate => backgroundReverseStop.validation[gate] === "UNVERIFIED")
    && backgroundReverseStop.validation.visual === "DEFERRED_NOT_ACCEPTED"
    && backgroundReverseStop.validation.allParallelAcceptanceComplete === false && backgroundReverseStop.validation.stage8OrM4Complete === false,
  "an already-stopped desktop/Vite was launched only before native testing; no compile, login cleanup, new quotas or other process termination");
for (const name of ["PROJECT.md", "ROADMAP.md", "STATUS.md"]) {
  requireText(name, "sidera-agent-background-conversations-reverse-stop-native-acceptance-2026-10-17.json", "bounded reverse-stop gate linked without declaring the stage or visual acceptance complete");
}

const approvalWaitA = backgroundDualActiveMessages(backgroundApprovalWait?.sessions?.a);
const approvalWaitB = backgroundDualActiveMessages(backgroundApprovalWait?.sessions?.b);
const approvalWaitGate = backgroundApprovalWait?.native;
addCheck("approval-wait supplement changes only exact documentation successors and keeps all production and earlier evidence immutable",
  backgroundApprovalWait?.productionSourceChanged === false && backgroundApprovalWait.historicalFailuresRewritten === false
    && backgroundApprovalWait.sourceRevisions?.length === backgroundDualActiveRevisionPaths.size
    && backgroundApprovalWait.sourceRevisions.every(item => backgroundApprovalWaitSupersedes(item.path, item.previousSha256, item.currentSha256))
    && Object.keys(backgroundApprovalWait.sourceFingerprints ?? {}).length === 22
    && Object.entries(backgroundApprovalWait.sourceFingerprints ?? {}).every(([file, hash]) => fs.existsSync(path.join(root, file))
      && (() => {
        const actual = historicalSourceHash(file);
        return actual === hash || approvalExecutionSupersedes(file, hash, actual);
      })()
      && (backgroundDualActiveRevisionPaths.has(file) || backgroundReverseStop.sourceFingerprints?.[file] === hash)),
  "this is a native approval-wait/cancel supplement, not a production permission or authentication change");
addCheck("a real B write request remains unanswered across A's complete independent read before being cancelled without execution",
  approvalWaitA?.length === 6 && approvalWaitB?.length === 4
    && approvalWaitA.filter(item => item.message?.role === "user").length === 1
    && approvalWaitB.filter(item => item.message?.role === "user").length === 1
    && approvalWaitA.at(-1).message?.stopReason === "stop" && approvalWaitB.at(-1).message?.stopReason === "aborted"
    && approvalWaitB[1].message?.content?.filter(item => item.type === "toolCall").length === 1
    && approvalWaitB[1].message.content.some(item => item.type === "toolCall" && item.name === "sidera_write_file"
      && item.arguments.path === approvalWaitGate?.target.path && item.arguments.content === "SIDERA_APPROVAL_WAIT_20261017_B"
      && item.arguments.overwrite === false)
    && approvalWaitB[2].message?.role === "toolResult" && approvalWaitB[2].message.isError === true
    && approvalWaitB[2].message.content.some(item => item.type === "text" && item.text.includes("SIDERA_TOOL_BRIDGE_ABORTED"))
    && Date.parse(approvalWaitB[1].timestamp) < Date.parse(approvalWaitGate.approvalFirstObservedAt)
    && Date.parse(approvalWaitGate.approvalFirstObservedAt) < Date.parse(approvalWaitA[0].timestamp)
    && Date.parse(approvalWaitA.at(-1).timestamp) < Date.parse(approvalWaitGate.approvalRestoredAfterACompletionAt)
    && Date.parse(approvalWaitGate.approvalRestoredAfterACompletionAt) < Date.parse(approvalWaitGate.stopBClickedAt)
    && Date.parse(approvalWaitGate.stopBClickedAt) <= Date.parse(approvalWaitB.at(-1).timestamp)
    && approvalWaitGate.approvalDecisionClicks === 0 && approvalWaitGate.stopClicks === 1,
  "actual append-only Pi messages and native pending observations bracket A's entire turn; bridge-aborted is not user rejection or write success");
addCheck("native approval cards and history stay with B while A draft scope and idle state remain independent",
  approvalWaitGate?.ui.bBefore?.approvalPresent === true && approvalWaitGate.ui.bRestored?.approvalPresent === true
    && approvalWaitGate.ui.bRestored.targetMatches === true && approvalWaitGate.ui.bRestored.scopePresent === false
    && approvalWaitGate.ui.bRestored.referenceButtons === 0
    && approvalWaitGate.ui.aBefore?.approvalPresent === false && approvalWaitGate.ui.aBefore.draftMatches === true
    && approvalWaitGate.ui.aBefore.scopePresent === true
    && approvalWaitGate.ui.bFinal?.approvalPresent === false && approvalWaitGate.ui.bFinal.lastArticle.includes("已停止")
    && approvalWaitGate.ui.bFinal.scopePresent === false && approvalWaitGate.ui.bFinal.referenceButtons === 0
    && approvalWaitGate.ui.bFinal.stopControls.length === 0 && !approvalWaitGate.ui.bFinal.input.includes(" Value:")
    && approvalWaitGate.ui.aFinal?.lastArticleStart.includes("回答完成") && approvalWaitGate.ui.aFinal.approvalPresent === false
    && approvalWaitGate.ui.aFinal.scopePresent === true && approvalWaitGate.ui.aFinal.lastReferences.length === 2
    && approvalWaitGate.ui.aFinal.stopControls.length === 0 && !approvalWaitGate.ui.aFinal.input.includes(" Value:")
    && approvalWaitGate.target.existedBefore === false && approvalWaitGate.target.existedDuring === false
    && approvalWaitGate.target.existedAfter === false && !fs.existsSync(path.join(root, approvalWaitGate.target.relativePath)),
  "pending owner, restored draft and exact target were observed natively; final target absence is checked read-only, no approval buttons were clicked");
addCheck("A retains two newly verified historical citations while cancelled B has no output or citations",
  backgroundApprovalWait?.savedTurns?.some(turn => turn.id === backgroundApprovalWait.sessions.a.turnId
    && turn.conversationId === backgroundApprovalWait.sessions.a.conversationId && turn.status === "complete"
    && turn.markdownChars === 724 && turn.evidenceGateStatus === "evidence-verified" && turn.references?.length === 2
    && turn.references.every(ref => approvalWaitGate.references.some(item => item.index === ref.citationIndex && item.evidenceId === ref.entityId)))
    && backgroundApprovalWait.savedTurns.some(turn => turn.id === backgroundApprovalWait.sessions.b.turnId
      && turn.conversationId === backgroundApprovalWait.sessions.b.conversationId && turn.status === "cancelled"
      && turn.markdownChars === 0 && turn.evidenceGateStatus === "invalid" && turn.references?.length === 0)
    && approvalWaitGate.references?.length === 2 && approvalWaitGate.references.every(ref => ref.fullAbstractVisible === true
      && ref.observed.some(line => line.includes(ref.title)) && ref.observed.some(line => line.includes(ref.doi))
      && ref.observed.some(line => line.includes(ref.observedCaptureLabel))
      && ref.observed.some(line => line.includes("历史摘要快照，不是本次重新检索")))
    && backgroundApprovalWait.sessions.a.readResults.every(item => item.turnContext?.messageId === backgroundApprovalWait.sessions.a.turnId
      && item.turnContext.freshSearchCount === 0),
  "both new A citations were opened, retaining original DOI/capture identity; B did not borrow the online scope or evidence");
addCheck("approval-wait gate neither executes system actions nor upgrades authentication decision-resume or performance acceptance",
  backgroundApprovalWait?.boundaries?.modelSubmissions === 2 && backgroundApprovalWait.boundaries.institutionSearches === 0
    && backgroundApprovalWait.boundaries.downloads === 0 && backgroundApprovalWait.boundaries.imports === 0
    && backgroundApprovalWait.boundaries.approvalButtonClicks === 0 && backgroundApprovalWait.boundaries.rejectionButtonClicks === 0
    && backgroundApprovalWait.boundaries.actualSystemToolWrites === 0 && backgroundApprovalWait.boundaries.shellCommandsRequested === 0
    && backgroundApprovalWait.boundaries.compilation === false && backgroundApprovalWait.boundaries.developmentRestart === false
    && backgroundApprovalWait.boundaries.directUserDatabaseWrites === false && backgroundApprovalWait.boundaries.credentialsHandled === false
    && backgroundApprovalWait.validation?.approvalWaitIsolationAndCancel === "PASS_BOUNDED"
    && ["approvalExecutionResume", "explicitRejectionResume", "lateApprovalReplay", "institutionAuthenticationWait", "crossLibraryOrProject", "fullAnswerQuality", "performance"]
      .every(gate => backgroundApprovalWait.validation[gate] === "UNVERIFIED")
    && backgroundApprovalWait.validation.visual === "DEFERRED_NOT_ACCEPTED"
    && backgroundApprovalWait.validation.stage8OrM4Complete === false,
  "two necessary submits only; native wait/cancel is not native approval, explicit rejection or manual login completion");
for (const name of ["PROJECT.md", "ROADMAP.md", "STATUS.md"]) {
  requireText(name, "sidera-agent-background-conversations-approval-wait-native-acceptance-2026-10-17.json", "bounded approval-wait isolation/cancel linked with decision-resume and login gates unverified");
}

const approvalExecutionMessages = backgroundDualActiveMessages(approvalExecution?.sessions?.b);
const approvalExecutionGate = approvalExecution?.native;
const approvalExecutionCall = approvalExecutionMessages?.[1]?.message?.content?.find(item => item.type === "toolCall");
let approvalExecutionReceipt = null;
try {
  const text = approvalExecutionMessages?.[2]?.message?.content?.find(item => item.type === "text")?.text;
  if (text) approvalExecutionReceipt = JSON.parse(text);
} catch { /* Missing or malformed native receipts fail the checks below. */ }
addCheck("approval execution advances only four exact documentation successors while preserving prior native checkpoints",
  approvalExecution?.status === "NATIVE_APPROVAL_EXECUTION_PASS_BOUNDED"
    && approvalExecution.productionSourceChanged === false && approvalExecution.historicalFailuresRewritten === false
    && approvalExecution.sourceRevisions?.length === backgroundDualActiveRevisionPaths.size
    && approvalExecution.sourceRevisions.every(item => approvalExecutionSupersedes(item.path, item.previousSha256, item.currentSha256))
    && Object.keys(approvalExecution.sourceFingerprints ?? {}).length === 22
    && Object.entries(approvalExecution.sourceFingerprints ?? {}).every(([file, hash]) => fs.existsSync(path.join(root, file))
      && (() => {
        const actual = historicalSourceHash(file);
        return actual === hash || rejectionExecutionSupersedes(file, hash, actual);
      })()
      && (backgroundDualActiveRevisionPaths.has(file) || backgroundApprovalWait.sourceFingerprints?.[file] === hash))
    && [approvalExecution.preflight, approvalExecution.pendingCheckpoint].every(item => item?.path
      && fs.existsSync(path.join(root, item.path))
      && createHash("sha256").update(fs.readFileSync(path.join(root, item.path))).digest("hex") === item.sha256),
  "the low-memory preflight and unanswered native request remain immutable; this gate changes no production source");
addCheck("one native write request receives exactly one matching successful receipt and then finishes normally",
  approvalExecutionMessages?.length === 4
    && approvalExecutionMessages.filter(item => item.message?.role === "user").length === 1
    && approvalExecutionMessages[1].message?.stopReason === "toolUse"
    && approvalExecutionMessages[1].message.content.filter(item => item.type === "toolCall").length === 1
    && approvalExecutionCall?.name === "sidera_write_file" && approvalExecutionCall.id === approvalExecutionGate?.toolCallId
    && approvalExecutionCall.arguments?.path === approvalExecutionGate.target.path
    && approvalExecutionCall.arguments.content === "SIDERA_APPROVAL_EXECUTE_20261017_B"
    && approvalExecutionCall.arguments.overwrite === false
    && approvalExecutionMessages[2].message?.role === "toolResult"
    && approvalExecutionMessages[2].message.toolName === "sidera_write_file"
    && approvalExecutionMessages[2].message.toolCallId === approvalExecutionCall.id
    && approvalExecutionMessages[2].message.isError === false
    && approvalExecutionReceipt?.bytesWritten === 34
    && approvalExecutionReceipt.path?.replace(/\\+/g, "/").replace(/^\/\?\//, "") === approvalExecutionGate.target.path
    && approvalExecutionMessages[3].message?.stopReason === "stop"
    && approvalExecutionMessages.every((item, index) => Date.parse(item.timestamp)
      === Date.parse([approvalExecutionGate.startedAt, approvalExecutionGate.toolRequestedAt,
        approvalExecutionGate.toolResultAt, approvalExecutionGate.completedAt][index])),
  "actual append-only Pi messages prove the bounded request-result-completion sequence, not all replay schedules");
addCheck("the manually approved new diagnostic file contains only the exact 34-byte marker without overwriting",
  approvalExecutionGate?.userReportedDecision === "approved" && approvalExecutionGate.assistantApprovalClicks === 0
    && approvalExecutionGate.target.existedBefore === false && approvalExecutionGate.target.existedDuringPending === false
    && approvalExecutionGate.target.existsAfter === true && approvalExecutionGate.target.overwriteRequested === false
    && approvalExecutionGate.target.retainedForAudit === true && approvalExecutionGate.target.exactContent === true
    && approvalExecutionGate.target.bytes === 34
    && fs.existsSync(path.join(root, approvalExecutionGate.target.relativePath))
    && fs.readFileSync(path.join(root, approvalExecutionGate.target.relativePath), "utf8") === "SIDERA_APPROVAL_EXECUTE_20261017_B"
    && createHash("sha256").update(fs.readFileSync(path.join(root, approvalExecutionGate.target.relativePath))).digest("hex")
      === approvalExecutionGate.target.sha256,
  "the human made the permission decision; the assistant only read the resulting file and did not delete it");
addCheck("approval completion clears B while A retains its own scope answer and verified citations",
  approvalExecution?.sessions?.a?.bytes === approvalExecution?.sessions?.a?.baselineBytes
    && approvalExecution.sessions.a.sha256 === approvalExecution.sessions.a.baselineSha256
    && fs.existsSync(path.join(root, approvalExecution.sessions.a.path))
    && createHash("sha256").update(fs.readFileSync(path.join(root, approvalExecution.sessions.a.path))
      .subarray(0, approvalExecution.sessions.a.bytes)).digest("hex") === approvalExecution.sessions.a.sha256
    && approvalExecution.savedStoreRead?.mode === "ro" && approvalExecution.savedStoreRead.queryOnly === true
    && approvalExecution.savedTurns?.some(turn => turn.conversationId === approvalExecution.sessions.b.conversationId
      && turn.status === "complete" && turn.markdownChars === 32 && turn.references?.length === 0
      && turn.evidenceGateStatus === "undecided")
    && approvalExecution.savedTurns.some(turn => turn.conversationId === approvalExecution.sessions.a.conversationId
      && turn.status === "complete" && turn.markdownChars === 724 && turn.references?.length === 2
      && turn.evidenceGateStatus === "evidence-verified")
    && approvalExecutionGate.ui.bAfter?.lastArticle.includes("回答完成")
    && approvalExecutionGate.ui.bAfter.lastArticle.includes("写入成功")
    && approvalExecutionGate.ui.bAfter.approvalPresent === false && approvalExecutionGate.ui.bAfter.scopePresent === false
    && approvalExecutionGate.ui.bAfter.referenceButtons === 0 && approvalExecutionGate.ui.bAfter.stopControls?.length === 0
    && !approvalExecutionGate.ui.bAfter.input.includes(" Value:")
    && approvalExecutionGate.ui.aAfter?.lastArticle.includes("回答完成")
    && approvalExecutionGate.ui.aAfter.scopePresent === true && approvalExecutionGate.ui.aAfter.approvalPresent === false
    && approvalExecutionGate.ui.aAfter.lastReferenceButtons?.length === 2
    && approvalExecutionGate.ui.aAfter.stopControls?.length === 0 && !approvalExecutionGate.ui.aAfter.input.includes(" Value:"),
  "native return navigation and read-only saved metadata agree; the ordinary write answer is not literature evidence");
addCheck("one approved write does not promote rejection replay authentication quality or performance acceptance",
  approvalExecution?.boundaries?.modelSubmissions === 1 && approvalExecution.boundaries.systemToolRequests === 1
    && approvalExecution.boundaries.actualSystemToolWrites === 1 && approvalExecution.boundaries.automaticRetries === 0
    && approvalExecution.boundaries.approvalButtonClicksByAssistant === 0 && approvalExecution.boundaries.rejectionButtonClicksByAssistant === 0
    && ["shellCommandsRequested", "institutionSearches", "downloads", "imports"].every(key => approvalExecution.boundaries[key] === 0)
    && ["compilation", "developmentRestart", "credentialsHandled", "loginOrCacheCleared", "productionCodeOrCssEdited",
      "otherProcessesTerminated", "newUsageLimitsAdded", "directUserDatabaseWrites", "commitsPushesOrPackages"]
      .every(key => approvalExecution.boundaries[key] === false)
    && approvalExecution.validation?.approvalExecutionResume === "PASS_BOUNDED"
    && ["explicitRejectionResume", "lateApprovalReplay", "institutionAuthenticationWait", "crossLibraryOrProject",
      "fullAnswerQuality", "performance"].every(key => approvalExecution.validation[key] === "UNVERIFIED")
    && approvalExecution.validation.visual === "DEFERRED_NOT_ACCEPTED"
    && approvalExecution.validation.allParallelAcceptanceComplete === false && approvalExecution.validation.stage8OrM4Complete === false,
  "one human-approved diagnostic create only; permission controls are not automated and further gates remain separate");
for (const name of ["PROJECT.md", "ROADMAP.md", "STATUS.md"]) {
  requireText(name, "sidera-agent-approval-execution-native-acceptance-2026-10-17.json", "bounded human-approved execution and remaining rejection gates linked");
}

const rejectionMessages = backgroundDualActiveMessages(rejectionExecution?.sessions?.b);
const rejectionGate = rejectionExecution?.native;
const rejectionCall = rejectionMessages?.[1]?.message?.content?.find(item => item.type === "toolCall");
const rejectionText = item => item?.message?.content?.filter(part => part.type === "text").map(part => part.text).join("");
addCheck("explicit rejection advances only exact documentation successors and retains dated approval and pending evidence",
  rejectionExecution?.status === "NATIVE_EXPLICIT_REJECTION_FOLLOWUP_PASS_BOUNDED"
    && rejectionExecution.productionSourceChanged === false && rejectionExecution.historicalFailuresRewritten === false
    && rejectionExecution.sourceRevisions?.length === backgroundDualActiveRevisionPaths.size
    && rejectionExecution.sourceRevisions.every(item => rejectionExecutionSupersedes(item.path, item.previousSha256, item.currentSha256))
    && Object.keys(rejectionExecution.sourceFingerprints ?? {}).length === 22
    && Object.entries(rejectionExecution.sourceFingerprints ?? {}).every(([file, hash]) => fs.existsSync(path.join(root, file))
      && historicalSourceHash(file) === hash
      && (backgroundDualActiveRevisionPaths.has(file) || approvalExecution.sourceFingerprints?.[file] === hash))
    && [rejectionExecution.predecessor, rejectionExecution.pendingCheckpoint, rejectionExecution.clarificationCheckpoint]
      .every(item => item?.path && fs.existsSync(path.join(root, item.path))
        && createHash("sha256").update(fs.readFileSync(path.join(root, item.path))).digest("hex") === item.sha256),
  "only four documentation/audit paths advance; production files and earlier records remain exact");
addCheck("a human rejection returns one matching rejection receipt rather than cancellation or successful execution",
  rejectionMessages?.length === 6 && rejectionMessages.filter(item => item.message?.role === "user").length === 2
    && rejectionMessages[1].message?.stopReason === "toolUse"
    && rejectionMessages.flatMap(item => item.message?.content ?? []).filter(item => item.type === "toolCall").length === 1
    && rejectionCall?.name === "sidera_write_file" && rejectionCall.id === rejectionGate?.toolCallId
    && rejectionCall.arguments?.path === rejectionGate.target.path && rejectionCall.arguments.overwrite === false
    && rejectionCall.arguments.content === "SIDERA_APPROVAL_REJECT_20261019_B"
    && rejectionMessages[2].message?.role === "toolResult" && rejectionMessages[2].message.toolCallId === rejectionCall.id
    && rejectionMessages[2].message.toolName === "sidera_write_file" && rejectionMessages[2].message.isError === true
    && rejectionText(rejectionMessages[2]) === "SIDERA_TOOL_REJECTED_BY_USER"
    && rejectionMessages[3].message?.stopReason === "stop" && rejectionGate.userReportedDecision === "rejected"
    && rejectionGate.assistantApprovalClicks === 0 && rejectionGate.assistantRejectionClicks === 0,
  "the trusted human decision agrees with the actual append-only request and receipt");
addCheck("the fresh rejected target never appears and both previously approved diagnostic markers remain unchanged",
  rejectionGate?.target.existedBefore === false && rejectionGate.target.existedDuringPending === false
    && rejectionGate.target.existsAfter === false && !fs.existsSync(path.join(root, rejectionGate.target.relativePath))
    && rejectionExecution.previousFiles?.length === 2 && rejectionExecution.previousFiles.every(item => item.matches === true
      && fs.existsSync(path.join(root, item.path)) && fs.statSync(path.join(root, item.path)).size === item.bytes
      && createHash("sha256").update(fs.readFileSync(path.join(root, item.path))).digest("hex") === item.sha256),
  "no cleanup simulates a rejection and no existing file is reused or overwritten");
addCheck("rejection finishes and exactly one no-tool follow-up completes in the same B conversation",
  rejectionMessages?.[4]?.message?.role === "user" && rejectionMessages?.[5]?.message?.role === "assistant"
    && rejectionMessages[5].message.stopReason === "stop"
    && rejectionText(rejectionMessages[5]) === "拒绝后本会话仍可继续提问。"
    && rejectionExecution.savedStoreRead?.mode === "ro" && rejectionExecution.savedStoreRead.queryOnly === true
    && [33, 13].every(chars => rejectionExecution.savedTurns?.some(turn => turn.conversationId === rejectionExecution.sessions.b.conversationId
      && turn.status === "complete" && turn.markdownChars === chars && turn.references?.length === 0
      && turn.evidenceGateStatus === "undecided"))
    && [rejectionGate.ui.afterReject, rejectionGate.ui.afterFollowup, rejectionGate.ui.bAfter].every(ui =>
      ui?.lastArticle.includes("回答完成") && ui.approvalPresent === false && ui.stopControls?.length === 0
      && !ui.input.includes(" Value:")),
  "normal completion and native idle UI agree with read-only saved metadata, not a fabricated model claim");
addCheck("A retains its exact source and verified answer while cross-restart scope restoration is not promoted",
  rejectionExecution?.sessions?.a?.bytes === rejectionExecution?.sessions?.a?.baselineBytes
    && rejectionExecution.sessions.a.sha256 === rejectionExecution.sessions.a.baselineSha256
    && createHash("sha256").update(fs.readFileSync(path.join(root, rejectionExecution.sessions.a.path))).digest("hex") === rejectionExecution.sessions.a.sha256
    && rejectionExecution.savedTurns?.some(turn => turn.conversationId === rejectionExecution.sessions.a.conversationId
      && turn.status === "complete" && turn.markdownChars === 724 && turn.references?.length === 2
      && turn.evidenceGateStatus === "evidence-verified")
    && rejectionGate.ui.aAfter?.lastReferenceButtons?.length === 2 && rejectionGate.ui.aAfter.approvalPresent === false
    && rejectionGate.ui.aAfter.stopControls?.length === 0 && !rejectionGate.ui.aAfter.input.includes(" Value:")
    && rejectionExecution.validation.crossRestartScopeRestoration === "UNVERIFIED",
  "current A has no online-scope badge after restart; no pre-rejection same-runtime scope comparison was captured");
addCheck("bounded rejection does not promote replay authentication cross-library quality visual or performance gates",
  rejectionExecution?.boundaries?.modelSubmissions === 2 && rejectionExecution.boundaries.systemToolRequests === 1
    && rejectionExecution.boundaries.actualSystemToolWrites === 0 && rejectionExecution.boundaries.automaticRetries === 0
    && rejectionExecution.boundaries.permissionButtonClicksByAssistant === 0
    && ["shellCommandsRequested", "institutionSearches", "downloads", "imports"].every(key => rejectionExecution.boundaries[key] === 0)
    && ["compilation", "credentialsHandled", "loginOrCacheCleared", "productionCodeOrCssEdited", "otherProcessesTerminated",
      "newUsageLimitsAdded", "directUserDatabaseWrites", "commitsPushesOrPackages"].every(key => rejectionExecution.boundaries[key] === false)
    && rejectionExecution.validation.explicitRejectionResume === "PASS_BOUNDED"
    && rejectionExecution.validation.nextTurnAfterRejection === "PASS_BOUNDED"
    && ["lateApprovalReplay", "institutionAuthenticationWait", "crossLibraryOrProject", "fullAnswerQuality", "performance"]
      .every(key => rejectionExecution.validation[key] === "UNVERIFIED")
    && rejectionExecution.validation.visual === "DEFERRED_NOT_ACCEPTED"
    && rejectionExecution.validation.allParallelAcceptanceComplete === false && rejectionExecution.validation.stage8OrM4Complete === false,
  "existing development started without a build; no production changes or automatic permission decisions");
for (const name of ["PROJECT.md", "ROADMAP.md", "STATUS.md"]) {
  requireText(name, "sidera-agent-rejection-native-acceptance-2026-10-19.json", "human rejection and continued conversation linked with remaining gates");
}

addCheck("remaining acceptance records exact new source and does not upgrade undeployed native gates",
  remainingAcceptance?.status === "IMPLEMENTED_LOCAL_CHECKS_PASS_NATIVE_PENDING"
    && remainingAcceptance.historicalFailuresRewritten === false
    && remainingAcceptance.sourceRevisions?.length === remainingHistoryPaths.size
    && remainingAcceptance.sourceRevisions.every(item => historicalSourceHash(item.path, item.currentSha256) === item.previousSha256)
    && Object.entries(remainingAcceptance.sourceFingerprints ?? {}).every(([file, hash]) => fs.existsSync(path.join(root, file))
      && remainingBuildPreviousDocumentationHash(file,
        createHash("sha256").update(fs.readFileSync(path.join(root, file))).digest("hex")) === hash)
    && remainingAcceptance.localChecks?.bridge?.passed === 75 && remainingAcceptance.localChecks?.institutionCore?.passed === 25
    && remainingAcceptance.localChecks?.workspaceMemory?.passed === 23 && remainingAcceptance.localChecks?.background?.passed === 39
    && remainingAcceptance.localChecks?.typescript === "PASS"
    && ["desktopBuild", "nativeProjectLibrary", "nativeAuthentication", "fullAnswerQuality", "performance"]
      .every(key => remainingAcceptance.gates?.[key] === "UNVERIFIED")
    && remainingAcceptance.gates?.stage8OrM4Complete === false,
  "raw new sources are checked separately; exact historical succession does not upgrade frozen native, quality or performance gates");
for (const name of ["PROJECT.md", "ROADMAP.md", "STATUS.md"]) {
  requireText(name, "sidera-remaining-functional-acceptance-2026-10-19.json", "remaining five-batch acceptance and undeployed gates linked");
}

addCheck("remaining development has a new exact EXE and guarded build, not inherited model or full native acceptance",
  remainingBuildCheckpointMatches
    && remainingBuild.status === "DEVELOPMENT_BUILD_PASS_ISOLATED_STARTUP_PASS_MODEL_CONFIGURATION_PENDING"
    && remainingBuild.previousVerification?.sha256 === "e00407f523694cb045dc28e4afc6ecce4ec7a2c89a1a01641f291dafcf0d7af0"
    && fs.existsSync(path.join(root, remainingBuild.previousVerification.path))
    && createHash("sha256").update(fs.readFileSync(path.join(root, remainingBuild.previousVerification.path))).digest("hex") === remainingBuild.previousVerification.sha256
    && remainingBuild.sourceRevisions?.length === remainingBuildDocumentationPaths.size
    && new Set(remainingBuild.sourceRevisions.map(item => item.path)).size === remainingBuildDocumentationPaths.size
    && remainingBuild.sourceRevisions.every(item => remainingBuildDocumentationPaths.has(item.path)
      && item.predecessor === remainingBuildPredecessor
      && item.previousSha256 === remainingAcceptance.sourceFingerprints[item.path]
      && item.currentSha256 === remainingBuild.sourceFingerprints[item.path])
    && Object.entries(remainingAcceptance.sourceFingerprints).every(([file, hash]) =>
      remainingBuildDocumentationPaths.has(file) || remainingBuild.sourceFingerprints[file] === hash)
    && Object.entries(remainingBuild.sourceFingerprints ?? {}).length === Object.keys(remainingAcceptance.sourceFingerprints).length
    && Object.entries(remainingBuild.sourceFingerprints).every(([file, hash]) => fs.existsSync(path.join(root, file))
      && remainingWorkspaceNativePreviousDocumentationHash(file,
        createHash("sha256").update(fs.readFileSync(path.join(root, file))).digest("hex")) === hash)
    && remainingBuild.build.logs?.length === 3 && remainingBuild.build.logs.every(log => fs.existsSync(path.join(root, log.path))
      && fs.statSync(path.join(root, log.path)).size === log.bytes
      && createHash("sha256").update(fs.readFileSync(path.join(root, log.path))).digest("hex") === log.sha256)
    && (() => { const receipt = JSON.parse(fs.readFileSync(path.join(root, remainingBuild.build.logs[2].path), "utf8").trim().split(/\r?\n/).at(-1));
      return receipt.ExitCode === 0 && receipt.StoppedForMemory === false && receipt.LowestAvailableGiB >= 2
        && receipt.ElapsedSeconds === remainingBuild.build.elapsedSeconds; })()
    && remainingBuild.build.offline === true && remainingBuild.build.jobs === 1
    && remainingBuild.build.startGiB === 6 && remainingBuild.build.stopGiB === 2
    && remainingBuild.build.startAvailableGiB >= 6 && remainingBuild.build.lowestAvailableGiB >= 2
    && remainingBuild.build.automaticRetries === 0 && remainingBuild.build.newDependencyDownloads === 0
    && remainingBuild.build.guardSha256 === developmentMemoryPolicyPreviousHash(remainingBuild.build.guard,
      createHash("sha256").update(fs.readFileSync(path.join(root, remainingBuild.build.guard))).digest("hex"))
    && remainingBuild.startup.exeSha256 !== remainingBuild.preflight.oldExeSha256
    && fs.existsSync(path.join(root, remainingBuild.startup.exePath))
    && readingMaintenanceHistoricalExeHash(remainingBuild.startup.exePath,
      createHash("sha256").update(fs.readFileSync(path.join(root, remainingBuild.startup.exePath))).digest("hex")) === remainingBuild.startup.exeSha256
    && remainingBuild.startup.mainWebviewProfileFlagObserved === true
    && remainingBuild.startup.institutionProfileNative === "UNVERIFIED_NOT_INITIALIZED"
    && remainingBuild.nativeIdentityChecks?.status === "PASS_BOUNDED_IDLE_IDENTITY_ONLY"
    && [remainingBuild.nativeIdentityChecks.libraryA, remainingBuild.nativeIdentityChecks.libraryB]
      .every(library => library.paperCount === 2 && library.v20Snapshots === 0)
    && remainingBuild.boundaries.modelSubmissions === 0 && remainingBuild.boundaries.institutionRequests === 0
    && remainingBuild.boundaries.credentialsHandled === false && remainingBuild.boundaries.assistantPermissionClicks === 0
    && remainingBuild.boundaries.formalLibraryOrV20Changed === false
    && ["nativeDraftScopeAndRunningWork", "nativeAuthentication", "fullAnswerQuality", "performance"]
      .every(gate => remainingBuild.gates[gate] === "UNVERIFIED")
    && remainingBuild.gates.visual === "DEFERRED_NOT_ACCEPTED",
  "closed build logs and exact later EXE/source succession agree; old idle identity observations do not establish acceptance of the new executable");
for (const name of ["PROJECT.md", "ROADMAP.md", "STATUS.md"]) {
  requireText(name, "sidera-remaining-development-update-2026-10-20.json", "new isolated build and pending human configuration linked");
}

addCheck("remaining native draft and metadata scope observations keep task/authentication/quality gates separate",
  remainingWorkspaceNativeCheckpointMatches
    && remainingWorkspaceNative.status === "NATIVE_RUNTIME_DRAFT_AND_METADATA_SCOPE_PASS_BOUNDED_REMAINING_GATES_PENDING"
    && remainingWorkspaceNative.desktop.pid === 42940
    && remainingWorkspaceNative.desktop.exeSha256 === remainingBuild.startup.exeSha256
    && ["conversationDrafts", "projectDrafts", "libraryDrafts", "projectMetadataScope", "libraryMetadataScope", "localPaperCitationOpen"]
      .every(key => remainingWorkspaceNative.gates[key] === "PASS_BOUNDED")
    && remainingWorkspaceNative.gates.starFocusDiagnostic === "FAIL"
    && remainingWorkspaceNative.failedPrecondition.projectB.status === "FAIL"
    && remainingWorkspaceNative.failedPrecondition.projectB.retryCount === 0
    && ["nativeRunningWorkAndApprovals", "invalidPdfOrHotspotScope", "restartNonPersistence", "nativeAuthentication", "fullAnswerQuality", "performance"]
      .every(key => remainingWorkspaceNative.gates[key] === "UNVERIFIED")
    && remainingWorkspaceNative.gates.visual === "DEFERRED_NOT_ACCEPTED"
    && remainingWorkspaceNative.gates.stage8OrM4Complete === false
    && remainingWorkspaceNative.boundaries.modelSubmissions === 2 && remainingWorkspaceNative.boundaries.providerTurns === 1
    && remainingWorkspaceNative.boundaries.institutionRequests === 0
    && remainingWorkspaceNative.boundaries.credentialsHandled === false
    && remainingWorkspaceNative.boundaries.assistantPermissionClicks === 0
    && remainingWorkspaceNative.boundaries.newCompilations === 0
    && remainingWorkspaceNative.boundaries.newDesktopStarts === 0
    && remainingWorkspaceNative.boundaries.formalLibraryOrV20Changed === false
    && remainingWorkspaceNative.finalState.scopeLabel === "论文 · Acceptance library A / project A · 题录/摘要"
    && remainingWorkspaceNative.finalState.busyControlPresent === false
    && remainingWorkspaceNative.finalState.approvalCardPresent === false,
  "bounded real UI observations retain missing-project-credential failure and misleading star-focus diagnostic; no broader native acceptance inferred");
addCheck("remaining local fixture trace searched read and finalized one exact synthetic record",
  (() => {
    const trace = remainingWorkspaceNative?.localPaperTrace;
    if (!trace || !fs.existsSync(path.join(root, trace.path))
      || fs.statSync(path.join(root, trace.path)).size !== trace.bytes
      || createHash("sha256").update(fs.readFileSync(path.join(root, trace.path))).digest("hex") !== trace.sha256) return false;
    const messages = fs.readFileSync(path.join(root, trace.path), "utf8").trim().split(/\r?\n/)
      .map(line => JSON.parse(line)).filter(item => item.type === "message").map(item => item.message);
    const results = messages.filter(item => item.role === "toolResult");
    if (JSON.stringify(results.map(item => item.toolName)) !== JSON.stringify([
      "sidera_search_local_papers", "sidera_get_papers_by_ids", "sidera_finalize_evidence",
    ]) || results.some(item => item.isError)) return false;
    const read = JSON.parse(results[1].content.find(item => item.type === "text").text);
    const finalized = JSON.parse(results[2].content.find(item => item.type === "text").text);
    return read.papers.length === 1 && read.papers[0].id === "acceptance-library-A-project-A"
      && read.papers[0].doi === "10.0000/sidera.acceptance.A.A"
      && finalized.accepted === 1 && finalized.references[0].entityId === read.papers[0].id
      && messages.filter(item => item.role === "assistant").at(-1)?.stopReason === "stop";
  })(),
  "original isolated Pi trace is checked raw; fixture-only citation does not establish Deep learning PDF or full answer-quality acceptance");
for (const name of ["PROJECT.md", "ROADMAP.md", "STATUS.md"]) {
  requireText(name, "sidera-remaining-workspace-native-acceptance-2026-10-21.json", "bounded runtime restoration and retained native failures linked");
}

addCheck("reference focus repair preserves original native failure and separately verifies frontend notice",
  referenceFocusRepairCheckpointMatches
    && remainingWorkspaceNative.gates.starFocusDiagnostic === "FAIL"
    && referenceFocusRepair.status === "IMPLEMENTED_LOCAL_AND_NATIVE_NOTICE_PASS_BOUNDED"
    && referenceFocusRepair.localChecks.beforeFix.exitCode === 1
    && referenceFocusRepair.localChecks.newBehavior.exitCode === 0 && referenceFocusRepair.localChecks.newBehavior.checks === 8
    && referenceFocusRepair.testMaintenance.previousSha256 === "c2cac9acbf848e8d102b29ab5fb617d96bcfc1ef4d3e796c798776446446ca4e"
    && referenceFocusRepair.testMaintenance.originalFailureRetained === true
    && referenceFocusRepair.localChecks.typescript.exitCode === 0
    && referenceFocusRepair.native.newNeutralNoticeVisible === true
    && referenceFocusRepair.native.oldCitationErrorVisible === false
    && referenceFocusRepair.native.exactPaperReaderOpened === true
    && referenceFocusRepair.desktop.exeSha256 === remainingBuild.startup.exeSha256
    && referenceFocusRepair.desktop.restarted === false && referenceFocusRepair.desktop.recompiled === false
    && referenceFocusRepair.frontend.recoveredExistingService === true && referenceFocusRepair.frontend.automaticPageReload === true
    && referenceFocusRepair.frontend.appLifetimeDraftsReset === true && referenceFocusRepair.frontend.historyRetained === true
    && referenceFocusRepair.boundaries.modelSubmissionsForNoticeVerification === 0
    && referenceFocusRepair.boundaries.credentialsHandled === false && referenceFocusRepair.boundaries.newBusinessLimits === false
    && referenceFocusRepair.gates.packagedFrontend === "UNVERIFIED"
    && referenceFocusRepair.gates.fullAnswerQuality === "UNVERIFIED" && referenceFocusRepair.gates.performance === "UNVERIFIED"
    && referenceFocusRepair.gates.stage8OrM4Complete === false
    && referenceFocusRepair.localCheckLogs.every(log => fs.existsSync(path.join(root, log.path))
      && fs.statSync(path.join(root, log.path)).size === log.bytes
      && createHash("sha256").update(fs.readFileSync(path.join(root, log.path))).digest("hex") === log.sha256),
  "new frontend source and bounded native notice are not a new desktop build, persisted draft design, all-scenario acceptance or rewritten failure");
addCheck("project change revokes a real pending write approval without a permission decision or target file",
  (() => {
    const e = projectApprovalCancellation;
    if (e?.status !== "PASS_BOUNDED_PROJECT_SWITCH_FROM_PENDING_APPROVAL"
      || e.predecessor.sha256 !== referenceFocusRepair.predecessor.sha256
      || e.request.modelSubmissions !== 1 || e.request.automaticRetries !== 0
      || e.boundaries.assistantPermissionClicks !== 0 || e.boundaries.actualFileWritesObserved !== 0
      || e.boundaries.targetDeletedToSimulateCancellation !== false
      || e.savedState.cancelledTurnRows !== 1 || e.savedState.assistantStatus !== "cancelled"
      || e.savedState.assistantCharacters !== 0 || e.savedState.evidenceGateStatus !== "invalid"
      || e.fileObservations.some(item => item.exists) || fs.existsSync(e.request.path)
      || e.gates.crossProjectPendingApproval !== "PASS_BOUNDED" || e.gates.crossLibraryPendingApproval !== "UNVERIFIED"
      || e.gates.stage8OrM4Complete !== false) return false;
    if (!Object.entries(e.sourceFingerprints).every(([file, hash]) => fs.existsSync(path.join(root, file))
      && createHash("sha256").update(fs.readFileSync(path.join(root, file))).digest("hex") === hash)
      || !fs.existsSync(path.join(root, e.trace.path)) || fs.statSync(path.join(root, e.trace.path)).size !== e.trace.bytes
      || createHash("sha256").update(fs.readFileSync(path.join(root, e.trace.path))).digest("hex") !== e.trace.sha256) return false;
    const messages = fs.readFileSync(path.join(root, e.trace.path), "utf8").trim().split(/\r?\n/)
      .map(line => JSON.parse(line)).filter(item => item.type === "message").map(item => item.message);
    const calls = messages.flatMap(item => item.content ?? []).filter(item => item.type === "toolCall");
    return calls.length === 1 && calls[0].name === "sidera_write_file" && calls[0].id === e.owner.toolCallId
      && calls[0].arguments.path === e.request.path && calls[0].arguments.overwrite === false
      && messages.filter(item => item.role === "toolResult").length === 0;
  })(),
  "pending intent, real UI, saved cancellation and unchanged target establish only one project-switch branch; no fabricated abort result or native replay test");
for (const name of ["PROJECT.md", "ROADMAP.md", "STATUS.md"]) {
  requireText(name, "sidera-agent-reference-focus-diagnostic-repair-2026-10-21.json", "frontend-only focus notice repair linked independently");
  requireText(name, "sidera-remaining-project-approval-cancellation-native-2026-10-21.json", "bounded pending approval project switch linked independently");
}

addCheck("library approval native evidence advances only the exact four documentation files",
  libraryApprovalDocumentationCheckpointMatches
    && Object.keys(libraryApprovalCancellation.productionFingerprints ?? {}).length === Object.keys(projectApprovalCancellation.sourceFingerprints).length
    && Object.entries(libraryApprovalCancellation.productionFingerprints).every(([file, hash]) => projectApprovalCancellation.sourceFingerprints[file] === hash
      && fs.existsSync(path.join(root, file))
      && createHash("sha256").update(fs.readFileSync(path.join(root, file))).digest("hex") === hash)
    && libraryApprovalCancellation.desktop.exeSha256 === remainingBuild.startup.exeSha256
    && libraryApprovalCancellation.desktop.restartedOrCompiled === false
    && libraryApprovalCancellation.resources.previousStopGiB === 1.915
    && libraryApprovalCancellation.resources.continuousMonitoring === false,
  "frozen reference repair, old project result, old native failures and low-memory stop are checked raw; no production fingerprint exemption");
addCheck("saving another isolated library revokes a real undecided approval without creating the target",
  (() => {
    const e = libraryApprovalCancellation;
    if (e?.status !== "PASS_BOUNDED_LIBRARY_SWITCH_FROM_PENDING_APPROVAL"
      || e.request.modelSubmissions !== 1 || e.request.automaticRetries !== 0
      || e.boundaries.assistantPermissionClicks !== 0 || e.boundaries.actualFileWritesObserved !== 0
      || e.boundaries.targetDeletedToSimulateCancellation !== false || e.boundaries.modelSubmissions !== 2
      || e.boundaries.credentialsHandled !== false || e.boundaries.institutionRequests !== 0
      || e.savedState.beforeLibrarySave.assistantStatus !== "streaming" || e.savedState.cancelledTurnRows !== 1
      || e.savedState.assistantStatus !== "cancelled" || e.savedState.assistantCharacters !== 0
      || e.savedState.entityRefs.length !== 0 || e.savedState.evidenceGateStatus !== "invalid"
      || e.savedState.libraryBMatchingTurnRows !== 0 || e.savedState.newTurnCountsAfter1800.libraryB !== 0
      || !e.nativeObservations.some(item => item.event === "save-library-b-while-approval-pending" && item.pendingBadgeVisibleImmediatelyBeforeSave === true)
      || !e.nativeObservations.some(item => item.event === "library-b-workbench-query" && item.title === "Acceptance library B / project A")
      || !e.nativeObservations.some(item => item.event === "library-b-agent" && item.approvalCardVisible === false && item.stopControlVisible === false && item.oldTargetVisible === false)
      || !e.nativeObservations.some(item => item.event === "returned-a-cancelled-no-approval" && item.stoppedVisible === true && item.approvalCardVisible === false)
      || e.fileObservations.some(item => item.exists) || fs.existsSync(e.request.path)
      || e.gates.crossLibraryPendingApproval !== "PASS_BOUNDED" || e.gates.stage8OrM4Complete !== false
      || e.gates.visual !== "DEFERRED_NOT_ACCEPTED" || e.gates.performance !== "UNVERIFIED"
      || e.finalState.approvalCardVisible !== false || e.finalState.stopControlVisible !== false) return false;
    if (!fs.existsSync(path.join(root, e.trace.path)) || fs.statSync(path.join(root, e.trace.path)).size !== e.trace.bytes
      || createHash("sha256").update(fs.readFileSync(path.join(root, e.trace.path))).digest("hex") !== e.trace.sha256) return false;
    const messages = fs.readFileSync(path.join(root, e.trace.path), "utf8").trim().split(/\r?\n/)
      .map(line => JSON.parse(line)).filter(item => item.type === "message").map(item => item.message);
    const calls = messages.flatMap(item => item.content ?? []).filter(item => item.type === "toolCall");
    return calls.length === 1 && calls[0].name === "sidera_write_file" && calls[0].id === e.owner.toolCallId
      && calls[0].arguments.path === e.request.path && calls[0].arguments.content === e.request.content
      && calls[0].arguments.overwrite === false && messages.filter(item => item.role === "toolResult").length === 0;
  })(),
  "pending in settings before save, native B-only query, one saved cancellation and absent file prove only this bounded library branch, not replay or a fabricated tool receipt");
addCheck("a naturally finished ordinary answer is not misclassified as workspace cancellation",
  (() => {
    const e = libraryApprovalCancellation;
    const attempt = e?.ordinaryGenerationAttempt;
    if (attempt?.status !== "UNVERIFIED_NOT_EXERCISED" || attempt.projectSwitchPerformed !== false
      || attempt.modelSubmissions !== 1 || attempt.automaticRetries !== 0 || attempt.savedStatus !== "complete"
      || attempt.submittedToSavedCompletionMs !== attempt.completedAtMs - attempt.submittedAtMs
      || e.gates.ordinaryGenerationWorkspaceExit !== "UNVERIFIED_NOT_EXERCISED"
      || e.gates.ordinaryGenerationLibraryExit !== "UNVERIFIED" || attempt.entityRefs.length !== 0
      || !attempt.events.some(item => item.event === "ordinary-stream-visible" && item.visibleText === true && item.approvalCard === false)
      || !attempt.events.some(item => item.event === "completed-before-project-switch" && item.projectSwitchPerformed === false)
      || !attempt.events.some(item => item.event === "final-original-scope-and-draft-restored" && item.draftExact === true && item.scopeExact === true)) return false;
    const trace = attempt.trace;
    if (!fs.existsSync(path.join(root, trace.path)) || fs.statSync(path.join(root, trace.path)).size !== trace.bytes
      || createHash("sha256").update(fs.readFileSync(path.join(root, trace.path))).digest("hex") !== trace.sha256) return false;
    const messages = fs.readFileSync(path.join(root, trace.path), "utf8").trim().split(/\r?\n/)
      .map(line => JSON.parse(line)).filter(item => item.type === "message").map(item => item.message);
    const assistants = messages.filter(item => item.role === "assistant");
    return assistants.length === 1 && assistants[0].stopReason === "stop"
      && assistants[0].content.filter(item => item.type === "text").reduce((sum, item) => sum + [...item.text].length, 0) === attempt.assistantCharacters
      && messages.flatMap(item => item.content ?? []).filter(item => item.type === "toolCall").length === 0
      && messages.filter(item => item.role === "toolResult").length === 0;
  })(),
  "raw completion trace and preserved native timing keep the generation-exit gate unverified, without blind extra submissions");
for (const name of ["PROJECT.md", "ROADMAP.md", "STATUS.md"]) {
  requireText(name, "sidera-remaining-library-approval-cancellation-native-2026-10-21.json", "bounded library cancellation and unexercised ordinary generation linked independently");
}

addCheck("six-item closeout preserves its frozen predecessor and exact documentation lineage",
  sixItemCloseoutCheckpointMatches && sixItemCloseout.items?.length === 6
    && sixItemCloseout.items.every((item, index) => item.id === index + 1)
    && Object.entries(sixItemCloseout.productionFingerprints ?? {}).length === 5
    && Object.entries(sixItemCloseout.productionFingerprints).every(([file, hash]) =>
      libraryApprovalCancellation.productionFingerprints[file] === hash
      && fs.existsSync(path.join(root, file))
      && createHash("sha256").update(fs.readFileSync(path.join(root, file))).digest("hex") === hash),
  "six fixed items, exact four-file successor, unchanged production and immutable earlier failures");
addCheck("six-item native project exit distinguishes saved cancellation from provider termination",
  sixItemCloseout?.ordinaryProjectSwitch?.status === "PASS_BOUNDED"
    && sixItemCloseout.ordinaryProjectSwitch.visibleTextStreamingBeforeSwitch === true
    && sixItemCloseout.ordinaryProjectSwitch.savedStatus === "cancelled"
    && sixItemCloseout.ordinaryProjectSwitch.assistantCharacters === 5766
    && sixItemCloseout.ordinaryProjectSwitch.evidenceGateStatus === "invalid"
    && sixItemCloseout.ordinaryProjectSwitch.entityRefs.length === 0
    && Date.parse(sixItemCloseout.ordinaryProjectSwitch.switchInvokedAt) > sixItemCloseout.ordinaryProjectSwitch.submittedAtMs
    && sixItemCloseout.ordinaryProjectSwitch.savedCancelledAtMs > Date.parse(sixItemCloseout.ordinaryProjectSwitch.switchInvokedAt)
    && sixItemCloseout.ordinaryProjectSwitch.nativeEvents.some(item => item.event === "project-b-isolated" && item.oldPromptVisible === false && item.busy === false)
    && sixItemCloseout.ordinaryProjectSwitch.nativeEvents.some(item => item.event === "return-a-stopped" && item.stopped === true && item.busy === false)
    && sixItemCloseout.ordinaryProjectSwitch.piTrace.providerWorkerTermination === "UNVERIFIED"
    && sixItemCloseout.savedStateRecheck.projectSwitchTurnStillCancelled === true,
  "actual native stream, isolated B and unique saved cancelled partial answer; no fabricated absent Pi abort trace");
addCheck("six-item library timing miss retains the real natural completion trace",
  (() => {
    const attempt = sixItemCloseout?.ordinaryLibrarySwitch;
    if (attempt?.status !== "UNVERIFIED_NOT_EXERCISED" || attempt.savedStatus !== "complete"
      || attempt.assistantCharacters !== 8752 || !attempt.nativeEvents.some(item =>
        item.event === "completed-before-save" && item.librarySwitchPerformed === false && item.unsavedDirectoryRestoredToA === true
        && Date.parse(item.at) > attempt.completedAtMs)) return false;
    const trace = attempt.trace;
    if (!fs.existsSync(path.join(root, trace.path)) || fs.statSync(path.join(root, trace.path)).size !== trace.bytes
      || createHash("sha256").update(fs.readFileSync(path.join(root, trace.path))).digest("hex") !== trace.sha256) return false;
    const messages = fs.readFileSync(path.join(root, trace.path), "utf8").trim().split(/\r?\n/)
      .map(line => JSON.parse(line)).filter(item => item.type === "message").map(item => item.message);
    const assistants = messages.filter(item => item.role === "assistant");
    return assistants.length === 1 && assistants[0].stopReason === "stop"
      && assistants[0].content.filter(item => item.type === "text").reduce((sum, item) => sum + [...item.text].length, 0) === attempt.assistantCharacters
      && messages.flatMap(item => item.content ?? []).filter(item => item.type === "toolCall").length === 0
      && messages.filter(item => item.role === "toolResult").length === 0;
  })(),
  "one missed attempt, zero tool calls and no additional timing submissions; not cancelled or failed");
addCheck("six-item reversible fixture invalidation preserves the exact draft and restores all rows",
  (() => {
    const fault = sixItemCloseout?.invalidScope;
    return fault?.status === "PASS_BOUNDED" && fault.targetPaperId === "acceptance-library-A-project-A"
      && fault.columnChanged === "project_id" && fault.affectedRows === 1
      && fault.paperCountBefore === 2 && fault.paperCountAfter === 2
      && fault.originalRow.project_id === "acceptance-project-a" && fault.temporaryProjectId === "acceptance-project-b"
      && fault.scopeCleared === true && fault.draftExactWhileInvalid === true
      && fault.submitDisabledWhileInvalid === true && fault.modelSubmissionsWhileInvalid === 0
      && fault.restoredAllRowsAndColumnsMatch === true && fault.draftExactAfterReselection === true
      && fault.submitEnabledAfterReselection === true && fault.guardian.exitCode === 0
      && fault.guardian.finallyRestoration === true && fault.guardian.maximumFaultSeconds === 120
      && fault.faultAppliedAtMs < Date.parse(fault.invalidObservedAt)
      && Date.parse(fault.invalidObservedAt) < fault.restoredAtMs
      && fault.restoredAtMs < Date.parse(fault.explicitScopeReselectionAt)
      && fs.existsSync(path.join(root, fault.guardian.path))
      && createHash("sha256").update(fs.readFileSync(path.join(root, fault.guardian.path))).digest("hex") === fault.guardian.sha256;
  })(),
  "authorized one-column synthetic mutation with native blocked submission, exact restoration and explicit scope reselection");
addCheck("six-item remaining restart authentication and quality are not promoted by preflight",
  [3, 4, 5].every(id => sixItemCloseout?.items?.find(item => item.id === id)?.status === "UNVERIFIED")
    && sixItemCloseout.resources.startupMinimumGiB === 6 && sixItemCloseout.resources.stopBelowGiB === 2
    && sixItemCloseout.resources.restartAttempted === false && sixItemCloseout.desktop.restartedOrCompiled === false
    && sixItemCloseout.readingPreflight.actualFileSha256Matches === true
    && sixItemCloseout.readingPreflight.parseState === "ready" && sixItemCloseout.readingPreflight.pagesCommitted === 10
    && sixItemCloseout.readingPreflight.reparsed === false,
  "memory/startup confirmation and personal login still needed; exact cached PDF preflight is not answer-quality acceptance");
addCheck("six-item partial baseline exposes observation overhead and unsampled groups",
  sixItemCloseout?.performance?.status === "PARTIAL_BASELINE_NOT_ACCEPTANCE"
    && sixItemCloseout.items.find(item => item.id === 6)?.status === "UNVERIFIED"
    && sixItemCloseout.performance.thresholdEstablished === false
    && sixItemCloseout.performance.conversationSwitchSamples.length === 3
    && sixItemCloseout.performance.conversationSwitchSamples.every(item => item.elapsedMs > 300 && item.warm === true && item.availableGiB >= 2)
    && sixItemCloseout.performance.cancellationSamples.length === 1
    && sixItemCloseout.performance.cancellationSamples[0].invocationToSavedCancellationMs === 567
    && sixItemCloseout.performance.cancellationSamples[0].kind === "ordinary-generation-project-exit-not-stop-button-or-authentication"
    && sixItemCloseout.performance.readingOpenSamples.length === 0
    && sixItemCloseout.performance.sameVersionCitationSwitchSamples.length === 0
    && sixItemCloseout.performance.toolCollapseReopenSamples.length === 0,
  "three warm UIA endpoint observations include 300ms delay; one workspace cancellation is not an authentication/Stop-button performance claim");
addCheck("six-item execution stays within the human model budget and original boundaries",
  sixItemCloseout?.modelBudget?.maximum === 8 && sixItemCloseout.modelBudget.submitted === 2
    && sixItemCloseout.modelBudget.ordinarySwitch === 2 && sixItemCloseout.modelBudget.authentication === 0
    && sixItemCloseout.modelBudget.readingQuality === 0 && sixItemCloseout.modelBudget.automaticRetries === 0
    && sixItemCloseout.modelBudget.additionalTimingAttemptsAllowed === false
    && sixItemCloseout.modelBudget.projectB === 0 && sixItemCloseout.modelBudget.libraryB === 0
    && sixItemCloseout.savedStateRecheck.libraryANewTurns === 2 && sixItemCloseout.savedStateRecheck.libraryBNewTurns === 0
    && sixItemCloseout.savedStateRecheck.runningTurnsAcrossBothLibraries === 0
    && sixItemCloseout.finalState.fixtureRestored === true && sixItemCloseout.finalState.draftExact === true
    && sixItemCloseout.finalState.scopeExact === true && sixItemCloseout.finalState.busy === false
    && sixItemCloseout.boundaries.newFeaturesOrApplicationLimits === false
    && sixItemCloseout.boundaries.credentialsHandled === false && sixItemCloseout.boundaries.assistantPermissionDecisionClicks === 0
    && sixItemCloseout.boundaries.visual === "DEFERRED_NOT_ACCEPTED" && sixItemCloseout.boundaries.stage8OrM4Complete === false,
  "finite acceptance budget only; no new application limit, credential handling, permission decisions or completion inflation");
for (const name of ["PROJECT.md", "ROADMAP.md", "STATUS.md"]) {
  requireText(name, "sidera-remaining-six-item-closeout-native-2026-10-21.json", "six fixed closeout categories retain separate native and unverified results");
}

addCheck("authentication stop/retry advances only its exact four documentation files",
  authenticationStopRetryCheckpointMatches && authenticationStopRetry.items?.length === 6
    && authenticationStopRetry.items.every((item, index) => item.id === index + 1)
    && Object.entries(authenticationStopRetry.productionFingerprints ?? {}).length === 5
    && Object.entries(authenticationStopRetry.productionFingerprints).every(([file, hash]) =>
      sixItemCloseout.productionFingerprints[file] === hash && fs.existsSync(path.join(root, file))
      && createHash("sha256").update(fs.readFileSync(path.join(root, file))).digest("hex") === hash),
  "frozen six-item checkpoint, unchanged production and six fixed categories, not a new functional scope");
function authenticationStopRetryMessages() {
  const trace = authenticationStopRetry?.trace;
  if (!trace || !fs.existsSync(path.join(root, trace.path))
    || fs.statSync(path.join(root, trace.path)).size !== trace.bytes
    || createHash("sha256").update(fs.readFileSync(path.join(root, trace.path))).digest("hex") !== trace.sha256) return [];
  return fs.readFileSync(path.join(root, trace.path), "utf8").trim().split(/\r?\n/)
    .map(line => JSON.parse(line)).filter(item => item.type === "message");
}
addCheck("real authentication wait is cancelled with a matching raw aborted receipt",
  (() => {
    const e = authenticationStopRetry, turn = e?.firstTurn;
    if (turn?.status !== "PASS_BOUNDED_AUTHENTICATION_WAIT_STOPPED"
      || turn.authenticationWindowVisible !== true || turn.nativeWaitingStage !== "等待机构登录，完成后继续本轮"
      || turn.assistantStatus !== "cancelled" || turn.assistantCharacters !== 0 || turn.entityRefs.length !== 0
      || turn.evidenceGateStatus !== "invalid" || turn.authenticationWindowGoneAfterStop !== true
      || turn.notRevivedAfterSecondTurn !== true || turn.naturalCompletion !== false) return false;
    const messages = authenticationStopRetryMessages();
    const intent = messages.flatMap(item => item.message.content ?? []).find(item => item.type === "toolCall" && item.id === turn.toolCallId);
    const receipt = messages.find(item => item.message.role === "toolResult" && item.message.toolCallId === turn.toolCallId);
    const aborted = messages.find(item => item.message.role === "assistant" && item.message.stopReason === "aborted");
    return intent?.name === "sidera_search_institution_papers" && intent.arguments.query === "10.1038/nature14539"
      && receipt?.message.content.some(item => item.type === "text" && item.text === "SIDERA_TOOL_BRIDGE_ABORTED")
      && receipt.timestamp === turn.bridgeAbortedAt && aborted?.timestamp === turn.assistantAbortedAt
      && Date.parse(turn.effectiveStopInvokedAt) < Date.parse(turn.bridgeAbortedAt)
      && Date.parse(turn.bridgeAbortedAt) <= turn.savedCancelledAtMs;
  })(),
  "native wait/terminal state plus the same request's abort receipt; blocked first input is not silently counted as success");
addCheck("authentication retry is a second fresh query with one read finalize and final answer",
  (() => {
    const messages = authenticationStopRetryMessages();
    const calls = messages.flatMap(item => item.message.content ?? []).filter(item => item.type === "toolCall");
    const searchResults = messages.filter(item => item.message.role === "toolResult" && item.message.toolName === "sidera_search_institution_papers");
    if (searchResults.length !== 2 || calls.length !== 4) return false;
    const result = JSON.parse(searchResults[1].message.content.filter(item => item.type === "text").map(item => item.text).join(""));
    const finals = messages.filter(item => item.message.role === "assistant" && item.message.stopReason === "stop");
    return messages.filter(item => item.message.role === "user").length === 2
      && calls.filter(item => item.name === "sidera_search_institution_papers").length === 2
      && calls.filter(item => item.name === "sidera_get_institution_papers_by_ids").length === 1
      && calls.filter(item => item.name === "sidera_finalize_institution_evidence").length === 1
      && calls.every(item => ["sidera_search_institution_papers", "sidera_get_institution_papers_by_ids", "sidera_finalize_institution_evidence"].includes(item.name))
      && result.status === "complete" && result.searchId === authenticationStopRetry.secondTurn.searchId
      && result.candidates.length === 1 && result.candidates[0].doi === "10.1038/nature14539"
      && finals.length === 1 && finals[0].timestamp === authenticationStopRetry.secondTurn.assistantStoppedAt
      && finals[0].message.content.filter(item => item.type === "text").reduce((n, item) => n + [...item.text].length, 0) === 941
      && authenticationStopRetry.secondTurn.assistantStatus === "complete"
      && authenticationStopRetry.secondTurn.evidenceGateStatus === "evidence-verified"
      && authenticationStopRetry.secondTurn.thirdSubmissionRequiredOrSent === false;
  })(),
  "two planned submissions only; one interrupted search then one new exact-DOI search, abstract read and verified citation");
addCheck("successful resubmission does not promote the unobserved same-waiting-task login branch",
  authenticationStopRetry?.items?.find(item => item.id === 4)?.status === "UNVERIFIED"
    && authenticationStopRetry.items.find(item => item.id === 4).sameActiveTaskResumesAfterObservedManualLogin === "UNVERIFIED_NOT_EXERCISED"
    && authenticationStopRetry.secondTurn.secondAuthenticationWaitObserved === false
    && authenticationStopRetry.secondTurn.manualLoginTiming === "UNVERIFIED_NOT_CAPTURED"
    && authenticationStopRetry.secondTurn.sameTaskAuthenticationResumption === "UNVERIFIED_NOT_EXERCISED"
    && authenticationStopRetry.secondTurn.citation.title === "Deep learning"
    && authenticationStopRetry.secondTurn.citation.doi === "10.1038/nature14539"
    && authenticationStopRetry.secondTurn.citation.capturedAtMs === 1792643262510
    && authenticationStopRetry.secondTurn.citation.nativeTitleDoiAndAbstractMatched === true
    && authenticationStopRetry.secondTurn.citation.evidenceLevel === "abstract"
    && authenticationStopRetry.secondTurn.citation.fullTextRead === false,
  "actual citation identity/time checked, no fabricated manual login timeline, full-text claim or forced cache reset");
addCheck("restart remains unattempted after resource regression and a changed draft",
  authenticationStopRetry?.restartPreflight?.userConsentGranted === true
    && authenticationStopRetry.restartPreflight.startupMinimumGiB === 6
    && authenticationStopRetry.restartPreflight.initialAvailableGiB >= 6
    && authenticationStopRetry.restartPreflight.beforeAnyCloseAvailableGiB < 6
    && authenticationStopRetry.restartPreflight.desktopClosed === false && authenticationStopRetry.restartPreflight.restartAttempted === false
    && authenticationStopRetry.restartPreflight.draftDiffersFromPreviousCheckpoint === true
    && authenticationStopRetry.restartPreflight.draftOverwritten === false
    && authenticationStopRetry.restartPreflight.draftDispositionConfirmation === "CONFIRMED_ASSISTANT_TEST_DRAFT_CAN_BE_DISCARDED"
    && authenticationStopRetry.restartPreflight.draftDispositionConfirmedByUser === true
    && authenticationStopRetry.desktop.mainAndInstitutionProfilesUnderExpectedRoot === true
    && authenticationStopRetry.desktop.profilesDistinct === true
    && authenticationStopRetry.nativeIsolation.modifiedOriginalDraftRetainedExactly === true,
  "restart and draft disposal consent retained, without lowering the startup line or closing below it");
addCheck("authentication native work preserves six categories and the eight-round arrangement",
  authenticationStopRetry?.modelBudget?.maximum === 8 && authenticationStopRetry.modelBudget.previouslySubmitted === 2
    && authenticationStopRetry.modelBudget.submittedThisRun === 2 && authenticationStopRetry.modelBudget.submittedTotal === 4
    && authenticationStopRetry.modelBudget.ordinarySwitchTotal === 2 && authenticationStopRetry.modelBudget.authenticationTotal === 2
    && authenticationStopRetry.modelBudget.readingQualityTotal === 0 && authenticationStopRetry.modelBudget.automaticRetries === 0
    && authenticationStopRetry.modelBudget.additionalAuthenticationOrTimingAttempts === 0
    && authenticationStopRetry.nativeIsolation.libraryATurnsAddedToday === 2 && authenticationStopRetry.nativeIsolation.libraryBTurnsAddedToday === 0
    && authenticationStopRetry.nativeIsolation.libraryARunningTurns === 0 && authenticationStopRetry.nativeIsolation.libraryBRunningTurns === 0
    && authenticationStopRetry.boundaries.credentialsHandled === false && authenticationStopRetry.boundaries.authenticationDialogControlsOperated === false
    && authenticationStopRetry.boundaries.assistantPermissionDecisionClicks === 0 && authenticationStopRetry.boundaries.loginOrCookiesCleared === false
    && authenticationStopRetry.boundaries.newApplicationLimits === false && authenticationStopRetry.boundaries.visual === "DEFERRED_NOT_ACCEPTED"
    && authenticationStopRetry.boundaries.stage8OrM4Complete === false,
  "two remaining planned auth rounds consumed without new product quotas, credential/approval handling or unrelated work");
addCheck("authentication stop timing is a labelled partial cross-layer sample",
  authenticationStopRetry?.performance?.status === "PARTIAL_BASELINE_NOT_ACCEPTANCE"
    && authenticationStopRetry.performance.newStopSample.kind === "authentication-wait-stop"
    && authenticationStopRetry.performance.newStopSample.invocationToBridgeAbortMs === 223
    && authenticationStopRetry.performance.newStopSample.invocationToSavedCancellationMs === 255
    && authenticationStopRetry.performance.newStopSample.bridgeAbortedAtMs - authenticationStopRetry.performance.newStopSample.effectiveStopInvokedAtMs === 223
    && authenticationStopRetry.performance.newStopSample.savedCancelledAtMs - authenticationStopRetry.performance.newStopSample.effectiveStopInvokedAtMs === 255
    && authenticationStopRetry.performance.readingOpenSamples.length === 0
    && authenticationStopRetry.performance.sameVersionCitationSwitchSamples.length === 0
    && authenticationStopRetry.performance.toolCollapseReopenSamples.length === 0
    && authenticationStopRetry.performance.fullPerformancePass === false,
  "effective main-dialog Stop only; earlier blocked input and network/model wait are not local render performance");
for (const name of ["PROJECT.md", "ROADMAP.md", "STATUS.md"]) {
  requireText(name, "sidera-remaining-authentication-stop-retry-native-2026-10-22.json", "native auth stop and retry remain distinct from unobserved same-task login resumption");
}

addCheck("no-build resource policy preserves its exact predecessor and unchanged production",
  noBuildRestartPolicyCheckpointMatches
    && Object.keys(noBuildRestartPolicy.productionFingerprints ?? {}).length === 5
    && Object.entries(noBuildRestartPolicy.productionFingerprints).every(([file, hash]) =>
      authenticationStopRetry.productionFingerprints[file] === hash && fs.existsSync(path.join(root, file))
      && createHash("sha256").update(fs.readFileSync(path.join(root, file))).digest("hex") === hash)
    && authenticationStopRetry.localVerification.status === "PARTIAL_RESOURCE_STOP_BEFORE_FINAL_DOC_CHECK",
  "new four-file checkpoint; prior low-memory final-check stop stays unverified in its frozen record");
addCheck("human-approved resource classification changes no product or system limits",
  noBuildRestartPolicy?.executionPolicy?.userExplicitlyAgreed === true
    && noBuildRestartPolicy.executionPolicy.noBuildStartupMinimumGiB === 4
    && noBuildRestartPolicy.executionPolicy.compilationStartupMinimumGiB === 6
    && noBuildRestartPolicy.executionPolicy.stopBelowGiB === 2
    && noBuildRestartPolicy.executionPolicy.readOnlyAndLightChecksRequireStartupThreshold === false
    && noBuildRestartPolicy.executionPolicy.existingLowLoadInstanceRequiresStartupThreshold === false
    && noBuildRestartPolicy.executionPolicy.oneDesktopOrBuildAtATime === true
    && noBuildRestartPolicy.executionPolicy.rustJobs === 1
    && noBuildRestartPolicy.resources.systemOrPagefileSettingsChanged === false
    && noBuildRestartPolicy.boundaries.newApplicationLimits === false,
  "4GiB no-build start, 6GiB compilation and unchanged 2GiB stop; light work is not gated as startup");
addCheck("normal close is bounded and does not claim immediate or forced process exit",
  noBuildRestartPolicy?.normalClose?.status === "PASS_BOUNDED_NORMAL_EXIT_ONLY"
    && noBuildRestartPolicy.desktopBeforeClose.draftAndScopeObserved === true
    && noBuildRestartPolicy.desktopBeforeClose.draftDisposalConfirmedByUser === true
    && noBuildRestartPolicy.desktopBeforeClose.runningTurnsAcrossBothLibraries === 0
    && noBuildRestartPolicy.normalClose.immediateWindowCount === 1
    && noBuildRestartPolicy.normalClose.desktopProcessCountAfterClose === 0
    && noBuildRestartPolicy.normalClose.nativeWindowCountAfterClose === 0
    && Date.parse(noBuildRestartPolicy.normalClose.requestedAt) < Date.parse(noBuildRestartPolicy.normalClose.desktopAbsentAt)
    && Date.parse(noBuildRestartPolicy.normalClose.desktopAbsentAt) < Date.parse(noBuildRestartPolicy.normalClose.oldMainAndInstitutionWebViewsAbsentAt)
    && noBuildRestartPolicy.resources.unrelatedProcessesClosed === 0,
  "fresh UI observation and authorized test draft, normal exit with asynchronous first enumeration retained");
addCheck("restart remains unverified when no new desktop was started",
  noBuildRestartPolicy?.items?.length === 6 && noBuildRestartPolicy.items.every((item, i) => item.id === i + 1)
    && noBuildRestartPolicy.items.find(item => item.id === 3)?.status === "UNVERIFIED"
    && noBuildRestartPolicy.items.find(item => item.id === 3)?.reopenAndPostRestartDraftScopeHistory === "UNVERIFIED_NOT_STARTED"
    && noBuildRestartPolicy.startup.attempted === false && noBuildRestartPolicy.startup.newDesktopProcessStarted === false
    && noBuildRestartPolicy.startup.loweredBelowAgreedFourGiB === false && noBuildRestartPolicy.startup.automaticRetries === 0
    && noBuildRestartPolicy.startup.frontendHttpStatus === 200
    && noBuildRestartPolicy.savedHistoryAfterClose.libraryATurnCountBefore === 9
    && noBuildRestartPolicy.savedHistoryAfterClose.libraryATurnCountAfter === 9
    && noBuildRestartPolicy.savedHistoryAfterClose.libraryBTurnCountAfter === 0
    && noBuildRestartPolicy.savedHistoryAfterClose.authenticationStop.status === "cancelled"
    && noBuildRestartPolicy.savedHistoryAfterClose.authenticationRetry.status === "complete"
    && noBuildRestartPolicy.savedHistoryAfterClose.nativeHistoryAfterReopen === "UNVERIFIED_NO_REOPEN",
  "saved SQL histories survive exit but cannot substitute for native post-restart draft/scope/history checks");
addCheck("resource checkpoint consumes no extra model rounds and expands none of six tasks",
  noBuildRestartPolicy?.modelBudget?.submittedBefore === 4 && noBuildRestartPolicy.modelBudget.submittedThisRun === 0
    && noBuildRestartPolicy.modelBudget.submittedTotal === 4 && noBuildRestartPolicy.modelBudget.remainingReadingRounds === 4
    && noBuildRestartPolicy.items.find(item => item.id === 1).retested === false
    && noBuildRestartPolicy.items.find(item => item.id === 2).retested === false
    && noBuildRestartPolicy.items.find(item => item.id === 4).sameActiveTaskLoginResume === "UNVERIFIED_NOT_EXERCISED"
    && noBuildRestartPolicy.boundaries.compilations === 0 && noBuildRestartPolicy.boundaries.newModelOrInstitutionRequests === 0
    && noBuildRestartPolicy.boundaries.credentialsOrLoginControlsHandled === false
    && noBuildRestartPolicy.boundaries.loginOrCacheCleared === false && noBuildRestartPolicy.boundaries.formalLibraryOrV20Changed === false
    && noBuildRestartPolicy.boundaries.pdfDownloadedAssociatedOrParsed === false
    && noBuildRestartPolicy.boundaries.visual === "DEFERRED_NOT_ACCEPTED" && noBuildRestartPolicy.boundaries.stage8OrM4Complete === false,
  "zero new submissions/builds, preserved login and data, no visual or stage-completion inflation");
for (const name of ["PROJECT.md", "ROADMAP.md", "STATUS.md"]) {
  requireText(name, "sidera-remaining-no-build-restart-resource-policy-2026-10-22.json", "approved 4/6/2 resource policy and normal-exit-only checkpoint");
}

addCheck("current development policy keeps exact documentation and helper succession without rewriting history",
  developmentMemoryPolicyCheckpointMatches
    && Object.keys(developmentMemoryPolicy.productionFingerprints ?? {}).length === 5
    && Object.entries(developmentMemoryPolicy.productionFingerprints).every(([file, hash]) =>
      noBuildRestartPolicy.productionFingerprints[file] === hash && fs.existsSync(path.join(root, file))
      && createHash("sha256").update(fs.readFileSync(path.join(root, file))).digest("hex") === hash)
    && developmentMemoryPolicy.previousToolBlock?.sha256 === "3b17162fe2cba0e703e457fd363fbf51f885656d2d674c6d4aa4dbde74a00760"
    && createHash("sha256").update(fs.readFileSync(path.join(root, developmentMemoryPolicy.previousToolBlock.path))).digest("hex") === developmentMemoryPolicy.previousToolBlock.sha256,
  "only four documentation revisions and one exact developer helper advance; old low-memory and tool-policy records remain immutable");
addCheck("current human-approved policy removes fixed development admission thresholds but retains emergency protection",
  developmentMemoryPolicy?.executionPolicy?.userExplicitlyClarifiedWholeDevelopment === true
    && developmentMemoryPolicy.executionPolicy.fixedAdmissionThresholdsEnabled === false
    && developmentMemoryPolicy.executionPolicy.noBuildStartupMinimumGiB === null
    && developmentMemoryPolicy.executionPolicy.compilationStartupMinimumGiB === null
    && developmentMemoryPolicy.executionPolicy.localTestStartupMinimumGiB === null
    && developmentMemoryPolicy.executionPolicy.emergencyStopBelowGiB === 2
    && developmentMemoryPolicy.executionPolicy.repeatedThresholdOverrideQuestions === false
    && developmentMemoryPolicy.executionPolicy.workloadApprovalUnchanged === true
    && developmentMemoryPolicy.executionPolicy.existingConcurrencyAndIsolationUnchanged === true,
  "no 4/6GiB start gate for development/acceptance; this neither removes the emergency stop nor grants new build or GUI authorization");
addCheck("development resource policy executes real helper boundary tests without starting Cargo",
  (() => {
    const behavior = developmentMemoryPolicy?.localVerification?.behavior;
    const test = developmentMemoryPolicy?.behaviorTest;
    if (!behavior || !test || !fs.existsSync(path.join(root, behavior.path)) || !fs.existsSync(path.join(root, test.path))) return false;
    const raw = fs.readFileSync(path.join(root, behavior.path));
    const receipt = JSON.parse(raw);
    return raw.length === behavior.bytes && createHash("sha256").update(raw).digest("hex") === behavior.sha256
      && createHash("sha256").update(fs.readFileSync(path.join(root, test.path))).digest("hex") === test.sha256
      && receipt.Status === "PASS" && receipt.Checks === 23 && receipt.Failed === 0
      && receipt.Results.length === 23 && receipt.Results.every(item => item.Passed === true)
      && receipt.Results.filter(item => item.AvailableMiB === 3072 && item.OtherCompiler === false
        && item.Actual === "START_BOUNDARY").length === 19
      && receipt.Results.some(item => item.AvailableMiB === 2048 && item.Actual === "START_BOUNDARY")
      && receipt.Results.filter(item => item.AvailableMiB === 2047 && item.Actual === "EMERGENCY_STOP").length === 2
      && receipt.Results.some(item => item.OtherCompiler === true && item.Actual === "EXISTING_COMPILER")
      && receipt.ActualCargoOrDesktopProcessesStarted === 0 && receipt.ActualProcessesStopped === 0;
  })(),
  "all 19 actions admit a 3GiB resource fixture, with exact 2GiB, emergency-stop and existing-compiler controls; process start is replaced, not compiled");
addCheck("development admission change does not upgrade any of the six native acceptance items",
  developmentMemoryPolicy?.acceptance?.statusesChanged === false
    && developmentMemoryPolicy.acceptance.itemCount === 6
    && developmentMemoryPolicy.acceptance.modelRoundsSubmittedThisRun === 0
    && developmentMemoryPolicy.acceptance.modelRoundsSubmittedTotal === 4
    && developmentMemoryPolicy.acceptance.remainingReadingRounds === 4
    && developmentMemoryPolicy.boundaries.realCompilations === 0 && developmentMemoryPolicy.boundaries.desktopStarts === 0
    && developmentMemoryPolicy.boundaries.unrelatedAppsOperated === false
    && developmentMemoryPolicy.boundaries.systemSettingsChanged === false
    && developmentMemoryPolicy.boundaries.toolPolicyBypassAttempted === false
    && developmentMemoryPolicy.boundaries.visual === "DEFERRED_NOT_ACCEPTED"
    && developmentMemoryPolicy.boundaries.stage8OrM4Complete === false,
  "workflow-only approval is not a new model request, desktop restart, credential action, visual acceptance or phase completion");
for (const name of ["PROJECT.md", "ROADMAP.md", "STATUS.md"]) {
  requireText(name, "sidera-development-memory-admission-policy-2026-10-22.json", "current development policy supersedes historical 4/6GiB gates without rewriting evidence");
}

addCheck("native normal restart preserves exact source lineage and its real prior normal close",
  normalRestartNativeCheckpointMatches
    && normalRestartNative?.status === "NORMAL_DESKTOP_RESTART_PASS_BOUNDED_OTHER_GATES_PENDING"
    && normalRestartNative.normalCloseCheckpoint.path === developmentMemoryPolicy.predecessor.path
    && normalRestartNative.normalCloseCheckpoint.sha256 === developmentMemoryPolicy.predecessor.sha256
    && createHash("sha256").update(fs.readFileSync(path.join(root, normalRestartNative.normalCloseCheckpoint.path))).digest("hex") === normalRestartNative.normalCloseCheckpoint.sha256
    && normalRestartNative.desktop.startedByUser === true && normalRestartNative.desktop.pid === 39388
    && normalRestartNative.desktop.pid !== noBuildRestartPolicy.desktopBeforeClose.pid
    && Date.parse(normalRestartNative.desktop.startedAt) > Date.parse(noBuildRestartPolicy.normalClose.desktopAbsentAt)
    && normalRestartNative.desktop.exeSha256 === noBuildRestartPolicy.desktopBeforeClose.exeSha256
    && readingMaintenanceHistoricalExeHash(normalRestartNative.desktop.exePath,
      createHash("sha256").update(fs.readFileSync(path.join(root, normalRestartNative.desktop.exePath))).digest("hex")) === normalRestartNative.desktop.exeSha256
    && Object.keys(normalRestartNative.productionFingerprints ?? {}).length === 5
    && Object.entries(normalRestartNative.productionFingerprints).every(([file, hash]) =>
      developmentMemoryPolicy.productionFingerprints[file] === hash
      && createHash("sha256").update(fs.readFileSync(path.join(root, file))).digest("hex") === hash),
  "historical user-started desktop follows its recorded normal close; exact later binary succession does not claim another native restart");
addCheck("native restart UI snapshots show reset draft and scope with cancelled histories remaining stopped",
  (() => {
    const ui = normalRestartNative?.nativeUi;
    if (!ui || !fs.existsSync(path.join(root, ui.path))) return false;
    const raw = fs.readFileSync(path.join(root, ui.path));
    if (raw.length !== ui.bytes || createHash("sha256").update(raw).digest("hex") !== ui.sha256) return false;
    const observed = JSON.parse(raw);
    const events = observed.events;
    const first = events.find(item => item.event === "first-native-state-after-user-start");
    const final = events.find(item => item.event === "final-idle-original-conversation");
    return events.length === 8 && first && final && events.every(item => item.summary.title === "Sidera · 独立验收"
      && item.summary.scopeBadgePresent === false && item.summary.approvalDecisionPresent === false
      && item.summary.controls.some(line => /编辑.*输入研究问题/.test(line) && !line.includes("Value:")))
      && first.toolWorkspacePresent === false && final.toolWorkspacePresent === false
      && ["project-approval-history-after-restart", "library-approval-history-after-restart", "ordinary-cancelled-history-after-restart"]
        .every(name => events.find(item => item.event === name)?.summary.terminalStates.some(line => line.includes("已停止")))
      && events.find(item => item.event === "authentication-history-after-restart")?.summary.terminalStates.length === 2
      && final.summary.terminalStates.some(line => line.includes("回答完成"))
      && events.find(item => item.event === "local-reference-reader-after-restart")?.localFixtureReaderObserved === true;
  })(),
  "fresh first/returned composers are empty with no scope or permission card; old cancelled histories and saved answers are observed, not inferred from SQL alone");
addCheck("native restart saved-state snapshot retains exact turns and both isolated fixture identities",
  (() => {
    const saved = normalRestartNative?.savedState;
    if (!saved || !fs.existsSync(path.join(root, saved.path))) return false;
    const raw = fs.readFileSync(path.join(root, saved.path));
    if (raw.length !== saved.bytes || createHash("sha256").update(raw).digest("hex") !== saved.sha256) return false;
    const state = JSON.parse(raw);
    const a = state.libraries.a, b = state.libraries.b;
    return a.turns.length === 9 && b.turns.length === 0 && a.statusCounts.cancelled === 4
      && a.statusCounts.complete === 4 && a.statusCounts.failed === 1
      && a.turns.every(turn => ["cancelled", "complete", "failed"].includes(turn.assistant_status))
      && ["originalFixtureAnswer", "ordinaryProjectExit", "authenticationStop", "authenticationRetry"].every(key => {
        const before = noBuildRestartPolicy.savedHistoryAfterClose[key];
        const after = a.turns.find(turn => turn.id === before.turnId);
        return after && after.assistant_status === before.status && after.characters === before.characters
          && after.evidence_gate_status === before.gate && after.updated_at_ms === before.updatedAtMs;
      })
      && a.activeProjects.some(project => project.project_id === "acceptance-project-a"
        && project.active_conversation_id === noBuildRestartPolicy.desktopBeforeClose.conversationId)
      && a.papers.some(paper => paper.id === "acceptance-library-A-project-A" && paper.project_id === "acceptance-project-a")
      && b.papers.some(paper => paper.id === "acceptance-library-B-project-A")
      && normalRestartNative.approvalTargets.every(target => target.exists === false)
      && normalRestartNative.desktop.mainWebviewProfileMatchesIndependentRoot === true;
  })(),
  "closed read-only SQL receipt preserves 9/0 turns and original statuses/timestamps; current local citation reads the A/A fixture while both write targets remain absent");
addCheck("normal restart advances only item three without extra submissions or native gate inflation",
  normalRestartNative?.items?.length === 6 && normalRestartNative.items.every((item, i) => item.id === i + 1)
    && normalRestartNative.items.find(item => item.id === 3)?.status === "PASS_BOUNDED"
    && [1, 4, 5, 6].every(id => normalRestartNative.items.find(item => item.id === id)?.status === "UNVERIFIED")
    && normalRestartNative.items.find(item => item.id === 2)?.status === "PASS_BOUNDED"
    && normalRestartNative.modelBudget.submittedThisRun === 0 && normalRestartNative.modelBudget.submittedTotal === 4
    && normalRestartNative.modelBudget.remainingReadingRounds === 4
    && normalRestartNative.boundaries.compilations === 0 && normalRestartNative.boundaries.automaticStartupAttempts === 0
    && normalRestartNative.boundaries.credentialsOrPermissionDecisionsHandled === false
    && normalRestartNative.boundaries.formalLibraryV20OrPdfChanged === false
    && normalRestartNative.boundaries.unrelatedProgramsOperated === false
    && normalRestartNative.boundaries.visual === "DEFERRED_NOT_ACCEPTED" && normalRestartNative.boundaries.stage8OrM4Complete === false
    && normalRestartNative.notes.oldMissingPiContextDiagnosticRetained === true,
  "normal restart is bounded PASS only; unexercised library/auth timing, reading quality, performance and old missing context remain explicit");
for (const name of ["PROJECT.md", "ROADMAP.md", "STATUS.md"]) {
  requireText(name, "sidera-remaining-normal-restart-native-2026-10-22.json", "native restart reset/history boundary recorded separately from remaining tasks");
}

addCheck("reading citation failure and pending repair preserve exact independent checkpoints",
  readingCitationRepairCheckpointMatches
    && readingCitationRepair.failure?.path === "docs/evidence/sidera-remaining-reading-citation-drift-native-2026-10-22.json"
    && readingCitationRepair.failure.sha256 === "9d5f5ad49a059e7dc2bd0e3c0cedc3cd80e8d21e6d8e06f3281c2f8f3dc2eacb"
    && createHash("sha256").update(fs.readFileSync(path.join(root, readingCitationRepair.failure.path))).digest("hex") === readingCitationRepair.failure.sha256
    && readingCitationFailure.status === "FAIL_NATIVE_READING_ROUND_1_CITATION_MAPPING_DRIFT"
    && readingCitationFailure.savedTurn.outOfMapIndex === 9
    && readingCitationFailure.causalEvidence.rawModelFinalTextEqualsSavedAnswer === true
    && readingCitationFailure.causalEvidence.finalizeMappingPreservedExactlyInSavedTurn === true,
  "new implementation does not rewrite the native failure or turn identity/numbering checks into semantic answer verification");
addCheck("reading repair remains within the fixed six-item budget and unbuilt native boundary",
  readingCitationRepair?.status === "IMPLEMENTED_PARTIAL_CHECKS_NATIVE_FAIL_RETAINED"
    && readingCitationRepair.modelBudget.maximum === 8 && readingCitationRepair.modelBudget.submittedTotal === 5
    && readingCitationRepair.modelBudget.remainingScheduledReadingRounds === 3
    && readingCitationRepair.localVerification.typescript.status === "UNVERIFIED_RESOURCE_STOP"
    && readingCitationRepair.localVerification.rust.status === "UNVERIFIED_RESOURCE_STOP"
    && readingCitationRepair.localVerification.rust.permissionReceived === true
    && readingCitationRepair.localVerification.rust.testsExecuted === 0
    && readingCitationRepair.boundaries.desktopBuilds === 0 && readingCitationRepair.boundaries.desktopRestarts === 0
    && readingCitationRepair.boundaries.extraModelRetry === false
    && readingCitationRepair.boundaries.stage8OrM4Complete === false,
  "no automatic retry, extra round, desktop build or falsely green TypeScript/Rust/native gate");
for (const name of ["PROJECT.md", "ROADMAP.md", "STATUS.md"]) {
  requireText(name, "sidera-reading-citation-integrity-repair-2026-10-22.json", "reading citation failure and partially checked minimal repair are separate");
}

addCheck("reading continuation records real TypeScript success and keeps stopped Rust and native failure unverified",
  readingCitationContinuationCheckpointMatches
    && readingCitationContinuation.status === "TYPESCRIPT_PASS_RUST_RESOURCE_STOP_DESKTOP_CLOSED"
    && readingCitationContinuation.localVerification.typescript.exitCode === 0
    && readingCitationContinuation.localVerification.typescript.resourceStopped === false
    && readingCitationContinuation.localVerification.rustAttempts.length === 2
    && readingCitationContinuation.localVerification.rustAttempts.every(attempt => attempt.resourceStopped === true && attempt.testsExecuted === 0)
    && readingCitationContinuation.localVerification.coreTestsStarted === false
    && readingCitationContinuation.modelBudget.submittedTotal === 5
    && readingCitationContinuation.modelBudget.remainingScheduledReadingRounds === 3
    && readingCitationContinuation.boundaries.desktopBuilds === 0 && readingCitationContinuation.boundaries.desktopRestarts === 0,
  "one full TypeScript pass does not upgrade unrun Rust, deploy the repair, or spend additional model questions");
addCheck("reading continuation closes only the authorized idle desktop and preserves bounded audit failures",
  readingCitationContinuation?.desktopClose?.userAuthorized === true
    && readingCitationContinuation.desktopClose.composerEmpty === true
    && readingCitationContinuation.desktopClose.remainingWindows === 0
    && readingCitationContinuation.desktopClose.forced === false
    && readingCitationContinuation.desktopClose.wrongScreenshotUsedForInput === false
    && readingCitationContinuation.localVerification.evidenceUi.submissionBehaviorChecks === 6
    && readingCitationContinuation.localVerification.evidenceUi.fullAuditStatus === "FAIL"
    && readingCitationContinuation.boundaries.unrelatedApplicationsClosed === false
    && readingCitationContinuation.boundaries.stage8OrM4Complete === false,
  "production submit behavior is tested, but the remaining literal-based audit failure and earlier source-chain failures are not erased");
for (const name of ["PROJECT.md", "ROADMAP.md", "STATUS.md"]) {
  requireText(name, "sidera-reading-citation-local-check-continuation-2026-10-22.json", "TypeScript pass and incomplete Rust continuation remain distinct from native quality");
}

addCheck("reading maintenance validates exact raw sources and frozen historical succession without erasing failures",
  readingMaintenanceCheckpointsMatch,
  "eight exact maintenance revisions, three new test helpers, seven tested historical successors and the new raw EXE; no arbitrary-path exemption");
addCheck("reading maintenance executes production bridge/core behavior while preserving the native reading failure",
  readingMaintenanceCheckpointsMatch
    && readingLocalMaintenance.localChecks.bridge.jobs === 1 && readingLocalMaintenance.localChecks.bridge.testThreads === 1
    && readingLocalMaintenance.localChecks.bridge.offline === true && readingLocalMaintenance.localChecks.bridge.withTauri === false
    && readingLocalMaintenance.localChecks.core.jobs === 1 && readingLocalMaintenance.localChecks.core.testThreads === 1
    && readingLocalMaintenance.localChecks.core.offline === true
    && readingLocalMaintenance.localChecks.background.checks === 40
    && readingLocalMaintenance.localChecks.evidenceUi.submissionChecks === 6
    && readingLocalMaintenance.localChecks.replacementBehavior.scenarios === 3
    && readingLocalMaintenance.localChecks.replacementBehavior.negativeControls === 2
    && readingLocalMaintenance.localChecks.streamWiring.checks === 9
    && readingLocalMaintenance.localChecks.streamWiring.rustExecution === false
    && readingLocalMaintenance.modelBudget.submittedTotal === 5 && readingLocalMaintenance.modelBudget.remainingScheduledReadingRounds === 3
    && readingLocalMaintenance.nativeReadingStatus === "FAIL_REPAIR_NATIVE_RETEST_UNVERIFIED"
    && readingCitationContinuation.localVerification.documentation.failedChecks === 21
    && readingLaunchDiagnostic.status === "UNRESOLVED_TOOL_POLICY_RULE_UNDISCLOSED",
  "new local passes neither rewrite the 21 historical audit failures nor spend model rounds, fix startup policy, or establish native answer semantics");
addCheck("reading maintenance one-round memory waiver is not a persistent policy change or desktop restart",
  readingMaintenanceCheckpointsMatch
    && readingLocalMaintenance.memoryPolicy.numericStopWaivedThisRound === true
    && readingLocalMaintenance.memoryPolicy.persistentPolicyChanged === false
    && readingLocalMaintenance.memoryPolicy.systemEventStopRetained === true
    && readingLocalMaintenance.memoryPolicy.guardScript.sha256 === readingMaintenanceRawHash("scripts/sidera_guarded_cargo.ps1")
    && readingLocalMaintenance.boundaries.institutionRequests === 0 && readingLocalMaintenance.boundaries.userPdfOperations === 0
    && readingLocalMaintenance.boundaries.credentialsHandled === false && readingLocalMaintenance.boundaries.visual === "DEFERRED_NOT_ACCEPTED",
  "offline single-job tests only; no desktop/provider/PDF/login activity or persistent resource-policy change");
for (const name of ["PROJECT.md", "ROADMAP.md", "STATUS.md"]) {
  requireText(name, "sidera-local-validation-maintenance-2026-10-23.json", "new local test results keep the six native gates separate");
}

// BEGIN_EXPLANATION_GUIDANCE_CHECKS
addCheck("explanation guidance successor verifies exact raw sources and reconstructs every historical byte range",
  explanationGuidanceCheckpointMatches,
  "three prompt-only source successors and four append-only documentation/audit successors; no path-wide hash exemption");
addCheck("explanation guidance validation preserves the native quality failure, resource stops and model budget",
  explanationGuidanceCheckpointMatches
    && explanationGuidanceVerification.checks.bridge.passed === 79
    && explanationGuidanceVerification.modelBudget.submittedTotal === 6
    && explanationGuidanceVerification.modelBudget.remainingScheduledRounds === 2,
  "local bridge and full TypeScript passes do not deploy the repair, rerun a model or upgrade semantic acceptance");
for (const name of ["PROJECT.md", "ROADMAP.md", "STATUS.md"]) {
  requireText(name, "sidera-explanation-guidance-local-verification-2026-10-28.json", "new guidance source and local results are tracked without rewriting old native failures");
}
// END_EXPLANATION_GUIDANCE_CHECKS
const failed = checks.filter((check) => !check.passed);
const result = {
  audit: "project-documentation-v1",
  generatedAt: new Date().toISOString(),
  status: failed.length === 0 ? "PASS" : "FAIL",
  currentStage: "Sidera-014-R7+014-R6+017-R1+017-R2+016-R1+016+015+014-R5+014-R4+014-R3+014+013+012-R3+P2b-R2+F1a",
  requiredDocuments: requiredDocs,
  checks,
  failedChecks: failed,
};

process.stdout.write(`${JSON.stringify(result, null, 2)}\n`);
if (failed.length > 0) {
  process.exitCode = 1;
}
