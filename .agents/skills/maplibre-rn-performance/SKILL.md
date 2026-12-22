---
name: maplibre-rn-performance
description: Use ao implementar telas de mapa, marcadores de paradas, clustering, polilinhas de rotas ou animação de ônibus com MapLibre no React Native / Android.
---

# MapLibre React Native — Boas Práticas de Performance

## Regras Obrigatórias
1. **Nunca use `<Marker>`/`<MarkerView>` ou `<PointAnnotation>` para listas de paradas.** Use sempre `<GeoJSONSource>` (v11) com GeoJSON (`FeatureCollection`), `cluster={true}` e camadas nativas (`<Layer type="circle" | "symbol" | "line">`).
   - **Exceção controlada:** `<Marker>` é permitido exclusivamente para os 1–2 veículos ativos em rastreamento no Modo Foco, garantindo renderização vetorial nítida (`@3x`), halo pulsante Reanimated e ícone sempre na vertical com ponteiro direcional separado.
2. Separe as camadas por prioridade visual e viewport:
   - **Paradas comuns, TIs e estações BRT:** consulta espacial sob demanda por bounding box (+15% buffer, debounce 250ms), visíveis apenas a partir de `zoom >= 13.5` (clustering leve em `13.5–14.5`, `clusterRadius={32}`, `clusterMaxZoom={14}`).
   - **Estações Bike PE:** filtradas por viewport (+15% buffer) e visíveis apenas a partir de `zoom >= 13.0`, com clustering suave (`clusterRadius={34}`, `clusterMaxZoom={14}`) em `13.0–13.9`. Exceção: quando uma rota multimodal `Ônibus + Bike` estiver selecionada, manter sempre visíveis as 2 estações da rota independentemente do zoom.
   - **Rotas e Modo Foco:** empilhar casing + core + setas direcionais (`symbol-placement: 'line'`) apenas para a `shape_id` ou itinerário ativo, reduzindo opacidade da malha cicloviária para `0.25`.
3. Memoize objetos GeoJSON e estilos fora do ciclo de renderização para evitar re-uploads pesados para a bridge nativa.
4. No Modo Foco, limite o loop de atualização da posição estimada do ônibus a intervalos de 1 a 2 segundos (ou interpolação leve sem causar re-render do mapa inteiro).