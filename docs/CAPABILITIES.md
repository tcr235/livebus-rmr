# Capacidades Atuais — Busão RMR (`com.livebusrmr.app`)

Inventário enxuto das funcionalidades já implementadas em Recife e Olinda (PE) para economia de contexto na automação local.

## Plataforma & Dados
- App Android em Expo SDK 58 + React Native + TypeScript `strict` + Expo Router + Zustand (`src/app/`, `src/store/`).
- Dual SQLite isolado atrás de `SqliteExecutor`: `rmr-transit.db` (GTFS oficial Grande Recife somente-leitura, `dbVersion: 2.0.0`, 6.577 paradas, 377 linhas, 85.522 viagens, 3,14M `stop_times`, 417k pontos em `shapes`) e `rmr-user.db` (favoritos e preferências persistidas).
- Design system em `src/theme/tokens.ts` (claro/escuro, alto contraste ao ar livre, `tabular-nums`, ícones `lucide-react-native`, feedback `expo-haptics`).

## Mapa & Descoberta
- Mapa edge-to-edge com MapLibre v11 (`@maplibre/maplibre-react-native`) + estilo OpenFreeMap Liberty sem API key.
- Carregamento espacial por viewport via `idx_stops_geo` com buffer de 15% e debounce de 250ms (`zoom >= 13.5` unificado; clustering leve em paradas comuns `13.5–14.0`).
- Busca bidirecional (`Ida` e `Volta` com origem → destino) por parada, TI, BRT ou linha, com prévia da polilinha/paradas do sentido selecionado.
- `StopBottomSheet` (`20% / 52% / 88%`): chegadas no fuso `America/Recife` (incluindo madrugada `>= 24:00:00`), chips de linha, filtro `Apenas favoritas` e grade completa do dia.
- Botão Voltar nativo Android sincronizado na pilha de UI (`SearchBar`, pino, planejador, Modo Foco, sheet, favoritos).

## Planejador Multimodal
- Pattern-Guided RAPTOR local em 2 fases (até 2 baldeações / 3 ônibus, transferências físicas em TIs/BRTs e a pé `<= 450 m`, fallback automático de calendário e turno `04:30`).
- Classificação tarifária RMR (`Direto`, `Integração física TI`, `Integração temporal VEM`, `Sem integração`).
- Categorias Pareto sem duplicação (`Mais rápida`, `Menos caminhada`, `Mais econômica`, `Menos baldeações`) + `Outras opções` e chips de filtro rápido.
- Modo `Sem limite` (`maxWalkKm = null`) com união multi-faixa preservando opções de baixa caminhada.
- Caminhada real via OSRM `routed-foot` com cache TTL e fallback offline; geocoding híbrido (SQLite + Photon + Nominatim) com número predial aproximado, POIs e seleção por pino no mapa com reverse geocoding.
- Rotas bônus `Ônibus + Bike` (OSRM `routed-bike`, tarifa `1 passagem + Bike PE`).

## Modo Foco & Live Tracking Android
- Mapa limpo por padrão: veículos só aparecem com linha/parada selecionada (`focusTrackingStore.activeSelection`).
- No Modo Foco: polilinha `shape_id` ativa + até 2 ônibus mais próximos, puck vertical com ponteiro direcional por bearing, barra de progresso de aproximação e selo transparente (`Estimado · Tabela + Trânsito`, `Estimado · Tabela` ou `Tempo Real` via `EXPO_PUBLIC_GTFS_RT_URL`).
- Heurística de trânsito RMR + API opcional com cache TTL de 2 min.
- `plugins/withLiveBusTracking.ts`: Foreground Service Android (`CATEGORY_PROGRESS` com barra contínua e botão `Encerrar`) + modo Picture-in-Picture (`LiveTrackingPipView`) ao minimizar com widget ativo.

## Micromobilidade
- Painel **Camadas** com toggles persistidos em `rmr-user.db`: `Paradas e TIs`, `Bike PE` (CityBikes v2 + fallback GBFS + cache offline, viewport/clustering `zoom >= 13.0`), ciclovias/ciclofaixas offline (`assets/geo/rmr-cycling-network.geojson`, roteadas via Overpass/OSRM bike) e patinetes plugáveis (`EXPO_PUBLIC_SCOOTER_GBFS_URL`).

## Qualidade & Build
- Jest 30 + RNTL v14 (`test:unit`, `test:integration` com `better-sqlite3` real), mock testável do MapLibre v11 e 5 fluxos Maestro E2E em `.maestro/flows/`.
- Perfis EAS (`development`, `preview` APK, `production` AAB) e suporte a Gradle local.

## Evolução Recente
- 2026-12-23: Error boundary global com tela de recuperação acessível (tema claro e escuro) e botão 'Tentar novamente' que remonta a navegação
- 2026-12-23: Modal 'Sobre, Fontes de Dados e Aviso Legal' acessível pelo QuickActions, com aviso de app independente, link granderecife.pe.gov.br, atribuições OSM (ODbL), OpenFreeMap e CityBikes / Bike PE, e exibição de versão do app e extra.dbVersion.
- 2026-12-23: Onboarding de 2 passos no primeiro uso (horários offline, estimativa com trânsito, Modo Foco e Widget/PiP), salvo em rmr-user.db e com suporte ao botão Voltar do Android
- 2026-12-23: Build Android de produção (`.aab`) com R8, `shrinkResources`, símbolos nativos, `allowBackup`/cleartext desativados e permissões sensíveis bloqueadas, sem afetar o APK do perfil `preview`.
- 2026-12-23: Planejador RAPTOR com proteção para origem = destino, virada de meia-noite e madrugada mescladas, tarifa TI + VEM em 3 pernas e benchmark < 500ms no banco real
- 2026-12-23: Resiliência de rede em `src/data/`: timeout explícito, cancelamento por `AbortSignal`, backoff exponencial leve com `Retry-After` e cache LRU+TTL por provider.
- 2026-12-23: Botão discreto no StopBottomSheet para reportar problema na parada/horário via EXPO_PUBLIC_FEEDBACK_URL ou mailto pré-preenchido com stop_id, nome da parada e dbVersion.
- 2026-12-24: Painel 'Perto de mim' com partidas offline das paradas num raio configurável, agrupadas por linha e sentido, favoritas no topo, indicador 'Saia em X min / Dá tempo' e acesso direto ao Modo Foco.
- 2026-12-24: Alerta de desembarque offline por GPS ('Me avise para descer') com avisos de aproximação (2 paradas ou 500 m) e de desembarque iminente (1 parada ou 180 m), com vibração e notificação Android, no Modo Foco e no Planejador Multimodal.
- 2026-12-25: Planejador com "Sair agora/Sair às/Chegar até" e tipo de dia (Hoje/Dia útil/Sábado/Domingo), mais grade de horários por tipo de dia com selo "Último ônibus".
- 2026-12-25: Widget de tela inicial Android com as próximas partidas das paradas e linhas favoritas (offline, WorkManager 15 min, selo Estimado · Tabela e deep link para a parada ou o Modo Foco)
- 2026-12-25: Lugares salvos (Casa, Trabalho, Faculdade e outros até 5 endereços) no topo da busca, botão 'Me leve pra casa' com roteamento RAPTOR local e Android App Shortcuts via deep link.
- 2026-12-25: Modo Acessível com TalkBack completo, escala de fonte até 200%, anúncios falados de chegada e lista alternativa de paradas
- 2026-12-25: Ficha completa da linha com paradas, tempo acumulado e frequência por faixa horária/tipo de dia, além do filtro 'Passa por...' no sheet da parada (100% offline).
