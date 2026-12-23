---
name: rn-testing-pyramid
description: Use ao configurar Jest/RNTL no Expo, escrever testes unitários, criar testes de integração com SQLite real, mockar MapLibre para testes de UI ou escrever fluxos E2E com Maestro no Android.
---

# React Native & Expo Testing Pyramid

## Configuração Jest (`jest-expo`)
1. Garantir `transformIgnorePatterns` compatível com `pnpm` (estrutura `.pnpm/`) e módulos nativos/UI (`@maplibre`, `@gorhom/bottom-sheet`, `lucide-react-native`, `expo-sqlite`, `expo-haptics`, `react-native-reanimated`).
2. Nunca mockar o domínio (`src/domain/**`) nem os stores Zustand em testes de integração.

## Integração com SQLite Real (Sem Emulador)
- Criar `src/data/db/sqliteExecutor.ts` com a interface `SqliteExecutor`.
- Nos testes de integração, instanciar um `NodeSqliteExecutor` usando `better-sqlite3` apontando para um `.db` gerado pelo próprio script de ingestão/seed em `os.tmpdir()`.
- Fechar e remover o banco temporário em `afterAll`.

## Integração de UI (RNTL + MapLibre)
- Mockar apenas a camada nativa em `__mocks__/@maplibre/maplibre-react-native.tsx` (renderizando `<View testID={props.id}>` e encaminhando `onPress` com `features` simuladas).
- Testar comportamento observável pelo usuário (`getByText`, `getByTestId`, `fireEvent.press`), nunca detalhes internos de implementação ou snapshots gigantes.

## Fluxos E2E Maestro (`.maestro/flows/`)
- Usar seletores por `id:` correspondendo exatamente aos `testID` do React Native.
- Incluir `extendedWaitUntil` para carregamento inicial do banco SQLite e permissões de localização (`tapOn: { text: "While using the app|Durante o uso do app", optional: true }`).
- Exemplo de estrutura esperada em um fluxo:

```yaml
appId: com.livebusrmr.app
---
- launchApp:
    clearState: true
- tapOn:
    text: "While using the app|Durante o uso do app|Allow|Permitir"
    optional: true
- extendedWaitUntil:
    visible:
      id: "search-input"
    timeout: 15000
- tapOn:
    id: "search-input"
- inputText: "TI Rio Doce"
- tapOn:
    id: "search-result-0"
- assertVisible:
    id: "stop-sheet-title"
```

## Execução Segura do E2E pelo Agente
Antes de rodar `pnpm test:e2e`, executar `command -v maestro && adb devices`. Só rodar os fluxos no dispositivo se ambos retornarem um alvo conectado (`device`). Nunca travar tentando iniciar um AVD inexistente.