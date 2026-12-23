#!/usr/bin/env bash
set -euo pipefail

ENV_FILE="${AUTO_ENV_FILE:-$HOME/.config/busao-auto.env}"
if [[ -f "$ENV_FILE" ]]; then
  set -a
  # shellcheck disable=SC1090
  source "$ENV_FILE"
  set +a
fi

# Prioriza Node v22+ (requisito de .nvmrc / better-sqlite3 / fetch nativo) e preserva gh no PATH
NVM_NODE22="$(find "$HOME/.nvm/versions/node" -maxdepth 2 -type d -name 'v22*' 2>/dev/null | sort -V | tail -n 1 || true)"
if [[ -n "$NVM_NODE22" && -x "$NVM_NODE22/bin/node" ]]; then
  export PATH="$NVM_NODE22/bin:$PATH"
fi
GH_EXTRA_DIR=""
if [[ -n "${AUTO_GH_BIN:-}" && -x "$AUTO_GH_BIN" ]]; then
  GH_EXTRA_DIR="$(dirname "$AUTO_GH_BIN"):"
fi
export PATH="${GH_EXTRA_DIR}$HOME/.local/share/pnpm:$HOME/.local/bin:/usr/local/bin:/usr/bin:/bin:$PATH"

WORKDIR="${AUTO_WORKDIR:-$HOME/livebus-auto}"
NODE_BIN="${AUTO_NODE_BIN:-$(command -v node)}"

if [[ ! -d "$WORKDIR" ]]; then
  echo "[cron-wrapper] ERRO: worktree de automação não encontrado em $WORKDIR" >&2
  exit 1
fi

cd "$WORKDIR"
mkdir -p "$(dirname "$WORKDIR/.auto-loop.lock")"

exec 9>"$WORKDIR/.auto-loop.lock"
if ! flock -n 9; then
  echo "[cron-wrapper] Loop já em execução (.auto-loop.lock ocupado). Encerrando."
  exit 0
fi

exec "$NODE_BIN" "$WORKDIR/scripts/auto/run-loop.mjs" "$@"
