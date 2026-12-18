'use client';

import React, { useEffect, useState } from 'react';
import {
  Sparkles,
  Send,
  KeyRound,
  ChevronDown,
  ChevronUp,
  Trash2,
  Cpu,
  CheckCircle2,
  Loader2,
  ExternalLink,
} from 'lucide-react';
import type { DashboardSnapshot } from '@/lib/types';

interface ChatTurn {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  provider?: 'gemini' | 'local-context-engine';
  model?: string;
  timestamp: number;
}

interface NetworkAiPromptBarProps {
  snapshot: DashboardSnapshot;
  selectedNodeId: string;
  onSelectNode?: (nodeId: string) => void;
  compact?: boolean;
}

const QUICK_PROMPTS = [
  'Summarize my network & active devices',
  'Who is using the most bandwidth right now?',
  'Check gateway lag, bufferbloat & bottlenecks',
  'List all cameras, TVs & smart speakers on LAN',
];

export function NetworkAiPromptBar({
  snapshot,
  selectedNodeId,
  onSelectNode,
  compact = false,
}: NetworkAiPromptBarProps) {
  const [question, setQuestion] = useState('');
  const [loading, setLoading] = useState(false);
  const [turns, setTurns] = useState<ChatTurn[]>([]);
  const [expanded, setExpanded] = useState(true);

  const [hasApiKey, setHasApiKey] = useState(false);
  const [maskedKeyHint, setMaskedKeyHint] = useState<string | undefined>();
  const [model, setModel] = useState('auto');
  const [availableModels, setAvailableModels] = useState<string[]>([
    'gemini-4-hydrogen',
    'gemini-4-neon',
    'gemini-4-carbon',
    'gemini-3.8-flash',
    'gemini-3.7-flash',
    'gemini-3.5-flash-lite',
    'gemini-flash-latest',
  ]);
  const [resolvedLatestModel, setResolvedLatestModel] = useState<string>(
    'gemini-4-hydrogen'
  );
  const [showKeyConfig, setShowKeyConfig] = useState(false);
  const [apiKeyInput, setApiKeyInput] = useState('');
  const [savingKey, setSavingKey] = useState(false);
  const [keyStatusMsg, setKeyStatusMsg] = useState('');

  useEffect(() => {
    fetch('/api/ai/ask')
      .then((r) => r.json())
      .then((data) => {
        if (data && data.ok) {
          setHasApiKey(Boolean(data.hasApiKey));
          setMaskedKeyHint(data.maskedKeyHint);
          if (data.model) setModel(data.model);
          if (Array.isArray(data.availableModels) && data.availableModels.length > 0) {
            setAvailableModels(data.availableModels);
          }
          if (data.resolvedLatestModel) {
            setResolvedLatestModel(data.resolvedLatestModel);
          }
        }
      })
      .catch(() => {
        // Ignore initial status error
      });
  }, []);

  const selectedNode =
    snapshot.nodes.find((n) => n.id === selectedNodeId) ||
    snapshot.nodes.find((n) => n.layer === 'gateway') ||
    snapshot.nodes[0];

  const gatewayNode =
    snapshot.nodes.find((n) => n.layer === 'gateway') || snapshot.nodes[0];

  const handleAsk = async (promptText?: string) => {
    const q = (promptText ?? question).trim();
    if (!q || loading) return;

    if (!promptText) {
      setQuestion('');
    }
    setExpanded(true);

    const userTurn: ChatTurn = {
      id: `user-${Date.now()}`,
      role: 'user',
      content: q,
      timestamp: Date.now(),
    };

    const historyPayload = turns.map((t) => ({
      role: t.role,
      content: t.content,
    }));

    setTurns((prev) => [...prev, userTurn]);
    setLoading(true);

    try {
      const res = await fetch('/api/ai/ask', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          question: q,
          selectedNodeId,
          history: historyPayload,
          snapshot,
          modelOverride: model,
        }),
      });
      const data = await res.json();
      const assistantTurn: ChatTurn = {
        id: `ai-${Date.now()}`,
        role: 'assistant',
        content:
          data.answer ||
          data.message ||
          'No response returned from network assistant.',
        provider: data.provider,
        model: data.model,
        timestamp: Date.now(),
      };
      setTurns((prev) => [...prev, assistantTurn]);
    } catch (err) {
      setTurns((prev) => [
        ...prev,
        {
          id: `err-${Date.now()}`,
          role: 'assistant',
          content: `Failed to query network assistant: ${err instanceof Error ? err.message : 'Unknown error'}`,
          timestamp: Date.now(),
        },
      ]);
    } finally {
      setLoading(false);
    }
  };

  const handleSaveKey = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingKey(true);
    setKeyStatusMsg('');
    try {
      const payload: { apiKey?: string | null; model: string } = { model };
      if (apiKeyInput.trim()) {
        payload.apiKey = apiKeyInput.trim();
      }
      const res = await fetch('/api/ai/ask', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (data.ok) {
        setHasApiKey(Boolean(data.hasApiKey));
        setMaskedKeyHint(data.maskedKeyHint);
        if (data.model) setModel(data.model);
        if (Array.isArray(data.availableModels) && data.availableModels.length > 0) {
          setAvailableModels(data.availableModels);
        }
        if (data.resolvedLatestModel) {
          setResolvedLatestModel(data.resolvedLatestModel);
        }
        setApiKeyInput('');
        setKeyStatusMsg(data.message || 'Saved');
        setTimeout(() => {
          setShowKeyConfig(false);
          setKeyStatusMsg('');
        }, 1200);
      } else {
        setKeyStatusMsg(data.message || 'Failed to save API key');
      }
    } catch {
      setKeyStatusMsg('Network error saving API key');
    } finally {
      setSavingKey(false);
    }
  };

  const handleClearKey = async () => {
    setSavingKey(true);
    setKeyStatusMsg('');
    try {
      const res = await fetch('/api/ai/ask', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ apiKey: null, model }),
      });
      const data = await res.json();
      if (data.ok) {
        setHasApiKey(false);
        setMaskedKeyHint(undefined);
        setApiKeyInput('');
        setKeyStatusMsg(data.message || 'API key cleared');
      }
    } catch {
      setKeyStatusMsg('Network error clearing API key');
    } finally {
      setSavingKey(false);
    }
  };

  // Find nodes mentioned by IP in an assistant response so user can click to inspect them
  const getReferencedNodes = (content: string) => {
    return snapshot.nodes.filter(
      (n) => n.ip && n.ip !== '0.0.0.0' && content.includes(n.ip)
    );
  };

  const renderFormattedLine = (line: string, idx: number) => {
    const trimmed = line.trim();
    if (!trimmed) return <div key={idx} className="h-2" />;
    if (trimmed === '---') {
      return <hr key={idx} className="border-slate-800 my-2" />;
    }
    if (trimmed.startsWith('### ')) {
      return (
        <h4
          key={idx}
          className="text-sm font-bold text-sky-300 mt-2 mb-1 tracking-tight"
        >
          {formatInlineTokens(trimmed.slice(4))}
        </h4>
      );
    }
    if (trimmed.startsWith('#### ')) {
      return (
        <h5
          key={idx}
          className="text-xs font-semibold uppercase tracking-wider text-emerald-400 mt-2.5 mb-1"
        >
          {formatInlineTokens(trimmed.slice(5))}
        </h5>
      );
    }
    if (trimmed.startsWith('- ') || trimmed.startsWith('* ')) {
      const isIndented = line.startsWith('  ');
      return (
        <div
          key={idx}
          className={`flex items-start gap-2 text-xs text-slate-200 leading-relaxed ${isIndented ? 'pl-4' : ''}`}
        >
          <span className="text-sky-400 mt-0.5">•</span>
          <span className="flex-1">{formatInlineTokens(trimmed.slice(2))}</span>
        </div>
      );
    }
    return (
      <p key={idx} className="text-xs text-slate-200 leading-relaxed">
        {formatInlineTokens(trimmed)}
      </p>
    );
  };

  const formatInlineTokens = (text: string) => {
    const parts = text.split(/(\*\*[^*]+\*\*|`[^`]+`)/g);
    return parts.map((part, i) => {
      if (part.startsWith('**') && part.endsWith('**')) {
        return (
          <strong key={i} className="font-semibold text-white">
            {part.slice(2, -2)}
          </strong>
        );
      }
      if (part.startsWith('`') && part.endsWith('`')) {
        return (
          <code
            key={i}
            className="px-1.5 py-0.5 rounded bg-slate-900 border border-slate-700/80 font-mono text-[11px] text-sky-300"
          >
            {part.slice(1, -1)}
          </code>
        );
      }
      return <React.Fragment key={i}>{part}</React.Fragment>;
    });
  };

  return (
    <section
      aria-label="Ask Gemini Network AI"
      className={`rounded-2xl bg-gradient-to-r from-slate-900/95 via-slate-900/90 to-slate-900/95 border border-sky-500/35 shadow-[0_0_30px_rgba(14,165,233,0.10)] ${compact ? 'p-3 mb-3' : 'p-4 mb-5'}`}
    >
      {/* Top Bar: Prompt Input + Context Telemetry Pill + Vault Key Toggle */}
      <div className="flex flex-col gap-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <div className="w-7 h-7 rounded-lg bg-gradient-to-br from-sky-500/30 to-emerald-500/30 border border-sky-400/50 flex items-center justify-center text-sky-300">
              <Sparkles className="w-4 h-4" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <span className="text-xs font-bold uppercase tracking-wider text-sky-300">
                  Ask Netfix AI (Gemini)
                </span>
                <span className="hidden sm:inline-flex items-center gap-1 text-[11px] px-2 py-0.5 rounded-full bg-slate-950/90 border border-slate-800 text-slate-300 font-mono">
                  <Cpu className="w-3 h-3 text-emerald-400" />
                  Context: {snapshot.nodes.length} nodes •{' '}
                  {snapshot.streams.length} streams • Gateway{' '}
                  {gatewayNode?.ip || 'LAN'} ({snapshot.gateway.score}% stress)
                </span>
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setShowKeyConfig((v) => !v)}
              className={`flex items-center gap-1.5 text-[11px] px-2.5 py-1 rounded-lg border transition ${
                hasApiKey
                  ? 'bg-emerald-500/10 border-emerald-500/40 text-emerald-300 hover:bg-emerald-500/20'
                  : 'bg-amber-500/10 border-amber-500/40 text-amber-300 hover:bg-amber-500/20'
              }`}
              title="Configure Gemini API Key in local AES-256-GCM vault"
            >
              <KeyRound className="w-3 h-3" />
              <span>
                {hasApiKey
                  ? `Gemini Ready (${model === 'auto' ? resolvedLatestModel : model})`
                  : 'Set Gemini API Key'}
              </span>
            </button>

            {turns.length > 0 && (
              <>
                <button
                  type="button"
                  onClick={() => setTurns([])}
                  className="flex items-center gap-1 text-[11px] px-2 py-1 rounded-lg bg-slate-950 hover:bg-slate-800 border border-slate-800 text-slate-400 hover:text-slate-200 transition"
                  title="Clear AI conversation"
                >
                  <Trash2 className="w-3 h-3" />
                  <span className="hidden sm:inline">Clear</span>
                </button>
                <button
                  type="button"
                  onClick={() => setExpanded((v) => !v)}
                  className="flex items-center gap-1 text-[11px] px-2 py-1 rounded-lg bg-slate-950 hover:bg-slate-800 border border-slate-800 text-slate-300 transition"
                >
                  {expanded ? (
                    <>
                      <ChevronUp className="w-3.5 h-3.5" />
                      <span>Hide</span>
                    </>
                  ) : (
                    <>
                      <ChevronDown className="w-3.5 h-3.5" />
                      <span>Show ({turns.length})</span>
                    </>
                  )}
                </button>
              </>
            )}
          </div>
        </div>

        {/* Prompt Input Form */}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            handleAsk();
          }}
          className="flex items-center gap-2"
        >
          <div className="relative flex-1">
            <input
              type="text"
              value={question}
              onChange={(e) => setQuestion(e.target.value)}
              placeholder={`Ask about your live network (e.g. "Why is there lag?", "Tell me about ${selectedNode?.name || 'my router'}", "Which devices are streaming?")...`}
              className="w-full bg-slate-950/95 border border-slate-700/90 focus:border-sky-400 focus:outline-none rounded-xl px-3.5 py-2.5 text-xs sm:text-sm text-slate-100 placeholder:text-slate-500 shadow-inner"
            />
          </div>
          <button
            type="submit"
            disabled={loading || !question.trim()}
            className="flex items-center gap-1.5 bg-gradient-to-r from-sky-500 to-emerald-500 hover:from-sky-400 hover:to-emerald-400 disabled:opacity-50 text-slate-950 font-bold text-xs sm:text-sm px-4 py-2.5 rounded-xl transition shadow-[0_0_15px_rgba(56,189,248,0.25)]"
          >
            {loading ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" />
                <span>Thinking...</span>
              </>
            ) : (
              <>
                <Send className="w-3.5 h-3.5" />
                <span>Ask Gemini</span>
              </>
            )}
          </button>
        </form>

        {/* Quick Starter Chips */}
        <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5 no-scrollbar">
          <span className="text-[11px] text-slate-400 shrink-0 mr-1">
            Try:
          </span>
          {QUICK_PROMPTS.map((chip) => (
            <button
              key={chip}
              type="button"
              disabled={loading}
              onClick={() => handleAsk(chip)}
              className="text-[11px] shrink-0 px-2.5 py-1 rounded-full bg-slate-950/80 hover:bg-sky-500/15 border border-slate-800 hover:border-sky-500/40 text-slate-300 hover:text-sky-300 transition"
            >
              {chip}
            </button>
          ))}
          {selectedNode && (
            <button
              type="button"
              disabled={loading}
              onClick={() =>
                handleAsk(
                  `Inspect ${selectedNode.name} (${selectedNode.ip}) and its active streams`
                )
              }
              className="text-[11px] shrink-0 px-2.5 py-1 rounded-full bg-emerald-500/10 hover:bg-emerald-500/20 border border-emerald-500/30 text-emerald-300 transition"
            >
              Inspect {selectedNode.name.split('•')[0].trim()} (
              {selectedNode.ip})
            </button>
          )}
        </div>

        {/* Inline Encrypted Gemini API Key Vault Drawer */}
        {showKeyConfig && (
          <form
            onSubmit={handleSaveKey}
            className="mt-1 p-3 rounded-xl bg-slate-950 border border-slate-800 flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5 text-xs"
          >
            <div className="flex-1 flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
              <input
                type="password"
                value={apiKeyInput}
                onChange={(e) => setApiKeyInput(e.target.value)}
                placeholder={
                  hasApiKey
                    ? `Stored in AES-256-GCM vault (${maskedKeyHint}) — enter new key to replace`
                    : 'Paste Google Gemini API Key (AIza...) — encrypted in local SQLite vault'
                }
                className="flex-1 bg-slate-900 border border-slate-700 rounded-lg px-3 py-1.5 text-xs text-slate-100 placeholder:text-slate-500 focus:border-sky-400 focus:outline-none font-mono"
              />
              <select
                value={model}
                onChange={(e) => setModel(e.target.value)}
                className="bg-slate-900 border border-slate-700 rounded-lg px-2.5 py-1.5 text-xs text-slate-200 focus:border-sky-400 focus:outline-none"
              >
                <option value="auto">
                  Auto — Latest ({resolvedLatestModel})
                </option>
                {Array.from(
                  new Set([
                    ...availableModels,
                    ...(model && model !== 'auto' ? [model] : []),
                  ])
                ).map((m) => (
                  <option key={m} value={m}>
                    {m}
                  </option>
                ))}
              </select>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="submit"
                disabled={savingKey}
                className="px-3 py-1.5 rounded-lg bg-sky-500 hover:bg-sky-400 text-slate-950 font-semibold transition"
              >
                {savingKey ? 'Saving...' : 'Save to Vault'}
              </button>
              {hasApiKey && (
                <button
                  type="button"
                  disabled={savingKey}
                  onClick={handleClearKey}
                  className="px-2.5 py-1.5 rounded-lg bg-slate-900 hover:bg-rose-950/70 border border-slate-700 hover:border-rose-500/50 text-slate-300 hover:text-rose-300 transition"
                >
                  Clear Key
                </button>
              )}
              <a
                href="https://aistudio.google.com/app/apikey"
                target="_blank"
                rel="noopener noreferrer"
                className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 border border-slate-700 text-sky-300 transition"
              >
                <span>Get Key</span>
                <ExternalLink className="w-3 h-3" />
              </a>
            </div>
            {keyStatusMsg && (
              <div className="flex items-center gap-1 text-emerald-400 text-xs font-medium">
                <CheckCircle2 className="w-3.5 h-3.5" />
                <span>{keyStatusMsg}</span>
              </div>
            )}
          </form>
        )}

        {/* Interactive Conversation Drawer */}
        {expanded && (turns.length > 0 || loading) && (
          <div className="mt-2 pt-3 border-t border-slate-800/90 max-h-[380px] overflow-y-auto space-y-3 pr-1">
            {turns.map((turn) => {
              const referencedNodes =
                turn.role === 'assistant'
                  ? getReferencedNodes(turn.content)
                  : [];
              return (
                <div
                  key={turn.id}
                  className={`rounded-xl p-3 ${
                    turn.role === 'user'
                      ? 'bg-sky-500/10 border border-sky-500/30 ml-4 sm:ml-12'
                      : 'bg-slate-950/95 border border-slate-800 mr-2 sm:mr-6'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2 mb-1.5">
                    <span
                      className={`text-[10px] font-bold uppercase tracking-wider ${
                        turn.role === 'user'
                          ? 'text-sky-300'
                          : 'text-emerald-400'
                      }`}
                    >
                      {turn.role === 'user'
                        ? 'You'
                        : turn.provider === 'gemini'
                          ? `Gemini (${turn.model || resolvedLatestModel})`
                          : 'Netfix AI (Live Local Telemetry)'}
                    </span>
                    <span className="text-[10px] text-slate-500 font-mono">
                      {new Date(turn.timestamp).toLocaleTimeString()}
                    </span>
                  </div>

                  <div className="space-y-1">
                    {turn.content
                      .split('\n')
                      .map((line, idx) => renderFormattedLine(line, idx))}
                  </div>

                  {referencedNodes.length > 0 && onSelectNode && (
                    <div className="mt-2.5 pt-2 border-t border-slate-800/80 flex flex-wrap items-center gap-1.5">
                      <span className="text-[10px] uppercase tracking-wider text-slate-400 mr-1">
                        Focus in Topology:
                      </span>
                      {referencedNodes.slice(0, 6).map((node) => (
                        <button
                          key={node.id}
                          type="button"
                          onClick={() => onSelectNode(node.id)}
                          className={`text-[11px] px-2 py-0.5 rounded-md border font-mono transition ${
                            node.id === selectedNodeId
                              ? 'bg-sky-500/20 border-sky-400 text-sky-200'
                              : 'bg-slate-900 hover:bg-slate-800 border-slate-700 text-slate-300'
                          }`}
                        >
                          {node.name.split('(')[0].trim()} ({node.ip})
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              );
            })}

            {loading && (
              <div className="rounded-xl p-3 bg-slate-950/95 border border-slate-800 flex items-center gap-2.5 text-xs text-sky-300">
                <Loader2 className="w-4 h-4 animate-spin text-sky-400" />
                <span>
                  Bundling live topology ({snapshot.nodes.length} nodes,{' '}
                  {snapshot.streams.length} active streams, gateway metrics) and
                  querying Gemini...
                </span>
              </div>
            )}
          </div>
        )}
      </div>
    </section>
  );
}
