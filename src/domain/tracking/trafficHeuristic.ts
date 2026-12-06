import { getRecifeDateTimeParts } from '@/domain/gtfs/time';
import type { TrafficFactor } from '@/domain/models/transit';

import type { TrafficFactorProvider, TrafficQueryContext } from './types';

function toSeconds(hour: number, minute: number): number {
  return hour * 3600 + minute * 60;
}

export class RecifeTrafficHeuristicProvider implements TrafficFactorProvider {
  async getTrafficFactor(context: TrafficQueryContext): Promise<TrafficFactor> {
    const parts = getRecifeDateTimeParts(context.now);
    const sec = parts.secondsSinceMidnight;
    const isWeekend = parts.dayOfWeek === 'saturday' || parts.dayOfWeek === 'sunday';

    if (parts.dayOfWeek === 'sunday') {
      return {
        level: 'fluid',
        factor: 1.0,
        delaySeconds: 0,
        source: 'heuristic',
        label: 'Trânsito fluido',
      };
    }

    if (isWeekend) {
      if (sec >= toSeconds(8, 0) && sec < toSeconds(13, 0)) {
        return {
          level: 'moderate',
          factor: 1.15,
          delaySeconds: 120,
          source: 'heuristic',
          label: 'Trânsito moderado',
        };
      }
      return {
        level: 'fluid',
        factor: 1.0,
        delaySeconds: 0,
        source: 'heuristic',
        label: 'Trânsito fluido',
      };
    }

    // Dias úteis na Região Metropolitana do Recife (America/Recife)
    // Pico da manhã: 06:30–09:00
    if (sec >= toSeconds(6, 30) && sec < toSeconds(9, 0)) {
      return {
        level: 'intense',
        factor: 1.35,
        delaySeconds: 300,
        source: 'heuristic',
        label: 'Trânsito intenso',
      };
    }

    // Pico do almoço: 11:30–13:30
    if (sec >= toSeconds(11, 30) && sec < toSeconds(13, 30)) {
      return {
        level: 'moderate',
        factor: 1.18,
        delaySeconds: 150,
        source: 'heuristic',
        label: 'Trânsito moderado',
      };
    }

    // Pico da tarde/noite: 16:30–19:30
    if (sec >= toSeconds(16, 30) && sec < toSeconds(19, 30)) {
      return {
        level: 'intense',
        factor: 1.4,
        delaySeconds: 360,
        source: 'heuristic',
        label: 'Trânsito intenso',
      };
    }

    // Horários intermediários comerciais: 05:30–21:00
    if (sec >= toSeconds(5, 30) && sec < toSeconds(21, 0)) {
      return {
        level: 'moderate',
        factor: 1.1,
        delaySeconds: 90,
        source: 'heuristic',
        label: 'Trânsito moderado',
      };
    }

    return {
      level: 'fluid',
      factor: 1.0,
      delaySeconds: 0,
      source: 'heuristic',
      label: 'Trânsito fluido',
    };
  }
}
