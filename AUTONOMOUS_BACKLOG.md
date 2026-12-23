# Backlog Autônomo — Busão RMR

Legenda:
- `[ ]` pendente
- `[x]` concluída
- `[!]` bloqueada após 2 falhas consecutivas

## Fila Priorizada

- [ ] **T09 — Ajustes pós-PR #2:** quero que o email do botão "Reportar problema..." seja "thiagoconterocha@gmail.com" pois ainda não temos email do busão rmr
- [x] **T01**: Error Boundary global em `src/app/_layout.tsx` com tela de recuperação limpa (tokens de `src/theme/tokens.ts`, sem emojis, botão de tentar novamente) + testes RNTL.
- [x] **T02**: Tela/modal "Sobre, Fontes de Dados e Aviso Legal" (aviso de app independente sem vínculo com Governo de PE/Grande Recife, link `granderecife.pe.gov.br`, atribuições ODbL do OpenStreetMap, OpenFreeMap, CityBikes/Bike PE e exibição de `extra.dbVersion`) + testes RNTL.
- [x] **T03**: Onboarding curto de 2 passos no primeiro uso (persistido em `rmr-user.db`) explicando horários oficiais offline + estimativa inteligente com trânsito e Modo Foco/Widget + testes RNTL.
- [x] **T04**: Perfil `production` em `eas.json` gerando `.aab` e hardening de build Android sem quebrar o perfil `preview` (APK).
- [x] **T05**: Auditoria de modularidade: refatorar os 2 maiores arquivos acima de 250 linhas em `src/domain/` ou `src/components/` (`src/domain/routing/raptor.ts` e `src/components/MainMapScreen.tsx`) preservando comportamento e `testID`s.
- [x] **T06**: Testes de estresse e casos de borda do RAPTOR (origem=destino, virada de meia-noite `23:50` -> `00:20`, integração TI + temporal VEM, `maxWalkKm = null` preservando rotas curtas e benchmark `< 500ms` no `rmr-transit.db`).
- [x] **T07**: Resiliência de rede em `src/data/` (timeout explícito, `AbortController`, backoff leve e cache LRU com testes simulando HTTP 429, timeout e offline).
- [x] **T08**: Botão discreto "Reportar problema na parada/horário" no `StopBottomSheet` usando `EXPO_PUBLIC_FEEDBACK_URL` ou `mailto:` pré-preenchido com `stop_id`, nome da parada e `dbVersion` + teste RNTL.
