import { cleanStopNameForDirection, formatDirectionMetadata } from '@/domain/gtfs/directionLabel';

describe('Direction Label Formatter (Ida & Volta)', () => {
  it('remove sufixos de plataforma e código GTFS do nome da parada', () => {
    expect(cleanStopNameForDirection('Ti Rio Doce - Embarque 07 - 160907')).toBe('Ti Rio Doce');
    expect(cleanStopNameForDirection('Ti Cdu - 080000')).toBe('Ti Cdu');
    expect(cleanStopNameForDirection('Estação BRT Derby')).toBe('Estação BRT Derby');
  });

  it('usa origem e destino reais quando trip_headsign é genérico ("Principal") ou duplicado', () => {
    const out = formatDirectionMetadata({
      directionId: 0,
      tripHeadsign: 'Principal',
      originStopName: 'Ti Rio Doce - Embarque 07 - 160907',
      destinationStopName: 'Ti Cdu - Embarque 03 - 080909',
      otherDirectionHeadsign: 'Principal',
    });
    expect(out.directionTag).toBe('Ida');
    expect(out.directionLabel).toBe('Ti Rio Doce → Ti Cdu');
    expect(out.effectiveHeadsign).toBe('Ti Cdu');

    const inbound = formatDirectionMetadata({
      directionId: 1,
      tripHeadsign: 'Principal',
      originStopName: 'Ti Cdu - Embarque 03 - 080909',
      destinationStopName: 'Ti Rio Doce - Embarque 07 - 160907',
      otherDirectionHeadsign: 'Principal',
    });
    expect(inbound.directionTag).toBe('Volta');
    expect(inbound.directionLabel).toBe('Ti Cdu → Ti Rio Doce');
    expect(inbound.effectiveHeadsign).toBe('Ti Rio Doce');
  });

  it('preserva trip_headsign informativo quando distinto entre os sentidos', () => {
    const res = formatDirectionMetadata({
      directionId: 1,
      tripHeadsign: 'TI Rio Doce',
      originStopName: 'TI CDU',
      destinationStopName: 'TI Rio Doce',
      otherDirectionHeadsign: 'TI CDU',
    });
    expect(res.directionTag).toBe('Volta');
    expect(res.effectiveHeadsign).toBe('TI Rio Doce');
    expect(res.directionLabel).toBe('TI CDU → TI Rio Doce');
  });
});
