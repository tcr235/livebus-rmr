export interface BranchValidationResult {
  ok: boolean;
  branch: string;
  reason: string | null;
}

export interface AgyCapabilities {
  hasPrintFlag: boolean;
  printFlag: '-p' | '--print' | '--prompt' | null;
  hasSandboxFlag: boolean;
  hasModeFlag: boolean;
  hasModelFlag: boolean;
  hasEffortFlag: boolean;
  hasOutputFormatFlag: boolean;
  hasJsonSchemaFlag: boolean;
  hasUsageSubcommand: boolean;
  hasJsonFlag: boolean;
}

export interface QuotaBucket {
  id: string;
  group: string;
  window: 'session' | 'weekly' | 'unknown';
  remainingPct: number;
  resetTime: string | null;
}

export interface ParsedQuota {
  ok: boolean;
  format: 'json' | 'stream-json' | 'json-flat' | 'text' | 'empty' | 'unknown';
  sessionPct: number | null;
  weeklyPct: number | null;
  buckets: QuotaBucket[];
  rawSummary: string;
  reason?: string;
}

export interface QuotaEvaluation {
  ok: boolean;
  status: 'ok' | 'low_quota' | 'error';
  exitCode: 0 | 1 | 2;
  reason: string;
  sessionPct: number | null;
  weeklyPct: number | null;
}

export interface QuotaWindowSummary {
  sessionPct: number | null;
  weeklyPct: number | null;
}

export interface GroupQuotaSummary {
  gemini: QuotaWindowSummary;
  claude: QuotaWindowSummary;
  overall: QuotaWindowSummary;
}

export interface AgentRoleTarget {
  provider: 'agy' | 'claude';
  model: string | null;
  effort: string | null;
}

export interface LoopExecutionPlan {
  ok: boolean;
  status: 'ok' | 'swap' | 'claude_full' | 'low_quota' | 'error';
  exitCode: 0 | 1 | 2;
  mode: 'normal' | 'swap' | 'claude_full' | 'blocked';
  swapReason: string | null;
  reason: string;
  groups: GroupQuotaSummary;
  builder: AgentRoleTarget | null;
  reviewer: AgentRoleTarget | null;
  scout: AgentRoleTarget | null;
}

export interface ReviewerDecision {
  decision: 'APPROVE' | 'REQUEST_CHANGES';
  commitMessage: string;
  summary: string;
  capabilityAdded: string | null;
  issues: string[];
}

export interface ReviewerParseResult {
  ok: boolean;
  value?: ReviewerDecision;
  reason?: string;
}

export interface ScoutProposalInput {
  title: string;
  description: string;
}

export interface ScoutParseResult {
  ok: boolean;
  proposals?: ScoutProposalInput[];
  reason?: string;
}

export interface BacklogTask {
  id: string;
  status: 'pending' | 'done' | 'blocked';
  marker: string;
  titlePrefix?: string | null;
  description: string;
  lineIndex: number;
  rawLine: string;
}

export interface ReleaseGateTask {
  id: string;
  sha: string;
  commitMessage: string;
  summary: string;
}

export type ReleaseGateStatus = 'idle' | 'awaiting_review' | 'fixing';

export interface ReleaseGateState {
  status: ReleaseGateStatus;
  prNumber: number | null;
  prUrl: string | null;
  branch: string;
  tasks: ReleaseGateTask[];
  createdAt: string | null;
  updatedAt: string | null;
}

export interface ReleaseGateTriggerResult {
  trigger: boolean;
  reason: 'revision_complete' | 'batch_full' | 'backlog_empty' | 'empty_batch' | 'collecting';
}

export interface ParsedTelegramCommand {
  isCommand: boolean;
  cmd: string;
  arg: string;
  raw: string;
}

export interface ProposalItem {
  id: string;
  status: 'pending' | 'approved' | 'discarded';
  marker: string;
  text: string;
  lineIndex: number;
  rawLine: string;
}

export interface AgyRunResult {
  ok: boolean;
  exitCode: number;
  stdout: string;
  stderr: string;
  isQuotaError?: boolean;
  commandUsed?: string | null;
}

export interface ActiveTaskState {
  id: string;
  description?: string | null;
  stage?: string | null;
  pid?: number | null;
  startedAt?: string | null;
  updatedAt?: string | null;
}

export interface ReviewerRetryResult {
  ok: boolean;
  isQuotaError: boolean;
  attempts: number;
  value?: ReviewerDecision;
  reason?: string;
  lastRun: AgyRunResult | null;
}

export const PROTECTED_BRANCHES: Set<string>;
export const CONVENTIONAL_COMMIT_TYPES: readonly string[];
export const REVIEWER_JSON_SCHEMA: Record<string, unknown>;
export function normalizeCommitMessage(rawMsg: string, fallbackTaskId?: string): string;
export function escapeTelegramHtml(text: string): string;
export function formatTelegramHtml(text: string): string;
export function formatActiveTaskStatus(
  activeTask: ActiveTaskState | null | undefined,
  options?: { isPidAlive?: (pid: number) => boolean; nowMs?: number; maxDescLen?: number }
): { active: boolean; text: string | null };
export function chunkTelegramMessage(text: string, maxLen?: number): string[];
export function parseEnvContent(content: string): Record<string, string>;
export function validateAutomationBranch(
  branchName: string,
  requiredBranch?: string
): BranchValidationResult;
export function detectAgyCapabilities(helpText: string): AgyCapabilities;
export function parseQuotaOutput(rawStdout: string): ParsedQuota;
export function evaluateQuota(
  parsed: ParsedQuota,
  thresholds?: { minSessionPct?: number; minWeeklyPct?: number }
): QuotaEvaluation;
export function classifyBucketGroup(bucket: { group?: string; id?: string }): 'gemini' | 'claude' | 'other';
export function summarizeGroupQuotas(parsed: ParsedQuota): GroupQuotaSummary;
export function resolveLoopExecutionPlan(
  parsed: ParsedQuota,
  options?: {
    minSessionPct?: number;
    minWeeklyPct?: number;
    minReviewSessionPct?: number;
    minReviewWeeklyPct?: number;
    claudeSwapEnabled?: boolean;
    builderModel?: string | null;
    reviewerModel?: string | null;
    scoutModel?: string | null;
    claudeBuilderModel?: string;
    claudeBuilderEffort?: string;
    claudeReviewerModel?: string;
    claudeReviewerEffort?: string;
    claudeScoutModel?: string;
    claudeScoutEffort?: string;
    swapReviewerModel?: string;
  }
): LoopExecutionPlan;
export function isQuotaErrorText(text: string): boolean;
export function detectAgyQuotaError(run?: {
  ok?: boolean;
  exitCode?: number;
  stdout?: string;
  stderr?: string;
}): boolean;
export function extractAllJsonObjects(rawOutput: string): Record<string, unknown>[];
export function extractJsonObject(
  rawOutput: string,
  predicate?: (obj: Record<string, unknown>) => boolean
): Record<string, unknown> | null;
export function parseReviewerOutput(rawOutput: string): ReviewerParseResult;
export function formatFailureSnippet(stdout: string, stderr: string, maxChars?: number): string;
export function extractGateFailureSummary(errorOutput: string, maxChars?: number): string;
export function runReviewerWithRetry(options: {
  invokeReviewer: (ctx: { attempt: number; strictRetry: boolean }) => Promise<AgyRunResult> | AgyRunResult;
  parseOutput?: (rawOutput: string) => ReviewerParseResult;
  onRetry?: (ctx: { attempt: number; run: AgyRunResult; reason: string }) => Promise<void> | void;
}): Promise<ReviewerRetryResult>;
export function parseScoutOutput(rawOutput: string): ScoutParseResult;
export function parseBacklogTasks(markdown: string): BacklogTask[];
export function getNextPendingTask(markdown: string): BacklogTask | null;
export function getNextTaskId(markdown: string): string;
export function updateTaskStatus(
  markdown: string,
  taskId: string,
  newStatus: 'pending' | 'done' | 'blocked' | ' ' | 'x' | '!',
  note?: string
): { ok: boolean; markdown: string; reason?: string };
export function addBacklogTask(
  markdown: string,
  description: string,
  options?: { position?: 'top' | 'bottom'; titlePrefix?: string | null }
): { ok: boolean; taskId: string | null; markdown: string; reason?: string };
export function parseProposals(markdown: string): ProposalItem[];
export function getNextProposalId(markdown: string): string;
export function appendProposals(
  markdown: string,
  newProposals: ScoutProposalInput[]
): {
  ok: boolean;
  added: { id: string; title: string; description: string; body: string }[];
  markdown: string;
};
export function approveProposal(
  proposalsMd: string,
  backlogMd: string,
  proposalId: string
): {
  ok: boolean;
  proposalsMd: string;
  backlogMd: string;
  taskId: string | null;
  proposalText?: string;
  reason?: string;
};
export function discardProposal(
  proposalsMd: string,
  proposalId: string
): { ok: boolean; proposalsMd: string; reason?: string };
export function parseProposalTargetArg(rawArg: string): {
  mode: 'all' | 'ids' | 'invalid';
  ids: string[];
};
export function approveProposalsBatch(
  proposalsMd: string,
  backlogMd: string,
  targetArg: string
): {
  ok: boolean;
  approved: { proposalId: string; taskId: string; proposalText?: string }[];
  errors: { proposalId: string; reason?: string }[];
  proposalsMd: string;
  backlogMd: string;
  reason?: string;
};
export function discardProposalsBatch(
  proposalsMd: string,
  targetArg: string
): {
  ok: boolean;
  discarded: string[];
  errors: { proposalId: string; reason?: string }[];
  proposalsMd: string;
  reason?: string;
};
export function appendCapability(
  capabilitiesMd: string,
  capabilityLine: string | null | undefined,
  dateIso?: string
): string;
export function parseTelegramCommand(rawText: string): ParsedTelegramCommand;
export function createEmptyReleaseGate(branch?: string): ReleaseGateState;
export function normalizeReleaseGateState(
  raw: unknown,
  defaultBranch?: string
): ReleaseGateState;
export function recordTaskInReleaseGate(
  gate: ReleaseGateState,
  taskEntry: ReleaseGateTask,
  nowIso?: string
): ReleaseGateState;
export function shouldTriggerReleaseGate(
  gate: ReleaseGateState,
  options?: { batchSize?: number; pendingBacklogCount?: number }
): ReleaseGateTriggerResult;
export function markReleaseGateAwaitingReview(
  gate: ReleaseGateState,
  prInfo: { prNumber: number | null; prUrl: string | null },
  nowIso?: string
): ReleaseGateState;
export function markReleaseGateFixing(
  gate: ReleaseGateState,
  nowIso?: string
): ReleaseGateState;
export function removeTaskFromReleaseGate(
  gate: ReleaseGateState,
  taskId: string,
  nowIso?: string
): { ok: boolean; removedTask: ReleaseGateTask | null; gate: ReleaseGateState; reason?: string };
export function buildReleasePrTitle(tasks: ReleaseGateTask[]): string;
export function buildReleasePrBody(gate: ReleaseGateState): string;
