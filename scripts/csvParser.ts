export type CsvRow = Record<string, string>;

function splitCsvLine(line: string): string[] {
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
