---
name: transit-mobile-ui
description: Use ao criar ou refinar telas, componentes visuais, paleta de cores, tipografia, ícones, Bottom Sheets, cards de horário, HUD de rastreamento ou microinterações de UI no React Native / Android.
---

# Transit Mobile UI — Design System (Busão RMR)

## Direção Estética
Inspire-se em utilitários de mobilidade de referência (**Transit**, **Citymapper**, **Apple Maps**): interface limpa, tátil, utilitária e de altíssima legibilidade ao ar livre (sol forte na parada de ônibus). O mapa é o protagonista; a UI flutua sobre ele com o mínimo de ruído visual.

## Tokens Visuais e Cores (Alto Contraste)
Centralize todos os tokens em `src/theme/tokens.ts` com suporte a **tema claro (padrão diurno)** e **tema escuro**:

- **Superfícies:**
  - Claro: fundo `#F8FAFC`, cards/sheet `#FFFFFF`, borda sutil `#E2E8F0`, texto primário `#0F172A`, secundário `#475569`.
  - Escuro: fundo `#0B1120`, cards/sheet `#111827`, borda `#1F2937`, texto primário `#F8FAFC`, secundário `#94A3B8`.
- **Acento principal:** Azul-cobalto urbano `#0057D9` (botões primários, rota ativa no mapa, foco).
- **Semântica de paradas (consistente entre mapa e badges do Bottom Sheet):**
  - **Terminal Integrado (TI):** Índigo/Azul forte `#1D4ED8` com ícone de terminal.
  - **Estação BRT:** Laranja/Âmbar vibrante `#EA580C` com ícone expresso.
  - **Parada comum:** Slate escuro `#334155` com contorno branco `#FFFFFF` para destacar sobre ruas claras.
- **Semântica de trânsito e chegada:**
  - Fluido / Chegando agora: `#059669` (verde esmeralda).
  - Moderado: `#D97706` (âmbar).
  - Intenso / Atraso alto: `#DC2626` (vermelho).
- **Badges de linha de ônibus:** Pílula sólida com código da linha em fonte bold de alto contraste (ex.: fundo `#0F172A` texto `#FFFFFF`, ou cor categórica discreta para linhas TI/BRT/troncais).

## Tipografia e Números
- Use **`fontVariant: ['tabular-nums']`** obrigatoriamente em todos os contadores (`em 4 min`), horários (`18:42`) e distâncias (`1,2 km`) para evitar jitter horizontal quando os valores atualizarem.
- Hierarquia clara em cada card de chegada:
  - Esquerda: **Badge do número da linha** (destaque imediato).
  - Centro: **Nome da linha** (1 linha truncada) + **sentido/destino** em texto secundário.
  - Direita: **Contagem regressiva grande** (`6 min`, 20–22sp bold) empilhada sobre o horário previsto (`18:42`, 12–13sp).
- Nunca use tamanho de fonte menor que `12sp`.

## Ergonomia Mobile & Layout de Mapa
1. **Mapa Edge-to-Edge:** o mapa ocupa 100% da tela, respeitando `react-native-safe-area-context`. Sem headers sólidos ocupando o topo da tela.
2. **Busca flutuante:** barra de pesquisa em formato pílula no topo com sombra suave (`elevation: 4`) e acesso rápido a favoritos.
3. **Zona do Polegar:** botões flutuantes de ação (centralizar GPS, filtro rápido) ficam no canto inferior direito, ancorados dinamicamente acima do Bottom Sheet, com área de toque mínima de **`48x48dp`**.
4. **Bottom Sheet de Parada (`@gorhom/bottom-sheet`):**
   - Três pontos de encaixe bem definidos: `20%` (resumo rápido sem cobrir o mapa), `52%` (lista de próximas chegadas + chips de filtro), `88%` (grade completa).
   - Handle de arraste visível, header fixo com nome da parada, badge de categoria (TI/BRT/Parada) e botão de favoritar.
   - Chips de filtro de linhas roláveis horizontalmente logo abaixo do header.
5. **HUD do Modo Foco (Tracking Ativo):**
   - Ao acompanhar um ônibus, recolher o Bottom Sheet e exibir um **card compacto fixo na parte inferior** contendo: badge da linha, ETA em destaque, distância na rota, selo explícito de origem (`Estimado · Trânsito moderado` ou `Tempo Real`) com ponto pulsante discreto e botão direto `Sair` (sem dialog de confirmação).

## Padrões Cartográficos e Acabamento Visual (Nível Play Store)
1. **Técnica Casing + Core em todas as rotas:**
   - Sempre empilhar duas `<Layer type="line">` na mesma fonte GeoJSON:
     - **Casing inferior:** `+3.5px` a `+4px` mais largo, `#FFFFFF` no tema claro e `#0F172A` no tema escuro, `line-cap: 'round'` e `line-join: 'round'`, para separar a rota das ruas e edifícios do mapa base.
     - **Core superior:** cor de alto contraste (ônibus principal `#0057D9`, baldeação `#4F46E5`, terceiro trecho `#0284C7`, bike `#059669`, caminhada `#0F172A`/`#F8FAFC` com `line-dasharray: [0.6, 1.8]`).
2. **Setas sutis de sentido:** adicionar `<Layer type="symbol">` com `symbol-placement: 'line'`, `symbol-spacing: 90` e `text-keep-upright: false` usando glifo limpo (`›`) sobre linhas ativas de ônibus e bike.
3. **Hierarquia visual no Modo Foco / Rota Ativa:** reduzir automaticamente a opacidade de malhas secundárias (como ciclovias e ciclofaixas) para `0.25` quando houver prévia de linha, itinerário selecionado ou Modo Foco ativo.
4. **Espessura e raios responsivos ao zoom:** usar `['interpolate', ['linear'], ['zoom'], ...]` em `line-width` e `circle-radius` para manter legibilidade proporcional em visão de bairro e de rua.
5. **Anatomia do marcador de ônibus em movimento (Modo Foco):**
   - Halo pulsante suave via Reanimated (`scale` + `opacity`) indicando acompanhamento ativo.
   - Puck circular de alto contraste (`#0057D9`, borda branca `2.5dp`, sombra suave) com ícone `Bus` sempre na vertical (`0°`).
   - Cone/ponteiro direcional na borda externa rotacionando suavemente conforme o `bearing` real (`0..360°`).
   - Pill compacta acima do puck exibindo o código da linha com `tabular-nums` (nunca rotacionada).
6. **Polimento de superfícies flutuantes:** escala consistente de `4/8dp`, raios unificados (`radii.lg` 16dp para painéis/sheets, `radii.md` 12dp para cards, `radii.pill` para controles/chips) e elevação suave padronizada em `src/theme/tokens.ts`.

## Microinterações e Acabamento Android
- **Ícones:** use exclusivamente ícones vetoriais consistentes (`lucide-react-native`). **Nunca use emojis** como ícones de interface ou marcadores.
- **Feedback tátil:** usar `expo-haptics` (`ImpactFeedbackStyle.Light`) ao selecionar parada, alternar filtro, favoritar ou entrar no Modo Foco.
- **Estados vazios e carregamento:** usar Skeletons sutis nas linhas do Bottom Sheet e mensagens úteis em estados vazios (ex.: "Sem partidas previstas nos próximos 90 min — ver grade completa").

## Anti-Padrões Estritamente Proibidos
- Gradientes roxos/neon genéricos de apps de IA.
- Glassmorphism ou blur pesado em cima de mapa vetorial (derruba FPS no Android e prejudica contraste).
- Modais bloqueantes (`Alert.alert`) para interações comuns de navegação.
- Cards com excesso de bordas, sombras exageradas ou mais de 3 níveis de informação competindo por atenção.