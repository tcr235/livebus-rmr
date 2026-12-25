#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync, spawn } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import {
  addBacklogTask,
  approveProposalsBatch,
  discardProposalsBatch,
  formatActiveTaskStatus,
  parseBacklogTasks,
  parseProposals,
  parseTelegramCommand,
  validateAutomationBranch,
} from './auto-lib.js';
import { isPlaceholderValue, loadAutoEnv, runAgyPrompt, withFileLock } from './agy-client.mjs';
import { checkQuota } from './check-quota.mjs';
import { sendTelegram } from './notify.mjs';
import {
  approvePr,
  getBatchSize,
  loadReleaseGate,
  openOrUpdateReleaseGate,
  requestPrRevision,
  revertTaskInPr,
} from './release-gate.mjs';

loadAutoEnv();

const REPO_ROOT = path.resolve(process.env.AUTO_WORKDIR || process.cwd());
const BACKLOG_FILE = path.join(REPO_ROOT, 'AUTONOMOUS_BACKLOG.md');
const PROPOSALS_FILE = path.join(REPO_ROOT, 'PROPOSALS.md');
const PAUSE_FILE = path.join(REPO_ROOT, '.auto-loop.paused');
const STATE_FILE = path.join(REPO_ROOT, '.auto-loop-state.json');
const OFFSET_FILE = path.join(REPO_ROOT, '.telegram-offset');
const MD_LOCK_FILE = path.join(REPO_ROOT, '.auto-md.lock');
const REQUIRED_BRANCH = process.env.AUTO_BRANCH || 'auto/improvements';
const BOT_TOKEN = process.env.TELEGRAM_BOT_TOKEN || '';
const ALLOWED_USER_ID = String(process.env.TELEGRAM_ALLOWED_USER_ID || '').trim();

const TELEGRAM_BOT_COMMANDS = [
  { command: 'help', description: 'Ajuda detalhada com exemplos' },
  { command: 'status', description: 'Branch, fila, lote/PR e cota' },
  { command: 'add', description: 'Adicionar tarefa ao fim do backlog' },
  { command: 'top', description: 'Adicionar tarefa prioritária no topo' },
  { command: 'propostas', description: 'Listar propostas do Scout' },
  { command: 'aprovar', description: 'Aprovar Pxx, lista (P01 P02) ou todas' },
  { command: 'aprovar_todas', description: 'Aprovar todas as propostas pendentes' },
  { command: 'descartar', description: 'Descartar Pxx, lista ou todas' },
  { command: 'pesquisar', description: 'Disparar Scout econômico' },
  { command: 'pr', description: 'Fechar lote atual e abrir/atualizar PR + APK' },
  { command: 'aprovar_pr', description: 'Aprovar PR (com ou sem ajustes pós-merge)' },
  { command: 'revisar_pr', description: 'Manter PR aberto e solicitar correção' },
  { command: 'reverter', description: 'Reverter commit de uma task Txx do lote' },
  { command: 'run', description: 'Disparar 1 ciclo do loop agora' },
  { command: 'build', description: 'Disparar build e envio de APK' },
  { command: 'ask', description: 'Consulta somente leitura via agy' },
  { command: 'pause', description: 'Pausar execução automática' },
  { command: 'resume', description: 'Retomar execução automática' },
];

const HELP_TEXT = [
  '**Busão RMR — Guia de Comandos**',
  '',
  '**Monitoramento**',
  '• /status — branch, estado, backlog, lote/PR e cota',
  '• /pause — pausa o loop e o Scout (`.auto-loop.paused`)',
  '• /resume — retoma a execução automática',
  '• /help — exibe esta mensagem completa',
  '',
  '**Fila & Scout**',
  '• /add <tarefa> — adiciona no fim da fila (ex.: /add Melhorar contraste do HUD)',
  '• /top <tarefa> — adiciona com prioridade máxima no topo',
  '• /propostas — lista propostas aguardando triagem',
  '• /aprovar <Pxx|todas> — aprova uma, várias ou todas (ex.: /aprovar P01 P02 ou /aprovar todas)',
  '• /aprovar_todas — aprova todas as propostas pendentes de uma vez',
  '• /descartar <Pxx|todas> — descarta uma, várias ou todas (ex.: /descartar P02 ou /descartar todas)',
  '• /pesquisar — executa o Agente 1 (Scout) agora',
  '',
  '**Release Gate & PR**',
  '• /pr — fecha o lote atual sob demanda, abre/atualiza PR e publica APK',
  '• /aprovar_pr — squash-merge na `main` (sem apagar branch) e libera o loop',
  '• /aprovar_pr <ajustes> — merge na `main` + follow-up no topo (ex.: /aprovar_pr Aumentar fonte do botão)',
  '• /revisar_pr <correção> — mantém PR aberto e roda 1 correção (ex.: /revisar_pr Corrigir padding no modal)',
  '• /reverter <Txx> — reverte uma task do lote e atualiza PR + APK (ex.: /reverter T02)',
  '',
  '**Build & Consulta**',
  '• /run — dispara 1 ciclo do loop (Builder + Portão + Reviewer)',
  '• /build — dispara build/envio do APK (Firebase/EAS)',
  '• /ask <pergunta> — pergunta somente leitura (ex.: /ask Onde fica o cálculo de ETA?)',
].join('\n');

const PLAIN_TEXT_HINT =
  'Eu respondo apenas a comandos iniciados por /.\n' +
  'Use /help para ver todos os comandos, /add <tarefa> para enfileirar uma melhoria ou /ask <pergunta> para consultar o projeto (sem gastar tokens aqui).';

async function registerBotCommands() {
  if (isPlaceholderValue(BOT_TOKEN)) {
    return { ok: false, skipped: true };
  }
  try {
    const res = await fetch(`https://api.telegram.org/bot${BOT_TOKEN}/setMyCommands`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ commands: TELEGRAM_BOT_COMMANDS }),
      signal: AbortSignal.timeout(10_000),
    });
    if (!res.ok) {
      console.error(`[telegram-bot] Aviso: setMyCommands retornou HTTP ${res.status}.`);
      return { ok: false, status: res.status };
    }
    console.log(`[telegram-bot] Menu nativo registrado (${TELEGRAM_BOT_COMMANDS.length} comandos).`);
    return { ok: true };
  } catch (err) {
    console.error(`[telegram-bot] Aviso: falha ao registrar setMyCommands: ${err.message}`);
    return { ok: false, error: err.message };
  }
}

function readOffset() {
  try {
    if (fs.existsSync(OFFSET_FILE)) {
      const n = Number.parseInt(fs.readFileSync(OFFSET_FILE, 'utf8').trim(), 10);
      return Number.isFinite(n) && n >= 0 ? n : 0;
    }
  } catch {
    // ignora
  }
  return 0;
}

function writeOffset(offset) {
  try {
    fs.writeFileSync(OFFSET_FILE, `${offset}\n`, 'utf8');
  } catch {
    // ignora
  }
}

function getCurrentBranch() {
  try {
    return execFileSync('git', ['rev-parse', '--abbrev-ref', 'HEAD'], {
      cwd: REPO_ROOT,
      encoding: 'utf8',
    }).trim();
  } catch {
    return 'desconhecida';
  }
}

function getGitLogSummary(ref = 'HEAD', limit = 10) {
  try {
    return execFileSync('git', ['log', '--oneline', '-n', String(limit), ref], {
      cwd: REPO_ROOT,
      encoding: 'utf8',
    }).trim();
  } catch {
    return '(indisponível)';
  }
}

function collectAskContext() {
  const parts = [
    `Branch atual: ${getCurrentBranch()}`,
    `Release Gate:\n${formatReleaseGateStatusLine(loadReleaseGate(), getBatchSize())}`,
    `Últimos commits (HEAD):\n${getGitLogSummary('HEAD', 10)}`,
    `Últimos commits (origin/main):\n${getGitLogSummary('origin/main', 10)}`,
  ];

  const capabilitiesFile = path.join(REPO_ROOT, 'docs', 'CAPABILITIES.md');
  if (fs.existsSync(capabilitiesFile)) {
    const capText = fs.readFileSync(capabilitiesFile, 'utf8').slice(0, 3000);
    parts.push(`docs/CAPABILITIES.md:\n${capText}`);
  }
  if (fs.existsSync(BACKLOG_FILE)) {
    const backlogText = fs.readFileSync(BACKLOG_FILE, 'utf8').slice(0, 3000);
    parts.push(`AUTONOMOUS_BACKLOG.md:\n${backlogText}`);
  }
  return parts.join('\n\n');
}

function buildAskPrompt(question, context) {
  return [
    'Responda de forma concisa em português (SOMENTE LEITURA, não altere arquivos).',
    'IMPORTANTE: NÃO chame `run_command` nem execute comandos no terminal (comandos de shell são bloqueados no modo headless e encerram a resposta vazia).',
    'Use o contexto abaixo; se precisar verificar detalhes do código-fonte, use apenas ferramentas de leitura de arquivo.',
    '',
    '=== CONTEXTO ATUAL DO REPOSITÓRIO ===',
    context,
    '',
    '=== PERGUNTA DO USUÁRIO ===',
    question,
  ].join('\n');
}

function commitControlFile(files, message) {
  const branch = getCurrentBranch();
  const check = validateAutomationBranch(branch, REQUIRED_BRANCH);
  if (!check.ok) {
    return { ok: false, reason: check.reason };
  }
  try {
    execFileSync('git', ['add', ...files], { cwd: REPO_ROOT, stdio: 'pipe' });
    execFileSync('git', ['commit', '-m', message], { cwd: REPO_ROOT, stdio: 'pipe' });
    return { ok: true };
  } catch (err) {
    return { ok: false, reason: err.message };
  }
}

function spawnDetachedScript(command, args, label) {
  const child = spawn(command, args, {
    cwd: REPO_ROOT,
    env: process.env,
    detached: true,
    stdio: 'ignore',
  });
  child.unref();
  return `${label} iniciado em segundo plano (PID ${child.pid ?? 'n/a'}).`;
}

function formatLocalTimestamp(iso) {
  if (!iso) {
    return '-';
  }
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) {
    return String(iso);
  }
  try {
    const formatted = new Intl.DateTimeFormat('pt-BR', {
      timeZone: 'America/Recife',
      day: '2-digit',
      month: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
    }).format(date);
    return `${formatted} (Recife)`;
  } catch {
    return String(iso);
  }
}

function formatReleaseGateStatusLine(gate, batchSize) {
  if (gate.status === 'awaiting_review' || gate.status === 'fixing') {
    const label = gate.status === 'awaiting_review' ? 'AGUARDANDO APROVAÇÃO' : 'CORRIGINDO PR';
    const taskIds = gate.tasks.length > 0 ? gate.tasks.map((t) => t.id).join(', ') : 'nenhuma';
    return [
      `**Release Gate:** ${label}`,
      `**PR:** #${gate.prNumber ?? '?'} ${gate.prUrl || ''}`.trim(),
      `**Tasks no lote:** ${taskIds}`,
    ].join('\n');
  }
  const ids = gate.tasks.length > 0 ? ` (${gate.tasks.map((t) => t.id).join(', ')})` : '';
  return `**Lote atual:** ${gate.tasks.length}/${batchSize} tasks${ids}`;
}

async function handleStatus() {
  const branch = getCurrentBranch();
  const paused = fs.existsSync(PAUSE_FILE);
  const backlog = fs.existsSync(BACKLOG_FILE) ? parseBacklogTasks(fs.readFileSync(BACKLOG_FILE, 'utf8')) : [];
  const pending = backlog.filter((t) => t.status === 'pending').length;
  const done = backlog.filter((t) => t.status === 'done').length;
  const blocked = backlog.filter((t) => t.status === 'blocked').length;

  let state = null;
  let lastInfo = 'nenhuma execução registrada';
  if (fs.existsSync(STATE_FILE)) {
    try {
      state = JSON.parse(fs.readFileSync(STATE_FILE, 'utf8'));
      lastInfo = `**${state.lastTaskId ?? '-'}** (${state.lastResult ?? '-'}) em ${formatLocalTimestamp(state.lastRunAt)}`;
    } catch {
      // ignora
    }
  }

  const gate = loadReleaseGate();
  const batchSize = getBatchSize();
  const activeStatus = formatActiveTaskStatus(state?.activeTask);
  const nextPending = backlog.find((t) => t.status === 'pending') ?? null;
  const activeLines = [];
  if (activeStatus.active && activeStatus.text) {
    activeLines.push(activeStatus.text);
  } else {
    activeLines.push('**Em andamento:** nenhuma');
    if (nextPending && gate.status === 'idle') {
      const cleanDesc = nextPending.description.replace(/`/g, '').replace(/\s+/g, ' ').trim();
      const shortDesc = cleanDesc.length > 80 ? `${cleanDesc.slice(0, 77).trimEnd()}...` : cleanDesc;
      activeLines.push(`**Próxima da fila:** **${nextPending.id}** — ${shortDesc}`);
    }
  }

  const quota = checkQuota();
  const modeLine =
    quota.mode === 'swap'
      ? `**Modo agentes:** Swap (Claude Code \`${quota.builder?.model ?? 'sonnet'}\` → Gemini \`${quota.reviewer?.model ?? 'gemini-4-neon-medium'}\`)`
      : quota.mode === 'claude_full'
        ? `**Modo agentes:** Claude Full (Claude Code \`${quota.builder?.model ?? 'sonnet'}\` → \`${quota.reviewer?.model ?? 'opus'}\`)`
        : quota.mode === 'normal'
          ? '**Modo agentes:** Normal (Gemini → Claude AGY)'
          : '**Modo agentes:** Bloqueado (cota baixa)';

  const scoutLine =
    quota.scout?.provider === 'claude'
      ? `**Scout:** fallback Claude Code (\`${quota.scout.model}/${quota.scout.effort}\`)`
      : null;

  const quotaLines = [];
  const g = quota.groups?.gemini;
  const c = quota.groups?.claude;
  if (g && (g.sessionPct !== null || g.weeklyPct !== null) && c && (c.sessionPct !== null || c.weeklyPct !== null)) {
    quotaLines.push(
      `**Cota Gemini:** sessão ${g.sessionPct ?? 'n/a'}% | semanal ${g.weeklyPct ?? 'n/a'}%`,
      `**Cota Claude AGY:** sessão ${c.sessionPct ?? 'n/a'}% | semanal ${c.weeklyPct ?? 'n/a'}%`
    );
  } else {
    const cleanQuotaReason = quota.reason.replace(/^Cota OK\s*/i, '').replace(/\.$/, '').trim();
    const quotaLine = quota.ok
      ? `OK ${cleanQuotaReason}`
      : `exit ${quota.exitCode}: ${quota.reason.split('\n')[0]}`;
    quotaLines.push(`**Cota:** ${quotaLine}`);
  }

  return [
    '**Busão RMR — Status**',
    '',
    `**Branch:** \`${branch}\``,
    `**Estado:** ${paused ? 'PAUSADO' : 'ATIVO'}`,
    modeLine,
    ...(scoutLine ? [scoutLine] : []),
    ...activeLines,
    formatReleaseGateStatusLine(gate, batchSize),
    '',
    `**Backlog:** ${pending} pendente(s) | ${done} concluída(s) | ${blocked} bloqueada(s)`,
    `**Última execução:** ${lastInfo}`,
    ...quotaLines,
  ].join('\n');
}

async function handleApproveProposals(targetArg) {
  let result = null;
  await withFileLock(MD_LOCK_FILE, async () => {
    const proposalsMd = fs.existsSync(PROPOSALS_FILE) ? fs.readFileSync(PROPOSALS_FILE, 'utf8') : '';
    const backlogMd = fs.existsSync(BACKLOG_FILE) ? fs.readFileSync(BACKLOG_FILE, 'utf8') : '';
    result = approveProposalsBatch(proposalsMd, backlogMd, targetArg);
    if (result.ok) {
      fs.writeFileSync(PROPOSALS_FILE, result.proposalsMd, 'utf8');
      fs.writeFileSync(BACKLOG_FILE, result.backlogMd, 'utf8');
    }
  });
  if (!result?.ok) {
    return result?.reason ?? 'Não foi possível aprovar as propostas.';
  }

  const { approved, errors } = result;
  const first = approved[0];
  const last = approved[approved.length - 1];
  const rawCommitMsg =
    approved.length === 1
      ? `chore(backlog): approve ${first.proposalId} as ${first.taskId}`
      : `chore(backlog): approve ${approved.length} proposals (${first.proposalId}-${last.proposalId}) as ${first.taskId}-${last.taskId}`;
  const commitMsg = rawCommitMsg.length > 72 ? `chore(backlog): approve ${approved.length} proposals` : rawCommitMsg;

  const commit = commitControlFile(['PROPOSALS.md', 'AUTONOMOUS_BACKLOG.md'], commitMsg);
  const suffix = commit.ok ? ' (commitado)' : ` (sem commit: ${commit.reason})`;

  if (approved.length === 1 && errors.length === 0) {
    return `Proposta **${first.proposalId}** aprovada e movida para o backlog como **${first.taskId}**${suffix}.`;
  }

  const lines = [
    `**${approved.length} proposta(s) aprovada(s)**${suffix}:`,
    '',
    ...approved.map((item) => `• **${item.proposalId}** → **${item.taskId}**`),
  ];
  if (errors.length > 0) {
    lines.push('', '**Ignoradas:**', ...errors.map((e) => `• ${e.proposalId}: ${e.reason}`));
  }
  return lines.join('\n');
}

function runAsyncReleaseAction(taskFn, label) {
  Promise.resolve()
    .then(taskFn)
    .then(async (res) => {
      if (res && res.ok === false && res.reason) {
        await sendTelegram(`[Busão RMR] ${label}: ${res.reason}`, {
          token: BOT_TOKEN,
          chatId: ALLOWED_USER_ID,
        });
      }
    })
    .catch(async (err) => {
      await sendTelegram(`[Busão RMR] Erro em ${label}: ${err.message}`, {
        token: BOT_TOKEN,
        chatId: ALLOWED_USER_ID,
      });
    });
}

async function handleCommand(rawText) {
  const parsed = parseTelegramCommand(rawText);
  if (!parsed.isCommand) {
    return PLAIN_TEXT_HINT;
  }

  const { cmd, arg } = parsed;

  switch (cmd) {
    case '/start':
    case '/help':
      return HELP_TEXT;

    case '/status':
      return handleStatus();

    case '/pause':
      fs.writeFileSync(PAUSE_FILE, `${new Date().toISOString()}\n`, 'utf8');
      return '**Automação pausada** (`.auto-loop.paused` criado).\n\nUse /resume para retomar.';

    case '/resume':
      if (fs.existsSync(PAUSE_FILE)) {
        fs.unlinkSync(PAUSE_FILE);
      }
      return '**Automação retomada.**';

    case '/add':
    case '/top': {
      if (!arg) {
        return `Uso: ${cmd} <descrição da tarefa>`;
      }
      const position = cmd === '/top' ? 'top' : 'bottom';
      let result = null;
      await withFileLock(MD_LOCK_FILE, async () => {
        const md = fs.existsSync(BACKLOG_FILE)
          ? fs.readFileSync(BACKLOG_FILE, 'utf8')
          : '# Backlog Autônomo\n\n## Fila Priorizada\n';
        result = addBacklogTask(md, arg, { position });
        if (result.ok) {
          fs.writeFileSync(BACKLOG_FILE, result.markdown, 'utf8');
        }
      });
      if (!result?.ok) {
        return `Erro ao adicionar tarefa: ${result?.reason ?? 'desconhecido'}`;
      }
      const commit = commitControlFile(
        ['AUTONOMOUS_BACKLOG.md'],
        `chore(backlog): add ${result.taskId} via telegram`
      );
      const suffix = commit.ok ? ' (commitado)' : ` (sem commit: ${commit.reason})`;
      return `Tarefa **${result.taskId}** adicionada (${position === 'top' ? 'topo' : 'fim'})${suffix}.`;
    }

    case '/propostas': {
      if (!fs.existsSync(PROPOSALS_FILE)) {
        return '`PROPOSALS.md` não encontrado.';
      }
      const pending = parseProposals(fs.readFileSync(PROPOSALS_FILE, 'utf8')).filter((p) => p.status === 'pending');
      if (pending.length === 0) {
        return 'Nenhuma proposta aguardando aprovação. Use /pesquisar para gerar novas.';
      }
      return [
        `**Propostas aguardando triagem (${pending.length}):**`,
        '',
        pending.map((p) => `• **${p.id}** — ${p.text}`).join('\n\n'),
        '',
        'Use /aprovar_todas, /aprovar P01 P02 ou /descartar P01',
      ].join('\n');
    }

    case '/aprovar':
      return handleApproveProposals(arg);

    case '/aprovar_todas':
      return handleApproveProposals('todas');

    case '/descartar': {
      let result = null;
      await withFileLock(MD_LOCK_FILE, async () => {
        const proposalsMd = fs.existsSync(PROPOSALS_FILE) ? fs.readFileSync(PROPOSALS_FILE, 'utf8') : '';
        result = discardProposalsBatch(proposalsMd, arg);
        if (result.ok) {
          fs.writeFileSync(PROPOSALS_FILE, result.proposalsMd, 'utf8');
        }
      });
      if (!result?.ok) {
        return result?.reason ?? 'Não foi possível descartar as propostas.';
      }
      const { discarded, errors } = result;
      const commitMsg =
        discarded.length === 1
          ? `chore(scout): discard proposal ${discarded[0]}`
          : `chore(scout): discard ${discarded.length} proposals`;
      const commit = commitControlFile(['PROPOSALS.md'], commitMsg);
      const suffix = commit.ok ? ' (commitado)' : ` (sem commit: ${commit.reason})`;

      if (discarded.length === 1 && errors.length === 0) {
        return `Proposta **${discarded[0]}** descartada${suffix}.`;
      }
      const lines = [
        `**${discarded.length} proposta(s) descartada(s)**${suffix}: ${discarded.map((id) => `**${id}**`).join(', ')}.`,
      ];
      if (errors.length > 0) {
        lines.push('', '**Ignoradas:**', ...errors.map((e) => `• ${e.proposalId}: ${e.reason}`));
      }
      return lines.join('\n');
    }

    case '/pr': {
      const gate = loadReleaseGate();
      if (gate.tasks.length === 0) {
        return 'Nenhuma task concluída no lote atual para abrir/atualizar PR.';
      }
      runAsyncReleaseAction(() => openOrUpdateReleaseGate(), '/pr');
      return `Fechando lote atual (${gate.tasks.length} task(s)): atualizando PR e publicando APK em segundo plano...`;
    }

    case '/aprovar_pr': {
      runAsyncReleaseAction(() => approvePr(arg), '/aprovar_pr');
      return arg
        ? `Aprovando PR com follow-up ("${arg}") em segundo plano...`
        : 'Aprovando PR (squash-merge na main sem apagar branch) em segundo plano...';
    }

    case '/revisar_pr': {
      if (!arg) {
        return 'Uso: /revisar_pr <descrição da correção>';
      }
      const res = await requestPrRevision(arg);
      if (!res.ok) {
        return res.reason ?? 'Não foi possível solicitar revisão do PR.';
      }
      return `Revisão solicitada para o PR #${res.prNumber}! Tarefa ${res.revisionTaskId} adicionada no topo e loop disparado.`;
    }

    case '/reverter': {
      if (!/^T\d+$/i.test(arg)) {
        return 'Uso: /reverter <Txx> (ex.: /reverter T02)';
      }
      runAsyncReleaseAction(() => revertTaskInPr(arg), '/reverter');
      return `Revertendo task ${arg.toUpperCase()} do lote e atualizando PR/APK em segundo plano...`;
    }

    case '/pesquisar':
      return spawnDetachedScript(process.execPath, [path.join(REPO_ROOT, 'scripts/auto/run-scout.mjs')], 'Scout');

    case '/run':
      return spawnDetachedScript('bash', [path.join(REPO_ROOT, 'scripts/auto/cron-wrapper.sh')], 'Loop autônomo');

    case '/build':
      return spawnDetachedScript('bash', [path.join(REPO_ROOT, 'scripts/auto/build-and-publish.sh')], 'Build/Publicação APK');

    case '/ask': {
      if (!arg) {
        return 'Uso: /ask <pergunta>';
      }
      const askModel = process.env.AUTO_ASK_MODEL || undefined;
      const run = runAgyPrompt({
        prompt: buildAskPrompt(arg, collectAskContext()),
        cwd: REPO_ROOT,
        mode: 'readonly',
        model: askModel,
        timeoutMs: 120_000,
      });
      if (!run.ok) {
        return `Erro ao consultar agy (exit ${run.exitCode}): ${(run.stderr || run.stdout).slice(0, 600)}`;
      }
      const replyText = run.stdout.trim();
      if (!replyText) {
        console.error(
          `[telegram-bot] /ask retornou stdout vazio (exit=${run.exitCode}, model=${askModel || 'default'})`
        );
        return 'Sem resposta textual do agy (provável bloqueio de ferramenta em modo headless). Tente reformular a pergunta ou use /status.';
      }
      return replyText;
    }

    default:
      return `Comando desconhecido: ${cmd}\nUse /help para ver os comandos disponíveis.`;
  }
}

async function pollLoop() {
  if (isPlaceholderValue(BOT_TOKEN) || isPlaceholderValue(ALLOWED_USER_ID)) {
    console.error('[telegram-bot] TELEGRAM_BOT_TOKEN ou TELEGRAM_ALLOWED_USER_ID não configurado em ~/.config/busao-auto.env.');
    process.exit(1);
  }

  await registerBotCommands();

  let offset = readOffset();
  console.log(`[telegram-bot] Iniciado em long polling (offset=${offset}, whitelist=${ALLOWED_USER_ID}).`);

  while (true) {
    try {
      const url = `https://api.telegram.org/bot${BOT_TOKEN}/getUpdates?timeout=30&offset=${offset}`;
      const res = await fetch(url, { signal: AbortSignal.timeout(40_000) });
      if (!res.ok) {
        await new Promise((r) => setTimeout(r, 3000));
        continue;
      }
      const data = await res.json();
      if (!data?.ok || !Array.isArray(data.result)) {
        await new Promise((r) => setTimeout(r, 2000));
        continue;
      }

      for (const update of data.result) {
        offset = Number(update.update_id) + 1;
        writeOffset(offset);

        const message = update.message ?? update.edited_message;
        if (!message?.text) {
          continue;
        }
        const fromId = String(message.from?.id ?? '');
        const chatId = String(message.chat?.id ?? '');

        // Whitelist estrita: ignora qualquer usuário ou chat diferente do permitido
        if (fromId !== ALLOWED_USER_ID || chatId !== ALLOWED_USER_ID) {
          continue;
        }

        const reply = await handleCommand(message.text);
        await sendTelegram(reply, { token: BOT_TOKEN, chatId: ALLOWED_USER_ID });
      }
    } catch {
      await new Promise((r) => setTimeout(r, 3000));
    }
  }
}

export { buildAskPrompt, collectAskContext, handleCommand };

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  pollLoop();
}
