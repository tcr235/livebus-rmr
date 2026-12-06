import fs from 'node:fs';
import path from 'node:path';

import { RMR_BBOX } from '../src/data/db/schema';
import { ingestGtfsZipToSqlite } from './gtfs-ingest-lib';

const GRANDE_RECIFE_GTFS_PAGE = 'https://www.granderecife.pe.gov.br/transporte/gtfs/';

interface CliOptions {
  input?: string;
  output: string;
  enrichSparseShapes: boolean;
}

function parseCliArgs(argv: string[]): CliOptions {
  const options: CliOptions = {
    output: path.resolve(process.cwd(), 'assets/db/rmr-transit.db'),
    enrichSparseShapes: true,
  };

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--input' && argv[i + 1]) {
      options.input = path.resolve(process.cwd(), argv[i + 1]!);
      i += 1;
    } else if (arg === '--output' && argv[i + 1]) {
      options.output = path.resolve(process.cwd(), argv[i + 1]!);
      i += 1;
    } else if (arg === '--no-osrm') {
      options.enrichSparseShapes = false;
    }
  }

  return options;
}

function findLocalRawGtfsZip(): string | null {
  const candidates = [
    path.resolve(process.cwd(), 'data/raw/gtfs-grande-recife.zip'),
    path.resolve(process.cwd(), 'data/raw/gtfs.zip'),
  ];
  for (const candidate of candidates) {
    if (fs.existsSync(candidate)) {
      return candidate;
    }
  }
  return null;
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

  fs.mkdirSync(path.dirname(destZipPath), { recursive: true });
  fs.writeFileSync(destZipPath, zipBuffer);
}

async function main(): Promise<void> {
  const args = parseCliArgs(process.argv.slice(2));
  let zipPath = args.input ?? findLocalRawGtfsZip() ?? undefined;

  try {
    if (!zipPath) {
      const downloadedPath = path.resolve(process.cwd(), 'data/raw/gtfs-grande-recife.zip');
      await downloadGrandeRecifeGtfs(downloadedPath);
      zipPath = downloadedPath;
    } else {
      console.log(`Ingerindo arquivo GTFS local: ${zipPath}`);
    }

    const summary = await ingestGtfsZipToSqlite(zipPath, args.output, {
      bbox: RMR_BBOX,
      sourceLabel: 'grande-recife-gtfs',
      enrichSparseShapes: args.enrichSparseShapes,
      compactTripIds: true,
    });
    console.log('Ingestão GTFS concluída com sucesso:', summary);
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    console.error(`Falha na ingestão GTFS: ${message}`);
    console.error(
      'Dica: salve o GTFS em data/raw/gtfs-grande-recife.zip ou use `pnpm gtfs:seed` para banco dev.'
    );
    process.exitCode = 1;
  }
}

void main();
