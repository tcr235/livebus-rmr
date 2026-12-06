---
name: bus-interpolation-engine
description: Use ao implementar ou testar interpolação de posição de ônibus ao longo de polilinhas GTFS (shapes.txt), cálculo de ETA, aplicação de fator de trânsito ou cálculo de distância/bearing.
---

# Motor de Interpolação Geométrica de Ônibus

## Algoritmo Padrão
1. Para uma `trip_id` ativa no horário atual `t_now` (em segundos do dia de serviço):
   - Aplique o atraso estimado de trânsito `delay_sec` fornecido pelo `TrafficFactorProvider`: calcule o horário efetivo de progresso `t_eff = t_now - delay_sec`.
   - Localize o par consecutivo `(prevStop, nextStop)` tal que `prevStop.departure_seconds <= t_eff <= nextStop.arrival_seconds`.
   - Calcule a fração de progresso `p = clamp((t_eff - prevDep) / max(1, nextArr - prevDep), 0, 1)`.
2. **Projeção no shape (`shapes.txt`):**
   - Se `shape_dist_traveled` existir nos `stop_times` e `shapes`, interpole diretamente pela distância acumulada `d = prevDist + p * (nextDist - prevDist)`.
   - Caso não exista, projete `prevStop` e `nextStop` nos vértices mais próximos da polilinha (respeitando ordem crescente de `shape_pt_sequence`) e interpole por distância acumulada (Haversine) entre esses índices.
   - Retorne `{ lat, lon, bearing, progress, etaSeconds, source }`.
3. **Casos de borda obrigatórios em testes unitários:**
   - Ônibus ainda não saiu do terminal (mostrar "Aguardando saída" no ponto inicial, sem desaparecer).
   - Paradas consecutivas com o mesmo timestamp (`prevDep === nextArr`).
   - Viagem cruzando meia-noite (`t_now` às `00:20` pertencente a serviço de `24:20`).