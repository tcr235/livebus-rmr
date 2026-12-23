---
name: expo-android-apk-release
description: Use ao configurar app.config.ts, eas.json, plugins nativos Android (MapLibre, SQLite, permissões de localização) ou gerar APK instalável fora da Play Store.
---

# Expo Android Build & Distribuição APK (Sideload)

## Pontos Críticos
1. `@maplibre/maplibre-react-native` usa código nativo e **não funciona no Expo Go**. O projeto deve usar Expo Development Build (`expo-dev-client`) ou `npx expo prebuild --platform android`.
2. Configurar `android.package` como `com.livebusrmr.app` em `app.config.ts` e `eas.json` com perfil `preview`:
   - `"distribution": "internal"`
   - `"android": { "buildType": "apk" }`
3. Permissões Android mínimas em `app.config.ts`:
   - Apenas `ACCESS_FINE_LOCATION` e `ACCESS_COARSE_LOCATION` (nunca solicitar localização em segundo plano).
4. Garantir que o arquivo `.db` do SQLite em `assets/db/` seja incluído no bundle Android (`metro.config.js` com `assetExts.push('db')` e cópia para `FileSystem.documentDirectory/SQLite/` na primeira inicialização, com versionamento para substituir o banco quando houver nova versão do app).