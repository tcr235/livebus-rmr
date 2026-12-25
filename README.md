# Busão RMR (`com.livebusrmr.app`)

Aplicativo Android (distribuição direta via APK) para visualização de paradas, Terminais Integrados (TIs), estações BRT, quadros de horários filtráveis e rastreamento estimado sob demanda de ônibus em **Recife e Olinda (PE)**.

## Funcionalidades Principais
- **Mapa vetorial edge-to-edge (MapLibre + OpenFreeMap Liberty) com carregamento espacial por viewport:** paradas, Terminais Integrados (`TI`) e estações `BRT` carregados sob demanda do SQLite local usando o índice geográfico (`idx_stops_geo`) com margem de 15% e debounce de 250ms na câmera, visíveis de forma unificada a partir de `zoom >= 13.5` com clustering leve nas paradas comuns até `14.0` (abaixo de `13.5` o GeoJSON permanece vazio).
- **Busca bidirecional (Ida e Volta) e acesso rápido na zona do polegar:** pesquisa por nome/código de parada, TI, BRT ou número/nome da linha exibindo separadamente os dois sentidos (`Ida` e `Volta` com origem → destino), com visualização da polilinha e paradas da direção escolhida no mapa, além de botões flutuantes de GPS e Favoritos.
- **Planejador de Rotas ponto a ponto ("Rotas" / Pattern-Guided RAPTOR local):** calcula até 10 rotas combinadas Pareto-diversas cobrindo das menores às maiores caminhadas (até 2 baldeações / 3 ônibus, com transferências em TI e a pé até 450 m entre paradas próximas), organizadas em **`Melhores opções por categoria`** (`Mais rápida`, `Menos caminhada`, `Mais econômica`, `Menos baldeações` sem repetir cards) + **`Outras opções`** e chips rápidos por categoria. Ao abrir uma rota, os trechos a pé são refinados com roteamento pedestre real (`routing.openstreetmap.de/routed-foot` com cache TTL e fallback offline) e pontilhado fino no mapa. Suporta autocomplete em tempo real de POIs (`UFPE`, `CIn`, `Shopping Recife`) e endereços com número predial (com fallback para **`Número aproximado na via`**), **seleção precisa por pino no mapa** e botão Voltar nativo Android sincronizado na barra de busca.
- **Bottom Sheet de paradas (`@gorhom/bottom-sheet`):** pontos de encaixe `20% / 52% / 88%`, próximas chegadas no fuso `America/Recife` (incluindo viagens da madrugada `>= 24:00:00`), chips de filtro de linhas, filtro `Apenas favoritas` persistido em SQLite e toggle de grade completa do dia.
- **Modo Foco e Live Tracking Widget (Android PiP + Notificação Contínua):** nenhum ônibus é exibido no mapa por padrão. Ao tocar em *Acompanhar ônibus* (na parada ou na rota selecionada), apenas a polilinha (`shapes.txt`) da linha/sentido selecionado e até 2 veículos próximos são exibidos. Ao sair/minimizar o app com `"Widget ativo ao sair"` habilitado, o acompanhamento continua via **Picture-in-Picture (`<LiveTrackingPipView />`)** e **Notificação persistente com barra de progresso contínua (`ForegroundService` + botão `Encerrar`)**, exibindo o selo transparente (`Estimado · Tabela + Trânsito`, `Estimado · Tabela` ou `Tempo Real`).
- **Widget de Tela Inicial Android (Favoritos Offline):** App Widget redimensionável (`2x2` / `4x2`) separado do Live Tracking e do PiP, exibindo as próximas 3 partidas de até 2 paradas ou linhas favoritas lidas offline de `rmr-transit.db` e `rmr-user.db`. Atualiza periodicamente via `WorkManager` (15 min) e localmente ao tocar no botão de atualizar, exibe sempre o selo `Estimado · Tabela` e abre diretamente o `StopBottomSheet`, o Modo Foco ou a tela de configuração (`Favoritos → Configurar widget na tela inicial`) via deep link `busaormr://`.
- **Camada de Micromobilidade e Rotas Bônus Ônibus + Bike:** botão **Camadas** na zona do polegar com toggles persistidos em `rmr-user.db` para `Paradas e TIs`, `Estações de Bike (Bike PE)` (CityBikes v2 + fallback GBFS + cache offline persistido), `Ciclovias e Ciclofaixas` offline (`pnpm geo:cycling` → `assets/geo/rmr-cycling-network.geojson`) e `Patinetes Elétricos` (plugável via `EXPO_PUBLIC_SCOOTER_GBFS_URL`). O planejador também sugere opções multimodais **`Bônus · Ônibus + Bike`** (geometria OSRM `routed-bike`, custo transparente `1 passagem + Bike PE`), promovendo automaticamente para o topo se vencer `Mais rápida` ou `Menos caminhada`.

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
- `EXPO_PUBLIC_SCOOTER_GBFS_URL`: URL pública GBFS (`free_bike_status.json` ou `gbfs.json`) para habilitar a camada de patinetes elétricos na RMR (quando vazio, a opção permanece desabilitada com transparência na UI).
- `EXPO_PUBLIC_FEEDBACK_URL`: URL HTTPS ou `mailto:` opcional para o botão discreto "Reportar problema na parada/horário" no `StopBottomSheet` (quando ausente, faz fallback para `mailto:` pré-preenchido com `stop_id`, nome da parada e `dbVersion`).

> **Nota de build nativo:** Como PiP (`MainActivity`), `ForegroundService` e `@maplibre/maplibre-react-native` usam código nativo Android, alterações em plugins nativos/Kotlin exigem recompilar o APK via Gradle (`android/gradlew assembleRelease`) ou `eas build --platform android --profile preview`.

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
4. `04-plan-route-and-filters.yaml`
5. `05-pinpoint-and-categories.yaml`
6. `09-home-widget-deep-link.yaml` (deep link `busaormr://` do widget → `StopBottomSheet` e `/widget-config`)
7. `10-saved-place-go-home-shortcut.yaml` (deep link do atalho Android "Ir para Casa" → editor/planejador pré-preenchido)

Para executar em um aparelho Android conectado via USB (ou emulador ativo) com build instalada (`com.livebusrmr.app`):
```bash
command -v maestro && adb devices
pnpm test:e2e
```

## Build Android (APK Sideload e AAB de Produção)
Como `@maplibre/maplibre-react-native` possui código nativo, o app não roda no Expo Go; use Development Build, APK compilado ou AAB de produção.

### Opção 1: EAS Build (Perfil `preview` -> `.apk` | Perfil `production` -> `.aab`)
```bash
# APK instalável fora da Play Store (sideload / uso pessoal)
npx eas build --platform android --profile preview

# App Bundle (.aab) para Google Play (faixa internal/draft em submit.production)
npx eas build --platform android --profile production
```

### Opção 2: Gradle Local (`expo prebuild`)
```bash
npx expo prebuild --platform android
cd android && ./gradlew assembleRelease
# APK gerado em: android/app/build/outputs/apk/release/app-release.apk

# Ou App Bundle (.aab) local:
cd android && ./gradlew bundleRelease
# AAB gerado em: android/app/build/outputs/bundle/release/app-release.aab
```

### Hardening Android (`plugins/withAndroidHardening.ts`)
- `allowBackup: false` e `usesCleartextTraffic: false` no manifest principal (builds `debug`/`development` preservam cleartext e `SYSTEM_ALERT_WINDOW` via `src/debug/AndroidManifest.xml`).
- `blockedPermissions` explícito em `app.config.ts` (`ACCESS_BACKGROUND_LOCATION`, `READ_EXTERNAL_STORAGE`, `WRITE_EXTERNAL_STORAGE`, `RECORD_AUDIO`, `CAMERA`).
- R8 (`minifyEnabled`), `shrinkResources` protegido contra `minifyEnabled=false`, `debugSymbolLevel = 'SYMBOL_TABLE'` para crash reports no Play Console e regras ProGuard gerenciadas para Live Tracking, MapLibre e Expo SQLite.
- `EX_DEV_CLIENT_NETWORK_INSPECTOR` desabilitado automaticamente em builds `production`.
