# Automação Local v2 — Busão RMR (`livebus`)

Infraestrutura autônoma local com **3 agentes** (Scout + Builder + Reviewer), controle remoto privado via **Telegram**, inventário incremental econômico (`docs/CAPABILITIES.md`) e pipeline de **build/envio de APK** Android. Zero dependências externas no `package.json`.

## Diagnóstico da CLI `agy` neste ambiente

No momento da criação desta infraestrutura, o binário **`agy`** ainda **não estava instalado** neste host (apenas o app gráfico Antigravity IDE em `/usr/bin/antigravity` e `/home/thiago/Antigravity-x64/antigravity`).

- **Node.js:** o shell padrão apontava para `v18.20.8`, mas o **Node `v22.23.5`** está instalado em `~/.nvm/versions/node/v22.23.5/bin/node`. Todos os wrappers (`cron-wrapper.sh`, `build-and-publish.sh`, `install-local.sh`) priorizam automaticamente o Node `v22*`.
- **Detecção dinâmica de flags do `agy`:** `agy-client.mjs` executa `agy --help` em runtime (com cache por processo) e adapta automaticamente as flags suportadas (`-p`/`--print`/`--prompt`, `--sandbox`, `--mode auto|plan`, `--model`, `--effort`, `--output-format`).
- **Parser resiliente de cota (`check-quota.mjs`):** tenta `agy usage --json` (fallback para `--output-format json`, `agy usage` textual e `agy -p "/usage"`). Suporta `command.data.groups[].buckets[]` (`remaining_fraction` float), NDJSON `stream-json`, JSON plano `{ session, weekly }` e fallback textual por percentual. Quando `agy` não está instalado, retorna exit code `3` com instrução clara.

### Pré-requisito único (instalar e autenticar `agy`)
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

| Comando | Ação |
| --- | --- |
| `/help` | Lista todos os comandos |
| `/status` | Branch, estado (ativo/pausado), contagem do backlog e cota |
| `/add <tarefa>` | Adiciona tarefa `[ ]` ao fim de `AUTONOMOUS_BACKLOG.md` |
| `/top <tarefa>` | Adiciona tarefa `[ ]` no topo da fila (prioridade máxima) |
| `/propostas` | Lista propostas pendentes `[ ]` em `PROPOSALS.md` |
| `/aprovar Pxx` | Move proposta para `AUTONOMOUS_BACKLOG.md` e marca `[x]` |
| `/descartar Pxx` | Marca proposta como descartada `[-]` |
| `/pesquisar` | Dispara o Agente 1 (Scout econômico) |
| `/run` | Dispara 1 ciclo do loop (Builder + Portão + Reviewer) |
| `/build` | Dispara `build-and-publish.sh` (`eas` ou `firebase`) |
| `/ask <pergunta>` | Consulta somente leitura ao repositório via `agy` |
| `/pause` | Cria `.auto-loop.paused` (pausa loop e scout) |
| `/resume` | Remove `.auto-loop.paused` |

## Segurança
- O loop (`run-loop.mjs`), o Scout (`run-scout.mjs`) e os commits do bot recusam operar em `main`, `master` ou fora da branch isolada `auto/improvements`.
- Segredos ficam exclusivamente em `~/.config/busao-auto.env` (`chmod 600`), fora do Git.
- Locks (`flock -n` em `.auto-loop.lock`/`.auto-build.lock` e lock atômico `.auto-md.lock`) evitam execuções concorrentes e corrupção de Markdown.
