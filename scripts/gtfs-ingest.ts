import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { RMR_BBOX } from '../src/data/db/schema';
import { ingestGtfsZipToSqlite } from './gtfs-ingest-lib';

const GRANDE_RECIFE_GTFS_PAGE = 'https://www.granderecife.pe.gov.br/transporte/gtfs/';

interface CliOptions {
  input?: string;
  output: string;
}

function parseCliArgs(argv: string[]): CliOptions {
  const options: CliOptions = {
    output: path.resolve(process.cwd(), 'assets/db/rmr-transit.db'),
  };

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--input' && argv[i + 1]) {
      options.input = path.resolve(process.cwd(), argv[i + 1]!);
      i += 1;
    } else if (arg === '--output' && argv[i + 1]) {
      options.output = path.resolve(process.cwd(), argv[i + 1]!);
      i += 1;
    }
  }

  return options;
}

async function fetchWithTimeout(url: string, timeoutMs = 15000): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

async function downloadGrandeRecifeGtfs(destZipPath: string): Promise<void> {
  console.log(`Consultando portal do Grande Recife: ${GRANDE_RECIFE_GTFS_PAGE}`);
  const initialRes = await fetchWithTimeout(GRANDE_RECIFE_GTFS_PAGE);
  if (!initialRes.ok) {
    throw new Error(`HTTP ${initialRes.status} ao acessar ${GRANDE_RECIFE_GTFS_PAGE}`);
  }

  const contentType = initialRes.headers.get('content-type') ?? '';
  let zipBuffer: Buffer | null = null;

  if (contentType.includes('zip') || contentType.includes('octet-stream')) {
    zipBuffer = Buffer.from(await initialRes.arrayBuffer());
  } else {
    const html = await initialRes.text();
    const match = html.match(/href=["']([^"']+\.zip(?:\?[^"']*)?)["']/i);
    if (!match?.[1]) {
      throw new Error(
        'Não foi encontrado link direto para arquivo .zip na página do Grande Recife.'
      );
    }
    const zipUrl = new URL(match[1], GRANDE_RECIFE_GTFS_PAGE).toString();
    console.log(`Baixando feed GTFS de: ${zipUrl}`);
    const zipRes = await fetchWithTimeout(zipUrl, 30000);
    if (!zipRes.ok) {
      throw new Error(`HTTP ${zipRes.status} ao baixar ${zipUrl}`);
    }
    zipBuffer = Buffer.from(await zipRes.arrayBuffer());
  }

  fs.writeFileSync(destZipPath, zipBuffer);
}

async function main(): Promise<void> {
  const args = parseCliArgs(process.argv.slice(2));
  let zipPath = args.input;
  let tempZipPath: string | null = null;

  try {
    if (!zipPath) {
      tempZipPath = path.join(os.tmpdir(), `grande-recife-gtfs-${Date.now()}.zip`);
      await downloadGrandeRecifeGtfs(tempZipPath);
      zipPath = tempZipPath;
    }

    const summary = ingestGtfsZipToSqlite(zipPath, args.output, RMR_BBOX, 'grande-recife-gtfs');
    console.log('Ingestão GTFS concluída com sucesso:', summary);
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    console.error(`Falha na ingestão GTFS: ${message}`);
    console.error(
      'Dica: use `pnpm gtfs:update -- --input /caminho/gtfs.zip` ou `pnpm gtfs:seed` para banco dev realista.'
    );
    process.exitCode = 1;
  } finally {
    if (tempZipPath && fs.existsSync(tempZipPath)) {
      fs.unlinkSync(tempZipPath);
    }
  }
}

void main();
