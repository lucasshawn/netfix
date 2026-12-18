import crypto from 'crypto';
import type { DashboardSnapshot, NetworkNode } from '@/lib/types';

export const AUTO_GEMINI_MODEL = 'auto';

export const DEFAULT_GEMINI_FALLBACK_MODELS = [
  'gemini-4-hydrogen',
  'gemini-4-neon',
  'gemini-4-carbon',
  'gemini-3.8-flash',
  'gemini-3.7-flash',
  'gemini-3.5-flash-lite',
  'gemini-flash-latest',
] as const;

const LEGACY_DEPRECATED_MODELS = new Set([
  'gemini-2.5-flash',
  'gemini-2.5-pro',
  'gemini-2.5-flash-lite',
  'gemini-2.0-flash',
  'gemini-2.0-flash-lite',
  'gemini-1.5-flash',
  'gemini-1.5-pro',
  'gemini-1.0-pro',
]);

const EXCLUDED_MODEL_PATTERN =
  /(embedding|aqa|imagen|veo|lyria|tts|audio|image|vision|robotics|computer-use|deep-research|learnlm|gemma|bison|gecko|nano-banana)/i;

interface CachedModelList {
  models: string[];
  fetchedAt: number;
}

const MODEL_CACHE_TTL_MS = 10 * 60 * 1000;
const modelDiscoveryCache = new Map<string, CachedModelList>();

export function normalizeGeminiModel(model?: string | null): string {
  const cleaned = (model || '').trim().replace(/^models\//i, '');
  if (!cleaned || cleaned.toLowerCase() === AUTO_GEMINI_MODEL) {
    return AUTO_GEMINI_MODEL;
  }
  if (LEGACY_DEPRECATED_MODELS.has(cleaned.toLowerCase())) {
    return AUTO_GEMINI_MODEL;
  }
  return cleaned;
}

function scoreGeminiModel(id: string): number {
  const lower = id.toLowerCase();

  // Rolling aliases act as reliable fallbacks behind explicit latest-gen models
  if (lower === 'gemini-flash-latest') return 295_000;
  if (lower === 'gemini-pro-latest') return 294_000;

  const versionMatch = lower.match(/^gemini-(\d+)(?:\.(\d+))?/);
  const major = versionMatch ? Number(versionMatch[1]) : 0;
  const minor = versionMatch && versionMatch[2] ? Number(versionMatch[2]) : 0;

  let tierScore = 20;
  if (lower.includes('hydrogen')) {
    tierScore = 50;
  } else if (lower.includes('neon')) {
    tierScore = 45;
  } else if (lower.includes('carbon')) {
    tierScore = 40;
  } else if (lower.includes('flash-lite') || lower.includes('8b')) {
    tierScore = 30;
  } else if (lower.includes('flash')) {
    tierScore = 50;
  } else if (lower.includes('pro')) {
    tierScore = 42;
  }

  const isDatedOrPreview =
    /(-preview|-exp|-\d{2}-\d{2}|-\d{3}$)/i.test(lower);
  const stabilityScore = isDatedOrPreview ? 0 : 5;

  return major * 100_000 + minor * 10_000 + tierScore * 10 + stabilityScore;
}

export function rankGeminiModels(
  rawModels: Array<{
    name?: string;
    supportedGenerationMethods?: string[];
  }>
): string[] {
  const eligible = new Set<string>();

  for (const entry of rawModels) {
    const rawName = (entry.name || '').trim();
    if (!rawName) continue;

    if (
      Array.isArray(entry.supportedGenerationMethods) &&
      !entry.supportedGenerationMethods.includes('generateContent')
    ) {
      continue;
    }

    const id = rawName.replace(/^models\//i, '');
    if (!/^gemini-/i.test(id)) continue;
    if (EXCLUDED_MODEL_PATTERN.test(id)) continue;

    eligible.add(id);
  }

  return Array.from(eligible).sort(
    (a, b) => scoreGeminiModel(b) - scoreGeminiModel(a)
  );
}

export function clearGeminiModelCache(): void {
  modelDiscoveryCache.clear();
}

export async function listAvailableGeminiModels(
  apiKey?: string,
  options?: { forceRefresh?: boolean }
): Promise<{ models: string[]; source: 'live' | 'fallback' }> {
  const trimmedKey = (apiKey || '').trim();
  if (!trimmedKey) {
    return {
      models: [...DEFAULT_GEMINI_FALLBACK_MODELS],
      source: 'fallback',
    };
  }

  const keyHash = crypto
    .createHash('sha256')
    .update(trimmedKey)
    .digest('hex')
    .slice(0, 16);

  const cached = modelDiscoveryCache.get(keyHash);
  if (
    !options?.forceRefresh &&
    cached &&
    Date.now() - cached.fetchedAt < MODEL_CACHE_TTL_MS &&
    cached.models.length > 0
  ) {
    return { models: cached.models, source: 'live' };
  }

  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 6000);
    try {
      const url = `https://generativelanguage.googleapis.com/v1beta/models?pageSize=100&key=${encodeURIComponent(
        trimmedKey
      )}`;
      const res = await fetch(url, {
        method: 'GET',
        signal: controller.signal,
      });

      if (res.ok) {
        const data = (await res.json()) as {
          models?: Array<{
            name?: string;
            supportedGenerationMethods?: string[];
          }>;
        };
        const ranked = rankGeminiModels(data.models || []);
        if (ranked.length > 0) {
          modelDiscoveryCache.set(keyHash, {
            models: ranked,
            fetchedAt: Date.now(),
          });
          return { models: ranked, source: 'live' };
        }
      }
    } finally {
      clearTimeout(timer);
    }
  } catch {
    // Fall back to curated latest model list
  }

  return {
    models: [...DEFAULT_GEMINI_FALLBACK_MODELS],
    source: 'fallback',
  };
}

export interface AiChatMessage {
  role: 'user' | 'assistant';
  content: string;
}

export interface NetworkContextSummary {
  nodeCount: number;
  clientCount: number;
  streamCount: number;
  issueCount: number;
  gatewayScore: number;
  gatewayIp: string;
  selectedNodeName?: string;
}

export function summarizeNetworkContext(
  snapshot: DashboardSnapshot,
  selectedNodeId?: string
): NetworkContextSummary {
  const gatewayNode =
    snapshot.nodes.find((n) => n.layer === 'gateway') || snapshot.nodes[0];
  const selectedNode = snapshot.nodes.find((n) => n.id === selectedNodeId);
  return {
    nodeCount: snapshot.nodes.length,
    clientCount: snapshot.nodes.filter((n) => n.layer === 'client').length,
    streamCount: snapshot.streams.length,
    issueCount: snapshot.issues.filter((i) => !i.resolved).length,
    gatewayScore: snapshot.gateway.score,
    gatewayIp: gatewayNode?.ip || 'unknown',
    selectedNodeName: selectedNode?.name,
  };
}

export function buildNetworkContextPrompt(
  snapshot: DashboardSnapshot,
  selectedNodeId?: string
): string {
  const selectedNode =
    snapshot.nodes.find((n) => n.id === selectedNodeId) ||
    snapshot.nodes.find((n) => n.layer === 'gateway') ||
    snapshot.nodes[0];

  const nodeLines = snapshot.nodes.map((n: NetworkNode) => {
    const metaPairs = n.metadata
      ? Object.entries(n.metadata)
          .map(([k, v]) => `${k}=${v}`)
          .join(', ')
      : '';
    return `- [${n.layer.toUpperCase()}] ${n.name} (id=${n.id}, ip=${n.ip}, mac=${n.mac || 'n/a'}, vendor=${n.vendor || 'Unknown'}, parentId=${n.parentId || 'root'}, health=${n.health}, rx=${n.rxMbps}Mbps, tx=${n.txMbps}Mbps, latency=${n.latencyMs}ms, loss=${n.packetLossPct}%${metaPairs ? `, meta={${metaPairs}}` : ''})`;
  });

  const streamLines = snapshot.streams.slice(0, 35).map((s) => {
    return `- [${s.direction === 'node_to_node' ? 'LAN Node↔Node' : 'WAN Outbound'}] ${s.sourceName} (${s.sourceIp}${s.sourcePort ? `:${s.sourcePort}` : ''}) -> ${s.targetName} (${s.targetIp}${s.targetPort ? `:${s.targetPort}` : ''}) | proto=${s.protocol} | category=${s.category} | process=${s.processName || 'n/a'} | down=${s.downMbps}Mbps, up=${s.upMbps}Mbps, session=${s.sessionMb}MB, rtt=${s.latencyMs}ms`;
  });

  const talkerLines = snapshot.talkers.slice(0, 15).map((t) => {
    return `- ${t.name} (${t.ip}, mac=${t.mac || 'n/a'}): down=${t.downMbps}Mbps, up=${t.upMbps}Mbps, share=${t.sharePct}%, primaryService=${t.primaryService}, activeConns=${t.activeConnections || 0}, session=${t.sessionTransferredMb || 0}MB`;
  });

  const destLines = snapshot.destinations.slice(0, 15).map((d) => {
    return `- ${d.service} (${d.category}, ASN=${d.asn}, dest=${d.destinationIp || 'n/a'}): down=${d.downMbps}Mbps, up=${d.upMbps}Mbps, share=${d.sharePct}%, topClient=${d.topClientName} (${d.sourceClientIp || 'n/a'}), rtt=${d.avgRttMs || 0}ms`;
  });

  const issueLines = snapshot.issues.map((i) => {
    return `- [${i.severity.toUpperCase()}${i.resolved ? ' / RESOLVED' : ''}] ${i.title} on ${i.nodeName} (${i.layer}): ${i.description} | Suggestion: ${i.suggestion}${i.canAutoFix ? ` (Auto-fix available: ${i.autoFixActionLabel})` : ''}`;
  });

  return [
    `You are **Netfix AI**, an expert real-time local network diagnostics & topology engineer embedded directly inside the user's Netfix dashboard on host "${snapshot.hostName}" (${snapshot.lanUrl}).`,
    `You have complete, live visibility into the user's discovered LAN hierarchy, gateway bottleneck metrics, active WAN & East-West LAN streams, top bandwidth talkers, and hardware issues.`,
    `Always answer concisely, accurately, and specifically using the exact device names, IP addresses, MACs, vendors, throughput numbers, and latency metrics from the live network context below. Format responses in clean Markdown with bullet points and bold highlights for device names and IPs.`,
    ``,
    `=== LIVE APPLICATION & LOCAL NETWORK CONTEXT (Timestamp: ${new Date(snapshot.timestamp).toISOString()}) ===`,
    `Host Machine: ${snapshot.hostName} (${snapshot.lanUrl}, named LAN URL: http://netfix.local)`,
    `Currently Selected Node in UI: ${selectedNode ? `${selectedNode.name} (${selectedNode.ip}, layer=${selectedNode.layer}, rx=${selectedNode.rxMbps}Mbps, tx=${selectedNode.txMbps}Mbps, latency=${selectedNode.latencyMs}ms)` : 'None'}`,
    ``,
    `--- GATEWAY BOTTLENECK & BUFFERBLOAT ENGINE ---`,
    `- Stress Score: ${snapshot.gateway.score}/100 (${snapshot.gateway.status.toUpperCase()})`,
    `- WAN Throughput: ${snapshot.gateway.wanDownMbps} Mbps down / ${snapshot.gateway.wanUpMbps} Mbps up (Plan/Link Capacity: ${snapshot.gateway.wanCapacityMbps} Mbps, Saturation: ${snapshot.gateway.bandwidthSaturationPct}%)`,
    `- Latency & Bufferbloat: Baseline ${snapshot.gateway.baselineLatencyMs}ms, Current ${snapshot.gateway.currentLatencyMs}ms, Bufferbloat Queue Lag Delta +${snapshot.gateway.bufferbloatDeltaMs}ms`,
    `- Packet Loss: ${snapshot.gateway.packetDropPct}% | NAT Table Usage: ${snapshot.gateway.natTableUsagePct}%`,
    `- Summary: ${snapshot.gateway.summary}`,
    ``,
    `--- DISCOVERED NETWORK HIERARCHY TREE (${snapshot.nodes.length} Total Nodes) ---`,
    ...nodeLines,
    ``,
    `--- TOP BANDWIDTH TALKERS (Clients) ---`,
    ...(talkerLines.length > 0 ? talkerLines : ['- No active talkers recorded']),
    ``,
    `--- TOP TRAFFIC DESTINATIONS / SERVICES ---`,
    ...(destLines.length > 0 ? destLines : ['- No active destinations recorded']),
    ``,
    `--- ACTIVE NETWORK STREAMS (${snapshot.streams.length} Total; showing up to 35) ---`,
    ...(streamLines.length > 0 ? streamLines : ['- No active streams recorded']),
    ``,
    `--- DIAGNOSTIC ISSUES & REMEDIATIONS (${snapshot.issues.length} Total) ---`,
    ...(issueLines.length > 0 ? issueLines : ['- No active network issues detected']),
  ].join('\n');
}

export function synthesizeLocalNetworkAnswer(
  question: string,
  snapshot: DashboardSnapshot,
  selectedNodeId?: string
): string {
  const q = question.toLowerCase();
  const gatewayNode =
    snapshot.nodes.find((n) => n.layer === 'gateway') || snapshot.nodes[0];
  const routerNode =
    snapshot.nodes.find((n) => n.layer === 'router') || gatewayNode;
  const clients = snapshot.nodes.filter((n) => n.layer === 'client');
  const selectedNode =
    snapshot.nodes.find((n) => n.id === selectedNodeId) || gatewayNode;
  const activeIssues = snapshot.issues.filter((i) => !i.resolved);
  const lanStreams = snapshot.streams.filter(
    (s) => s.direction === 'node_to_node'
  );
  const wanStreams = snapshot.streams.filter(
    (s) => s.direction === 'outbound_wan'
  );

  // Check if the user is asking about a specific device by name or IP
  const matchedNode = snapshot.nodes.find(
    (n) =>
      (n.ip && q.includes(n.ip.toLowerCase())) ||
      (n.name &&
        n.name.length > 3 &&
        q.includes(n.name.toLowerCase().split('(')[0].trim()))
  );

  if (matchedNode) {
    const nodeStreams = snapshot.streams.filter(
      (s) =>
        s.sourceIp === matchedNode.ip ||
        s.targetIp === matchedNode.ip ||
        s.sourceNodeId === matchedNode.id ||
        s.targetNodeId === matchedNode.id
    );
    const metaStr = matchedNode.metadata
      ? Object.entries(matchedNode.metadata)
          .map(([k, v]) => `\`${k}: ${v}\``)
          .join(', ')
      : 'None';
    return [
      `### Device Focus: **${matchedNode.name}** (\`${matchedNode.ip}\`)`,
      `- **Layer / Role**: \`${matchedNode.layer.toUpperCase()}\` (Parent: \`${matchedNode.parentId || 'root'}\`)`,
      `- **Hardware / Vendor**: ${matchedNode.vendor || 'Unknown'} • MAC: \`${matchedNode.mac || 'N/A'}\``,
      `- **Live Telemetry**: **↓ ${matchedNode.rxMbps} Mbps** download / **↑ ${matchedNode.txMbps} Mbps** upload • Latency: **${matchedNode.latencyMs} ms** • Loss: **${matchedNode.packetLossPct}%** • Health: **${matchedNode.health.toUpperCase()}**`,
      `- **Discovered Metadata**: ${metaStr}`,
      `- **Active Streams (${nodeStreams.length})**:`,
      ...(nodeStreams.length > 0
        ? nodeStreams
            .slice(0, 6)
            .map(
              (s) =>
                `  - \`${s.protocol}\` **${s.sourceName}** (\`${s.sourceIp}\`) → **${s.targetName}** (\`${s.targetIp}\`) — ↓ ${s.downMbps} Mbps / ↑ ${s.upMbps} Mbps (${s.category})`
            )
        : ['  - No active streams currently open for this node.']),
    ].join('\n');
  }

  if (
    q.includes('bandwidth') ||
    q.includes('most') ||
    q.includes('talker') ||
    q.includes('hog') ||
    q.includes('top') ||
    q.includes('traffic') ||
    q.includes('slow') ||
    q.includes('stream')
  ) {
    const topTalkers = [...snapshot.talkers]
      .sort((a, b) => b.downMbps + b.upMbps - (a.downMbps + a.upMbps))
      .slice(0, 5);
    const topStreams = [...snapshot.streams]
      .sort((a, b) => b.downMbps + b.upMbps - (a.downMbps + a.upMbps))
      .slice(0, 5);

    return [
      `### Live Bandwidth & Stream Breakdown on **${routerNode?.name || 'LAN'}**`,
      `- **Gateway WAN Load**: **↓ ${snapshot.gateway.wanDownMbps} Mbps** / **↑ ${snapshot.gateway.wanUpMbps} Mbps** (${snapshot.gateway.bandwidthSaturationPct}% of ${snapshot.gateway.wanCapacityMbps} Mbps capacity) • Stress Score: **${snapshot.gateway.score}%**`,
      ``,
      `#### Top Bandwidth Talkers (${clients.length} Active Clients)`,
      ...topTalkers.map(
        (t, i) =>
          `${i + 1}. **${t.name}** (\`${t.ip}\`) — **↓ ${t.downMbps} Mbps** / **↑ ${t.upMbps} Mbps** (${t.sharePct}% share • Primary: *${t.primaryService}*)`
      ),
      ``,
      `#### Active High-Throughput Streams (${wanStreams.length} WAN • ${lanStreams.length} Local Node↔Node)`,
      ...topStreams.map(
        (s) =>
          `- **[${s.direction === 'node_to_node' ? 'LAN' : 'WAN'}]** **${s.sourceName}** (\`${s.sourceIp}\`) → **${s.targetName}** (\`${s.targetIp}\`) via \`${s.protocol}\` — **↓ ${s.downMbps} Mbps / ↑ ${s.upMbps} Mbps** (${s.sessionMb} MB transferred)`
      ),
    ].join('\n');
  }

  if (
    q.includes('camera') ||
    q.includes('tv') ||
    q.includes('roku') ||
    q.includes('speaker') ||
    q.includes('iot') ||
    q.includes('device') ||
    q.includes('client') ||
    q.includes('who') ||
    q.includes('list')
  ) {
    const sortedClients = [...clients].sort(
      (a, b) => b.rxMbps + b.txMbps - (a.rxMbps + a.txMbps)
    );
    return [
      `### Discovered Devices on **${routerNode?.name || 'Local Subnet'}** (${clients.length} Clients, ${snapshot.nodes.length} Total Nodes)`,
      `- **Gateway / Router**: **${gatewayNode?.name}** (\`${gatewayNode?.ip}\`, MAC \`${gatewayNode?.mac || 'n/a'}\`)`,
      `- **Connected LAN Clients (${clients.length})**:`,
      ...sortedClients.map(
        (c) =>
          `  - **${c.name}** (\`${c.ip}\`) — Vendor: *${c.vendor || 'Unknown'}* • MAC: \`${c.mac || 'n/a'}\` • **↓ ${c.rxMbps} Mbps / ↑ ${c.txMbps} Mbps** • ${c.latencyMs}ms`
      ),
      ...(lanStreams.length > 0
        ? [
            ``,
            `#### Active Local Node ↔ Node Streams (${lanStreams.length})`,
            ...lanStreams
              .slice(0, 6)
              .map(
                (s) =>
                  `- **${s.sourceName}** (\`${s.sourceIp}\`) ↔ **${s.targetName}** (\`${s.targetIp}\`) — \`${s.protocol}\` (${s.category}, ↓ ${s.downMbps} Mbps)`
              ),
          ]
        : []),
    ].join('\n');
  }

  if (
    q.includes('lag') ||
    q.includes('latency') ||
    q.includes('ping') ||
    q.includes('bufferbloat') ||
    q.includes('bottleneck') ||
    q.includes('issue') ||
    q.includes('problem') ||
    q.includes('fix') ||
    q.includes('health')
  ) {
    return [
      `### Gateway Bottleneck, Latency & Health Report`,
      `- **Gateway Stress Score**: **${snapshot.gateway.score}/100** (**${snapshot.gateway.status.toUpperCase()}**) — ${snapshot.gateway.summary}`,
      `- **Latency & Bufferbloat**: Idle baseline **${snapshot.gateway.baselineLatencyMs} ms** → Current **${snapshot.gateway.currentLatencyMs} ms** (Queue lag delta: **+${snapshot.gateway.bufferbloatDeltaMs} ms**)`,
      `- **Packet Loss & NAT State**: **${snapshot.gateway.packetDropPct}%** packet loss • **${snapshot.gateway.natTableUsagePct}%** NAT table utilization`,
      ``,
      `#### Active Diagnostic Issues (${activeIssues.length})`,
      ...(activeIssues.length > 0
        ? activeIssues.map(
            (i) =>
              `- **[${i.severity.toUpperCase()}] ${i.title}** on **${i.nodeName}**: ${i.description}\n  - *Recommendation*: ${i.suggestion}`
          )
        : [
            `- No critical bottlenecks or unresolved issues detected right now. All ${snapshot.nodes.length} nodes are operating within normal thresholds.`,
          ]),
    ].join('\n');
  }

  // Default comprehensive network summary
  const top3 = [...snapshot.talkers]
    .sort((a, b) => b.downMbps + b.upMbps - (a.downMbps + a.upMbps))
    .slice(0, 3);

  return [
    `### Live Network Summary for **${snapshot.hostName}** (\`http://netfix.local\`)`,
    `- **Topology Hierarchy**: **${snapshot.nodes.length} total nodes** discovered (**${clients.length} connected LAN clients** under **${routerNode?.name || 'Core Router'}** at \`${routerNode?.ip || 'n/a'}\`)`,
    `- **Gateway Stress & Throughput**: **${snapshot.gateway.score}% stress (${snapshot.gateway.status.toUpperCase()})** • **↓ ${snapshot.gateway.wanDownMbps} Mbps / ↑ ${snapshot.gateway.wanUpMbps} Mbps** • Latency **${snapshot.gateway.currentLatencyMs} ms** (Bufferbloat **+${snapshot.gateway.bufferbloatDeltaMs} ms**)`,
    `- **Currently Focused Node**: **${selectedNode?.name}** (\`${selectedNode?.ip}\`, ↓ ${selectedNode?.rxMbps} Mbps / ↑ ${selectedNode?.txMbps} Mbps)`,
    `- **Top Active Devices**:`,
    ...top3.map(
      (t) =>
        `  - **${t.name}** (\`${t.ip}\`): **↓ ${t.downMbps} Mbps / ↑ ${t.upMbps} Mbps** (${t.primaryService})`
    ),
    `- **Active Streams**: **${snapshot.streams.length} total** (${wanStreams.length} outbound WAN, ${lanStreams.length} local Node↔Node east-west streams)`,
    `- **Open Issues**: **${activeIssues.length}** unresolved (${activeIssues.map((i) => i.title).join(', ') || 'None'})`,
  ].join('\n');
}

export async function askGeminiWithNetworkContext(params: {
  question: string;
  snapshot: DashboardSnapshot;
  selectedNodeId?: string;
  history?: AiChatMessage[];
  apiKey?: string;
  model?: string;
}): Promise<{
  answer: string;
  provider: 'gemini' | 'local-context-engine';
  model: string;
  contextSummary: NetworkContextSummary;
  warning?: string;
}> {
  const {
    question,
    snapshot,
    selectedNodeId,
    history = [],
    apiKey,
    model = AUTO_GEMINI_MODEL,
  } = params;

  const contextSummary = summarizeNetworkContext(snapshot, selectedNodeId);
  const systemPrompt = buildNetworkContextPrompt(snapshot, selectedNodeId);

  if (!apiKey || !apiKey.trim()) {
    const localAnswer = synthesizeLocalNetworkAnswer(
      question,
      snapshot,
      selectedNodeId
    );
    return {
      answer: `${localAnswer}\n\n---\n*💡 **Tip:** Add your Google Gemini API key via the **API Key** button in the prompt bar above to enable full conversational Gemini LLM reasoning over this live network context.*`,
      provider: 'local-context-engine',
      model: 'local-telemetry-analyzer',
      contextSummary,
    };
  }

  const trimmedKey = apiKey.trim();
  const normalizedRequestedModel = normalizeGeminiModel(model);
  const discovered = await listAvailableGeminiModels(trimmedKey);

  const candidateModels = Array.from(
    new Set([
      ...(normalizedRequestedModel !== AUTO_GEMINI_MODEL
        ? [normalizedRequestedModel]
        : []),
      ...discovered.models,
      ...DEFAULT_GEMINI_FALLBACK_MODELS,
    ])
  ).slice(0, 8);

  const contents = [
    ...history.slice(-8).map((msg) => ({
      role: msg.role === 'assistant' ? 'model' : 'user',
      parts: [{ text: msg.content }],
    })),
    {
      role: 'user',
      parts: [{ text: question }],
    },
  ];

  let lastError = '';

  for (const candidateModel of candidateModels) {
    try {
      const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
        candidateModel
      )}:generateContent?key=${encodeURIComponent(trimmedKey)}`;

      const res = await fetch(url, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          systemInstruction: {
            parts: [{ text: systemPrompt }],
          },
          contents,
          generationConfig: {
            temperature: 0.25,
            maxOutputTokens: 1500,
          },
        }),
      });

      if (!res.ok) {
        const errBody = await res.text();
        lastError = `Gemini API (${candidateModel}) returned HTTP ${res.status}: ${errBody.slice(0, 220)}`;
        const isInvalidKey =
          res.status === 401 ||
          /api[_\s-]?key[_\s-]?invalid|invalid api key/i.test(errBody);
        if (isInvalidKey) {
          break;
        }
        if (
          res.status === 404 ||
          res.status === 403 ||
          res.status === 429 ||
          res.status === 400
        ) {
          continue;
        }
        break;
      }

      const data = (await res.json()) as {
        candidates?: Array<{
          content?: { parts?: Array<{ text?: string }> };
        }>;
      };

      const text =
        data.candidates?.[0]?.content?.parts
          ?.map((p) => p.text || '')
          .join('\n')
          .trim() || '';

      if (text) {
        return {
          answer: text,
          provider: 'gemini',
          model: candidateModel,
          contextSummary,
        };
      }
    } catch (err) {
      lastError =
        err instanceof Error ? err.message : 'Failed to reach Gemini API';
    }
  }

  // Fallback to local network synthesis if Gemini API call failed, preserving error details
  const fallbackAnswer = synthesizeLocalNetworkAnswer(
    question,
    snapshot,
    selectedNodeId
  );
  return {
    answer: `${fallbackAnswer}\n\n---\n*⚠️ **Gemini API Notice:** ${lastError || 'Could not reach Gemini endpoint.'} Showing live local telemetry analysis instead.*`,
    provider: 'local-context-engine',
    model: 'local-telemetry-analyzer',
    contextSummary,
    warning: lastError,
  };
}
