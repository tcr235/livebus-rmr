#!/usr/bin/env node
import { pathToFileURL } from 'node:url';
import { chunkTelegramMessage, formatTelegramHtml } from './auto-lib.js';
import { isPlaceholderValue, loadAutoEnv } from './agy-client.mjs';

loadAutoEnv();

export function isTelegramConfigured() {
  const token = process.env.TELEGRAM_BOT_TOKEN;
  const chatId = process.env.TELEGRAM_ALLOWED_USER_ID;
  return !isPlaceholderValue(token) && !isPlaceholderValue(chatId);
}

/**
 * Envia mensagem para o usuário autorizado no Telegram usando fetch nativo (Node v22).
 * Não quebra o fluxo em caso de falha de rede/token, mas registra status HTTP/erro em stderr.
 */
export async function sendTelegram(text, options = {}) {
  const token = options.token ?? process.env.TELEGRAM_BOT_TOKEN;
  const chatId = options.chatId ?? process.env.TELEGRAM_ALLOWED_USER_ID;

  if (isPlaceholderValue(token) || isPlaceholderValue(chatId)) {
    return { ok: false, skipped: true, reason: 'telegram_not_configured' };
  }

  const chunks = chunkTelegramMessage(String(text ?? ''), 3400);
  if (chunks.length === 0) {
    return { ok: false, skipped: true, reason: 'empty_message' };
  }

  const parseMode = options.parseMode === undefined ? 'HTML' : options.parseMode;
  const endpoint = `https://api.telegram.org/bot${token}/sendMessage`;
  let sentCount = 0;

  for (const chunk of chunks) {
    let lastError = null;
    let delivered = false;
    let useHtml = parseMode === 'HTML';

    for (let attempt = 1; attempt <= 2; attempt += 1) {
      try {
        const payload = {
          chat_id: chatId,
          text: useHtml ? formatTelegramHtml(chunk) : chunk,
          disable_web_page_preview: true,
        };
        if (useHtml) {
          payload.parse_mode = 'HTML';
        }
        const response = await fetch(endpoint, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify(payload),
          signal: AbortSignal.timeout(15_000),
        });
        if (response.ok) {
          delivered = true;
          sentCount += 1;
          break;
        }
        let bodySnippet = '';
        try {
          bodySnippet = (await response.text()).replace(/\s+/g, ' ').trim().slice(0, 300);
        } catch {
          // ignora erro ao ler body
        }
        lastError = { status: response.status, detail: bodySnippet || 'empty_body' };
        if (response.status === 400 && useHtml && attempt === 1) {
          console.error(
            `[notify] Telegram HTTP 400 com HTML; reenviando em texto puro: ${lastError.detail}`
          );
          useHtml = false;
          continue;
        }
        console.error(
          `[notify] Telegram HTTP ${response.status} (tentativa ${attempt}/2): ${lastError.detail}`
        );
        if (response.status < 500 || attempt === 2) {
          return { ok: false, skipped: false, sentCount, status: response.status, detail: lastError.detail };
        }
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        lastError = { reason: 'network_error', detail: message };
        console.error(`[notify] Telegram network error (tentativa ${attempt}/2): ${message}`);
        if (attempt === 2) {
          return { ok: false, skipped: false, sentCount, reason: 'network_error', detail: message };
        }
      }
      await new Promise((resolve) => setTimeout(resolve, 1500));
    }

    if (!delivered) {
      return { ok: false, skipped: false, sentCount, ...lastError };
    }
  }

  return { ok: true, skipped: false, sentCount };
}

async function runCli() {
  const args = process.argv.slice(2);
  let text = args.join(' ').trim();
  if (!text && !process.stdin.isTTY) {
    const buffers = [];
    for await (const chunk of process.stdin) {
      buffers.push(chunk);
    }
    text = Buffer.concat(buffers).toString('utf8').trim();
  }
  if (!text) {
    console.error('Uso: notify.mjs "<mensagem>"');
    process.exit(1);
  }
  const result = await sendTelegram(text);
  if (!result.ok && !result.skipped) {
    console.error(
      `[notify] Falha ao enviar mensagem (status=${result.status ?? result.reason}): ${result.detail ?? ''}`
    );
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  runCli();
}
