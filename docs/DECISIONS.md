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
