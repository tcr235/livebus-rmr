---
name: gtfs-recife-pipeline
description: Use ao criar, atualizar ou depurar scripts de ingestão GTFS do Grande Recife, modelagem SQLite de transporte público, queries de próximas chegadas ou geração de dados seed de Recife e Olinda.
---

# GTFS Recife & SQLite Pipeline

## Regras de Ingestão
1. Converter `arrival_time` e `departure_time` (`HH:MM:SS`) para inteiros (`arrival_seconds`, `departure_seconds`), suportando horas >= 24 (viagens da madrugada ligadas ao serviço do dia anterior).
2. Ao filtrar pelo bounding box de Recife e Olinda (`lat: -8.165..-7.945`, `lon: -35.025..-34.815`):
   - Selecionar `stops` dentro do bounding box.
   - Manter todas as `trips` que possuam pelo menos 1 `stop_time` nessas paradas, preservando a sequência completa de paradas da viagem para não quebrar a interpolação de trajeto.
3. Classificar `stop_category`:
   - `'ti'`: `location_type === 1` ou regex `/\b(TI|Terminal Integrado)\b/i` no `stop_name`.
   - `'brt'`: regex `/\b(BRT|Esta[çc][ãa]o)\b/i` no `stop_name` (quando não for TI).
   - `'stop'`: demais paradas.

## Índices SQLite Obrigatórios
- `idx_stops_geo ON stops(stop_lat, stop_lon)`
- `idx_stop_times_stop_time ON stop_times(stop_id, arrival_seconds)`
- `idx_stop_times_trip_seq ON stop_times(trip_id, stop_sequence)`
- `idx_shapes_id_seq ON shapes(shape_id, shape_pt_sequence)`
- Executar `VACUUM` e `ANALYZE` ao final da geração do `.db` para reduzir tamanho do APK.

## Validação pós-ingestão
Rodar query de sanidade verificando contagem > 0 em `stops`, `routes`, `trips`, `stop_times` e `shapes`, além de checar se existem paradas classificadas como `'ti'`.