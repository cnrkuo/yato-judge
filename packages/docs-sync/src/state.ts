import { parse, parseDocument } from 'yaml';

export interface SyncState {
  lastSyncedSha: string;
  lastSyncedDate: string;
  audience: { primary: string; secondary: string[] };
}

interface StateDocument {
  last_synced_sha?: unknown;
  last_synced_date?: unknown;
  audience?: { primary?: unknown; secondary?: unknown };
}

export function readState(yamlText: string): SyncState {
  const document = parse(yamlText) as StateDocument | null;
  const audience = document?.audience;
  const secondary = audience?.secondary;

  if (
    typeof document?.last_synced_sha !== 'string' ||
    typeof document.last_synced_date !== 'string' ||
    typeof audience?.primary !== 'string' ||
    !Array.isArray(secondary) ||
    !secondary.every((item) => typeof item === 'string')
  ) {
    throw new Error('docs/.scaffold-docs.yml: expected last_synced_sha, last_synced_date and an audience');
  }

  return {
    lastSyncedSha: document.last_synced_sha,
    lastSyncedDate: document.last_synced_date,
    audience: { primary: audience.primary, secondary },
  };
}

/** The same document with only `last_synced_sha` and `last_synced_date` changed; comments and order are kept. */
export function writeState(yamlText: string, sha: string, date: string): string {
  const document = parseDocument(yamlText);
  document.set('last_synced_sha', sha);
  document.set('last_synced_date', date);
  return document.toString();
}
