import { useCallback, useEffect, useRef, useState } from 'react';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  type Timestamp,
} from 'firebase/firestore';
import { AlertTriangle, LogOut } from 'lucide-react';
import { ErrorBoundary } from './components/ErrorBoundary';
import { LoginView } from './components/LoginView';
import { ExamBuilderTab } from './components/ExamBuilderTab';
import { GradeScannerTab } from './components/GradeScannerTab';
import { ExamReportTab } from './components/ExamReportTab';
import { ApiKeySettingsPanel } from './components/ApiKeyModal';
import {
  db,
  ensureAnonymousFirebaseAuth,
  handleFirestoreError,
  OperationType,
  testConnection,
} from './lib/firebase';
import type { ApiKeyStatus, ApiProvider, Exam, ExamResult, ScannedAnswer, TeacherUser } from './types';

type ActiveTab = 'builder' | 'scanner' | 'report' | 'apikey';

interface ToastMessage {
  id: string;
  text: string;
  type: 'success' | 'error' | 'info';
}

function generateExamId(): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let id = 'PRV-';
  for (let i = 0; i < 6; i++) {
    id += chars.charAt(Math.floor(Math.random() * chars.length));
  }
  return id;
}

function createDefaultExam(ownerUid: string, teacherUsername: string): Exam {
  const pattern = ['A', 'B', 'C', 'D', 'E'];
  return {
    id: generateExamId(),
    title: 'Avaliação Diagnóstica',
    subject: 'Conhecimentos Gerais',
    studentClass: '9º Ano A',
    totalScore: 10,
    ownerUid,
    teacherUsername,
    questions: Array.from({ length: 10 }, (_, idx) => ({
      num: idx + 1,
      type: 'objective',
      answer: pattern[idx % 5],
      expectedAnswer: '',
    })),
  };
}

function maskKey(key: string): string {
  const clean = key.trim();
  if (!clean) return '';
  if (clean.length <= 10) return '••••••••';
  return `${clean.slice(0, 4)}••••${clean.slice(-4)}`;
}

function timestampToMs(val: unknown): number {
  if (!val) return 0;
  if (typeof (val as Timestamp).toMillis === 'function') {
    return (val as Timestamp).toMillis();
  }
  if (typeof val === 'number') return val;
  return 0;
}

function MainApp() {
  const [authToken, setAuthToken] = useState<string>('');
  const [teacherUser, setTeacherUser] = useState<TeacherUser | null>(null);
  const [firebaseUid, setFirebaseUid] = useState<string | null>(null);
  const [anonymousAuthBlocked, setAnonymousAuthBlocked] = useState(false);

  const [activeTab, setActiveTab] = useState<ActiveTab>('builder');
  const [exams, setExams] = useState<Exam[]>([]);
  const [persistedExamIds, setPersistedExamIds] = useState<Set<string>>(new Set());
  const [activeExamId, setActiveExamId] = useState<string>('');
  const [results, setResults] = useState<ExamResult[]>([]);
  const [isSavingExam, setIsSavingExam] = useState(false);

  const [userSavedApiKey, setUserSavedApiKey] = useState('');
  const [userSavedProvider, setUserSavedProvider] = useState<ApiProvider>('auto');
  const [apiKeyStatus, setApiKeyStatus] = useState<ApiKeyStatus>({
    hasUserKey: false,
    keyHint: '',
    provider: 'auto',
    resolvedProvider: 'gemini',
    hasServerFallbackKey: false,
  });

  const [toasts, setToasts] = useState<ToastMessage[]>([]);
  const seededDefaultExamRef = useRef(false);

  const notify = useCallback((text: string, type: 'success' | 'error' | 'info' = 'info') => {
    const id = crypto.randomUUID();
    setToasts((prev) => [...prev, { id, text, type }]);
    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 3800);
  }, []);

  // Boot Firebase anonymous auth (no email) + connection check after teacher logs in
  useEffect(() => {
    if (!authToken || !teacherUser) return;

    let cancelled = false;
    async function initFirebaseAndSession() {
      await testConnection();
      const authRes = await ensureAnonymousFirebaseAuth();
      if (cancelled) return;

      if (authRes.anonymousDisabled) {
        setAnonymousAuthBlocked(true);
        const fallback = createDefaultExam('local-preview', teacherUser!.username);
        setExams([fallback]);
        setActiveExamId(fallback.id);
      } else if (authRes.user) {
        setFirebaseUid(authRes.user.uid);
        setAnonymousAuthBlocked(false);
      }

      try {
        const res = await fetch('/api/settings/api-key', {
          headers: { Authorization: `Bearer ${authToken}` },
        });
        if (res.ok) {
          const status = (await res.json()) as ApiKeyStatus;
          if (!cancelled) setApiKeyStatus(status);
        }
      } catch {
        // Ignore transient session fetch error
      }
    }

    initFirebaseAndSession();
    return () => {
      cancelled = true;
    };
  }, [authToken, teacherUser]);

  // Load user's saved Gemini API key from private Firestore doc and sync to Express session
  useEffect(() => {
    if (!firebaseUid || !authToken) return;

    let cancelled = false;
    async function loadUserPrivateKey() {
      const pathStr = `users/${firebaseUid}/private/api_config`;
      try {
        const snap = await getDoc(doc(db, 'users', firebaseUid!, 'private', 'api_config'));
        if (cancelled || !snap.exists()) return;
        const data = snap.data() as { apiKey?: string; keyHint?: string; provider?: ApiProvider };
        const key = (data.apiKey || '').trim();
        const provider = data.provider || 'auto';
        if (key) {
          setUserSavedApiKey(key);
          setUserSavedProvider(provider);
          const syncRes = await fetch('/api/settings/api-key', {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Authorization: `Bearer ${authToken}`,
            },
            body: JSON.stringify({ apiKey: key, provider }),
          });
          if (syncRes.ok) {
            const status = (await syncRes.json()) as ApiKeyStatus;
            if (!cancelled) setApiKeyStatus(status);
          }
        }
      } catch (err) {
        handleFirestoreError(err, OperationType.GET, pathStr);
      }
    }

    loadUserPrivateKey();
    return () => {
      cancelled = true;
    };
  }, [firebaseUid, authToken]);

  // Subscribe to Firestore exams & exam_results
  useEffect(() => {
    if (!firebaseUid || !teacherUser) return;

    const examsQuery = query(
      collection(db, 'exams'),
      where('teacherUsername', '==', teacherUser.username),
      limit(50)
    );

    const unsubExams = onSnapshot(
      examsQuery,
      (snapshot) => {
        const list: Exam[] = [];
        const ids = new Set<string>();
        snapshot.forEach((docSnap) => {
          const raw = docSnap.data() as Exam;
          ids.add(docSnap.id);
          list.push({
            ...raw,
            id: docSnap.id,
            updatedAtMs: timestampToMs(raw.updatedAt),
          });
        });

        list.sort((a, b) => (b.updatedAtMs || 0) - (a.updatedAtMs || 0));
        setPersistedExamIds(ids);

        if (list.length > 0) {
          setExams(list);
          setActiveExamId((prev) => (prev && list.some((e) => e.id === prev) ? prev : list[0].id));
        } else if (!seededDefaultExamRef.current) {
          seededDefaultExamRef.current = true;
          const initial = createDefaultExam(firebaseUid, teacherUser.username);
          setExams([initial]);
          setActiveExamId(initial.id);
          // Persist initial exam cleanly
          setDoc(doc(db, 'exams', initial.id), {
            id: initial.id,
            title: initial.title,
            subject: initial.subject,
            studentClass: initial.studentClass,
            totalScore: initial.totalScore,
            questions: initial.questions,
            ownerUid: firebaseUid,
            teacherUsername: teacherUser.username,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          }).catch((err) => handleFirestoreError(err, OperationType.CREATE, `exams/${initial.id}`));
        }
      },
      (err) => {
        handleFirestoreError(err, OperationType.LIST, 'exams');
      }
    );

    const resultsQuery = query(
      collection(db, 'exam_results'),
      where('teacherUsername', '==', teacherUser.username),
      limit(200)
    );

    const unsubResults = onSnapshot(
      resultsQuery,
      (snapshot) => {
        const list: ExamResult[] = [];
        snapshot.forEach((docSnap) => {
          const raw = docSnap.data() as ExamResult;
          list.push({
            ...raw,
            id: docSnap.id,
            createdAtMs: timestampToMs(raw.createdAt),
          });
        });
        list.sort((a, b) => (b.createdAtMs || 0) - (a.createdAtMs || 0));
        setResults(list);
      },
      (err) => {
        handleFirestoreError(err, OperationType.LIST, 'exam_results');
      }
    );

    return () => {
      unsubExams();
      unsubResults();
    };
  }, [firebaseUid, teacherUser]);

  const activeExam = exams.find((e) => e.id === activeExamId) || exams[0] || null;

  function handleUpdateDraft(updated: Exam) {
    setExams((prev) => prev.map((e) => (e.id === updated.id ? updated : e)));
  }

  async function persistExam(examToSave: Exam): Promise<void> {
    if (!firebaseUid || !teacherUser) {
      notify('Ative a autenticação anônima no Firebase para salvar na nuvem.', 'error');
      return;
    }

    const cleanTitle = examToSave.title.trim().slice(0, 120) || 'Avaliação Sem Título';
    const cleanSubject = examToSave.subject.trim().slice(0, 80);
    const cleanClass = examToSave.studentClass.trim().slice(0, 60);
    const cleanScore = Math.min(1000, Math.max(1, Number(examToSave.totalScore) || 10));
    const cleanQuestions = examToSave.questions.slice(0, 50).map((q, i) => ({
      num: i + 1,
      type: q.type === 'open' ? 'open' : 'objective',
      answer: (q.answer || 'A').slice(0, 1),
      expectedAnswer: (q.expectedAnswer || '').slice(0, 32).toUpperCase(),
    }));

    setIsSavingExam(true);
    const pathStr = `exams/${examToSave.id}`;
    try {
      if (persistedExamIds.has(examToSave.id)) {
        await updateDoc(doc(db, 'exams', examToSave.id), {
          title: cleanTitle,
          subject: cleanSubject,
          studentClass: cleanClass,
          totalScore: cleanScore,
          questions: cleanQuestions,
          updatedAt: serverTimestamp(),
        });
      } else {
        await setDoc(doc(db, 'exams', examToSave.id), {
          id: examToSave.id,
          title: cleanTitle,
          subject: cleanSubject,
          studentClass: cleanClass,
          totalScore: cleanScore,
          questions: cleanQuestions,
          ownerUid: firebaseUid,
          teacherUsername: teacherUser.username,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }
      notify(`Prova "${cleanTitle}" salva no Firebase.`, 'success');
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, pathStr);
    } finally {
      setIsSavingExam(false);
    }
  }

  function handleCreateNewExam() {
    if (!teacherUser) return;
    const newExam = createDefaultExam(firebaseUid || 'local-preview', teacherUser.username);
    newExam.title = `Avaliação ${exams.length + 1}`;
    setExams((prev) => [newExam, ...prev]);
    setActiveExamId(newExam.id);
    if (firebaseUid) {
      persistExam(newExam);
    }
  }

  async function handleDeleteExam(examId: string) {
    if (!firebaseUid) return;
    try {
      await deleteDoc(doc(db, 'exams', examId));
      notify('Prova removida do banco de dados.', 'info');
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, `exams/${examId}`);
    }
  }

  async function handleSaveResult(payload: {
    exam: Exam;
    studentName: string;
    studentRegistration: string;
    answers: ScannedAnswer[];
    score: number;
    correctCount: number;
    wrongCount: number;
  }) {
    if (!firebaseUid || !teacherUser) {
      notify('Firebase não conectado. Verifique as instruções no topo.', 'error');
      return;
    }

    // Ensure parent exam exists before saving result (referential integrity rule)
    if (!persistedExamIds.has(payload.exam.id)) {
      await persistExam(payload.exam);
    }

    const resultId = `RES-${crypto.randomUUID().replace(/-/g, '').slice(0, 16)}`;
    const cleanAnswers = payload.answers.slice(0, 50).map((a) => ({
      num: Number(a.num),
      type: a.type === 'open' ? 'open' : 'objective',
      selected: (a.selected || '').slice(0, 2),
      writtenText: (a.writtenText || '').slice(0, 32),
      openScore: Number(a.openScore || 0),
      feedback: (a.feedback || '').slice(0, 200),
    }));

    const pathStr = `exam_results/${resultId}`;
    try {
      await setDoc(doc(db, 'exam_results', resultId), {
        id: resultId,
        examId: payload.exam.id,
        examTitle: payload.exam.title.trim().slice(0, 120) || 'Prova',
        studentClass: payload.exam.studentClass.trim().slice(0, 60),
        studentName: payload.studentName.trim().slice(0, 80) || 'ALUNO SEM NOME',
        studentRegistration: payload.studentRegistration.trim().slice(0, 20),
        score: Math.min(1000, Math.max(0, Number(payload.score) || 0)),
        totalScore: Math.min(1000, Math.max(1, Number(payload.exam.totalScore) || 10)),
        correctCount: Math.max(0, Math.round(payload.correctCount)),
        wrongCount: Math.max(0, Math.round(payload.wrongCount)),
        totalQuestions: Math.max(1, payload.exam.questions.length),
        answers: cleanAnswers,
        ownerUid: firebaseUid,
        teacherUsername: teacherUser.username,
        createdAt: serverTimestamp(),
      });
      notify(`Nota de ${payload.studentName} salva no relatório!`, 'success');
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, pathStr);
    }
  }

  async function handleDeleteResult(resultId: string) {
    if (!firebaseUid) return;
    try {
      await deleteDoc(doc(db, 'exam_results', resultId));
      notify('Registro removido do relatório.', 'info');
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, `exam_results/${resultId}`);
    }
  }

  async function handleClearExamResults(examId: string) {
    if (!firebaseUid) return;
    const toDelete = results.filter((r) => r.examId === examId);
    for (const item of toDelete) {
      try {
        await deleteDoc(doc(db, 'exam_results', item.id));
      } catch (err) {
        handleFirestoreError(err, OperationType.DELETE, `exam_results/${item.id}`);
      }
    }
    notify('Notas da prova removidas.', 'info');
  }

  async function handleSaveApiKey(rawKey: string, provider: ApiProvider) {
    const cleanKey = rawKey.trim().slice(0, 256);
    const res = await fetch('/api/settings/api-key', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${authToken}`,
      },
      body: JSON.stringify({ apiKey: cleanKey, provider }),
    });
    const status = (await res.json()) as ApiKeyStatus & { error?: string };
    if (!res.ok) {
      notify(status.error || 'Erro ao salvar chave API.', 'error');
      return;
    }

    setUserSavedApiKey(cleanKey);
    setUserSavedProvider(provider);
    setApiKeyStatus(status);

    if (firebaseUid) {
      const pathStr = `users/${firebaseUid}/private/api_config`;
      try {
        await setDoc(doc(db, 'users', firebaseUid, 'private', 'api_config'), {
          ownerUid: firebaseUid,
          provider,
          apiKey: cleanKey,
          keyHint: maskKey(cleanKey),
          updatedAt: serverTimestamp(),
        });
      } catch (err) {
        handleFirestoreError(err, OperationType.WRITE, pathStr);
      }
    }

    notify('Chave API salva no banco de dados e ativada!', 'success');
  }

  async function handleClearApiKey() {
    const res = await fetch('/api/settings/api-key', {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${authToken}` },
    });
    if (res.ok) {
      const status = (await res.json()) as ApiKeyStatus;
      setApiKeyStatus(status);
    }
    setUserSavedApiKey('');
    setUserSavedProvider('auto');

    if (firebaseUid) {
      const pathStr = `users/${firebaseUid}/private/api_config`;
      try {
        await deleteDoc(doc(db, 'users', firebaseUid, 'private', 'api_config'));
      } catch (err) {
        handleFirestoreError(err, OperationType.DELETE, pathStr);
      }
    }
    notify('Chave API removida.', 'info');
  }

  function handleLogout() {
    setAuthToken('');
    setTeacherUser(null);
    setUserSavedApiKey('');
    setUserSavedProvider('auto');
    setActiveTab('builder');
  }

  if (!authToken || !teacherUser) {
    return (
      <LoginView
        onLoginSuccess={(token, user) => {
          setAuthToken(token);
          setTeacherUser(user);
        }}
      />
    );
  }

  return (
    <div className="min-h-screen flex flex-col bg-slate-50 text-slate-900">
      {/* Notificações */}
      <div className="fixed top-4 right-4 z-50 flex flex-col gap-2 max-w-sm w-full pointer-events-none px-4 sm:px-0">
        {toasts.map((t) => (
          <div
            key={t.id}
            className={`px-4 py-3 rounded-lg shadow-md text-xs sm:text-sm font-medium pointer-events-auto ${
              t.type === 'success'
                ? 'bg-emerald-700 text-white'
                : t.type === 'error'
                ? 'bg-rose-700 text-white'
                : 'bg-slate-900 text-white'
            }`}
          >
            {t.text}
          </div>
        ))}
      </div>

      {/* Cabeçalho Principal */}
      <header className="bg-white border-b border-slate-200 sticky top-0 z-30">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 h-14 sm:h-16 flex items-center justify-between gap-4 sm:gap-8">
          {/* Zona 1: Wordmark */}
          <span className="text-sm sm:text-lg font-extrabold tracking-tight text-slate-900 whitespace-nowrap shrink-0">
            Correção &amp; Prova Flash
          </span>

          {/* Zona 2: Navegação Desktop */}
          <nav className="hidden md:flex items-center gap-6">
            <button
              type="button"
              onClick={() => setActiveTab('builder')}
              className={`py-1 text-sm font-semibold border-b-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                activeTab === 'builder'
                  ? 'border-indigo-700 text-indigo-700'
                  : 'border-transparent text-slate-600 hover:text-slate-900'
              }`}
            >
              Gabarito &amp; Cartão
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('scanner')}
              className={`py-1 text-sm font-semibold border-b-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                activeTab === 'scanner'
                  ? 'border-indigo-700 text-indigo-700'
                  : 'border-transparent text-slate-600 hover:text-slate-900'
              }`}
            >
              Corrigir com IA
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('report')}
              className={`py-1 text-sm font-semibold border-b-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                activeTab === 'report'
                  ? 'border-indigo-700 text-indigo-700'
                  : 'border-transparent text-slate-600 hover:text-slate-900'
              }`}
            >
              Relatório da Prova
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('apikey')}
              className={`py-1 text-sm font-semibold border-b-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                activeTab === 'apikey'
                  ? 'border-indigo-700 text-indigo-700'
                  : 'border-transparent text-slate-600 hover:text-slate-900'
              }`}
            >
              Chave API
            </button>
          </nav>

          {/* Zona 3: Ação Primária (Sair) */}
          <div className="shrink-0">
            <button
              type="button"
              onClick={handleLogout}
              className="px-3 py-1.5 sm:px-3.5 sm:py-2 rounded-lg border border-slate-200 bg-white hover:bg-slate-100 text-slate-800 text-xs font-semibold inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span className="sm:hidden">Sair</span>
              <span className="hidden sm:inline">Sair ({teacherUser.username})</span>
            </button>
          </div>
        </div>
      </header>

      {/* Navegação Mobile Completa (sempre visível em telas pequenas) */}
      <nav
        aria-label="Menu principal móvel"
        className="md:hidden bg-white border-b border-slate-200 px-2 py-2 grid grid-cols-4 gap-1.5"
      >
        <button
          type="button"
          onClick={() => setActiveTab('builder')}
          className={`min-h-[42px] px-2 py-1.5 rounded-lg text-xs font-semibold transition-colors text-center whitespace-nowrap truncate cursor-pointer ${
            activeTab === 'builder'
              ? 'bg-indigo-700 text-white'
              : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
          }`}
        >
          Gabarito
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('scanner')}
          className={`min-h-[42px] px-2 py-1.5 rounded-lg text-xs font-semibold transition-colors text-center whitespace-nowrap truncate cursor-pointer ${
            activeTab === 'scanner'
              ? 'bg-indigo-700 text-white'
              : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
          }`}
        >
          Corrigir
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('report')}
          className={`min-h-[42px] px-2 py-1.5 rounded-lg text-xs font-semibold transition-colors text-center whitespace-nowrap truncate cursor-pointer ${
            activeTab === 'report'
              ? 'bg-indigo-700 text-white'
              : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
          }`}
        >
          Relatório
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('apikey')}
          className={`min-h-[42px] px-2 py-1.5 rounded-lg text-xs font-semibold transition-colors text-center whitespace-nowrap truncate cursor-pointer ${
            activeTab === 'apikey'
              ? 'bg-indigo-700 text-white'
              : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
          }`}
        >
          Chave API
        </button>
      </nav>

      {/* Alerta se Login Anônimo no Firebase Console precisar ser habilitado */}
      {anonymousAuthBlocked && (
        <div className="max-w-7xl w-full mx-auto px-4 sm:px-6 pt-4">
          <div className="p-4 rounded-xl bg-amber-50 border border-amber-200 flex items-start gap-3 text-xs text-amber-900">
            <AlertTriangle className="w-5 h-5 text-amber-700 shrink-0 mt-0.5" />
            <div className="space-y-1">
              <p className="font-bold">
                Ative a autenticação Anônima no Firebase para sincronizar sem e-mail:
              </p>
              <p>
                No Console do Firebase (Authentication &gt; Sign-in method), habilite o provedor{' '}
                <strong>Anônimo</strong> e recarregue a página.
              </p>
            </div>
          </div>
        </div>
      )}

      {/* Conteúdo Principal */}
      <main className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 py-6">
        {activeTab === 'builder' && activeExam && (
          <ExamBuilderTab
            exams={exams}
            activeExam={activeExam}
            isSaving={isSavingExam}
            onUpdateDraft={handleUpdateDraft}
            onSaveExam={persistExam}
            onCreateNewExam={handleCreateNewExam}
            onSelectExam={setActiveExamId}
            onDeleteExam={handleDeleteExam}
          />
        )}

        {activeTab === 'scanner' && activeExam && (
          <GradeScannerTab
            authToken={authToken}
            userSavedApiKey={userSavedApiKey}
            userSavedProvider={userSavedProvider}
            exams={exams}
            activeExam={activeExam}
            onSelectExam={setActiveExamId}
            onSaveResult={handleSaveResult}
            onNotify={notify}
          />
        )}

        {activeTab === 'report' && activeExam && (
          <ExamReportTab
            exams={exams}
            activeExam={activeExam}
            results={results}
            onSelectExam={setActiveExamId}
            onDeleteResult={handleDeleteResult}
            onClearExamResults={handleClearExamResults}
            onNotify={notify}
          />
        )}

        {activeTab === 'apikey' && (
          <ApiKeySettingsPanel
            apiKeyStatus={apiKeyStatus}
            onSaveApiKey={handleSaveApiKey}
            onClearApiKey={handleClearApiKey}
          />
        )}
      </main>
    </div>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <MainApp />
    </ErrorBoundary>
  );
}
