export type QuestionType = 'objective' | 'open';

export interface ExamQuestion {
  num: number;
  type: QuestionType;
  answer: string; // 'A' | 'B' | 'C' | 'D' | 'E'
  expectedAnswer: string; // Max 32 uppercase chars for open questions
}

export interface Exam {
  id: string;
  title: string; // NOME DA PROVA
  subject: string;
  studentClass: string;
  totalScore: number;
  questions: ExamQuestion[];
  ownerUid: string;
  teacherUsername: string;
  createdAt?: unknown;
  updatedAt?: unknown;
  updatedAtMs?: number;
}

export interface ScannedAnswer {
  num: number;
  type: QuestionType;
  selected?: string;
  writtenText?: string;
  openScore?: number;
  feedback?: string;
  expectedAnswer?: string;
}

export interface ExamResult {
  id: string;
  examId: string;
  examTitle: string;
  studentClass: string;
  studentName: string;
  studentRegistration: string;
  score: number;
  totalScore: number;
  correctCount: number;
  wrongCount: number;
  totalQuestions: number;
  answers: ScannedAnswer[];
  ownerUid: string;
  teacherUsername: string;
  createdAt?: unknown;
  createdAtMs?: number;
}

export interface TeacherUser {
  username: string;
  displayName: string;
}

export type ApiProvider =
  | 'auto'
  | 'gemini'
  | 'openai'
  | 'meta_llama'
  | 'meta_groq'
  | 'meta_together'
  | 'meta_openrouter';

export interface ApiKeyStatus {
  hasUserKey: boolean;
  keyHint: string;
  provider: ApiProvider;
  resolvedProvider: Exclude<ApiProvider, 'auto'>;
  hasServerFallbackKey: boolean;
}
