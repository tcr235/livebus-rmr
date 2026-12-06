import fs from 'node:fs';
import readline from 'node:readline';

export type CsvRow = Record<string, string>;

export function splitCsvLine(line: string): string[] {
  if (!line.includes('"')) {
    return line.split(',').map((v) => v.trim());
  }

  const fields: string[] = [];
  let current = '';
  let inQuotes = false;

  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        current += '"';
        i += 1;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === ',' && !inQuotes) {
      fields.push(current.trim());
      current = '';
    } else {
      current += ch;
    }
  }
  fields.push(current.trim());
  return fields;
}

export function parseCsv(content: string): CsvRow[] {
  const cleaned = content.charCodeAt(0) === 0xfeff ? content.slice(1) : content;
  const lines = cleaned.split(/\r?\n/);
  const rows: CsvRow[] = [];

  let headers: string[] | null = null;

  for (const rawLine of lines) {
    if (!rawLine || rawLine.trim().length === 0) {
      continue;
    }

    const values = splitCsvLine(rawLine);
    if (!headers) {
      headers = values.map((h) => h.trim());
      continue;
    }

    const row: CsvRow = {};
    for (let i = 0; i < headers.length; i += 1) {
      const key = headers[i];
      if (key) {
        row[key] = values[i] ?? '';
      }
    }
    rows.push(row);
  }

  return rows;
}

export async function streamCsvFile(
  filePath: string,
  onRow: (row: CsvRow) => void | Promise<void>
): Promise<void> {
  if (!fs.existsSync(filePath)) {
    return;
  }

  const stream = fs.createReadStream(filePath, { encoding: 'utf8', highWaterMark: 256 * 1024 });
  const rl = readline.createInterface({
    input: stream,
    crlfDelay: Infinity,
  });

  let headers: string[] | null = null;

  try {
    for await (const rawLine of rl) {
      const line = !headers && rawLine.charCodeAt(0) === 0xfeff ? rawLine.slice(1) : rawLine;
      if (!line || line.trim().length === 0) {
        continue;
      }

      const values = splitCsvLine(line);
      if (!headers) {
        headers = values.map((h) => h.trim());
        continue;
      }

      const row: CsvRow = {};
      for (let i = 0; i < headers.length; i += 1) {
        const key = headers[i];
        if (key) {
          row[key] = values[i] ?? '';
        }
      }
      await onRow(row);
    }
  } finally {
    rl.close();
    stream.destroy();
  }
}

export async function streamCsvFast(
  filePath: string,
  onRow: (cols: string[], colIndex: Record<string, number>) => void
): Promise<void> {
  if (!fs.existsSync(filePath)) {
    return;
  }

  const stream = fs.createReadStream(filePath, { encoding: 'utf8', highWaterMark: 256 * 1024 });
  const rl = readline.createInterface({
    input: stream,
    crlfDelay: Infinity,
  });

  let colIndex: Record<string, number> | null = null;

  try {
    for await (const rawLine of rl) {
      const line = !colIndex && rawLine.charCodeAt(0) === 0xfeff ? rawLine.slice(1) : rawLine;
      if (!line || line.length === 0) {
        continue;
      }

      const values = splitCsvLine(line);
      if (!colIndex) {
        colIndex = {};
        for (let i = 0; i < values.length; i += 1) {
          const name = values[i]?.trim();
          if (name) {
            colIndex[name] = i;
          }
        }
        continue;
      }

      onRow(values, colIndex);
    }
  } finally {
    rl.close();
    stream.destroy();
  }
}
