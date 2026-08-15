/**
 * Plugin-local durable state: credentials mirror (state.json, 0600) and the
 * inbound-message inbox (inbox.jsonl). Everything lives under
 * <DSH_HOME>/plugins/wx-msg-tool/ and is plain JSON — the api-token is stored
 * here as well so a headless profile can reuse the login performed in the web
 * profile.
 */
import { mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
export const PLUGIN_STATE_DIR_SEGMENTS = ['plugins', 'wx-msg-tool'];
export const INBOX_MAX_MESSAGES = 5000;
export const EMPTY_STATE = {
    token: '',
    botId: '',
    userId: '',
    baseUrl: '',
    cursor: '',
    updatedAt: '',
};
/** Resolve the DSH home directory (env override, then ~/.dsh). */
export function resolveDshHome() {
    const env = process.env.DSH_HOME?.trim();
    if (env)
        return env;
    return join(homedir(), '.dsh');
}
/** Best-effort plugin state dir; falls back to a temp dir when unwritable. */
export function resolvePluginDir(baseDir) {
    return baseDir ?? join(resolveDshHome(), ...PLUGIN_STATE_DIR_SEGMENTS);
}
export function loadState(dir) {
    try {
        const raw = readFileSync(join(dir, 'state.json'), 'utf-8');
        const data = JSON.parse(raw);
        return {
            token: typeof data.token === 'string' ? data.token : '',
            botId: typeof data.botId === 'string' ? data.botId : '',
            userId: typeof data.userId === 'string' ? data.userId : '',
            baseUrl: typeof data.baseUrl === 'string' ? data.baseUrl : '',
            cursor: typeof data.cursor === 'string' ? data.cursor : '',
            updatedAt: typeof data.updatedAt === 'string' ? data.updatedAt : '',
        };
    }
    catch {
        return { ...EMPTY_STATE };
    }
}
/** Atomic write: tmp file + rename; keep the credential file 0600 on POSIX. */
export function saveState(dir, data) {
    mkdirSync(dir, { recursive: true });
    const target = join(dir, 'state.json');
    const tmp = target + '.tmp';
    writeFileSync(tmp, JSON.stringify({ ...data, updatedAt: new Date().toISOString() }, null, 2), {
        encoding: 'utf-8',
        mode: 0o600,
    });
    renameSync(tmp, target);
}
// ---------------------------------------------------------------------------
// Inbox (JSONL of raw wire messages)
// ---------------------------------------------------------------------------
export function appendInbox(dir, msgs) {
    if (!msgs.length)
        return countInbox(dir);
    mkdirSync(dir, { recursive: true });
    const lines = msgs.map((m) => JSON.stringify(m)).join('\n') + '\n';
    writeFileSync(join(dir, 'inbox.jsonl'), lines, { encoding: 'utf-8', flag: 'a' });
    return countInbox(dir);
}
export function countInbox(dir) {
    try {
        const raw = readFileSync(join(dir, 'inbox.jsonl'), 'utf-8');
        return raw.split('\n').filter((l) => l.trim().length > 0).length;
    }
    catch {
        return 0;
    }
}
/**
 * Read and clear the inbox in one atomic swap; returns the parsed wire
 * messages oldest-first, capped at INBOX_MAX_MESSAGES.
 */
export function drainInbox(dir) {
    const path = join(dir, 'inbox.jsonl');
    let lines = [];
    try {
        const raw = readFileSync(path, 'utf-8');
        lines = raw.split('\n').filter((l) => l.trim().length > 0);
    }
    catch {
        return [];
    }
    rmSync(path, { force: true });
    const kept = lines.slice(-INBOX_MAX_MESSAGES);
    const out = [];
    for (const line of kept) {
        try {
            out.push(JSON.parse(line));
        }
        catch {
            // skip corrupt lines
        }
    }
    return out;
}
