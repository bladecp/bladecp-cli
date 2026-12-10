import type { Json } from '../../../src/api.js';
import { type MockApi, notFound } from '../mock-api.js';
import { usageGate } from './wallet.js';

// The AI models API (/customer/me/ai/*) as the API answers it: models,
// model keys (the text only in the answer of a create), usage and limits.

export const BASE_URL = 'https://api.bladecp.com/api/v1/inference/v1';
export const MODEL_KEY = '0198c500-0000-7000-8000-000000000701';
export const CAPPED_KEY = '0198c400-0000-7000-8000-000000000702';
/** Fake key text: never a real one. */
export const PLAINTEXT = 'bcp_ai_TESTMODELKEY0123456789abcdefghijklmnop';

const model = (id: string, name: string, author: string, input: number, output: number): Json => ({
  id,
  name,
  author,
  license: 'MIT',
  contextTokens: 131_072,
  maxOutputTokens: 8192,
  capabilities: ['tools', 'json'],
  reasoningEfforts: null,
  thirdParty: false,
  showcase: true,
  inputMicrosPerM: input,
  outputMicrosPerM: output,
  thousandAnswersMicros: input + output,
  available: true,
  retiringDate: null,
  deal: { belowMarketBps: 1500, cheaperThan: 5, sellers: 6 },
});

export const MODELS: Json[] = [
  model('deepseek-v3.2', 'DeepSeek V3.2', 'DeepSeek', 1_550_000, 6_200_000),
  model('qwen3-coder-480b', 'Qwen3 Coder 480B', 'Qwen', 2_400_000, 9_600_000),
  model('llama-3.3-70b', 'Llama 3.3 70B', 'Meta', 3_100, 4_650),
];

const keyView = (partial: Json): Json => ({
  uuid: MODEL_KEY,
  name: 'prod',
  hint: 'a1F9',
  prefix: 'bcp_ai',
  allowedModels: null,
  spendCapMicros: 50_000_000,
  currency: 'BRL',
  spentThisMonthMicros: 1_234_567,
  status: 'active',
  lastUsedAt: '2026-12-09T17:40:00.000Z',
  createdAt: '2026-12-01T12:00:00.000Z',
  expiresAt: null,
  ...partial,
});

const totals = (requests: number, saleMicros: number): Json => ({
  requests,
  errors: Math.floor(requests / 50),
  inputTokens: requests * 1200,
  outputTokens: requests * 340,
  saleMicros,
});

export interface AiData {
  keys: Json[];
  limits: Json;
  issued: number;
  /** Drops the connection of the next create, before or after the key exists. */
  dropNextCreate: false | 'before' | 'after';
  /** Bodies the create route received (the text never goes in a body). */
  created: Json[];
}

export function aiState(api: MockApi): AiData {
  return api.state('ai', () => ({
    keys: [
      keyView({}),
      keyView({
        uuid: CAPPED_KEY,
        name: 'staging',
        hint: 'Zx81',
        allowedModels: ['deepseek-v3.2'],
        spendCapMicros: 10_000_000,
        spentThisMonthMicros: 10_000_000,
        status: 'capped',
        lastUsedAt: null,
        createdAt: '2026-12-03T09:00:00.000Z',
      }),
    ],
    limits: {
      level: 1,
      status: 'active',
      requestsPerMinute: 60,
      tokensPerMinute: 200_000,
      concurrentRequests: 8,
      dailySpendCapMicros: 50_000_000,
      monthlySpendCapMicros: 500_000_000,
      budget: { dailyMicros: 50_000_000, monthlyMicros: null },
      ceiling: { dailyMicros: 250_000_000, monthlyMicros: 500_000_000 },
      currency: 'BRL',
    },
    issued: 0,
    dropNextCreate: false,
    created: [],
  }));
}

/** Routes of the simulated API for the AI models commands. */
export function install(api: MockApi): void {
  api.routes.push((request) => {
    if (!request.path.startsWith('/customer/me/ai/')) return undefined;
    const gate = usageGate(api, request, 'ai:read', 'ai:write');
    if (gate) return gate;
    const state = aiState(api);
    const path = request.path.slice('/customer/me/ai'.length);
    const { method } = request;
    if (method === 'GET' && path === '/models') {
      const currency = request.query.get('currency') ?? 'BRL';
      return { status: 200, body: { data: { currency, baseUrl: BASE_URL, models: MODELS } } };
    }
    if (path === '/keys' && method === 'GET') {
      return {
        status: 200,
        body: {
          data: {
            currency: 'BRL',
            hasWallet: true,
            maxKeys: 20,
            baseUrl: BASE_URL,
            keys: state.keys,
          },
        },
      };
    }
    if (path === '/keys' && method === 'POST') {
      const body = (request.body ?? {}) as Json;
      state.created.push(body);
      if (state.dropNextCreate === 'before') {
        state.dropNextCreate = false;
        return { status: 0, drop: true };
      }
      if (state.keys.some((k) => k.name === body.name)) {
        return {
          status: 409,
          body: { error: true, code: 'model_key_name_in_use', message: 'model_key_name_in_use' },
        };
      }
      state.issued += 1;
      const key = keyView({
        uuid: `0198c6${String(state.issued).padStart(2, '0')}-0000-7000-8000-000000000799`,
        name: body.name,
        hint: 'mnop',
        allowedModels: body.allowedModels ?? null,
        spendCapMicros: body.spendCapMicros ?? null,
        spentThisMonthMicros: 0,
        lastUsedAt: null,
        createdAt: '2026-12-09T18:10:00.000Z',
        expiresAt: body.expiresInDays ? '2027-01-08T18:10:00.000Z' : null,
      });
      state.keys.push(key);
      if (state.dropNextCreate === 'after') {
        state.dropNextCreate = false;
        return { status: 201, drop: true };
      }
      return {
        status: 201,
        headers: { 'Cache-Control': 'no-store', 'Idempotency-Do-Not-Store': 'true' },
        body: { data: { key, plaintext: PLAINTEXT, baseUrl: BASE_URL } },
      };
    }
    const keyMatch = /^\/keys\/([^/]+)$/.exec(path);
    if (keyMatch) {
      const key = state.keys.find((k) => k.uuid === keyMatch[1]);
      if (!key) return notFound('Key not found');
      if (method === 'PATCH') {
        const body = (request.body ?? {}) as Json;
        Object.assign(key, body);
        return { status: 200, body: { data: key } };
      }
      if (method === 'DELETE') {
        state.keys = state.keys.filter((k) => k !== key);
        return { status: 200, body: { data: { revoked: true } } };
      }
      return notFound();
    }
    if (path === '/usage' && method === 'GET') {
      const days = Number(request.query.get('days') ?? 14);
      if (!Number.isInteger(days) || days < 1 || days > 90) {
        return {
          status: 400,
          body: { error: true, code: 'invalid_days', message: 'invalid_days' },
        };
      }
      return {
        status: 200,
        body: {
          data: {
            currency: 'BRL',
            from: '2026-11-26',
            days: [
              { day: '2026-12-08', ...totals(820, 6_410_000) },
              { day: '2026-12-09', ...totals(412, 3_210_000) },
            ],
            byModel: [
              { model: 'deepseek-v3.2', name: 'DeepSeek V3.2', ...totals(1100, 8_120_000) },
              { model: 'llama-3.3-70b', name: 'Llama 3.3 70B', ...totals(132, 1_500_000) },
            ],
            byKey: [
              { keyUuid: MODEL_KEY, name: 'prod', revoked: false, ...totals(1200, 9_400_000) },
              {
                keyUuid: '0198c000-0000-7000-8000-000000000700',
                name: 'old',
                revoked: true,
                ...totals(32, 220_000),
              },
            ],
            totals: totals(1232, 9_620_000),
            monthToDate: totals(2900, 21_400_000),
            today: totals(412, 3_210_000),
          },
        },
      };
    }
    if (path === '/limits' && method === 'GET')
      return { status: 200, body: { data: state.limits } };
    if (path === '/limits' && method === 'PUT') {
      const body = (request.body ?? {}) as Json;
      state.limits.budget = {
        dailyMicros: body.dailySpendCapMicros,
        monthlyMicros: body.monthlySpendCapMicros,
      };
      return { status: 200, body: { data: state.limits } };
    }
    return notFound();
  });
}
