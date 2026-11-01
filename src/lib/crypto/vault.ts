import crypto from 'crypto';
import fs from 'fs';
import os from 'os';
import path from 'path';
import type { AdapterCredentials, CredentialSummary } from '@/lib/types';

let cachedLocalKeyHex: string | null = null;

function getOrCreateLocalMasterKeyHex(): string {
  if (process.env.NETFIX_MASTER_KEY) {
    return process.env.NETFIX_MASTER_KEY;
  }
  if (cachedLocalKeyHex) {
    return cachedLocalKeyHex;
  }

  const defaultDataDir =
    process.platform === 'win32'
      ? path.join(
          process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local'),
          'Netfix',
          'data'
        )
      : path.join(process.cwd(), 'data');

  const dbPath =
    process.env.NETFIX_DB_PATH || path.join(defaultDataDir, 'netfix.db');
  const keyDir =
    dbPath === ':memory:' ? defaultDataDir : path.dirname(dbPath);
  const keyFile = path.join(keyDir, '.netfix-master.key');

  try {
    if (fs.existsSync(keyFile)) {
      const existing = fs.readFileSync(keyFile, 'utf8').trim();
      if (existing.length >= 64) {
        cachedLocalKeyHex = existing;
        return existing;
      }
    }
    fs.mkdirSync(keyDir, { recursive: true });
    const generated = crypto.randomBytes(32).toString('hex');
    fs.writeFileSync(keyFile, generated, { encoding: 'utf8', mode: 0o600 });
    cachedLocalKeyHex = generated;
    return generated;
  } catch {
    if (!cachedLocalKeyHex) {
      cachedLocalKeyHex = crypto.randomBytes(32).toString('hex');
    }
    return cachedLocalKeyHex;
  }
}

function resolveKeyBuffer(secretKeyHex?: string): Buffer {
  const hex = secretKeyHex || getOrCreateLocalMasterKeyHex();
  const buf = Buffer.from(hex, 'hex');
  if (buf.length !== 32) {
    return crypto.createHash('sha256').update(hex).digest();
  }
  return buf;
}

export function encryptSecret(
  plaintext: string,
  secretKeyHex?: string
): string {
  const key = resolveKeyBuffer(secretKeyHex);
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const encrypted = Buffer.concat([
    cipher.update(plaintext, 'utf8'),
    cipher.final(),
  ]);
  const authTag = cipher.getAuthTag();
  return `${iv.toString('hex')}:${authTag.toString('hex')}:${encrypted.toString('hex')}`;
}

export function decryptSecret(
  payload: string,
  secretKeyHex?: string
): string {
  const [ivHex, tagHex, dataHex] = payload.split(':');
  if (!ivHex || !tagHex || !dataHex) {
    throw new Error('Invalid encrypted secret payload format');
  }
  const key = resolveKeyBuffer(secretKeyHex);
  const decipher = crypto.createDecipheriv(
    'aes-256-gcm',
    key,
    Buffer.from(ivHex, 'hex')
  );
  decipher.setAuthTag(Buffer.from(tagHex, 'hex'));
  const decrypted = Buffer.concat([
    decipher.update(Buffer.from(dataHex, 'hex')),
    decipher.final(),
  ]);
  return decrypted.toString('utf8');
}

export function encryptCredentials(
  creds: AdapterCredentials,
  secretKeyHex?: string
): string {
  return encryptSecret(JSON.stringify(creds), secretKeyHex);
}

export function decryptCredentials(
  payload: string,
  secretKeyHex?: string
): AdapterCredentials {
  return JSON.parse(decryptSecret(payload, secretKeyHex)) as AdapterCredentials;
}

export function summarizeCredentials(
  creds: AdapterCredentials
): CredentialSummary {
  const hasSecret = Boolean(
    creds.password || creds.privateKey || creds.community || creds.apiToken
  );

  let maskedHint = `${creds.protocol.toUpperCase()}`;
  if (creds.protocol === 'ssh') {
    maskedHint = `ssh://${creds.username || 'root'}@***:${creds.port || 22}`;
  } else if (creds.protocol === 'snmp') {
    maskedHint = `snmp v${creds.snmpVersion || '2c'} (community: ***) :${creds.port || 161}`;
  } else if (creds.protocol === 'http') {
    maskedHint = `${creds.endpointUrl || 'http://device/api'} (token: ***)`;
  } else if (creds.protocol === 'upnp') {
    maskedHint = 'UPnP IGD Auto-Telemetry';
  }

  return {
    protocol: creds.protocol,
    port: creds.port,
    username: creds.username,
    snmpVersion: creds.snmpVersion,
    endpointUrl: creds.endpointUrl,
    hasSecret,
    maskedHint,
  };
}
