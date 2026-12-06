export interface ParsedAddressQuery {
  raw: string;
  trimmed: string;
  street: string;
  houseNumber: string | null;
  neighborhood: string | null;
  city: string | null;
  normalizedFullQuery: string;
  streetOnlyQuery: string;
}

const KNOWN_RMR_CITIES = [
  'recife',
  'olinda',
  'jaboatão dos guararapes',
  'jaboatao dos guararapes',
  'jaboatão',
  'jaboatao',
  'paulista',
  'camaragibe',
  'abreu e lima',
  'igarassu',
  'cabo de santo agostinho',
  'cabo',
  'itamaracá',
  'itamaraca',
  'itapissuma',
  'moreno',
  'são lourenço da mata',
  'sao lourenco da mata',
] as const;

const NON_STREET_NUMBER_PREFIX_RE = /^(?:ti|brt|esta[cç][aã]o|terminal|linha|br|pe)\b/i;

export function expandStreetAbbreviations(street: string): string {
  return street
    .replace(/^\s*R\.?(?=\s)/i, 'Rua')
    .replace(/^\s*Av\.?(?=\s)/i, 'Avenida')
    .replace(/^\s*Estr\.?(?=\s)/i, 'Estrada')
    .replace(/^\s*Tv\.?(?=\s)/i, 'Travessa')
    .replace(/^\s*P[cç]\.?(?=\s)/i, 'Praça')
    .replace(/^\s*Al\.?(?=\s)/i, 'Alameda')
    .replace(/\s+/g, ' ')
    .trim();
}

function normalizeText(value: string): string {
  return value.replace(/\s+/g, ' ').trim();
}

function extractTrailingCity(text: string): { rest: string; city: string | null } {
  let working = text.replace(/,\s*(?:PE|Pernambuco)\s*$/i, '').trim();
  const sepMatch = /^(.+?)[,\-–]\s*([^,\-–]+)$/.exec(working);
  if (sepMatch) {
    const candidateCity = sepMatch[2]!.trim();
    const lowered = candidateCity.toLowerCase();
    if (KNOWN_RMR_CITIES.some((c) => lowered === c || lowered.startsWith(`${c} `))) {
      working = sepMatch[1]!.trim();
      return { rest: working, city: candidateCity };
    }
  }
  return { rest: working, city: null };
}

function extractTrailingNeighborhood(text: string): {
  rest: string;
  neighborhood: string | null;
} {
  // Padrão explícito com travessão/hífen: "Rua X, 822 - Bairro Novo"
  const dashMatch = /^(.+?)\s+[-–]\s+([^,\-–]+)$/.exec(text);
  if (dashMatch) {
    const left = dashMatch[1]!.trim();
    const right = dashMatch[2]!.trim();
    if (left.length > 0 && right.length >= 2 && !/^\d+[a-zA-Z]?$/.test(right)) {
      return { rest: left, neighborhood: right };
    }
  }

  // Padrão com duas vírgulas: "Rua X, 822, Bairro Novo"
  const parts = text.split(',').map((p) => p.trim()).filter(Boolean);
  if (parts.length >= 3) {
    const last = parts[parts.length - 1]!;
    if (!/^(?:n[°ºo.]?\s*)?\d+/i.test(last)) {
      return {
        rest: parts.slice(0, -1).join(', '),
        neighborhood: last,
      };
    }
  }

  return { rest: text, neighborhood: null };
}

function extractStreetAndNumber(text: string): {
  street: string;
  houseNumber: string | null;
} {
  const cleaned = normalizeText(text);
  if (!cleaned) {
    return { street: '', houseNumber: null };
  }

  // 1. Formato com vírgula antes do número: "Rua Pereira Simões, 822", "Av. Caxangá, nº 1200"
  const commaNumberMatch = /^(.+?),\s*(?:n[°ºo.]?|n[uú]mero|num\.?)?\s*(\d{1,5}(?:\s*[-]?\s*[a-zA-Z])?)\s*$/i.exec(
    cleaned
  );
  if (commaNumberMatch) {
    const street = normalizeText(commaNumberMatch[1]!);
    const houseNumber = commaNumberMatch[2]!.replace(/\s+/g, '');
    if (/[a-zA-ZÀ-ÿ]/.test(street)) {
      return { street, houseNumber };
    }
  }

  // 2. Formato explícito sem vírgula: "Av. Caxangá nº 1200", "R. do Espinheiro n 45"
  const explicitPrefixMatch = /^(.+?)\s+(?:n[°º.]|n\.|n|n[uú]mero|num\.?)\s*(\d{1,5}(?:\s*[-]?\s*[a-zA-Z])?)\s*$/i.exec(
    cleaned
  );
  if (explicitPrefixMatch) {
    const street = normalizeText(explicitPrefixMatch[1]!.replace(/,\s*$/, ''));
    const houseNumber = explicitPrefixMatch[2]!.replace(/\s+/g, '');
    if (/[a-zA-ZÀ-ÿ]/.test(street)) {
      return { street, houseNumber };
    }
  }

  // 3. Número solto no fim: "Rua Pereira Simões 822" (evita códigos como "2920", "Linha 2920", "PE 15", "BR 101")
  const trailingNumberMatch = /^(.+?)\s+(\d{1,5}(?:-[a-zA-Z]|[a-zA-Z])?)$/.exec(cleaned);
  if (trailingNumberMatch) {
    const candidateStreet = normalizeText(trailingNumberMatch[1]!);
    const candidateNum = trailingNumberMatch[2]!;
    const hasLetter = /[a-zA-ZÀ-ÿ]{2,}/.test(candidateStreet);
    const words = candidateStreet.split(/\s+/).filter(Boolean);
    const looksLikeTransitCode =
      NON_STREET_NUMBER_PREFIX_RE.test(candidateStreet) ||
      (words.length <= 1 && /^\d+$/.test(candidateNum));
    const hasStreetCue =
      /^(?:r\.?|rua|av\.?|avenida|estr\.?|estrada|tv\.?|travessa|p[cç]\.?|pra[cç]a|al\.?|alameda|rod\.?|rodovia|largo|cais)\b/i.test(
        candidateStreet
      ) || words.length >= 2;

    if (hasLetter && hasStreetCue && !looksLikeTransitCode) {
      return { street: candidateStreet, houseNumber: candidateNum };
    }
  }

  return { street: cleaned, houseNumber: null };
}

/**
 * Faz o parse de consultas de endereço da RMR suportando número predial,
 * bairro e cidade opcionais sem confundir números de linhas/rodovias.
 */
export function parseAddressQuery(raw: string): ParsedAddressQuery {
  const trimmed = normalizeText(raw);
  if (!trimmed) {
    return {
      raw,
      trimmed: '',
      street: '',
      houseNumber: null,
      neighborhood: null,
      city: null,
      normalizedFullQuery: '',
      streetOnlyQuery: '',
    };
  }

  const { rest: withoutCity, city } = extractTrailingCity(trimmed);
  const { rest: withoutNeighborhood, neighborhood } = extractTrailingNeighborhood(withoutCity);
  const { street, houseNumber } = extractStreetAndNumber(withoutNeighborhood);

  const expandedStreet = expandStreetAbbreviations(street || withoutNeighborhood || trimmed);
  const fullParts = [
    houseNumber ? `${expandedStreet}, ${houseNumber}` : expandedStreet,
    neighborhood,
    city,
  ].filter((part): part is string => Boolean(part && part.length > 0));

  const streetOnlyParts = [expandedStreet, neighborhood, city].filter(
    (part): part is string => Boolean(part && part.length > 0)
  );

  return {
    raw,
    trimmed,
    street: street || trimmed,
    houseNumber,
    neighborhood,
    city,
    normalizedFullQuery: fullParts.join(', '),
    streetOnlyQuery: streetOnlyParts.join(', '),
  };
}
