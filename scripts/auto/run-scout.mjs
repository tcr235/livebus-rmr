#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import {
  appendProposals,
  parseScoutOutput,
  validateAutomationBranch,
} from './auto-lib.js';
import { isClaudeSwapEnabled, loadAutoEnv, runAgentPrompt, withFileLock } from './agy-client.mjs';
import { checkQuota } from './check-quota.mjs';
import { sendTelegram } from './notify.mjs';

loadAutoEnv();

const REPO_ROOT = path.resolve(process.env.AUTO_WORKDIR || process.cwd());
const CAPABILITIES_FILE = path.join(REPO_ROOT, 'docs', 'CAPABILITIES.md');
const BACKLOG_FILE = path.join(REPO_ROOT, 'AUTONOMOUS_BACKLOG.md');
const PROPOSALS_FILE = path.join(REPO_ROOT, 'PROPOSALS.md');
const PAUSE_FILE = path.join(REPO_ROOT, '.auto-loop.paused');
const MD_LOCK_FILE = path.join(REPO_ROOT, '.auto-md.lock');
const REQUIRED_BRANCH = process.env.AUTO_BRANCH || 'auto/improvements';

function runGit(args) {
  return execFileSync('git', args, {
    cwd: REPO_ROOT,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  }).trim();
}

function buildScoutPrompt(capabilitiesMd, backlogMd, proposalsMd) {
  return [
    'Você é o Agente 1 (Scout — Pesquisador econômico) do aplicativo Android Busão RMR (Recife e Olinda, PE).',
    '',
    'REGRAS ESTRITAS DE ECONOMIA DE TOKENS:',
    '- NÃO leia arquivos de código-fonte do repositório nem rode comandos locais.',
    '- Use pesquisa na web (se disponível) para verificar funcionalidades recentes e pontos fortes/fracos de apps concorrentes como Transit, Moovit, CittaMobi e Citymapper.',
    '- Para o estado interno do Busão RMR, baseie-se EXCLUSIVAMENTE nos 3 documentos compactos fornecidos abaixo.',
    '',
    'OBJETIVO:',
    'Proponha exatamente 3 melhorias NOVAS (não duplicadas do backlog nem das propostas existentes), inspiradas em boas práticas de apps como Transit, Citymapper, Moovit e CittaMobi, respeitando as restrições do Busão RMR (Android, offline-first, gratuito, sem Google Maps pago, sem backend pago, focado em Recife e Olinda).',
    '',
    '=== docs/CAPABILITIES.md ===',
    capabilitiesMd,
    '',
    '=== AUTONOMOUS_BACKLOG.md ===',
    backlogMd,
    '',
    '=== PROPOSALS.md ===',
    proposalsMd,
    '',
    'RESPONDA EXCLUSIVAMENTE COM UM OBJETO JSON VÁLIDO:',
    '{',
    '  "proposals": [',
    '    { "title": "Título curto", "description": "Escopo objetivo, valor ao passageiro e como testar" }',
    '  ]',
    '}',
  ].join('\n');
}

async function runScout() {
  const dryRun = process.argv.includes('--dry-run');

  if (fs.existsSync(PAUSE_FILE)) {
    console.log('[scout] Automação pausada via .auto-loop.paused.');
    process.exit(0);
  }

  const branch = runGit(['rev-parse', '--abbrev-ref', 'HEAD']);
  const branchCheck = validateAutomationBranch(branch, REQUIRED_BRANCH);
  if (!branchCheck.ok) {
    console.error(`[scout] ABORTADO: ${branchCheck.reason}`);
    process.exit(1);
  }

  const status = runGit(['status', '--porcelain']);
  if (status.length > 0) {
    console.error('[scout] ABORTADO: worktree sujo.');
    process.exit(1);
  }

  const quota = checkQuota();
  let activeScout = quota.scout;
  if (!activeScout) {
    if (quota.exitCode === 2) {
      console.log(`[scout] Cota abaixo da reserva: ${quota.reason}`);
      process.exit(0);
    }
    console.error(`[scout] ERRO de cota (exit ${quota.exitCode}): ${quota.reason}`);
    process.exit(1);
  }

  const capabilitiesMd = fs.existsSync(CAPABILITIES_FILE) ? fs.readFileSync(CAPABILITIES_FILE, 'utf8') : '';
  const backlogMd = fs.existsSync(BACKLOG_FILE) ? fs.readFileSync(BACKLOG_FILE, 'utf8') : '';
  const proposalsMd = fs.existsSync(PROPOSALS_FILE) ? fs.readFileSync(PROPOSALS_FILE, 'utf8') : '';

  if (dryRun) {
    console.log(
      `[scout] --dry-run OK (${activeScout.provider}:${activeScout.model ?? 'default'}${activeScout.effort ? `/${activeScout.effort}` : ''}). Tamanho do prompt ~${capabilitiesMd.length + backlogMd.length + proposalsMd.length} chars.`
    );
    process.exit(0);
  }

  const scoutPrompt = buildScoutPrompt(capabilitiesMd, backlogMd, proposalsMd);
  console.log(
    `[scout] Executando com ${activeScout.provider}:${activeScout.model ?? 'default'}${activeScout.effort ? `/${activeScout.effort}` : ''}.`
  );
  let run = runAgentPrompt({
    provider: activeScout.provider,
    model: activeScout.model,
    effort: activeScout.effort,
    prompt: scoutPrompt,
    cwd: REPO_ROOT,
    mode: activeScout.provider === 'claude' ? 'scout' : 'readonly',
    outputFormat: activeScout.provider === 'claude' ? 'json' : null,
  });

  if (run.isQuotaError && activeScout.provider === 'agy' && isClaudeSwapEnabled()) {
    activeScout = {
      provider: 'claude',
      model: process.env.AUTO_CLAUDE_SCOUT_MODEL || 'opus',
      effort: process.env.AUTO_CLAUDE_SCOUT_EFFORT || 'medium',
    };
    console.log(
      `[scout] Cota do AGY atingida; ativando fallback Claude Code (${activeScout.model}/${activeScout.effort}).`
    );
    run = runAgentPrompt({
      provider: activeScout.provider,
      model: activeScout.model,
      effort: activeScout.effort,
      prompt: scoutPrompt,
      cwd: REPO_ROOT,
      mode: 'scout',
      outputFormat: 'json',
    });
  }

  if (run.isQuotaError) {
    console.log('[scout] Cota esgotada durante pesquisa. Nada foi alterado.');
    process.exit(0);
  }
  if (!run.ok) {
    console.error(`[scout] Falha ao executar ${activeScout.provider} (exit ${run.exitCode}): ${run.stderr}`);
    process.exit(1);
  }

  const parsed = parseScoutOutput(run.stdout);
  if (!parsed.ok) {
    console.error(`[scout] Saída inválida: ${parsed.reason}`);
    process.exit(1);
  }

  let added = [];
  await withFileLock(MD_LOCK_FILE, async () => {
    const latest = fs.existsSync(PROPOSALS_FILE) ? fs.readFileSync(PROPOSALS_FILE, 'utf8') : '# Propostas\n\n## Propostas\n';
    const result = appendProposals(latest, parsed.proposals.slice(0, 3));
    if (result.ok) {
      fs.writeFileSync(PROPOSALS_FILE, result.markdown, 'utf8');
      added = result.added;
    }
  });

  if (added.length === 0) {
    console.log('[scout] Nenhuma proposta adicionada.');
    process.exit(0);
  }

  execFileSync('git', ['add', 'PROPOSALS.md'], { cwd: REPO_ROOT, stdio: 'pipe' });
  execFileSync('git', ['commit', '-m', 'chore(scout): add new proposals for triage'], { cwd: REPO_ROOT, stdio: 'pipe' });

  const viaSuffix =
    activeScout.provider === 'claude' ? ` (via Claude Code \`${activeScout.model}/${activeScout.effort}\`)` : '';
  const lines = [
    `**Busão RMR — Novas propostas do Scout**${viaSuffix}`,
    '',
    added.map((item) => `• **${item.id}**\n${item.body}`).join('\n\n'),
    '',
    'Responda com /aprovar_todas, /aprovar P01 P02 ou /descartar P01',
  ];
  await sendTelegram(lines.join('\n'));
  console.log(`[scout] ${added.length} proposta(s) registrada(s) em PROPOSALS.md.`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  runScout().catch((err) => {
    console.error(`[scout] ERRO fatal: ${err.message}`);
    process.exit(1);
  });
}
