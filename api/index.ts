import crypto from 'node:crypto';
import express, { type NextFunction, type Request, type Response } from 'express';
import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';

const TEACHER_USERNAME = (process.env.TEACHER_USERNAME || 'professor.thiago').trim();
const DEFAULT_TEACHER_SALT = '0e6b3307799f98142717cd7123437517';
const DEFAULT_TEACHER_HASH =
  'df6ac2141aa7a0bec27625716c2aaba535615f09e938059a0eb93a4ba785180ad36d77e09ad5102ed913534751ecab4ddfba524d413f88915e866b7e34ad3de8';

const SESSION_SECRET = process.env.SESSION_SECRET?.trim() || crypto.randomBytes(32).toString('hex');
const TOKEN_TTL_MS = 1000 * 60 * 60 * 24;

type ApiProvider =
  | 'auto'
  | 'gemini'
  | 'openai'
  | 'meta_llama'
  | 'meta_groq'
  | 'meta_together'
  | 'meta_openrouter';

type ResolvedProvider = Exclude<ApiProvider, 'auto'>;

const ALLOWED_PROVIDERS: ApiProvider[] = [
  'auto',
  'gemini',
  'openai',
  'meta_llama',
  'meta_groq',
  'meta_together',
  'meta_openrouter',
];

const OPENAI_COMPAT_ENDPOINTS: Record<
  Exclude<ResolvedProvider, 'gemini'>,
  { url: string; models: string[]; modelsListUrl?: string; label: string }
> = {
  openai: {
    url: 'https://api.openai.com/v1/chat/completions',
    models: ['gpt-4o-mini', 'gpt-4o'],
    modelsListUrl: 'https://api.openai.com/v1/models',
    label: 'OpenAI (GPT)',
  },
  meta_llama: {
    url: 'https://api.llama.com/compat/v1/chat/completions',
    models: [
      'Llama-4-Scout-17B-16E-Instruct-FP8',
      'Llama-4-Maverick-17B-128E-Instruct-FP8',
      'Llama-4-Scout-17B-16E-Instruct',
    ],
    label: 'Meta Llama API',
  },
  meta_groq: {
    url: 'https://api.groq.com/openai/v1/chat/completions',
    models: [
      'qwen/qwen3.8-27b',
      'meta-models/muse-spark-open',
      'meta-llama/llama-4-maverick-17b-128e-instruct',
    ],
    modelsListUrl: 'https://api.groq.com/openai/v1/models',
    label: 'Groq Vision',
  },
  meta_together: {
    url: 'https://api.together.xyz/v1/chat/completions',
    models: [
      'meta-llama/Llama-4-Scout-17B-16E-Instruct',
      'meta-llama/Llama-4-Maverick-17B-128E-Instruct-FP8',
    ],
    modelsListUrl: 'https://api.together.xyz/v1/models',
    label: 'Meta Llama (Together AI)',
  },
  meta_openrouter: {
    url: 'https://openrouter.ai/api/v1/chat/completions',
    models: [
      'meta-llama/llama-4-scout',
      'meta-llama/llama-4-maverick',
      'meta-llama/llama-4-scout:free',
      'google/gemini-2.5-flash',
    ],
    modelsListUrl: 'https://openrouter.ai/api/v1/models',
    label: 'Meta Llama (OpenRouter)',
  },
};

interface SavedKeyConfig {
  apiKey: string;
  provider: ApiProvider;
}

const userApiConfigs = new Map<string, SavedKeyConfig>();

interface AuthenticatedRequest extends Request {
  teacherUser?: string;
}

interface ParsedGradeResult {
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
}

function maskApiKey(key: string): string {
  const clean = key.trim();
  if (!clean) return '';
  if (clean.length <= 10) return '••••••••';
  return `${clean.slice(0, 4)}••••${clean.slice(-4)}`;
}

function normalizeProvider(val: unknown): ApiProvider {
  if (typeof val === 'string' && ALLOWED_PROVIDERS.includes(val as ApiProvider)) {
    return val as ApiProvider;
  }
  return 'auto';
}

function resolveProvider(apiKey: string, chosen: ApiProvider): ResolvedProvider {
  if (chosen !== 'auto') return chosen;
  const clean = apiKey.trim();
  if (clean.startsWith('AIza')) return 'gemini';
  if (clean.startsWith('gsk_')) return 'meta_groq';
  if (clean.startsWith('LLM|')) return 'meta_llama';
  if (clean.startsWith('sk-or-')) return 'meta_openrouter';
  if (clean.startsWith('tgp_v1_') || clean.startsWith('tok_')) return 'meta_together';
  if (clean.startsWith('sk-')) return 'openai';
  return 'gemini';
}

function verifyPassword(inputPassword: string): boolean {
  const envPassword = process.env.TEACHER_PASSWORD?.trim();
  if (envPassword) {
    const a = Buffer.from(inputPassword, 'utf8');
    const b = Buffer.from(envPassword, 'utf8');
    if (a.length !== b.length) return false;
    return crypto.timingSafeEqual(a, b);
  }

  const derived = crypto.scryptSync(inputPassword, DEFAULT_TEACHER_SALT, 64);
  const expected = Buffer.from(DEFAULT_TEACHER_HASH, 'hex');
  if (derived.length !== expected.length) return false;
  return crypto.timingSafeEqual(derived, expected);
}

function signSessionToken(username: string): string {
  const payload = {
    sub: username,
    iat: Date.now(),
    exp: Date.now() + TOKEN_TTL_MS,
  };
  const encodedPayload = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const signature = crypto
    .createHmac('sha256', SESSION_SECRET)
    .update(encodedPayload)
    .digest('base64url');
  return `${encodedPayload}.${signature}`;
}

function verifySessionToken(token: string): string | null {
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [encodedPayload, signature] = parts;
  if (!encodedPayload || !signature) return null;

  const expectedSig = crypto
    .createHmac('sha256', SESSION_SECRET)
    .update(encodedPayload)
    .digest('base64url');

  const sigBuf = Buffer.from(signature, 'utf8');
  const expectedBuf = Buffer.from(expectedSig, 'utf8');
  if (sigBuf.length !== expectedBuf.length || !crypto.timingSafeEqual(sigBuf, expectedBuf)) {
    return null;
  }

  try {
    const payload = JSON.parse(Buffer.from(encodedPayload, 'base64url').toString('utf8')) as {
      sub?: string;
      exp?: number;
    };
    if (!payload.sub || typeof payload.exp !== 'number' || payload.exp < Date.now()) {
      return null;
    }
    return payload.sub;
  } catch {
    return null;
  }
}

function requireTeacherAuth(req: AuthenticatedRequest, res: Response, next: NextFunction): void {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    res.status(401).json({ error: 'Sessão não autenticada. Faça login novamente.' });
    return;
  }
  const token = authHeader.slice('Bearer '.length).trim();
  const username = verifySessionToken(token);
  if (!username) {
    res.status(401).json({ error: 'Sessão expirada ou inválida. Faça login novamente.' });
    return;
  }
  req.teacherUser = username;
  next();
}

function buildApiKeyStatus(saved?: SavedKeyConfig) {
  const key = saved?.apiKey || '';
  const provider = saved?.provider || 'auto';
  return {
    hasUserKey: Boolean(key),
    keyHint: maskApiKey(key),
    provider,
    resolvedProvider: resolveProvider(key, provider),
    hasServerFallbackKey: Boolean(process.env.GEMINI_API_KEY?.trim()),
  };
}

function extractJsonObject(rawText: string): ParsedGradeResult {
  const withoutThink = rawText.replace(/<think>[\s\S]*?<\/think>/gi, '').trim();
  const clean = withoutThink.replace(/^```json\s*/i, '').replace(/```\s*$/i, '').trim();
  try {
    return JSON.parse(clean) as ParsedGradeResult;
  } catch {
    const firstBrace = clean.indexOf('{');
    const lastBrace = clean.lastIndexOf('}');
    if (firstBrace !== -1 && lastBrace > firstBrace) {
      return JSON.parse(clean.slice(firstBrace, lastBrace + 1)) as ParsedGradeResult;
    }
    throw new Error('INVALID_JSON_RESPONSE');
  }
}

async function callGeminiModel(
  ai: GoogleGenAI,
  model: string,
  imageBase64: string,
  mimeType: string,
  promptText: string,
  useThinking: boolean
): Promise<ParsedGradeResult> {
  const response = await ai.models.generateContent({
    model,
    contents: {
      parts: [
        {
          inlineData: {
            mimeType,
            data: imageBase64,
          },
        },
        {
          text: promptText,
        },
      ],
    },
    config: {
      ...(useThinking ? { thinkingConfig: { thinkingLevel: ThinkingLevel.LOW } } : {}),
      responseMimeType: 'application/json',
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          examName: { type: Type.STRING },
          studentName: { type: Type.STRING },
          studentRegistration: { type: Type.STRING },
          answers: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                n: { type: Type.INTEGER },
                opt: { type: Type.STRING },
                txt: { type: Type.STRING },
                sc: { type: Type.NUMBER },
                feedback: { type: Type.STRING },
              },
              required: ['n'],
            },
          },
        },
        required: ['examName', 'studentName', 'answers'],
      },
    },
  });

  const rawText = (response.text ?? '').trim();
  if (!rawText) {
    throw new Error('EMPTY_AI_RESPONSE');
  }
  return extractJsonObject(rawText);
}

async function gradeWithGemini(
  apiKey: string,
  imageBase64: string,
  mimeType: string,
  promptText: string
): Promise<ParsedGradeResult> {
  const ai = new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });

  try {
    return await callGeminiModel(ai, 'gemini-4-hydrogen', imageBase64, mimeType, promptText, true);
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    const isModelUnavailable =
      msg.includes('404') ||
      msg.includes('NOT_FOUND') ||
      msg.toLowerCase().includes('not found') ||
      msg.toLowerCase().includes('not supported') ||
      (msg.toLowerCase().includes('model') && !msg.includes('API_KEY_INVALID'));
    if (isModelUnavailable) {
      return await callGeminiModel(ai, 'gemini-2.5-flash', imageBase64, mimeType, promptText, false);
    }
    throw err;
  }
}

async function discoverVisionModels(
  modelsListUrl: string,
  headers: Record<string, string>,
  alreadyTried: Set<string>
): Promise<string[]> {
  try {
    const res = await fetch(modelsListUrl, { method: 'GET', headers });
    if (!res.ok) return [];
    const payload = (await res.json()) as { data?: Array<{ id?: string }> } | Array<{ id?: string }>;
    const list = Array.isArray(payload) ? payload : Array.isArray(payload?.data) ? payload.data : [];
    const visionRegex = /(vision|qwen3\.8|muse|llama-4|pixtral|llava|vl|gpt-4o|gemini)/i;
    return list
      .map((m) => (typeof m?.id === 'string' ? m.id.trim() : ''))
      .filter((id) => Boolean(id) && !alreadyTried.has(id) && visionRegex.test(id))
      .slice(0, 3);
  } catch {
    return [];
  }
}

async function callOpenAICompatibleSingleModel(
  url: string,
  label: string,
  provider: Exclude<ResolvedProvider, 'gemini'>,
  model: string,
  headers: Record<string, string>,
  jsonSchemaPrompt: string,
  imageBase64: string,
  mimeType: string
): Promise<
  | { ok: true; parsed: ParsedGradeResult }
  | { ok: false; retryNextModel: boolean; status: number; detail: string }
> {
  const requestBody: Record<string, unknown> = {
    model,
    temperature: 0.1,
    messages: [
      {
        role: 'user',
        content: [
          { type: 'text', text: jsonSchemaPrompt },
          {
            type: 'image_url',
            image_url: {
              url: `data:${mimeType};base64,${imageBase64}`,
            },
          },
        ],
      },
    ],
  };

  if (provider === 'openai') {
    requestBody.response_format = { type: 'json_object' };
  }

  const upstreamRes = await fetch(url, {
    method: 'POST',
    headers,
    body: JSON.stringify(requestBody),
  });

  if (!upstreamRes.ok) {
    const errBody = await upstreamRes.text().catch(() => '');
    let cleanDetail = errBody.slice(0, 220);
    try {
      const parsedErr = JSON.parse(errBody) as { error?: { message?: string } };
      if (parsedErr?.error?.message) {
        cleanDetail = parsedErr.error.message.slice(0, 220);
      }
    } catch {
      // Keep raw truncated detail
    }

    if (upstreamRes.status === 401 || upstreamRes.status === 403) {
      throw new Error(`PROVIDER_AUTH_${label}: ${cleanDetail}`);
    }
    if (upstreamRes.status === 429) {
      throw new Error(`PROVIDER_RATE_LIMIT_${label}: ${cleanDetail}`);
    }

    const lower = cleanDetail.toLowerCase();
    const isModelError =
      upstreamRes.status === 404 ||
      lower.includes('decommissioned') ||
      lower.includes('does not exist') ||
      lower.includes('do not have access') ||
      lower.includes('not found') ||
      lower.includes('does not support image') ||
      lower.includes('not a multimodal') ||
      lower.includes('vision');

    if (isModelError) {
      return {
        ok: false,
        retryNextModel: true,
        status: upstreamRes.status,
        detail: cleanDetail,
      };
    }

    throw new Error(`PROVIDER_HTTP_${upstreamRes.status}_${label}: ${cleanDetail}`);
  }

  const data = (await upstreamRes.json()) as {
    choices?: Array<{
      message?: {
        content?: string | Array<{ type?: string; text?: string }>;
      };
    }>;
  };

  const content = data?.choices?.[0]?.message?.content;
  const rawText =
    typeof content === 'string'
      ? content
      : Array.isArray(content)
      ? content.map((p) => p.text || '').join('')
      : '';

  if (!rawText.trim()) {
    throw new Error('EMPTY_AI_RESPONSE');
  }
  return { ok: true, parsed: extractJsonObject(rawText) };
}

async function gradeWithOpenAICompatible(
  provider: Exclude<ResolvedProvider, 'gemini'>,
  apiKey: string,
  imageBase64: string,
  mimeType: string,
  promptText: string
): Promise<ParsedGradeResult> {
  const cfg = OPENAI_COMPAT_ENDPOINTS[provider];
  const jsonSchemaPrompt = `${promptText}

Responda EXCLUSIVAMENTE com um JSON válido neste formato exato, sem texto adicional ou markdown:
{
  "examName": "string",
  "studentName": "string",
  "studentRegistration": "string",
  "answers": [
    { "n": 1, "opt": "A", "txt": "", "sc": 1, "feedback": "" }
  ]
}`;

  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    Authorization: `Bearer ${apiKey}`,
  };

  if (provider === 'meta_openrouter') {
    headers['X-Title'] = 'Correcao & Prova Flash';
  }

  const tried = new Set<string>();
  let lastError: { status: number; detail: string } | null = null;

  for (const model of cfg.models) {
    tried.add(model);
    const attempt = await callOpenAICompatibleSingleModel(
      cfg.url,
      cfg.label,
      provider,
      model,
      headers,
      jsonSchemaPrompt,
      imageBase64,
      mimeType
    );
    if (attempt.ok) {
      return attempt.parsed;
    }
    lastError = { status: attempt.status, detail: attempt.detail };
  }

  if (cfg.modelsListUrl) {
    const discoveredModels = await discoverVisionModels(cfg.modelsListUrl, headers, tried);
    for (const model of discoveredModels) {
      tried.add(model);
      const attempt = await callOpenAICompatibleSingleModel(
        cfg.url,
        cfg.label,
        provider,
        model,
        headers,
        jsonSchemaPrompt,
        imageBase64,
        mimeType
      );
      if (attempt.ok) {
        return attempt.parsed;
      }
      lastError = { status: attempt.status, detail: attempt.detail };
    }
  }

  throw new Error(
    `PROVIDER_HTTP_${lastError?.status || 404}_${cfg.label}: ${
      lastError?.detail || 'Nenhum modelo de visão disponível para esta chave API.'
    }`
  );
}

export function createApiApp() {
  const app = express();
  app.set('trust proxy', true);
  app.use(express.json({ limit: '10mb' }));

  app.get('/api/health', (_req: Request, res: Response) => {
    res.json({ ok: true });
  });

  app.post('/api/auth/login', (req: Request, res: Response) => {
    const body = req.body as { username?: unknown; password?: unknown };
    const username = typeof body?.username === 'string' ? body.username.trim() : '';
    const password = typeof body?.password === 'string' ? body.password : '';

    if (!username || !password) {
      res.status(400).json({ error: 'Informe o usuário e a senha.' });
      return;
    }

    if (username !== TEACHER_USERNAME || !verifyPassword(password)) {
      res.status(401).json({ error: 'Usuário ou senha incorretos.' });
      return;
    }

    const token = signSessionToken(username);
    res.json({
      token,
      user: {
        username,
        displayName: 'Prof. Thiago',
      },
    });
  });

  app.get('/api/auth/session', requireTeacherAuth, (req: AuthenticatedRequest, res: Response) => {
    const username = req.teacherUser || TEACHER_USERNAME;
    const saved = userApiConfigs.get(username);
    res.json({
      authenticated: true,
      user: {
        username,
        displayName: 'Prof. Thiago',
      },
      apiKeyStatus: buildApiKeyStatus(saved),
    });
  });

  app.post('/api/auth/logout', (_req: Request, res: Response) => {
    res.json({ ok: true });
  });

  app.get('/api/settings/api-key', requireTeacherAuth, (req: AuthenticatedRequest, res: Response) => {
    const username = req.teacherUser || TEACHER_USERNAME;
    const saved = userApiConfigs.get(username);
    res.json(buildApiKeyStatus(saved));
  });

  app.post('/api/settings/api-key', requireTeacherAuth, (req: AuthenticatedRequest, res: Response) => {
    const username = req.teacherUser || TEACHER_USERNAME;
    const body = req.body as { apiKey?: unknown; provider?: unknown };
    const apiKey = typeof body?.apiKey === 'string' ? body.apiKey.trim() : '';
    const provider = normalizeProvider(body?.provider);

    if (apiKey.length > 256) {
      res.status(400).json({ error: 'Chave API excede o tamanho máximo permitido.' });
      return;
    }

    if (!apiKey) {
      userApiConfigs.delete(username);
      res.json({
        saved: true,
        ...buildApiKeyStatus(undefined),
      });
      return;
    }

    const nextConfig: SavedKeyConfig = { apiKey, provider };
    userApiConfigs.set(username, nextConfig);
    res.json({
      saved: true,
      ...buildApiKeyStatus(nextConfig),
    });
  });

  app.delete('/api/settings/api-key', requireTeacherAuth, (req: AuthenticatedRequest, res: Response) => {
    const username = req.teacherUser || TEACHER_USERNAME;
    userApiConfigs.delete(username);
    res.json({
      cleared: true,
      ...buildApiKeyStatus(undefined),
    });
  });

  app.post('/api/grade-sheet', requireTeacherAuth, async (req: AuthenticatedRequest, res: Response) => {
    const username = req.teacherUser || TEACHER_USERNAME;
    const body = req.body as {
      imageBase64?: unknown;
      mimeType?: unknown;
      userApiKey?: unknown;
      userProvider?: unknown;
      exam?: {
        id?: string;
        title?: string;
        questions?: Array<{
          num: number;
          type: 'objective' | 'open';
          answer?: string;
          expectedAnswer?: string;
        }>;
      };
      knownExams?: Array<{ id: string; title: string }>;
    };

    const imageBase64 = typeof body?.imageBase64 === 'string' ? body.imageBase64.trim() : '';
    const mimeType = typeof body?.mimeType === 'string' ? body.mimeType.trim() : 'image/jpeg';
    const allowedMimes = ['image/jpeg', 'image/png', 'image/webp'];

    if (!imageBase64 || imageBase64.length > 8_000_000) {
      res.status(400).json({ error: 'Imagem inválida ou muito grande.' });
      return;
    }
    if (!allowedMimes.includes(mimeType)) {
      res.status(400).json({ error: 'Formato de imagem não suportado.' });
      return;
    }

    const questions = Array.isArray(body?.exam?.questions) ? body.exam.questions : [];
    if (questions.length === 0 || questions.length > 50) {
      res.status(400).json({ error: 'Selecione uma prova válida com 1 a 50 questões.' });
      return;
    }

    const bodyUserKey = typeof body?.userApiKey === 'string' ? body.userApiKey.trim() : '';
    const bodyProvider = normalizeProvider(body?.userProvider);

    if (bodyUserKey && bodyUserKey.length <= 256 && !userApiConfigs.has(username)) {
      userApiConfigs.set(username, { apiKey: bodyUserKey, provider: bodyProvider });
    }

    const savedConfig = userApiConfigs.get(username);
    const effectiveApiKey =
      savedConfig?.apiKey || bodyUserKey || process.env.GEMINI_API_KEY?.trim() || '';
    const effectiveProvider = savedConfig?.apiKey
      ? resolveProvider(savedConfig.apiKey, savedConfig.provider)
      : bodyUserKey
      ? resolveProvider(bodyUserKey, bodyProvider)
      : 'gemini';

    if (!effectiveApiKey) {
      res.status(400).json({
        error:
          'Nenhuma Chave API configurada. Salve sua chave (Google, GPT ou Meta) na aba Chave API.',
      });
      return;
    }

    const knownExamNames = Array.isArray(body?.knownExams)
      ? body.knownExams.map((e) => e.title).filter(Boolean).slice(0, 30)
      : [];

    const questionsSpec = questions
      .map((q) => {
        if (q.type === 'open') {
          return `Q${q.num}:ABERTA(gab="${(q.expectedAnswer || '').slice(0, 32)}")`;
        }
        return `Q${q.num}:OBJ`;
      })
      .join(', ');

    const promptText = `Você é um leitor óptico de alta precisão para cartões-resposta escolares (sem QR Code).
Analise esta foto do cartão-resposta e extraia:
1. "examName": leia exatamente o texto do campo "NOME DA PROVA" impresso no cabeçalho da folha. ${
      knownExamNames.length > 0
        ? `Provas conhecidas no banco de dados: [${knownExamNames.join(' | ')}]. Se corresponder claramente a uma delas, retorne o nome correspondente.`
        : ''
    }
2. "studentName": leia as 16 caixas manuscritas do campo "NOME DO ALUNO" em LETRAS MAIÚSCULAS (junte as letras formando o nome completo legível).
3. "studentRegistration": leia os 4 dígitos manuscritos do campo "Nº / MATRÍCULA" (apenas números, ou "" se vazio).
4. "answers": leia cada questão conforme a lista (${questionsSpec}):
   - Para questão OBJ: retorne "n" (número), "opt" ("A", "B", "C", "D", "E" ou "" se estiver em branco ou com dupla marcação).
   - Para questão ABERTA: retorne "n" (número), "txt" (texto manuscrito nas 32 caixas em MAIÚSCULAS, até 32 chars), "sc" (nota proporcional 0, 0.5 ou 1 comparando com o gabarito "gab") e "feedback" (justificativa curta de 1 frase em português).`;

    try {
      const parsed =
        effectiveProvider === 'gemini'
          ? await gradeWithGemini(effectiveApiKey, imageBase64, mimeType, promptText)
          : await gradeWithOpenAICompatible(
              effectiveProvider,
              effectiveApiKey,
              imageBase64,
              mimeType,
              promptText
            );

      res.json({
        providerUsed: effectiveProvider,
        examName: (parsed.examName || '').trim(),
        studentName: (parsed.studentName || '').trim().toUpperCase(),
        studentRegistration: (parsed.studentRegistration || '').replace(/\D/g, '').slice(0, 10),
        answers: Array.isArray(parsed.answers) ? parsed.answers : [],
      });
    } catch (error: unknown) {
      const msg = error instanceof Error ? error.message : String(error);
      if (msg.startsWith('PROVIDER_AUTH_')) {
        res.status(401).json({
          error: `Chave recusada (${msg.replace('PROVIDER_AUTH_', '')}). Verifique sua chave e o provedor.`,
        });
        return;
      }
      if (msg.startsWith('PROVIDER_RATE_LIMIT_')) {
        res.status(429).json({
          error: `Limite de uso atingido (${msg.replace('PROVIDER_RATE_LIMIT_', '')}). Aguarde e tente novamente.`,
        });
        return;
      }
      if (msg.startsWith('PROVIDER_HTTP_')) {
        res.status(400).json({
          error: `Erro do provedor (${msg.replace('PROVIDER_HTTP_', '')}).`,
        });
        return;
      }
      if (msg === 'INVALID_JSON_RESPONSE' || msg === 'EMPTY_AI_RESPONSE') {
        res.status(502).json({
          error: 'A IA não conseguiu estruturar a resposta desta foto. Tente uma imagem mais nítida.',
        });
        return;
      }
      if (msg.includes('API_KEY_INVALID')) {
        res.status(400).json({ error: 'Chave API Gemini inválida. Verifique a chave cadastrada.' });
        return;
      }
      if (msg.includes('PERMISSION_DENIED') || msg.includes('403')) {
        res.status(403).json({ error: 'Permissão negada pela API de IA. Verifique sua chave API.' });
        return;
      }
      if (msg.includes('RESOURCE_EXHAUSTED') || msg.includes('429')) {
        res.status(429).json({ error: 'Limite de requisições atingido na chave API. Tente novamente em instantes.' });
        return;
      }
      console.error('Erro no endpoint /api/grade-sheet:', msg);
      res.status(500).json({
        error: `Falha ao analisar com ${effectiveProvider}: ${msg.slice(0, 160)}`,
      });
    }
  });

  app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    const msg = err instanceof Error ? err.message : String(err);
    console.error('Erro interno da API:', msg);
    res.status(500).json({ error: 'Erro interno no servidor de autenticação.' });
  });

  return app;
}

export default createApiApp();
