import { useRef } from 'react';
import type { Exam } from '../types';

const OPTIONS = ['A', 'B', 'C', 'D', 'E'];

interface AnswerSheetA5Props {
  exam: Exam;
  sheetRef?: React.RefObject<HTMLDivElement | null>;
}

export function printAnswerSheetElement(sheetEl: HTMLElement | null, examTitle: string) {
  if (!sheetEl) return;

  const cloned = sheetEl.cloneNode(true) as HTMLElement;
  const printHtml = `<!DOCTYPE html>
<html lang="pt-BR">
<head>
  <meta charset="UTF-8" />
  <title>Cartão-Resposta A5 — ${examTitle.replace(/</g, '&lt;')}</title>
  <style>
    @page { size: A5 portrait; margin: 5mm; }
    * { box-sizing: border-box; }
    html, body {
      width: 148mm;
      margin: 0 auto;
      padding: 0;
      background: #ffffff;
      color: #0f172a;
      font-family: 'DM Sans', 'Plus Jakarta Sans', Arial, sans-serif;
      -webkit-print-color-adjust: exact;
      print-color-adjust: exact;
    }
    .sheet-root {
      width: 100%;
      max-width: 138mm;
      margin: 0 auto;
      padding: 4mm;
      border: 1.5px solid #0f172a;
      background: #ffffff;
    }
    .sheet-bubble {
      width: 18px;
      height: 18px;
      border: 1.5px solid #0f172a;
      border-radius: 9999px;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      font-size: 9px;
      font-weight: 700;
      color: #0f172a;
    }
    .grid { display: grid; }
    .flex { display: flex; }
    .items-center { align-items: center; }
    .items-end { align-items: flex-end; }
    .justify-between { justify-content: space-between; }
    .gap-1 { gap: 4px; }
    .gap-2 { gap: 8px; }
    .gap-3 { gap: 12px; }
    .flex-1 { flex: 1; }
    .shrink-0 { flex-shrink: 0; }
    .border-slate-900 { border-color: #0f172a; }
    .border-slate-800 { border-color: #1e293b; }
    .border-slate-300 { border-color: #cbd5e1; }
    .border-slate-200 { border-color: #e2e8f0; }
    .border { border-style: solid; border-width: 1px; }
    .border-2 { border-style: solid; border-width: 2px; }
    .border-b { border-bottom-style: solid; border-bottom-width: 1px; }
    .border-b-2 { border-bottom-style: solid; border-bottom-width: 2px; }
    .border-t { border-top-style: solid; border-top-width: 1px; }
    .border-l { border-left-style: solid; border-left-width: 1px; }
    .border-r { border-right-style: solid; border-right-width: 1px; }
    .bg-slate-100 { background-color: #f1f5f9; }
    .bg-slate-900 { background-color: #0f172a; }
    .text-slate-900 { color: #0f172a; }
    .text-slate-700 { color: #334155; }
    .text-slate-600 { color: #475569; }
    .text-slate-500 { color: #64748b; }
    .text-slate-400 { color: #94a3b8; }
    .font-bold { font-weight: 700; }
    .font-extrabold { font-weight: 800; }
    .font-normal { font-weight: 400; }
    .uppercase { text-transform: uppercase; }
    .rounded { border-radius: 4px; }
    .rounded-md { border-radius: 6px; }
    .rounded-full { border-radius: 9999px; }
    .p-2 { padding: 6px; }
    .px-2 { padding-left: 6px; padding-right: 6px; }
    .py-1 { padding-top: 3px; padding-bottom: 3px; }
    .py-0\\.5 { padding-top: 2px; padding-bottom: 2px; }
    .pb-2 { padding-bottom: 6px; }
    .pt-2 { padding-top: 6px; }
    .mb-1 { margin-bottom: 4px; }
    .mb-2 { margin-bottom: 6px; }
    .mb-3 { margin-bottom: 10px; }
    .mt-1 { margin-top: 4px; }
    .mt-2 { margin-top: 6px; }
    .h-4 { height: 14px; }
    .h-5 { height: 18px; }
    .w-3\\.5 { width: 13px; }
    .h-3\\.5 { height: 13px; }
    .w-5 { width: 18px; }
    .w-24 { width: 88px; }
    .text-center { text-align: center; }
    .space-y-1 > * + * { margin-top: 3px; }
    .space-y-2 > * + * { margin-top: 6px; }
  </style>
</head>
<body>
  <div class="sheet-root">${cloned.innerHTML}</div>
  <script>
    window.onload = function() {
      setTimeout(function() {
        window.focus();
        window.print();
      }, 350);
    };
  </script>
</body>
</html>`;

  const printWin = window.open('', '_blank', 'width=640,height=860');
  if (printWin) {
    printWin.document.open();
    printWin.document.write(printHtml);
    printWin.document.close();
    return;
  }

  let iframe = document.getElementById('hidden-print-frame') as HTMLIFrameElement | null;
  if (iframe) iframe.remove();
  iframe = document.createElement('iframe');
  iframe.id = 'hidden-print-frame';
  iframe.style.position = 'fixed';
  iframe.style.right = '0';
  iframe.style.bottom = '0';
  iframe.style.width = '0';
  iframe.style.height = '0';
  iframe.style.border = '0';
  document.body.appendChild(iframe);

  const doc = iframe.contentWindow?.document;
  if (doc) {
    doc.open();
    doc.write(printHtml);
    doc.close();
  }
}

export function AnswerSheetA5({ exam, sheetRef }: AnswerSheetA5Props) {
  const internalRef = useRef<HTMLDivElement | null>(null);
  const targetRef = sheetRef ?? internalRef;

  const objectiveQuestions = exam.questions.filter((q) => q.type !== 'open');
  const openQuestions = exam.questions.filter((q) => q.type === 'open');

  const half = Math.ceil(objectiveQuestions.length / 2);
  const leftCol = objectiveQuestions.slice(0, half);
  const rightCol = objectiveQuestions.slice(half);

  return (
    <div
      ref={targetRef}
      className="bg-white w-full max-w-[470px] p-5 rounded-lg border-2 border-slate-900 text-slate-900 relative"
    >
      {/* Cabeçalho Oficial Sem QR Code com NOME DA PROVA em destaque */}
      <div className="border-b-2 border-slate-900 pb-2.5 mb-3">
        <div className="flex items-center justify-between gap-2 mb-1.5">
          <span className="text-[9px] font-bold tracking-widest uppercase text-slate-600">
            Folha de Respostas Oficial · Formato A5
          </span>
          <span className="text-[9px] font-mono font-bold text-slate-600 tabular-nums">
            Valor: {exam.totalScore} pts
          </span>
        </div>

        {/* Caixa de Destaque: NOME DA PROVA */}
        <div className="border border-slate-900 rounded px-2.5 py-1.5 bg-slate-50">
          <span className="block text-[8.5px] font-bold uppercase tracking-wider text-slate-500">
            Nome da Prova
          </span>
          <h2 className="text-sm font-extrabold uppercase tracking-tight text-slate-900 leading-snug break-words">
            {exam.title || 'AVALIAÇÃO DIAGNÓSTICA'}
          </h2>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-[10px] font-semibold text-slate-700 mt-1.5">
          <span>Disciplina: {exam.subject || 'Geral'}</span>
          <span aria-hidden="true">·</span>
          <span>Turma: {exam.studentClass || '______'}</span>
        </div>

        <div className="grid grid-cols-12 gap-2 items-end mt-2">
          <div className="col-span-5">
            <span className="font-bold text-[9px] text-slate-800 uppercase block mb-0.5">
              Nº / Matrícula:
            </span>
            <div className="grid grid-cols-4 border-l border-t border-slate-800 w-24">
              <div className="h-5 border-r border-b border-slate-800" />
              <div className="h-5 border-r border-b border-slate-800" />
              <div className="h-5 border-r border-b border-slate-800" />
              <div className="h-5 border-r border-b border-slate-800" />
            </div>
          </div>
          <div className="col-span-7 flex items-center gap-1.5 pb-0.5">
            <span className="font-bold text-[9px] text-slate-800 uppercase">Data:</span>
            <div className="flex-1 border-b border-slate-800 h-4 text-center text-[9px] text-slate-400">
              ___ / ___ / 20___
            </div>
          </div>
        </div>
      </div>

      {/* Nome do Aluno (16 caixas) */}
      <div className="mb-2.5">
        <div className="flex items-center justify-between mb-1">
          <span className="font-bold text-[9.5px] text-slate-800 uppercase">
            Nome do Aluno{' '}
            <span className="font-normal text-slate-500">
              (Letra maiúscula de fôrma, 1 por caixa)
            </span>
            :
          </span>
        </div>
        <div
          className="grid border-l border-t border-slate-800"
          style={{ gridTemplateColumns: 'repeat(16, minmax(0, 1fr))' }}
        >
          {Array.from({ length: 16 }).map((_, idx) => (
            <div key={idx} className="h-5 border-r border-b border-slate-800" />
          ))}
        </div>
      </div>

      {/* Instruções */}
      <div className="bg-slate-100 border border-slate-300 rounded px-2.5 py-1.5 mb-3 flex items-center justify-between text-[9px] text-slate-700">
        <span>
          <strong>INSTRUÇÕES:</strong> Preencha todo o círculo ou escreva em MAIÚSCULA nas caixas.
        </span>
        <span className="inline-flex items-center gap-1 font-bold shrink-0 ml-2">
          Certo: <span className="w-3.5 h-3.5 rounded-full bg-slate-900 inline-block" />
        </span>
      </div>

      {/* Questões Objetivas em 2 colunas simétricas (sem QR code) */}
      {objectiveQuestions.length > 0 && (
        <div className="mb-3">
          <p className="text-[9.5px] font-bold uppercase text-slate-700 mb-1.5">
            Questões Objetivas:
          </p>
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1">
              {leftCol.map((q) => (
                <div
                  key={q.num}
                  className="flex items-center justify-between py-0.5 border-b border-slate-200"
                >
                  <span className="text-[10.5px] font-extrabold w-6 text-slate-900 tabular-nums">
                    {String(q.num).padStart(2, '0')}.
                  </span>
                  <div className="flex items-center gap-1">
                    {OPTIONS.map((opt) => (
                      <span key={opt} className="sheet-bubble">
                        {opt}
                      </span>
                    ))}
                  </div>
                </div>
              ))}
            </div>

            <div className="space-y-1">
              {rightCol.map((q) => (
                <div
                  key={q.num}
                  className="flex items-center justify-between py-0.5 border-b border-slate-200"
                >
                  <span className="text-[10.5px] font-extrabold w-6 text-slate-900 tabular-nums">
                    {String(q.num).padStart(2, '0')}.
                  </span>
                  <div className="flex items-center gap-1">
                    {OPTIONS.map((opt) => (
                      <span key={opt} className="sheet-bubble">
                        {opt}
                      </span>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* Grade de 32 Quadrículos para Questões Abertas */}
      {openQuestions.length > 0 && (
        <div className="pt-2 border-t border-slate-300 mb-2 space-y-2">
          <p className="text-[9.5px] font-bold uppercase text-slate-700">
            Questões Abertas (Letra maiúscula de fôrma · Máx. 32 caracteres):
          </p>
          {openQuestions.map((q) => (
            <div key={q.num} className="bg-white">
              <div className="flex items-center justify-between mb-1">
                <span className="text-[10px] font-extrabold text-slate-900 uppercase">
                  Questão {String(q.num).padStart(2, '0')}{' '}
                  <span className="font-normal text-slate-500">(Máx. 32 letras)</span>:
                </span>
              </div>
              <div
                className="grid border-l border-slate-800"
                style={{ gridTemplateColumns: 'repeat(16, minmax(0, 1fr))' }}
              >
                {Array.from({ length: 32 }).map((_, boxIdx) => (
                  <div
                    key={boxIdx}
                    className={`h-5 border-r border-b border-slate-800 ${
                      boxIdx < 16 ? 'border-t' : ''
                    }`}
                  />
                ))}
              </div>
            </div>
          ))}
        </div>
      )}

      <div className="text-center text-[8.5px] text-slate-400 font-medium pt-1">
        Correção &amp; Prova Flash · Enquadre toda a folha (incluindo o Nome da Prova) ao fotografar
      </div>
    </div>
  );
}
