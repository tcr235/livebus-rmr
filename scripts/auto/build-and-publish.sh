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

# Resolve estritamente Node v22+ (nunca cair no Node v18 do sistema)
NODE_BIN=""
if [[ -n "${AUTO_NODE_BIN:-}" && -x "$AUTO_NODE_BIN" ]]; then
  NODE_BIN="$AUTO_NODE_BIN"
else
  NVM_NODE22="$(find "$HOME/.nvm/versions/node" -maxdepth 2 -type d -name 'v22*' 2>/dev/null | sort -V | tail -n 1 || true)"
  if [[ -n "$NVM_NODE22" && -x "$NVM_NODE22/bin/node" ]]; then
    NODE_BIN="$NVM_NODE22/bin/node"
  fi
fi
NODE_DIR=""
if [[ -n "$NODE_BIN" ]]; then
  NODE_DIR="$(dirname "$NODE_BIN")"
fi

JAVA_PATH_PREFIX=""
if [[ -n "${JAVA_HOME:-}" && -d "$JAVA_HOME/bin" ]]; then
  JAVA_PATH_PREFIX="$JAVA_HOME/bin:"
fi
GH_EXTRA_DIR=""
if [[ -n "${AUTO_GH_BIN:-}" && -x "$AUTO_GH_BIN" ]]; then
  GH_EXTRA_DIR="$(dirname "$AUTO_GH_BIN"):"
fi
export PATH="${NODE_DIR:+$NODE_DIR:}${JAVA_PATH_PREFIX}$HOME/.local/share/pnpm:$HOME/.local/bin:$ANDROID_HOME/platform-tools:${GH_EXTRA_DIR}$PATH:/usr/local/bin:/usr/bin:/bin"

if [[ -z "$NODE_BIN" ]]; then
  echo "[build] ERRO: Node.js v22+ não encontrado." >&2
  exit 1
fi

WORKDIR="${AUTO_WORKDIR:-$(pwd)}"
cd "$WORKDIR"

NOTIFY_SCRIPT="$WORKDIR/scripts/auto/notify.mjs"
BUILD_LOCK="$WORKDIR/.auto-build.lock"
BUILD_LOG="$WORKDIR/AUTONOMOUS_BUILD.log"
BUILD_MODE="${AUTO_BUILD_MODE:-eas}"
EAS_PROFILE="${AUTO_EAS_PROFILE:-preview}"
GRADLE_MAX_WORKERS="${AUTO_GRADLE_MAX_WORKERS:-4}"
ANDROID_MINIFY="${AUTO_ANDROID_MINIFY:-false}"
CURRENT_STEP="init"
TRAP_NOTIFIED=0

notify() {
  local msg="$1"
  "$NODE_BIN" "$NOTIFY_SCRIPT" "$msg" || true
}

format_log_tail() {
  if [[ -f "$BUILD_LOG" ]]; then
    sleep 0.2
    tail -n 20 "$BUILD_LOG" | tail -c 1400 || true
  fi
}

on_error() {
  local exit_code=$?
  local line_no=$1
  if [[ "$TRAP_NOTIFIED" -eq 1 ]]; then
    exit "$exit_code"
  fi
  TRAP_NOTIFIED=1
  local log_tail
  log_tail="$(format_log_tail)"
  echo "[build] $(date -Is) FALHOU na etapa=$CURRENT_STEP (linha=$line_no, exit=$exit_code)"
  if [[ -n "$log_tail" ]]; then
    notify "**Busão RMR — Build/publicação FALHOU**

**Modo:** \`$BUILD_MODE\` | **Etapa:** \`$CURRENT_STEP\` | **Linha:** \`$line_no\` | **Exit:** \`$exit_code\`

**Últimas linhas (\`AUTONOMOUS_BUILD.log\`):**
\`\`\`
$log_tail
\`\`\`"
  else
    notify "**Busão RMR — Build/publicação FALHOU**

**Modo:** \`$BUILD_MODE\` | **Etapa:** \`$CURRENT_STEP\` | **Linha:** \`$line_no\` | **Exit:** \`$exit_code\`"
  fi
  exit "$exit_code"
}

on_signal() {
  local sig="$1"
  if [[ "$TRAP_NOTIFIED" -eq 1 ]]; then
    exit 143
  fi
  TRAP_NOTIFIED=1
  local log_tail
  log_tail="$(format_log_tail)"
  echo "[build] $(date -Is) INTERROMPIDO por sinal $sig na etapa=$CURRENT_STEP"
  notify "**Busão RMR — Build/publicação INTERROMPIDO ($sig)**

**Etapa:** \`$CURRENT_STEP\`

**Últimas linhas (\`AUTONOMOUS_BUILD.log\`):**
\`\`\`
${log_tail:-(sem log)}
\`\`\`"
  exit 143
}

trap 'on_error $LINENO' ERR
trap 'on_signal TERM' TERM
trap 'on_signal INT' INT

compute_prebuild_fingerprint() {
  {
    [[ -f "$WORKDIR/app.config.ts" ]] && sha256sum "$WORKDIR/app.config.ts"
    [[ -f "$WORKDIR/package.json" ]] && sha256sum "$WORKDIR/package.json"
    if [[ -d "$WORKDIR/plugins" ]]; then
      find "$WORKDIR/plugins" -type f | sort | xargs -r sha256sum
    fi
  } | sha256sum | awk '{print $1}'
}

ensure_local_transit_db() {
  local db_asset="$WORKDIR/assets/db/rmr-transit.db"
  if [[ -L "$db_asset" ]]; then
    local real_db
    real_db="$(readlink -f "$db_asset")"
    if [[ ! -f "$real_db" ]]; then
      echo "[build] ERRO: symlink $db_asset aponta para arquivo inexistente ($real_db)." >&2
      exit 1
    fi
    rm -f "$db_asset"
    if ln "$real_db" "$db_asset" 2>/dev/null; then
      echo "[build] Convertido symlink assets/db/rmr-transit.db para hardlink (evita AssetRegistry duplicado no Metro)."
    else
      cp "$real_db" "$db_asset"
      echo "[build] Convertido symlink assets/db/rmr-transit.db para cópia local."
    fi
    rm -rf "$WORKDIR/android/app/build/generated/res/react/release" "$WORKDIR/android/app/build/generated/assets/react/release"
  fi
  if [[ ! -f "$db_asset" ]]; then
    echo "[build] ERRO: banco GTFS ausente em $db_asset." >&2
    exit 1
  fi
}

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
echo "[build] ANDROID_HOME=$ANDROID_HOME | JAVA_HOME=${JAVA_HOME:-unset} | NODE=$NODE_BIN ($("$NODE_BIN" -v)) | WORKERS=$GRADLE_MAX_WORKERS | MINIFY=$ANDROID_MINIFY"
notify "**Busão RMR — Iniciando build Android**

**Modo:** \`$BUILD_MODE\` | **Perfil:** \`$EAS_PROFILE\` | **Branch:** \`$BRANCH\`"

CURRENT_STEP="db-asset-check"
ensure_local_transit_db

case "$BUILD_MODE" in
  eas)
    CURRENT_STEP="eas"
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
      notify "**Busão RMR — Build EAS (\`$EAS_PROFILE\`) concluído!**

**Download/detalhes:** $BUILD_URL"
    else
      notify "**Busão RMR — Build EAS (\`$EAS_PROFILE\`) concluído!**

Confira o painel do Expo para baixar o APK."
    fi
    ;;

  firebase)
    CURRENT_STEP="env-check"
    if [[ -z "${FIREBASE_APP_ID:-}" ]]; then
      echo "[build] ERRO: defina FIREBASE_APP_ID em $ENV_FILE para AUTO_BUILD_MODE=firebase." >&2
      exit 1
    fi

    CURRENT_STEP="prebuild"
    FINGERPRINT_FILE="$WORKDIR/android/.auto-prebuild.sha256"
    CURRENT_FP="$(compute_prebuild_fingerprint)"
    SAVED_FP=""
    if [[ -f "$FINGERPRINT_FILE" ]]; then
      SAVED_FP="$(tr -d '[:space:]' <"$FINGERPRINT_FILE")"
    fi

    if [[ "${AUTO_FORCE_PREBUILD:-0}" == "1" || ! -x "$WORKDIR/android/gradlew" || "$CURRENT_FP" != "$SAVED_FP" ]]; then
      echo "[build] Executando expo prebuild (motivo: force=${AUTO_FORCE_PREBUILD:-0}, gradlew=$(test -x "$WORKDIR/android/gradlew" && echo ok || echo missing), fp_changed=$(test "$CURRENT_FP" != "$SAVED_FP" && echo yes || echo no))"
      npx expo prebuild --platform android --no-install
      printf '%s\n' "$CURRENT_FP" >"$FINGERPRINT_FILE"
    else
      echo "[build] Reutilizando diretório android/ existente (fingerprint inalterado: ${CURRENT_FP:0:12})."
    fi

    if [[ ! -f "$WORKDIR/android/local.properties" ]]; then
      printf 'sdk.dir=%s\n' "$ANDROID_HOME" >"$WORKDIR/android/local.properties"
      echo "[build] Criado android/local.properties com sdk.dir=$ANDROID_HOME"
    fi

    CURRENT_STEP="gradle"
    echo "[build] $(date -Is) Executando Gradle assembleRelease (--no-daemon --max-workers=$GRADLE_MAX_WORKERS, minify=$ANDROID_MINIFY)..."
    (
      cd android
      ./gradlew assembleRelease --no-daemon --max-workers="$GRADLE_MAX_WORKERS" -PreactNativeArchitectures=arm64-v8a -Pandroid.enableMinifyInReleaseBuilds="$ANDROID_MINIFY"
    )

    CURRENT_STEP="apk-check"
    APK_PATH="$WORKDIR/android/app/build/outputs/apk/release/app-release.apk"
    if [[ ! -f "$APK_PATH" ]]; then
      echo "[build] ERRO: APK não encontrado em $APK_PATH" >&2
      exit 1
    fi
    APK_SIZE="$(du -h "$APK_PATH" | awk '{print $1}')"
    echo "[build] $(date -Is) APK gerado: $APK_PATH ($APK_SIZE)"

    CURRENT_STEP="firebase"
    DIST_ARGS=(appdistribution:distribute "$APK_PATH" --app "$FIREBASE_APP_ID")
    if [[ -n "${FIREBASE_GROUPS:-}" ]]; then
      DIST_ARGS+=(--groups "$FIREBASE_GROUPS")
    fi
    if [[ -n "${FIREBASE_TESTERS:-}" ]]; then
      DIST_ARGS+=(--testers "$FIREBASE_TESTERS")
    fi
    SHORT_SHA="$(git rev-parse --short HEAD 2>/dev/null || echo local)"
    echo "[build] $(date -Is) Enviando APK ao Firebase App Distribution (grupos=${FIREBASE_GROUPS:-none})..."
    firebase "${DIST_ARGS[@]}" --release-notes "Busão RMR ($BRANCH) — $SHORT_SHA"
    echo "[build] $(date -Is) Upload no Firebase concluído com sucesso."
    notify "**Busão RMR — APK publicado no Firebase!**

**Pacote:** \`arm64-v8a\` (\`$APK_SIZE\`)
**Branch:** \`$BRANCH\` — \`$SHORT_SHA\`"
    ;;

  *)
    CURRENT_STEP="env-check"
    echo "[build] ERRO: AUTO_BUILD_MODE inválido: '$BUILD_MODE' (use 'eas' ou 'firebase')." >&2
    exit 1
    ;;
esac
