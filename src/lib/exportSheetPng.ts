import type { Exam } from '../types';

const OPTIONS = ['A', 'B', 'C', 'D', 'E'];

interface ExportPngOptions {
  fillOfficialAnswers?: boolean;
}

function wrapTextLines(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
  maxLines: number
): string[] {
  const words = text.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return ['AVALIAÇÃO'];
  const lines: string[] = [];
  let current = '';

  for (const word of words) {
    const candidate = current ? `${current} ${word}` : word;
    if (ctx.measureText(candidate).width <= maxWidth) {
      current = candidate;
    } else {
      if (current) lines.push(current);
      current = word;
      if (lines.length === maxLines - 1) break;
    }
  }
  if (current && lines.length < maxLines) {
    lines.push(current);
  }
  return lines;
}

function sanitizeFileSlug(text: string): string {
  return (
    text
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '_')
      .replace(/^_+|_+$/g, '') || 'prova'
  );
}

export function downloadAnswerSheetPng(
  exam: Exam,
  options: ExportPngOptions = {}
): Promise<void> {
  const fillOfficial = Boolean(options.fillOfficialAnswers);

  // Exact A5 Portrait proportion (148mm x 210mm) at high resolution (10 px/mm)
  const W = 1480;
  const H = 2100;
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    return Promise.reject(new Error('Não foi possível inicializar o canvas para gerar o PNG.'));
  }

  // White background
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, W, H);

  // Outer A5 frame
  const padX = 64;
  const padY = 58;
  const innerW = W - padX * 2;
  const innerH = H - padY * 2;

  ctx.strokeStyle = '#0f172a';
  ctx.lineWidth = 4;
  ctx.strokeRect(padX, padY, innerW, innerH);

  const cX = padX + 36;
  const cW = innerW - 72;
  let y = padY + 42;

  // Top header row
  ctx.fillStyle = fillOfficial ? '#047857' : '#475569';
  ctx.font = '700 22px "Plus Jakarta Sans", Arial, sans-serif';
  ctx.textBaseline = 'top';
  ctx.textAlign = 'left';
  ctx.fillText(
    fillOfficial
      ? 'GABARITO OFICIAL PREENCHIDO · FORMATO A5'
      : 'FOLHA DE RESPOSTAS OFICIAL · FORMATO A5',
    cX,
    y
  );

  ctx.fillStyle = '#334155';
  ctx.font = '700 22px "JetBrains Mono", monospace';
  ctx.textAlign = 'right';
  ctx.fillText(`Valor: ${exam.totalScore} pts`, cX + cW, y);
  ctx.textAlign = 'left';
  y += 38;

  // Framed NOME DA PROVA box
  ctx.font = '800 34px "Plus Jakarta Sans", Arial, sans-serif';
  const titleText = (exam.title || 'AVALIAÇÃO DIAGNÓSTICA').toUpperCase();
  const titleLines = wrapTextLines(ctx, titleText, cW - 44, 2);
  const titleBoxH = 44 + titleLines.length * 42 + 16;

  ctx.fillStyle = '#f8fafc';
  ctx.fillRect(cX, y, cW, titleBoxH);
  ctx.strokeStyle = '#0f172a';
  ctx.lineWidth = 3;
  ctx.strokeRect(cX, y, cW, titleBoxH);

  ctx.fillStyle = '#64748b';
  ctx.font = '700 18px "Plus Jakarta Sans", Arial, sans-serif';
  ctx.fillText('NOME DA PROVA', cX + 20, y + 14);

  ctx.fillStyle = '#0f172a';
  ctx.font = '800 34px "Plus Jakarta Sans", Arial, sans-serif';
  titleLines.forEach((line, i) => {
    ctx.fillText(line, cX + 20, y + 42 + i * 42);
  });
  y += titleBoxH + 22;

  // Disciplina & Turma
  ctx.fillStyle = '#334155';
  ctx.font = '600 23px "DM Sans", Arial, sans-serif';
  ctx.fillText(
    `Disciplina: ${exam.subject || 'Geral'}   ·   Turma: ${exam.studentClass || '______'}`,
    cX,
    y
  );
  y += 38;

  // Matricula + Data
  ctx.fillStyle = '#0f172a';
  ctx.font = '700 20px "Plus Jakarta Sans", Arial, sans-serif';
  ctx.fillText('Nº / MATRÍCULA:', cX, y);
  ctx.fillText('DATA:', cX + 390, y);
  y += 28;

  const regBoxW = 64;
  const regBoxH = 44;
  ctx.strokeStyle = '#0f172a';
  ctx.lineWidth = 2.2;
  for (let i = 0; i < 4; i++) {
    ctx.strokeRect(cX + i * regBoxW, y, regBoxW, regBoxH);
  }

  ctx.strokeStyle = '#0f172a';
  ctx.beginPath();
  ctx.moveTo(cX + 390, y + regBoxH - 4);
  ctx.lineTo(cX + cW, y + regBoxH - 4);
  ctx.stroke();

  ctx.fillStyle = '#94a3b8';
  ctx.font = '500 22px "DM Sans", Arial, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('___ / ___ / 20___', cX + 390 + (cW - 390) / 2, y + 10);
  ctx.textAlign = 'left';

  y += regBoxH + 22;

  // Divider below header
  ctx.strokeStyle = '#0f172a';
  ctx.lineWidth = 3.5;
  ctx.beginPath();
  ctx.moveTo(cX, y);
  ctx.lineTo(cX + cW, y);
  ctx.stroke();
  y += 22;

  // NOME DO ALUNO (16 boxes)
  ctx.fillStyle = '#0f172a';
  ctx.font = '700 21px "Plus Jakarta Sans", Arial, sans-serif';
  ctx.fillText('NOME DO ALUNO', cX, y);
  ctx.fillStyle = '#64748b';
  ctx.font = '400 19px "DM Sans", Arial, sans-serif';
  ctx.fillText('(Letra maiúscula de fôrma, 1 por caixa):', cX + 200, y + 1);
  y += 30;

  const nameBoxW = cW / 16;
  const nameBoxH = 48;
  const labelText = fillOfficial ? 'GABARITO OFICIAL' : '';
  ctx.strokeStyle = '#0f172a';
  ctx.lineWidth = 2;
  for (let i = 0; i < 16; i++) {
    const bx = cX + i * nameBoxW;
    ctx.strokeRect(bx, y, nameBoxW, nameBoxH);
    if (labelText[i]) {
      ctx.fillStyle = '#047857';
      ctx.font = '800 26px "JetBrains Mono", monospace';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(labelText[i], bx + nameBoxW / 2, y + nameBoxH / 2 + 1);
    }
  }
  ctx.textBaseline = 'top';
  ctx.textAlign = 'left';
  y += nameBoxH + 22;

  // Instructions bar
  ctx.fillStyle = '#f1f5f9';
  ctx.fillRect(cX, y, cW, 50);
  ctx.strokeStyle = '#cbd5e1';
  ctx.lineWidth = 2;
  ctx.strokeRect(cX, y, cW, 50);

  ctx.fillStyle = '#334155';
  ctx.font = '700 19px "DM Sans", Arial, sans-serif';
  ctx.textBaseline = 'middle';
  ctx.fillText(
    'INSTRUÇÕES: Preencha todo o círculo ou escreva em MAIÚSCULA nas caixas.',
    cX + 18,
    y + 25
  );
  ctx.fillText('Certo:', cX + cW - 120, y + 25);
  ctx.fillStyle = '#0f172a';
  ctx.beginPath();
  ctx.arc(cX + cW - 36, y + 25, 13, 0, Math.PI * 2);
  ctx.fill();
  ctx.textBaseline = 'top';
  y += 70;

  // Questions section
  const objectiveQuestions = exam.questions.filter((q) => q.type !== 'open');
  const openQuestions = exam.questions.filter((q) => q.type === 'open');

  const footerY = padY + innerH - 36;
  const availableH = footerY - y - 16;

  // Reserve space for open questions if present
  const openBlockNeeded =
    openQuestions.length > 0 ? 46 + openQuestions.length * 134 : 0;
  const objAvailableH = Math.max(240, availableH - openBlockNeeded);

  if (objectiveQuestions.length > 0) {
    ctx.fillStyle = '#334155';
    ctx.font = '700 21px "Plus Jakarta Sans", Arial, sans-serif';
    ctx.fillText('QUESTÕES OBJETIVAS:', cX, y);
    y += 34;

    const half = Math.ceil(objectiveQuestions.length / 2);
    const leftCol = objectiveQuestions.slice(0, half);
    const rightCol = objectiveQuestions.slice(half);

    const rowsCount = Math.max(leftCol.length, rightCol.length, 1);
    const rowH = Math.min(62, Math.max(42, Math.floor((objAvailableH - 38) / rowsCount)));
    const bubbleR = rowH >= 54 ? 20 : 17;

    const colGap = 54;
    const colW = (cW - colGap) / 2;

    const drawCol = (items: typeof objectiveQuestions, startX: number) => {
      items.forEach((q, idx) => {
        const ry = y + idx * rowH;
        const centerY = ry + rowH / 2;

        // Bottom hairline
        ctx.strokeStyle = '#e2e8f0';
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.moveTo(startX, ry + rowH);
        ctx.lineTo(startX + colW, ry + rowH);
        ctx.stroke();

        // Question number
        ctx.fillStyle = '#0f172a';
        ctx.font = '800 24px "JetBrains Mono", monospace';
        ctx.textBaseline = 'middle';
        ctx.textAlign = 'left';
        ctx.fillText(`${String(q.num).padStart(2, '0')}.`, startX + 4, centerY);

        // Bubbles A-E
        const bubblesStartX = startX + 86;
        const bubbleStep = (colW - 90 - bubbleR * 2) / 4;
        OPTIONS.forEach((opt, optIdx) => {
          const cx = bubblesStartX + bubbleR + optIdx * bubbleStep;
          const isOfficial = fillOfficial && q.answer === opt;

          ctx.beginPath();
          ctx.arc(cx, centerY, bubbleR, 0, Math.PI * 2);
          if (isOfficial) {
            ctx.fillStyle = '#047857';
            ctx.fill();
            ctx.strokeStyle = '#047857';
          } else {
            ctx.fillStyle = '#ffffff';
            ctx.fill();
            ctx.strokeStyle = '#0f172a';
          }
          ctx.lineWidth = 2.5;
          ctx.stroke();

          ctx.fillStyle = isOfficial ? '#ffffff' : '#0f172a';
          ctx.font = '700 20px "Plus Jakarta Sans", Arial, sans-serif';
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText(opt, cx, centerY + 1);
        });
      });
    };

    drawCol(leftCol, cX);
    drawCol(rightCol, cX + colW + colGap);

    y += rowsCount * rowH + 26;
  }

  // Open questions (32 boxes = 2 rows x 16)
  if (openQuestions.length > 0) {
    ctx.strokeStyle = '#cbd5e1';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(cX, y);
    ctx.lineTo(cX + cW, y);
    ctx.stroke();
    y += 18;

    ctx.fillStyle = '#334155';
    ctx.font = '700 20px "Plus Jakarta Sans", Arial, sans-serif';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    ctx.fillText(
      'QUESTÕES ABERTAS (Letra maiúscula de fôrma · Máx. 32 caracteres):',
      cX,
      y
    );
    y += 32;

    const boxW = cW / 16;
    const maxOpenBoxH = Math.min(
      42,
      Math.max(26, Math.floor((footerY - y - openQuestions.length * 36) / (openQuestions.length * 2)))
    );

    openQuestions.forEach((q) => {
      ctx.fillStyle = '#0f172a';
      ctx.font = '800 20px "Plus Jakarta Sans", Arial, sans-serif';
      ctx.textBaseline = 'top';
      ctx.textAlign = 'left';
      ctx.fillText(`QUESTÃO ${String(q.num).padStart(2, '0')}:`, cX, y);
      y += 28;

      const expected = fillOfficial ? (q.expectedAnswer || '').toUpperCase().slice(0, 32) : '';
      ctx.strokeStyle = '#0f172a';
      ctx.lineWidth = 1.8;

      for (let row = 0; row < 2; row++) {
        for (let col = 0; col < 16; col++) {
          const idx = row * 16 + col;
          const bx = cX + col * boxW;
          const by = y + row * maxOpenBoxH;
          ctx.strokeRect(bx, by, boxW, maxOpenBoxH);
          if (expected[idx]) {
            ctx.fillStyle = '#047857';
            ctx.font = '700 22px "JetBrains Mono", monospace';
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            ctx.fillText(expected[idx], bx + boxW / 2, by + maxOpenBoxH / 2 + 1);
          }
        }
      }
      ctx.textAlign = 'left';
      ctx.textBaseline = 'top';
      y += maxOpenBoxH * 2 + 18;
    });
  }

  // Footer
  ctx.fillStyle = '#94a3b8';
  ctx.font = '500 18px "DM Sans", Arial, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'top';
  ctx.fillText(
    'Correção & Prova Flash · Enquadre toda a folha (incluindo o Nome da Prova) ao fotografar',
    W / 2,
    footerY
  );

  return new Promise<void>((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (!blob) {
        reject(new Error('Falha ao gerar arquivo PNG.'));
        return;
      }
      const slug = sanitizeFileSlug(exam.title || 'prova');
      const prefix = fillOfficial ? 'gabarito_oficial' : 'cartao_resposta';
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = `${prefix}_${slug}.png`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      resolve();
    }, 'image/png');
  });
}
