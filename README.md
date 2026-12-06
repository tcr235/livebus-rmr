# Busão RMR (`com.busaormr.app`)

Aplicativo Android (distribuição direta via APK) para visualização de paradas, Terminais Integrados (TIs), estações BRT, quadros de horários filtráveis e rastreamento estimado sob demanda de ônibus em **Recife e Olinda (PE)**.

## Funcionalidades Principais
- **Mapa vetorial edge-to-edge (MapLibre + OpenFreeMap Liberty):** paradas do SQLite local renderizadas com `GeoJSONSource`, clustering nativo e camadas separadas por prioridade visual (`TI` -> `BRT` -> `Parada comum`).
- **Busca e acesso rápido na zona do polegar:** pesquisa por nome/código de parada, TI, BRT ou número/nome da linha, além de botões flutuantes de GPS e Favoritos.
- **Bottom Sheet de paradas (`@gorhom/bottom-sheet`):** pontos de encaixe `20% / 52% / 88%`, próximas chegadas no fuso `America/Recife` (incluindo viagens da madrugada `>= 24:00:00`), chips de filtro de linhas, filtro `Apenas favoritas` persistido em SQLite e toggle de grade completa do dia.
- **Modo Foco sob demanda:** nenhum ônibus é exibido no mapa por padrão. Ao tocar em *Acompanhar ônibus*, apenas a polilinha (`shapes.txt`) da linha/sentido selecionado e até 2 veículos próximos são exibidos, junto a um HUD compacto com ETA, distância na rota, nível de trânsito, selo transparente da fonte (`Estimado · Tabela + Trânsito`, `Estimado · Tabela` ou `Tempo Real`) e botão direto `Sair`.

## Pré-requisitos
- **Node.js 22** (definido em `.nvmrc`)
- **pnpm** (`corepack` ou instalação global; não misturar com `npm` ou `yarn`)

```bash
pnpm install
```

## Banco GTFS Local (Recife & Olinda)

O aplicativo embarca o banco SQLite em `assets/db/rmr-transit.db`. Como o banco completo gerado a partir do GTFS oficial do Grande Recife ultrapassa 50 MB (223 MB com 3,14 milhões de `stop_times` e 417 mil pontos de `shapes`), o arquivo `assets/db/rmr-transit.db` fica no `.gitignore` e deve ser gerado localmente antes do build:

### Atualizar com GTFS oficial do Grande Recife
Usa automaticamente `data/raw/gtfs-grande-recife.zip` / `data/raw/gtfs.zip`, baixa do portal oficial quando ausente, ou ingere um `.zip` informado via `--input`:
```bash
# Detecção local automática (data/raw/) ou download oficial
pnpm gtfs:update

# Ou a partir de um arquivo GTFS .zip específico
pnpm gtfs:update -- --input /caminho/para/gtfs-grande-recife.zip
```
O pipeline filtra paradas no recorte de Recife e Olinda (`lat -8.175..-7.935`, `lon -35.035..-34.810`) preservando viagens inteiras (`trips`, `stop_times` e `shapes` completos), classifica `ti` / `brt` / `stop`, enriquece eventuais shapes esparsos via OSRM (com cache em `data/cache/osrm/`), indexa e executa `VACUUM` + `ANALYZE`.

### Gerar banco seed de desenvolvimento (offline, enriquecido com OSRM)
```bash
pnpm gtfs:seed
```

## Variáveis Opcionais (`.env`)
Copie `.env.example` para `.env` se quiser habilitar integrações externas opcionais (sem `.env`, o app opera 100% offline com a heurística de trânsito da RMR):
- `EXPO_PUBLIC_TRAFFIC_API_KEY` e `EXPO_PUBLIC_TRAFFIC_API_URL`: fator de trânsito externo com cache em memória (TTL de 2 minutos) e fallback automático para `RecifeTrafficHeuristicProvider`.
- `EXPO_PUBLIC_GTFS_RT_URL`: feed JSON compatível com GTFS-RT para posições em `Tempo Real` com fallback para `EstimatedTrackingProvider`.

## Testes
```bash
pnpm typecheck          # Verificação estrita TypeScript
pnpm lint               # ESLint (Expo flat config)
pnpm test:unit          # Testes unitários (GTFS, calendário, interpolação, trânsito)
pnpm test:integration   # Testes de integração (SQLite real via better-sqlite3 + UI RNTL)
```

## Testes E2E Android (Maestro via USB)
Os fluxos E2E estão em `.maestro/flows/`:
1. `01-search-and-stop-schedule.yaml`
2. `02-filter-and-favorite-line.yaml`
3. `03-focus-bus-tracking.yaml`

Para executar em um aparelho Android conectado via USB (ou emulador ativo) com build instalada (`com.busaormr.app`):
```bash
command -v maestro && adb devices
pnpm test:e2e
```

## Build do APK Android (Sideload / Uso Pessoal)
Como `@maplibre/maplibre-react-native` possui código nativo, o app não roda no Expo Go; use Development Build ou APK compilado.

### Opção 1: EAS Build (Perfil `preview` -> `.apk`)
```bash
npx eas build --platform android --profile preview
```

### Opção 2: Gradle Local (`expo prebuild`)
```bash
npx expo prebuild --platform android
cd android && ./gradlew assembleRelease
# APK gerado em: android/app/build/outputs/apk/release/app-release.apk
```
