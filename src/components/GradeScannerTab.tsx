import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  Aperture,
  Award,
  Camera,
  CheckCircle2,
  Flashlight,
  Images,
  Loader2,
  RefreshCw,
  RotateCw,
  Save,
  Trash2,
  Upload,
  Video,
} from 'lucide-react';
import type { Exam, ScannedAnswer } from '../types';

const OPTIONS = ['A', 'B', 'C', 'D', 'E'];

type BatchStatus = 'pending' | 'processing' | 'graded' | 'saved' | 'error';

interface BatchItem {
  id: string;
  fileName: string;
  imageUrl: string;
  base64: string;
  status: BatchStatus;
  errorMessage?: string;
  detectedExamName: string;
  matchedExamId: string;
  studentName: string;
  studentRegistration: string;
  answers: ScannedAnswer[];
}

interface GradeScannerTabProps {
  authToken: string;
  userSavedApiKey: string;
  userSavedProvider: string;
  exams: Exam[];
  activeExam: Exam;
  onSelectExam: (examId: string) => void;
  onSaveResult: (payload: {
    exam: Exam;
    studentName: string;
    studentRegistration: string;
    answers: ScannedAnswer[];
    score: number;
    correctCount: number;
    wrongCount: number;
  }) => Promise<void>;
  onNotify: (msg: string, type: 'success' | 'error' | 'info') => void;
}

function optimizeImageFile(file: File): Promise<{ imageUrl: string; base64: string }> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Falha ao ler arquivo de imagem.'));
    reader.onload = (ev) => {
      const rawUrl = String(ev.target?.result || '');
      const img = new Image();
      img.onerror = () => reject(new Error('Imagem inválida ou corrompida.'));
      img.onload = () => {
        const canvas = document.createElement('canvas');
        const MAX_DIM = 900;
        const scale = Math.min(1, MAX_DIM / Math.max(img.width, img.height));
        canvas.width = Math.max(1, Math.round(img.width * scale));
        canvas.height = Math.max(1, Math.round(img.height * scale));
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          reject(new Error('Erro ao processar imagem no navegador.'));
          return;
        }
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        const optimizedUrl = canvas.toDataURL('image/jpeg', 0.8);
        resolve({
          imageUrl: optimizedUrl,
          base64: optimizedUrl.split(',')[1] || '',
        });
      };
      img.src = rawUrl;
    };
    reader.readAsDataURL(file);
  });
}

function computeItemScores(item: BatchItem | null, exam: Exam) {
  if (!item || item.answers.length === 0) {
    return { finalScore: 0, correctCount: 0, wrongCount: 0 };
  }
  const qCount = exam.questions.length;
  const pointsPerQuestion = exam.totalScore / Math.max(1, qCount);
  let earnedPoints = 0;
  let correctCount = 0;
  let wrongCount = 0;

  item.answers.forEach((ans, idx) => {
    const q = exam.questions[idx];
    if (!q) return;
    if (q.type === 'open') {
      const ratio = ans.openScore || 0;
      earnedPoints += pointsPerQuestion * ratio;
      if (ratio >= 0.7) correctCount++;
      else wrongCount++;
    } else {
      if (ans.selected && ans.selected === q.answer) {
        earnedPoints += pointsPerQuestion;
        correctCount++;
      } else {
        wrongCount++;
      }
    }
  });

  return {
    finalScore: Number(earnedPoints.toFixed(2)),
    correctCount,
    wrongCount,
  };
}

export function GradeScannerTab({
  authToken,
  userSavedApiKey,
  userSavedProvider,
  exams,
  activeExam,
  onSelectExam,
  onSaveResult,
  onNotify,
}: GradeScannerTabProps) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const isQueueRunningRef = useRef(false);

  const [cameraActive, setCameraActive] = useState(false);
  const [torchSupported, setTorchSupported] = useState(false);
  const [torchOn, setTorchOn] = useState(false);
  const [isSavingSingle, setIsSavingSingle] = useState(false);
  const [isSavingAll, setIsSavingAll] = useState(false);

  const [batch, setBatch] = useState<BatchItem[]>([]);
  const [selectedItemId, setSelectedItemId] = useState<string>('');

  useEffect(() => {
    return () => {
      stopCamera();
    };
  }, []);

  const selectedItem = useMemo(
    () => batch.find((b) => b.id === selectedItemId) || batch[0] || null,
    [batch, selectedItemId]
  );

  const selectedItemExam = useMemo(() => {
    if (!selectedItem) return activeExam;
    return exams.find((e) => e.id === selectedItem.matchedExamId) || activeExam;
  }, [selectedItem, exams, activeExam]);

  const { finalScore, correctCount, wrongCount } = useMemo(
    () => computeItemScores(selectedItem, selectedItemExam),
    [selectedItem, selectedItemExam]
  );

  const batchSummary = useMemo(() => {
    const total = batch.length;
    const pending = batch.filter((b) => b.status === 'pending' || b.status === 'processing').length;
    const graded = batch.filter((b) => b.status === 'graded').length;
    const saved = batch.filter((b) => b.status === 'saved').length;
    const errors = batch.filter((b) => b.status === 'error').length;
    const done = total - pending;
    return { total, pending, graded, saved, errors, done };
  }, [batch]);

  function stopCamera() {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
    setCameraActive(false);
    setTorchOn(false);
    setTorchSupported(false);
  }

  async function startCamera() {
    try {
      stopCamera();

      let stream: MediaStream;
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: { ideal: 'environment' } },
          audio: false,
        });
      } catch {
        stream = await navigator.mediaDevices.getUserMedia({ video: true, audio: false });
      }

      streamRef.current = stream;
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play();
      }
      setCameraActive(true);

      const track = stream.getVideoTracks()[0];
      const caps =
        track && typeof track.getCapabilities === 'function'
          ? (track.getCapabilities() as MediaTrackCapabilities & { torch?: boolean })
          : {};
      if (caps.torch || /Android|iPhone|iPad/i.test(navigator.userAgent)) {
        setTorchSupported(true);
      }
    } catch {
      onNotify(
        'Não foi possível acessar a câmera. Verifique as permissões ou envie fotos em lote.',
        'error'
      );
    }
  }

  async function toggleTorch() {
    const stream = streamRef.current;
    if (!stream) return;
    const track = stream.getVideoTracks()[0];
    if (!track) return;
    try {
      const next = !torchOn;
      await track.applyConstraints({
        advanced: [{ torch: next } as MediaTrackConstraintSet],
      });
      setTorchOn(next);
    } catch {
      onNotify('Lanterna não suportada nesta câmera.', 'info');
    }
  }

  function findBestMatchingExam(rawExamName: string, fallbackExam: Exam): Exam {
    const normalized = rawExamName.trim().toLowerCase();
    if (!normalized) return fallbackExam;

    const exact = exams.find((ex) => ex.title.trim().toLowerCase() === normalized);
    if (exact) return exact;

    const partial = exams.find(
      (ex) =>
        ex.title.trim().toLowerCase().includes(normalized) ||
        normalized.includes(ex.title.trim().toLowerCase())
    );
    return partial || fallbackExam;
  }

  async function callGradeApi(item: BatchItem): Promise<Partial<BatchItem>> {
    const refExam = exams.find((e) => e.id === item.matchedExamId) || activeExam;
    const response = await fetch('/api/grade-sheet', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${authToken}`,
      },
      body: JSON.stringify({
        imageBase64: item.base64,
        mimeType: 'image/jpeg',
        userApiKey: userSavedApiKey || undefined,
        userProvider: userSavedProvider || 'auto',
        exam: {
          id: refExam.id,
          title: refExam.title,
          questions: refExam.questions,
        },
        knownExams: exams.map((e) => ({ id: e.id, title: e.title })),
      }),
    });

    const rawText = await response.text();
    let data: {
      examName?: string;
      studentName?: string;
      studentRegistration?: string;
      answers?: Array<{
        n: number;
        opt?: string;
        txt?: string;
        sc?: number;
        feedback?: string;
      }>;
      error?: string;
    } = {};
    try {
      data = JSON.parse(rawText);
    } catch {
      if (!response.ok) {
        throw new Error(`Erro HTTP ${response.status} do servidor ao analisar a imagem.`);
      }
      throw new Error('Resposta inválida do servidor.');
    }

    if (!response.ok) {
      throw new Error(data.error || `Erro HTTP ${response.status} ao analisar o cartão com a IA.`);
    }

    const detectedTitle = (data.examName || '').trim();
    const matchedExam = findBestMatchingExam(detectedTitle, refExam);

    const rawAnswers = Array.isArray(data.answers) ? data.answers : [];
    const mappedAnswers: ScannedAnswer[] = matchedExam.questions.map((q, idx) => {
      const found = rawAnswers.find((a) => Number(a.n) === Number(q.num)) || rawAnswers[idx];
      if (q.type === 'open') {
        const rawScore = Number(found?.sc);
        const ratio = !isNaN(rawScore) ? Math.min(1, Math.max(0, rawScore)) : 0;
        return {
          num: q.num,
          type: 'open',
          writtenText: (found?.txt || '').toUpperCase().slice(0, 32),
          openScore: ratio,
          feedback: found?.feedback || '',
          expectedAnswer: q.expectedAnswer || '',
        };
      }
      const opt = (found?.opt || '').trim().toUpperCase();
      return {
        num: q.num,
        type: 'objective',
        selected: OPTIONS.includes(opt) ? opt : '',
      };
    });

    return {
      status: 'graded',
      errorMessage: undefined,
      detectedExamName: detectedTitle,
      matchedExamId: matchedExam.id,
      studentName: (data.studentName || '').toUpperCase() || 'ALUNO SEM NOME',
      studentRegistration: (data.studentRegistration || '').slice(0, 10),
      answers: mappedAnswers,
    };
  }

  // Processa automaticamente os itens pendentes na fila em sequência
  useEffect(() => {
    const nextPending = batch.find((b) => b.status === 'pending');
    if (!nextPending || isQueueRunningRef.current) return;

    isQueueRunningRef.current = true;
    const targetId = nextPending.id;

    setBatch((prev) =>
      prev.map((item) =>
        item.id === targetId ? { ...item, status: 'processing', errorMessage: undefined } : item
      )
    );

    callGradeApi(nextPending)
      .then((updates) => {
        isQueueRunningRef.current = false;
        setBatch((prev) =>
          prev.map((item) => (item.id === targetId ? { ...item, ...updates } : item))
        );
      })
      .catch((err: unknown) => {
        isQueueRunningRef.current = false;
        const msg = err instanceof Error ? err.message : 'Falha na leitura do cartão.';
        setBatch((prev) =>
          prev.map((item) =>
            item.id === targetId ? { ...item, status: 'error', errorMessage: msg } : item
          )
        );
      });
  }, [batch]);

  async function captureFrameAndAddToBatch() {
    const video = videoRef.current;
    const canvas = canvasRef.current;
    if (!video || !canvas || !video.videoWidth) {
      onNotify('Aguarde a imagem da câmera estabilizar.', 'info');
      return;
    }

    const MAX_DIM = 900;
    const scale = Math.min(1, MAX_DIM / Math.max(video.videoWidth, video.videoHeight));
    canvas.width = Math.round(video.videoWidth * scale);
    canvas.height = Math.round(video.videoHeight * scale);
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);

    const dataUrl = canvas.toDataURL('image/jpeg', 0.8);
    const base64 = dataUrl.split(',')[1] || '';
    stopCamera();

    const newItem: BatchItem = {
      id: `CAM-${crypto.randomUUID().slice(0, 8)}`,
      fileName: `Câmera ${batch.length + 1}`,
      imageUrl: dataUrl,
      base64,
      status: 'pending',
      detectedExamName: '',
      matchedExamId: activeExam.id,
      studentName: '',
      studentRegistration: '',
      answers: [],
    };

    setBatch((prev) => [...prev, newItem]);
    setSelectedItemId(newItem.id);
  }

  async function handleBatchUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const files = Array.from(e.target.files || []);
    e.target.value = '';
    if (files.length === 0) return;

    stopCamera();
    onNotify(`Preparando ${files.length} foto(s) para leitura...`, 'info');

    const createdItems: BatchItem[] = [];
    for (const file of files) {
      try {
        const { imageUrl, base64 } = await optimizeImageFile(file);
        createdItems.push({
          id: `FILE-${crypto.randomUUID().slice(0, 8)}`,
          fileName: file.name,
          imageUrl,
          base64,
          status: 'pending',
          detectedExamName: '',
          matchedExamId: activeExam.id,
          studentName: '',
          studentRegistration: '',
          answers: [],
        });
      } catch {
        onNotify(`Não foi possível ler o arquivo "${file.name}".`, 'error');
      }
    }

    if (createdItems.length > 0) {
      setBatch((prev) => [...prev, ...createdItems]);
      setSelectedItemId((prevSelected) => prevSelected || createdItems[0].id);
    }
  }

  function updateSelectedItem(patch: Partial<BatchItem>) {
    if (!selectedItem) return;
    setBatch((prev) =>
      prev.map((item) => (item.id === selectedItem.id ? { ...item, ...patch } : item))
    );
  }

  function handleOverrideOption(idx: number, opt: string) {
    if (!selectedItem) return;
    const nextAnswers = selectedItem.answers.map((a, i) =>
      i === idx ? { ...a, selected: a.selected === opt ? '' : opt } : a
    );
    updateSelectedItem({
      answers: nextAnswers,
      status: selectedItem.status === 'saved' ? 'graded' : selectedItem.status,
    });
  }

  function handleOverrideOpenScore(idx: number, ratio: number) {
    if (!selectedItem) return;
    const nextAnswers = selectedItem.answers.map((a, i) =>
      i === idx ? { ...a, openScore: ratio } : a
    );
    updateSelectedItem({
      answers: nextAnswers,
      status: selectedItem.status === 'saved' ? 'graded' : selectedItem.status,
    });
  }

  function handleRetryItem(id: string) {
    setBatch((prev) =>
      prev.map((item) =>
        item.id === id ? { ...item, status: 'pending', errorMessage: undefined } : item
      )
    );
  }

  function handleRemoveItem(id: string) {
    setBatch((prev) => {
      const next = prev.filter((item) => item.id !== id);
      if (selectedItemId === id) {
        setSelectedItemId(next[0]?.id || '');
      }
      return next;
    });
  }

  async function handleSaveSelected() {
    if (!selectedItem || selectedItem.answers.length === 0) return;
    setIsSavingSingle(true);
    try {
      await onSaveResult({
        exam: selectedItemExam,
        studentName: selectedItem.studentName.trim().toUpperCase() || 'ALUNO SEM NOME',
        studentRegistration: selectedItem.studentRegistration.trim(),
        answers: selectedItem.answers,
        score: finalScore,
        correctCount,
        wrongCount,
      });
      updateSelectedItem({ status: 'saved' });
    } finally {
      setIsSavingSingle(false);
    }
  }

  async function handleSaveAllGraded() {
    const toSave = batch.filter((b) => b.status === 'graded' && b.answers.length > 0);
    if (toSave.length === 0) return;
    setIsSavingAll(true);

    let savedNow = 0;
    try {
      for (const item of toSave) {
        const refExam = exams.find((e) => e.id === item.matchedExamId) || activeExam;
        const scores = computeItemScores(item, refExam);
        await onSaveResult({
          exam: refExam,
          studentName: item.studentName.trim().toUpperCase() || 'ALUNO SEM NOME',
          studentRegistration: item.studentRegistration.trim(),
          answers: item.answers,
          score: scores.finalScore,
          correctCount: scores.correctCount,
          wrongCount: scores.wrongCount,
        });
        savedNow++;
        setBatch((prev) =>
          prev.map((b) => (b.id === item.id ? { ...b, status: 'saved' } : b))
        );
      }
      onNotify(`${savedNow} prova(s) salva(s) no relatório do Firebase!`, 'success');
    } finally {
      setIsSavingAll(false);
    }
  }

  return (
    <div className="space-y-6">
      {/* Barra de Lote de Fotos (sempre visível quando houver fotos na fila) */}
      {batch.length > 0 && (
        <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="space-y-0.5">
              <div className="flex items-center gap-2 text-sm font-bold text-slate-900">
                <Images className="w-4 h-4 text-indigo-700" />
                <span>Fila de Correção em Lote ({batchSummary.total} foto(s))</span>
              </div>
              <p className="text-xs text-slate-500 tabular-nums">
                {batchSummary.pending > 0
                  ? `Processando... ${batchSummary.done} de ${batchSummary.total} concluídas`
                  : `${batchSummary.graded} pronta(s) para salvar · ${batchSummary.saved} salva(s) · ${batchSummary.errors} erro(s)`}
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {batchSummary.graded > 0 && (
                <button
                  type="button"
                  onClick={handleSaveAllGraded}
                  disabled={isSavingAll}
                  className="px-4 py-2 rounded-lg bg-emerald-700 hover:bg-emerald-800 disabled:bg-emerald-400 text-white text-xs font-semibold inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <Save className="w-4 h-4" />
                  {isSavingAll
                    ? 'Salvando Lote...'
                    : `Salvar Todas no Banco (${batchSummary.graded})`}
                </button>
              )}

              <button
                type="button"
                onClick={() => {
                  setBatch([]);
                  setSelectedItemId('');
                }}
                className="px-3 py-2 rounded-lg border border-slate-200 bg-white hover:bg-slate-100 text-slate-700 text-xs font-semibold inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" />
                Limpar Fila
              </button>
            </div>
          </div>

          {/* Barra de progresso do lote */}
          {batchSummary.total > 1 && (
            <div className="w-full h-2 bg-slate-100 rounded-full overflow-hidden">
              <div
                className="h-full bg-indigo-700 transition-all duration-300"
                style={{
                  width: `${Math.round((batchSummary.done / batchSummary.total) * 100)}%`,
                }}
              />
            </div>
          )}

          {/* Lista horizontal rolável de cartões do lote */}
          <div className="flex items-stretch gap-2.5 overflow-x-auto pb-1">
            {batch.map((item, idx) => {
              const isSelected = selectedItem?.id === item.id;
              const itemExam = exams.find((e) => e.id === item.matchedExamId) || activeExam;
              const itemScore = computeItemScores(item, itemExam);

              return (
                <div
                  key={item.id}
                  onClick={() => setSelectedItemId(item.id)}
                  className={`min-w-[175px] max-w-[195px] p-2.5 rounded-lg border cursor-pointer transition-colors shrink-0 flex flex-col justify-between gap-2 ${
                    isSelected
                      ? 'border-indigo-700 bg-indigo-50/60'
                      : 'border-slate-200 bg-slate-50/70 hover:bg-slate-100'
                  }`}
                >
                  <div className="flex items-start gap-2">
                    <img
                      src={item.imageUrl}
                      alt={item.fileName}
                      className="w-10 h-12 object-cover rounded border border-slate-300 shrink-0 bg-slate-900"
                    />
                    <div className="min-w-0 flex-1">
                      <p className="text-[11px] font-bold text-slate-900 truncate">
                        {item.studentName || `Prova ${idx + 1}`}
                      </p>
                      <p className="text-[10px] text-slate-500 truncate">{item.fileName}</p>
                      <div className="mt-1">
                        {item.status === 'processing' && (
                          <span className="inline-flex items-center gap-1 text-[10px] font-semibold text-indigo-700">
                            <Loader2 className="w-3 h-3 animate-spin" />
                            Lendo...
                          </span>
                        )}
                        {item.status === 'pending' && (
                          <span className="text-[10px] font-semibold text-slate-500">
                            Na fila...
                          </span>
                        )}
                        {item.status === 'graded' && (
                          <span className="text-[10px] font-bold font-mono tabular-nums text-emerald-700">
                            Nota: {itemScore.finalScore.toFixed(1)}
                          </span>
                        )}
                        {item.status === 'saved' && (
                          <span className="inline-flex items-center gap-1 text-[10px] font-bold text-emerald-700">
                            <CheckCircle2 className="w-3 h-3" />
                            Salva ({itemScore.finalScore.toFixed(1)})
                          </span>
                        )}
                        {item.status === 'error' && (
                          <span className="inline-flex items-center gap-1 text-[10px] font-semibold text-rose-700">
                            <AlertCircle className="w-3 h-3" />
                            Erro
                          </span>
                        )}
                      </div>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Área Principal: Câmera/Upload à Esquerda + Resultado da Folha Selecionada à Direita */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <div className="lg:col-span-6 bg-white border border-slate-200 rounded-xl p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-base font-bold text-slate-900 flex items-center gap-2">
                <Camera className="w-4 h-4 text-indigo-700" />
                Corrigir Provas com IA (Lote ou Câmera)
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Selecione várias fotos de uma vez ou fotografe os cartões A5 em sequência.
              </p>
            </div>
          </div>

          {/* Seleção da Prova Padrão */}
          <div>
            <label
              htmlFor="scanner-exam-select"
              className="block text-xs font-semibold text-slate-700 mb-1"
            >
              Prova / Gabarito de Referência
            </label>
            <select
              id="scanner-exam-select"
              value={activeExam.id}
              onChange={(e) => onSelectExam(e.target.value)}
              className="w-full px-3 py-2.5 rounded-lg border border-slate-300 bg-white text-sm font-medium text-slate-900 focus:ring-2 focus:ring-indigo-600 outline-none"
            >
              {exams.map((ex) => (
                <option key={ex.id} value={ex.id}>
                  {ex.title} — {ex.studentClass || 'Turma'} ({ex.questions.length} questões)
                </option>
              ))}
            </select>
          </div>

          {/* Visor da Câmera ou Prévia da Folha Selecionada */}
          <div className="relative w-full aspect-[3/4] max-h-[440px] bg-slate-900 rounded-xl overflow-hidden flex items-center justify-center border border-slate-800">
            <video
              ref={videoRef}
              autoPlay
              muted
              playsInline
              className={`w-full h-full object-cover ${cameraActive ? 'block' : 'hidden'}`}
            />
            <canvas ref={canvasRef} className="hidden" />

            {selectedItem && !cameraActive && (
              <img
                src={selectedItem.imageUrl}
                alt={`Prévia de ${selectedItem.fileName}`}
                className="w-full h-full object-contain bg-slate-950"
              />
            )}

            {!cameraActive && !selectedItem && (
              <div className="text-center p-6 space-y-3 max-w-xs">
                <div className="w-14 h-14 rounded-xl bg-slate-800 text-indigo-400 flex items-center justify-center mx-auto">
                  <Images className="w-7 h-7" />
                </div>
                <p className="text-sm font-medium text-slate-200">
                  Envie um lote de fotos ou abra a câmera
                </p>
                <p className="text-xs text-slate-400">
                  Você pode selecionar várias fotos da galeria de uma só vez. A IA lê o Nome da Prova, nome do aluno e respostas automaticamente.
                </p>
              </div>
            )}

            {cameraActive && (
              <div className="absolute inset-0 pointer-events-none p-4 flex flex-col justify-between">
                <div className="flex justify-between">
                  <div className="w-7 h-7 border-t-2 border-l-2 border-emerald-400 rounded-tl" />
                  <div className="w-7 h-7 border-t-2 border-r-2 border-emerald-400 rounded-tr" />
                </div>
                <div className="scanner-laser absolute top-8 left-6 right-6 h-0.5 bg-emerald-400" />
                <div className="text-center">
                  <span className="bg-slate-950/80 text-white text-[11px] font-semibold px-3 py-1 rounded-md">
                    Enquadre toda a folha A5 e toque em Capturar
                  </span>
                </div>
                <div className="flex justify-between">
                  <div className="w-7 h-7 border-b-2 border-l-2 border-emerald-400 rounded-bl" />
                  <div className="w-7 h-7 border-b-2 border-r-2 border-emerald-400 rounded-br" />
                </div>
              </div>
            )}

            {selectedItem?.status === 'processing' && !cameraActive && (
              <div className="absolute inset-0 bg-slate-950/80 flex flex-col items-center justify-center text-white p-6 text-center z-20">
                <div className="w-12 h-12 border-4 border-indigo-400 border-t-transparent rounded-full animate-spin mb-4" />
                <p className="text-base font-bold">Analisando cartão-resposta...</p>
                <p className="text-xs text-slate-300 mt-1">
                  Lendo Nome da Prova, nome do aluno, bolinhas e questões abertas
                </p>
              </div>
            )}
          </div>

          {/* Botões de Ação (Câmera + Lote de Fotos) */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            {!cameraActive ? (
              <button
                type="button"
                onClick={startCamera}
                className="min-h-[44px] py-2.5 px-4 rounded-lg bg-indigo-700 hover:bg-indigo-800 text-white text-xs sm:text-sm font-semibold inline-flex items-center justify-center gap-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Video className="w-4 h-4" />
                Abrir Câmera
              </button>
            ) : (
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={captureFrameAndAddToBatch}
                  className="flex-1 min-h-[44px] py-2.5 px-4 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white text-xs sm:text-sm font-semibold inline-flex items-center justify-center gap-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <Aperture className="w-4 h-4" />
                  Capturar
                </button>
                {torchSupported && (
                  <button
                    type="button"
                    onClick={toggleTorch}
                    className={`min-h-[44px] px-3 rounded-lg text-xs font-semibold inline-flex items-center justify-center cursor-pointer ${
                      torchOn
                        ? 'bg-amber-400 text-slate-950'
                        : 'bg-slate-800 hover:bg-slate-700 text-white'
                    }`}
                    aria-label="Alternar lanterna"
                  >
                    <Flashlight className="w-4 h-4" />
                  </button>
                )}
                <button
                  type="button"
                  onClick={stopCamera}
                  className="min-h-[44px] px-3 rounded-lg bg-slate-200 hover:bg-slate-300 text-slate-800 text-xs font-semibold inline-flex items-center justify-center cursor-pointer"
                  aria-label="Parar câmera"
                >
                  <RefreshCw className="w-4 h-4" />
                </button>
              </div>
            )}

            <label className="min-h-[44px] py-2.5 px-4 rounded-lg bg-slate-100 hover:bg-slate-200 border border-slate-300 text-slate-900 text-xs sm:text-sm font-semibold inline-flex items-center justify-center gap-2 cursor-pointer transition-colors whitespace-nowrap shrink-0">
              <Upload className="w-4 h-4 text-indigo-700" />
              {batch.length > 0 ? 'Adicionar Mais Fotos' : 'Enviar Lote de Fotos'}
              <input
                type="file"
                accept="image/*"
                multiple
                onChange={handleBatchUpload}
                className="hidden"
              />
            </label>
          </div>
        </div>

        {/* Coluna Direita: Conferência da Prova Selecionada */}
        <div className="lg:col-span-6 bg-white border border-slate-200 rounded-xl p-5 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3">
            <h2 className="text-base font-bold text-slate-900 flex items-center gap-2">
              <Award className="w-4 h-4 text-emerald-700" />
              Resultado da Correção
            </h2>
            {selectedItem ? (
              <div className="flex items-center gap-2">
                {selectedItem.status === 'saved' && (
                  <span className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-700">
                    <CheckCircle2 className="w-4 h-4" />
                    Salva no Firebase
                  </span>
                )}
                {selectedItem.status === 'graded' && (
                  <span className="text-xs font-medium text-indigo-700">Pronta para salvar</span>
                )}
                {selectedItem.status === 'error' && (
                  <button
                    type="button"
                    onClick={() => handleRetryItem(selectedItem.id)}
                    className="px-2.5 py-1 rounded bg-indigo-50 hover:bg-indigo-100 text-indigo-800 text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
                  >
                    <RotateCw className="w-3.5 h-3.5" />
                    Tentar de novo
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => handleRemoveItem(selectedItem.id)}
                  className="p-1.5 rounded text-slate-400 hover:text-rose-700 hover:bg-rose-50 cursor-pointer"
                  aria-label="Remover esta prova da fila"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>
            ) : (
              <span className="text-xs text-slate-500">Aguardando leitura</span>
            )}
          </div>

          {selectedItem?.status === 'error' && selectedItem.errorMessage && (
            <div className="p-3 rounded-lg bg-rose-50 border border-rose-200 text-rose-800 text-xs flex items-start gap-2">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{selectedItem.errorMessage}</span>
            </div>
          )}

          {selectedItem?.detectedExamName && (
            <div className="text-xs text-slate-600 bg-slate-50 border border-slate-200 rounded-lg px-3 py-2 flex flex-wrap items-center justify-between gap-2">
              <span>
                <strong className="text-slate-700">Nome lido:</strong>{' '}
                {selectedItem.detectedExamName}
              </span>
              <select
                aria-label="Prova vinculada a este cartão"
                value={selectedItemExam.id}
                onChange={(e) => updateSelectedItem({ matchedExamId: e.target.value })}
                className="px-2 py-1 rounded border border-slate-300 bg-white text-xs font-semibold text-slate-900"
              >
                {exams.map((ex) => (
                  <option key={ex.id} value={ex.id}>
                    {ex.title}
                  </option>
                ))}
              </select>
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="sm:col-span-2">
              <label
                htmlFor="scanned-student-name"
                className="block text-xs font-semibold text-slate-700 mb-1"
              >
                Nome do Aluno
              </label>
              <input
                id="scanned-student-name"
                type="text"
                maxLength={80}
                disabled={!selectedItem}
                value={selectedItem?.studentName || ''}
                onChange={(e) =>
                  updateSelectedItem({
                    studentName: e.target.value.toUpperCase(),
                    status: selectedItem?.status === 'saved' ? 'graded' : selectedItem?.status,
                  })
                }
                placeholder="EX: MARIA CLARA SILVA"
                className="w-full px-3.5 py-2 rounded-lg border border-slate-300 text-sm font-bold uppercase text-slate-900 disabled:bg-slate-50 focus:ring-2 focus:ring-indigo-600 outline-none"
              />
            </div>

            <div>
              <label
                htmlFor="scanned-student-reg"
                className="block text-xs font-semibold text-slate-700 mb-1"
              >
                Nº / Matrícula
              </label>
              <input
                id="scanned-student-reg"
                type="text"
                maxLength={20}
                disabled={!selectedItem}
                value={selectedItem?.studentRegistration || ''}
                onChange={(e) =>
                  updateSelectedItem({
                    studentRegistration: e.target.value,
                    status: selectedItem?.status === 'saved' ? 'graded' : selectedItem?.status,
                  })
                }
                placeholder="0042"
                className="w-full px-3.5 py-2 rounded-lg border border-slate-300 text-sm font-mono tabular-nums text-slate-900 disabled:bg-slate-50 focus:ring-2 focus:ring-indigo-600 outline-none"
              />
            </div>
          </div>

          {/* Métricas */}
          <div className="grid grid-cols-3 gap-3">
            <div className="bg-slate-50 border border-slate-200 rounded-lg p-3 text-center">
              <p className="text-xs font-medium text-slate-500">Nota Final</p>
              <p className="text-2xl font-extrabold font-mono tabular-nums text-indigo-800 mt-0.5">
                {selectedItem && selectedItem.answers.length > 0 ? finalScore.toFixed(1) : '--'}
              </p>
            </div>
            <div className="bg-slate-50 border border-slate-200 rounded-lg p-3 text-center">
              <p className="text-xs font-medium text-slate-500">Acertos</p>
              <p className="text-2xl font-extrabold font-mono tabular-nums text-emerald-700 mt-0.5">
                {selectedItem && selectedItem.answers.length > 0
                  ? `${correctCount}/${selectedItemExam.questions.length}`
                  : '--'}
              </p>
            </div>
            <div className="bg-slate-50 border border-slate-200 rounded-lg p-3 text-center">
              <p className="text-xs font-medium text-slate-500">Erros</p>
              <p className="text-2xl font-extrabold font-mono tabular-nums text-rose-700 mt-0.5">
                {selectedItem && selectedItem.answers.length > 0 ? wrongCount : '--'}
              </p>
            </div>
          </div>

          {/* Conferência por Questão */}
          <div>
            <p className="text-xs font-semibold text-slate-700 mb-2">
              Conferência por Questão (clique para ajustar manualmente):
            </p>

            {!selectedItem || selectedItem.answers.length === 0 ? (
              <div className="text-center py-8 px-4 text-xs text-slate-500 bg-slate-50 rounded-lg border border-dashed border-slate-300">
                Envie uma ou mais fotos (lote) ou fotografe com a câmera para conferir as respostas aqui.
              </div>
            ) : (
              <div className="space-y-2 max-h-[340px] overflow-y-auto pr-1">
                {selectedItem.answers.map((ans, idx) => {
                  const q = selectedItemExam.questions[idx];
                  if (!q) return null;

                  if (q.type === 'open') {
                    const ratio = ans.openScore || 0;
                    return (
                      <div
                        key={ans.num}
                        className="p-3 rounded-lg border border-slate-200 bg-slate-50/70 space-y-2"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex items-center gap-2">
                            <span className="w-6 h-6 rounded bg-indigo-700 text-white text-xs font-mono font-bold tabular-nums flex items-center justify-center">
                              {String(ans.num).padStart(2, '0')}
                            </span>
                            <span className="text-xs font-bold text-slate-800">Questão Aberta</span>
                          </div>
                          <div className="flex items-center gap-1">
                            {[0, 0.5, 1].map((val) => (
                              <button
                                key={val}
                                type="button"
                                onClick={() => handleOverrideOpenScore(idx, val)}
                                className={`px-2 py-1 rounded text-[11px] font-bold border cursor-pointer ${
                                  ratio === val
                                    ? val === 1
                                      ? 'bg-emerald-700 text-white border-emerald-700'
                                      : val === 0.5
                                      ? 'bg-amber-600 text-white border-amber-600'
                                      : 'bg-rose-700 text-white border-rose-700'
                                    : 'bg-white text-slate-600 border-slate-300'
                                }`}
                              >
                                {val * 100}%
                              </button>
                            ))}
                          </div>
                        </div>
                        <div className="text-xs bg-white p-2 rounded border border-slate-200">
                          <span className="text-slate-500">Texto lido:</span>{' '}
                          <span className="font-mono font-bold text-slate-900">
                            {ans.writtenText || '(Em branco)'}
                          </span>
                        </div>
                        {ans.feedback && (
                          <p className="text-[11px] text-slate-600">{ans.feedback}</p>
                        )}
                      </div>
                    );
                  }

                  const official = q.answer;
                  const isCorrect = ans.selected === official;
                  return (
                    <div
                      key={ans.num}
                      className={`flex items-center justify-between p-2.5 rounded-lg border ${
                        isCorrect
                          ? 'border-emerald-200 bg-emerald-50/40'
                          : 'border-rose-200 bg-rose-50/40'
                      }`}
                    >
                      <div className="flex items-center gap-2.5">
                        <span
                          className={`w-6 h-6 rounded text-xs font-mono font-bold tabular-nums flex items-center justify-center ${
                            isCorrect ? 'bg-emerald-700 text-white' : 'bg-rose-700 text-white'
                          }`}
                        >
                          {String(ans.num).padStart(2, '0')}
                        </span>
                        <span className="text-xs text-slate-600">
                          Gabarito: <strong className="text-slate-900">{official}</strong>
                        </span>
                      </div>
                      <div className="flex items-center gap-1">
                        {OPTIONS.map((opt) => {
                          const isSelected = ans.selected === opt;
                          let style =
                            'bg-white border-slate-300 text-slate-600 hover:border-indigo-500';
                          if (isSelected && opt === official) {
                            style = 'bg-emerald-700 border-emerald-700 text-white font-bold';
                          } else if (isSelected && opt !== official) {
                            style = 'bg-rose-700 border-rose-700 text-white font-bold';
                          }
                          return (
                            <button
                              key={opt}
                              type="button"
                              onClick={() => handleOverrideOption(idx, opt)}
                              className={`w-7 h-7 rounded text-xs border transition-colors cursor-pointer ${style}`}
                            >
                              {opt}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          <div className="pt-2 border-t border-slate-100">
            <button
              type="button"
              disabled={!selectedItem || selectedItem.answers.length === 0 || isSavingSingle}
              onClick={handleSaveSelected}
              className="w-full min-h-[44px] py-3 px-5 rounded-lg bg-emerald-700 hover:bg-emerald-800 disabled:bg-slate-300 disabled:cursor-not-allowed text-white text-sm font-semibold inline-flex items-center justify-center gap-2 transition-colors cursor-pointer"
            >
              <Save className="w-4 h-4" />
              {isSavingSingle ? 'Salvando no Firebase...' : 'Salvar Esta Nota no Banco'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
