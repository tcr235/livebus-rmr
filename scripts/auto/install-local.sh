#!/usr/bin/env bash
set -euo pipefail

DRY_RUN=0
if [[ "${1:-}" == "--dry-run" ]]; then
  DRY_RUN=1
fi

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "$SCRIPT_DIR/../.." && pwd)"
REPO_PARENT="$(dirname "$REPO_ROOT")"
WORKTREE_DIR="${AUTO_WORKDIR:-$REPO_PARENT/livebus-auto}"
AUTO_BRANCH="${AUTO_BRANCH:-auto/improvements}"
ENV_FILE="${AUTO_ENV_FILE:-$HOME/.config/busao-auto.env}"
SYSTEMD_USER_DIR="$HOME/.config/systemd/user"
TEMPLATE_DIR="$SCRIPT_DIR/systemd"

# 1) Detecta caminhos reais de node (>=22 preferencial), pnpm e agy
DETECTED_NODE=""
NVM_NODE22="$(find "$HOME/.nvm/versions/node" -maxdepth 2 -type d -name 'v22*' 2>/dev/null | sort -V | tail -n 1 || true)"
if [[ -n "$NVM_NODE22" && -x "$NVM_NODE22/bin/node" ]]; then
  DETECTED_NODE="$NVM_NODE22/bin/node"
elif command -v node >/dev/null 2>&1; then
  DETECTED_NODE="$(command -v node)"
fi

DETECTED_PNPM=""
if [[ -x "$HOME/.local/share/pnpm/pnpm" ]]; then
  DETECTED_PNPM="$HOME/.local/share/pnpm/pnpm"
elif command -v pnpm >/dev/null 2>&1; then
  DETECTED_PNPM="$(command -v pnpm)"
fi

DETECTED_AGY=""
if [[ -x "$HOME/.local/bin/agy" ]]; then
  DETECTED_AGY="$HOME/.local/bin/agy"
elif command -v agy >/dev/null 2>&1; then
  DETECTED_AGY="$(command -v agy)"
fi

DETECTED_GH=""
if command -v gh >/dev/null 2>&1; then
  DETECTED_GH="$(command -v gh)"
fi

echo "=== Detecção de Toolchain (Busão RMR Auto v2) ==="
echo "Repo principal : $REPO_ROOT"
echo "Worktree auto  : $WORKTREE_DIR (branch: $AUTO_BRANCH)"
echo "Node detectado : ${DETECTED_NODE:-NAO ENCONTRADO}"
echo "pnpm detectado : ${DETECTED_PNPM:-NAO ENCONTRADO}"
echo "agy detectado  : ${DETECTED_AGY:-NAO ENCONTRADO}"
echo "gh detectado   : ${DETECTED_GH:-NAO ENCONTRADO}"
echo "Arquivo env    : $ENV_FILE"
echo "Systemd user   : $SYSTEMD_USER_DIR"

if [[ -z "$DETECTED_NODE" || -z "$DETECTED_PNPM" ]]; then
  echo "[erro] Node.js ou pnpm não encontrados no sistema." >&2
  exit 1
fi

if [[ -z "$DETECTED_AGY" ]]; then
  echo "[aviso] CLI 'agy' não encontrada neste host."
  echo "        Instale com: curl -fsSL https://antigravity.google/cli/install.sh | bash"
  echo "        Depois rode 'agy' uma vez para autenticar sua conta."
fi

if [[ -z "$DETECTED_GH" ]]; then
  echo "[aviso] GitHub CLI 'gh' não encontrada neste host. O Release Gate via PR exige 'gh' autenticado."
fi

NODE_DIR="$(dirname "$DETECTED_NODE")"
PNPM_DIR="$(dirname "$DETECTED_PNPM")"
GH_DIR=""
if [[ -n "$DETECTED_GH" ]]; then
  GH_DIR="$(dirname "$DETECTED_GH"):"
fi
AUTO_PATH="$NODE_DIR:$PNPM_DIR:${GH_DIR}$HOME/.local/bin:/usr/local/bin:/usr/bin:/bin"

if [[ "$DRY_RUN" -eq 1 ]]; then
  echo ""
  echo "[dry-run] Nenhuma alteração foi feita em ~/.config, $WORKTREE_DIR ou systemd."
  echo "[dry-run] Ações planejadas:"
  echo "  1. Criar $ENV_FILE (chmod 600) se não existir"
  echo "  2. Criar git worktree $WORKTREE_DIR na branch $AUTO_BRANCH se não existir"
  echo "  3. Instalar 5 units em $SYSTEMD_USER_DIR (sem ativar timers)"
  exit 0
fi

# 2) Cria ~/.config/busao-auto.env (chmod 600) somente se não existir
mkdir -p "$(dirname "$ENV_FILE")"
if [[ ! -f "$ENV_FILE" ]]; then
  cat >"$ENV_FILE" <<EOF
# Configuração privada da automação local v2 — Busão RMR
# Preencha apenas as duas variáveis do Telegram abaixo antes de ativar os serviços.
TELEGRAM_BOT_TOKEN=CHANGE_ME_TELEGRAM_BOT_TOKEN
TELEGRAM_ALLOWED_USER_ID=CHANGE_ME_TELEGRAM_USER_ID

# Caminhos e branch isolada
AUTO_WORKDIR=$WORKTREE_DIR
AUTO_BRANCH=$AUTO_BRANCH
AUTO_NODE_BIN=$DETECTED_NODE
AGY_BIN=${DETECTED_AGY:-$HOME/.local/bin/agy}

# Reservas mínimas de cota (%)
AUTO_MIN_SESSION_PCT=15
AUTO_MIN_WEEKLY_PCT=20

# Release Gate por lote (PR GitHub + APK no Firebase)
AUTO_BATCH_SIZE=3

# Modelos opcionais (deixe vazio para usar o padrão do agy)
AUTO_BUILDER_MODEL=
AUTO_REVIEWER_MODEL=
AUTO_SCOUT_MODEL=
AUTO_ASK_MODEL=

# Fallback Role-Swap para Claude Code CLI (opcional)
AUTO_CLAUDE_SWAP_ENABLED=false
CLAUDE_BIN=
AUTO_CLAUDE_BUILDER_MODEL=sonnet
AUTO_CLAUDE_BUILDER_EFFORT=medium
AUTO_CLAUDE_REVIEWER_MODEL=opus
AUTO_CLAUDE_REVIEWER_EFFORT=medium
AUTO_CLAUDE_SCOUT_MODEL=opus
AUTO_CLAUDE_SCOUT_EFFORT=medium
AUTO_FALLBACK_REVIEWER_MODEL=gemini-4-neon-medium
AUTO_MIN_REVIEW_GEMINI_PCT=5

# Build/Publicação Android ('eas' ou 'firebase')
AUTO_BUILD_MODE=eas
AUTO_EAS_PROFILE=preview
FIREBASE_APP_ID=
FIREBASE_GROUPS=
FIREBASE_TESTERS=
EOF
  chmod 600 "$ENV_FILE"
  echo "[ok] Criado $ENV_FILE (chmod 600)."
else
  chmod 600 "$ENV_FILE"
  echo "[ok] Mantido $ENV_FILE existente (permissão 600 verificada)."
fi

# 3) Cria worktree ../livebus-auto na branch auto/improvements (se não existir)
if [[ ! -d "$WORKTREE_DIR" ]]; then
  if git -C "$REPO_ROOT" show-ref --verify --quiet "refs/heads/$AUTO_BRANCH"; then
    git -C "$REPO_ROOT" worktree add "$WORKTREE_DIR" "$AUTO_BRANCH"
  else
    git -C "$REPO_ROOT" worktree add -b "$AUTO_BRANCH" "$WORKTREE_DIR" HEAD
  fi
  echo "[ok] Worktree criado em $WORKTREE_DIR (branch $AUTO_BRANCH)."
else
  echo "[ok] Worktree já existe em $WORKTREE_DIR."
fi

# Vincula o banco GTFS local como hardlink (0 bytes extras, mas arquivo real dentro do worktree para o Metro/AssetRegistry)
if [[ -f "$REPO_ROOT/assets/db/rmr-transit.db" ]]; then
  mkdir -p "$WORKTREE_DIR/assets/db"
  if [[ -L "$WORKTREE_DIR/assets/db/rmr-transit.db" ]]; then
    rm -f "$WORKTREE_DIR/assets/db/rmr-transit.db"
  fi
  if [[ ! -f "$WORKTREE_DIR/assets/db/rmr-transit.db" ]]; then
    if ln "$REPO_ROOT/assets/db/rmr-transit.db" "$WORKTREE_DIR/assets/db/rmr-transit.db" 2>/dev/null; then
      echo "[ok] Hardlink de assets/db/rmr-transit.db criado no worktree."
    else
      cp "$REPO_ROOT/assets/db/rmr-transit.db" "$WORKTREE_DIR/assets/db/rmr-transit.db"
      echo "[ok] Cópia de assets/db/rmr-transit.db criada no worktree."
    fi
  fi
fi

# 4) Instala templates systemd em ~/.config/systemd/user/ (sem ativar)
mkdir -p "$SYSTEMD_USER_DIR"
for unit in busao-auto.service busao-auto.timer busao-scout.service busao-scout.timer busao-telegram.service; do
  src="$TEMPLATE_DIR/$unit"
  dst="$SYSTEMD_USER_DIR/$unit"
  sed \
    -e "s|__WORKDIR__|$WORKTREE_DIR|g" \
    -e "s|__NODE_BIN__|$DETECTED_NODE|g" \
    -e "s|__ENV_FILE__|$ENV_FILE|g" \
    -e "s|__PATH__|$AUTO_PATH|g" \
    "$src" >"$dst"
  echo "[ok] Instalado $dst"
done

cat <<EOF

Instalação concluída (nenhum timer foi ativado automaticamente).

Próximos passos manuais após preencher TELEGRAM_BOT_TOKEN e TELEGRAM_ALLOWED_USER_ID em $ENV_FILE:
  systemctl --user daemon-reload
  systemctl --user enable --now busao-telegram.service busao-auto.timer busao-scout.timer
  systemctl --user list-timers 'busao-*'
EOF
