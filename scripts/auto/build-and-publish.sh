#!/usr/bin/env bash
set -euo pipefail

ENV_FILE="${AUTO_ENV_FILE:-$HOME/.config/busao-auto.env}"
if [[ -f "$ENV_FILE" ]]; then
  set -a
  # shellcheck disable=SC1090
  source "$ENV_FILE"
  set +a
fi

# Garante Android SDK e JDK 17 exportados mesmo sob systemd (sem ~/.bashrc)
export ANDROID_HOME="${ANDROID_HOME:-$HOME/Android/Sdk}"
export ANDROID_SDK_ROOT="${ANDROID_SDK_ROOT:-$ANDROID_HOME}"
if [[ -z "${JAVA_HOME:-}" && -d "/usr/lib/jvm/java-17-openjdk-amd64" ]]; then
  export JAVA_HOME="/usr/lib/jvm/java-17-openjdk-amd64"
fi

# Garante Node v22+, JAVA_HOME, pnpm, gh e Android SDK no PATH (Node 22 SEMPRE antes de /usr/bin)
JAVA_PATH_PREFIX=""
if [[ -n "${JAVA_HOME:-}" && -d "$JAVA_HOME/bin" ]]; then
  JAVA_PATH_PREFIX="$JAVA_HOME/bin:"
fi
NODE_DIR=""
if [[ -n "${AUTO_NODE_BIN:-}" && -x "$AUTO_NODE_BIN" ]]; then
  NODE_DIR="$(dirname "$AUTO_NODE_BIN")"
else
  NVM_NODE22="$(find "$HOME/.nvm/versions/node" -maxdepth 2 -type d -name 'v22*' 2>/dev/null | sort -V | tail -n 1 || true)"
  if [[ -n "$NVM_NODE22" && -x "$NVM_NODE22/bin/node" ]]; then
    NODE_DIR="$NVM_NODE22/bin"
  fi
fi
GH_EXTRA_DIR=""
if [[ -n "${AUTO_GH_BIN:-}" && -x "$AUTO_GH_BIN" ]]; then
  GH_EXTRA_DIR="$(dirname "$AUTO_GH_BIN"):"
fi
export PATH="${NODE_DIR:+$NODE_DIR:}${JAVA_PATH_PREFIX}$HOME/.local/share/pnpm:$HOME/.local/bin:$ANDROID_HOME/platform-tools:${GH_EXTRA_DIR}$PATH:/usr/local/bin:/usr/bin:/bin"

WORKDIR="${AUTO_WORKDIR:-$(pwd)}"
cd "$WORKDIR"

NODE_BIN="${AUTO_NODE_BIN:-$(command -v node)}"
NOTIFY_SCRIPT="$WORKDIR/scripts/auto/notify.mjs"
BUILD_LOCK="$WORKDIR/.auto-build.lock"
BUILD_LOG="$WORKDIR/.auto-build.log"
BUILD_MODE="${AUTO_BUILD_MODE:-eas}"
EAS_PROFILE="${AUTO_EAS_PROFILE:-preview}"

notify() {
  local msg="$1"
  "$NODE_BIN" "$NOTIFY_SCRIPT" "$msg" || true
}

on_error() {
  local exit_code=$?
  local line_no=$1
  local log_tail=""
  if [[ -f "$BUILD_LOG" ]]; then
    sleep 0.2
    log_tail="$(tail -n 20 "$BUILD_LOG" | tail -c 1200 || true)"
  fi
  if [[ -n "$log_tail" ]]; then
    notify "[Busão RMR] Build/publicação FALHOU (modo=$BUILD_MODE, linha=$line_no, exit=$exit_code).\n\nÚltimas linhas ($BUILD_LOG):\n$log_tail"
  else
    notify "[Busão RMR] Build/publicação FALHOU (modo=$BUILD_MODE, linha=$line_no, exit=$exit_code)."
  fi
  exit "$exit_code"
}
trap 'on_error $LINENO' ERR

exec 9>"$BUILD_LOCK"
if ! flock -n 9; then
  echo "[build] Outro build já está em execução ($BUILD_LOCK)."
  exit 0
fi

: >"$BUILD_LOG"
if [[ -t 1 ]]; then
  exec > >(tee -a "$BUILD_LOG") 2>&1
else
  exec >>"$BUILD_LOG" 2>&1
fi

BRANCH="$(git rev-parse --abbrev-ref HEAD 2>/dev/null || echo unknown)"
echo "[build] $(date -Is) Iniciando build Android (modo=$BUILD_MODE, perfil=$EAS_PROFILE, branch=$BRANCH)"
echo "[build] ANDROID_HOME=$ANDROID_HOME | JAVA_HOME=${JAVA_HOME:-unset} | NODE=$NODE_BIN"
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
    if [[ ! -f "$WORKDIR/android/local.properties" ]]; then
      printf 'sdk.dir=%s\n' "$ANDROID_HOME" >"$WORKDIR/android/local.properties"
      echo "[build] Criado android/local.properties com sdk.dir=$ANDROID_HOME"
    fi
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
