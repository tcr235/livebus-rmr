#!/usr/bin/env node
import { pathToFileURL } from 'node:url';
import { chunkTelegramMessage } from './auto-lib.js';
import { isPlaceholderValue, loadAutoEnv } from './agy-client.mjs';

loadAutoEnv();

export function isTelegramConfigured() {
  const token = process.env.TELEGRAM_BOT_TOKEN;
  const chatId = process.env.TELEGRAM_ALLOWED_USER_ID;
  return !isPlaceholderValue(token) && !isPlaceholderValue(chatId);
}

/**
 * Envia mensagem para o usuário autorizado no Telegram usando fetch nativo (Node v22).
 * Falha silenciosamente se offline ou sem token configurado.
 */
export async function sendTelegram(text, options = {}) {
  const token = options.token ?? process.env.TELEGRAM_BOT_TOKEN;
  const chatId = options.chatId ?? process.env.TELEGRAM_ALLOWED_USER_ID;

  if (isPlaceholderValue(token) || isPlaceholderValue(chatId)) {
    return { ok: false, skipped: true, reason: 'telegram_not_configured' };
  }

  const chunks = chunkTelegramMessage(String(text ?? ''), 3800);
  if (chunks.length === 0) {
    return { ok: false, skipped: true, reason: 'empty_message' };
  }

  const endpoint = `https://api.telegram.org/bot${token}/sendMessage`;
  let sentCount = 0;

  for (const chunk of chunks) {
    try {
      const response = await fetch(endpoint, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          chat_id: chatId,
          text: chunk,
          disable_web_page_preview: true,
        }),
        signal: AbortSignal.timeout(10_000),
      });
      if (!response.ok) {
        return { ok: false, skipped: false, sentCount, status: response.status };
      }
      sentCount += 1;
    } catch {
      return { ok: false, skipped: false, sentCount, reason: 'network_error' };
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
    console.error(`[notify] Falha silenciosa ao enviar mensagem (${result.reason ?? result.status}).`);
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  runCli();
}
