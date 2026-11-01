'use client';

import React, { useState } from 'react';
import {
  Globe,
  Flame,
  Router,
  Network,
  Wifi,
  Monitor,
  KeyRound,
  AlertTriangle,
  CheckCircle2,
  GitBranch,
  Layers,
  ChevronDown,
  ChevronRight,
} from 'lucide-react';
import type { NetworkLayer, NetworkNode } from '@/lib/types';
import { InfoTooltip } from '@/components/ui/InfoTooltip';
import { MiniSparkline } from '@/components/ui/MiniSparkline';

interface TopologyMapProps {
  nodes: NetworkNode[];
  selectedNodeId: string;
  onSelectNode: (nodeId: string) => void;
}

const LAYER_ORDER: {
  layer: NetworkLayer;
  label: string;
  explanation: string;
  source: string;
  action: string;
}[] = [
  {
    layer: 'isp',
    label: 'Level 1 • ISP (Internet Service Provider)',
    explanation:
      'This is the outside internet line coming into your building from your provider. Every website, video stream, and online game enters and leaves through this connection.',
    source:
      'Discovered automatically via Traceroute Hop #2 and UPnP External WAN IP query on your gateway.',
    action:
      'If this layer shows high lag (ms) or packet loss even when nobody on your network is downloading anything, the problem is outside on your ISP’s lines—restart your modem/ONT or contact your ISP.',
  },
  {
    layer: 'gateway',
    label: 'Level 2 • Main WAN Gateway',
    explanation:
      'Your Gateway is the "front door" between your outside ISP line and your local LAN. Because all internet traffic squeezes through this single box, it is the #1 place where internet bottlenecks and "bufferbloat" traffic jams happen.',
    source:
      'Discovered via your system Default Gateway route and live UPnP IGD queries.',
    action:
      'If this box glows amber/red, a big download is clogging the doorway. Turn on QoS (Smart Traffic Prioritization) so video calls and browsing don’t get stuck waiting behind large downloads.',
  },
  {
    layer: 'router',
    label: 'Level 3 • Core Router (Root of Local LAN)',
    explanation:
      'The traffic director inside your network. It assigns local IP addresses to your devices and routes packets across your active subnet.',
    source:
      'Detected from your active subnet gateway and ARP/UPnP device descriptors.',
    action: 'All discovered LAN infrastructure and client devices hang below this core router.',
  },
  {
    layer: 'switch',
    label: 'Level 4 • Discovered Infrastructure (Switches / Mesh APs)',
    explanation:
      'Standalone wireless mesh access points, bridges, or managed switches discovered on your LAN.',
    source:
      'Discovered via UPnP device descriptors, mesh control ports, and IEEE MAC OUI fingerprinting.',
    action:
      'Shown whenever standalone switches, bridges, or mesh APs are detected on your subnet.',
  },
  {
    layer: 'client',
    label: 'Level 5 • Discovered LAN Devices (Clients)',
    explanation:
      'All computers, phones, smart TVs, security cameras, smart speakers, and appliances currently active on your local network.',
    source:
      'Discovered live by the built-in Netfix LAN scanner across your active subnet.',
    action:
      'Click any device to inspect its IP address, MAC vendor, open services, response time (ms), and current download/upload activity.',
  },
];

function getNodeIcon(layer: NetworkLayer) {
  switch (layer) {
    case 'isp':
      return <Globe className="w-4 h-4 text-emerald-400 shrink-0" />;
    case 'gateway':
      return <Flame className="w-4 h-4 text-amber-400 shrink-0" />;
    case 'router':
      return <Router className="w-4 h-4 text-sky-400 shrink-0" />;
    case 'switch':
      return <Network className="w-4 h-4 text-indigo-400 shrink-0" />;
    case 'mesh':
      return <Wifi className="w-4 h-4 text-purple-400 shrink-0" />;
    default:
      return <Monitor className="w-4 h-4 text-slate-300 shrink-0" />;
  }
}

function getHealthBorder(health: NetworkNode['health'], isSelected: boolean) {
  if (isSelected) {
    return 'border-sky-400 ring-2 ring-sky-400/40 bg-slate-900/95';
  }
  if (health === 'critical') {
    return 'border-amber-500/90 shadow-[0_0_15px_rgba(245,158,11,0.22)] bg-slate-900/90';
  }
  if (health === 'warning') {
    return 'border-yellow-500/70 bg-slate-900/85';
  }
  return 'border-emerald-500/50 bg-slate-900/80';
}

function NodeCard({
  node,
  isSelected,
  onSelect,
  badgeText,
  compact = false,
}: {
  node: NetworkNode;
  isSelected: boolean;
  onSelect: () => void;
  badgeText?: string;
  compact?: boolean;
}) {
  return (
    <button
      type="button"
      onClick={onSelect}
      className={`text-left transition-all rounded-lg border hover:scale-[1.01] ${
        compact
          ? 'w-full px-3 py-2'
          : 'px-4 py-2.5 min-w-[250px] max-w-[340px] w-full'
      } ${getHealthBorder(node.health, isSelected)}`}
    >
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 font-semibold text-xs text-slate-100 truncate">
          {getNodeIcon(node.layer)}
          <span className="truncate">{node.name}</span>
        </div>
        <div className="flex items-center gap-1.5 shrink-0">
          {badgeText && (
            <span className="text-[9px] font-mono uppercase px-1.5 py-0.5 rounded bg-slate-800 text-slate-300 border border-slate-700">
              {badgeText}
            </span>
          )}
          {node.health === 'critical' ? (
            <AlertTriangle className="w-3.5 h-3.5 text-amber-400 shrink-0" />
          ) : (
            <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400/80 shrink-0" />
          )}
        </div>
      </div>

      <div className="mt-1 flex items-center justify-between text-[11px] text-slate-400">
        <span className="font-mono text-slate-300">{node.ip}</span>
        <span title="Ping response delay in milliseconds (lower is snappier)">
          {node.latencyMs} ms lag
        </span>
      </div>

      {node.vendor && (
        <div className="mt-0.5 text-[10px] text-slate-400 truncate">
          {node.vendor}
        </div>
      )}

      <div className="mt-1.5 flex items-center justify-between gap-2 text-[11px]">
        <span
          className="text-sky-400 font-medium font-mono shrink-0"
          title="Current Download (↓) and Upload (↑) speed in Megabits per second"
        >
          ↓ {node.rxMbps}M / ↑ {node.txMbps}M
        </span>
        <MiniSparkline
          rxHistory={node.rxHistory}
          txHistory={node.txHistory}
          width={compact ? 96 : 118}
          height={compact ? 20 : 24}
          className="w-24 sm:w-28 shrink-0"
        />
        {node.layer !== 'client' && (
          <span
            className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] shrink-0 ${
              node.authStatus === 'authenticated'
                ? 'bg-emerald-500/15 text-emerald-300 border border-emerald-500/30'
                : node.authStatus === 'auth_error'
                ? 'bg-rose-500/15 text-rose-300 border border-rose-500/30'
                : 'bg-slate-800 text-slate-400 border border-slate-700'
            }`}
          >
            <KeyRound className="w-2.5 h-2.5" />
            {node.authStatus === 'authenticated'
              ? node.credentialSummary?.protocol.toUpperCase() || 'AUTH'
              : 'Add Login'}
          </span>
        )}
      </div>
    </button>
  );
}

export function TopologyMap({
  nodes,
  selectedNodeId,
  onSelectNode,
}: TopologyMapProps) {
  const [viewMode, setViewMode] = useState<'tree' | 'layers'>('tree');
  const [collapsedBranches, setCollapsedBranches] = useState<
    Record<string, boolean>
  >({});

  const ispNode = nodes.find((n) => n.layer === 'isp');
  const gatewayNode = nodes.find((n) => n.layer === 'gateway');
  const routerNode = nodes.find((n) => n.layer === 'router');
  const distributionNodes = nodes.filter(
    (n) => n.layer === 'mesh' || n.layer === 'switch'
  );
  const clientNodes = nodes.filter((n) => n.layer === 'client');

  const gatewayTitle =
    gatewayNode?.name.split(' • ')[0] || 'Primary WAN Gateway';
  const gatewayIp = gatewayNode?.ip || routerNode?.ip || '—';
  const routerIp = routerNode?.ip || gatewayIp;
  const subnetLabel = String(
    routerNode?.metadata?.subnet ||
      (routerIp !== '—'
        ? `${routerIp.split('.').slice(0, 3).join('.')}.0/24`
        : 'Local Subnet')
  );

  const toggleBranch = (branchId: string) => {
    setCollapsedBranches((prev) => ({
      ...prev,
      [branchId]: !prev[branchId],
    }));
  };

  // Build dynamic tree branches from discovered infrastructure nodes OR direct router client groups
  const directRouterClients = clientNodes.filter(
    (c) =>
      c.parentId === routerNode?.id ||
      !distributionNodes.some((d) => d.id === c.parentId)
  );
  const directMediaClients = directRouterClients.filter(
    (c) => c.metadata?.category !== 'iot_camera'
  );
  const directIotClients = directRouterClients.filter(
    (c) => c.metadata?.category === 'iot_camera'
  );

  return (
    <div className="bg-slate-900/70 border border-slate-800 rounded-xl p-5 flex flex-col justify-between min-h-[680px]">
      {/* Map Header & View Toggle */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 pb-3 mb-4">
        <div>
          <h2 className="text-sm font-semibold uppercase tracking-wider text-slate-300 flex items-center gap-1">
            <span>
              Discovered Network Hierarchy (ISP → Gateway → Router →{' '}
              {clientNodes.length} Clients)
            </span>
            <InfoTooltip
              title="How to Read This Dynamic Network Hierarchy Tree"
              explanation={`Built 100% from live network discovery on ${subnetLabel}: Level 1 is your upstream ISP hop, Levels 2 & 3 represent your discovered Gateway (${gatewayIp}) and Core Router (${routerIp}), followed by any discovered switches/mesh APs and ${clientNodes.length} active client endpoints.`}
              source="Discovered dynamically via OS routing table, Traceroute, ARP neighbor cache, SSDP/UPnP XML descriptors, TCP service probes, reverse DNS, and IEEE MAC OUI lookup."
              action="Click any node in the tree to inspect it in the right sidebar, or click a group header to collapse/expand its connected devices."
            />
          </h2>
          <p className="text-xs text-slate-400 mt-0.5">
            Live auto-discovered topology on subnet{' '}
            <span className="font-mono text-sky-400">{subnetLabel}</span> •{' '}
            {clientNodes.length} active LAN devices
          </p>
        </div>

        <div className="flex items-center gap-2">
          <div className="flex bg-slate-950 p-0.5 rounded-lg border border-slate-800 text-[11px] font-medium">
            <button
              type="button"
              onClick={() => setViewMode('tree')}
              className={`flex items-center gap-1 px-2.5 py-1 rounded-md transition ${
                viewMode === 'tree'
                  ? 'bg-sky-500/20 text-sky-300 border border-sky-500/40'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              <GitBranch className="w-3.5 h-3.5" />
              <span>Hierarchy Tree</span>
            </button>
            <button
              type="button"
              onClick={() => setViewMode('layers')}
              className={`flex items-center gap-1 px-2.5 py-1 rounded-md transition ${
                viewMode === 'layers'
                  ? 'bg-sky-500/20 text-sky-300 border border-sky-500/40'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              <Layers className="w-3.5 h-3.5" />
              <span>Flat Layers</span>
            </button>
          </div>
        </div>
      </div>

      {viewMode === 'tree' ? (
        <div className="flex-1 flex flex-col items-center py-1">
          {/* LEVEL 1: ISP */}
          {ispNode && (
            <div className="flex flex-col items-center w-full">
              <div className="text-[10px] uppercase tracking-wider text-emerald-400/90 font-semibold mb-1 flex items-center gap-1">
                <span>Level 1 • Upstream ISP Trunk</span>
                <InfoTooltip
                  title={LAYER_ORDER[0].label}
                  explanation={LAYER_ORDER[0].explanation}
                  source={LAYER_ORDER[0].source}
                  action={LAYER_ORDER[0].action}
                  align="center"
                />
              </div>
              <NodeCard
                node={ispNode}
                isSelected={selectedNodeId === ispNode.id}
                onSelect={() => onSelectNode(ispNode.id)}
                badgeText="WAN UPLINK"
              />
              <div className="flex flex-col items-center">
                <div className="w-0.5 h-3.5 bg-emerald-400/70" />
                <div className="text-[10px] font-mono text-emerald-300 bg-slate-950 border border-emerald-500/30 px-2 py-0.5 rounded-full">
                  ↓ {ispNode.rxMbps} Mbps WAN Uplink
                </div>
                <div className="w-0.5 h-3.5 bg-sky-400/70" />
              </div>
            </div>
          )}

          {/* LEVEL 2 & 3: GATEWAY + CORE ROUTER */}
          <div className="flex flex-col items-center w-full">
            <div className="text-[10px] uppercase tracking-wider text-sky-400 font-semibold mb-1 flex items-center gap-1">
              <span>
                Levels 2 &amp; 3 • {gatewayTitle} (Gateway {gatewayIp} → Router{' '}
                {routerIp})
              </span>
              <InfoTooltip
                title={`${gatewayTitle} (${gatewayIp})`}
                explanation={`Discovered default gateway (${gatewayIp}) and core router (${routerIp}) serving subnet ${subnetLabel}.`}
                source={`Auto-discovered via OS routing table, Traceroute, and UPnP IGD.`}
                action="Click either role card below to inspect WAN bottleneck metrics or router settings."
                align="center"
              />
            </div>

            <div className="bg-slate-950/80 border border-sky-500/30 rounded-xl p-3 flex flex-col items-center gap-2 max-w-[380px] w-full">
              {gatewayNode && (
                <NodeCard
                  node={gatewayNode}
                  isSelected={selectedNodeId === gatewayNode.id}
                  onSelect={() => onSelectNode(gatewayNode.id)}
                  badgeText="L2 GATEWAY"
                  compact
                />
              )}
              {gatewayNode && routerNode && (
                <div className="flex items-center gap-2 text-[10px] font-mono text-slate-400">
                  <span className="w-0.5 h-2.5 bg-sky-400/60 inline-block" />
                  <span>
                    {gatewayIp === routerIp
                      ? `Internal Routing Fabric (${routerIp})`
                      : `Routed Link (${gatewayIp} → ${routerIp})`}
                  </span>
                  <span className="w-0.5 h-2.5 bg-sky-400/60 inline-block" />
                </div>
              )}
              {routerNode && (
                <NodeCard
                  node={routerNode}
                  isSelected={selectedNodeId === routerNode.id}
                  onSelect={() => onSelectNode(routerNode.id)}
                  badgeText="L3 ROUTER"
                  compact
                />
              )}
            </div>
          </div>

          {/* TREE FORK CONNECTOR FROM L3 ROUTER TO DOWNSTREAM NODES */}
          <div className="w-full flex flex-col items-center">
            <div className="w-0.5 h-4 bg-sky-400/80" />
            <div className="w-1/2 border-t-2 border-x-2 border-sky-500/50 h-4 rounded-t-lg" />
          </div>

          {/* CASE A: Discovered L4 Infrastructure Nodes exist (Mesh APs / Switches) */}
          {distributionNodes.length > 0 ? (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 w-full items-start">
              {distributionNodes.map((branchNode) => {
                const isMeshBranch = branchNode.layer === 'mesh';
                const children = clientNodes.filter(
                  (c) => c.parentId === branchNode.id
                );
                const isCollapsed = Boolean(collapsedBranches[branchNode.id]);

                return (
                  <div
                    key={branchNode.id}
                    className={`rounded-xl border p-3 ${
                      isMeshBranch
                        ? 'bg-purple-950/10 border-purple-500/30'
                        : 'bg-indigo-950/10 border-indigo-500/30'
                    }`}
                  >
                    <div className="flex items-center justify-between mb-2">
                      <span
                        className={`text-[10px] font-bold uppercase tracking-wider flex items-center gap-1 ${
                          isMeshBranch ? 'text-purple-300' : 'text-indigo-300'
                        }`}
                      >
                        {isMeshBranch ? (
                          <Wifi className="w-3.5 h-3.5 shrink-0" />
                        ) : (
                          <Network className="w-3.5 h-3.5 shrink-0" />
                        )}
                        <span className="truncate">
                          Discovered {isMeshBranch ? 'Mesh AP' : 'Switch / Bridge'} • {branchNode.name}
                        </span>
                      </span>
                      <button
                        type="button"
                        onClick={() => toggleBranch(branchNode.id)}
                        className="text-[10px] text-slate-400 hover:text-slate-200 flex items-center gap-0.5 font-mono shrink-0"
                      >
                        {isCollapsed ? (
                          <ChevronRight className="w-3 h-3" />
                        ) : (
                          <ChevronDown className="w-3 h-3" />
                        )}
                        <span>{children.length} Clients</span>
                      </button>
                    </div>

                    <NodeCard
                      node={branchNode}
                      isSelected={selectedNodeId === branchNode.id}
                      onSelect={() => onSelectNode(branchNode.id)}
                      badgeText={isMeshBranch ? 'L4 MESH AP' : 'L4 SWITCH'}
                      compact
                    />

                    {!isCollapsed && children.length > 0 && (
                      <div className="mt-2 pl-3 relative">
                        <div
                          className={`absolute left-3 top-0 bottom-4 w-0.5 ${
                            isMeshBranch
                              ? 'bg-purple-500/40'
                              : 'bg-indigo-500/40'
                          }`}
                        />
                        <div className="space-y-2 pt-1">
                          {children.map((client, cIdx) => {
                            const isLast = cIdx === children.length - 1;
                            return (
                              <div
                                key={client.id}
                                className="relative pl-4 flex items-center"
                              >
                                <div
                                  className={`absolute left-0 top-1/2 w-3.5 h-0.5 ${
                                    isMeshBranch
                                      ? 'bg-purple-500/50'
                                      : 'bg-indigo-500/50'
                                  }`}
                                />
                                {isLast && (
                                  <div className="absolute left-[-1px] top-1/2 bottom-0 w-1 bg-slate-900" />
                                )}
                                <NodeCard
                                  node={client}
                                  isSelected={selectedNodeId === client.id}
                                  onSelect={() => onSelectNode(client.id)}
                                  badgeText="CLIENT"
                                  compact
                                />
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          ) : (
            /* CASE B: Clients connected directly to Core Router (no fabricated L4 switch/mesh nodes) */
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 w-full items-start">
              {[
                {
                  id: 'group-media-compute',
                  title: `Direct Router Clients • Computers, Phones & TVs`,
                  badge: 'MEDIA / COMPUTE',
                  isPrimary: true,
                  items:
                    directMediaClients.length > 0
                      ? directMediaClients
                      : directRouterClients,
                },
                ...(directIotClients.length > 0
                  ? [
                      {
                        id: 'group-iot-cameras',
                        title: `Direct Router Clients • Cameras & Smart Home IoT`,
                        badge: 'CAMERA / IOT',
                        isPrimary: false,
                        items: directIotClients,
                      },
                    ]
                  : []),
              ].map((group) => {
                const isCollapsed = Boolean(collapsedBranches[group.id]);
                return (
                  <div
                    key={group.id}
                    className={`rounded-xl border p-3 ${
                      group.isPrimary
                        ? 'bg-purple-950/10 border-purple-500/30'
                        : 'bg-indigo-950/10 border-indigo-500/30'
                    }`}
                  >
                    <div className="flex items-center justify-between mb-2">
                      <span
                        className={`text-[10px] font-bold uppercase tracking-wider flex items-center gap-1 ${
                          group.isPrimary
                            ? 'text-purple-300'
                            : 'text-indigo-300'
                        }`}
                      >
                        {group.isPrimary ? (
                          <Wifi className="w-3.5 h-3.5 shrink-0" />
                        ) : (
                          <Network className="w-3.5 h-3.5 shrink-0" />
                        )}
                        <span className="truncate">{group.title}</span>
                      </span>
                      <button
                        type="button"
                        onClick={() => toggleBranch(group.id)}
                        className="text-[10px] text-slate-400 hover:text-slate-200 flex items-center gap-0.5 font-mono shrink-0"
                      >
                        {isCollapsed ? (
                          <ChevronRight className="w-3 h-3" />
                        ) : (
                          <ChevronDown className="w-3 h-3" />
                        )}
                        <span>{group.items.length} Clients</span>
                      </button>
                    </div>

                    {!isCollapsed && group.items.length > 0 && (
                      <div className="pl-3 relative">
                        <div
                          className={`absolute left-3 top-0 bottom-4 w-0.5 ${
                            group.isPrimary
                              ? 'bg-purple-500/40'
                              : 'bg-indigo-500/40'
                          }`}
                        />
                        <div className="space-y-2 pt-1">
                          {group.items.map((client, cIdx) => {
                            const isLast = cIdx === group.items.length - 1;
                            return (
                              <div
                                key={client.id}
                                className="relative pl-4 flex items-center"
                              >
                                <div
                                  className={`absolute left-0 top-1/2 w-3.5 h-0.5 ${
                                    group.isPrimary
                                      ? 'bg-purple-500/50'
                                      : 'bg-indigo-500/50'
                                  }`}
                                />
                                {isLast && (
                                  <div className="absolute left-[-1px] top-1/2 bottom-0 w-1 bg-slate-900" />
                                )}
                                <NodeCard
                                  node={client}
                                  isSelected={selectedNodeId === client.id}
                                  onSelect={() => onSelectNode(client.id)}
                                  badgeText={group.badge}
                                  compact
                                />
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      ) : (
        /* Flat Layer View fallback if user toggles "Flat Layers" */
        <div className="flex-1 flex flex-col items-center justify-center py-2 space-y-2">
          {LAYER_ORDER.map((tier, idx) => {
            const items =
              tier.layer === 'switch'
                ? nodes.filter(
                    (n) => n.layer === 'switch' || n.layer === 'mesh'
                  )
                : nodes.filter((n) => n.layer === tier.layer);
            if (items.length === 0) return null;
            return (
              <React.Fragment key={tier.layer}>
                <div className="w-full">
                  <div className="text-[11px] uppercase tracking-wider text-slate-400 mb-1.5 text-center font-medium flex items-center justify-center">
                    <span>{tier.label}</span>
                  </div>
                  <div className="flex flex-wrap justify-center gap-3">
                    {items.map((node) => (
                      <NodeCard
                        key={node.id}
                        node={node}
                        isSelected={node.id === selectedNodeId}
                        onSelect={() => onSelectNode(node.id)}
                      />
                    ))}
                  </div>
                </div>
                {idx < LAYER_ORDER.length - 1 && (
                  <div className="w-0.5 h-4 bg-sky-400/60 my-1" />
                )}
              </React.Fragment>
            );
          })}
        </div>
      )}
    </div>
  );
}
