import type { StopCategory } from '../models/transit';

const TI_REGEX = /\b(TI|Terminal Integrado)\b/i;
const BRT_REGEX = /(?:^|[^a-zA-Z0-9À-ÿ])(BRT|Esta[çc][ãa]o)(?:$|[^a-zA-Z0-9À-ÿ])/i;

export function classifyStopCategory(
  stopName: string,
  locationType?: number | null
): StopCategory {
  if (locationType === 1 || TI_REGEX.test(stopName)) {
    return 'ti';
  }
  if (BRT_REGEX.test(stopName)) {
    return 'brt';
  }
  return 'stop';
}
