---
name: maplibre-rn-performance
description: Use ao implementar telas de mapa, marcadores de paradas, clustering, polilinhas de rotas ou animação de ônibus com MapLibre no React Native / Android.
---

# MapLibre React Native — Boas Práticas de Performance

## Regras Obrigatórias
1. **Nunca use `<MarkerView>` ou `<PointAnnotation>` para listas de paradas.** Use sempre `<ShapeSource>` com GeoJSON (`FeatureCollection`), `cluster={true}`, `clusterRadius={45}` e camadas nativas (`<CircleLayer>`, `<SymbolLayer>`).
2. Separe as camadas por prioridade visual:
   - Camada base: clusters e paradas comuns (`filter: ['==', ['get', 'category'], 'stop']`, visíveis a partir de zoom >= 13.5).
   - Camada destacada: TIs e estações BRT (`minZoomLevel={10.5}`), sempre acima das paradas comuns.
   - Camada de Modo Foco (montada apenas quando houver viagem selecionada): `<LineLayer>` para a polilinha do trajeto + `<SymbolLayer>` para o marcador do ônibus com `iconRotate` baseado no bearing.
3. Memoize objetos GeoJSON e estilos fora do ciclo de renderização para evitar re-uploads pesados para a bridge nativa.
4. No Modo Foco, limite o loop de atualização da posição estimada do ônibus a intervalos de 1 a 2 segundos (ou interpolação leve sem causar re-render do mapa inteiro).