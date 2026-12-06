export type DirectionTag = 'Ida' | 'Volta';

export function cleanStopNameForDirection(stopName: string): string {
  const cleaned = stopName
    .trim()
    .replace(/\s*-\s*(Embarque|Desembarque)\s*\d*(?:\s*-\s*\d+)?$/i, '')
    .replace(/\s*-\s*\d{4,}$/, '')
    .trim();
  return cleaned.length > 0 ? cleaned : stopName.trim();
}

export interface DirectionMetadataInput {
  directionId: number;
  tripHeadsign: string;
  originStopName: string;
  destinationStopName: string;
  otherDirectionHeadsign?: string | null;
}

export interface DirectionMetadataResult {
  directionTag: DirectionTag;
  originName: string;
  destinationName: string;
  directionLabel: string;
  effectiveHeadsign: string;
}

export function formatDirectionMetadata(
  input: DirectionMetadataInput
): DirectionMetadataResult {
  const directionTag: DirectionTag = input.directionId === 1 ? 'Volta' : 'Ida';
  const originName = cleanStopNameForDirection(input.originStopName);
  const destinationName = cleanStopNameForDirection(input.destinationStopName);

  const rawHeadsign = input.tripHeadsign.trim();
  const otherHeadsign = input.otherDirectionHeadsign?.trim() ?? '';
  const isGenericPrincipal = rawHeadsign.toLowerCase() === 'principal';
  const isSameAsOther =
    otherHeadsign.length > 0 && rawHeadsign.toLowerCase() === otherHeadsign.toLowerCase();

  const effectiveHeadsign =
    rawHeadsign.length > 0 && !isGenericPrincipal && !isSameAsOther
      ? rawHeadsign
      : destinationName;

  const directionLabel =
    originName !== destinationName
      ? `${originName} → ${destinationName}`
      : `${effectiveHeadsign} (Circular)`;

  return {
    directionTag,
    originName,
    destinationName,
    directionLabel,
    effectiveHeadsign,
  };
}
