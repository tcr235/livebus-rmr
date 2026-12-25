#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync, spawnSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import {
  REVIEWER_JSON_SCHEMA,
  appendCapability,
  extractGateFailureSummary,
  formatFailureSnippet,
  getNextPendingTask,
  normalizeCommitMessage,
  parseBacklogTasks,
  parseReviewerOutput,
  recordTaskInReleaseGate,
  runReviewerWithRetry,
  shouldTriggerReleaseGate,
  updateTaskStatus,
  validateAutomationBranch,
} from './auto-lib.js';
import {
  isClaudeSwapEnabled,
  loadAutoEnv,
  runAgentPrompt,
  withFileLock,
} from './agy-client.mjs';
import { checkQuota } from './check-quota.mjs';
import { sendTelegram } from './notify.mjs';
import {
  getBatchSize,
  loadReleaseGate,
  openOrUpdateReleaseGate,
  saveReleaseGate,
} from './release-gate.mjs';

loadAutoEnv();

const REPO_ROOT = path.resolve(process.env.AUTO_WORKDIR || process.cwd());
const BACKLOG_FILE = path.join(REPO_ROOT, 'AUTONOMOUS_BACKLOG.md');
const PROPOSALS_FILE = path.join(REPO_ROOT, 'PROPOSALS.md');
const CAPABILITIES_FILE = path.join(REPO_ROOT, 'docs', 'CAPABILITIES.md');
const AGENTS_FILE = path.join(REPO_ROOT, 'AGENTS.md');
const LOG_FILE = path.join(REPO_ROOT, 'AUTONOMOUS_LOG.md');
const STATE_FILE = path.join(REPO_ROOT, '.auto-loop-state.json');
const PAUSE_FILE = path.join(REPO_ROOT, '.auto-loop.paused');
const MD_LOCK_FILE = path.join(REPO_ROOT, '.auto-md.lock');
const REQUIRED_BRANCH = process.env.AUTO_BRANCH || 'auto/improvements';
const MAX_FAILURES_PER_TASK = 2;
const CLAUDE_BUILDER_MODEL = process.env.AUTO_CLAUDE_BUILDER_MODEL || 'sonnet';
const CLAUDE_BUILDER_EFFORT = process.env.AUTO_CLAUDE_BUILDER_EFFORT || 'medium';
const CLAUDE_REVIEWER_MODEL = process.env.AUTO_CLAUDE_REVIEWER_MODEL || 'opus';
const CLAUDE_REVIEWER_EFFORT = process.env.AUTO_CLAUDE_REVIEWER_EFFORT || 'medium';
const SWAP_REVIEWER_MODEL = process.env.AUTO_FALLBACK_REVIEWER_MODEL || 'gemini-4-neon-medium';

function formatRoleStage(baseStage, role, executionMode) {
  if (role?.provider === 'claude') {
    return `${baseStage} (Claude Code ${role.model || 'sonnet'})`;
  }
  if (executionMode === 'swap' && baseStage.startsWith('Reviewer')) {
    return `${baseStage} (Gemini)`;
  }
  return baseStage;
}

const PROTECTED_CONTROL_FILES = [
  'AUTONOMOUS_BACKLOG.md',
  'PROPOSALS.md',
  'docs/CAPABILITIES.md',
];

const IGNORED_GIT_EXCLUDES = [
  'AUTONOMOUS_LOG.md',
  'AUTONOMOUS_BUILD.log',
  '.auto-build.log',
  '.auto-loop.lock',
  '.auto-build.lock',
  '.auto-md.lock',
  '.auto-loop.paused',
  '.auto-loop-state.json',
  '.auto-release-gate.json',
  '.telegram-offset',
];

function appendLog(message) {
  const line = `[${new Date().toISOString()}] ${message}\n`;
  try {
    fs.appendFileSync(LOG_FILE, line, 'utf8');
  } catch {
    // ignora erro de log
  }
  console.log(line.trimEnd());
}

function runGit(args, options = {}) {
  return execFileSync('git', args, {
    cwd: REPO_ROOT,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
    ...options,
  }).trim();
}

function getCurrentBranch() {
  return runGit(['rev-parse', '--abbrev-ref', 'HEAD']);
}

function isWorktreeClean() {
  const status = runGit(['status', '--porcelain']);
  return status.length === 0;
}

function revertWorktree() {
  execFileSync('git', ['reset', '--hard', 'HEAD'], { cwd: REPO_ROOT, stdio: 'pipe' });
  const excludeArgs = IGNORED_GIT_EXCLUDES.flatMap((name) => ['-e', name]);
  execFileSync('git', ['clean', '-fd', ...excludeArgs], { cwd: REPO_ROOT, stdio: 'pipe' });
}

function restoreControlFiles() {
  for (const rel of PROTECTED_CONTROL_FILES) {
    try {
      execFileSync('git', ['checkout', '--', rel], { cwd: REPO_ROOT, stdio: 'pipe' });
    } catch {
      // ignora se arquivo não rastreado ou inalterado
    }
  }
}

let activeStateRef = null;

function loadState() {
  try {
    if (fs.existsSync(STATE_FILE)) {
      const parsed = JSON.parse(fs.readFileSync(STATE_FILE, 'utf8'));
      return {
        attemptsByTask: parsed?.attemptsByTask && typeof parsed.attemptsByTask === 'object' ? parsed.attemptsByTask : {},
        lastRunAt: parsed?.lastRunAt ?? null,
        lastTaskId: parsed?.lastTaskId ?? null,
        lastResult: parsed?.lastResult ?? null,
        activeTask: parsed?.activeTask ?? null,
      };
    }
  } catch {
    // ignora estado corrompido
  }
  return { attemptsByTask: {}, lastRunAt: null, lastTaskId: null, lastResult: null, activeTask: null };
}

function saveState(state) {
  try {
    const tmpFile = `${STATE_FILE}.tmp`;
    fs.writeFileSync(tmpFile, `${JSON.stringify(state, null, 2)}\n`, 'utf8');
    fs.renameSync(tmpFile, STATE_FILE);
  } catch {
    // ignora erro de persistência
  }
}

function setActiveTaskStage(state, task, stage) {
  const nowIso = new Date().toISOString();
  const startedAt =
    state.activeTask?.id === task.id && state.activeTask?.pid === process.pid && state.activeTask?.startedAt
      ? state.activeTask.startedAt
      : nowIso;
  state.activeTask = {
    id: task.id,
    description: task.description,
    stage,
    pid: process.pid,
    startedAt,
    updatedAt: nowIso,
  };
  activeStateRef = state;
  saveState(state);
}

function clearActiveTask(state) {
  if (state) {
    state.activeTask = null;
    saveState(state);
  }
  if (activeStateRef === state) {
    activeStateRef = null;
  }
}

process.on('exit', () => {
  if (activeStateRef?.activeTask?.pid === process.pid) {
    activeStateRef.activeTask = null;
    saveState(activeStateRef);
  }
});

function runDeterministicGate() {
  const commands = [
    ['pnpm', ['typecheck']],
    ['pnpm', ['lint']],
    ['pnpm', ['test:unit']],
    ['pnpm', ['test:integration']],
  ];

  // Garante que pnpm e workers do Jest usem sempre o mesmo binário Node (v22) que executa este loop
  const gateEnv = {
    ...process.env,
    PATH: `${path.dirname(process.execPath)}:${process.env.PATH || ''}`,
  };

  const failures = [];
  for (const [cmd, args] of commands) {
    appendLog(`[gate] executando ${cmd} ${args.join(' ')}`);
    const run = spawnSync(cmd, args, {
      cwd: REPO_ROOT,
      encoding: 'utf8',
      timeout: 10 * 60 * 1000,
      maxBuffer: 10 * 1024 * 1024,
      env: gateEnv,
    });
    if (run.status !== 0) {
      const tail = `${run.stdout ?? ''}\n${run.stderr ?? ''}`.slice(-3500);
      failures.push(`${cmd} ${args.join(' ')} (exit ${run.status ?? 1}):\n${tail}`);
      break;
    }
  }

  return { ok: failures.length === 0, errorOutput: failures.join('\n\n') };
}

const MAX_AGENTS_CHARS = 10_000;
const MAX_DIFF_CHARS = 24_000;
const MAX_NEW_FILE_CHARS = 8_000;
const MAX_NEW_FILES_TOTAL_CHARS = 24_000;

function collectDiffAndNewFiles() {
  const diff = runGit(['diff', '--no-color']);
  const untrackedRaw = runGit(['ls-files', '--others', '--exclude-standard']);
  const untrackedFiles = untrackedRaw ? untrackedRaw.split(/\r?\n/).filter(Boolean) : [];
  const newFilesContent = [];
  let totalNewChars = 0;

  for (const rel of untrackedFiles.slice(0, 20)) {
    if (totalNewChars >= MAX_NEW_FILES_TOTAL_CHARS) {
      newFilesContent.push(`--- NEW FILE: ${rel} (omitido: limite agregado de contexto atingido) ---`);
      continue;
    }
    const abs = path.join(REPO_ROOT, rel);
    try {
      const stat = fs.statSync(abs);
      if (stat.isFile() && stat.size <= 32_000) {
        const remainingBudget = MAX_NEW_FILES_TOTAL_CHARS - totalNewChars;
        const perFileLimit = Math.min(MAX_NEW_FILE_CHARS, remainingBudget);
        const rawContent = fs.readFileSync(abs, 'utf8');
        const content =
          rawContent.length > perFileLimit
            ? `${rawContent.slice(0, perFileLimit)}\n... [arquivo truncado]`
            : rawContent;
        newFilesContent.push(`--- NEW FILE: ${rel} ---\n${content}`);
        totalNewChars += content.length;
      } else {
        newFilesContent.push(`--- NEW FILE: ${rel} (${stat.size} bytes, omitido) ---`);
      }
    } catch {
      // ignora
    }
  }

  const trimmedDiff =
    diff.length > MAX_DIFF_CHARS ? `${diff.slice(0, MAX_DIFF_CHARS)}\n... [diff truncado]` : diff;
  return { diff: trimmedDiff, untrackedFiles, newFilesText: newFilesContent.join('\n\n') };
}

function buildBuilderPrompt(task, repairContext = null) {
  const base = [
    'Você é o Agente 2 (Builder) do repositório Busão RMR (`livebus`).',
    'Execute APENAS a tarefa abaixo com código limpo, modular e seguindo estritamente `AGENTS.md`.',
    '',
    `TAREFA ${task.id}: ${task.description}`,
    '',
    'RESTRIÇÕES INEGOCIÁVEIS:',
    '- NÃO edite `AUTONOMOUS_BACKLOG.md`, `PROPOSALS.md` nem `docs/CAPABILITIES.md`.',
    '- NÃO execute `git commit`, `git push`, `git pull`, `git reset` nem altere branches.',
    '- NÃO adicione dependências pagas nem exponha segredos/tokens.',
    '- Escreva/atualize testes unitários ou RNTL cobrindo o que implementou.',
    '- Ao terminar, resuma de forma objetiva os arquivos modificados e o que foi testado.',
  ];

  if (repairContext) {
    base.push(
      '',
      'REPARO SOLICITADO:',
      repairContext,
      'Corrija apenas os problemas apontados mantendo a solução mínima e fiel à tarefa.'
    );
  }

  return base.join('\n');
}

function buildReviewerPrompt(task, agentsMd, diffBundle, { strictRetry = false } = {}) {
  const lines = [];
  if (strictRetry) {
    lines.push(
      'ATENÇÃO: tentativa anterior não retornou JSON válido. NÃO chame nenhuma ferramenta, NÃO use markdown e responda IMEDIATAMENTE apenas com o objeto JSON puro.',
      ''
    );
  }
  lines.push(
    'Você é o Agente 3 (Reviewer independente, SOMENTE LEITURA) do repositório Busão RMR (`livebus`).',
    'Os 4 portões determinísticos (`pnpm typecheck`, `pnpm lint`, `pnpm test:unit`, `pnpm test:integration`) JÁ PASSARAM 100%.',
    'NÃO chame nenhuma ferramenta — NÃO use run_command, read_file, etc., pois chamadas de ferramenta em modo headless abortam a execução sem gerar JSON.',
    'NÃO edite arquivos, NÃO rode comandos de terminal e NÃO faça commits.',
    'Avalie EXCLUSIVAMENTE com base no diff e arquivos fornecidos abaixo se a tarefa foi implementada corretamente respeitando `AGENTS.md`.',
    '',
    '=== REGRAS (AGENTS.md) ===',
    agentsMd.slice(0, MAX_AGENTS_CHARS),
    '',
    `=== TAREFA ${task.id} ===`,
    task.description,
    '',
    '=== GIT DIFF ===',
    diffBundle.diff || '(sem modificações em arquivos rastreados)',
    '',
    '=== NOVOS ARQUIVOS ===',
    diffBundle.newFilesText || '(nenhum novo arquivo)',
    '',
    '=== PADRÃO OBRIGATÓRIO PARA `commitMessage` (STRICT ENGLISH) ===',
    '- Escreva `commitMessage` ESTRITAMENTE em INGLÊS no formato Conventional Commits: `<type>(<scope>): <subject>`.',
    '- Tipos permitidos: `feat`, `fix`, `refactor`, `test`, `docs`, `chore`, `perf`, `build`, `ci`, `style`.',
    '- Modo imperativo no presente (`add`, `fix`, `refactor`, `update`, `remove`, `prevent` — nunca `added`, `fixes`, `adding`).',
    '- Primeira letra do `<subject>` em minúscula, máximo de 72 caracteres no cabeçalho, sem ponto final.',
    '- Exemplos BONS: `feat(app): add global error boundary recovery screen`, `fix(routing): handle midnight wrap in RAPTOR`.',
    '- Exemplos RUINS: `feat(ui): adiciona modal sobre.`, `Added error boundary`, `fixes: bug`.',
    '- Já `summary` e `capabilityAdded` devem continuar em português.',
    '',
    'RESPONDA EXCLUSIVAMENTE COM UM OBJETO JSON VÁLIDO (sem texto fora do JSON, sem ```json``` e sem chamar ferramentas):',
    '{',
    '  "decision": "APPROVE" | "REQUEST_CHANGES",',
    '  "commitMessage": "feat(scope): short imperative English summary under 72 chars",',
    '  "summary": "resumo de 1 frase em português",',
    '  "capabilityAdded": "1 linha curta em português para docs/CAPABILITIES.md ou null",',
    '  "issues": ["problema objetivo 1 se REQUEST_CHANGES"]',
    '}'
  );
  return lines.join('\n');
}

async function handleTaskFailure(task, reason, state) {
  revertWorktree();
  const prevAttempts = Number(state.attemptsByTask[task.id] ?? 0);
  const attempts = prevAttempts + 1;
  state.attemptsByTask[task.id] = attempts;
  state.lastRunAt = new Date().toISOString();
  state.lastTaskId = task.id;
  state.lastResult = `failure_${attempts}`;
  clearActiveTask(state);

  appendLog(`[falha] ${task.id} (tentativa ${attempts}/${MAX_FAILURES_PER_TASK}): ${reason}`);

  if (attempts >= MAX_FAILURES_PER_TASK) {
    await withFileLock(MD_LOCK_FILE, async () => {
      const backlog = fs.readFileSync(BACKLOG_FILE, 'utf8');
      const updated = updateTaskStatus(backlog, task.id, 'blocked', reason.slice(0, 120));
      if (updated.ok) {
        fs.writeFileSync(BACKLOG_FILE, updated.markdown, 'utf8');
      }
    });
    execFileSync('git', ['add', 'AUTONOMOUS_BACKLOG.md'], { cwd: REPO_ROOT, stdio: 'pipe' });
    execFileSync(
      'git',
      ['commit', '-m', `chore(auto): mark ${task.id} as blocked after ${MAX_FAILURES_PER_TASK} failures`],
      { cwd: REPO_ROOT, stdio: 'pipe' }
    );
    await sendTelegram(
      `**Busão RMR — Tarefa ${task.id} bloqueada ([!])**\n\nFalhou ${MAX_FAILURES_PER_TASK} vezes seguidas.\n\n**Motivo:**\n\`\`\`\n${reason.slice(0, 500)}\n\`\`\``
    );
  } else {
    await sendTelegram(
      `**Busão RMR — Tarefa ${task.id} falhou (${attempts}/${MAX_FAILURES_PER_TASK})**\n\nWorktree revertido.\n\n**Motivo:**\n\`\`\`\n${reason.slice(0, 500)}\n\`\`\``
    );
  }
}

async function runLoop() {
  const dryRun = process.argv.includes('--dry-run');

  if (fs.existsSync(PAUSE_FILE)) {
    appendLog('[loop] Pausado via .auto-loop.paused. Nada a fazer.');
    process.exit(0);
  }

  const initialGate = loadReleaseGate();
  if (initialGate.status === 'awaiting_review') {
    appendLog(
      `[loop] Release Gate ativo: Aguardando aprovação do PR #${initialGate.prNumber ?? '?'}. Encerrando sem gastar cota.`
    );
    process.exit(0);
  }

  let branch = '';
  try {
    branch = getCurrentBranch();
  } catch (err) {
    appendLog(`[loop] ERRO ao ler branch git: ${err.message}`);
    process.exit(1);
  }

  const branchCheck = validateAutomationBranch(branch, REQUIRED_BRANCH);
  if (!branchCheck.ok) {
    appendLog(`[loop] ABORTADO: ${branchCheck.reason}`);
    process.exit(1);
  }

  if (!isWorktreeClean()) {
    appendLog('[loop] ABORTADO: worktree sujo. Resolva ou reverta alterações antes de executar o loop.');
    process.exit(1);
  }

  if (!fs.existsSync(BACKLOG_FILE)) {
    appendLog(`[loop] ERRO: ${BACKLOG_FILE} não encontrado.`);
    process.exit(1);
  }

  const quota = checkQuota();
  if (quota.exitCode === 2) {
    appendLog(`[loop] Cota abaixo da reserva: ${quota.reason}. Aguardando reset.`);
    process.exit(0);
  }
  if (!quota.ok) {
    appendLog(`[loop] ERRO de cota (exit ${quota.exitCode}): ${quota.reason}`);
    process.exit(1);
  }

  const backlogMd = fs.readFileSync(BACKLOG_FILE, 'utf8');
  const task = getNextPendingTask(backlogMd);
  if (!task) {
    appendLog('[loop] Nenhuma tarefa pendente ([ ]) em AUTONOMOUS_BACKLOG.md.');
    process.exit(0);
  }

  appendLog(`[loop] Próxima tarefa: ${task.id} — ${task.description}`);
  if (dryRun) {
    appendLog('[loop] --dry-run ativo. Nenhum agente foi acionado.');
    process.exit(0);
  }

  const state = loadState();
  const agentsMd = fs.existsSync(AGENTS_FILE) ? fs.readFileSync(AGENTS_FILE, 'utf8') : '';

  let executionMode = quota.mode || 'normal';
  let activeBuilder = quota.builder || {
    provider: 'agy',
    model: process.env.AUTO_BUILDER_MODEL || null,
    effort: null,
  };
  let activeReviewer = quota.reviewer || {
    provider: 'agy',
    model: process.env.AUTO_REVIEWER_MODEL || null,
    effort: null,
  };
  appendLog(
    `[loop] Modo ${executionMode.toUpperCase()} — Builder=${activeBuilder.provider}:${activeBuilder.model ?? 'default'} | Reviewer=${activeReviewer.provider}:${activeReviewer.model ?? 'default'} (${quota.reason})`
  );

  // 1) Agente 2 — Builder (com fallback automático para Claude Code CLI em modo swap)
  setActiveTaskStage(state, task, formatRoleStage('Builder', activeBuilder, executionMode));
  let builderRun = runAgentPrompt({
    provider: activeBuilder.provider,
    model: activeBuilder.model,
    effort: activeBuilder.effort,
    prompt: buildBuilderPrompt(task),
    cwd: REPO_ROOT,
    mode: 'builder',
  });
  restoreControlFiles();

  if (builderRun.isQuotaError && executionMode === 'normal' && isClaudeSwapEnabled()) {
    revertWorktree();
    executionMode = 'swap';
    activeBuilder = {
      provider: 'claude',
      model: CLAUDE_BUILDER_MODEL,
      effort: CLAUDE_BUILDER_EFFORT,
    };
    activeReviewer = {
      provider: 'agy',
      model: SWAP_REVIEWER_MODEL,
      effort: null,
    };
    appendLog(
      `[loop] Cota do Builder AGY atingida em ${task.id}. Ativando Modo Swap (Claude Code ${CLAUDE_BUILDER_MODEL}/${CLAUDE_BUILDER_EFFORT} -> Gemini ${SWAP_REVIEWER_MODEL}).`
    );
    setActiveTaskStage(state, task, formatRoleStage('Builder', activeBuilder, executionMode));
    builderRun = runAgentPrompt({
      provider: activeBuilder.provider,
      model: activeBuilder.model,
      effort: activeBuilder.effort,
      prompt: buildBuilderPrompt(task),
      cwd: REPO_ROOT,
      mode: 'builder',
    });
    restoreControlFiles();
  }

  if (builderRun.isQuotaError) {
    revertWorktree();
    clearActiveTask(state);
    appendLog(`[loop] Cota esgotada durante Builder (${activeBuilder.provider}) em ${task.id}. Worktree revertido sem contar falha.`);
    await sendTelegram(
      `**Busão RMR — Cota esgotada durante ${task.id}**\n\nWorktree revertido sem contar falha. Retomarei após o reset.`
    );
    process.exit(0);
  }
  if (!builderRun.ok) {
    await handleTaskFailure(task, `Builder falhou (exit ${builderRun.exitCode}): ${builderRun.stderr.slice(0, 300)}`, state);
    process.exit(1);
  }

  // 2) Portão determinístico (com 1 turno de reparo automático)
  setActiveTaskStage(state, task, 'Portão de testes');
  let gate = runDeterministicGate();
  if (!gate.ok) {
    appendLog(`[loop] Portão falhou em ${task.id}. Acionando 1 turno de reparo no Builder.`);
    setActiveTaskStage(state, task, formatRoleStage('Reparo do Builder', activeBuilder, executionMode));
    builderRun = runAgentPrompt({
      provider: activeBuilder.provider,
      model: activeBuilder.model,
      effort: activeBuilder.effort,
      prompt: buildBuilderPrompt(task, `Os testes/verificações falharam:\n${gate.errorOutput}`),
      cwd: REPO_ROOT,
      mode: 'builder',
    });
    restoreControlFiles();
    if (builderRun.isQuotaError) {
      revertWorktree();
      clearActiveTask(state);
      appendLog(`[loop] Cota esgotada durante reparo de ${task.id}. Worktree revertido sem contar falha.`);
      process.exit(0);
    }
    setActiveTaskStage(state, task, 'Portão de testes (pós-reparo)');
    gate = runDeterministicGate();
    if (!gate.ok) {
      await handleTaskFailure(
        task,
        `Portão determinístico falhou após reparo:\n${extractGateFailureSummary(gate.errorOutput, 500)}`,
        state
      );
      process.exit(1);
    }
  }

  // 3) Agente 3 — Reviewer independente (até 1 rodada de ajuste se REQUEST_CHANGES)
  let review = null;
  for (let round = 1; round <= 2; round += 1) {
    const diffBundle = collectDiffAndNewFiles();
    if (!diffBundle.diff && diffBundle.untrackedFiles.length === 0) {
      await handleTaskFailure(task, 'Builder não produziu alterações no repositório.', state);
      process.exit(1);
    }

    setActiveTaskStage(state, task, formatRoleStage('Reviewer', activeReviewer, executionMode));
    let reviewAttempt = await runReviewerWithRetry({
      invokeReviewer: ({ strictRetry }) =>
        runAgentPrompt({
          provider: activeReviewer.provider,
          model: activeReviewer.model,
          effort: activeReviewer.effort,
          prompt: buildReviewerPrompt(task, agentsMd, diffBundle, { strictRetry }),
          cwd: REPO_ROOT,
          mode: 'readonly',
          outputFormat: 'json',
          jsonSchema: REVIEWER_JSON_SCHEMA,
        }),
      parseOutput: parseReviewerOutput,
      onRetry: ({ run, reason }) => {
        const snippet = formatFailureSnippet(run?.stdout, run?.stderr, 500);
        appendLog(
          `[loop] Reviewer tentativa 1 inválida em ${task.id} (exit=${run?.exitCode ?? 'unknown'}): ${reason} | ${snippet}. Executando 1 retry barato do Reviewer.`
        );
      },
    });

    if (reviewAttempt.isQuotaError && activeReviewer.provider === 'agy' && isClaudeSwapEnabled()) {
      if (executionMode === 'normal') {
        executionMode = 'swap';
        activeReviewer = {
          provider: 'agy',
          model: SWAP_REVIEWER_MODEL,
          effort: null,
        };
        appendLog(
          `[loop] Cota do Reviewer Claude AGY atingida em ${task.id}. Reexecutando Reviewer com Gemini (${SWAP_REVIEWER_MODEL}) sem reverter o Builder.`
        );
        setActiveTaskStage(state, task, formatRoleStage('Reviewer', activeReviewer, executionMode));
        reviewAttempt = await runReviewerWithRetry({
          invokeReviewer: ({ strictRetry }) =>
            runAgentPrompt({
              provider: activeReviewer.provider,
              model: activeReviewer.model,
              effort: activeReviewer.effort,
              prompt: buildReviewerPrompt(task, agentsMd, diffBundle, { strictRetry }),
              cwd: REPO_ROOT,
              mode: 'readonly',
              outputFormat: 'json',
              jsonSchema: REVIEWER_JSON_SCHEMA,
            }),
          parseOutput: parseReviewerOutput,
          onRetry: ({ run, reason }) => {
            const snippet = formatFailureSnippet(run?.stdout, run?.stderr, 500);
            appendLog(
              `[loop] Reviewer (Gemini swap) tentativa 1 inválida em ${task.id} (exit=${run?.exitCode ?? 'unknown'}): ${reason} | ${snippet}. Executando 1 retry barato.`
            );
          },
        });
      }

      if (reviewAttempt.isQuotaError && activeReviewer.provider === 'agy') {
        executionMode = 'claude_full';
        activeReviewer = {
          provider: 'claude',
          model: CLAUDE_REVIEWER_MODEL,
          effort: CLAUDE_REVIEWER_EFFORT,
        };
        appendLog(
          `[loop] Cota do Reviewer Gemini também atingida em ${task.id}. Reexecutando Reviewer com Claude Code (${CLAUDE_REVIEWER_MODEL}/${CLAUDE_REVIEWER_EFFORT}) sem reverter o Builder.`
        );
        setActiveTaskStage(state, task, formatRoleStage('Reviewer', activeReviewer, executionMode));
        reviewAttempt = await runReviewerWithRetry({
          invokeReviewer: ({ strictRetry }) =>
            runAgentPrompt({
              provider: activeReviewer.provider,
              model: activeReviewer.model,
              effort: activeReviewer.effort,
              prompt: buildReviewerPrompt(task, agentsMd, diffBundle, { strictRetry }),
              cwd: REPO_ROOT,
              mode: 'readonly',
              outputFormat: 'json',
              jsonSchema: REVIEWER_JSON_SCHEMA,
            }),
          parseOutput: parseReviewerOutput,
          onRetry: ({ run, reason }) => {
            const snippet = formatFailureSnippet(run?.stdout, run?.stderr, 500);
            appendLog(
              `[loop] Reviewer (Claude Code) tentativa 1 inválida em ${task.id} (exit=${run?.exitCode ?? 'unknown'}): ${reason} | ${snippet}. Executando 1 retry barato.`
            );
          },
        });
      }
    }

    if (reviewAttempt.isQuotaError) {
      revertWorktree();
      clearActiveTask(state);
      appendLog(`[loop] Cota esgotada durante Reviewer em ${task.id}. Worktree revertido sem contar falha.`);
      process.exit(0);
    }
    if (!reviewAttempt.ok) {
      const lastRun = reviewAttempt.lastRun;
      const snippet = formatFailureSnippet(lastRun?.stdout, lastRun?.stderr, 500);
      appendLog(
        `[loop] Reviewer diagnóstico final em ${task.id} (tentativas=${reviewAttempt.attempts}, exit=${lastRun?.exitCode ?? 'unknown'}, cmd=${lastRun?.commandUsed ?? 'n/a'}): ${snippet}`
      );
      await handleTaskFailure(
        task,
        `${reviewAttempt.reason} (exit ${lastRun?.exitCode ?? 'unknown'})`,
        state
      );
      process.exit(1);
    }
    review = reviewAttempt.value;

    if (review.decision === 'APPROVE') {
      break;
    }
    if (round === 2) {
      await handleTaskFailure(
        task,
        `Reviewer manteve REQUEST_CHANGES após ajuste: ${review.issues.join('; ')}`,
        state
      );
      process.exit(1);
    }

    appendLog(`[loop] Reviewer pediu ajustes em ${task.id}: ${review.issues.join('; ')}`);
    setActiveTaskStage(state, task, formatRoleStage('Ajuste pós-Reviewer', activeBuilder, executionMode));
    const fixRun = runAgentPrompt({
      provider: activeBuilder.provider,
      model: activeBuilder.model,
      effort: activeBuilder.effort,
      prompt: buildBuilderPrompt(
        task,
        `O Reviewer solicitou os seguintes ajustes:\n- ${review.issues.join('\n- ')}`
      ),
      cwd: REPO_ROOT,
      mode: 'builder',
    });
    restoreControlFiles();
    if (fixRun.isQuotaError) {
      revertWorktree();
      clearActiveTask(state);
      appendLog(`[loop] Cota esgotada durante ajuste de ${task.id}. Worktree revertido sem contar falha.`);
      process.exit(0);
    }
    setActiveTaskStage(state, task, 'Portão de testes (pós-Reviewer)');
    gate = runDeterministicGate();
    if (!gate.ok) {
      await handleTaskFailure(
        task,
        `Portão falhou após ajustes do Reviewer:\n${extractGateFailureSummary(gate.errorOutput, 500)}`,
        state
      );
      process.exit(1);
    }
  }

  // 4) Aprovação: atualizar backlog + capabilities + commit + notificação
  setActiveTaskStage(state, task, 'Commit / Release Gate');
  await withFileLock(MD_LOCK_FILE, async () => {
    const latestBacklog = fs.readFileSync(BACKLOG_FILE, 'utf8');
    const updated = updateTaskStatus(latestBacklog, task.id, 'done');
    if (updated.ok) {
      fs.writeFileSync(BACKLOG_FILE, updated.markdown, 'utf8');
    }
    if (review.capabilityAdded && fs.existsSync(CAPABILITIES_FILE)) {
      const latestCaps = fs.readFileSync(CAPABILITIES_FILE, 'utf8');
      const nextCaps = appendCapability(latestCaps, review.capabilityAdded);
      fs.writeFileSync(CAPABILITIES_FILE, nextCaps, 'utf8');
    }
  });

  // Garante que PROPOSALS.md não foi modificado acidentalmente
  if (fs.existsSync(PROPOSALS_FILE)) {
    try {
      execFileSync('git', ['checkout', '--', 'PROPOSALS.md'], { cwd: REPO_ROOT, stdio: 'pipe' });
    } catch {
      // ignora
    }
  }

  execFileSync('git', ['add', '-A'], { cwd: REPO_ROOT, stdio: 'pipe' });
  const commitMsg = normalizeCommitMessage(review.commitMessage, task.id);
  execFileSync('git', ['commit', '-m', commitMsg], { cwd: REPO_ROOT, stdio: 'pipe' });
  const commitSha = runGit(['rev-parse', 'HEAD']);

  delete state.attemptsByTask[task.id];
  state.lastRunAt = new Date().toISOString();
  state.lastTaskId = task.id;
  state.lastResult = 'approved';
  clearActiveTask(state);

  appendLog(`[ok] ${task.id} concluída e commitada (${commitSha.slice(0, 7)}): ${commitMsg}`);

  const updatedGate = saveReleaseGate(
    recordTaskInReleaseGate(loadReleaseGate(), {
      id: task.id,
      sha: commitSha,
      commitMessage: commitMsg,
      summary: review.summary || task.description,
    })
  );

  const remainingPending = fs.existsSync(BACKLOG_FILE)
    ? parseBacklogTasks(fs.readFileSync(BACKLOG_FILE, 'utf8')).filter((t) => t.status === 'pending').length
    : 0;
  const batchSize = getBatchSize();
  const triggerDecision = shouldTriggerReleaseGate(updatedGate, {
    batchSize,
    pendingBacklogCount: remainingPending,
  });

  if (triggerDecision.trigger) {
    appendLog(
      `[loop] Release Gate disparado (${triggerDecision.reason}): lote=${updatedGate.tasks.length}/${batchSize}, pendentes=${remainingPending}.`
    );
    const gateResult = await openOrUpdateReleaseGate();
    if (!gateResult.ok) {
      appendLog(`[loop] Aviso ao abrir/atualizar Release Gate: ${gateResult.reason}`);
      await sendTelegram(
        `**Busão RMR — Falha no Release Gate (${task.id})**\n\n**Commit:** \`${commitMsg}\`\n\n**Motivo:** ${gateResult.reason}`
      );
    }
    return;
  }

  const completedLines = [
    `**Busão RMR — ${task.id} concluída!**`,
    '',
    `**Lote atual:** ${updatedGate.tasks.length}/${batchSize}`,
    `**Commit:** \`${commitMsg}\``,
    ...(executionMode === 'swap'
      ? [`**Modo:** Swap (Claude Code \`${activeBuilder.model}\` → Gemini \`${activeReviewer.model}\`)`]
      : executionMode === 'claude_full'
        ? [`**Modo:** Claude Full (Claude Code \`${activeBuilder.model}\` → Claude Code \`${activeReviewer.model}\`)`]
        : []),
    '',
    '**Resumo:**',
    review.summary || task.description,
  ];
  if (review.capabilityAdded) {
    completedLines.push('', '**Capacidade adicionada:**', review.capabilityAdded);
  }
  await sendTelegram(completedLines.join('\n'));
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  runLoop().catch((err) => {
    appendLog(`[loop] ERRO fatal: ${err.message}`);
    process.exit(1);
  });
}
