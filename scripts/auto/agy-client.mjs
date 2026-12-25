import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync, spawnSync } from 'node:child_process';
import {
  detectAgyCapabilities,
  detectAgyQuotaError,
  parseEnvContent,
} from './auto-lib.js';

export const DEFAULT_ENV_FILE = path.join(os.homedir(), '.config', 'busao-auto.env');
export const AGY_INSTALL_HINT =
  'CLI `agy` não encontrada neste host. Instale com:\n' +
  '  curl -fsSL https://antigravity.google/cli/install.sh | bash\n' +
  'Depois execute `agy` uma vez para autenticar sua conta.';

let cachedProbe = null;

export function loadAutoEnv(envFile = process.env.AUTO_ENV_FILE || DEFAULT_ENV_FILE) {
  if (!fs.existsSync(envFile)) {
    return { loaded: false, path: envFile };
  }
  const content = fs.readFileSync(envFile, 'utf8');
  const parsed = parseEnvContent(content);
  for (const [key, value] of Object.entries(parsed)) {
    if (process.env[key] === undefined || process.env[key] === '') {
      process.env[key] = value;
    }
  }
  return { loaded: true, path: envFile };
}

export function isPlaceholderValue(value) {
  const v = String(value ?? '').trim();
  if (!v) {
    return true;
  }
  return /^(CHANGE_ME|SEU_|COLOQUE_|YOUR_|<.*>|TODO)/i.test(v);
}

export function resolveAgyBinary() {
  const candidates = [
    process.env.AGY_BIN,
    path.join(os.homedir(), '.local', 'bin', 'agy'),
  ].filter(Boolean);

  for (const candidate of candidates) {
    if (fs.existsSync(candidate)) {
      return candidate;
    }
  }

  try {
    const resolved = execFileSync('which', ['agy'], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    }).trim();
    if (resolved) {
      return resolved.split(/\r?\n/)[0];
    }
  } catch {
    // não encontrado no PATH
  }
  return null;
}

export function probeAgyCapabilities(agyBin = resolveAgyBinary()) {
  if (cachedProbe && cachedProbe.agyBin === agyBin) {
    return cachedProbe;
  }
  if (!agyBin) {
    const result = {
      installed: false,
      agyBin: null,
      version: null,
      capabilities: detectAgyCapabilities(''),
    };
    cachedProbe = result;
    return result;
  }

  const versionRun = spawnSync(agyBin, ['--version'], {
    encoding: 'utf8',
    timeout: 10_000,
  });
  const helpRun = spawnSync(agyBin, ['--help'], {
    encoding: 'utf8',
    timeout: 10_000,
  });

  const helpText = `${helpRun.stdout ?? ''}\n${helpRun.stderr ?? ''}`;
  const versionText = `${versionRun.stdout ?? ''}\n${versionRun.stderr ?? ''}`.trim();

  const result = {
    installed: true,
    agyBin,
    version: versionRun.status === 0 ? versionText : null,
    capabilities: detectAgyCapabilities(helpText),
  };
  cachedProbe = result;
  return result;
}

export function runAgyQuota(agyBin = resolveAgyBinary()) {
  if (!agyBin) {
    return {
      missingBinary: true,
      exitCode: 3,
      stdout: '',
      stderr: AGY_INSTALL_HINT,
      commandUsed: null,
    };
  }

  const probe = probeAgyCapabilities(agyBin);
  const attempts = [];

  if (probe.capabilities.hasUsageSubcommand) {
    attempts.push(['usage', '--json']);
    if (probe.capabilities.hasOutputFormatFlag) {
      attempts.push(['usage', '--output-format', 'json']);
    }
    attempts.push(['usage']);
  } else {
    attempts.push(['usage', '--json']);
    attempts.push(['usage']);
  }

  const printFlag = probe.capabilities.printFlag ?? '-p';
  if (probe.capabilities.hasOutputFormatFlag) {
    attempts.push([printFlag, '/usage', '--output-format', 'json']);
  }
  attempts.push([printFlag, '/usage']);

  let lastResult = null;
  for (const args of attempts) {
    const run = spawnSync(agyBin, args, {
      encoding: 'utf8',
      timeout: 30_000,
      env: process.env,
    });
    lastResult = {
      missingBinary: Boolean(run.error && run.error.code === 'ENOENT'),
      exitCode: run.status ?? 1,
      stdout: run.stdout ?? '',
      stderr: run.stderr ?? (run.error ? run.error.message : ''),
      commandUsed: `${agyBin} ${args.join(' ')}`,
    };
    if (lastResult.missingBinary) {
      return {
        ...lastResult,
        exitCode: 3,
        stderr: AGY_INSTALL_HINT,
      };
    }
    if (lastResult.exitCode === 0 && lastResult.stdout.trim().length > 0) {
      return lastResult;
    }
  }

  return (
    lastResult ?? {
      missingBinary: false,
      exitCode: 3,
      stdout: '',
      stderr: 'Não foi possível consultar cota do agy.',
      commandUsed: null,
    }
  );
}

const MAX_PROMPT_BYTES = 96_000;

function truncatePromptUtf8(prompt, maxBytes = MAX_PROMPT_BYTES) {
  const text = String(prompt ?? '');
  const buf = Buffer.from(text, 'utf8');
  if (buf.length <= maxBytes) {
    return text;
  }
  const marker = '\n\n[prompt truncado por segurança para evitar limite de argumento do SO (MAX_ARG_STRLEN)]';
  const targetBytes = Math.max(1024, maxBytes - Buffer.byteLength(marker, 'utf8'));
  let end = targetBytes;
  // evita cortar caractere UTF-8 multi-byte no meio
  while (end > 0 && (buf[end] & 0xc0) === 0x80) {
    end -= 1;
  }
  return `${buf.subarray(0, end).toString('utf8')}${marker}`;
}

export function runAgyPrompt({
  prompt,
  cwd,
  mode = 'readonly',
  model = null,
  effort = null,
  outputFormat = null,
  jsonSchema = null,
  timeoutMs = 15 * 60 * 1000,
}) {
  const agyBin = resolveAgyBinary();
  if (!agyBin) {
    return {
      ok: false,
      missingBinary: true,
      isQuotaError: false,
      exitCode: 3,
      stdout: '',
      stderr: AGY_INSTALL_HINT,
      commandUsed: null,
    };
  }

  const probe = probeAgyCapabilities(agyBin);
  const caps = probe.capabilities;
  const args = [];
  const logArgs = [];

  if (caps.hasSandboxFlag) {
    args.push('--sandbox');
    logArgs.push('--sandbox');
  }
  if (caps.hasModeFlag) {
    const agyMode = mode === 'builder' ? 'auto' : 'plan';
    args.push('--mode', agyMode);
    logArgs.push('--mode', agyMode);
  }
  const effectiveModel = model || (mode === 'builder' ? process.env.AUTO_BUILDER_MODEL : process.env.AUTO_REVIEWER_MODEL);
  if (effectiveModel && caps.hasModelFlag) {
    args.push('--model', effectiveModel);
    logArgs.push('--model', effectiveModel);
  }
  const effectiveEffort = effort || process.env.AUTO_AGY_EFFORT;
  if (effectiveEffort && caps.hasEffortFlag) {
    args.push('--effort', effectiveEffort);
    logArgs.push('--effort', effectiveEffort);
  }
  if (jsonSchema && caps.hasJsonSchemaFlag && caps.hasOutputFormatFlag) {
    const format = outputFormat || 'json';
    const schemaString = typeof jsonSchema === 'string' ? jsonSchema : JSON.stringify(jsonSchema);
    args.push('--output-format', format, '--json-schema', schemaString);
    logArgs.push('--output-format', format, '--json-schema', '<schema>');
  } else if (outputFormat && caps.hasOutputFormatFlag) {
    args.push('--output-format', outputFormat);
    logArgs.push('--output-format', outputFormat);
  }

  const printFlag = caps.printFlag ?? '-p';
  const safePrompt = truncatePromptUtf8(prompt, MAX_PROMPT_BYTES);
  args.push(printFlag, safePrompt);
  logArgs.push(printFlag, '<prompt>');

  const run = spawnSync(agyBin, args, {
    cwd,
    encoding: 'utf8',
    timeout: timeoutMs,
    maxBuffer: 10 * 1024 * 1024,
    env: process.env,
  });

  const stdout = run.stdout ?? '';
  const stderr = run.stderr ?? (run.error ? run.error.message : '');
  const exitCode = run.status ?? (run.error ? 1 : 0);
  const ok = exitCode === 0 && !run.error;

  return {
    ok,
    missingBinary: Boolean(run.error && run.error.code === 'ENOENT'),
    isQuotaError: detectAgyQuotaError({ ok, exitCode, stdout, stderr }),
    exitCode,
    stdout,
    stderr,
    commandUsed: `${agyBin} ${logArgs.join(' ')}`,
    provider: 'agy',
  };
}

export function resolveClaudeBinary() {
  const candidates = [
    process.env.CLAUDE_BIN,
    path.join(os.homedir(), '.local', 'bin', 'claude'),
  ].filter(Boolean);

  for (const candidate of candidates) {
    if (fs.existsSync(candidate)) {
      return candidate;
    }
  }

  try {
    const resolved = execFileSync('which', ['claude'], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    }).trim();
    if (resolved) {
      return resolved.split(/\r?\n/)[0];
    }
  } catch {
    // não encontrado no PATH
  }
  return null;
}

export function isClaudeSwapEnabled() {
  const raw = String(process.env.AUTO_CLAUDE_SWAP_ENABLED ?? '').trim();
  return /^(1|true|yes|on)$/i.test(raw) && Boolean(resolveClaudeBinary());
}

export function runClaudePrompt({
  prompt,
  cwd,
  mode = 'builder',
  model = null,
  effort = null,
  outputFormat = null,
  jsonSchema = null,
  timeoutMs = 15 * 60 * 1000,
}) {
  const claudeBin = resolveClaudeBinary();
  if (!claudeBin) {
    return {
      ok: false,
      missingBinary: true,
      isQuotaError: false,
      exitCode: 3,
      stdout: '',
      stderr: 'CLI `claude` não encontrada neste host.',
      commandUsed: null,
      provider: 'claude',
    };
  }

  const args = ['-p', '--no-session-persistence'];
  const logArgs = ['-p', '--no-session-persistence'];

  const effectiveModel = model || process.env.AUTO_CLAUDE_BUILDER_MODEL || 'sonnet';
  if (effectiveModel) {
    args.push('--model', effectiveModel);
    logArgs.push('--model', effectiveModel);
  }
  const effectiveEffort = effort || process.env.AUTO_CLAUDE_BUILDER_EFFORT || 'medium';
  if (effectiveEffort) {
    args.push('--effort', effectiveEffort);
    logArgs.push('--effort', effectiveEffort);
  }

  if (mode === 'builder') {
    const disallowed =
      'Bash(git commit*) Bash(git push*) Bash(git pull*) Bash(git reset*) Bash(git checkout*)';
    args.push('--permission-mode', 'auto', '--disallowedTools', disallowed);
    logArgs.push('--permission-mode', 'auto', '--disallowedTools', '<git-guards>');
  } else if (mode === 'scout') {
    args.push('--permission-mode', 'auto', '--tools', 'WebSearch,WebFetch');
    logArgs.push('--permission-mode', 'auto', '--tools', 'WebSearch,WebFetch');
  } else {
    args.push('--tools', '');
    logArgs.push('--tools', '""');
  }

  if (jsonSchema) {
    const format = outputFormat || 'json';
    const schemaString = typeof jsonSchema === 'string' ? jsonSchema : JSON.stringify(jsonSchema);
    args.push('--output-format', format, '--json-schema', schemaString);
    logArgs.push('--output-format', format, '--json-schema', '<schema>');
  } else if (outputFormat) {
    args.push('--output-format', outputFormat);
    logArgs.push('--output-format', outputFormat);
  }

  const run = spawnSync(claudeBin, args, {
    cwd,
    input: String(prompt ?? ''),
    encoding: 'utf8',
    timeout: timeoutMs,
    maxBuffer: 10 * 1024 * 1024,
    env: process.env,
  });

  const stdout = run.stdout ?? '';
  const stderr = run.stderr ?? (run.error ? run.error.message : '');
  const exitCode = run.status ?? (run.error ? 1 : 0);
  const ok = exitCode === 0 && !run.error;

  return {
    ok,
    missingBinary: Boolean(run.error && run.error.code === 'ENOENT'),
    isQuotaError: detectAgyQuotaError({ ok, exitCode, stdout, stderr }),
    exitCode,
    stdout,
    stderr,
    commandUsed: `${claudeBin} ${logArgs.join(' ')}`,
    provider: 'claude',
  };
}

export function runAgentPrompt({ provider = 'agy', ...rest }) {
  if (provider === 'claude') {
    return runClaudePrompt(rest);
  }
  return runAgyPrompt(rest);
}

/**
 * Lock exclusivo entre processos usando criação atômica de arquivo (wx) com detecção de lock obsoleto.
 */
export async function withFileLock(lockPath, fn, { timeoutMs = 15_000, staleMs = 60_000 } = {}) {
  const startedAt = Date.now();
  let fd = null;

  while (fd === null) {
    try {
      fd = fs.openSync(lockPath, 'wx');
      fs.writeFileSync(fd, `${process.pid}\n${new Date().toISOString()}\n`);
    } catch (err) {
      if (err && err.code === 'EEXIST') {
        try {
          const stat = fs.statSync(lockPath);
          if (Date.now() - stat.mtimeMs > staleMs) {
            fs.unlinkSync(lockPath);
            continue;
          }
        } catch {
          continue;
        }
        if (Date.now() - startedAt > timeoutMs) {
          throw new Error(`Timeout aguardando lock: ${lockPath}`);
        }
        await new Promise((resolve) => setTimeout(resolve, 150));
      } else {
        throw err;
      }
    }
  }

  try {
    return await fn();
  } finally {
    try {
      fs.closeSync(fd);
    } catch {
      // ignora erro ao fechar fd
    }
    try {
      fs.unlinkSync(lockPath);
    } catch {
      // ignora se já foi removido
    }
  }
}
