import { useRef, useState } from 'react';
import {
  CheckCircle2,
  FolderOpen,
  ImageDown,
  Plus,
  Printer,
  Save,
  Settings2,
  Shuffle,
  Trash2,
} from 'lucide-react';
import type { Exam, ExamQuestion, QuestionType } from '../types';
import { AnswerSheetA5, printAnswerSheetElement } from './AnswerSheetA5';
import { downloadAnswerSheetPng } from '../lib/exportSheetPng';

const OPTIONS = ['A', 'B', 'C', 'D', 'E'];

interface ExamBuilderTabProps {
  exams: Exam[];
  activeExam: Exam;
  isSaving: boolean;
  onUpdateDraft: (updated: Exam) => void;
  onSaveExam: (exam: Exam) => Promise<void>;
  onCreateNewExam: () => void;
  onSelectExam: (examId: string) => void;
  onDeleteExam: (examId: string) => Promise<void>;
}

export function ExamBuilderTab({
  exams,
  activeExam,
  isSaving,
  onUpdateDraft,
  onSaveExam,
  onCreateNewExam,
  onSelectExam,
  onDeleteExam,
}: ExamBuilderTabProps) {
  const sheetRef = useRef<HTMLDivElement | null>(null);
  const [qCountInput, setQCountInput] = useState<string>(String(activeExam.questions.length));
  const [showSavedDrawer, setShowSavedDrawer] = useState(false);

  // Sync question count input when switching exams
  const currentQCount = activeExam.questions.length;

  function handleApplyQuestionCount() {
    let count = parseInt(qCountInput, 10);
    if (isNaN(count) || count < 5) count = 5;
    if (count > 30) count = 30;
    setQCountInput(String(count));

    const existing = [...activeExam.questions];
    let nextQuestions: ExamQuestion[];
    if (count > existing.length) {
      nextQuestions = [...existing];
      for (let i = existing.length + 1; i <= count; i++) {
        nextQuestions.push({
          num: i,
          type: 'objective',
          answer: OPTIONS[(i - 1) % 5],
          expectedAnswer: '',
        });
      }
    } else {
      nextQuestions = existing.slice(0, count);
    }

    onUpdateDraft({
      ...activeExam,
      questions: nextQuestions,
    });
  }

  function handleQuestionTypeChange(idx: number, type: QuestionType) {
    const next = activeExam.questions.map((q, i) =>
      i === idx
        ? {
            ...q,
            type,
            answer: type === 'objective' ? q.answer || 'A' : q.answer,
          }
        : q
    );
    onUpdateDraft({ ...activeExam, questions: next });
  }

  function handleQuestionAnswerChange(idx: number, answer: string) {
    const next = activeExam.questions.map((q, i) => (i === idx ? { ...q, answer } : q));
    onUpdateDraft({ ...activeExam, questions: next });
  }

  function handleExpectedOpenChange(idx: number, value: string) {
    const clean = value.slice(0, 32).toUpperCase();
    const next = activeExam.questions.map((q, i) =>
      i === idx ? { ...q, expectedAnswer: clean } : q
    );
    onUpdateDraft({ ...activeExam, questions: next });
  }

  function handleFillTestKey() {
    const next = activeExam.questions.map((q) =>
      q.type === 'open'
        ? { ...q, expectedAnswer: 'RESPOSTA MODELO' }
        : { ...q, answer: OPTIONS[Math.floor(Math.random() * 5)] }
    );
    onUpdateDraft({ ...activeExam, questions: next });
  }

  return (
    <div className="space-y-6">
      {/* Barra de Provas Salvas no Banco */}
      <div className="bg-white border border-slate-200 rounded-xl p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="space-y-0.5 min-w-0">
          <div className="flex items-center gap-2 text-xs text-slate-500">
            <span>Prova selecionada</span>
            <span aria-hidden="true">·</span>
            <span className="tabular-nums">{exams.length} salvas no Firebase</span>
          </div>
          <p className="text-sm font-bold text-slate-900 truncate">
            {activeExam.title || 'Sem título'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setShowSavedDrawer((prev) => !prev)}
            className="px-3.5 py-2 rounded-lg border border-slate-200 bg-slate-50 hover:bg-slate-100 text-slate-800 text-xs font-semibold inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <FolderOpen className="w-4 h-4 text-indigo-700" />
            Provas Salvas ({exams.length})
          </button>

          <button
            type="button"
            onClick={onCreateNewExam}
            className="px-3.5 py-2 rounded-lg border border-indigo-200 bg-indigo-50 hover:bg-indigo-100 text-indigo-800 text-xs font-semibold inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            Nova Prova
          </button>

          <button
            type="button"
            onClick={() => onSaveExam(activeExam)}
            disabled={isSaving}
            className="px-4 py-2 rounded-lg bg-emerald-700 hover:bg-emerald-800 disabled:bg-emerald-400 text-white text-xs font-semibold inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Save className="w-4 h-4" />
            {isSaving ? 'Salvando...' : 'Salvar no Banco'}
          </button>

          <button
            type="button"
            onClick={() => downloadAnswerSheetPng(activeExam, { fillOfficialAnswers: false })}
            className="px-3.5 py-2 rounded-lg border border-slate-200 bg-white hover:bg-slate-100 text-slate-800 text-xs font-semibold inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <ImageDown className="w-4 h-4 text-indigo-700" />
            Cartão PNG
          </button>

          <button
            type="button"
            onClick={() => downloadAnswerSheetPng(activeExam, { fillOfficialAnswers: true })}
            className="px-3.5 py-2 rounded-lg border border-emerald-200 bg-emerald-50 hover:bg-emerald-100 text-emerald-800 text-xs font-semibold inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <ImageDown className="w-4 h-4" />
            Gabarito PNG
          </button>

          <button
            type="button"
            onClick={() => printAnswerSheetElement(sheetRef.current, activeExam.title)}
            className="px-4 py-2 rounded-lg bg-indigo-700 hover:bg-indigo-800 text-white text-xs font-semibold inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Printer className="w-4 h-4" />
            Imprimir Cartão A5
          </button>
        </div>
      </div>

      {/* Lista Expansível de Provas Salvas */}
      {showSavedDrawer && (
        <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-3">
          <div className="flex items-center justify-between border-b border-slate-100 pb-2.5">
            <h3 className="text-sm font-bold text-slate-900">Provas Salvas no Banco Firebase</h3>
            <button
              type="button"
              onClick={() => setShowSavedDrawer(false)}
              className="text-xs font-semibold text-slate-500 hover:text-slate-900 cursor-pointer"
            >
              Fechar
            </button>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            {exams.map((ex) => {
              const isActive = ex.id === activeExam.id;
              return (
                <div
                  key={ex.id}
                  className={`p-3.5 rounded-lg border flex items-start justify-between gap-2 transition-colors ${
                    isActive
                      ? 'border-indigo-600 bg-indigo-50/50'
                      : 'border-slate-200 bg-white hover:bg-slate-50'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => {
                      onSelectExam(ex.id);
                      setQCountInput(String(ex.questions.length));
                      setShowSavedDrawer(false);
                    }}
                    className="text-left flex-1 min-w-0 cursor-pointer"
                  >
                    <p className="text-xs font-bold text-slate-900 truncate">{ex.title}</p>
                    <p className="text-[11px] text-slate-500 mt-0.5 truncate">
                      {ex.subject || 'Geral'} · {ex.studentClass || 'Turma'} ·{' '}
                      <span className="tabular-nums">{ex.questions.length} questões</span>
                    </p>
                  </button>
                  {exams.length > 1 && (
                    <button
                      type="button"
                      onClick={() => onDeleteExam(ex.id)}
                      className="p-1.5 rounded text-slate-400 hover:text-rose-700 hover:bg-rose-50 transition-colors cursor-pointer"
                      aria-label={`Excluir prova ${ex.title}`}
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Split Layout: Editor à Esquerda + Cartão A5 Sem QR Code à Direita */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <div className="lg:col-span-7 space-y-5">
          {/* Dados da Avaliação */}
          <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
            <h2 className="text-base font-bold text-slate-900 flex items-center gap-2">
              <Settings2 className="w-4 h-4 text-indigo-700" />
              Dados da Prova (Impresso no Cartão-Resposta)
            </h2>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="sm:col-span-2">
                <label
                  htmlFor="exam-title-input"
                  className="block text-xs font-semibold text-slate-700 mb-1"
                >
                  Nome da Prova (Obrigatório — impresso no cabeçalho do cartão)
                </label>
                <input
                  id="exam-title-input"
                  type="text"
                  maxLength={120}
                  value={activeExam.title}
                  onChange={(e) => onUpdateDraft({ ...activeExam, title: e.target.value })}
                  placeholder="Ex: Avaliação Bimestral de Matemática"
                  className="w-full px-3.5 py-2.5 rounded-lg border border-slate-300 text-sm font-semibold text-slate-900 focus:ring-2 focus:ring-indigo-600 focus:border-indigo-600 outline-none"
                />
              </div>

              <div>
                <label
                  htmlFor="exam-subject-input"
                  className="block text-xs font-semibold text-slate-700 mb-1"
                >
                  Disciplina
                </label>
                <input
                  id="exam-subject-input"
                  type="text"
                  maxLength={80}
                  value={activeExam.subject}
                  onChange={(e) => onUpdateDraft({ ...activeExam, subject: e.target.value })}
                  placeholder="Ex: Matemática"
                  className="w-full px-3.5 py-2.5 rounded-lg border border-slate-300 text-sm text-slate-900 focus:ring-2 focus:ring-indigo-600 outline-none"
                />
              </div>

              <div>
                <label
                  htmlFor="exam-class-input"
                  className="block text-xs font-semibold text-slate-700 mb-1"
                >
                  Turma
                </label>
                <input
                  id="exam-class-input"
                  type="text"
                  maxLength={60}
                  value={activeExam.studentClass}
                  onChange={(e) => onUpdateDraft({ ...activeExam, studentClass: e.target.value })}
                  placeholder="Ex: 9º Ano B"
                  className="w-full px-3.5 py-2.5 rounded-lg border border-slate-300 text-sm text-slate-900 focus:ring-2 focus:ring-indigo-600 outline-none"
                />
              </div>

              <div>
                <label
                  htmlFor="exam-total-score-input"
                  className="block text-xs font-semibold text-slate-700 mb-1"
                >
                  Valor Total da Prova
                </label>
                <input
                  id="exam-total-score-input"
                  type="number"
                  step="0.5"
                  min={1}
                  max={100}
                  value={activeExam.totalScore}
                  onChange={(e) =>
                    onUpdateDraft({
                      ...activeExam,
                      totalScore: Math.max(1, parseFloat(e.target.value) || 10),
                    })
                  }
                  className="w-full px-3.5 py-2.5 rounded-lg border border-slate-300 text-sm font-mono tabular-nums text-slate-900 focus:ring-2 focus:ring-indigo-600 outline-none"
                />
              </div>

              <div>
                <label
                  htmlFor="exam-qcount-input"
                  className="block text-xs font-semibold text-slate-700 mb-1"
                >
                  Quantidade de Questões (5 a 30)
                </label>
                <div className="flex items-center gap-2">
                  <input
                    id="exam-qcount-input"
                    type="number"
                    min={5}
                    max={30}
                    value={qCountInput}
                    onChange={(e) => setQCountInput(e.target.value)}
                    placeholder={String(currentQCount)}
                    className="w-full px-3.5 py-2.5 rounded-lg border border-slate-300 text-sm font-mono tabular-nums text-slate-900 focus:ring-2 focus:ring-indigo-600 outline-none"
                  />
                  <button
                    type="button"
                    onClick={handleApplyQuestionCount}
                    className="px-3.5 py-2.5 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    Aplicar
                  </button>
                </div>
              </div>
            </div>
          </div>

          {/* Gabarito Oficial */}
          <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-base font-bold text-slate-900 flex items-center gap-2">
                  <CheckCircle2 className="w-4 h-4 text-emerald-700" />
                  Gabarito Oficial ({activeExam.questions.length} questões)
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  Configure cada questão como Objetiva (A–E) ou Aberta (até 32 letras maiúsculas).
                </p>
              </div>
              <button
                type="button"
                onClick={handleFillTestKey}
                className="px-3 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-semibold inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Shuffle className="w-3.5 h-3.5" />
                Gabarito Aleatório
              </button>
            </div>

            <div className="space-y-2.5 max-h-[520px] overflow-y-auto pr-1">
              {activeExam.questions.map((q, idx) => {
                const isOpen = q.type === 'open';
                return (
                  <div
                    key={q.num}
                    className={`p-3 rounded-lg border ${
                      isOpen
                        ? 'border-indigo-200 bg-indigo-50/40'
                        : 'border-slate-200 bg-slate-50/70'
                    }`}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2.5">
                        <span className="w-7 h-7 rounded-md bg-slate-900 text-white text-xs font-mono font-bold tabular-nums flex items-center justify-center shrink-0">
                          {String(q.num).padStart(2, '0')}
                        </span>
                        <div className="inline-flex rounded-lg bg-slate-200 p-0.5 text-xs font-semibold">
                          <button
                            type="button"
                            onClick={() => handleQuestionTypeChange(idx, 'objective')}
                            className={`px-2.5 py-1 rounded-md transition-colors cursor-pointer ${
                              !isOpen
                                ? 'bg-white text-slate-900 shadow-xs'
                                : 'text-slate-600 hover:text-slate-900'
                            }`}
                          >
                            Objetiva
                          </button>
                          <button
                            type="button"
                            onClick={() => handleQuestionTypeChange(idx, 'open')}
                            className={`px-2.5 py-1 rounded-md transition-colors cursor-pointer ${
                              isOpen
                                ? 'bg-indigo-700 text-white shadow-xs'
                                : 'text-slate-600 hover:text-slate-900'
                            }`}
                          >
                            Aberta (32)
                          </button>
                        </div>
                      </div>

                      {!isOpen ? (
                        <div className="flex items-center gap-1.5">
                          {OPTIONS.map((opt) => (
                            <button
                              key={opt}
                              type="button"
                              onClick={() => handleQuestionAnswerChange(idx, opt)}
                              className={`w-9 h-9 rounded-lg text-xs font-bold border transition-colors cursor-pointer ${
                                q.answer === opt
                                  ? 'bg-emerald-700 border-emerald-700 text-white'
                                  : 'bg-white border-slate-300 text-slate-700 hover:border-indigo-500'
                              }`}
                            >
                              {opt}
                            </button>
                          ))}
                        </div>
                      ) : (
                        <span className="text-xs font-medium text-indigo-800">
                          Grade de 32 caixas
                        </span>
                      )}
                    </div>

                    {isOpen && (
                      <div className="mt-2.5">
                        <div className="flex items-center justify-between text-[11px] text-slate-600 mb-1">
                          <span className="font-semibold text-indigo-900">
                            Resposta esperada / palavras-chave (máx. 32 caracteres)
                          </span>
                          <span className="font-mono tabular-nums">
                            {(q.expectedAnswer || '').length}/32
                          </span>
                        </div>
                        <input
                          type="text"
                          maxLength={32}
                          value={q.expectedAnswer || ''}
                          onChange={(e) => handleExpectedOpenChange(idx, e.target.value)}
                          placeholder="EX: FOTOSSINTESE"
                          className="w-full px-3 py-2 rounded-lg border border-indigo-200 bg-white text-xs font-bold uppercase text-slate-900 focus:ring-2 focus:ring-indigo-600 outline-none"
                        />
                      </div>
                    )}
                  </div>
                );
              })}
            </div>

            <div className="pt-3 border-t border-slate-100 flex flex-wrap items-center justify-between gap-3">
              <span className="text-xs text-slate-500">
                Salve a prova no Firebase para vincular todas as notas corrigidas.
              </span>
              <button
                type="button"
                onClick={() => onSaveExam(activeExam)}
                disabled={isSaving}
                className="px-5 py-2.5 rounded-lg bg-emerald-700 hover:bg-emerald-800 disabled:bg-emerald-400 text-white text-sm font-semibold inline-flex items-center gap-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Save className="w-4 h-4" />
                {isSaving ? 'Salvando...' : 'Salvar Prova no Banco'}
              </button>
            </div>
          </div>
        </div>

        {/* Coluna Direita: Cartão-Resposta A5 Sem QR Code */}
        <div className="lg:col-span-5 space-y-3">
          <div className="bg-white border border-slate-200 rounded-xl px-4 py-3 flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-bold text-slate-900">Prévia do Cartão-Resposta</h3>
              <p className="text-xs text-slate-500">
                Formato A5 (148 × 210 mm) · Sem QR Code · Com Nome da Prova
              </p>
            </div>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => downloadAnswerSheetPng(activeExam, { fillOfficialAnswers: false })}
                className="px-3 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-100 text-slate-800 text-xs font-semibold inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <ImageDown className="w-3.5 h-3.5 text-indigo-700" />
                PNG
              </button>
              <button
                type="button"
                onClick={() => printAnswerSheetElement(sheetRef.current, activeExam.title)}
                className="px-3 py-1.5 rounded-lg bg-indigo-700 hover:bg-indigo-800 text-white text-xs font-semibold inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Printer className="w-3.5 h-3.5" />
                Imprimir
              </button>
            </div>
          </div>

          <div className="bg-slate-200/70 p-4 rounded-xl flex justify-center overflow-x-auto">
            <AnswerSheetA5 exam={activeExam} sheetRef={sheetRef} />
          </div>
        </div>
      </div>
    </div>
  );
}
