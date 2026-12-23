#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync, spawn, spawnSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import {
  addBacklogTask,
  buildReleasePrBody,
  buildReleasePrTitle,
  createEmptyReleaseGate,
  markReleaseGateAwaitingReview,
  markReleaseGateFixing,
  normalizeReleaseGateState,
  removeTaskFromReleaseGate,
  validateAutomationBranch,
} from './auto-lib.js';
import { loadAutoEnv, withFileLock } from './agy-client.mjs';
import { sendTelegram } from './notify.mjs';

loadAutoEnv();

const REPO_ROOT = path.resolve(process.env.AUTO_WORKDIR || process.cwd());
const REQUIRED_BRANCH = process.env.AUTO_BRANCH || 'auto/improvements';
const BACKLOG_FILE = path.join(REPO_ROOT, 'AUTONOMOUS_BACKLOG.md');
const MD_LOCK_FILE = path.join(REPO_ROOT, '.auto-md.lock');

export const RELEASE_GATE_FILE = path.join(REPO_ROOT, '.auto-release-gate.json');

export function getBatchSize() {
  const num = Number.parseInt(process.env.AUTO_BATCH_SIZE || '3', 10);
  return Number.isFinite(num) && num > 0 ? num : 3;
}

function getCurrentBranch() {
  return execFileSync('git', ['rev-parse', '--abbrev-ref', 'HEAD'], {
    cwd: REPO_ROOT,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  }).trim();
}

function ensureSafeBranch() {
  const branch = getCurrentBranch();
  const check = validateAutomationBranch(branch, REQUIRED_BRANCH);
  if (!check.ok) {
    throw new Error(check.reason || `Invalid branch: ${branch}`);
  }
  return branch;
}

function runGit(args, options = {}) {
  return execFileSync('git', args, {
    cwd: REPO_ROOT,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
    ...options,
  }).trim();
}

function runGh(args) {
  const ghBin = process.env.AUTO_GH_BIN || 'gh';
  const result = spawnSync(ghBin, args, {
    cwd: REPO_ROOT,
    encoding: 'utf8',
    timeout: 60_000,
    env: process.env,
  });
  if (result.error) {
    throw new Error(`Falha ao executar gh: ${result.error.message}`);
  }
  if (result.status !== 0) {
    const detail = (result.stderr || result.stdout || '').trim().slice(-500);
    throw new Error(`gh ${args.slice(0, 3).join(' ')} falhou (exit ${result.status}): ${detail}`);
  }
  return (result.stdout || '').trim();
}

export function loadReleaseGate() {
  try {
    if (fs.existsSync(RELEASE_GATE_FILE)) {
      const parsed = JSON.parse(fs.readFileSync(RELEASE_GATE_FILE, 'utf8'));
      return normalizeReleaseGateState(parsed, REQUIRED_BRANCH);
    }
  } catch {
    // fallback para estado vazio caso JSON esteja corrompido
  }
  return createEmptyReleaseGate(REQUIRED_BRANCH);
}

export function saveReleaseGate(gate) {
  const normalized = normalizeReleaseGateState(gate, REQUIRED_BRANCH);
  const tmpFile = `${RELEASE_GATE_FILE}.tmp`;
  fs.writeFileSync(tmpFile, `${JSON.stringify(normalized, null, 2)}\n`, 'utf8');
  fs.renameSync(tmpFile, RELEASE_GATE_FILE);
  return normalized;
}

export function resetReleaseGate() {
  return saveReleaseGate(createEmptyReleaseGate(REQUIRED_BRANCH));
}

function findOpenPrForBranch(branch) {
  const raw = runGh([
    'pr',
    'list',
    '--head',
    branch,
    '--base',
    'main',
    '--state',
    'open',
    '--json',
    'number,url',
  ]);
  const list = JSON.parse(raw || '[]');
  return Array.isArray(list) && list.length > 0 ? list[0] : null;
}

function pushBranchForceWithLease(branch) {
  const push = spawnSync('git', ['push', '--force-with-lease', '-u', 'origin', branch], {
    cwd: REPO_ROOT,
    encoding: 'utf8',
    timeout: 60_000,
    env: process.env,
  });
  if (push.status !== 0) {
    const detail = (push.stderr || push.stdout || '').trim().slice(-400);
    throw new Error(`git push falhou (exit ${push.status ?? 1}): ${detail}`);
  }
}

function runApkPublishScript() {
  const buildScript = path.join(REPO_ROOT, 'scripts', 'auto', 'build-and-publish.sh');
  const res = spawnSync('bash', [buildScript], {
    cwd: REPO_ROOT,
    encoding: 'utf8',
    timeout: 30 * 60 * 1000,
    maxBuffer: 10 * 1024 * 1024,
    env: { ...process.env, AUTO_WORKDIR: REPO_ROOT },
  });
  return {
    ok: res.status === 0 && !res.error,
    exitCode: res.status ?? 1,
    detail: (res.stderr || res.stdout || res.error?.message || '').trim().slice(-400),
  };
}

function formatBatchSummaryBlock(tasks) {
  if (!Array.isArray(tasks) || tasks.length === 0) {
    return '• (nenhuma task restante no lote)';
  }
  return tasks
    .map((t) => {
      const shortSha = t.sha ? t.sha.slice(0, 7) : '-------';
      const summary = t.summary || t.commitMessage || '';
      return `• **${t.id}** (\`${shortSha}\`)\n${summary}`;
    })
    .join('\n\n');
}

/**
 * Fecha/atualiza o lote atual:
 * push -> cria/atualiza PR no GitHub (título em inglês Conventional Commits) ->
 * publica APK (Firebase/EAS) -> salva status awaiting_review -> notifica Telegram.
 */
export async function openOrUpdateReleaseGate() {
  const branch = ensureSafeBranch();
  const gate = loadReleaseGate();
  if (gate.tasks.length === 0) {
    return { ok: false, reason: 'Nenhuma task concluída no lote atual para abrir/atualizar PR.' };
  }

  pushBranchForceWithLease(branch);

  const prTitle = buildReleasePrTitle(gate.tasks);
  const prBody = buildReleasePrBody({ ...gate, branch });
  let openPr = findOpenPrForBranch(branch);

  if (openPr) {
    runGh(['pr', 'edit', String(openPr.number), '--title', prTitle, '--body', prBody]);
  } else {
    runGh([
      'pr',
      'create',
      '--base',
      'main',
      '--head',
      branch,
      '--title',
      prTitle,
      '--body',
      prBody,
    ]);
    openPr = findOpenPrForBranch(branch);
    if (!openPr) {
      const viewed = JSON.parse(runGh(['pr', 'view', branch, '--json', 'number,url']));
      openPr = { number: viewed.number, url: viewed.url };
    }
  }

  const updatedGate = saveReleaseGate(
    markReleaseGateAwaitingReview({ ...gate, branch }, { prNumber: openPr.number, prUrl: openPr.url })
  );

  const buildResult = runApkPublishScript();
  const apkLine = buildResult.ok
    ? 'Publicado (Firebase App Distribution / EAS).'
    : `Falha ao publicar (exit ${buildResult.exitCode}). Use /build para tentar novamente.`;

  const message = [
    `**Busão RMR — Release Gate PR #${updatedGate.prNumber}**`,
    'Aguardando sua aprovação.',
    '',
    `**PR:** ${updatedGate.prUrl}`,
    `**Título:** \`${prTitle}\``,
    `**APK:** ${apkLine}`,
    '',
    `**Tasks neste lote (${updatedGate.tasks.length}):**`,
    '',
    formatBatchSummaryBlock(updatedGate.tasks),
    '',
    '**Comandos para decidir:**',
    '• /aprovar_pr — merge na `main` e retoma o loop',
    '• /aprovar_pr <ajustes> — merge na `main` e enfileira follow-up no topo',
    '• /revisar_pr <correção> — mantém PR aberto e corrige agora',
    '• /reverter <Txx> — reverte uma task específica do lote',
  ].join('\n');

  await sendTelegram(message);
  return { ok: true, gate: updatedGate, prTitle, buildResult };
}

/**
 * Aprova o PR aberto (com ou sem comentários de follow-up):
 * push pendente -> gh pr merge --squash (SEM --delete-branch) -> sync origin/main ->
 * reset gate -> opcionalmente enfileira follow-up no topo do backlog.
 */
export async function approvePr(followUpComments = '') {
  const branch = ensureSafeBranch();
  const gate = loadReleaseGate();
  let prNumber = gate.prNumber;
  let prUrl = gate.prUrl;

  if (!prNumber) {
    const openPr = findOpenPrForBranch(branch);
    if (!openPr) {
      return { ok: false, reason: 'Nenhum PR aberto encontrado para aprovação.' };
    }
    prNumber = openPr.number;
    prUrl = openPr.url;
  }

  // Preserva commits locais feitos via Telegram (ex.: /add, /aprovar) enquanto o PR estava aberto
  const localPush = spawnSync('git', ['push', 'origin', branch], {
    cwd: REPO_ROOT,
    encoding: 'utf8',
    timeout: 60_000,
    env: process.env,
  });
  if (localPush.status !== 0) {
    const detail = (localPush.stderr || localPush.stdout || '').trim().slice(-400);
    throw new Error(`Falha ao enviar commits pendentes antes do merge: ${detail}`);
  }

  const squashSubject = buildReleasePrTitle(gate.tasks);
  // CRÍTICO: nunca usar --delete-branch em git worktree onde main já está checked out em ~/livebus
  runGh(['pr', 'merge', String(prNumber), '--squash', '--subject', squashSubject]);

  runGit(['fetch', 'origin', 'main']);
  runGit(['reset', '--hard', 'origin/main']);
  resetReleaseGate();

  let followUpTaskId = null;
  const trimmedNotes = String(followUpComments ?? '').trim();
  if (trimmedNotes) {
    await withFileLock(MD_LOCK_FILE, async () => {
      const md = fs.existsSync(BACKLOG_FILE)
        ? fs.readFileSync(BACKLOG_FILE, 'utf8')
        : '# Backlog Autônomo\n\n## Fila Priorizada\n';
      const added = addBacklogTask(md, trimmedNotes, {
        position: 'top',
        titlePrefix: `Ajustes pós-PR #${prNumber}`,
      });
      if (added.ok) {
        fs.writeFileSync(BACKLOG_FILE, added.markdown, 'utf8');
        followUpTaskId = added.taskId;
      }
    });

    if (followUpTaskId) {
      runGit(['add', 'AUTONOMOUS_BACKLOG.md']);
      runGit(['commit', '-m', `chore(backlog): add follow-up task ${followUpTaskId} from PR #${prNumber}`]);
    }
  }

  const lines = [
    `**Busão RMR — PR #${prNumber} mergeado na main!**`,
    '',
    prUrl ? `**PR:** ${prUrl}` : '',
    `**Commit:** \`${squashSubject}\``,
    '',
    followUpTaskId
      ? `**Follow-up criado no topo:** **${followUpTaskId}** (Ajustes pós-PR #${prNumber}).`
      : 'Release Gate liberado — loop autônomo voltou ao normal.',
  ].filter((line, idx, arr) => line !== '' || (idx > 0 && arr[idx - 1] !== ''));

  await sendTelegram(lines.join('\n'));
  return { ok: true, prNumber, followUpTaskId, squashSubject };
}

/**
 * Solicita uma correção mantendo o PR aberto:
 * status -> fixing, adiciona tarefa no topo do backlog, commita em inglês e dispara 1 execução do loop.
 */
export async function requestPrRevision(fixDescription) {
  const branch = ensureSafeBranch();
  const description = String(fixDescription ?? '').trim();
  if (!description) {
    return { ok: false, reason: 'Informe a descrição da correção: /revisar_pr <correção>' };
  }

  const gate = loadReleaseGate();
  let prNumber = gate.prNumber;
  let prUrl = gate.prUrl;
  if (!prNumber) {
    const openPr = findOpenPrForBranch(branch);
    if (!openPr) {
      return { ok: false, reason: 'Nenhum PR aberto encontrado para revisar.' };
    }
    prNumber = openPr.number;
    prUrl = openPr.url;
  }

  let revisionTaskId = null;
  await withFileLock(MD_LOCK_FILE, async () => {
    const md = fs.existsSync(BACKLOG_FILE)
      ? fs.readFileSync(BACKLOG_FILE, 'utf8')
      : '# Backlog Autônomo\n\n## Fila Priorizada\n';
    const added = addBacklogTask(md, description, {
      position: 'top',
      titlePrefix: `Correção PR #${prNumber}`,
    });
    if (added.ok) {
      fs.writeFileSync(BACKLOG_FILE, added.markdown, 'utf8');
      revisionTaskId = added.taskId;
    }
  });

  if (!revisionTaskId) {
    return { ok: false, reason: 'Não foi possível adicionar a tarefa de correção ao backlog.' };
  }

  saveReleaseGate(markReleaseGateFixing({ ...gate, prNumber, prUrl, branch }));
  runGit(['add', 'AUTONOMOUS_BACKLOG.md']);
  runGit(['commit', '-m', `chore(backlog): add revision task ${revisionTaskId} for PR #${prNumber}`]);

  const wrapper = path.join(REPO_ROOT, 'scripts', 'auto', 'cron-wrapper.sh');
  const child = spawn('bash', [wrapper], {
    cwd: REPO_ROOT,
    env: { ...process.env, AUTO_WORKDIR: REPO_ROOT },
    detached: true,
    stdio: 'ignore',
  });
  child.unref();

  await sendTelegram(
    [
      `**Busão RMR — Revisão solicitada (PR #${prNumber})**`,
      '',
      `**Nova task prioritária:** **${revisionTaskId}**`,
      description,
      '',
      `Loop disparado em segundo plano (PID \`${child.pid ?? 'n/a'}\`) para executar apenas essa correção.`,
    ].join('\n')
  );

  return { ok: true, prNumber, revisionTaskId, pid: child.pid ?? null };
}

/**
 * Reverte uma task específica do lote atual:
 * git revert <sha> --no-edit (ou --abort em conflito), atualiza PR e republica APK.
 */
export async function revertTaskInPr(taskId) {
  const branch = ensureSafeBranch();
  const targetId = String(taskId ?? '').trim().toUpperCase();
  if (!/^T\d+$/.test(targetId)) {
    return { ok: false, reason: 'Uso: /reverter <Txx> (ex.: /reverter T02)' };
  }

  const gate = loadReleaseGate();
  const removal = removeTaskFromReleaseGate(gate, targetId);
  if (!removal.ok) {
    return { ok: false, reason: removal.reason };
  }

  const { removedTask, gate: nextGate } = removal;
  if (!removedTask.sha) {
    return { ok: false, reason: `SHA do commit da task ${targetId} não encontrado no Release Gate.` };
  }

  const revert = spawnSync('git', ['revert', removedTask.sha, '--no-edit'], {
    cwd: REPO_ROOT,
    encoding: 'utf8',
    timeout: 60_000,
    env: process.env,
  });
  if (revert.status !== 0) {
    spawnSync('git', ['revert', '--abort'], { cwd: REPO_ROOT, stdio: 'pipe' });
    const conflictMsg = `**Busão RMR — Conflito ao reverter ${targetId}** (\`${removedTask.sha.slice(0, 7)}\`).\n\nRevert abortado e worktree preservado.`;
    await sendTelegram(conflictMsg);
    return { ok: false, reason: conflictMsg };
  }

  saveReleaseGate(nextGate);

  if (nextGate.tasks.length > 0) {
    await openOrUpdateReleaseGate();
    await sendTelegram(`**Busão RMR — Task ${targetId} revertida**\n\nPR e APK atualizados com as tasks restantes.`);
    return { ok: true, revertedTaskId: targetId, remainingCount: nextGate.tasks.length };
  }

  pushBranchForceWithLease(branch);
  if (nextGate.prNumber) {
    const emptyBody = buildReleasePrBody({ ...nextGate, branch });
    runGh([
      'pr',
      'edit',
      String(nextGate.prNumber),
      '--title',
      `chore(auto): revert batch task ${targetId}`,
      '--body',
      emptyBody,
    ]);
  }
  await sendTelegram(
    `**Busão RMR — Task ${targetId} revertida** (\`${removedTask.sha.slice(0, 7)}\`)\n\nNão restam tasks neste lote.`
  );
  return { ok: true, revertedTaskId: targetId, remainingCount: 0 };
}

async function runCli() {
  const [subcommand, ...rest] = process.argv.slice(2);
  const arg = rest.join(' ').trim();

  switch (subcommand) {
    case 'open':
    case 'update': {
      const result = await openOrUpdateReleaseGate();
      if (!result.ok) {
        console.error(`[release-gate] ${result.reason}`);
        process.exit(1);
      }
      console.log(`[release-gate] PR #${result.gate.prNumber} aguardando revisão: ${result.gate.prUrl}`);
      break;
    }
    case 'approve': {
      const result = await approvePr(arg);
      if (!result.ok) {
        console.error(`[release-gate] ${result.reason}`);
        process.exit(1);
      }
      console.log(`[release-gate] PR #${result.prNumber} aprovado e mergeado.`);
      break;
    }
    case 'revise': {
      const result = await requestPrRevision(arg);
      if (!result.ok) {
        console.error(`[release-gate] ${result.reason}`);
        process.exit(1);
      }
      console.log(`[release-gate] Revisão ${result.revisionTaskId} disparada para PR #${result.prNumber}.`);
      break;
    }
    case 'revert': {
      const result = await revertTaskInPr(arg);
      if (!result.ok) {
        console.error(`[release-gate] ${result.reason}`);
        process.exit(1);
      }
      console.log(`[release-gate] Task ${result.revertedTaskId} revertida.`);
      break;
    }
    case 'status': {
      console.log(JSON.stringify(loadReleaseGate(), null, 2));
      break;
    }
    default:
      console.error('Uso: release-gate.mjs <open|approve [notes]|revise <fix>|revert <Txx>|status>');
      process.exit(1);
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  runCli().catch((err) => {
    console.error(`[release-gate] ERRO fatal: ${err.message}`);
    process.exit(1);
  });
}
