import {
  addBacklogTask,
  appendCapability,
  appendProposals,
  approveProposal,
  chunkTelegramMessage,
  detectAgyCapabilities,
  discardProposal,
  evaluateQuota,
  getNextPendingTask,
  isQuotaErrorText,
  parseBacklogTasks,
  parseEnvContent,
  parseProposals,
  parseQuotaOutput,
  parseReviewerOutput,
  parseScoutOutput,
  updateTaskStatus,
  validateAutomationBranch,
} from '../../scripts/auto/auto-lib';

describe('scripts/auto/auto-lib — utilitários de automação v2', () => {
  describe('parseReviewerOutput', () => {
    it('faz parsing de JSON limpo com APPROVE', () => {
      const raw = JSON.stringify({
        decision: 'APPROVE',
        commitMessage: 'feat(ui): add global error boundary',
        summary: 'Adicionado error boundary com recuperação.',
        capabilityAdded: 'Error Boundary global em src/app/_layout.tsx.',
        issues: [],
      });
      const result = parseReviewerOutput(raw);
      expect(result.ok).toBe(true);
      expect(result.value).toEqual({
        decision: 'APPROVE',
        commitMessage: 'feat(ui): add global error boundary',
        summary: 'Adicionado error boundary com recuperação.',
        capabilityAdded: 'Error Boundary global em src/app/_layout.tsx.',
        issues: [],
      });
    });

    it('extrai JSON cercado em bloco markdown com REQUEST_CHANGES e capabilityAdded null', () => {
      const raw = [
        'Segue minha revisão:',
        '```json',
        '{',
        '  "decision": "REQUEST_CHANGES",',
        '  "commitMessage": "feat(about): add legal modal",',
        '  "summary": "Falta link do Grande Recife.",',
        '  "capabilityAdded": null,',
        '  "issues": ["Incluir link granderecife.pe.gov.br", "Adicionar testID"]',
        '}',
        '```',
      ].join('\n');

      const result = parseReviewerOutput(raw);
      expect(result.ok).toBe(true);
      expect(result.value?.decision).toBe('REQUEST_CHANGES');
      expect(result.value?.capabilityAdded).toBeNull();
      expect(result.value?.issues).toHaveLength(2);
    });

    it('extrai JSON embutido em prosa', () => {
      const raw =
        'Tudo certo com o diff. {"decision":"APPROVE","commitMessage":"chore: refactor","summary":"Ok","capabilityAdded":null,"issues":[]} Obrigado.';
      const result = parseReviewerOutput(raw);
      expect(result.ok).toBe(true);
      expect(result.value?.decision).toBe('APPROVE');
    });

    it('rejeita JSON inválido ou decision desconhecida', () => {
      expect(parseReviewerOutput('sem json aqui').ok).toBe(false);
      expect(parseReviewerOutput('{"decision":"MAYBE"}').ok).toBe(false);
    });
  });

  describe('parseQuotaOutput e evaluateQuota', () => {
    it('lê formato oficial agy usage --json (command.data.groups[].buckets[])', () => {
      const payload = JSON.stringify({
        command: {
          data: {
            groups: [
              {
                id: 'gemini',
                buckets: [
                  {
                    id: 'gemini-session-5h',
                    remaining_fraction: 0.724,
                    reset_time: '2026-12-23T18:00:00Z',
                  },
                  {
                    id: 'gemini-weekly-7d',
                    remaining_fraction: 0.55,
                    reset_time: '2026-12-28T00:00:00Z',
                  },
                ],
              },
            ],
          },
        },
      });

      const parsed = parseQuotaOutput(payload);
      expect(parsed.ok).toBe(true);
      expect(parsed.format).toBe('json');
      expect(parsed.sessionPct).toBe(72.4);
      expect(parsed.weeklyPct).toBe(55);

      const evaluation = evaluateQuota(parsed, { minSessionPct: 15, minWeeklyPct: 20 });
      expect(evaluation.ok).toBe(true);
      expect(evaluation.exitCode).toBe(0);
    });

    it('lê NDJSON stream-json (command_result + result)', () => {
      const line1 = JSON.stringify({ type: 'command_result', command: { data: { buckets: [] } } });
      const line2 = JSON.stringify({
        type: 'result',
        command: {
          data: {
            groups: [
              {
                id: 'default',
                buckets: [
                  { id: 'session', remaining_fraction: 0.1 },
                  { id: 'weekly', remaining_fraction: 0.8 },
                ],
              },
            ],
          },
        },
      });

      const parsed = parseQuotaOutput(`${line1}\n${line2}`);
      expect(parsed.ok).toBe(true);
      expect(parsed.format).toBe('stream-json');
      expect(parsed.sessionPct).toBe(10);
      expect(parsed.weeklyPct).toBe(80);

      const evaluation = evaluateQuota(parsed, { minSessionPct: 15, minWeeklyPct: 20 });
      expect(evaluation.ok).toBe(false);
      expect(evaluation.status).toBe('low_quota');
      expect(evaluation.exitCode).toBe(2);
    });

    it('lê JSON plano e bloqueia quando cota semanal está baixa', () => {
      const parsed = parseQuotaOutput('{"sessionPct": 60, "weeklyPct": 12}');
      expect(parsed.ok).toBe(true);
      expect(parsed.format).toBe('json-flat');
      const evaluation = evaluateQuota(parsed, { minSessionPct: 15, minWeeklyPct: 20 });
      expect(evaluation.exitCode).toBe(2);
    });

    it('faz fallback textual e retorna exitCode 1 para saída irreconhecível', () => {
      const textParsed = parseQuotaOutput('Session limit: 42% remaining\nWeekly limit: 81% remaining');
      expect(textParsed.ok).toBe(true);
      expect(textParsed.format).toBe('text');
      expect(textParsed.sessionPct).toBe(42);
      expect(textParsed.weeklyPct).toBe(81);

      const badParsed = parseQuotaOutput('unexpected garbage output');
      expect(badParsed.ok).toBe(false);
      expect(evaluateQuota(badParsed).exitCode).toBe(1);
    });

    it('detecta mensagens de erro de cota/rate limit', () => {
      expect(isQuotaErrorText('Error 429: RESOURCE_EXHAUSTED')).toBe(true);
      expect(isQuotaErrorText('Rate limit exceeded, retry later')).toBe(true);
      expect(isQuotaErrorText('TypeScript syntax error on line 10')).toBe(false);
    });
  });

  describe('Backlog e Propostas', () => {
    const sampleBacklog = [
      '# Backlog',
      '',
      '## Fila Priorizada',
      '',
      '- [x] **T01**: Error boundary.',
      '- [ ] **T02**: Modal sobre.',
      '- [ ] **T03**: Onboarding.',
      '',
    ].join('\n');

    it('lista tarefas, encontra próxima pendente e atualiza status para [x] e [!]', () => {
      const tasks = parseBacklogTasks(sampleBacklog);
      expect(tasks).toHaveLength(3);
      expect(getNextPendingTask(sampleBacklog)?.id).toBe('T02');

      const done = updateTaskStatus(sampleBacklog, 'T02', 'done');
      expect(done.ok).toBe(true);
      expect(done.markdown).toContain('- [x] **T02**: Modal sobre.');
      expect(getNextPendingTask(done.markdown)?.id).toBe('T03');

      const blocked = updateTaskStatus(done.markdown, 'T03', 'blocked', 'falhou lint');
      expect(blocked.ok).toBe(true);
      expect(blocked.markdown).toContain('- [!] **T03**: Onboarding. _(nota: falhou lint)_');
      expect(getNextPendingTask(blocked.markdown)).toBeNull();
    });

    it('adiciona tarefa no fim e no topo com numeração sequencial', () => {
      const bottom = addBacklogTask(sampleBacklog, 'Nova no fim', { position: 'bottom' });
      expect(bottom.ok).toBe(true);
      expect(bottom.taskId).toBe('T04');
      expect(bottom.markdown).toContain('- [ ] **T04**: Nova no fim');

      const top = addBacklogTask(bottom.markdown, 'Urgente no topo', { position: 'top' });
      expect(top.ok).toBe(true);
      expect(top.taskId).toBe('T05');
      expect(getNextPendingTask(top.markdown)?.id).toBe('T05');
    });

    it('gerencia propostas do Scout: append, aprovar (movendo ao backlog) e descartar', () => {
      const initialProposals = '# Propostas\n\n## Propostas\n';
      const appended = appendProposals(initialProposals, [
        { title: 'Alerta de embarque', description: 'Avisar quando estiver a 2 paradas.' },
        { title: 'Modo economia', description: 'Reduzir animações com bateria baixa.' },
      ]);
      expect(appended.ok).toBe(true);
      expect(appended.added).toHaveLength(2);
      expect(parseProposals(appended.markdown).map((p) => p.id)).toEqual(['P01', 'P02']);

      const approved = approveProposal(appended.markdown, sampleBacklog, 'P01');
      expect(approved.ok).toBe(true);
      expect(approved.taskId).toBe('T04');
      expect(approved.proposalsMd).toContain('- [x] **P01**:');
      expect(approved.backlogMd).toContain('- [ ] **T04**: Alerta de embarque — Avisar quando estiver a 2 paradas.');

      // Não aprova duas vezes
      expect(approveProposal(approved.proposalsMd, approved.backlogMd, 'P01').ok).toBe(false);

      const discarded = discardProposal(approved.proposalsMd, 'P02');
      expect(discarded.ok).toBe(true);
      expect(discarded.proposalsMd).toContain('- [-] **P02**:');
    });

    it('faz parsing da saída JSON do Scout', () => {
      const parsed = parseScoutOutput(
        '```json\n{"proposals":[{"title":"A","description":"Desc A"}]}\n```'
      );
      expect(parsed.ok).toBe(true);
      expect(parsed.proposals).toEqual([{ title: 'A', description: 'Desc A' }]);
    });
  });

  describe('Utilitários de segurança e capacidades', () => {
    it('valida branch isolada e rejeita main/master/HEAD', () => {
      expect(validateAutomationBranch('main').ok).toBe(false);
      expect(validateAutomationBranch('master').ok).toBe(false);
      expect(validateAutomationBranch('HEAD').ok).toBe(false);
      expect(validateAutomationBranch('feature/other').ok).toBe(false);
      expect(validateAutomationBranch('auto/improvements').ok).toBe(true);
    });

    it('detecta flags suportadas a partir do texto de ajuda do agy', () => {
      const help = `
Usage: agy [flags] [command]
Commands:
  usage   Check remaining quotas
Flags:
  -p, --print       Run headless prompt
      --sandbox     Enable terminal sandbox
      --mode        Execution mode (auto, plan)
      --model       Model name
      --output-format Format (text, json)
`;
      const caps = detectAgyCapabilities(help);
      expect(caps.hasPrintFlag).toBe(true);
      expect(caps.printFlag).toBe('-p');
      expect(caps.hasSandboxFlag).toBe(true);
      expect(caps.hasModeFlag).toBe(true);
      expect(caps.hasModelFlag).toBe(true);
      expect(caps.hasOutputFormatFlag).toBe(true);
      expect(caps.hasUsageSubcommand).toBe(true);
      expect(caps.hasEffortFlag).toBe(false);
    });

    it('faz append em docs/CAPABILITIES.md e chunk de mensagens Telegram', () => {
      const updated = appendCapability('# Cap\n\n## Evolução Recente\n', 'Novo modal Sobre', '2026-12-23');
      expect(updated).toContain('- 2026-12-23: Novo modal Sobre');

      const longMsg = `${'Linha de teste '.repeat(300)}\n${'Segunda parte '.repeat(300)}`;
      const chunks = chunkTelegramMessage(longMsg, 3800);
      expect(chunks.length).toBeGreaterThan(1);
      for (const chunk of chunks) {
        expect(chunk.length).toBeLessThanOrEqual(3800);
      }

      const env = parseEnvContent('# comentário\nTELEGRAM_BOT_TOKEN="abc123"\nAUTO_MIN_SESSION_PCT=15\n');
      expect(env).toEqual({
        TELEGRAM_BOT_TOKEN: 'abc123',
        AUTO_MIN_SESSION_PCT: '15',
      });
    });
  });
});
