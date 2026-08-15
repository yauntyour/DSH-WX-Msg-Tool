import type { InboundMessageWire } from './ilink.ts';
export declare const PLUGIN_STATE_DIR_SEGMENTS: string[];
export declare const INBOX_MAX_MESSAGES = 5000;
export interface StateData {
    token: string;
    botId: string;
    userId: string;
    baseUrl: string;
    cursor: string;
    updatedAt: string;
}
export declare const EMPTY_STATE: StateData;
/** Resolve the DSH home directory (env override, then ~/.dsh). */
export declare function resolveDshHome(): string;
/** Best-effort plugin state dir; falls back to a temp dir when unwritable. */
export declare function resolvePluginDir(baseDir?: string): string;
export declare function loadState(dir: string): StateData;
/** Atomic write: tmp file + rename; keep the credential file 0600 on POSIX. */
export declare function saveState(dir: string, data: StateData): void;
export declare function appendInbox(dir: string, msgs: InboundMessageWire[]): number;
export declare function countInbox(dir: string): number;
/**
 * Read and clear the inbox in one atomic swap; returns the parsed wire
 * messages oldest-first, capped at INBOX_MAX_MESSAGES.
 */
export declare function drainInbox(dir: string): InboundMessageWire[];
