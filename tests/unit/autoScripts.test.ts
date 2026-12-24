import {
  addBacklogTask,
  appendCapability,
  appendProposals,
  approveProposal,
  approveProposalsBatch,
  buildReleasePrBody,
  buildReleasePrTitle,
  chunkTelegramMessage,
  classifyBucketGroup,
  createEmptyReleaseGate,
  detectAgyCapabilities,
  detectAgyQuotaError,
  discardProposal,
  discardProposalsBatch,
  escapeTelegramHtml,
  evaluateQuota,
  extractGateFailureSummary,
  formatActiveTaskStatus,
  formatFailureSnippet,
  formatTelegramHtml,
  getNextPendingTask,
  isQuotaErrorText,
  markReleaseGateAwaitingReview,
  markReleaseGateFixing,
  normalizeCommitMessage,
  parseBacklogTasks,
  parseEnvContent,
  parseProposalTargetArg,
  parseProposals,
  parseQuotaOutput,
  parseReviewerOutput,
  parseScoutOutput,
  parseTelegramCommand,
  recordTaskInReleaseGate,
  removeTaskFromReleaseGate,
  resolveLoopExecutionPlan,
  runReviewerWithRetry,
  shouldTriggerReleaseGate,
  summarizeGroupQuotas,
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

    it('extrai JSON real mesmo com chaves soltas {} antes dele na prosa', () => {
      const raw = [
        'Verifiquei o componente `{children}` e o estilo `{ color: theme.text }`.',
        '{"decision":"APPROVE","commitMessage":"feat(ui): error boundary","summary":"Aprovado.","capabilityAdded":"Error Boundary global","issues":[]}',
      ].join('\n');

      const result = parseReviewerOutput(raw);
      expect(result.ok).toBe(true);
      expect(result.value?.decision).toBe('APPROVE');
      expect(result.value?.commitMessage).toBe('feat(ui): error boundary');
    });

    it('ignora blocos cercados não-JSON e extrai o segundo bloco com decision válida', () => {
      const raw = [
        'Exemplo de trecho analisado:',
        '```tsx',
        'const style = { flex: 1 };',
        '```',
        'Revisão final:',
        '```json',
        '{"decision":"REQUEST_CHANGES","commitMessage":"fix(ui): adjust error view","summary":"Falta testID","capabilityAdded":null,"issues":["Adicionar testID"]}',
        '```',
      ].join('\n');

      const result = parseReviewerOutput(raw);
      expect(result.ok).toBe(true);
      expect(result.value?.decision).toBe('REQUEST_CHANGES');
      expect(result.value?.issues).toEqual(['Adicionar testID']);
    });

    it('desembrulha envelope JSON do agy (--output-format json --json-schema)', () => {
      const envelope = JSON.stringify({
        conversation_id: 'abc-123',
        status: 'SUCCESS',
        response: '{"decision":"APPROVE","commitMessage":"feat: ok","summary":"Ok","capabilityAdded":null,"issues":[]}',
        structured_output: {
          decision: 'APPROVE',
          commitMessage: 'feat(app): global error boundary',
          summary: 'Implementado corretamente.',
          capabilityAdded: 'Error Boundary global em src/app/_layout.tsx',
          issues: [],
        },
      });

      const result = parseReviewerOutput(envelope);
      expect(result.ok).toBe(true);
      expect(result.value?.decision).toBe('APPROVE');
      expect(result.value?.commitMessage).toBe('feat(app): global error boundary');
      expect(result.value?.capabilityAdded).toBe('Error Boundary global em src/app/_layout.tsx');
    });

    it('desembrulha envelope JSON do agy contendo JSON do Reviewer apenas em response string', () => {
      const envelope = JSON.stringify({
        status: 'SUCCESS',
        response: 'Análise concluída:\n```json\n{"decision":"APPROVE","commitMessage":"feat: ok","summary":"Ok","capabilityAdded":null,"issues":[]}\n```',
      });

      const result = parseReviewerOutput(envelope);
      expect(result.ok).toBe(true);
      expect(result.value?.decision).toBe('APPROVE');
    });

    it('desembrulha envelope NDJSON (stream-json) do agy com eventos init e result', () => {
      const ndjson = [
        JSON.stringify({ event: 'init', init: { model: 'gemini-4-neon-high' } }),
        JSON.stringify({ event: 'progress', text: 'Analisando diff...' }),
        JSON.stringify({
          event: 'result',
          result: {
            response: '{"decision":"REQUEST_CHANGES","commitMessage":"fix: review","summary":"Ajustar teste","capabilityAdded":null,"issues":["Cobrir botão retry"]}',
          },
        }),
      ].join('\n');

      const result = parseReviewerOutput(ndjson);
      expect(result.ok).toBe(true);
      expect(result.value?.decision).toBe('REQUEST_CHANGES');
      expect(result.value?.issues).toEqual(['Cobrir botão retry']);
    });

    it('rejeita saída vazia, JSON sem decision ou decision desconhecida', () => {
      expect(parseReviewerOutput('').ok).toBe(false);
      expect(parseReviewerOutput('sem json aqui').ok).toBe(false);
      expect(parseReviewerOutput('{"foo":"bar"}').ok).toBe(false);
      expect(parseReviewerOutput('{"decision":"MAYBE"}').ok).toBe(false);
    });
  });

  describe('runReviewerWithRetry e formatFailureSnippet', () => {
    it('retorna sucesso na primeira tentativa sem acionar retry', async () => {
      const invokeReviewer = jest.fn(async () => ({
        ok: true,
        exitCode: 0,
        stdout: '{"decision":"APPROVE","commitMessage":"feat: a","summary":"ok","capabilityAdded":null,"issues":[]}',
        stderr: '',
      }));
      const onRetry = jest.fn();

      const result = await runReviewerWithRetry({ invokeReviewer, onRetry });
      expect(result.ok).toBe(true);
      expect(result.attempts).toBe(1);
      expect(result.value?.decision).toBe('APPROVE');
      expect(invokeReviewer).toHaveBeenCalledTimes(1);
      expect(invokeReviewer).toHaveBeenCalledWith({ attempt: 1, strictRetry: false });
      expect(onRetry).not.toHaveBeenCalled();
    });

    it('faz 1 retry imediato com strictRetry=true quando a 1ª resposta vem vazia/inválida', async () => {
      const invokeReviewer = jest
        .fn()
        .mockResolvedValueOnce({
          ok: true,
          exitCode: 0,
          stdout: '',
          stderr: '',
        })
        .mockResolvedValueOnce({
          ok: true,
          exitCode: 0,
          stdout: '{"decision":"APPROVE","commitMessage":"feat: b","summary":"ok na 2a","capabilityAdded":null,"issues":[]}',
          stderr: '',
        });
      const onRetry = jest.fn();

      const result = await runReviewerWithRetry({ invokeReviewer, onRetry });
      expect(result.ok).toBe(true);
      expect(result.attempts).toBe(2);
      expect(result.value?.summary).toBe('ok na 2a');
      expect(invokeReviewer).toHaveBeenNthCalledWith(1, { attempt: 1, strictRetry: false });
      expect(invokeReviewer).toHaveBeenNthCalledWith(2, { attempt: 2, strictRetry: true });
      expect(onRetry).toHaveBeenCalledTimes(1);
    });

    it('falha limpo após 2 respostas inválidas do Reviewer', async () => {
      const invokeReviewer = jest.fn(async () => ({
        ok: true,
        exitCode: 0,
        stdout: 'texto sem json',
        stderr: 'warning',
      }));

      const result = await runReviewerWithRetry({ invokeReviewer });
      expect(result.ok).toBe(false);
      expect(result.isQuotaError).toBe(false);
      expect(result.attempts).toBe(2);
      expect(result.reason).toContain('JSON estruturado não encontrado');
      expect(invokeReviewer).toHaveBeenCalledTimes(2);
    });

    it('não faz retry quando erro é de cota', async () => {
      const invokeReviewer = jest.fn(async () => ({
        ok: false,
        exitCode: 1,
        isQuotaError: true,
        stdout: '',
        stderr: '429 RESOURCE_EXHAUSTED',
      }));
      const onRetry = jest.fn();

      const result = await runReviewerWithRetry({ invokeReviewer, onRetry });
      expect(result.ok).toBe(false);
      expect(result.isQuotaError).toBe(true);
      expect(result.attempts).toBe(1);
      expect(invokeReviewer).toHaveBeenCalledTimes(1);
      expect(onRetry).not.toHaveBeenCalled();
    });

    it('sanitiza e limita stderr/stdout em formatFailureSnippet', () => {
      const snippet = formatFailureSnippet('a'.repeat(700), 'erro\u0000\nfinal', 100);
      expect(snippet).toContain('stderr: erro\nfinal');
      expect(snippet).toContain(`stdout: ${'a'.repeat(100)}`);
      expect(snippet).not.toContain('\u0000');
      expect(formatFailureSnippet('', '')).toBe('(stdout e stderr vazios)');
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
      --json-schema   Enforce structured JSON schema
`;
      const caps = detectAgyCapabilities(help);
      expect(caps.hasPrintFlag).toBe(true);
      expect(caps.printFlag).toBe('-p');
      expect(caps.hasSandboxFlag).toBe(true);
      expect(caps.hasModeFlag).toBe(true);
      expect(caps.hasModelFlag).toBe(true);
      expect(caps.hasOutputFormatFlag).toBe(true);
      expect(caps.hasJsonSchemaFlag).toBe(true);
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

  describe('Release Gate, comandos Telegram e Conventional Commits em inglês', () => {
    it('transiciona estados idle -> awaiting_review -> fixing -> awaiting_review -> idle', () => {
      let gate = createEmptyReleaseGate('auto/improvements');
      expect(gate.status).toBe('idle');
      expect(gate.tasks).toHaveLength(0);

      gate = recordTaskInReleaseGate(
        gate,
        {
          id: 'T01',
          sha: '1111111abcdef',
          commitMessage: 'feat(app): add global error boundary',
          summary: 'Error boundary global implementado.',
        },
        '2026-12-23T14:00:00Z'
      );
      expect(shouldTriggerReleaseGate(gate, { batchSize: 3, pendingBacklogCount: 5 })).toEqual({
        trigger: false,
        reason: 'collecting',
      });

      gate = recordTaskInReleaseGate(gate, {
        id: 'T02',
        sha: '2222222abcdef',
        commitMessage: 'feat(ui): add legal info modal',
        summary: 'Modal sobre adicionado.',
      });
      gate = recordTaskInReleaseGate(gate, {
        id: 'T03',
        sha: '3333333abcdef',
        commitMessage: 'feat(app): add first-run onboarding',
        summary: 'Onboarding curto adicionado.',
      });
      expect(shouldTriggerReleaseGate(gate, { batchSize: 3, pendingBacklogCount: 4 })).toEqual({
        trigger: true,
        reason: 'batch_full',
      });

      gate = markReleaseGateAwaitingReview(
        gate,
        { prNumber: 12, prUrl: 'https://github.com/tcr235/livebus-rmr/pull/12' },
        '2026-12-23T14:05:00Z'
      );
      expect(gate.status).toBe('awaiting_review');
      expect(gate.prNumber).toBe(12);
      expect(buildReleasePrTitle(gate.tasks)).toBe('feat(app): deliver autonomous batch T01-T03');
      expect(buildReleasePrBody(gate)).toContain('T02');

      // Remover uma task específica
      const removed = removeTaskFromReleaseGate(gate, 'T02');
      expect(removed.ok).toBe(true);
      expect(removed.removedTask?.id).toBe('T02');
      gate = removed.gate;
      expect(gate.tasks.map((t) => t.id)).toEqual(['T01', 'T03']);

      // Solicitar revisão -> fixing -> conclui correção dispara atualização imediata
      gate = markReleaseGateFixing(gate, '2026-12-23T14:10:00Z');
      expect(gate.status).toBe('fixing');
      gate = recordTaskInReleaseGate(gate, {
        id: 'T09',
        sha: '4444444abcdef',
        commitMessage: 'fix(ui): adjust modal spacing',
        summary: 'Padding ajustado no modal.',
      });
      expect(shouldTriggerReleaseGate(gate, { batchSize: 3, pendingBacklogCount: 4 })).toEqual({
        trigger: true,
        reason: 'revision_complete',
      });

      // Backlog vazio também dispara o Release Gate mesmo com < batchSize
      const single = recordTaskInReleaseGate(createEmptyReleaseGate(), {
        id: 'T10',
        sha: '5555555abcdef',
        commitMessage: 'fix(routing): handle midnight wrap',
        summary: 'Ajuste virada de meia-noite.',
      });
      expect(buildReleasePrTitle(single.tasks)).toBe('fix(routing): handle midnight wrap');
      expect(shouldTriggerReleaseGate(single, { batchSize: 3, pendingBacklogCount: 0 })).toEqual({
        trigger: true,
        reason: 'backlog_empty',
      });
      expect(createEmptyReleaseGate().status).toBe('idle');
    });

    it('faz parsing de comandos do Telegram incluindo texto livre sem /', () => {
      expect(parseTelegramCommand('/aprovar_pr')).toEqual({
        isCommand: true,
        cmd: '/aprovar_pr',
        arg: '',
        raw: '/aprovar_pr',
      });
      expect(parseTelegramCommand('/aprovar_pr@BusaoBot Aumentar fonte do botão')).toEqual({
        isCommand: true,
        cmd: '/aprovar_pr',
        arg: 'Aumentar fonte do botão',
        raw: '/aprovar_pr@BusaoBot Aumentar fonte do botão',
      });
      expect(parseTelegramCommand('/revisar_pr Corrigir contraste no modo escuro')).toEqual({
        isCommand: true,
        cmd: '/revisar_pr',
        arg: 'Corrigir contraste no modo escuro',
        raw: '/revisar_pr Corrigir contraste no modo escuro',
      });
      expect(parseTelegramCommand('/reverter T02')).toEqual({
        isCommand: true,
        cmd: '/reverter',
        arg: 'T02',
        raw: '/reverter T02',
      });
      expect(parseTelegramCommand('oi tudo bem?').isCommand).toBe(false);
    });

    it('suporta tarefas com titlePrefix no backlog e preserva o rótulo ao atualizar status', () => {
      const base = '# Backlog\n\n- [x] **T08**: Feedback.\n';
      const added = addBacklogTask(base, 'Aumentar área de toque do botão', {
        position: 'top',
        titlePrefix: 'Ajustes pós-PR #12',
      });
      expect(added.ok).toBe(true);
      expect(added.taskId).toBe('T09');
      expect(added.markdown).toContain('- [ ] **T09 — Ajustes pós-PR #12:** Aumentar área de toque do botão');
      expect(getNextPendingTask(added.markdown)?.id).toBe('T09');

      const done = updateTaskStatus(added.markdown, 'T09', 'done');
      expect(done.ok).toBe(true);
      expect(done.markdown).toContain('- [x] **T09 — Ajustes pós-PR #12:** Aumentar área de toque do botão');
    });

    it('normaliza e valida Conventional Commits em inglês (limite 72 chars, sem ponto final, fallback)', () => {
      expect(normalizeCommitMessage('Feat(App): Add global error boundary.', 'T01')).toBe(
        'feat(app): add global error boundary'
      );
      expect(
        normalizeCommitMessage(
          'feat(routing): implement a very long descriptive message that exceeds seventy two characters easily',
          'T02'
        ).length
      ).toBeLessThanOrEqual(72);
      expect(normalizeCommitMessage('Added error boundary without type', 'T03')).toBe(
        'chore(auto): complete T03'
      );
      expect(normalizeCommitMessage('', 'T04')).toBe('chore(auto): complete T04');
      expect(normalizeCommitMessage('fix(map): prevent crash on null bbox.\nextra body', 'T05')).toBe(
        'fix(map): prevent crash on null bbox'
      );
    });

    it('colapsa notas multilinha em updateTaskStatus e prioriza erro real em extractGateFailureSummary', () => {
      const backlog = '# Backlog\n\n- [ ] **T04**: Hardening Android.\n';
      const blocked = updateTaskStatus(backlog, 'T04', 'blocked', 'linha 1\n\nlinha 2\n  linha 3');
      expect(blocked.ok).toBe(true);
      expect(blocked.markdown).toContain('- [!] **T04**: Hardening Android. _(nota: linha 1 linha 2 linha 3)_');

      const jestOutput = [
        'pnpm test:unit (exit 1):',
        '',
        '> busao-rmr@1.0.0 test:unit',
        '> jest --selectProjects unit',
        '',
        'PASS unit tests/unit/a.test.ts',
        'PASS unit tests/unit/b.test.ts',
        'PASS unit tests/unit/c.test.ts',
        'PASS unit tests/unit/d.test.ts',
        'PASS unit tests/unit/e.test.ts',
        'PASS unit tests/unit/f.test.ts',
        'Summary of all failing tests',
        'FAIL tests/unit/addressGeocoding.test.ts',
        '  signal=SIGSEGV, exitCode=null',
      ].join('\n');

      const summary = extractGateFailureSummary(jestOutput, 220);
      expect(summary).toContain('pnpm test:unit (exit 1):');
      expect(summary).toContain('FAIL tests/unit/addressGeocoding.test.ts');
      expect(summary).toContain('SIGSEGV');
      expect(summary).not.toContain('PASS unit tests/unit/a.test.ts');
    });
  });

  describe('formatTelegramHtml e escapeTelegramHtml', () => {
    it('converte headings, negrito, código inline e blocos cercados preservando comandos clicáveis', () => {
      const input = [
        '## Busão RMR — Status & PR',
        '',
        'Use /aprovar_pr <ajustes> ou /reverter <Txx>.',
        'Arquivo: `src/app/_layout.tsx` (**não** alterar `**raw**`).',
        '',
        '```ts',
        'if (a < b && c > d) console.log("ok");',
        '```',
      ].join('\n');

      const html = formatTelegramHtml(input);
      expect(html).toContain('<b>Busão RMR — Status &amp; PR</b>');
      expect(html).toContain('Use /aprovar_pr &lt;ajustes&gt; ou /reverter &lt;Txx&gt;.');
      expect(html).toContain('<code>src/app/_layout.tsx</code>');
      expect(html).toContain('<b>não</b>');
      expect(html).toContain('<code>**raw**</code>');
      expect(html).toContain('<pre>if (a &lt; b &amp;&amp; c &gt; d) console.log("ok");</pre>');
      expect(escapeTelegramHtml('a < b & c > d')).toBe('a &lt; b &amp; c &gt; d');
      expect(formatTelegramHtml('')).toBe('');
    });
  });

  describe('formatActiveTaskStatus', () => {
    it('formata task ativa com etapa, tempo decorrido e descrição truncada', () => {
      const nowMs = new Date('2026-12-23T20:15:00Z').getTime();
      const longDesc = 'Implementar resiliência de rede com `AbortController`, timeout explícito e cache LRU completo para todas as chamadas HTTP.';
      const res = formatActiveTaskStatus(
        {
          id: 'T07',
          description: longDesc,
          stage: 'Builder',
          pid: 12345,
          startedAt: '2026-12-23T20:03:00Z',
        },
        { isPidAlive: () => true, nowMs, maxDescLen: 80 }
      );
      expect(res.active).toBe(true);
      expect(res.text).toContain('**Em andamento:** **T07** — Builder (há 12 min)');
      expect(res.text).toContain('AbortController');
      expect(res.text).not.toContain('`');
      expect(res.text?.endsWith('...')).toBe(true);

      const hoursRes = formatActiveTaskStatus(
        {
          id: 'T08',
          description: 'Curta',
          stage: 'Reviewer',
          pid: 12345,
          startedAt: '2026-12-23T19:00:00Z',
        },
        { isPidAlive: () => true, nowMs }
      );
      expect(hoursRes.text).toContain('(há 1h 15min)');
    });

    it('ignora task ausente ou com PID encerrado (estado obsoleto)', () => {
      expect(formatActiveTaskStatus(null)).toEqual({ active: false, text: null });
      expect(
        formatActiveTaskStatus(
          { id: 'T07', pid: 99999, stage: 'Builder' },
          { isPidAlive: () => false }
        )
      ).toEqual({ active: false, text: null });
    });
  });

  describe('detectAgyQuotaError', () => {
    it('não gera falso positivo quando execução bem-sucedida menciona HTTP 429 ou rate limit', () => {
      expect(
        detectAgyQuotaError({
          ok: true,
          exitCode: 0,
          stdout: 'Implementado backoff leve para HTTP 429 e rate limit com testes unitários.',
          stderr: '',
        })
      ).toBe(false);

      expect(
        detectAgyQuotaError({
          ok: true,
          exitCode: 0,
          stdout: JSON.stringify({ status: 'SUCCESS', response: 'Added HTTP 429 retry test' }),
          stderr: '',
        })
      ).toBe(false);
    });

    it('detecta erro real de cota em falha, stderr com stdout vazio ou envelope JSON de erro', () => {
      expect(
        detectAgyQuotaError({
          ok: false,
          exitCode: 1,
          stdout: '',
          stderr: 'ERROR: RESOURCE_EXHAUSTED (HTTP 429)',
        })
      ).toBe(true);

      expect(
        detectAgyQuotaError({
          ok: false,
          exitCode: 2,
          stdout: 'Quota exceeded for current window',
          stderr: '',
        })
      ).toBe(true);

      expect(
        detectAgyQuotaError({
          ok: true,
          exitCode: 0,
          stdout: '',
          stderr: 'quota exceeded, please try later',
        })
      ).toBe(true);

      expect(
        detectAgyQuotaError({
          ok: true,
          exitCode: 0,
          stdout: JSON.stringify({ status: 'ERROR', error: 'RESOURCE_EXHAUSTED' }),
          stderr: '',
        })
      ).toBe(true);
    });
  });

  describe('parseProposalTargetArg, approveProposalsBatch e discardProposalsBatch', () => {
    const sampleProposals = [
      '# Propostas',
      '',
      '- [x] **P01**: Já aprovada.',
      '- [ ] **P02**: Alerta de desembarque.',
      '- [-] **P03**: Já descartada.',
      '- [ ] **P04**: Modo alto contraste.',
      '- [ ] **P05**: Compartilhar ETA.',
      '',
    ].join('\n');

    const sampleBacklog = ['# Backlog', '', '- [x] **T08**: Feedback.', ''].join('\n');

    it('interpreta todas, listas deduplicadas e entradas inválidas', () => {
      expect(parseProposalTargetArg('todas')).toEqual({ mode: 'all', ids: [] });
      expect(parseProposalTargetArg('ALL')).toEqual({ mode: 'all', ids: [] });
      expect(parseProposalTargetArg('*')).toEqual({ mode: 'all', ids: [] });
      expect(parseProposalTargetArg('P01')).toEqual({ mode: 'ids', ids: ['P01'] });
      expect(parseProposalTargetArg('p01, P02 P01')).toEqual({ mode: 'ids', ids: ['P01', 'P02'] });
      expect(parseProposalTargetArg('')).toEqual({ mode: 'invalid', ids: [] });
      expect(parseProposalTargetArg('invalido')).toEqual({ mode: 'invalid', ids: [] });
    });

    it('aprova todas as pendentes em ordem e ignora já processadas', () => {
      const res = approveProposalsBatch(sampleProposals, sampleBacklog, 'todas');
      expect(res.ok).toBe(true);
      expect(res.approved.map((a) => `${a.proposalId}->${a.taskId}`)).toEqual([
        'P02->T09',
        'P04->T10',
        'P05->T11',
      ]);
      expect(res.proposalsMd).toContain('- [x] **P02**:');
      expect(res.proposalsMd).toContain('- [x] **P04**:');
      expect(res.proposalsMd).toContain('- [x] **P05**:');
      expect(res.proposalsMd).toContain('- [-] **P03**:');

      const empty = approveProposalsBatch(res.proposalsMd, res.backlogMd, 'todas');
      expect(empty.ok).toBe(false);
      expect(empty.reason).toContain('Nenhuma proposta pendente');
    });

    it('aprova subconjunto específico e descarta em lote', () => {
      const subset = approveProposalsBatch(sampleProposals, sampleBacklog, 'P02 P05');
      expect(subset.ok).toBe(true);
      expect(subset.approved.map((a) => a.proposalId)).toEqual(['P02', 'P05']);
      expect(subset.proposalsMd).toContain('- [ ] **P04**:');

      const discarded = discardProposalsBatch(sampleProposals, 'todas');
      expect(discarded.ok).toBe(true);
      expect(discarded.discarded).toEqual(['P02', 'P04', 'P05']);
      expect(discarded.proposalsMd).toContain('- [-] **P02**:');
      expect(discarded.proposalsMd).toContain('- [-] **P04**:');
      expect(discarded.proposalsMd).toContain('- [-] **P05**:');

      const discSubset = discardProposalsBatch(sampleProposals, 'P02 P04');
      expect(discSubset.ok).toBe(true);
      expect(discSubset.discarded).toEqual(['P02', 'P04']);
      expect(discSubset.proposalsMd).toContain('- [ ] **P05**:');
    });
  });

  describe('Role-Swap Fallback (Gemini <-> Claude Code)', () => {
    const makeParsed = (gemini5h: number, geminiWeek: number, claude5h: number, claudeWeek: number) => ({
      ok: true,
      format: 'json' as const,
      sessionPct: Math.min(gemini5h, claude5h),
      weeklyPct: Math.min(geminiWeek, claudeWeek),
      buckets: [
        { id: 'gemini-5h', group: 'Gemini Models', window: 'session' as const, remainingPct: gemini5h, resetTime: null },
        { id: 'gemini-weekly', group: 'Gemini Models', window: 'weekly' as const, remainingPct: geminiWeek, resetTime: null },
        { id: '3p-5h', group: 'Claude and GPT models', window: 'session' as const, remainingPct: claude5h, resetTime: null },
        { id: '3p-weekly', group: 'Claude and GPT models', window: 'weekly' as const, remainingPct: claudeWeek, resetTime: null },
      ],
      rawSummary: 'mock',
    });

    it('separa buckets por grupo Gemini e Claude AGY', () => {
      expect(classifyBucketGroup({ group: 'Gemini Models', id: 'gemini-5h' })).toBe('gemini');
      expect(classifyBucketGroup({ group: 'Claude and GPT models', id: '3p-weekly' })).toBe('claude');
      expect(classifyBucketGroup({ group: 'Other', id: 'misc' })).toBe('other');

      const groups = summarizeGroupQuotas(makeParsed(80, 50, 10, 30));
      expect(groups.gemini).toEqual({ sessionPct: 80, weeklyPct: 50 });
      expect(groups.claude).toEqual({ sessionPct: 10, weeklyPct: 30 });
    });

    it('mantém modo normal quando ambos os grupos estão acima da reserva', () => {
      const plan = resolveLoopExecutionPlan(makeParsed(60, 48, 100, 32), {
        claudeSwapEnabled: true,
        builderModel: 'gemini-pro-orchestrator-neon',
        reviewerModel: 'claude-opus-5-5-medium',
        scoutModel: 'gemini-4-neon-high',
      });
      expect(plan.ok).toBe(true);
      expect(plan.mode).toBe('normal');
      expect(plan.builder).toEqual({ provider: 'agy', model: 'gemini-pro-orchestrator-neon', effort: null });
      expect(plan.reviewer).toEqual({ provider: 'agy', model: 'claude-opus-5-5-medium', effort: null });
      expect(plan.scout).toEqual({ provider: 'agy', model: 'gemini-4-neon-high', effort: null });
    });

    it('ativa modo Swap (Claude Code -> Gemini) mantendo Scout no AGY enquanto Gemini tiver reserva', () => {
      const claudeLow = resolveLoopExecutionPlan(makeParsed(50, 40, 10, 18), {
        claudeSwapEnabled: true,
        scoutModel: 'gemini-4-neon-high',
        claudeBuilderModel: 'sonnet',
        claudeBuilderEffort: 'medium',
        claudeScoutModel: 'opus',
        claudeScoutEffort: 'medium',
        swapReviewerModel: 'gemini-4-neon-medium',
      });
      expect(claudeLow.ok).toBe(true);
      expect(claudeLow.mode).toBe('swap');
      expect(claudeLow.builder).toEqual({ provider: 'claude', model: 'sonnet', effort: 'medium' });
      expect(claudeLow.reviewer).toEqual({ provider: 'agy', model: 'gemini-4-neon-medium', effort: null });
      expect(claudeLow.scout).toEqual({ provider: 'agy', model: 'gemini-4-neon-high', effort: null });

      const geminiLow = resolveLoopExecutionPlan(makeParsed(12, 40, 80, 60), {
        claudeSwapEnabled: true,
        minSessionPct: 15,
        minReviewSessionPct: 5,
        claudeScoutModel: 'opus',
        claudeScoutEffort: 'medium',
        swapReviewerModel: 'gemini-4-neon-medium',
      });
      expect(geminiLow.ok).toBe(true);
      expect(geminiLow.mode).toBe('swap');
      expect(geminiLow.swapReason).toContain('Gemini abaixo da reserva');
      expect(geminiLow.scout).toEqual({ provider: 'claude', model: 'opus', effort: 'medium' });
    });

    it('ativa Nível 3 (claude_full) quando Gemini cai abaixo da reserva de review e volta ao normal após reset', () => {
      const fullClaude = resolveLoopExecutionPlan(makeParsed(3, 40, 10, 18), {
        claudeSwapEnabled: true,
        minReviewSessionPct: 5,
        claudeBuilderModel: 'sonnet',
        claudeBuilderEffort: 'medium',
        claudeReviewerModel: 'opus',
        claudeReviewerEffort: 'medium',
        claudeScoutModel: 'opus',
        claudeScoutEffort: 'medium',
      });
      expect(fullClaude.ok).toBe(true);
      expect(fullClaude.mode).toBe('claude_full');
      expect(fullClaude.builder).toEqual({ provider: 'claude', model: 'sonnet', effort: 'medium' });
      expect(fullClaude.reviewer).toEqual({ provider: 'claude', model: 'opus', effort: 'medium' });
      expect(fullClaude.scout).toEqual({ provider: 'claude', model: 'opus', effort: 'medium' });

      // Após reset das cotas no Antigravity, volta automaticamente ao modo normal
      const recovered = resolveLoopExecutionPlan(makeParsed(95, 90, 100, 85), {
        claudeSwapEnabled: true,
        builderModel: 'gemini-pro-orchestrator-neon',
        reviewerModel: 'claude-opus-5-5-medium',
        scoutModel: 'gemini-4-neon-high',
      });
      expect(recovered.mode).toBe('normal');
      expect(recovered.builder?.provider).toBe('agy');
      expect(recovered.reviewer?.provider).toBe('agy');
      expect(recovered.scout?.provider).toBe('agy');
    });

    it('bloqueia quando Swap está desativado e alguma cota cai abaixo da reserva', () => {
      const swapOff = resolveLoopExecutionPlan(makeParsed(50, 40, 10, 18), {
        claudeSwapEnabled: false,
      });
      expect(swapOff.ok).toBe(false);
      expect(swapOff.exitCode).toBe(2);
      expect(swapOff.mode).toBe('blocked');
      expect(swapOff.scout).toEqual({ provider: 'agy', model: null, effort: null });

      const bothOff = resolveLoopExecutionPlan(makeParsed(3, 40, 10, 18), {
        claudeSwapEnabled: false,
      });
      expect(bothOff.ok).toBe(false);
      expect(bothOff.exitCode).toBe(2);
      expect(bothOff.scout).toBeNull();
    });
  });
});
