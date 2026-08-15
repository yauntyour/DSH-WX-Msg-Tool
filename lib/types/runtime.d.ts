/**
 * WxRuntime — the host-side brain of the WeChat message tool.
 *
 * Owns the merged credential/login view, the QR login engine, the
 * single-flight long-poll poller, and the inbound monitor loop. When the
 * settings service is present (web profile) it is the single writer of the
 * 'wx-msg' settings namespace; otherwise (headless) it falls back to the
 * plugin state file so tools keep working with credentials saved by the web
 * profile. Precedence: env vars > settings namespace > state file.
 */
import type { Context } from '@deepseek-ai/cordis';
import type { SettingsScope } from '@deepseek-ai/dsh-settings';
import { type GetUpdatesResponse, type ProjectedMessage } from './ilink.ts';
export interface LoginView {
    command: 'idle' | 'start' | 'stop' | 'logout';
    status: 'idle' | 'waiting' | 'scaned' | 'confirmed' | 'expired' | 'error' | 'stopped';
    message: string;
    qrImage: string;
}
export declare const IDLE_LOGIN: LoginView;
/** Resolved shape of the 'wx-msg' settings namespace (schema-inferred loose strings). */
export interface WxSettingsValue {
    baseUrl: string;
    autoPoll: boolean;
    autoReply: boolean;
    apiToken: string;
    botId: string;
    userId: string;
    login: {
        command: string;
        status: string;
        message: string;
        qrImage: string;
    };
}
export interface RuntimeStatus {
    loggedIn: boolean;
    baseUrl: string;
    botId: string;
    userId: string;
    autoPoll: boolean;
    autoReply: boolean;
    monitor: 'idle' | 'running' | 'error';
    lastError: string;
    inboxCount: number;
    login: LoginView;
}
export interface WxRuntimeOptions {
    /** State directory override (tests). */
    dir?: string;
}
export declare class WxRuntime {
    private readonly ctx;
    private readonly dir;
    private settings?;
    private disposed;
    private mem;
    private bridge;
    private loginView;
    private lastCommand;
    private loginGen;
    private loginAbort;
    private inFlight;
    private monitorRunning;
    private monitorState;
    private lastError;
    constructor(ctx: Context, opts?: WxRuntimeOptions);
    attachSettings(scope: SettingsScope<WxSettingsValue>): void;
    /** Drop the settings handle (service unloaded); tools keep the state-file path. */
    detachSettings(): void;
    /** Fill gaps from env vars and the state file, then start what should run. */
    boot(): void;
    dispose(): void;
    private logBridge;
    private onSettings;
    private applySettingsValue;
    private persistState;
    private stateData;
    private writeCred;
    private writeLogin;
    /** Public logout path shared by the wx_login tool and the settings UI. */
    logoutForTool(): Promise<void>;
    /** Public cancel path for the settings UI. */
    stopLogin(): Promise<void>;
    /** Public config write path (settings UI HTTP endpoint). */
    updateConfig(patch: Partial<WxSettingsValue>): Promise<void>;
    private handleCommand;
    /**
     * Full QR login flow: fetch QR -> poll scan status -> persist api-token.
     * Runs in the background; progress lands in the settings namespace (web UI)
     * or the in-memory view (headless).
     */
    runLogin(): Promise<LoginView>;
    pollOnce(timeoutMs?: number): Promise<GetUpdatesResponse>;
    private doPoll;
    /** Inbox-or-direct message fetch used by the wx_poll tool. */
    pollMessages(timeoutMs: number): Promise<{
        mode: 'inbox' | 'direct';
        messages: ProjectedMessage[];
        polled: boolean;
    }>;
    /**
     * Route one inbound batch: with autoReply enabled, user messages go to the
     * agent bridge (DSH session turns); everything else lands in the inbox.
     */
    private routeInbound;
    private startMonitorIfNeeded;
    sendText(to: string, text: string, contextToken?: string): Promise<void>;
    status(): RuntimeStatus;
}
