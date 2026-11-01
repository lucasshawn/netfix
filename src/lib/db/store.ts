import Database from 'better-sqlite3';
import fs from 'fs';
import os from 'os';
import path from 'path';
import type {
  AdapterCredentials,
  NetworkIssue,
  NetworkNode,
  TrafficSample,
} from '@/lib/types';
import {
  decryptCredentials,
  decryptSecret,
  encryptCredentials,
  encryptSecret,
  summarizeCredentials,
} from '@/lib/crypto/vault';

export function resolveDefaultDbPath(): string {
  if (process.env.NETFIX_DB_PATH) {
    return process.env.NETFIX_DB_PATH;
  }
  if (process.platform === 'win32') {
    const localAppData =
      process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local');
    return path.join(localAppData, 'Netfix', 'data', 'netfix.db');
  }
  return path.join(process.cwd(), 'data', 'netfix.db');
}

export class NetfixStore {
  private db: Database.Database;

  constructor(dbPath?: string) {
    const resolvedPath = dbPath || resolveDefaultDbPath();

    if (resolvedPath !== ':memory:') {
      fs.mkdirSync(path.dirname(resolvedPath), { recursive: true });
    }

    this.db = new Database(resolvedPath);
    this.initSchema();
  }

  private initSchema(): void {
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS nodes (
        id TEXT PRIMARY KEY,
        payload TEXT NOT NULL,
        encrypted_creds TEXT
      );

      CREATE TABLE IF NOT EXISTS traffic_samples (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        timestamp INTEGER NOT NULL,
        download_mbps REAL NOT NULL,
        upload_mbps REAL NOT NULL,
        gateway_latency_ms REAL NOT NULL,
        bottleneck_score INTEGER NOT NULL
      );

      CREATE TABLE IF NOT EXISTS issues (
        id TEXT PRIMARY KEY,
        payload TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS oui_cache (
        prefix TEXT PRIMARY KEY,
        vendor TEXT NOT NULL,
        updated_at INTEGER NOT NULL
      );

      CREATE TABLE IF NOT EXISTS app_settings (
        key TEXT PRIMARY KEY,
        encrypted_value TEXT NOT NULL,
        updated_at INTEGER NOT NULL
      );
    `);
  }

  getSecretSetting(key: string): string | undefined {
    const row = this.db
      .prepare('SELECT encrypted_value FROM app_settings WHERE key = ?')
      .get(key) as { encrypted_value: string } | undefined;
    if (!row || !row.encrypted_value) return undefined;
    try {
      return decryptSecret(row.encrypted_value);
    } catch {
      return undefined;
    }
  }

  setSecretSetting(key: string, value: string | null): void {
    if (!value || !value.trim()) {
      this.db.prepare('DELETE FROM app_settings WHERE key = ?').run(key);
      return;
    }
    const encrypted = encryptSecret(value.trim());
    this.db
      .prepare(
        `INSERT INTO app_settings (key, encrypted_value, updated_at)
         VALUES (?, ?, ?)
         ON CONFLICT(key) DO UPDATE SET encrypted_value = excluded.encrypted_value, updated_at = excluded.updated_at`
      )
      .run(key, encrypted, Date.now());
  }

  getCachedVendor(prefix: string): string | undefined {
    const key = prefix.slice(0, 8).toLowerCase();
    const row = this.db
      .prepare('SELECT vendor FROM oui_cache WHERE prefix = ?')
      .get(key) as { vendor: string } | undefined;
    return row?.vendor;
  }

  setCachedVendor(prefix: string, vendor: string): void {
    const key = prefix.slice(0, 8).toLowerCase();
    this.db
      .prepare(
        `INSERT INTO oui_cache (prefix, vendor, updated_at)
         VALUES (?, ?, ?)
         ON CONFLICT(prefix) DO UPDATE SET vendor = excluded.vendor, updated_at = excluded.updated_at`
      )
      .run(key, vendor, Date.now());
  }

  upsertNode(node: NetworkNode): void {
    const existing = this.db
      .prepare('SELECT payload, encrypted_creds FROM nodes WHERE id = ?')
      .get(node.id) as { payload: string; encrypted_creds: string | null } | undefined;

    let merged: NetworkNode = { ...node };
    if (existing) {
      const prev = JSON.parse(existing.payload) as NetworkNode;
      if (prev.credentialSummary && !merged.credentialSummary) {
        merged.credentialSummary = prev.credentialSummary;
      }
      if (prev.authStatus !== 'unconfigured' && merged.authStatus === 'unconfigured') {
        merged.authStatus = prev.authStatus;
        merged.lastAuthError = prev.lastAuthError;
      }
    }

    this.db
      .prepare(
        `INSERT INTO nodes (id, payload, encrypted_creds)
         VALUES (?, ?, COALESCE((SELECT encrypted_creds FROM nodes WHERE id = ?), NULL))
         ON CONFLICT(id) DO UPDATE SET payload = excluded.payload`
      )
      .run(merged.id, JSON.stringify(merged), merged.id);
  }

  syncActiveNodes(activeNodes: NetworkNode[]): NetworkNode[] {
    const activeIds = new Set(activeNodes.map((n) => n.id));
    const tx = this.db.transaction((items: NetworkNode[]) => {
      for (const node of items) {
        this.upsertNode(node);
      }
      const existingRows = this.db
        .prepare('SELECT id, encrypted_creds FROM nodes')
        .all() as { id: string; encrypted_creds: string | null }[];
      const delStmt = this.db.prepare('DELETE FROM nodes WHERE id = ?');
      for (const row of existingRows) {
        if (!activeIds.has(row.id) && !row.encrypted_creds) {
          delStmt.run(row.id);
        }
      }
    });
    tx(activeNodes);
    return this.getNodes().filter((n) => activeIds.has(n.id));
  }

  getNodes(): NetworkNode[] {
    const rows = this.db.prepare('SELECT payload FROM nodes').all() as {
      payload: string;
    }[];
    return rows.map((r) => JSON.parse(r.payload) as NetworkNode);
  }

  getNode(id: string): NetworkNode | undefined {
    const row = this.db
      .prepare('SELECT payload FROM nodes WHERE id = ?')
      .get(id) as { payload: string } | undefined;
    return row ? (JSON.parse(row.payload) as NetworkNode) : undefined;
  }

  saveCredentials(
    nodeId: string,
    creds: AdapterCredentials,
    authStatus: NetworkNode['authStatus'],
    lastAuthError?: string
  ): NetworkNode | undefined {
    const node = this.getNode(nodeId);
    if (!node) return undefined;

    if (creds.protocol === 'none') {
      node.authStatus = 'unconfigured';
      node.credentialSummary = undefined;
      node.lastAuthError = undefined;
      this.db
        .prepare('UPDATE nodes SET payload = ?, encrypted_creds = NULL WHERE id = ?')
        .run(JSON.stringify(node), nodeId);
      return node;
    }

    const encrypted = encryptCredentials(creds);
    node.credentialSummary = summarizeCredentials(creds);
    node.authStatus = authStatus;
    node.lastAuthError = lastAuthError;

    this.db
      .prepare('UPDATE nodes SET payload = ?, encrypted_creds = ? WHERE id = ?')
      .run(JSON.stringify(node), encrypted, nodeId);

    return node;
  }

  getCredentials(nodeId: string): AdapterCredentials | null {
    const row = this.db
      .prepare('SELECT encrypted_creds FROM nodes WHERE id = ?')
      .get(nodeId) as { encrypted_creds: string | null } | undefined;
    if (!row || !row.encrypted_creds) return null;
    return decryptCredentials(row.encrypted_creds);
  }

  insertTrafficSample(sample: TrafficSample): void {
    this.db
      .prepare(
        `INSERT INTO traffic_samples (timestamp, download_mbps, upload_mbps, gateway_latency_ms, bottleneck_score)
         VALUES (?, ?, ?, ?, ?)`
      )
      .run(
        sample.timestamp,
        sample.downloadMbps,
        sample.uploadMbps,
        sample.gatewayLatencyMs,
        sample.bottleneckScore
      );

    // Keep rolling window of latest 360 samples
    this.db
      .prepare(
        `DELETE FROM traffic_samples WHERE id NOT IN (
           SELECT id FROM traffic_samples ORDER BY timestamp DESC LIMIT 360
         )`
      )
      .run();
  }

  getRecentTraffic(limit = 40): TrafficSample[] {
    const rows = this.db
      .prepare(
        `SELECT timestamp, download_mbps, upload_mbps, gateway_latency_ms, bottleneck_score
         FROM traffic_samples
         ORDER BY timestamp DESC
         LIMIT ?`
      )
      .all(limit) as {
      timestamp: number;
      download_mbps: number;
      upload_mbps: number;
      gateway_latency_ms: number;
      bottleneck_score: number;
    }[];

    return rows.reverse().map((r) => ({
      timestamp: r.timestamp,
      downloadMbps: r.download_mbps,
      uploadMbps: r.upload_mbps,
      gatewayLatencyMs: r.gateway_latency_ms,
      bottleneckScore: r.bottleneck_score,
    }));
  }

  setIssues(issues: NetworkIssue[]): void {
    const existingResolved = new Set(
      this.getIssues()
        .filter((i) => i.resolved)
        .map((i) => i.id)
    );

    const tx = this.db.transaction((items: NetworkIssue[]) => {
      this.db.prepare('DELETE FROM issues').run();
      const stmt = this.db.prepare(
        'INSERT INTO issues (id, payload) VALUES (?, ?)'
      );
      for (const item of items) {
        const merged = {
          ...item,
          resolved: item.resolved || existingResolved.has(item.id),
        };
        stmt.run(merged.id, JSON.stringify(merged));
      }
    });
    tx(issues);
  }

  getIssues(): NetworkIssue[] {
    const rows = this.db.prepare('SELECT payload FROM issues').all() as {
      payload: string;
    }[];
    return rows.map((r) => JSON.parse(r.payload) as NetworkIssue);
  }

  markIssueResolved(issueId: string): NetworkIssue | undefined {
    const row = this.db
      .prepare('SELECT payload FROM issues WHERE id = ?')
      .get(issueId) as { payload: string } | undefined;
    if (!row) return undefined;
    const issue = JSON.parse(row.payload) as NetworkIssue;
    issue.resolved = true;
    this.db
      .prepare('UPDATE issues SET payload = ? WHERE id = ?')
      .run(JSON.stringify(issue), issueId);
    return issue;
  }
}
