#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync, spawn } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import {
  addBacklogTask,
  approveProposal,
  discardProposal,
  parseBacklogTasks,
  parseProposals,
  validateAutomationBranch,
} from './auto-lib.js';
import { isPlaceholderValue, loadAutoEnv, runAgyPrompt, withFileLock } from './agy-client.mjs';
import { checkQuota } from './check-quota.mjs';
import { sendTelegram } from './notify.mjs';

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

const HELP_TEXT = [
  'Busão RMR — Comandos disponíveis:',
  '/help — mostra esta lista',
  '/status — branch, fila, cota e estado',
  '/add <tarefa> — adiciona tarefa ao fim do backlog',
  '/top <tarefa> — adiciona tarefa com prioridade máxima',
  '/propostas — lista propostas do Scout',
  '/aprovar Pxx — move proposta para o backlog',
  '/descartar Pxx — descarta proposta',
  '/pesquisar — dispara o Agente 1 (Scout)',
  '/run — dispara 1 ciclo do loop (Builder + Reviewer)',
  '/build — dispara build/envio de APK',
  '/ask <pergunta> — consulta somente leitura via agy',
  '/pause — pausa execução automática',
  '/resume — retoma execução automática',
].join('\n');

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

async function handleStatus() {
  const branch = getCurrentBranch();
  const paused = fs.existsSync(PAUSE_FILE);
  const backlog = fs.existsSync(BACKLOG_FILE) ? parseBacklogTasks(fs.readFileSync(BACKLOG_FILE, 'utf8')) : [];
  const pending = backlog.filter((t) => t.status === 'pending').length;
  const done = backlog.filter((t) => t.status === 'done').length;
  const blocked = backlog.filter((t) => t.status === 'blocked').length;

  let lastInfo = 'nenhuma execução registrada';
  if (fs.existsSync(STATE_FILE)) {
    try {
      const state = JSON.parse(fs.readFileSync(STATE_FILE, 'utf8'));
      lastInfo = `${state.lastTaskId ?? '-'} (${state.lastResult ?? '-'}) em ${state.lastRunAt ?? '-'}`;
    } catch {
      // ignora
    }
  }

  const quota = checkQuota();
  const quotaLine = quota.ok
    ? `OK (${quota.reason})`
    : `exit ${quota.exitCode}: ${quota.reason.split('\n')[0]}`;

  return [
    'Busão RMR — Status',
    `Branch: ${branch}`,
    `Estado: ${paused ? 'PAUSADO' : 'ATIVO'}`,
    `Backlog: ${pending} pendente(s) | ${done} concluída(s) | ${blocked} bloqueada(s)`,
    `Última execução: ${lastInfo}`,
    `Cota: ${quotaLine}`,
  ].join('\n');
}

async function handleCommand(rawText) {
  const text = String(rawText ?? '').trim();
  const spaceIdx = text.indexOf(' ');
  const cmd = (spaceIdx === -1 ? text : text.slice(0, spaceIdx)).split('@')[0].toLowerCase();
  const arg = spaceIdx === -1 ? '' : text.slice(spaceIdx + 1).trim();

  switch (cmd) {
    case '/start':
    case '/help':
      return HELP_TEXT;

    case '/status':
      return handleStatus();

    case '/pause':
      fs.writeFileSync(PAUSE_FILE, `${new Date().toISOString()}\n`, 'utf8');
      return 'Automação pausada (.auto-loop.paused criado). Use /resume para retomar.';

    case '/resume':
      if (fs.existsSync(PAUSE_FILE)) {
        fs.unlinkSync(PAUSE_FILE);
      }
      return 'Automação retomada.';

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
      const commit = commitControlFile(['AUTONOMOUS_BACKLOG.md'], `docs(auto): queue ${result.taskId}`);
      const suffix = commit.ok ? ' (commitado)' : ` (sem commit: ${commit.reason})`;
      return `Tarefa ${result.taskId} adicionada (${position === 'top' ? 'topo' : 'fim'})${suffix}.`;
    }

    case '/propostas': {
      if (!fs.existsSync(PROPOSALS_FILE)) {
        return 'PROPOSALS.md não encontrado.';
      }
      const pending = parseProposals(fs.readFileSync(PROPOSALS_FILE, 'utf8')).filter((p) => p.status === 'pending');
      if (pending.length === 0) {
        return 'Nenhuma proposta aguardando aprovação. Use /pesquisar para gerar novas.';
      }
      return [
        'Propostas pendentes:',
        ...pending.map((p) => `• ${p.id}: ${p.text}`),
        '',
        'Use /aprovar Pxx ou /descartar Pxx',
      ].join('\n');
    }

    case '/aprovar': {
      if (!/^P\d+$/i.test(arg)) {
        return 'Uso: /aprovar Pxx';
      }
      let result = null;
      await withFileLock(MD_LOCK_FILE, async () => {
        const proposalsMd = fs.existsSync(PROPOSALS_FILE) ? fs.readFileSync(PROPOSALS_FILE, 'utf8') : '';
        const backlogMd = fs.existsSync(BACKLOG_FILE) ? fs.readFileSync(BACKLOG_FILE, 'utf8') : '';
        result = approveProposal(proposalsMd, backlogMd, arg);
        if (result.ok) {
          fs.writeFileSync(PROPOSALS_FILE, result.proposalsMd, 'utf8');
          fs.writeFileSync(BACKLOG_FILE, result.backlogMd, 'utf8');
        }
      });
      if (!result?.ok) {
        return result?.reason ?? 'Não foi possível aprovar a proposta.';
      }
      const commit = commitControlFile(
        ['PROPOSALS.md', 'AUTONOMOUS_BACKLOG.md'],
        `docs(auto): approve ${arg.toUpperCase()} as ${result.taskId}`
      );
      const suffix = commit.ok ? ' (commitado)' : ` (sem commit: ${commit.reason})`;
      return `Proposta ${arg.toUpperCase()} aprovada e movida para o backlog como ${result.taskId}${suffix}.`;
    }

    case '/descartar': {
      if (!/^P\d+$/i.test(arg)) {
        return 'Uso: /descartar Pxx';
      }
      let result = null;
      await withFileLock(MD_LOCK_FILE, async () => {
        const proposalsMd = fs.existsSync(PROPOSALS_FILE) ? fs.readFileSync(PROPOSALS_FILE, 'utf8') : '';
        result = discardProposal(proposalsMd, arg);
        if (result.ok) {
          fs.writeFileSync(PROPOSALS_FILE, result.proposalsMd, 'utf8');
        }
      });
      if (!result?.ok) {
        return result?.reason ?? 'Não foi possível descartar a proposta.';
      }
      const commit = commitControlFile(['PROPOSALS.md'], `docs(auto): discard ${arg.toUpperCase()}`);
      const suffix = commit.ok ? ' (commitado)' : ` (sem commit: ${commit.reason})`;
      return `Proposta ${arg.toUpperCase()} descartada${suffix}.`;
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
      const run = runAgyPrompt({
        prompt: `Responda de forma concisa em português (SOMENTE LEITURA, não altere arquivos):\n\n${arg}`,
        cwd: REPO_ROOT,
        mode: 'readonly',
        timeoutMs: 120_000,
      });
      if (!run.ok) {
        return `Erro ao consultar agy (exit ${run.exitCode}): ${(run.stderr || run.stdout).slice(0, 600)}`;
      }
      return run.stdout.trim() || '(resposta vazia)';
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

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  pollLoop();
}
