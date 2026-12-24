# Automação Local v2 — Busão RMR (`livebus`)

Infraestrutura autônoma local com **3 agentes** (Scout + Builder + Reviewer), controle remoto privado via **Telegram**, inventário incremental econômico (`docs/CAPABILITIES.md`) e pipeline de **build/envio de APK** Android. Zero dependências externas no `package.json`.

## Diagnóstico da CLI `agy` neste ambiente

Validado diretamente com **`agy 1.6.3`** instalado em `/home/thiago/.local/bin/agy`.

- **Node.js:** o shell padrão apontava para `v18.20.8`, mas o **Node `v22.23.5`** está instalado em `~/.nvm/versions/node/v22.23.5/bin/node`. Todos os wrappers (`cron-wrapper.sh`, `build-and-publish.sh`, `install-local.sh`) priorizam automaticamente o Node `v22*`.
- **Detecção dinâmica de flags do `agy`:** `agy-client.mjs` executa `agy --help` em runtime (com cache por processo) e adapta automaticamente as flags suportadas (`-p`, `--sandbox`, `--mode auto|plan`, `--model`, `--effort`, `--output-format`).
- **Parser real de cota (`check-quota.mjs`):** validado contra `agy usage --json`, lendo `command.data.groups[].buckets[]` (`remaining_fraction` float, janelas `5h`/`weekly`), além de fallback para NDJSON `stream-json`, JSON plano `{ session, weekly }` e saída textual. Se `agy` estiver ausente, retorna exit code `3`.
- **Busca web no Scout (`--mode=plan --sandbox`):** validada em execução real (`search_web` funciona normalmente porque `--sandbox` restringe apenas comandos de terminal).

### Pré-requisito único (caso precise reinstalar ou autenticar `agy` em outra máquina)
```bash
curl -fsSL https://antigravity.google/cli/install.sh | bash
agy
```

## Ativação em 3 passos manuais

1. Execute o instalador idempotente (cria `~/.config/busao-auto.env` com `chmod 600`, worktree `../livebus-auto` na branch `auto/improvements` e units em `~/.config/systemd/user/`, **sem ativar timers**):
   ```bash
   bash scripts/auto/install-local.sh
   ```
2. Edite `~/.config/busao-auto.env` preenchendo `TELEGRAM_BOT_TOKEN` e `TELEGRAM_ALLOWED_USER_ID` (e, se quiser, `AUTO_BUILD_MODE=eas` ou `firebase`).
3. Ative os serviços e timers do `systemd`:
   ```bash
   systemctl --user daemon-reload && systemctl --user enable --now busao-telegram.service busao-auto.timer busao-scout.timer
   ```

> **Dica:** para verificar os timers ativos depois, use `systemctl --user list-timers 'busao-*'`. Para depurar a saída real da cota após instalar `agy`, rode `node scripts/auto/check-quota.mjs --dump`.

## Comandos do Bot do Telegram

Ao iniciar, o bot registra automaticamente o menu nativo clicável via `setMyCommands`. Mensagens sem `/` recebem uma dica amigável sem gastar tokens.

### Monitoramento
| Comando | Ação |
| --- | --- |
| `/help` | Guia detalhado em seções com exemplos |
| `/status` | Branch, estado (ativo/pausado), Release Gate/PR ou lote atual, backlog e cota |
| `/pause` | Cria `.auto-loop.paused` (pausa loop e scout) |
| `/resume` | Remove `.auto-loop.paused` |

### Fila & Scout
| Comando | Ação |
| --- | --- |
| `/add <tarefa>` | Adiciona tarefa `[ ]` ao fim de `AUTONOMOUS_BACKLOG.md` |
| `/top <tarefa>` | Adiciona tarefa `[ ]` no topo da fila (prioridade máxima) |
| `/propostas` | Lista propostas pendentes `[ ]` em `PROPOSALS.md` |
| `/aprovar Pxx` | Move proposta para `AUTONOMOUS_BACKLOG.md` e marca `[x]` |
| `/descartar Pxx` | Marca proposta como descartada `[-]` |
| `/pesquisar` | Dispara o Agente 1 (Scout econômico) |

### Release Gate & PR (GitHub CLI `gh` + Firebase App Distribution)
| Comando | Ação |
| --- | --- |
| `/pr` | Fecha o lote atual sob demanda, abre/atualiza PR e publica APK |
| `/aprovar_pr` | Faz squash-merge na `main` (sem `--delete-branch`), sincroniza o worktree e libera o loop |
| `/aprovar_pr <ajustes>` | Faz merge na `main` e enfileira follow-up prioritário no topo do backlog |
| `/revisar_pr <correção>` | Mantém o PR aberto, define status `fixing` e executa 1 correção imediata |
| `/reverter <Txx>` | Executa `git revert` de uma task do lote e atualiza PR + APK |

### Build & Consulta
| Comando | Ação |
| --- | --- |
| `/run` | Dispara 1 ciclo do loop (Builder + Portão + Reviewer) |
| `/build` | Dispara `build-and-publish.sh` (`eas` ou `firebase`) |
| `/ask <pergunta>` | Consulta somente leitura ao repositório via `agy` |

## Release Gate por lote e padrão de commits
- Configure `AUTO_BATCH_SIZE=3` em `~/.config/busao-auto.env` (padrão `3`). Quando o lote atinge esse tamanho ou o backlog zera, `scripts/auto/release-gate.mjs` faz push de `auto/improvements`, abre/atualiza PR via `gh`, envia o APK via `build-and-publish.sh`, grava `.auto-release-gate.json` (`awaiting_review`) e pausa o loop sem gastar cota até sua decisão no Telegram.
- **GitHub CLI (`gh`):** validado em `/usr/bin/gh` (`2.45.0`), autenticado como `tcr235` (SSH, escopo `repo`).
- **Regra de `git worktree`:** nunca usa `gh pr merge --delete-branch` porque `main` permanece checked out em `~/livebus`. O merge é feito com `--squash --subject "<english-title>"` seguido de `git fetch origin main && git reset --hard origin/main`.
- **Commits em inglês:** todos os commits gerados pela automação, títulos de PR e squash merge seguem **Conventional Commits em inglês** (`<type>(<scope>): <subject>`, imperativo, minúscula, `<= 72` caracteres, sem ponto final). `summary`, `capabilityAdded`, backlog, propostas e Telegram continuam em português.

## Fallback Role-Swap em 3 Níveis (Antigravity ↔ Claude Code CLI)
As cotas do Antigravity são reavaliadas a **cada ciclo**, então tudo volta automaticamente para o Antigravity assim que as janelas resetarem:
- **Nível 1 (`normal`):** Builder Gemini (`gemini-pro-orchestrator-neon`) → Reviewer Claude AGY (`claude-opus-5-5-medium`); Scout no Gemini (`gemini-4-neon-high`).
- **Nível 2 (`swap` — Claude AGY ou Gemini abaixo da reserva `15%/20%`, com Gemini ≥ `5%`):** Builder Claude Code (`AUTO_CLAUDE_BUILDER_MODEL=sonnet`, `AUTO_CLAUDE_BUILDER_EFFORT=medium`) → Reviewer Gemini (`AUTO_FALLBACK_REVIEWER_MODEL=gemini-4-neon-medium`).
- **Nível 3 (`claude_full` — Gemini abaixo de `AUTO_MIN_REVIEW_GEMINI_PCT=5%`):** Builder Claude Code (`sonnet/medium`) → Reviewer Claude Code (`AUTO_CLAUDE_REVIEWER_MODEL=opus`, `AUTO_CLAUDE_REVIEWER_EFFORT=medium`).
- **Scout:** continua no Gemini AGY enquanto acima de `15%/20%`; abaixo disso, cai para Claude Code (`AUTO_CLAUDE_SCOUT_MODEL=opus`, `AUTO_CLAUDE_SCOUT_EFFORT=medium`) com apenas `WebSearch,WebFetch`.

## Segurança
- O loop (`run-loop.mjs`), o Scout (`run-scout.mjs`) e os commits do bot recusam operar em `main`, `master` ou fora da branch isolada `auto/improvements`.
- Segredos ficam exclusivamente em `~/.config/busao-auto.env` (`chmod 600`), fora do Git.
- Locks (`flock -n` em `.auto-loop.lock`/`.auto-build.lock` e lock atômico `.auto-md.lock`) evitam execuções concorrentes e corrupção de Markdown.
