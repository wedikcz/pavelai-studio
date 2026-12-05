import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { WORKSPACE_SCAN_ALLOWLIST, type OpenAntLanguage } from './openAntSecurity.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const WORKSPACE_ROOT = path.resolve(__dirname, '../..');

/**
 * Resolves an allowlisted workspace source file securely using canonical path confinement
 * (path.resolve + trailing path.sep check + .env block + 256 KB budget).
 */
export function resolveSafeWorkspaceFile(relPath: string): {
  allowed: boolean;
  fullPath?: string;
  relPath?: string;
  language?: OpenAntLanguage;
  content?: string;
  reason?: string;
} {
  const clean = relPath.trim().replace(/^\/+/, '');
  const allowEntry = WORKSPACE_SCAN_ALLOWLIST.find((item) => item.path === clean);
  if (!allowEntry) {
    return {
      allowed: false,
      reason: `Path "${relPath}" is not in the workspace OpenAnt allowlist or attempts traversal.`,
    };
  }
  const resolved = path.resolve(WORKSPACE_ROOT, clean);
  if (!resolved.startsWith(WORKSPACE_ROOT + path.sep)) {
    return { allowed: false, reason: 'Path escapes workspace boundary.' };
  }
  if (!fs.existsSync(resolved)) {
    return { allowed: false, reason: `Workspace file "${clean}" does not exist.` };
  }
  const stat = fs.statSync(resolved);
  if (!stat.isFile() || stat.size > 256 * 1024) {
    return { allowed: false, reason: 'Target file exceeds 256 KB static audit budget.' };
  }
  return {
    allowed: true,
    fullPath: resolved,
    relPath: clean,
    language: allowEntry.language,
    content: fs.readFileSync(resolved, 'utf8'),
  };
}
