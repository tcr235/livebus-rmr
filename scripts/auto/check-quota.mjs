#!/usr/bin/env node
import { pathToFileURL } from 'node:url';
import { evaluateQuota, parseQuotaOutput } from './auto-lib.js';
import { AGY_INSTALL_HINT, loadAutoEnv, probeAgyCapabilities, runAgyQuota } from './agy-client.mjs';

export { evaluateQuota, parseQuotaOutput };

loadAutoEnv();

function toNumberOrDefault(value, fallback) {
  const num = Number(value);
  return Number.isFinite(num) ? num : fallback;
}

/**
 * Consulta e avalia a cota atual via `agy`.
 * Exit codes:
 *   0 = cota suficiente
 *   2 = abaixo da reserva mínima (sessão ou semanal)
 *   3 = CLI `agy` ausente ou falha de execução/autenticação
 *   1 = erro de parsing do payload
 */
export function checkQuota(options = {}) {
  const minSessionPct = toNumberOrDefault(
    options.minSessionPct ?? process.env.AUTO_MIN_SESSION_PCT,
    15
  );
  const minWeeklyPct = toNumberOrDefault(
    options.minWeeklyPct ?? process.env.AUTO_MIN_WEEKLY_PCT,
    20
  );

  const probe = probeAgyCapabilities();
  const quotaRun = runAgyQuota(probe.agyBin);

  if (quotaRun.missingBinary) {
    return {
      ok: false,
      status: 'missing_cli',
      exitCode: 3,
      reason: AGY_INSTALL_HINT,
      sessionPct: null,
      weeklyPct: null,
      raw: quotaRun,
      probe,
    };
  }

  if (quotaRun.exitCode !== 0 && !quotaRun.stdout.trim()) {
    return {
      ok: false,
      status: 'error',
      exitCode: 3,
      reason: `Falha ao executar "${quotaRun.commandUsed ?? 'agy usage'}" (exit ${quotaRun.exitCode}): ${quotaRun.stderr.trim() || 'sem saída'}`,
      sessionPct: null,
      weeklyPct: null,
      raw: quotaRun,
      probe,
    };
  }

  const parsed = parseQuotaOutput(quotaRun.stdout);
  const evaluation = evaluateQuota(parsed, { minSessionPct, minWeeklyPct });

  return {
    ...evaluation,
    parsed,
    raw: quotaRun,
    probe,
  };
}

function runCli() {
  const args = process.argv.slice(2);
  const dump = args.includes('--dump');
  const asJson = args.includes('--json');

  const result = checkQuota({ dump });

  if (dump) {
    console.log('=== AGY PROBE ===');
    console.log(
      JSON.stringify(
        {
          installed: result.probe.installed,
          agyBin: result.probe.agyBin,
          version: result.probe.version,
          capabilities: result.probe.capabilities,
          commandUsed: result.raw.commandUsed,
          exitCode: result.raw.exitCode,
        },
        null,
        2
      )
    );
    console.log('=== RAW STDOUT ===');
    console.log(result.raw.stdout || '(vazio)');
    if (result.raw.stderr) {
      console.log('=== RAW STDERR ===');
      console.log(result.raw.stderr);
    }
  }

  if (asJson) {
    console.log(
      JSON.stringify(
        {
          ok: result.ok,
          status: result.status,
          exitCode: result.exitCode,
          reason: result.reason,
          sessionPct: result.sessionPct,
          weeklyPct: result.weeklyPct,
          format: result.parsed?.format ?? null,
          buckets: result.parsed?.buckets ?? [],
        },
        null,
        2
      )
    );
  } else if (result.ok) {
    console.log(`[quota] OK — ${result.reason}`);
  } else {
    console.error(`[quota] ${result.status.toUpperCase()} (exit ${result.exitCode}) — ${result.reason}`);
  }

  process.exit(result.exitCode);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  runCli();
}
