#!/usr/bin/env bash
set -euo pipefail

ENV_FILE="${AUTO_ENV_FILE:-$HOME/.config/busao-auto.env}"
if [[ -f "$ENV_FILE" ]]; then
  set -a
  # shellcheck disable=SC1090
  source "$ENV_FILE"
  set +a
fi

# Garante Node v22+, pnpm, gh e Android SDK no PATH
NVM_NODE22="$(find "$HOME/.nvm/versions/node" -maxdepth 2 -type d -name 'v22*' 2>/dev/null | sort -V | tail -n 1 || true)"
if [[ -n "$NVM_NODE22" && -x "$NVM_NODE22/bin/node" ]]; then
  export PATH="$NVM_NODE22/bin:$PATH"
fi
GH_EXTRA_DIR=""
if [[ -n "${AUTO_GH_BIN:-}" && -x "$AUTO_GH_BIN" ]]; then
  GH_EXTRA_DIR="$(dirname "$AUTO_GH_BIN"):"
fi
export PATH="${GH_EXTRA_DIR}$HOME/.local/share/pnpm:$HOME/.local/bin:${ANDROID_HOME:-$HOME/Android/Sdk}/platform-tools:/usr/local/bin:/usr/bin:/bin:$PATH"

WORKDIR="${AUTO_WORKDIR:-$(pwd)}"
cd "$WORKDIR"

NODE_BIN="${AUTO_NODE_BIN:-$(command -v node)}"
NOTIFY_SCRIPT="$WORKDIR/scripts/auto/notify.mjs"
BUILD_LOCK="$WORKDIR/.auto-build.lock"
BUILD_MODE="${AUTO_BUILD_MODE:-eas}"
EAS_PROFILE="${AUTO_EAS_PROFILE:-preview}"

notify() {
  local msg="$1"
  "$NODE_BIN" "$NOTIFY_SCRIPT" "$msg" || true
}

on_error() {
  local exit_code=$?
  local line_no=$1
  notify "[Busão RMR] Build/publicação FALHOU (modo=$BUILD_MODE, linha=$line_no, exit=$exit_code)."
  exit "$exit_code"
}
trap 'on_error $LINENO' ERR

exec 9>"$BUILD_LOCK"
if ! flock -n 9; then
  echo "[build] Outro build já está em execução ($BUILD_LOCK)."
  exit 0
fi

BRANCH="$(git rev-parse --abbrev-ref HEAD 2>/dev/null || echo unknown)"
notify "[Busão RMR] Iniciando build Android (modo=$BUILD_MODE, perfil=$EAS_PROFILE, branch=$BRANCH)..."

case "$BUILD_MODE" in
  eas)
    JSON_OUT="$(npx --yes eas-cli build --platform android --profile "$EAS_PROFILE" --non-interactive --json)"
    BUILD_URL="$("$NODE_BIN" -e '
      try {
        const parsed = JSON.parse(process.argv[1]);
        const item = Array.isArray(parsed) ? parsed[0] : parsed;
        const url = item?.artifacts?.buildUrl || item?.artifacts?.applicationArchiveUrl || item?.buildDetailsUrl || "";
        console.log(url);
      } catch {
        console.log("");
      }
    ' "$JSON_OUT")"
    if [[ -n "$BUILD_URL" ]]; then
      notify "[Busão RMR] Build EAS ($EAS_PROFILE) concluído!\nDownload/detalhes: $BUILD_URL"
    else
      notify "[Busão RMR] Build EAS ($EAS_PROFILE) concluído! Confira o painel do Expo para baixar o APK."
    fi
    ;;

  firebase)
    if [[ -z "${FIREBASE_APP_ID:-}" ]]; then
      echo "[build] ERRO: defina FIREBASE_APP_ID em $ENV_FILE para AUTO_BUILD_MODE=firebase." >&2
      exit 1
    fi
    npx expo prebuild --platform android --no-install
    (
      cd android
      ./gradlew assembleRelease -PreactNativeArchitectures=arm64-v8a
    )
    APK_PATH="$WORKDIR/android/app/build/outputs/apk/release/app-release.apk"
    if [[ ! -f "$APK_PATH" ]]; then
      echo "[build] ERRO: APK não encontrado em $APK_PATH" >&2
      exit 1
    fi
    DIST_ARGS=(appdistribution:distribute "$APK_PATH" --app "$FIREBASE_APP_ID")
    if [[ -n "${FIREBASE_GROUPS:-}" ]]; then
      DIST_ARGS+=(--groups "$FIREBASE_GROUPS")
    fi
    if [[ -n "${FIREBASE_TESTERS:-}" ]]; then
      DIST_ARGS+=(--testers "$FIREBASE_TESTERS")
    fi
    firebase "${DIST_ARGS[@]}" --release-notes "Busão RMR ($BRANCH) — $(git rev-parse --short HEAD 2>/dev/null || echo local)"
    notify "[Busão RMR] APK local arm64-v8a publicado no Firebase App Distribution! ($BRANCH)"
    ;;

  *)
    echo "[build] ERRO: AUTO_BUILD_MODE inválido: '$BUILD_MODE' (use 'eas' ou 'firebase')." >&2
    exit 1
    ;;
esac
