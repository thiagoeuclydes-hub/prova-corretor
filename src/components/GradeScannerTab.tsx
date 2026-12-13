import { useEffect, useRef, useState } from 'react';
import {
  Aperture,
  Award,
  Camera,
  CheckCircle2,
  Flashlight,
  RefreshCw,
  Save,
  Upload,
  Video,
} from 'lucide-react';
import type { Exam, ScannedAnswer } from '../types';

const OPTIONS = ['A', 'B', 'C', 'D', 'E'];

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

  const [cameraActive, setCameraActive] = useState(false);
  const [torchSupported, setTorchSupported] = useState(false);
  const [torchOn, setTorchOn] = useState(false);
  const [capturedImageUrl, setCapturedImageUrl] = useState<string | null>(null);
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [isSavingResult, setIsSavingResult] = useState(false);
  const [resultSaved, setResultSaved] = useState(false);

  const [detectedExamName, setDetectedExamName] = useState('');
  const [studentName, setStudentName] = useState('');
  const [studentRegistration, setStudentRegistration] = useState('');
  const [answers, setAnswers] = useState<ScannedAnswer[]>([]);

  useEffect(() => {
    return () => {
      stopCamera();
    };
  }, []);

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
      setCapturedImageUrl(null);
      setResultSaved(false);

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
        'Não foi possível acessar a câmera. Verifique as permissões ou envie uma foto.',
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

  async function captureFrameAndAnalyze() {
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
    stopCamera();
    setCapturedImageUrl(dataUrl);
    await analyzeImage(dataUrl.split(',')[1], 'image/jpeg');
  }

  function handleFileUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    stopCamera();
    setResultSaved(false);

    const reader = new FileReader();
    reader.onload = (ev) => {
      const rawUrl = String(ev.target?.result || '');
      const img = new Image();
      img.onload = async () => {
        const canvas = canvasRef.current;
        if (!canvas) return;
        const MAX_DIM = 900;
        const scale = Math.min(1, MAX_DIM / Math.max(img.width, img.height));
        canvas.width = Math.round(img.width * scale);
        canvas.height = Math.round(img.height * scale);
        const ctx = canvas.getContext('2d');
        if (!ctx) return;
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        const optimizedUrl = canvas.toDataURL('image/jpeg', 0.8);
        setCapturedImageUrl(optimizedUrl);
        await analyzeImage(optimizedUrl.split(',')[1], 'image/jpeg');
      };
      img.src = rawUrl;
    };
    reader.readAsDataURL(file);
    e.target.value = '';
  }

  function findBestMatchingExam(rawExamName: string): Exam {
    const normalized = rawExamName.trim().toLowerCase();
    if (!normalized) return activeExam;

    const exact = exams.find((ex) => ex.title.trim().toLowerCase() === normalized);
    if (exact) return exact;

    const partial = exams.find(
      (ex) =>
        ex.title.trim().toLowerCase().includes(normalized) ||
        normalized.includes(ex.title.trim().toLowerCase())
    );
    return partial || activeExam;
  }

  async function analyzeImage(imageBase64: string, mimeType: string) {
    setIsAnalyzing(true);
    setResultSaved(false);
    try {
      const response = await fetch('/api/grade-sheet', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${authToken}`,
        },
        body: JSON.stringify({
          imageBase64,
          mimeType,
          userApiKey: userSavedApiKey || undefined,
          userProvider: userSavedProvider || 'auto',
          exam: {
            id: activeExam.id,
            title: activeExam.title,
            questions: activeExam.questions,
          },
          knownExams: exams.map((e) => ({ id: e.id, title: e.title })),
        }),
      });

      const data = (await response.json()) as {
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
      };

      if (!response.ok) {
        onNotify(data.error || 'Erro ao analisar o cartão com a IA.', 'error');
        return;
      }

      const detectedTitle = (data.examName || '').trim();
      setDetectedExamName(detectedTitle);
      const matchedExam = findBestMatchingExam(detectedTitle);
      if (matchedExam.id !== activeExam.id) {
        onSelectExam(matchedExam.id);
        onNotify(`Prova identificada pelo cabeçalho: "${matchedExam.title}".`, 'info');
      }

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

      setStudentName((data.studentName || '').toUpperCase());
      setStudentRegistration((data.studentRegistration || '').slice(0, 10));
      setAnswers(mappedAnswers);
      onNotify('Cartão lido com sucesso! Confira e salve a nota.', 'success');
    } catch {
      onNotify('Erro de rede ao enviar a foto para correção.', 'error');
    } finally {
      setIsAnalyzing(false);
    }
  }

  // Cálculo em tempo real da nota
  const qCount = activeExam.questions.length;
  const pointsPerQuestion = activeExam.totalScore / Math.max(1, qCount);
  let earnedPoints = 0;
  let correctCount = 0;
  let wrongCount = 0;

  answers.forEach((ans, idx) => {
    const q = activeExam.questions[idx];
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

  const finalScore = Number(earnedPoints.toFixed(2));

  function handleOverrideOption(idx: number, opt: string) {
    setAnswers((prev) =>
      prev.map((a, i) => (i === idx ? { ...a, selected: a.selected === opt ? '' : opt } : a))
    );
    setResultSaved(false);
  }

  function handleOverrideOpenScore(idx: number, ratio: number) {
    setAnswers((prev) => prev.map((a, i) => (i === idx ? { ...a, openScore: ratio } : a)));
    setResultSaved(false);
  }

  async function handleSaveClick() {
    if (!answers.length) return;
    setIsSavingResult(true);
    try {
      await onSaveResult({
        exam: activeExam,
        studentName: studentName.trim().toUpperCase() || 'ALUNO SEM NOME',
        studentRegistration: studentRegistration.trim(),
        answers,
        score: finalScore,
        correctCount,
        wrongCount,
      });
      setResultSaved(true);
    } finally {
      setIsSavingResult(false);
    }
  }

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
      {/* Coluna Esquerda: Câmera / Envio de Foto */}
      <div className="lg:col-span-6 bg-white border border-slate-200 rounded-xl p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-base font-bold text-slate-900 flex items-center gap-2">
              <Camera className="w-4 h-4 text-indigo-700" />
              Leitura Óptica do Cartão (Sem QR Code)
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              A IA identifica o Nome da Prova impresso no topo, o nome do aluno e as respostas.
            </p>
          </div>
        </div>

        {/* Seleção Manual da Prova */}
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
            onChange={(e) => {
              onSelectExam(e.target.value);
              setAnswers([]);
              setResultSaved(false);
            }}
            className="w-full px-3 py-2 rounded-lg border border-slate-300 bg-white text-sm font-medium text-slate-900 focus:ring-2 focus:ring-indigo-600 outline-none"
          >
            {exams.map((ex) => (
              <option key={ex.id} value={ex.id}>
                {ex.title} — {ex.studentClass || 'Turma'} ({ex.questions.length} questões)
              </option>
            ))}
          </select>
        </div>

        {/* Área da Câmera / Prévia */}
        <div className="relative w-full aspect-[3/4] max-h-[460px] bg-slate-900 rounded-xl overflow-hidden flex items-center justify-center border border-slate-800">
          <video
            ref={videoRef}
            autoPlay
            muted
            playsInline
            className={`w-full h-full object-cover ${cameraActive ? 'block' : 'hidden'}`}
          />
          <canvas ref={canvasRef} className="hidden" />

          {capturedImageUrl && !cameraActive && (
            <img
              src={capturedImageUrl}
              alt="Prévia do cartão-resposta fotografado"
              className="w-full h-full object-contain bg-slate-950"
            />
          )}

          {!cameraActive && !capturedImageUrl && (
            <div className="text-center p-6 space-y-3 max-w-xs">
              <div className="w-14 h-14 rounded-xl bg-slate-800 text-indigo-400 flex items-center justify-center mx-auto">
                <Camera className="w-7 h-7" />
              </div>
              <p className="text-sm font-medium text-slate-200">
                Abra a câmera ou envie uma foto do cartão A5 preenchido
              </p>
              <p className="text-xs text-slate-400">
                Mantenha o campo &ldquo;Nome da Prova&rdquo;, o nome do aluno e todas as bolinhas visíveis.
              </p>
            </div>
          )}

          {/* Guia de enquadramento sobre vídeo ao vivo */}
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

          {/* Overlay de leitura da IA */}
          {isAnalyzing && (
            <div className="absolute inset-0 bg-slate-950/85 flex flex-col items-center justify-center text-white p-6 text-center z-20">
              <div className="w-12 h-12 border-4 border-indigo-400 border-t-transparent rounded-full animate-spin mb-4" />
              <p className="text-base font-bold">Analisando cartão-resposta...</p>
              <p className="text-xs text-slate-300 mt-1">
                Lendo Nome da Prova, nome do aluno, bolinhas e questões abertas
              </p>
            </div>
          )}
        </div>

        {/* Controles */}
        <div className="flex flex-wrap gap-2.5">
          {!cameraActive && (
            <button
              type="button"
              onClick={startCamera}
              className="flex-1 py-2.5 px-4 rounded-lg bg-indigo-700 hover:bg-indigo-800 text-white text-xs sm:text-sm font-semibold inline-flex items-center justify-center gap-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Video className="w-4 h-4" />
              {capturedImageUrl ? 'Fotografar Outro' : 'Abrir Câmera'}
            </button>
          )}

          {cameraActive && torchSupported && (
            <button
              type="button"
              onClick={toggleTorch}
              className={`py-2.5 px-3.5 rounded-lg text-xs sm:text-sm font-semibold inline-flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                torchOn
                  ? 'bg-amber-400 text-slate-950'
                  : 'bg-slate-800 hover:bg-slate-700 text-white'
              }`}
            >
              <Flashlight className="w-4 h-4" />
              {torchOn ? 'Flash Ligado' : 'Flash'}
            </button>
          )}

          {cameraActive && (
            <button
              type="button"
              onClick={captureFrameAndAnalyze}
              disabled={isAnalyzing}
              className="flex-1 py-2.5 px-4 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white text-xs sm:text-sm font-semibold inline-flex items-center justify-center gap-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Aperture className="w-4 h-4" />
              Capturar e Corrigir
            </button>
          )}

          {cameraActive && (
            <button
              type="button"
              onClick={stopCamera}
              className="py-2.5 px-3.5 rounded-lg bg-slate-200 hover:bg-slate-300 text-slate-800 text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              Parar
            </button>
          )}

          <label className="flex-1 py-2.5 px-4 rounded-lg bg-slate-100 hover:bg-slate-200 border border-slate-300 text-slate-800 text-xs sm:text-sm font-semibold inline-flex items-center justify-center gap-2 cursor-pointer transition-colors whitespace-nowrap shrink-0">
            <Upload className="w-4 h-4" />
            Enviar Foto
            <input
              type="file"
              accept="image/*"
              onChange={handleFileUpload}
              className="hidden"
            />
          </label>
        </div>
      </div>

      {/* Coluna Direita: Resultado Imediato & Ajuste Manual */}
      <div className="lg:col-span-6 bg-white border border-slate-200 rounded-xl p-5 space-y-5">
        <div className="flex items-center justify-between border-b border-slate-100 pb-3">
          <h2 className="text-base font-bold text-slate-900 flex items-center gap-2">
            <Award className="w-4 h-4 text-emerald-700" />
            Resultado da Correção
          </h2>
          {resultSaved ? (
            <span className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-700">
              <CheckCircle2 className="w-4 h-4" />
              Salvo no Firebase
            </span>
          ) : (
            <span className="text-xs text-slate-500">
              {answers.length > 0 ? 'Pronto para salvar' : 'Aguardando leitura'}
            </span>
          )}
        </div>

        {detectedExamName && (
          <div className="text-xs text-slate-600 bg-slate-50 border border-slate-200 rounded-lg px-3 py-2">
            <span className="font-semibold text-slate-700">Nome da Prova lido na folha:</span>{' '}
            <span className="font-bold text-slate-900">{detectedExamName}</span>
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
              value={studentName}
              onChange={(e) => {
                setStudentName(e.target.value.toUpperCase());
                setResultSaved(false);
              }}
              placeholder="EX: MARIA CLARA SILVA"
              className="w-full px-3.5 py-2 rounded-lg border border-slate-300 text-sm font-bold uppercase text-slate-900 focus:ring-2 focus:ring-indigo-600 outline-none"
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
              value={studentRegistration}
              onChange={(e) => {
                setStudentRegistration(e.target.value);
                setResultSaved(false);
              }}
              placeholder="0042"
              className="w-full px-3.5 py-2 rounded-lg border border-slate-300 text-sm font-mono tabular-nums text-slate-900 focus:ring-2 focus:ring-indigo-600 outline-none"
            />
          </div>
        </div>

        {/* Métricas do Cartão */}
        <div className="grid grid-cols-3 gap-3">
          <div className="bg-slate-50 border border-slate-200 rounded-lg p-3 text-center">
            <p className="text-xs font-medium text-slate-500">Nota Final</p>
            <p className="text-2xl font-extrabold font-mono tabular-nums text-indigo-800 mt-0.5">
              {answers.length > 0 ? finalScore.toFixed(1) : '--'}
            </p>
          </div>
          <div className="bg-slate-50 border border-slate-200 rounded-lg p-3 text-center">
            <p className="text-xs font-medium text-slate-500">Acertos</p>
            <p className="text-2xl font-extrabold font-mono tabular-nums text-emerald-700 mt-0.5">
              {answers.length > 0 ? `${correctCount}/${qCount}` : '--'}
            </p>
          </div>
          <div className="bg-slate-50 border border-slate-200 rounded-lg p-3 text-center">
            <p className="text-xs font-medium text-slate-500">Erros</p>
            <p className="text-2xl font-extrabold font-mono tabular-nums text-rose-700 mt-0.5">
              {answers.length > 0 ? wrongCount : '--'}
            </p>
          </div>
        </div>

        {/* Conferência por Questão */}
        <div>
          <p className="text-xs font-semibold text-slate-700 mb-2">
            Conferência por Questão (clique para ajustar manualmente):
          </p>

          {answers.length === 0 ? (
            <div className="text-center py-8 px-4 text-xs text-slate-500 bg-slate-50 rounded-lg border border-dashed border-slate-300">
              Fotografe ou envie a foto de um cartão-resposta para visualizar as marcações detectadas.
            </div>
          ) : (
            <div className="space-y-2 max-h-[340px] overflow-y-auto pr-1">
              {answers.map((ans, idx) => {
                const q = activeExam.questions[idx];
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
            disabled={answers.length === 0 || isSavingResult}
            onClick={handleSaveClick}
            className="w-full py-3 px-5 rounded-lg bg-emerald-700 hover:bg-emerald-800 disabled:bg-slate-300 disabled:cursor-not-allowed text-white text-sm font-semibold inline-flex items-center justify-center gap-2 transition-colors cursor-pointer"
          >
            <Save className="w-4 h-4" />
            {isSavingResult ? 'Salvando no Firebase...' : 'Salvar Nota no Banco de Dados'}
          </button>
        </div>
      </div>
    </div>
  );
}
