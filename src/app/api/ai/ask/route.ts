import { NextRequest, NextResponse } from 'next/server';
import { getCollector } from '@/lib/collector/service';
import {
  askGeminiWithNetworkContext,
  type AiChatMessage,
} from '@/lib/ai/gemini';
import type { DashboardSnapshot } from '@/lib/types';

export const dynamic = 'force-dynamic';

function maskApiKey(key: string): string {
  const trimmed = key.trim();
  if (trimmed.length <= 8) return '••••••••';
  return `${trimmed.slice(0, 4)}••••${trimmed.slice(-4)}`;
}

function resolveGeminiConfig() {
  const collector = getCollector();
  const store = collector.getStore();
  const vaultKey = store.getSecretSetting('gemini_api_key');
  const envKey = process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY;
  const savedModel =
    store.getSecretSetting('gemini_model') ||
    process.env.GEMINI_MODEL ||
    'gemini-2.5-flash';

  const activeKey = vaultKey || envKey || '';
  const keySource: 'vault' | 'env' | 'none' = vaultKey
    ? 'vault'
    : envKey
      ? 'env'
      : 'none';

  return {
    apiKey: activeKey,
    hasApiKey: Boolean(activeKey),
    maskedKeyHint: activeKey ? maskApiKey(activeKey) : undefined,
    model: savedModel,
    keySource,
  };
}

export async function GET() {
  const cfg = resolveGeminiConfig();
  return NextResponse.json({
    ok: true,
    hasApiKey: cfg.hasApiKey,
    maskedKeyHint: cfg.maskedKeyHint,
    model: cfg.model,
    keySource: cfg.keySource,
  });
}

export async function PUT(req: NextRequest) {
  try {
    const body = (await req.json()) as {
      apiKey?: string | null;
      model?: string;
    };

    const collector = getCollector();
    const store = collector.getStore();

    if (body.apiKey !== undefined) {
      store.setSecretSetting('gemini_api_key', body.apiKey);
    }
    if (body.model) {
      store.setSecretSetting('gemini_model', body.model);
    }

    const cfg = resolveGeminiConfig();
    return NextResponse.json({
      ok: true,
      hasApiKey: cfg.hasApiKey,
      maskedKeyHint: cfg.maskedKeyHint,
      model: cfg.model,
      keySource: cfg.keySource,
      message: cfg.hasApiKey
        ? `Gemini API key encrypted and saved in local AES-256-GCM vault (${cfg.maskedKeyHint})`
        : 'Gemini API key cleared from local vault',
    });
  } catch (err) {
    return NextResponse.json(
      {
        ok: false,
        message:
          err instanceof Error ? err.message : 'Failed to save Gemini settings',
      },
      { status: 400 }
    );
  }
}

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json()) as {
      question?: string;
      selectedNodeId?: string;
      history?: AiChatMessage[];
      snapshot?: DashboardSnapshot;
      apiKeyOverride?: string;
      modelOverride?: string;
    };

    const question = (body.question || '').trim();
    if (!question) {
      return NextResponse.json(
        { ok: false, message: 'Please enter a question to ask Gemini.' },
        { status: 400 }
      );
    }

    const collector = getCollector();
    const snapshot = body.snapshot || (await collector.getSnapshot());
    const cfg = resolveGeminiConfig();

    const result = await askGeminiWithNetworkContext({
      question,
      snapshot,
      selectedNodeId: body.selectedNodeId,
      history: body.history || [],
      apiKey: body.apiKeyOverride || cfg.apiKey,
      model: body.modelOverride || cfg.model,
    });

    return NextResponse.json({
      ok: true,
      ...result,
    });
  } catch (err) {
    return NextResponse.json(
      {
        ok: false,
        message:
          err instanceof Error
            ? err.message
            : 'Failed to process network AI prompt',
      },
      { status: 500 }
    );
  }
}
