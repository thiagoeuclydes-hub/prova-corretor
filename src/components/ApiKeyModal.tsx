import { useState, type FormEvent } from 'react';
import { CheckCircle2, Eye, EyeOff, KeyRound, ShieldCheck, Trash2 } from 'lucide-react';
import type { ApiKeyStatus, ApiProvider } from '../types';

const PROVIDER_OPTIONS: Array<{ value: ApiProvider; label: string; hint: string }> = [
  { value: 'auto', label: 'Detecção Automática (recomendado)', hint: 'Identifica Google, GPT ou Meta pelo prefixo da chave' },
  { value: 'gemini', label: 'Google Gemini', hint: 'Chaves iniciadas com AIza...' },
  { value: 'openai', label: 'OpenAI (GPT-4o Vision)', hint: 'Chaves iniciadas com sk-...' },
  { value: 'meta_llama', label: 'Meta Llama API', hint: 'Chaves iniciadas com LLM|...' },
  { value: 'meta_groq', label: 'Groq Vision (Qwen / Meta Llama)', hint: 'Chaves iniciadas com gsk_...' },
  { value: 'meta_together', label: 'Meta Llama (via Together AI)', hint: 'Chaves Together AI' },
  { value: 'meta_openrouter', label: 'Meta Llama (via OpenRouter)', hint: 'Chaves iniciadas com sk-or-...' },
];

const PROVIDER_LABELS: Record<Exclude<ApiProvider, 'auto'>, string> = {
  gemini: 'Google Gemini',
  openai: 'OpenAI (GPT)',
  meta_llama: 'Meta Llama API',
  meta_groq: 'Groq Vision',
  meta_together: 'Meta Llama (Together AI)',
  meta_openrouter: 'Meta Llama (OpenRouter)',
};

function detectPreviewProvider(key: string): Exclude<ApiProvider, 'auto'> {
  const clean = key.trim();
  if (clean.startsWith('AIza')) return 'gemini';
  if (clean.startsWith('gsk_')) return 'meta_groq';
  if (clean.startsWith('LLM|')) return 'meta_llama';
  if (clean.startsWith('sk-or-')) return 'meta_openrouter';
  if (clean.startsWith('tgp_v1_') || clean.startsWith('tok_')) return 'meta_together';
  if (clean.startsWith('sk-')) return 'openai';
  return 'gemini';
}

interface ApiKeyModalProps {
  apiKeyStatus: ApiKeyStatus;
  onSaveApiKey: (key: string, provider: ApiProvider) => Promise<void>;
  onClearApiKey: () => Promise<void>;
}

export function ApiKeySettingsPanel({
  apiKeyStatus,
  onSaveApiKey,
  onClearApiKey,
}: ApiKeyModalProps) {
  const [inputKey, setInputKey] = useState('');
  const [provider, setProvider] = useState<ApiProvider>(apiKeyStatus.provider || 'auto');
  const [showKey, setShowKey] = useState(false);
  const [saving, setSaving] = useState(false);
  const [clearing, setClearing] = useState(false);

  const detectedPreview =
    provider === 'auto' && inputKey.trim().length > 2
      ? PROVIDER_LABELS[detectPreviewProvider(inputKey)]
      : null;

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    const trimmed = inputKey.trim();
    if (!trimmed) return;
    setSaving(true);
    try {
      await onSaveApiKey(trimmed, provider);
      setInputKey('');
    } finally {
      setSaving(false);
    }
  }

  async function handleClear() {
    setClearing(true);
    try {
      await onClearApiKey();
    } finally {
      setClearing(false);
    }
  }

  return (
    <div className="max-w-3xl mx-auto space-y-6">
      <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-5">
        <div className="border-b border-slate-100 pb-4 space-y-1">
          <h2 className="text-lg font-bold text-slate-900 flex items-center gap-2">
            <KeyRound className="w-5 h-5 text-indigo-700" />
            Chave API de IA (Google, GPT ou Meta)
          </h2>
          <p className="text-sm text-slate-600">
            Cole qualquer chave API do Google Gemini, OpenAI (GPT) ou Meta Llama (Llama API, Groq, Together ou OpenRouter). O provedor é identificado automaticamente ou pode ser escolhido abaixo.
          </p>
        </div>

        {/* Status atual */}
        <div className="p-4 rounded-lg bg-slate-50 border border-slate-200 flex flex-wrap items-center justify-between gap-3">
          <div className="space-y-0.5">
            <span className="text-xs font-semibold text-slate-500">Status da Chave Salva</span>
            {apiKeyStatus.hasUserKey ? (
              <div className="flex items-center gap-2 text-sm font-bold text-emerald-700">
                <CheckCircle2 className="w-4 h-4 shrink-0" />
                <span>
                  {PROVIDER_LABELS[apiKeyStatus.resolvedProvider]} · {apiKeyStatus.keyHint}
                </span>
              </div>
            ) : apiKeyStatus.hasServerFallbackKey ? (
              <div className="flex items-center gap-2 text-sm font-semibold text-slate-700">
                <ShieldCheck className="w-4 h-4 shrink-0 text-indigo-700" />
                <span>Usando chave padrão Google Gemini do servidor</span>
              </div>
            ) : (
              <p className="text-sm font-semibold text-amber-700">
                Nenhuma chave cadastrada. Insira uma chave Google, GPT ou Meta abaixo.
              </p>
            )}
          </div>

          {apiKeyStatus.hasUserKey && (
            <button
              type="button"
              onClick={handleClear}
              disabled={clearing}
              className="px-3 py-2 rounded-lg border border-rose-200 bg-white hover:bg-rose-50 text-rose-700 text-xs font-semibold inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5" />
              {clearing ? 'Removendo...' : 'Remover Chave'}
            </button>
          )}
        </div>

        {/* Formulário */}
        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label
              htmlFor="ai-provider-select"
              className="block text-xs font-semibold text-slate-700 mb-1.5"
            >
              Provedor de IA
            </label>
            <select
              id="ai-provider-select"
              value={provider}
              onChange={(e) => setProvider(e.target.value as ApiProvider)}
              className="w-full px-3.5 py-2.5 rounded-lg border border-slate-300 bg-white text-sm font-medium text-slate-900 focus:ring-2 focus:ring-indigo-600 focus:border-indigo-600 outline-none"
            >
              {PROVIDER_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
            <p className="text-xs text-slate-500 mt-1">
              {PROVIDER_OPTIONS.find((o) => o.value === provider)?.hint}
            </p>
          </div>

          <div>
            <div className="flex items-center justify-between mb-1.5">
              <label
                htmlFor="ai-user-api-key"
                className="block text-xs font-semibold text-slate-700"
              >
                {apiKeyStatus.hasUserKey ? 'Substituir Chave API' : 'Inserir Chave API'}
              </label>
              {detectedPreview && (
                <span className="text-xs font-semibold text-indigo-700">
                  Detectado: {detectedPreview}
                </span>
              )}
            </div>
            <div className="relative">
              <input
                id="ai-user-api-key"
                type={showKey ? 'text' : 'password'}
                value={inputKey}
                onChange={(e) => setInputKey(e.target.value)}
                placeholder="AIza..., sk-..., LLM|... ou gsk_..."
                autoComplete="off"
                className="w-full pl-3.5 pr-10 py-2.5 rounded-lg border border-slate-300 font-mono text-sm text-slate-900 focus:ring-2 focus:ring-indigo-600 focus:border-indigo-600 outline-none"
              />
              <button
                type="button"
                onClick={() => setShowKey((prev) => !prev)}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-700 transition-colors"
                aria-label={showKey ? 'Ocultar chave API' : 'Mostrar chave API'}
              >
                {showKey ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>
            <p className="text-xs text-slate-500 mt-1.5">
              Sua chave fica salva de forma privada no Firebase e todas as leituras de cartões são processadas pelo servidor.
            </p>
          </div>

          <div className="flex justify-end">
            <button
              type="submit"
              disabled={saving || !inputKey.trim()}
              className="px-5 py-2.5 rounded-lg bg-indigo-700 hover:bg-indigo-800 disabled:bg-slate-300 disabled:cursor-not-allowed text-white text-sm font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              {saving ? 'Salvando no Banco...' : 'Salvar Chave API'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
