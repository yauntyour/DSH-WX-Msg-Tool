import type { Context } from '@deepseek-ai/cordis';
import { type InboundMessageWire } from './ilink.ts';
export interface ChatRecord {
    userId: string;
    sessionId: string;
    createdAt: string;
}
export interface AgentBridgeOptions {
    /** Plugin state dir (chats.json lives here; also the agent session cwd). */
    dir: string;
    /** Send a WeChat text reply. */
    onSend: (to: string, text: string, contextToken: string) => Promise<void>;
    /** Fallback: store the raw wire message when the agent cannot handle it. */
    onFallbackInbox: (msg: InboundMessageWire) => void;
    log: (level: 'info' | 'warn' | 'error', message: string) => void;
}
/** Loose structural view of one persisted session event. */
export type SessionEventLike = {
    seq: number;
    type: string;
    data?: unknown;
};
/** Aggregate the last assistant text of the newest turn (dsh-headless pattern). */
export declare function summarizeTurn(events: readonly SessionEventLike[], firstSeq: number): {
    text: string;
    reason?: {
        kind?: string;
    };
};
export declare class AgentBridge {
    private readonly ctx;
    private readonly opts;
    private readonly chats;
    private readonly handles;
    private readonly queues;
    private disposed;
    constructor(ctx: Context, opts: AgentBridgeOptions);
    private chatsPath;
    private loadChats;
    private persistChats;
    /** Queue one inbound message for its user (serialized per user). */
    enqueue(msg: InboundMessageWire): void;
    private process;
    /** Session id for a user, for diagnostics. */
    sessionIdOf(userId: string): string | undefined;
    /** Wait for a user's queued work to settle (tests and diagnostics). */
    settled(userId: string): Promise<unknown>;
    dispose(): void;
}
