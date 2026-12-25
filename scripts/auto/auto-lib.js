'use strict';

/**
 * Biblioteca pura (zero dependências) para a automação local v2 do Busão RMR.
 * Escrita em CommonJS para compatibilidade direta com Node v22 ESM (.mjs)
 * e com o transform padrão do Jest (jest-expo) sem alterar package.json/jest.config.js.
 */

const PROTECTED_BRANCHES = new Set(['main', 'master', 'HEAD', '']);

/**
 * Escapa caracteres especiais para HTML seguro no Telegram (parse_mode: 'HTML').
 * @param {string} text
 * @returns {string}
 */
function escapeTelegramHtml(text) {
  return String(text ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

/**
 * Converte um subconjunto seguro de Markdown (headings, **negrito**, `código` e ```bloco```)
 * para HTML compatível com a Bot API do Telegram, preservando underscores e /comandos clicáveis.
 * @param {string} text
 * @returns {string}
 */
function formatTelegramHtml(text) {
  const input = String(text ?? '');
  if (!input) {
    return '';
  }

  const codeBlocks = [];
  const inlineCodes = [];

  // 1) Protege blocos de código (```...```) antes de escapar HTML
  let work = input.replace(/```(?:[a-zA-Z0-9_+-]+)?\n?([\s\S]*?)```/g, (_match, code) => {
    const cleaned = String(code ?? '').replace(/^\n|\n$/g, '');
    const token = `\u0000CODEBLOCK_${codeBlocks.length}\u0000`;
    codeBlocks.push(`<pre>${escapeTelegramHtml(cleaned)}</pre>`);
    return token;
  });

  // 2) Protege trechos de código inline (`...`)
  work = work.replace(/`([^`\n]+)`/g, (_match, code) => {
    const token = `\u0000INLINECODE_${inlineCodes.length}\u0000`;
    inlineCodes.push(`<code>${escapeTelegramHtml(code)}</code>`);
    return token;
  });

  // 3) Escapa &, <, > fora dos blocos de código
  work = escapeTelegramHtml(work);

  // 4) Headings Markdown (#, ##, ###) -> negrito
  work = work.replace(/^#{1,3}\s+(.+)$/gm, '<b>$1</b>');

  // 5) Negrito (**texto**) -> <b>texto</b> (não mexe em _ simples para preservar /aprovar_pr e snake_case)
  work = work.replace(/\*\*([^*\n]+?)\*\*/g, '<b>$1</b>');

  // 6) Restaura código inline e blocos de código
  work = work.replace(/\u0000INLINECODE_(\d+)\u0000/g, (_m, idx) => inlineCodes[Number(idx)] ?? '');
  work = work.replace(/\u0000CODEBLOCK_(\d+)\u0000/g, (_m, idx) => codeBlocks[Number(idx)] ?? '');

  return work;
}

function defaultIsPidAlive(pid) {
  if (!Number.isInteger(pid) || pid <= 0) {
    return false;
  }
  try {
    process.kill(pid, 0);
    return true;
  } catch (err) {
    return Boolean(err && err.code === 'EPERM');
  }
}

/**
 * Formata a task atualmente em execução (a partir de `.auto-loop-state.json`)
 * validando se o PID do loop ainda está vivo para nunca exibir estado fantasma.
 * @param {object | null | undefined} activeTask
 * @param {{ isPidAlive?: (pid: number) => boolean; nowMs?: number; maxDescLen?: number }} [options]
 * @returns {{ active: boolean; text: string | null }}
 */
function formatActiveTaskStatus(activeTask, options = {}) {
  if (!activeTask || typeof activeTask !== 'object' || !activeTask.id) {
    return { active: false, text: null };
  }
  const isPidAlive = typeof options.isPidAlive === 'function' ? options.isPidAlive : defaultIsPidAlive;
  if (!isPidAlive(Number(activeTask.pid))) {
    return { active: false, text: null };
  }

  const nowMs = Number.isFinite(options.nowMs) ? Number(options.nowMs) : Date.now();
  const maxDescLen = Number.isFinite(options.maxDescLen) && options.maxDescLen > 0 ? Math.floor(options.maxDescLen) : 100;

  let elapsed = '';
  if (activeTask.startedAt) {
    const startedMs = new Date(activeTask.startedAt).getTime();
    if (Number.isFinite(startedMs)) {
      const diffMs = Math.max(0, nowMs - startedMs);
      if (diffMs < 60_000) {
        elapsed = 'há <1 min';
      } else if (diffMs < 3_600_000) {
        elapsed = `há ${Math.floor(diffMs / 60_000)} min`;
      } else {
        const hours = Math.floor(diffMs / 3_600_000);
        const mins = Math.floor((diffMs % 3_600_000) / 60_000);
        elapsed = `há ${hours}h ${mins}min`;
      }
    }
  }

  const stage = String(activeTask.stage || 'em execução').trim();
  const header = `**Em andamento:** **${activeTask.id}** — ${stage}${elapsed ? ` (${elapsed})` : ''}`;
  const rawDesc = String(activeTask.description ?? '')
    .replace(/`/g, '')
    .replace(/\s+/g, ' ')
    .trim();

  if (!rawDesc) {
    return { active: true, text: header };
  }
  const desc = rawDesc.length > maxDescLen ? `${rawDesc.slice(0, maxDescLen - 3).trimEnd()}...` : rawDesc;
  return { active: true, text: `${header}\n${desc}` };
}

/**
 * Quebra textos longos em blocos de até maxLen caracteres respeitando quebras de linha.
 * @param {string} text
 * @param {number} [maxLen=3800]
 * @returns {string[]}
 */
function chunkTelegramMessage(text, maxLen = 3800) {
  const safeMax = Number.isFinite(maxLen) && maxLen > 0 ? Math.floor(maxLen) : 3800;
  const input = String(text ?? '');
  if (!input) {
    return [];
  }
  if (input.length <= safeMax) {
    return [input];
  }

  const chunks = [];
  let remaining = input;
  while (remaining.length > safeMax) {
    let splitIdx = remaining.lastIndexOf('\n', safeMax);
    if (splitIdx <= 0) {
      splitIdx = remaining.lastIndexOf(' ', safeMax);
    }
    if (splitIdx <= 0) {
      splitIdx = safeMax;
    }
    chunks.push(remaining.slice(0, splitIdx).trimEnd());
    remaining = remaining.slice(splitIdx).replace(/^\n+/, '');
  }
  if (remaining.length > 0) {
    chunks.push(remaining);
  }
  return chunks.filter((part) => part.length > 0);
}

/**
 * Faz parsing simples de arquivo .env (sem expansão shell arbitrária).
 * @param {string} content
 * @returns {Record<string, string>}
 */
function parseEnvContent(content) {
  const result = {};
  const lines = String(content ?? '').split(/\r?\n/);
  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) {
      continue;
    }
    const normalized = line.startsWith('export ') ? line.slice(7).trim() : line;
    const eqIndex = normalized.indexOf('=');
    if (eqIndex <= 0) {
      continue;
    }
    const key = normalized.slice(0, eqIndex).trim();
    if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(key)) {
      continue;
    }
    let value = normalized.slice(eqIndex + 1).trim();
    if (
      (value.startsWith('"') && value.endsWith('"') && value.length >= 2) ||
      (value.startsWith("'") && value.endsWith("'") && value.length >= 2)
    ) {
      value = value.slice(1, -1);
    }
    result[key] = value;
  }
  return result;
}

/**
 * Garante que a automação nunca opere em main/master/detached HEAD nem fora da branch isolada.
 * @param {string} branchName
 * @param {string} [requiredBranch='auto/improvements']
 */
function validateAutomationBranch(branchName, requiredBranch = 'auto/improvements') {
  const current = String(branchName ?? '').trim();
  const required = String(requiredBranch ?? 'auto/improvements').trim();

  if (!current || current === 'HEAD') {
    return {
      ok: false,
      branch: current,
      reason: 'HEAD destacado ou branch indefinida. Abortando por segurança.',
    };
  }
  if (PROTECTED_BRANCHES.has(current)) {
    return {
      ok: false,
      branch: current,
      reason: `Branch protegida detectada (${current}). A automação exige a branch isolada "${required}".`,
    };
  }
  if (required && current !== required) {
    return {
      ok: false,
      branch: current,
      reason: `Branch atual "${current}" difere da branch de automação esperada "${required}".`,
    };
  }
  return { ok: true, branch: current, reason: null };
}

/**
 * Detecta flags e subcomandos suportados a partir da saída real de `agy --help`.
 * @param {string} helpText
 */
function detectAgyCapabilities(helpText) {
  const text = String(helpText ?? '');
  const hasPrintFlag = /(?:^|\s)-p(?:[,\s=]|$)|--print\b|--prompt\b/m.test(text);
  const printFlag = /(?:^|\s)-p(?:[,\s=]|$)/m.test(text)
    ? '-p'
    : /--print\b/.test(text)
      ? '--print'
      : /--prompt\b/.test(text)
        ? '--prompt'
        : null;

  return {
    hasPrintFlag,
    printFlag,
    hasSandboxFlag: /--sandbox\b/.test(text),
    hasModeFlag: /--mode\b/.test(text),
    hasModelFlag: /--model\b/.test(text),
    hasEffortFlag: /--effort\b/.test(text),
    hasOutputFormatFlag: /--output-format\b/.test(text),
    hasJsonSchemaFlag: /--json-schema\b/.test(text),
    hasUsageSubcommand: /(?:^|\s)usage(?:\s|$)/m.test(text),
    hasJsonFlag: /--json\b/.test(text),
  };
}

const CONVENTIONAL_COMMIT_TYPES = [
  'feat',
  'fix',
  'refactor',
  'test',
  'docs',
  'chore',
  'perf',
  'build',
  'ci',
  'style',
];

const CONVENTIONAL_COMMIT_PARSE_RE =
  /^(feat|fix|refactor|test|docs|chore|perf|build|ci|style)(?:\(([a-z0-9._/-]+)\))?:\s*(.+)$/i;
const CONVENTIONAL_COMMIT_STRICT_RE =
  /^(feat|fix|refactor|test|docs|chore|perf|build|ci|style)(\([a-z0-9._/-]+\))?: .{3,72}$/;

/**
 * Normaliza e valida mensagens de commit no padrão Conventional Commits em inglês.
 * - Formato: <type>(<scope>): <subject> (max 72 chars no cabeçalho)
 * - Primeira letra do subject em minúscula, sem ponto final e sem quebras de linha.
 * - Se vier fora do padrão, aplica fallback limpo em inglês.
 * @param {string} rawMsg
 * @param {string} [fallbackTaskId='task']
 * @returns {string}
 */
function normalizeCommitMessage(rawMsg, fallbackTaskId = 'task') {
  const safeTaskId = String(fallbackTaskId ?? 'task')
    .trim()
    .replace(/[^A-Za-z0-9_-]/g, '') || 'task';
  const fallback = `chore(auto): complete ${safeTaskId}`;

  const firstLine = String(rawMsg ?? '')
    .split(/\r?\n/)
    .map((line) => line.trim())
    .find((line) => line.length > 0);
  if (!firstLine) {
    return fallback;
  }

  let cleaned = firstLine
    .replace(/^[`"']+|[`"']+$/g, '')
    .replace(/\s+/g, ' ')
    .replace(/[.;:]+$/g, '')
    .trim();

  const match = cleaned.match(CONVENTIONAL_COMMIT_PARSE_RE);
  if (!match) {
    return fallback;
  }

  const type = match[1].toLowerCase();
  const scope = match[2] ? `(${match[2].toLowerCase()})` : '';
  let subject = match[3]
    .replace(/[.;:]+$/g, '')
    .replace(/\s+/g, ' ')
    .trim();

  if (subject.length < 3) {
    return fallback;
  }
  subject = subject.charAt(0).toLowerCase() + subject.slice(1);

  const prefix = `${type}${scope}: `;
  const maxSubjectLen = 72 - prefix.length;
  if (maxSubjectLen < 3) {
    return fallback;
  }
  if (subject.length > maxSubjectLen) {
    let truncated = subject.slice(0, maxSubjectLen);
    const lastSpace = truncated.lastIndexOf(' ');
    if (lastSpace >= 10) {
      truncated = truncated.slice(0, lastSpace);
    }
    subject = truncated.replace(/[\s.,;:_-]+$/g, '').trim();
  }

  const candidate = `${prefix}${subject}`;
  if (candidate.length > 72 || !CONVENTIONAL_COMMIT_STRICT_RE.test(candidate)) {
    return fallback;
  }
  return candidate;
}

const REVIEWER_JSON_SCHEMA = {
  type: 'object',
  required: ['decision', 'commitMessage', 'summary', 'capabilityAdded', 'issues'],
  properties: {
    decision: { type: 'string', enum: ['APPROVE', 'REQUEST_CHANGES'] },
    commitMessage: {
      type: 'string',
      description:
        'Strictly in ENGLISH following Conventional Commits: <type>(<scope>): <subject>. Allowed types: feat, fix, refactor, test, docs, chore, perf, build, ci, style. Imperative present tense (add, fix, update, remove), lowercase first letter of subject, max 72 chars total, no trailing period.',
    },
    summary: { type: 'string', description: 'One-sentence summary in Portuguese.' },
    capabilityAdded: {
      type: ['string', 'null'],
      description: 'Short one-line capability entry in Portuguese for docs/CAPABILITIES.md, or null.',
    },
    issues: { type: 'array', items: { type: 'string' } },
  },
};

/**
 * Converte fração (0..1) ou percentual (0..100) em percentual arredondado [0, 100].
 * @param {unknown} value
 * @returns {number | null}
 */
function normalizePct(value) {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    return null;
  }
  const pct = value >= 0 && value <= 1 ? value * 100 : value;
  return Math.max(0, Math.min(100, Math.round(pct * 10) / 10));
}

function classifyBucketWindow(idOrLabel) {
  const key = String(idOrLabel ?? '').toLowerCase();
  if (/week|weekly|7d|seman/.test(key)) {
    return 'weekly';
  }
  if (/session|5h|hour|hourly|day|daily|burst|window|sess[aã]o/.test(key)) {
    return 'session';
  }
  return 'unknown';
}

function extractBucketsFromObject(obj) {
  if (!obj || typeof obj !== 'object') {
    return [];
  }
  const candidateGroups =
    obj?.command?.data?.groups ??
    obj?.data?.groups ??
    obj?.groups ??
    null;

  const collected = [];
  if (Array.isArray(candidateGroups)) {
    for (const group of candidateGroups) {
      const groupName = group?.id ?? group?.name ?? group?.label ?? '';
      const groupBuckets = Array.isArray(group?.buckets) ? group.buckets : [];
      for (const b of groupBuckets) {
        const pct =
          normalizePct(b?.remaining_fraction) ??
          normalizePct(b?.remainingFraction) ??
          normalizePct(b?.remaining_pct) ??
          normalizePct(b?.remainingPct) ??
          normalizePct(b?.remainingPercent);
        if (pct !== null) {
          collected.push({
            id: String(b?.id ?? b?.name ?? groupName ?? 'bucket'),
            group: String(groupName),
            window: classifyBucketWindow(`${groupName} ${b?.id ?? ''} ${b?.window ?? ''} ${b?.label ?? ''}`),
            remainingPct: pct,
            resetTime: b?.reset_time ?? b?.resetTime ?? null,
          });
        }
      }
    }
  }

  const directBuckets = obj?.buckets ?? obj?.command?.data?.buckets ?? obj?.data?.buckets;
  if (collected.length === 0 && Array.isArray(directBuckets)) {
    for (const b of directBuckets) {
      const pct =
        normalizePct(b?.remaining_fraction) ??
        normalizePct(b?.remainingFraction) ??
        normalizePct(b?.remaining_pct) ??
        normalizePct(b?.remainingPct) ??
        normalizePct(b?.remainingPercent);
      if (pct !== null) {
        collected.push({
          id: String(b?.id ?? b?.name ?? 'bucket'),
          group: '',
          window: classifyBucketWindow(`${b?.id ?? ''} ${b?.window ?? ''} ${b?.label ?? ''}`),
          remainingPct: pct,
          resetTime: b?.reset_time ?? b?.resetTime ?? null,
        });
      }
    }
  }
  return collected;
}

function summarizeWindowPcts(buckets) {
  let sessionPct = null;
  let weeklyPct = null;

  for (const b of buckets) {
    if (b.window === 'session') {
      sessionPct = sessionPct === null ? b.remainingPct : Math.min(sessionPct, b.remainingPct);
    } else if (b.window === 'weekly') {
      weeklyPct = weeklyPct === null ? b.remainingPct : Math.min(weeklyPct, b.remainingPct);
    }
  }

  // Se nenhum bucket tiver rótulo explícito de janela, usa o menor valor como conservador.
  if (sessionPct === null && weeklyPct === null && buckets.length > 0) {
    const minVal = Math.min(...buckets.map((b) => b.remainingPct));
    sessionPct = minVal;
  }

  return { sessionPct, weeklyPct };
}

/**
 * Classifica o grupo de cota de um bucket do `agy usage --json`.
 * @param {{ group?: string; id?: string }} bucket
 * @returns {'gemini' | 'claude' | 'other'}
 */
function classifyBucketGroup(bucket) {
  const key = `${bucket?.group ?? ''} ${bucket?.id ?? ''}`.toLowerCase();
  if (/gemini|neon|carbon|helium|hydrogen|orchestrator/.test(key)) {
    return 'gemini';
  }
  if (/claude|3p|anthropic|opus|sonnet|gpt/.test(key)) {
    return 'claude';
  }
  return 'other';
}

/**
 * Separa as janelas de cota (sessão 5h e semanal) por grupo (`gemini` vs `claude`).
 * @param {object} parsed
 */
function summarizeGroupQuotas(parsed) {
  const buckets = Array.isArray(parsed?.buckets) ? parsed.buckets : [];
  const geminiBuckets = buckets.filter((b) => classifyBucketGroup(b) === 'gemini');
  const claudeBuckets = buckets.filter((b) => classifyBucketGroup(b) === 'claude');
  return {
    gemini: summarizeWindowPcts(geminiBuckets),
    claude: summarizeWindowPcts(claudeBuckets),
    overall: {
      sessionPct: parsed?.sessionPct ?? null,
      weeklyPct: parsed?.weeklyPct ?? null,
    },
  };
}

function meetsQuotaReserve(windowSummary, minSessionPct, minWeeklyPct) {
  const sessionOk =
    windowSummary.sessionPct === null || windowSummary.sessionPct >= minSessionPct;
  const weeklyOk =
    windowSummary.weeklyPct === null || windowSummary.weeklyPct >= minWeeklyPct;
  return sessionOk && weeklyOk;
}

/**
 * Define o plano de execução do ciclo considerando o modo Role-Swap:
 * - Normal: Builder Gemini (AGY) -> Reviewer Claude (AGY)
 * - Swap: Builder Claude Code CLI -> Reviewer Gemini (AGY)
 * - Blocked: cota insuficiente mesmo considerando o modo Swap
 */
function resolveLoopExecutionPlan(parsed, options = {}) {
  const minSessionPct = Number.isFinite(options.minSessionPct) ? options.minSessionPct : 15;
  const minWeeklyPct = Number.isFinite(options.minWeeklyPct) ? options.minWeeklyPct : 20;
  const minReviewSessionPct = Number.isFinite(options.minReviewSessionPct)
    ? options.minReviewSessionPct
    : 5;
  const minReviewWeeklyPct = Number.isFinite(options.minReviewWeeklyPct)
    ? options.minReviewWeeklyPct
    : 5;

  const claudeSwapEnabled = Boolean(options.claudeSwapEnabled);
  const builderModel = options.builderModel || null;
  const reviewerModel = options.reviewerModel || null;
  const scoutModel = options.scoutModel || null;
  const claudeBuilderModel = options.claudeBuilderModel || 'sonnet';
  const claudeBuilderEffort = options.claudeBuilderEffort || 'medium';
  const claudeReviewerModel = options.claudeReviewerModel || 'opus';
  const claudeReviewerEffort = options.claudeReviewerEffort || 'medium';
  const claudeScoutModel = options.claudeScoutModel || 'opus';
  const claudeScoutEffort = options.claudeScoutEffort || 'medium';
  const swapReviewerModel = options.swapReviewerModel || 'gemini-4-neon-medium';

  const groups = summarizeGroupQuotas(parsed);

  if (!parsed || !parsed.ok) {
    return {
      ok: false,
      status: 'error',
      exitCode: 1,
      mode: 'blocked',
      swapReason: null,
      reason: parsed?.reason ?? 'Falha ao ler cota do agy.',
      groups,
      builder: null,
      reviewer: null,
      scout: null,
    };
  }

  const hasGemini = groups.gemini.sessionPct !== null || groups.gemini.weeklyPct !== null;
  const hasClaude = groups.claude.sessionPct !== null || groups.claude.weeklyPct !== null;
  const geminiSummary = hasGemini ? groups.gemini : groups.overall;
  const claudeSummary = hasClaude ? groups.claude : groups.overall;

  const geminiBuilderOk = meetsQuotaReserve(geminiSummary, minSessionPct, minWeeklyPct);
  const claudeAgyOk = meetsQuotaReserve(claudeSummary, minSessionPct, minWeeklyPct);
  const geminiReviewOk = meetsQuotaReserve(geminiSummary, minReviewSessionPct, minReviewWeeklyPct);

  // Scout volta automaticamente ao Antigravity assim que Gemini resetar acima da reserva
  const scout = geminiBuilderOk
    ? { provider: 'agy', model: scoutModel, effort: null }
    : claudeSwapEnabled
      ? { provider: 'claude', model: claudeScoutModel, effort: claudeScoutEffort }
      : null;

  if (geminiBuilderOk && claudeAgyOk) {
    return {
      ok: true,
      status: 'ok',
      exitCode: 0,
      mode: 'normal',
      swapReason: null,
      reason: `Modo Normal (Gemini: ${geminiSummary.sessionPct ?? 'n/a'}% 5h / ${geminiSummary.weeklyPct ?? 'n/a'}% sem | Claude AGY: ${claudeSummary.sessionPct ?? 'n/a'}% 5h / ${claudeSummary.weeklyPct ?? 'n/a'}% sem)`,
      groups,
      builder: { provider: 'agy', model: builderModel, effort: null },
      reviewer: { provider: 'agy', model: reviewerModel, effort: null },
      scout,
    };
  }

  if (claudeSwapEnabled && geminiReviewOk) {
    const reasons = [];
    if (!claudeAgyOk) {
      reasons.push(
        `Claude AGY abaixo da reserva (${claudeSummary.sessionPct ?? 'n/a'}% 5h / ${claudeSummary.weeklyPct ?? 'n/a'}% sem)`
      );
    }
    if (!geminiBuilderOk) {
      reasons.push(
        `Gemini abaixo da reserva de Builder (${geminiSummary.sessionPct ?? 'n/a'}% 5h / ${geminiSummary.weeklyPct ?? 'n/a'}% sem)`
      );
    }
    const swapReason = reasons.join('; ');
    return {
      ok: true,
      status: 'swap',
      exitCode: 0,
      mode: 'swap',
      swapReason,
      reason: `Modo Swap ativo (${swapReason}) — Builder: Claude Code (${claudeBuilderModel}/${claudeBuilderEffort}) | Reviewer: Gemini (${swapReviewerModel})`,
      groups,
      builder: { provider: 'claude', model: claudeBuilderModel, effort: claudeBuilderEffort },
      reviewer: { provider: 'agy', model: swapReviewerModel, effort: null },
      scout,
    };
  }

  if (claudeSwapEnabled && !geminiReviewOk) {
    const swapReason = `Gemini abaixo da reserva de review (${geminiSummary.sessionPct ?? 'n/a'}% 5h / ${geminiSummary.weeklyPct ?? 'n/a'}% sem < ${minReviewSessionPct}%/${minReviewWeeklyPct}%)`;
    return {
      ok: true,
      status: 'claude_full',
      exitCode: 0,
      mode: 'claude_full',
      swapReason,
      reason: `Modo Claude Full ativo (${swapReason}) — Builder: Claude Code (${claudeBuilderModel}/${claudeBuilderEffort}) | Reviewer: Claude Code (${claudeReviewerModel}/${claudeReviewerEffort})`,
      groups,
      builder: { provider: 'claude', model: claudeBuilderModel, effort: claudeBuilderEffort },
      reviewer: { provider: 'claude', model: claudeReviewerModel, effort: claudeReviewerEffort },
      scout,
    };
  }

  const baseReason = evaluateQuota(parsed, { minSessionPct, minWeeklyPct }).reason;
  return {
    ok: false,
    status: 'low_quota',
    exitCode: 2,
    mode: 'blocked',
    swapReason: null,
    reason: baseReason,
    groups,
    builder: null,
    reviewer: null,
    scout,
  };
}

/**
 * Faz parsing resiliente da saída de `agy usage --json` (JSON, NDJSON stream-json, plano ou texto).
 * @param {string} rawStdout
 */
function parseQuotaOutput(rawStdout) {
  const raw = String(rawStdout ?? '').trim();
  if (!raw) {
    return {
      ok: false,
      format: 'empty',
      sessionPct: null,
      weeklyPct: null,
      buckets: [],
      rawSummary: '',
      reason: 'Saída vazia ao consultar cota do agy.',
    };
  }

  // 1) Tenta JSON único (agy usage --json / --output-format json)
  const jsonCandidates = [raw];
  const ndjsonLines = raw
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.startsWith('{') && l.endsWith('}'));
  if (ndjsonLines.length > 1) {
    // stream-json costuma emitir command_result + result
    jsonCandidates.push(...ndjsonLines.slice().reverse());
  }

  for (const candidate of jsonCandidates) {
    try {
      const parsed = JSON.parse(candidate);
      const buckets = extractBucketsFromObject(parsed);
      if (buckets.length > 0) {
        const { sessionPct, weeklyPct } = summarizeWindowPcts(buckets);
        return {
          ok: true,
          format: ndjsonLines.length > 1 && candidate !== raw ? 'stream-json' : 'json',
          sessionPct,
          weeklyPct,
          buckets,
          rawSummary: buckets.map((b) => `${b.id}: ${b.remainingPct}%`).join(', '),
        };
      }

      // Formato plano alternativo: { session, weekly } ou { sessionPct, weeklyPct }
      const sessionFlat =
        normalizePct(parsed?.sessionPct) ??
        normalizePct(parsed?.session_pct) ??
        normalizePct(parsed?.session?.remainingPct) ??
        normalizePct(parsed?.session?.remaining_fraction) ??
        normalizePct(parsed?.session);
      const weeklyFlat =
        normalizePct(parsed?.weeklyPct) ??
        normalizePct(parsed?.weekly_pct) ??
        normalizePct(parsed?.weekly?.remainingPct) ??
        normalizePct(parsed?.weekly?.remaining_fraction) ??
        normalizePct(parsed?.weekly);

      if (sessionFlat !== null || weeklyFlat !== null) {
        const syntheticBuckets = [];
        if (sessionFlat !== null) {
          syntheticBuckets.push({ id: 'session', group: '', window: 'session', remainingPct: sessionFlat, resetTime: null });
        }
        if (weeklyFlat !== null) {
          syntheticBuckets.push({ id: 'weekly', group: '', window: 'weekly', remainingPct: weeklyFlat, resetTime: null });
        }
        return {
          ok: true,
          format: 'json-flat',
          sessionPct: sessionFlat,
          weeklyPct: weeklyFlat,
          buckets: syntheticBuckets,
          rawSummary: `session: ${sessionFlat ?? 'n/a'}%, weekly: ${weeklyFlat ?? 'n/a'}%`,
        };
      }
    } catch {
      // continua para fallback de texto
    }
  }

  // 2) Fallback textual (ex.: `agy usage` sem JSON)
  const sessionMatch = raw.match(/(?:session|sess[aã]o|5h|daily)[^\n%]{0,40}?(\d{1,3}(?:\.\d+)?)\s*%/i);
  const weeklyMatch = raw.match(/(?:weekly|semanal|7d|week)[^\n%]{0,40}?(\d{1,3}(?:\.\d+)?)\s*%/i);

  const sessionPct = sessionMatch ? Math.min(100, Number(sessionMatch[1])) : null;
  const weeklyPct = weeklyMatch ? Math.min(100, Number(weeklyMatch[1])) : null;

  if (sessionPct !== null || weeklyPct !== null) {
    const buckets = [];
    if (sessionPct !== null) {
      buckets.push({ id: 'session', group: '', window: 'session', remainingPct: sessionPct, resetTime: null });
    }
    if (weeklyPct !== null) {
      buckets.push({ id: 'weekly', group: '', window: 'weekly', remainingPct: weeklyPct, resetTime: null });
    }
    return {
      ok: true,
      format: 'text',
      sessionPct,
      weeklyPct,
      buckets,
      rawSummary: `session: ${sessionPct ?? 'n/a'}%, weekly: ${weeklyPct ?? 'n/a'}%`,
    };
  }

  return {
    ok: false,
    format: 'unknown',
    sessionPct: null,
    weeklyPct: null,
    buckets: [],
    rawSummary: raw.slice(0, 200),
    reason: 'Formato de cota do agy não reconhecido.',
  };
}

/**
 * Avalia se a cota parsed atende às reservas mínimas configuradas.
 * Códigos de saída: 0 = OK, 2 = abaixo da reserva, 1 = erro de parsing.
 */
function evaluateQuota(parsed, thresholds = {}) {
  const minSessionPct = Number.isFinite(thresholds.minSessionPct) ? thresholds.minSessionPct : 15;
  const minWeeklyPct = Number.isFinite(thresholds.minWeeklyPct) ? thresholds.minWeeklyPct : 20;

  if (!parsed || !parsed.ok) {
    return {
      ok: false,
      status: 'error',
      exitCode: 1,
      reason: parsed?.reason ?? 'Falha ao ler cota do agy.',
      sessionPct: null,
      weeklyPct: null,
    };
  }

  if (parsed.sessionPct !== null && parsed.sessionPct < minSessionPct) {
    return {
      ok: false,
      status: 'low_quota',
      exitCode: 2,
      reason: `Cota de sessão (${parsed.sessionPct}%) abaixo da reserva mínima (${minSessionPct}%).`,
      sessionPct: parsed.sessionPct,
      weeklyPct: parsed.weeklyPct,
    };
  }

  if (parsed.weeklyPct !== null && parsed.weeklyPct < minWeeklyPct) {
    return {
      ok: false,
      status: 'low_quota',
      exitCode: 2,
      reason: `Cota semanal (${parsed.weeklyPct}%) abaixo da reserva mínima (${minWeeklyPct}%).`,
      sessionPct: parsed.sessionPct,
      weeklyPct: parsed.weeklyPct,
    };
  }

  return {
    ok: true,
    status: 'ok',
    exitCode: 0,
    reason: `Cota OK (sessão: ${parsed.sessionPct ?? 'n/a'}%, semanal: ${parsed.weeklyPct ?? 'n/a'}%).`,
    sessionPct: parsed.sessionPct,
    weeklyPct: parsed.weeklyPct,
  };
}

/**
 * Detecta mensagens típicas de esgotamento de cota / rate limit.
 * @param {string} text
 * @returns {boolean}
 */
function isQuotaErrorText(text) {
  const sample = String(text ?? '').toLowerCase();
  if (!sample) {
    return false;
  }
  return /resource_exhausted|quota\s*(exceeded|exhausted|limit|reached)|rate[\s_-]?limit|\b429\b|too many requests|usage limit|limit reached|cota\s+(esgotada|excedida|atingida)/.test(
    sample
  );
}

/**
 * Determina se uma execução do `agy` falhou por esgotamento real de cota.
 * Evita falsos positivos quando o processo termina com sucesso (exitCode 0) e o modelo
 * apenas menciona "HTTP 429" ou "rate limit" no resumo de código/testes (ex.: T07).
 * @param {{ ok?: boolean; exitCode?: number; stdout?: string; stderr?: string }} [run]
 * @returns {boolean}
 */
function detectAgyQuotaError({ ok = false, exitCode = 1, stdout = '', stderr = '' } = {}) {
  const out = String(stdout ?? '').trim();
  const err = String(stderr ?? '').trim();

  if (!ok || exitCode !== 0) {
    return isQuotaErrorText(err) || isQuotaErrorText(out);
  }

  // Mesmo com exitCode 0, respeita envelope JSON explícito de erro do agy
  if (out.startsWith('{') && out.endsWith('}')) {
    try {
      const parsed = JSON.parse(out);
      const status = String(parsed?.status ?? '').toUpperCase();
      if (status === 'ERROR' || status === 'FAILED' || parsed?.is_error === true) {
        return isQuotaErrorText(
          [parsed?.error, parsed?.message, parsed?.response, err].filter(Boolean).join('\n')
        );
      }
    } catch {
      // não é JSON único válido — trata como texto normal
    }
  }

  if (!out && err) {
    return isQuotaErrorText(err);
  }

  return false;
}

/**
 * Percorre texto procurando todos os blocos `{ ... }` balanceados que sejam JSON válidos.
 * Diferente de parar no primeiro `{`, continua avançando quando um bloco `{...}` não é JSON.
 * @param {string} text
 * @returns {Record<string, unknown>[]}
 */
function scanBalancedJsonObjects(text) {
  const results = [];
  const raw = String(text ?? '');
  let idx = raw.indexOf('{');

  while (idx !== -1) {
    let depth = 0;
    let inString = false;
    let escaped = false;
    let matchedEnd = -1;

    for (let i = idx; i < raw.length; i += 1) {
      const ch = raw[i];
      if (inString) {
        if (escaped) {
          escaped = false;
        } else if (ch === '\\') {
          escaped = true;
        } else if (ch === '"') {
          inString = false;
        }
        continue;
      }
      if (ch === '"') {
        inString = true;
      } else if (ch === '{') {
        depth += 1;
      } else if (ch === '}') {
        depth -= 1;
        if (depth === 0) {
          matchedEnd = i;
          break;
        }
      }
    }

    if (matchedEnd !== -1) {
      const candidate = raw.slice(idx, matchedEnd + 1);
      try {
        const parsed = JSON.parse(candidate);
        if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
          results.push(parsed);
          idx = raw.indexOf('{', matchedEnd + 1);
          continue;
        }
      } catch {
        // não é JSON válido; continua buscando a partir do próximo '{'
      }
    }
    idx = raw.indexOf('{', idx + 1);
  }

  return results;
}

/**
 * Coleta recursivamente objetos JSON dentro de texto bruto, envelopes JSON/NDJSON do `agy`,
 * blocos markdown cercados (` ```json ... ``` `) e varredura balanceada de chaves.
 * @param {string} rawOutput
 * @returns {Record<string, unknown>[]}
 */
function extractAllJsonObjects(rawOutput) {
  const collected = [];
  const visitedStrings = new Set();

  function collectFromValue(value, depth) {
    if (depth > 4 || value === null || value === undefined) {
      return;
    }
    if (typeof value === 'string') {
      collectFromText(value, depth + 1);
      return;
    }
    if (typeof value !== 'object' || Array.isArray(value)) {
      return;
    }

    // Prioriza campos de envelope conhecidos do agy (ex.: structured_output antes do wrapper externo)
    const obj = value;
    if (obj.structured_output !== undefined) {
      collectFromValue(obj.structured_output, depth + 1);
    }
    if (obj.response !== undefined) {
      collectFromValue(obj.response, depth + 1);
    }
    if (obj.result !== undefined) {
      collectFromValue(obj.result, depth + 1);
    }
    if (obj.output !== undefined) {
      collectFromValue(obj.output, depth + 1);
    }
    if (obj.text !== undefined) {
      collectFromValue(obj.text, depth + 1);
    }
    if (obj.message && typeof obj.message === 'object' && obj.message.content !== undefined) {
      collectFromValue(obj.message.content, depth + 1);
    }
    if (obj.command && typeof obj.command === 'object' && obj.command.data !== undefined) {
      collectFromValue(obj.command.data, depth + 1);
    }

    collected.push(obj);
  }

  function collectFromText(input, depth) {
    const raw = String(input ?? '').trim();
    if (!raw || depth > 4 || visitedStrings.has(raw)) {
      return;
    }
    visitedStrings.add(raw);

    // 1) JSON direto (com desembrulhamento de envelope)
    try {
      const direct = JSON.parse(raw);
      if (direct && typeof direct === 'object' && !Array.isArray(direct)) {
        collectFromValue(direct, depth);
        return;
      }
    } catch {
      // continua para NDJSON, fences e varredura balanceada
    }

    // 2) NDJSON (stream-json): tenta linhas de trás pra frente (resultado final primeiro)
    const lines = raw
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter((l) => l.startsWith('{') && l.endsWith('}'));
    if (lines.length > 1) {
      for (let i = lines.length - 1; i >= 0; i -= 1) {
        try {
          const lineObj = JSON.parse(lines[i]);
          if (lineObj && typeof lineObj === 'object' && !Array.isArray(lineObj)) {
            collectFromValue(lineObj, depth + 1);
          }
        } catch {
          // ignora linha NDJSON inválida
        }
      }
    }

    // 3) Todos os blocos cercados ```json ... ``` ou ``` ... ```
    const fenceRe = /```(?:json)?\s*([\s\S]*?)```/gi;
    let fenceMatch;
    while ((fenceMatch = fenceRe.exec(raw)) !== null) {
      const inner = (fenceMatch[1] ?? '').trim();
      if (!inner || !inner.includes('{')) {
        continue;
      }
      try {
        const fenced = JSON.parse(inner);
        if (fenced && typeof fenced === 'object' && !Array.isArray(fenced)) {
          collectFromValue(fenced, depth + 1);
          continue;
        }
      } catch {
        // tenta varredura balanceada dentro do bloco cercado
      }
      for (const found of scanBalancedJsonObjects(inner)) {
        collectFromValue(found, depth + 1);
      }
    }

    // 4) Varredura balanceada de todos os objetos `{ ... }` no texto completo
    for (const found of scanBalancedJsonObjects(raw)) {
      collectFromValue(found, depth + 1);
    }
  }

  collectFromText(rawOutput, 0);
  return collected;
}

/**
 * Extrai um objeto JSON válido de texto puro, envelopes JSON/NDJSON, blocos ```json```
 * ou texto com prosa. Quando `predicate` é informado, retorna o primeiro candidato que satisfaz o filtro.
 * @param {string} rawOutput
 * @param {(obj: Record<string, unknown>) => boolean} [predicate]
 */
function extractJsonObject(rawOutput, predicate) {
  const candidates = extractAllJsonObjects(rawOutput);
  if (candidates.length === 0) {
    return null;
  }
  if (typeof predicate === 'function') {
    return candidates.find((candidate) => predicate(candidate)) ?? null;
  }
  return candidates[0];
}

function isValidReviewerDecisionValue(val) {
  if (typeof val !== 'string') {
    return false;
  }
  const normalized = val.trim().toUpperCase();
  return normalized === 'APPROVE' || normalized === 'REQUEST_CHANGES';
}

/**
 * Faz parsing e valida o contrato JSON estruturado do Agente 3 (Reviewer).
 * @param {string} rawOutput
 */
function parseReviewerOutput(rawOutput) {
  const candidates = extractAllJsonObjects(rawOutput);
  if (candidates.length === 0) {
    return { ok: false, reason: 'JSON estruturado não encontrado na resposta do Reviewer.' };
  }

  const validObj = candidates.find((candidate) => isValidReviewerDecisionValue(candidate.decision));
  const obj = validObj ?? candidates.find((candidate) => Object.prototype.hasOwnProperty.call(candidate, 'decision'));

  if (!obj) {
    return { ok: false, reason: 'JSON estruturado não encontrado na resposta do Reviewer.' };
  }

  const decision = typeof obj.decision === 'string' ? obj.decision.trim().toUpperCase() : '';
  if (decision !== 'APPROVE' && decision !== 'REQUEST_CHANGES') {
    return {
      ok: false,
      reason: `Campo "decision" inválido: "${String(obj.decision ?? '')}". Esperado APPROVE ou REQUEST_CHANGES.`,
    };
  }

  const commitMessage =
    typeof obj.commitMessage === 'string' && obj.commitMessage.trim()
      ? obj.commitMessage.trim()
      : 'chore: apply autonomous improvement';

  const summary = typeof obj.summary === 'string' ? obj.summary.trim() : '';

  const capabilityAdded =
    obj.capabilityAdded === null || obj.capabilityAdded === undefined
      ? null
      : typeof obj.capabilityAdded === 'string' && obj.capabilityAdded.trim()
        ? obj.capabilityAdded.trim()
        : null;

  const issues = Array.isArray(obj.issues)
    ? obj.issues.map((item) => String(item).trim()).filter((item) => item.length > 0)
    : [];

  return {
    ok: true,
    value: {
      decision,
      commitMessage,
      summary,
      capabilityAdded,
      issues,
    },
  };
}

/**
 * Sanitiza e resume os últimos caracteres de stderr/stdout para log de diagnóstico.
 * @param {string} stdout
 * @param {string} stderr
 * @param {number} [maxChars=500]
 */
function formatFailureSnippet(stdout, stderr, maxChars = 500) {
  const limit = Number.isFinite(maxChars) && maxChars > 0 ? Math.floor(maxChars) : 500;
  const clean = (value) =>
    String(value ?? '')
      .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '')
      .replace(/\r\n/g, '\n')
      .trim();

  const stderrTail = clean(stderr).slice(-limit);
  const stdoutTail = clean(stdout).slice(-limit);
  const parts = [];
  if (stderrTail) {
    parts.push(`stderr: ${stderrTail}`);
  }
  if (stdoutTail) {
    parts.push(`stdout: ${stdoutTail}`);
  }
  return parts.length > 0 ? parts.join(' | ') : '(stdout e stderr vazios)';
}

/**
 * Extrai a parte mais informativa da falha de um portão determinístico
 * (priorizando `Summary of all failing tests`, `FAIL ` ou `error TS`),
 * evitando exibir apenas o cabeçalho e linhas `PASS`.
 * @param {string} errorOutput
 * @param {number} [maxChars=600]
 * @returns {string}
 */
function extractGateFailureSummary(errorOutput, maxChars = 600) {
  const limit = Number.isFinite(maxChars) && maxChars > 0 ? Math.floor(maxChars) : 600;
  const raw = String(errorOutput ?? '').replace(/\r\n/g, '\n').trim();
  if (!raw) {
    return '(sem saída de erro)';
  }

  const firstNewline = raw.indexOf('\n');
  const header = firstNewline === -1 ? raw : raw.slice(0, firstNewline).trim();
  const body = firstNewline === -1 ? '' : raw.slice(firstNewline + 1).trim();

  if (!body || raw.length <= limit) {
    return raw.slice(0, limit);
  }

  const markers = [
    body.indexOf('Summary of all failing tests'),
    body.search(/^FAIL\s+/m),
    body.search(/error TS\d+:/),
    body.search(/\bSIGSEGV\b|\bELIFECYCLE\b|Error:/),
  ].filter((idx) => idx >= 0);

  const bestIdx = markers.length > 0 ? Math.min(...markers) : -1;
  const budget = Math.max(80, limit - header.length - 1);
  const excerpt =
    bestIdx >= 0
      ? body.slice(bestIdx, bestIdx + budget).trim()
      : body.slice(-budget).trim();

  return `${header}\n${excerpt}`.slice(0, limit);
}

/**
 * Executa o Reviewer com 1 retry barato imediato caso a resposta venha sem JSON válido
 * (sem reexecutar o Builder nem desperdiçar portões verdes).
 */
async function runReviewerWithRetry({ invokeReviewer, parseOutput = parseReviewerOutput, onRetry }) {
  let lastRun = null;
  let lastReason = 'Erro desconhecido ao executar Reviewer.';

  for (let attempt = 1; attempt <= 2; attempt += 1) {
    const run = await invokeReviewer({ attempt, strictRetry: attempt === 2 });
    lastRun = run;

    if (run?.isQuotaError) {
      return { ok: false, isQuotaError: true, attempts: attempt, reason: 'Cota esgotada.', lastRun: run };
    }

    if (run?.ok) {
      const parsed = parseOutput(run.stdout);
      if (parsed.ok) {
        return {
          ok: true,
          isQuotaError: false,
          attempts: attempt,
          value: parsed.value,
          lastRun: run,
        };
      }
      lastReason = `Resposta inválida do Reviewer: ${parsed.reason}`;
    } else {
      lastReason = `Reviewer falhou (exit ${run?.exitCode ?? 'unknown'}).`;
    }

    if (attempt === 1 && typeof onRetry === 'function') {
      await onRetry({ attempt, run, reason: lastReason });
    }
  }

  return {
    ok: false,
    isQuotaError: false,
    attempts: 2,
    reason: lastReason,
    lastRun,
  };
}

/**
 * Faz parsing da saída JSON do Agente 1 (Scout) contendo propostas.
 * @param {string} rawOutput
 */
function parseScoutOutput(rawOutput) {
  const obj = extractJsonObject(rawOutput);
  if (!obj || !Array.isArray(obj.proposals)) {
    return { ok: false, reason: 'Campo "proposals" ausente ou inválido na resposta do Scout.' };
  }

  const proposals = [];
  for (const item of obj.proposals) {
    if (!item || typeof item !== 'object') {
      continue;
    }
    const title = typeof item.title === 'string' ? item.title.trim() : '';
    const description = typeof item.description === 'string' ? item.description.trim() : '';
    if (title && description) {
      proposals.push({ title, description });
    }
  }

  if (proposals.length === 0) {
    return { ok: false, reason: 'Nenhuma proposta válida retornada pelo Scout.' };
  }

  return { ok: true, proposals: proposals.slice(0, 5) };
}

const TASK_LINE_RE = /^-\s+\[([ xX!])\]\s+\*\*(T\d+)(?:\s*[—-]\s*([^*]+?))?\*\*:?\s*(.+)$/;
const PROPOSAL_LINE_RE = /^-\s+\[([ xX\-])\]\s+\*\*(P\d+)\*\*:\s*(.+)$/;

function parseBacklogTasks(markdown) {
  const lines = String(markdown ?? '').split(/\r?\n/);
  const tasks = [];
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i] ?? '';
    const match = line.match(TASK_LINE_RE);
    if (match) {
      const marker = match[1].toLowerCase();
      const rawTitlePrefix = match[3] ? match[3].replace(/:\s*$/, '').trim() : null;
      const body = match[4].trim();
      tasks.push({
        id: match[2],
        status: marker === ' ' ? 'pending' : marker === 'x' ? 'done' : 'blocked',
        marker: match[1],
        titlePrefix: rawTitlePrefix,
        description: rawTitlePrefix ? `${rawTitlePrefix}: ${body}` : body,
        lineIndex: i,
        rawLine: line,
      });
    }
  }
  return tasks;
}

function getNextPendingTask(markdown) {
  return parseBacklogTasks(markdown).find((t) => t.status === 'pending') ?? null;
}

function getNextTaskId(markdown) {
  const tasks = parseBacklogTasks(markdown);
  let maxNum = 0;
  for (const task of tasks) {
    const num = Number.parseInt(task.id.slice(1), 10);
    if (Number.isFinite(num) && num > maxNum) {
      maxNum = num;
    }
  }
  return `T${String(maxNum + 1).padStart(2, '0')}`;
}

function updateTaskStatus(markdown, taskId, newStatus, note) {
  const targetMarker =
    newStatus === 'done' || newStatus === 'x'
      ? 'x'
      : newStatus === 'blocked' || newStatus === '!'
        ? '!'
        : ' ';

  const lines = String(markdown ?? '').split(/\r?\n/);
  let updated = false;
  for (let i = 0; i < lines.length; i += 1) {
    const match = lines[i].match(TASK_LINE_RE);
    if (match && match[2].toUpperCase() === String(taskId).toUpperCase()) {
      const cleanNote = note && String(note).replace(/\s+/g, ' ').trim();
      const suffix = cleanNote ? ` _(nota: ${cleanNote})_` : '';
      const rawTitlePrefix = match[3] ? match[3].replace(/:\s*$/, '').trim() : null;
      const body = match[4].trim();
      lines[i] = rawTitlePrefix
        ? `- [${targetMarker}] **${match[2]} — ${rawTitlePrefix}:** ${body}${suffix}`
        : `- [${targetMarker}] **${match[2]}**: ${body}${suffix}`;
      updated = true;
      break;
    }
  }

  if (!updated) {
    return { ok: false, markdown: String(markdown ?? ''), reason: `Tarefa ${taskId} não encontrada.` };
  }
  return { ok: true, markdown: lines.join('\n') };
}

function addBacklogTask(markdown, description, options = {}) {
  const text = String(description ?? '').trim();
  if (!text) {
    return { ok: false, markdown: String(markdown ?? ''), taskId: null, reason: 'Descrição vazia.' };
  }

  const base = String(markdown ?? '');
  const taskId = getNextTaskId(base);
  const titlePrefix =
    typeof options.titlePrefix === 'string' && options.titlePrefix.trim()
      ? options.titlePrefix.replace(/:\s*$/, '').trim()
      : null;
  const newLine = titlePrefix
    ? `- [ ] **${taskId} — ${titlePrefix}:** ${text}`
    : `- [ ] **${taskId}**: ${text}`;
  const position = options.position === 'top' ? 'top' : 'bottom';
  const lines = base.split(/\r?\n/);

  if (position === 'top') {
    const firstTaskIdx = lines.findIndex((l) => TASK_LINE_RE.test(l));
    if (firstTaskIdx >= 0) {
      lines.splice(firstTaskIdx, 0, newLine);
    } else {
      lines.push(newLine);
    }
  } else {
    let lastTaskIdx = -1;
    for (let i = 0; i < lines.length; i += 1) {
      if (TASK_LINE_RE.test(lines[i])) {
        lastTaskIdx = i;
      }
    }
    if (lastTaskIdx >= 0) {
      lines.splice(lastTaskIdx + 1, 0, newLine);
    } else {
      if (lines.length > 0 && lines[lines.length - 1] !== '') {
        lines.push('');
      }
      lines.push(newLine);
    }
  }

  const output = lines.join('\n');
  return {
    ok: true,
    taskId,
    markdown: output.endsWith('\n') ? output : `${output}\n`,
  };
}

function parseProposals(markdown) {
  const lines = String(markdown ?? '').split(/\r?\n/);
  const proposals = [];
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i] ?? '';
    const match = line.match(PROPOSAL_LINE_RE);
    if (match) {
      const marker = match[1].toLowerCase();
      proposals.push({
        id: match[2],
        status: marker === ' ' ? 'pending' : marker === 'x' ? 'approved' : 'discarded',
        marker: match[1],
        text: match[3].trim(),
        lineIndex: i,
        rawLine: line,
      });
    }
  }
  return proposals;
}

function getNextProposalId(markdown) {
  const proposals = parseProposals(markdown);
  let maxNum = 0;
  for (const p of proposals) {
    const num = Number.parseInt(p.id.slice(1), 10);
    if (Number.isFinite(num) && num > maxNum) {
      maxNum = num;
    }
  }
  return `P${String(maxNum + 1).padStart(2, '0')}`;
}

function appendProposals(markdown, newProposals) {
  const base = String(markdown ?? '');
  const list = Array.isArray(newProposals) ? newProposals : [];
  const added = [];

  const lines = base.split(/\r?\n/);
  if (lines.length > 0 && lines[lines.length - 1] !== '') {
    lines.push('');
  }

  for (const item of list) {
    const title = String(item?.title ?? '').trim();
    const description = String(item?.description ?? '').trim();
    if (!title && !description) {
      continue;
    }
    const id = getNextProposalId(lines.join('\n'));
    const body = title && description ? `${title} — ${description}` : title || description;
    lines.push(`- [ ] **${id}**: ${body}`);
    added.push({ id, title, description, body });
  }

  const out = lines.join('\n');
  return {
    ok: added.length > 0,
    added,
    markdown: out.endsWith('\n') ? out : `${out}\n`,
  };
}

function approveProposal(proposalsMd, backlogMd, proposalId) {
  const targetId = String(proposalId ?? '').trim().toUpperCase();
  const lines = String(proposalsMd ?? '').split(/\r?\n/);
  let foundLineIdx = -1;
  let foundText = '';
  let alreadyStatus = null;

  for (let i = 0; i < lines.length; i += 1) {
    const match = lines[i].match(PROPOSAL_LINE_RE);
    if (match && match[2].toUpperCase() === targetId) {
      foundLineIdx = i;
      foundText = match[3].trim();
      const marker = match[1].toLowerCase();
      alreadyStatus = marker === ' ' ? 'pending' : marker === 'x' ? 'approved' : 'discarded';
      break;
    }
  }

  if (foundLineIdx === -1) {
    return {
      ok: false,
      proposalsMd: String(proposalsMd ?? ''),
      backlogMd: String(backlogMd ?? ''),
      taskId: null,
      reason: `Proposta ${targetId} não encontrada.`,
    };
  }
  if (alreadyStatus === 'approved') {
    return {
      ok: false,
      proposalsMd: String(proposalsMd ?? ''),
      backlogMd: String(backlogMd ?? ''),
      taskId: null,
      reason: `Proposta ${targetId} já foi aprovada anteriormente.`,
    };
  }
  if (alreadyStatus === 'discarded') {
    return {
      ok: false,
      proposalsMd: String(proposalsMd ?? ''),
      backlogMd: String(backlogMd ?? ''),
      taskId: null,
      reason: `Proposta ${targetId} já foi descartada.`,
    };
  }

  const backlogResult = addBacklogTask(backlogMd, foundText, { position: 'bottom' });
  if (!backlogResult.ok) {
    return {
      ok: false,
      proposalsMd: String(proposalsMd ?? ''),
      backlogMd: String(backlogMd ?? ''),
      taskId: null,
      reason: backlogResult.reason,
    };
  }

  lines[foundLineIdx] = `- [x] **${targetId}**: ${foundText}`;
  const updatedProposals = lines.join('\n');

  return {
    ok: true,
    taskId: backlogResult.taskId,
    proposalText: foundText,
    proposalsMd: updatedProposals.endsWith('\n') ? updatedProposals : `${updatedProposals}\n`,
    backlogMd: backlogResult.markdown,
  };
}

function discardProposal(proposalsMd, proposalId) {
  const targetId = String(proposalId ?? '').trim().toUpperCase();
  const lines = String(proposalsMd ?? '').split(/\r?\n/);
  let foundLineIdx = -1;
  let foundText = '';

  for (let i = 0; i < lines.length; i += 1) {
    const match = lines[i].match(PROPOSAL_LINE_RE);
    if (match && match[2].toUpperCase() === targetId) {
      foundLineIdx = i;
      foundText = match[3].trim();
      break;
    }
  }

  if (foundLineIdx === -1) {
    return {
      ok: false,
      proposalsMd: String(proposalsMd ?? ''),
      reason: `Proposta ${targetId} não encontrada.`,
    };
  }

  lines[foundLineIdx] = `- [-] **${targetId}**: ${foundText}`;
  const updated = lines.join('\n');
  return {
    ok: true,
    proposalsMd: updated.endsWith('\n') ? updated : `${updated}\n`,
  };
}

/**
 * Interpreta o argumento de /aprovar ou /descartar:
 * - "todas" | "tudo" | "all" | "*" -> todas as pendentes
 * - "P01" ou "P01 P02, P03" -> lista deduplicada de IDs
 */
function parseProposalTargetArg(rawArg) {
  const trimmed = String(rawArg ?? '').trim();
  if (!trimmed) {
    return { mode: 'invalid', ids: [] };
  }
  if (/^(todas|tudo|all|\*)$/i.test(trimmed)) {
    return { mode: 'all', ids: [] };
  }
  const tokens = trimmed.split(/[\s,;]+/).filter(Boolean);
  if (tokens.length === 0 || !tokens.every((tok) => /^P\d+$/i.test(tok))) {
    return { mode: 'invalid', ids: [] };
  }
  const seen = new Set();
  const ids = [];
  for (const tok of tokens) {
    const upper = tok.toUpperCase();
    if (!seen.has(upper)) {
      seen.add(upper);
      ids.push(upper);
    }
  }
  return { mode: 'ids', ids };
}

/**
 * Aprova uma, várias ou todas as propostas pendentes em uma única operação atômica.
 */
function approveProposalsBatch(proposalsMd, backlogMd, targetArg) {
  const parsed = parseProposalTargetArg(targetArg);
  if (parsed.mode === 'invalid') {
    return {
      ok: false,
      approved: [],
      errors: [],
      proposalsMd: String(proposalsMd ?? ''),
      backlogMd: String(backlogMd ?? ''),
      reason: 'Uso: /aprovar P01 | /aprovar P01 P02 | /aprovar todas',
    };
  }

  const targetIds =
    parsed.mode === 'all'
      ? parseProposals(proposalsMd)
          .filter((p) => p.status === 'pending')
          .map((p) => p.id)
      : parsed.ids;

  if (targetIds.length === 0) {
    return {
      ok: false,
      approved: [],
      errors: [],
      proposalsMd: String(proposalsMd ?? ''),
      backlogMd: String(backlogMd ?? ''),
      reason: 'Nenhuma proposta pendente para aprovar.',
    };
  }

  let currentProposalsMd = String(proposalsMd ?? '');
  let currentBacklogMd = String(backlogMd ?? '');
  const approved = [];
  const errors = [];

  for (const id of targetIds) {
    const res = approveProposal(currentProposalsMd, currentBacklogMd, id);
    if (res.ok) {
      currentProposalsMd = res.proposalsMd;
      currentBacklogMd = res.backlogMd;
      approved.push({ proposalId: id, taskId: res.taskId, proposalText: res.proposalText });
    } else {
      errors.push({ proposalId: id, reason: res.reason });
    }
  }

  return {
    ok: approved.length > 0,
    approved,
    errors,
    proposalsMd: currentProposalsMd,
    backlogMd: currentBacklogMd,
    reason:
      approved.length === 0
        ? errors.map((e) => e.reason).join(' ') || 'Não foi possível aprovar as propostas.'
        : undefined,
  };
}

/**
 * Descarta uma, várias ou todas as propostas pendentes em uma única operação atômica.
 */
function discardProposalsBatch(proposalsMd, targetArg) {
  const parsed = parseProposalTargetArg(targetArg);
  if (parsed.mode === 'invalid') {
    return {
      ok: false,
      discarded: [],
      errors: [],
      proposalsMd: String(proposalsMd ?? ''),
      reason: 'Uso: /descartar P01 | /descartar P01 P02 | /descartar todas',
    };
  }

  const targetIds =
    parsed.mode === 'all'
      ? parseProposals(proposalsMd)
          .filter((p) => p.status === 'pending')
          .map((p) => p.id)
      : parsed.ids;

  if (targetIds.length === 0) {
    return {
      ok: false,
      discarded: [],
      errors: [],
      proposalsMd: String(proposalsMd ?? ''),
      reason: 'Nenhuma proposta pendente para descartar.',
    };
  }

  let currentProposalsMd = String(proposalsMd ?? '');
  const discarded = [];
  const errors = [];

  for (const id of targetIds) {
    const res = discardProposal(currentProposalsMd, id);
    if (res.ok) {
      currentProposalsMd = res.proposalsMd;
      discarded.push(id);
    } else {
      errors.push({ proposalId: id, reason: res.reason });
    }
  }

  return {
    ok: discarded.length > 0,
    discarded,
    errors,
    proposalsMd: currentProposalsMd,
    reason:
      discarded.length === 0
        ? errors.map((e) => e.reason).join(' ') || 'Não foi possível descartar as propostas.'
        : undefined,
  };
}

function appendCapability(capabilitiesMd, capabilityLine, dateIso) {
  const entry = String(capabilityLine ?? '').trim();
  const base = String(capabilitiesMd ?? '');
  if (!entry) {
    return base;
  }

  const stamp = String(dateIso ?? new Date().toISOString().slice(0, 10)).slice(0, 10);
  const bullet = `- ${stamp}: ${entry.replace(/^[-*]\s+/, '')}`;
  const header = '## Evolução Recente';

  if (!base.includes(header)) {
    const trimmed = base.trimEnd();
    return `${trimmed}\n\n${header}\n${bullet}\n`;
  }

  const trimmed = base.trimEnd();
  return `${trimmed}\n${bullet}\n`;
}

/**
 * Faz parsing de mensagens do Telegram distinguindo texto livre de comandos iniciados por "/".
 * @param {string} rawText
 */
function parseTelegramCommand(rawText) {
  const raw = String(rawText ?? '').trim();
  if (!raw.startsWith('/')) {
    return { isCommand: false, cmd: '', arg: '', raw };
  }
  const spaceIdx = raw.indexOf(' ');
  const token = spaceIdx === -1 ? raw : raw.slice(0, spaceIdx);
  const cmd = token.split('@')[0].toLowerCase();
  const arg = spaceIdx === -1 ? '' : raw.slice(spaceIdx + 1).trim();
  return { isCommand: true, cmd, arg, raw };
}

function createEmptyReleaseGate(branch = 'auto/improvements') {
  return {
    status: 'idle',
    prNumber: null,
    prUrl: null,
    branch: String(branch || 'auto/improvements'),
    tasks: [],
    createdAt: null,
    updatedAt: null,
  };
}

function normalizeReleaseGateState(raw, defaultBranch = 'auto/improvements') {
  if (!raw || typeof raw !== 'object') {
    return createEmptyReleaseGate(defaultBranch);
  }
  const status =
    raw.status === 'awaiting_review' || raw.status === 'fixing' ? raw.status : 'idle';
  const tasks = Array.isArray(raw.tasks)
    ? raw.tasks
        .filter((t) => t && typeof t === 'object' && typeof t.id === 'string' && t.id.trim())
        .map((t) => ({
          id: t.id.trim(),
          sha: typeof t.sha === 'string' ? t.sha.trim() : '',
          commitMessage: typeof t.commitMessage === 'string' ? t.commitMessage.trim() : '',
          summary: typeof t.summary === 'string' ? t.summary.trim() : '',
        }))
    : [];
  return {
    status,
    prNumber:
      typeof raw.prNumber === 'number' && Number.isFinite(raw.prNumber) ? raw.prNumber : null,
    prUrl: typeof raw.prUrl === 'string' && raw.prUrl.trim() ? raw.prUrl.trim() : null,
    branch:
      typeof raw.branch === 'string' && raw.branch.trim()
        ? raw.branch.trim()
        : String(defaultBranch || 'auto/improvements'),
    tasks,
    createdAt: typeof raw.createdAt === 'string' ? raw.createdAt : null,
    updatedAt: typeof raw.updatedAt === 'string' ? raw.updatedAt : null,
  };
}

function recordTaskInReleaseGate(gate, taskEntry, nowIso = new Date().toISOString()) {
  const base = normalizeReleaseGateState(gate);
  const entry = {
    id: String(taskEntry?.id ?? '').trim(),
    sha: String(taskEntry?.sha ?? '').trim(),
    commitMessage: normalizeCommitMessage(taskEntry?.commitMessage, taskEntry?.id),
    summary: String(taskEntry?.summary ?? '').trim(),
  };
  const nextTasks = [...base.tasks.filter((t) => t.id.toUpperCase() !== entry.id.toUpperCase()), entry];
  return {
    ...base,
    tasks: nextTasks,
    createdAt: base.createdAt || nowIso,
    updatedAt: nowIso,
  };
}

function shouldTriggerReleaseGate(gate, options = {}) {
  const current = normalizeReleaseGateState(gate);
  const batchSize =
    Number.isFinite(options.batchSize) && options.batchSize > 0
      ? Math.floor(options.batchSize)
      : 3;
  const pendingBacklogCount = Number.isFinite(options.pendingBacklogCount)
    ? Math.max(0, Math.floor(options.pendingBacklogCount))
    : 0;

  if (current.tasks.length === 0) {
    return { trigger: false, reason: 'empty_batch' };
  }
  if (current.status === 'fixing') {
    return { trigger: true, reason: 'revision_complete' };
  }
  if (current.tasks.length >= batchSize) {
    return { trigger: true, reason: 'batch_full' };
  }
  if (pendingBacklogCount === 0) {
    return { trigger: true, reason: 'backlog_empty' };
  }
  return { trigger: false, reason: 'collecting' };
}

function markReleaseGateAwaitingReview(
  gate,
  { prNumber, prUrl },
  nowIso = new Date().toISOString()
) {
  const base = normalizeReleaseGateState(gate);
  return {
    ...base,
    status: 'awaiting_review',
    prNumber: Number.isFinite(prNumber) ? prNumber : base.prNumber,
    prUrl: prUrl ? String(prUrl).trim() : base.prUrl,
    createdAt: base.createdAt || nowIso,
    updatedAt: nowIso,
  };
}

function markReleaseGateFixing(gate, nowIso = new Date().toISOString()) {
  const base = normalizeReleaseGateState(gate);
  return {
    ...base,
    status: 'fixing',
    updatedAt: nowIso,
  };
}

function removeTaskFromReleaseGate(gate, taskId, nowIso = new Date().toISOString()) {
  const base = normalizeReleaseGateState(gate);
  const target = String(taskId ?? '').trim().toUpperCase();
  const idx = base.tasks.findIndex((t) => t.id.toUpperCase() === target);
  if (idx === -1) {
    return {
      ok: false,
      removedTask: null,
      gate: base,
      reason: `Tarefa ${target || taskId} não encontrada no lote atual.`,
    };
  }
  const removedTask = base.tasks[idx];
  const nextTasks = base.tasks.filter((_, i) => i !== idx);
  return {
    ok: true,
    removedTask,
    gate: {
      ...base,
      tasks: nextTasks,
      updatedAt: nowIso,
    },
  };
}

function buildReleasePrTitle(tasks) {
  const list = Array.isArray(tasks) ? tasks : [];
  if (list.length === 0) {
    return 'chore(auto): deliver autonomous batch';
  }
  if (list.length === 1) {
    return normalizeCommitMessage(list[0].commitMessage, list[0].id);
  }
  const ids = list.map((t) => String(t.id ?? '').trim()).filter(Boolean);
  const label = ids.length > 0 ? `${ids[0]}-${ids[ids.length - 1]}` : `${list.length}-tasks`;
  return normalizeCommitMessage(`feat(app): deliver autonomous batch ${label}`, ids[0] || 'batch');
}

function buildReleasePrBody(gate) {
  const current = normalizeReleaseGateState(gate);
  const lines = [
    '## Autonomous Batch Summary',
    '',
    `Branch: \`${current.branch}\` → \`main\``,
    `Total tasks in batch: **${current.tasks.length}**`,
    '',
    '### Included Tasks',
  ];

  if (current.tasks.length === 0) {
    lines.push('_No tasks remaining in this batch._');
  } else {
    for (const task of current.tasks) {
      const shortSha = task.sha ? `\`${task.sha.slice(0, 7)}\`` : '`pending`';
      lines.push(
        `- **${task.id}** (${shortSha}) — \`${task.commitMessage}\`${task.summary ? `\n  ${task.summary}` : ''}`
      );
    }
  }

  lines.push(
    '',
    '### Verification & Testing',
    '- Automated gates passed for every task (`pnpm typecheck`, `pnpm lint`, `pnpm test:unit`, `pnpm test:integration`).',
    '- Android APK published via `scripts/auto/build-and-publish.sh` (Firebase App Distribution / EAS).',
    '- Install the latest test build and verify the listed changes before approving.',
    '',
    '### Telegram Review Commands',
    '- `/aprovar_pr` — squash-merge into `main` and resume the loop',
    '- `/aprovar_pr <notes>` — squash-merge and queue follow-up task at top of backlog',
    '- `/revisar_pr <fix>` — keep PR open and run 1 targeted fix immediately',
    '- `/reverter <Txx>` — revert a single task commit from this batch and refresh PR/APK'
  );

  return lines.join('\n');
}

module.exports = {
  PROTECTED_BRANCHES,
  CONVENTIONAL_COMMIT_TYPES,
  normalizeCommitMessage,
  escapeTelegramHtml,
  formatTelegramHtml,
  formatActiveTaskStatus,
  chunkTelegramMessage,
  parseEnvContent,
  validateAutomationBranch,
  detectAgyCapabilities,
  parseQuotaOutput,
  evaluateQuota,
  classifyBucketGroup,
  summarizeGroupQuotas,
  resolveLoopExecutionPlan,
  isQuotaErrorText,
  detectAgyQuotaError,
  REVIEWER_JSON_SCHEMA,
  extractAllJsonObjects,
  extractJsonObject,
  parseReviewerOutput,
  formatFailureSnippet,
  extractGateFailureSummary,
  runReviewerWithRetry,
  parseScoutOutput,
  parseBacklogTasks,
  getNextPendingTask,
  getNextTaskId,
  updateTaskStatus,
  addBacklogTask,
  parseProposals,
  getNextProposalId,
  appendProposals,
  approveProposal,
  discardProposal,
  parseProposalTargetArg,
  approveProposalsBatch,
  discardProposalsBatch,
  appendCapability,
  parseTelegramCommand,
  createEmptyReleaseGate,
  normalizeReleaseGateState,
  recordTaskInReleaseGate,
  shouldTriggerReleaseGate,
  markReleaseGateAwaitingReview,
  markReleaseGateFixing,
  removeTaskFromReleaseGate,
  buildReleasePrTitle,
  buildReleasePrBody,
};
