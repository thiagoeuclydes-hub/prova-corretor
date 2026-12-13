import { useMemo, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Eye,
  FileSpreadsheet,
  Printer,
  Search,
  Trash2,
  TrendingUp,
  Users,
  X,
} from 'lucide-react';
import type { Exam, ExamResult } from '../types';

interface ExamReportTabProps {
  exams: Exam[];
  activeExam: Exam;
  results: ExamResult[];
  onSelectExam: (examId: string) => void;
  onDeleteResult: (resultId: string) => Promise<void>;
  onClearExamResults: (examId: string) => Promise<void>;
  onNotify: (msg: string, type: 'success' | 'error' | 'info') => void;
}

type FilterStatus = 'all' | 'passing' | 'below';
type SortMode = 'recent' | 'name' | 'score_desc' | 'score_asc';

export function ExamReportTab({
  exams,
  activeExam,
  results,
  onSelectExam,
  onDeleteResult,
  onClearExamResults,
  onNotify,
}: ExamReportTabProps) {
  const [searchTerm, setSearchTerm] = useState('');
  const [statusFilter, setStatusFilter] = useState<FilterStatus>('all');
  const [sortMode, setSortMode] = useState<SortMode>('name');
  const [selectedDetail, setSelectedDetail] = useState<ExamResult | null>(null);
  const [confirmClear, setConfirmClear] = useState(false);

  const examResults = useMemo(
    () => results.filter((r) => r.examId === activeExam.id),
    [results, activeExam.id]
  );

  const stats = useMemo(() => {
    const count = examResults.length;
    if (count === 0) {
      return { count: 0, avg: 0, max: 0, min: 0, passRate: 0, passingCount: 0 };
    }
    const scores = examResults.map((r) => r.score);
    const avg = scores.reduce((a, b) => a + b, 0) / count;
    const max = Math.max(...scores);
    const min = Math.min(...scores);
    const passingCount = examResults.filter((r) => r.score >= r.totalScore * 0.6).length;
    const passRate = Math.round((passingCount / count) * 100);
    return { count, avg, max, min, passRate, passingCount };
  }, [examResults]);

  const filteredResults = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    const filtered = examResults.filter((r) => {
      const matchesSearch =
        !q ||
        r.studentName.toLowerCase().includes(q) ||
        (r.studentRegistration || '').toLowerCase().includes(q);
      const isPassing = r.score >= r.totalScore * 0.6;
      const matchesStatus =
        statusFilter === 'all' ||
        (statusFilter === 'passing' && isPassing) ||
        (statusFilter === 'below' && !isPassing);
      return matchesSearch && matchesStatus;
    });

    return [...filtered].sort((a, b) => {
      if (sortMode === 'name') return a.studentName.localeCompare(b.studentName, 'pt-BR');
      if (sortMode === 'score_desc') return b.score - a.score;
      if (sortMode === 'score_asc') return a.score - b.score;
      return (b.createdAtMs || 0) - (a.createdAtMs || 0);
    });
  }, [examResults, searchTerm, statusFilter, sortMode]);

  function handleExportCsv() {
    if (!examResults.length) {
      onNotify('Nenhum resultado para exportar nesta prova.', 'info');
      return;
    }
    const header = 'Prova,Turma,Aluno,Matricula,Acertos,Total Questoes,Nota,Nota Maxima,Situacao\n';
    const rows = filteredResults
      .map((r) => {
        const passing = r.score >= r.totalScore * 0.6 ? 'Aprovado' : 'Abaixo da media';
        return `"${activeExam.title.replace(/"/g, '""')}","${r.studentClass.replace(/"/g, '""')}","${r.studentName.replace(/"/g, '""')}","${r.studentRegistration}",${r.correctCount},${r.totalQuestions},${r.score.toFixed(1)},${r.totalScore},"${passing}"`;
      })
      .join('\n');

    const blob = new Blob(['\uFEFF' + header + rows], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `relatorio_${activeExam.title.toLowerCase().replace(/[^a-z0-9]+/g, '_')}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  function handlePrintReport() {
    if (!examResults.length) {
      onNotify('Nenhum resultado para imprimir nesta prova.', 'info');
      return;
    }

    const rowsHtml = filteredResults
      .map(
        (r, index) => `
        <tr>
          <td style="padding:8px;border-bottom:1px solid #e2e8f0;text-align:center;">${index + 1}</td>
          <td style="padding:8px;border-bottom:1px solid #e2e8f0;font-weight:700;">${r.studentName.replace(/</g, '&lt;')}</td>
          <td style="padding:8px;border-bottom:1px solid #e2e8f0;font-family:monospace;">${(r.studentRegistration || '—').replace(/</g, '&lt;')}</td>
          <td style="padding:8px;border-bottom:1px solid #e2e8f0;text-align:center;">${r.correctCount}/${r.totalQuestions}</td>
          <td style="padding:8px;border-bottom:1px solid #e2e8f0;text-align:right;font-weight:800;">${r.score.toFixed(1)}</td>
          <td style="padding:8px;border-bottom:1px solid #e2e8f0;text-align:center;">${
            r.score >= r.totalScore * 0.6 ? 'Aprovado' : 'Abaixo da média'
          }</td>
        </tr>`
      )
      .join('');

    const html = `<!DOCTYPE html>
<html lang="pt-BR">
<head>
  <meta charset="UTF-8" />
  <title>Relatório — ${activeExam.title.replace(/</g, '&lt;')}</title>
  <style>
    body { font-family: Arial, sans-serif; color: #0f172a; padding: 24px; }
    h1 { font-size: 20px; margin: 0 0 4px 0; }
    p.meta { font-size: 13px; color: #475569; margin: 0 0 18px 0; }
    .kpis { display: grid; grid-template-columns: repeat(4, 1fr); gap: 12px; margin-bottom: 20px; }
    .kpi { border: 1px solid #cbd5e1; border-radius: 8px; padding: 10px 12px; }
    .kpi span { font-size: 11px; color: #64748b; display: block; }
    .kpi strong { font-size: 18px; }
    table { width: 100%; border-collapse: collapse; font-size: 13px; }
    th { text-align: left; background: #f8fafc; padding: 8px; border-bottom: 2px solid #0f172a; font-size: 11px; text-transform: uppercase; }
    @media print { body { padding: 0; } }
  </style>
</head>
<body>
  <h1>Relatório da Prova: ${activeExam.title.replace(/</g, '&lt;')}</h1>
  <p class="meta">Disciplina: ${(activeExam.subject || 'Geral').replace(/</g, '&lt;')} · Turma: ${(activeExam.studentClass || '—').replace(/</g, '&lt;')} · Valor: ${activeExam.totalScore} pts · Emitido em ${new Date().toLocaleDateString('pt-BR')}</p>
  <div class="kpis">
    <div class="kpi"><span>Provas Corrigidas</span><strong>${stats.count}</strong></div>
    <div class="kpi"><span>Média da Turma</span><strong>${stats.avg.toFixed(1)}</strong></div>
    <div class="kpi"><span>Maior Nota</span><strong>${stats.max.toFixed(1)}</strong></div>
    <div class="kpi"><span>Menor Nota</span><strong>${stats.min.toFixed(1)}</strong></div>
  </div>
  <table>
    <thead>
      <tr>
        <th style="text-align:center;">#</th>
        <th>Nome do Aluno</th>
        <th>Matrícula</th>
        <th style="text-align:center;">Acertos</th>
        <th style="text-align:right;">Nota</th>
        <th style="text-align:center;">Situação</th>
      </tr>
    </thead>
    <tbody>${rowsHtml}</tbody>
  </table>
  <script>window.onload = function() { setTimeout(function() { window.print(); }, 250); };</script>
</body>
</html>`;

    const win = window.open('', '_blank', 'width=880,height=720');
    if (win) {
      win.document.open();
      win.document.write(html);
      win.document.close();
    }
  }

  return (
    <div className="space-y-6">
      {/* Cabeçalho do Relatório + Seletor da Prova */}
      <div className="bg-white border border-slate-200 rounded-xl p-5 flex flex-wrap items-center justify-between gap-4">
        <div className="space-y-1 min-w-0">
          <h2 className="text-lg font-bold text-slate-900">Relatório da Prova</h2>
          <p className="text-xs text-slate-500">
            {activeExam.subject || 'Geral'} · {activeExam.studentClass || 'Sem turma'} · Valor:{' '}
            <span className="tabular-nums">{activeExam.totalScore} pts</span>
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <select
            aria-label="Selecionar prova do relatório"
            value={activeExam.id}
            onChange={(e) => onSelectExam(e.target.value)}
            className="px-3 py-2 rounded-lg border border-slate-300 bg-white text-xs sm:text-sm font-semibold text-slate-900 focus:ring-2 focus:ring-indigo-600 outline-none"
          >
            {exams.map((ex) => (
              <option key={ex.id} value={ex.id}>
                {ex.title} ({ex.studentClass || 'Turma'})
              </option>
            ))}
          </select>

          <button
            type="button"
            onClick={handlePrintReport}
            className="px-3.5 py-2 rounded-lg bg-indigo-700 hover:bg-indigo-800 text-white text-xs font-semibold inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Printer className="w-4 h-4" />
            Imprimir Relatório
          </button>

          <button
            type="button"
            onClick={handleExportCsv}
            className="px-3.5 py-2 rounded-lg border border-emerald-200 bg-emerald-50 hover:bg-emerald-100 text-emerald-800 text-xs font-semibold inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <FileSpreadsheet className="w-4 h-4" />
            Exportar CSV
          </button>

          {examResults.length > 0 && (
            <button
              type="button"
              onClick={() => setConfirmClear(true)}
              className="px-3.5 py-2 rounded-lg border border-rose-200 bg-rose-50 hover:bg-rose-100 text-rose-700 text-xs font-semibold inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Trash2 className="w-4 h-4" />
              Limpar Turma
            </button>
          )}
        </div>
      </div>

      {/* KPIs */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <span className="text-xs font-medium text-slate-500">Provas Corrigidas</span>
          <p className="text-2xl font-extrabold font-mono tabular-nums text-slate-900 mt-1">
            {stats.count}
          </p>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <span className="text-xs font-medium text-slate-500">Média da Turma</span>
          <p className="text-2xl font-extrabold font-mono tabular-nums text-indigo-800 mt-1">
            {stats.avg.toFixed(1)}
          </p>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <span className="text-xs font-medium text-slate-500">Maior / Menor Nota</span>
          <p className="text-2xl font-extrabold font-mono tabular-nums text-slate-900 mt-1">
            {stats.max.toFixed(1)}{' '}
            <span className="text-sm font-semibold text-slate-400">/ {stats.min.toFixed(1)}</span>
          </p>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <span className="text-xs font-medium text-slate-500">Aprovação (≥ 60%)</span>
          <p className="text-2xl font-extrabold font-mono tabular-nums text-emerald-700 mt-1">
            {stats.passRate}%{' '}
            <span className="text-xs font-medium text-slate-500">
              ({stats.passingCount}/{stats.count})
            </span>
          </p>
        </div>
      </div>

      {/* Tabela de Nomes e Notas + Desempenho por Questão */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <div className="lg:col-span-8 bg-white border border-slate-200 rounded-xl p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h3 className="text-base font-bold text-slate-900 flex items-center gap-2">
              <Users className="w-4 h-4 text-indigo-700" />
              Lista de Alunos e Notas
            </h3>

            <div className="flex flex-wrap items-center gap-2">
              <div className="relative">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={searchTerm}
                  onChange={(e) => setSearchTerm(e.target.value)}
                  placeholder="Buscar aluno..."
                  className="pl-8 pr-3 py-1.5 rounded-lg border border-slate-300 text-xs text-slate-900 focus:ring-2 focus:ring-indigo-600 outline-none"
                />
              </div>

              <select
                aria-label="Filtrar por situação"
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value as FilterStatus)}
                className="px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white text-xs font-medium text-slate-700 outline-none"
              >
                <option value="all">Todos</option>
                <option value="passing">Aprovados</option>
                <option value="below">Abaixo da média</option>
              </select>

              <select
                aria-label="Ordenar lista"
                value={sortMode}
                onChange={(e) => setSortMode(e.target.value as SortMode)}
                className="px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white text-xs font-medium text-slate-700 outline-none"
              >
                <option value="name">Ordem Alfabética</option>
                <option value="score_desc">Maior Nota</option>
                <option value="score_asc">Menor Nota</option>
                <option value="recent">Mais Recentes</option>
              </select>
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 text-xs font-semibold text-slate-500">
                  <th className="py-2.5 px-2">Aluno</th>
                  <th className="py-2.5 px-2">Matrícula</th>
                  <th className="py-2.5 px-2 text-center">Acertos</th>
                  <th className="py-2.5 px-2 text-right">Nota</th>
                  <th className="py-2.5 px-2">Situação</th>
                  <th className="py-2.5 px-2 text-right">Ações</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-sm">
                {filteredResults.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="py-10 text-center text-xs text-slate-500">
                      {examResults.length === 0
                        ? 'Nenhuma nota registrada para esta prova ainda. Corrija cartões na aba "Corrigir com IA".'
                        : 'Nenhum aluno encontrado com os filtros aplicados.'}
                    </td>
                  </tr>
                ) : (
                  filteredResults.map((r) => {
                    const isPassing = r.score >= r.totalScore * 0.6;
                    return (
                      <tr key={r.id} className="hover:bg-slate-50 transition-colors">
                        <td className="py-2.5 px-2 font-semibold text-slate-900">
                          {r.studentName}
                        </td>
                        <td className="py-2.5 px-2 font-mono text-xs tabular-nums text-slate-600">
                          {r.studentRegistration || '—'}
                        </td>
                        <td className="py-2.5 px-2 text-center font-mono text-xs tabular-nums text-slate-700">
                          {r.correctCount}/{r.totalQuestions}
                        </td>
                        <td className="py-2.5 px-2 text-right font-mono font-bold tabular-nums text-slate-900">
                          {r.score.toFixed(1)}
                        </td>
                        <td className="py-2.5 px-2">
                          {isPassing ? (
                            <span className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-700">
                              <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                              Aprovado
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 text-xs font-semibold text-rose-700">
                              <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                              Abaixo
                            </span>
                          )}
                        </td>
                        <td className="py-2.5 px-2 text-right">
                          <div className="inline-flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => setSelectedDetail(r)}
                              className="p-1.5 rounded text-slate-500 hover:text-indigo-700 hover:bg-indigo-50 transition-colors cursor-pointer"
                              aria-label={`Ver respostas de ${r.studentName}`}
                            >
                              <Eye className="w-4 h-4" />
                            </button>
                            <button
                              type="button"
                              onClick={() => onDeleteResult(r.id)}
                              className="p-1.5 rounded text-slate-400 hover:text-rose-700 hover:bg-rose-50 transition-colors cursor-pointer"
                              aria-label={`Excluir nota de ${r.studentName}`}
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>

        {/* Taxa de Acerto por Questão */}
        <div className="lg:col-span-4 bg-white border border-slate-200 rounded-xl p-5 space-y-4">
          <h3 className="text-base font-bold text-slate-900 flex items-center gap-2">
            <TrendingUp className="w-4 h-4 text-indigo-700" />
            Acerto por Questão
          </h3>

          {examResults.length === 0 ? (
            <p className="text-xs text-slate-500 py-6 text-center">
              Aguardando notas salvas para gerar as estatísticas por questão.
            </p>
          ) : (
            <div className="space-y-3 max-h-[460px] overflow-y-auto pr-1">
              {activeExam.questions.map((q) => {
                let hits = 0;
                examResults.forEach((r) => {
                  const found = r.answers.find((a) => a.num === q.num);
                  if (q.type === 'open') {
                    if (found && (found.openScore || 0) >= 0.7) hits++;
                  } else {
                    if (found && found.selected === q.answer) hits++;
                  }
                });
                const pct = Math.round((hits / examResults.length) * 100);
                const barColor =
                  pct >= 70 ? 'bg-emerald-600' : pct >= 40 ? 'bg-amber-500' : 'bg-rose-600';

                return (
                  <div key={q.num} className="space-y-1">
                    <div className="flex justify-between text-xs font-medium text-slate-700">
                      <span>
                        Questão{' '}
                        <span className="font-mono tabular-nums">
                          {String(q.num).padStart(2, '0')}
                        </span>{' '}
                        ({q.type === 'open' ? 'Aberta' : `Gab: ${q.answer}`})
                      </span>
                      <span className="font-mono tabular-nums font-bold">
                        {pct}% ({hits}/{examResults.length})
                      </span>
                    </div>
                    <div className="w-full h-2 bg-slate-100 rounded-full overflow-hidden">
                      <div className={`${barColor} h-full rounded-full`} style={{ width: `${pct}%` }} />
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {/* Modal de Detalhes das Respostas do Aluno */}
      {selectedDetail && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-xl max-w-lg w-full p-5 space-y-4">
            <div className="flex items-start justify-between gap-3 border-b border-slate-100 pb-3">
              <div>
                <h3 className="text-base font-bold text-slate-900">
                  {selectedDetail.studentName}
                </h3>
                <p className="text-xs text-slate-500">
                  {selectedDetail.examTitle} · Nota:{' '}
                  <strong className="text-slate-900 font-mono tabular-nums">
                    {selectedDetail.score.toFixed(1)}/{selectedDetail.totalScore}
                  </strong>{' '}
                  · Acertos: {selectedDetail.correctCount}/{selectedDetail.totalQuestions}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSelectedDetail(null)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-800 hover:bg-slate-100 cursor-pointer"
                aria-label="Fechar detalhes"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-2 max-h-80 overflow-y-auto pr-1">
              {selectedDetail.answers.map((ans, idx) => {
                const q = activeExam.questions[idx];
                const isOpen = ans.type === 'open';
                const isCorrect = isOpen
                  ? (ans.openScore || 0) >= 0.7
                  : Boolean(ans.selected && q && ans.selected === q.answer);

                return (
                  <div
                    key={ans.num}
                    className="flex items-center justify-between p-2.5 rounded-lg border border-slate-200 text-xs"
                  >
                    <div className="flex items-center gap-2">
                      <span className="font-mono font-bold tabular-nums text-slate-900">
                        Q{String(ans.num).padStart(2, '0')}
                      </span>
                      {isOpen ? (
                        <span className="text-slate-700 font-mono">
                          {ans.writtenText || '(Em branco)'}
                        </span>
                      ) : (
                        <span className="text-slate-700">
                          Marcou: <strong>{ans.selected || '—'}</strong> · Gabarito:{' '}
                          <strong>{q?.answer || '—'}</strong>
                        </span>
                      )}
                    </div>
                    <span
                      className={`font-semibold ${
                        isCorrect ? 'text-emerald-700' : 'text-rose-700'
                      }`}
                    >
                      {isOpen ? `${Math.round((ans.openScore || 0) * 100)}%` : isCorrect ? 'Certo' : 'Erro'}
                    </span>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* Modal de Confirmação para Limpar Turma */}
      {confirmClear && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-xl max-w-sm w-full p-5 space-y-4">
            <h3 className="text-base font-bold text-slate-900">Limpar notas da prova?</h3>
            <p className="text-xs text-slate-600 leading-relaxed">
              Todas as notas salvas para <strong>{activeExam.title}</strong> serão removidas permanentemente do Firebase.
            </p>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setConfirmClear(false)}
                className="px-4 py-2 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-semibold cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={async () => {
                  setConfirmClear(false);
                  await onClearExamResults(activeExam.id);
                }}
                className="px-4 py-2 rounded-lg bg-rose-700 hover:bg-rose-800 text-white text-xs font-semibold cursor-pointer"
              >
                Confirmar Exclusão
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
