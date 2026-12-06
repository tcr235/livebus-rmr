# Registro de Decisões Técnicas — Busão RMR

Este documento registra decisões arquiteturais e trade-offs tomados de forma pragmática durante a construção do projeto.

## 1. Gerenciamento de Pacotes e Versões Base
- **`pnpm` com `node-linker=hoisted` (`.npmrc`)**: O Metro Bundler, Expo Router e Jest apresentam conflitos intermitentes de resolução com symlinks estritos do pnpm. A configuração `node-linker=hoisted` preserva o lockfile e velocidade do `pnpm` garantindo compatibilidade total com o toolchain React Native/Expo.
- **Node `v22.23.5` (`.nvmrc`)**: Adotado em todo o ambiente de scripts, ingestão GTFS e testes com `better-sqlite3`, evitando incompatibilidades de ABI nativa.
- **Expo SDK 58 (`expo@58.1.1`) + TypeScript `~5.9.3` + ESLint `^9.39.5`**: Pinagem explícita de TypeScript 5.9 e ESLint 9 para manter 100% de compatibilidade com `eslint-config-expo@58.0.4` e `@typescript-eslint/parser`.

## 2. Mapa Vetorial com `@maplibre/maplibre-react-native` v11.5.2
- **API v11 (`Map`, `GeoJSONSource`, `Layer`, `Camera`)**: A versão estável instalada (`11.5.2`) migrou dos nomes legados v10 (`MapView`/`ShapeSource`/`CircleLayer`) para a convenção MapLibre GL JS (`Map`, `GeoJSONSource`, `Layer` com `type="circle" | "symbol" | "line"`). Todos os componentes e o mock em `__mocks__/@maplibre/maplibre-react-native.tsx` seguem a API v11 nativa, mantendo aliases `MapView`/`ShapeSource` no mock para compatibilidade de testes.
- **Estilo OpenFreeMap Liberty (`https://tiles.openfreemap.org/styles/liberty`)**: Mapa vetorial gratuito e sem necessidade de chave de API ou faturamento.

## 3. Persistência Local em SQLite
- **Separação de bancos (`rmr-transit.db` vs `rmr-user.db`)**: O banco GTFS empacotado em `assets/db/rmr-transit.db` é tratado como somente-leitura e versionado via `extra.dbVersion` em `app.config.ts`, permitindo substituir o banco de horários em atualizações futuras do APK sem apagar os favoritos do usuário armazenados em `rmr-user.db`.
- **Abstração `SqliteExecutor`**: Isola `expo-sqlite` atrás de uma interface mínima assíncrona (`getAllAsync`, `getFirstAsync`, `runAsync`, `execAsync`), permitindo executar os mesmos repositórios SQL em Node contra bancos reais via `better-sqlite3` (`NodeSqliteExecutor`) sem emulador.

## 4. Domínio GTFS, Trânsito e Tracking
- **Horários em segundos inteiros desde `00:00`**: Suporta viagens da madrugada com horários `>= 24:00:00` (ex.: `25:15:00`) ligadas ao `service_id` do dia anterior, avaliadas sempre no fuso `America/Recife` (`UTC-3`).
- **Transparência do Tracking**: O estado padrão do mapa não exibe nenhum veículo (`activeSelection === null`). Quando o usuário acompanha uma linha em uma parada, o `EstimatedTrackingProvider` calcula no máximo os 2 ônibus mais próximos em direção à parada, exibindo explicitamente o selo `Estimado · Tabela + Trânsito` ou `Estimado · Tabela`. Caso `EXPO_PUBLIC_GTFS_RT_URL` seja configurado no futuro, `GtfsRtTrackingProvider` assume e exibe `Tempo Real`.

## 5. Pirâmide de Testes (Jest 30 + RNTL v14)
- **Mapeamento CJS de `lucide-react-native` no Jest**: Como `jest-expo` resolve a condição de exportação `react-native` (`.mjs`), mapeamos `lucide-react-native` para sua distribuição oficial CJS (`dist/cjs/lucide-react-native.js`) em `jest.config.js` sem necessidade de mockar os ícones.
- **Estabilidade de `testID` em múltiplas partidas da mesma linha**: Quando uma mesma linha aparece múltiplas vezes na janela de 90 min em uma parada, apenas a primeira ocorrência recebe o `testID` base (ex.: `track-bus-button-2920`, `line-favorite-button-2920`, `arrival-card-2920`), enquanto ocorrências subsequentes recebem sufixo numérico (`-1`, `-2`), garantindo seletores determinísticos tanto em RNTL quanto em Maestro E2E.

## 6. Diagnóstico de Causa Raiz — Trajeto Real & Paradas Comuns no Mapa
- **Problema 1 (Trajeto em linha reta no Modo Foco)**:
  - O banco `assets/db/rmr-transit.db` empacotado inicialmente havia sido gerado pelo script sintético (`metadata.source = 'rmr-dev-seed'`), com apenas 20 `shape_id`s (500 pontos totais, ~25 pontos/shape ligando paradas quase em linha reta), enquanto o GTFS oficial do Grande Recife (`data/raw/gtfs.zip`) possui 1.339 shapes no recorte RMR com 418.135 pontos (~312,3 pontos/shape seguindo curvas reais das vias).
  - Além disso, `gtfs-ingest-lib.ts` lia os arquivos GTFS inteiros em memória (inviável para o `stop_times.txt` oficial de 217 MB / 3,3M linhas) e não havia enriquecimento via OSRM para shapes esparsos/ausentes ou para o seed de desenvolvimento. A query `getShapePoints` também foi reforçada com `ORDER BY CAST(shape_pt_sequence AS INTEGER) ASC`.
- **Problema 2 (Paradas comuns faltando no mapa)**:
  - O banco seed continha apenas 39 paradas (`ti: 9`, `brt: 6`, `stop: 24`), ante 5.223 paradas do GTFS oficial no bounding box expandido (`lat -8.175..-7.935`, `lon -35.035..-34.810`).
  - No GTFS oficial do Grande Recife, os 27 TIs (`location_type = 1`) atuam como `parent_station` sem registros próprios em `stop_times`, delegando os horários às plataformas filhas (`location_type = 0`, `parent_station = <ti_id>`). Passamos a persistir `parent_station` em `stops` e agregá-lo nas consultas de `TransitRepository`.
  - No `MapCanvas.tsx`, o único `<GeoJSONSource id="stops-source" clusterMaxZoom={13}>` misturava TIs/BRT com paradas comuns e aplicava `minzoom={13.5}` apenas nas paradas comuns, criando uma zona morta visual entre os zooms `13.0` e `13.5` além de agrupar TIs em clusters genéricos. Separamos em duas fontes nativas independentes: `regular-stops-source` (`cluster={true}`, `clusterRadius={36}`, `clusterMaxZoom={14}`) e `ti-brt-source` (`cluster={false}`, `minzoom={10}`).
- **Otimização de ingestão e tamanho do banco oficial (`assets/db/rmr-transit.db`)**:
  - Os `trip_id`s originais do Grande Recife têm média de 32,1 caracteres repetidos em 3,14 milhões de linhas de `stop_times`. Removendo a `PRIMARY KEY` composta redundante em `stop_times`/`shapes`, criando os índices apenas **após** os inserts em massa e habilitando `compactTripIds` (IDs base-36 consistentes entre `trips` e `stop_times`) em `pnpm gtfs:update`, o banco oficial caiu de 487 MB (>5 min) para **223 MB (~49s)** mantendo 100% dos registros e shapes oficiais.
  - Como 223 MB ultrapassa o limite de 50 MB recomendado para GitHub, `assets/db/rmr-transit.db` foi adicionado ao `.gitignore` e removido do índice com `git rm --cached`, devendo ser gerado localmente via `pnpm gtfs:update` ou `pnpm gtfs:seed`.


