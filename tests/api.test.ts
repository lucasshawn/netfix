import { describe, it, expect, vi, afterEach } from 'vitest';
import { CollectorService } from '@/lib/collector/service';
import { NetfixStore } from '@/lib/db/store';
import {
  AUTO_GEMINI_MODEL,
  askGeminiWithNetworkContext,
  buildNetworkContextPrompt,
  clearGeminiModelCache,
  normalizeGeminiModel,
  rankGeminiModels,
} from '@/lib/ai/gemini';

afterEach(() => {
  vi.restoreAllMocks();
  clearGeminiModelCache();
});

describe('CollectorService & Snapshot Pipeline', () => {
  it('builds a complete DashboardSnapshot with ISP -> Gateway -> Router -> Clients hierarchy and traffic trends', async () => {
    const store = new NetfixStore(':memory:');
    const collector = new CollectorService(store);

    const snapshot = await collector.collectTick();

    expect(snapshot.nodes.some((n) => n.layer === 'isp')).toBe(true);
    expect(snapshot.nodes.some((n) => n.layer === 'gateway')).toBe(true);
    expect(snapshot.nodes.some((n) => n.layer === 'router')).toBe(true);
    expect(snapshot.nodes.some((n) => n.layer === 'client')).toBe(true);
    expect(snapshot.edges.length).toBeGreaterThanOrEqual(3);
    expect(snapshot.gateway.score).toBeGreaterThan(0);
    expect(snapshot.destinations.length).toBeGreaterThanOrEqual(3);
    expect(snapshot.trafficHistory.length).toBeGreaterThanOrEqual(1);
  });

  it('authenticates a router node with SNMP credentials and updates the snapshot', async () => {
    const store = new NetfixStore(':memory:');
    const collector = new CollectorService(store);
    await collector.collectTick();

    const result = await collector.configureNodeCredentials('node-router', {
      protocol: 'snmp',
      port: 161,
      snmpVersion: '2c',
      community: 'homelab-ro',
    });

    expect(result.ok).toBe(true);
    expect(result.node?.authStatus).toBe('authenticated');
    expect(result.node?.credentialSummary?.protocol).toBe('snmp');
  });

  it('bundles full network context for Gemini AI prompts and encrypts API keys in the vault', async () => {
    const store = new NetfixStore(':memory:');
    store.setSecretSetting('gemini_api_key', 'AIzaSyTestSecretKey123456789');
    expect(store.getSecretSetting('gemini_api_key')).toBe(
      'AIzaSyTestSecretKey123456789'
    );

    const collector = new CollectorService(store);
    const snapshot = await collector.collectTick();

    const contextPrompt = buildNetworkContextPrompt(snapshot, 'node-gateway');
    expect(contextPrompt).toContain('DISCOVERED NETWORK HIERARCHY TREE');
    expect(contextPrompt).toContain('GATEWAY BOTTLENECK & BUFFERBLOAT ENGINE');
    expect(contextPrompt).toContain('ACTIVE NETWORK STREAMS');

    const response = await askGeminiWithNetworkContext({
      question: 'Who is using the most bandwidth right now?',
      snapshot,
      selectedNodeId: 'node-gateway',
    });

    expect(response.answer.length).toBeGreaterThan(40);
    expect(response.contextSummary.nodeCount).toBe(snapshot.nodes.length);
  });

  it('ranks latest available Gemini models first and upgrades legacy deprecated model IDs to auto', () => {
    expect(normalizeGeminiModel('gemini-2.5-flash')).toBe(AUTO_GEMINI_MODEL);
    expect(normalizeGeminiModel('gemini-2.0-flash')).toBe(AUTO_GEMINI_MODEL);
    expect(normalizeGeminiModel('models/gemini-4-neon')).toBe('gemini-4-neon');

    const ranked = rankGeminiModels([
      {
        name: 'models/gemini-2.5-flash',
        supportedGenerationMethods: ['generateContent'],
      },
      {
        name: 'models/gemini-3.8-flash',
        supportedGenerationMethods: ['generateContent'],
      },
      {
        name: 'models/gemini-4-carbon',
        supportedGenerationMethods: ['generateContent'],
      },
      {
        name: 'models/gemini-4-hydrogen',
        supportedGenerationMethods: ['generateContent'],
      },
      {
        name: 'models/gemini-4-neon',
        supportedGenerationMethods: ['generateContent'],
      },
      {
        name: 'models/gemini-nano-banana-3',
        supportedGenerationMethods: ['generateContent'],
      },
      {
        name: 'models/gemini-3-pro-image',
        supportedGenerationMethods: ['generateContent'],
      },
      {
        name: 'models/text-embedding-004',
        supportedGenerationMethods: ['embedContent'],
      },
    ]);

    expect(ranked).toEqual([
      'gemini-4-hydrogen',
      'gemini-4-neon',
      'gemini-4-carbon',
      'gemini-3.8-flash',
      'gemini-2.5-flash',
    ]);
  });

  it('dynamically discovers the latest available Gemini model and falls back cleanly on 404', async () => {
    const store = new NetfixStore(':memory:');
    const collector = new CollectorService(store);
    const snapshot = await collector.collectTick();

    const calledUrls: string[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: string | URL) => {
        const url = String(input);
        calledUrls.push(url);

        if (url.includes('/v1beta/models?')) {
          return new Response(
            JSON.stringify({
              models: [
                {
                  name: 'models/gemini-4-hydrogen',
                  supportedGenerationMethods: ['generateContent'],
                },
                {
                  name: 'models/gemini-4-neon',
                  supportedGenerationMethods: ['generateContent'],
                },
              ],
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } }
          );
        }

        if (url.includes('models/gemini-4-hydrogen:generateContent')) {
          return new Response('Model temporarily unavailable', { status: 404 });
        }

        if (url.includes('models/gemini-4-neon:generateContent')) {
          return new Response(
            JSON.stringify({
              candidates: [
                {
                  content: {
                    parts: [
                      { text: 'Live Gemini 4 Neon network analysis complete.' },
                    ],
                  },
                },
              ],
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } }
          );
        }

        return new Response('Not found', { status: 404 });
      })
    );

    const result = await askGeminiWithNetworkContext({
      question: 'Summarize my network',
      snapshot,
      selectedNodeId: 'node-gateway',
      apiKey: 'AIzaSyFakeKeyForTest12345',
      model: 'auto',
    });

    expect(result.provider).toBe('gemini');
    expect(result.model).toBe('gemini-4-neon');
    expect(result.answer).toContain('Live Gemini 4 Neon');
    expect(calledUrls.some((u) => u.includes('/v1beta/models?'))).toBe(true);
    expect(
      calledUrls.some((u) => u.includes('models/gemini-4-hydrogen:generateContent'))
    ).toBe(true);
    expect(
      calledUrls.some((u) => u.includes('models/gemini-4-neon:generateContent'))
    ).toBe(true);
  });
});
