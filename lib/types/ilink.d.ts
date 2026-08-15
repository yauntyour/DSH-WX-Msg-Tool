export declare const DEFAULT_BASE_URL = "https://ilinkai.weixin.qq.com";
export declare const DEFAULT_BOT_TYPE = "3";
export declare const CHANNEL_VERSION = "dsh-wx-msg-tool-1.0.0";
export declare const SESSION_EXPIRED_ERRCODE = -14;
export interface QrCodeResponse {
    qrcode: string;
    /** URL that renders the QR image. */
    qrcode_img_content: string;
}
export type QrStatus = 'wait' | 'scaned' | 'confirmed' | 'expired';
export interface QrStatusResponse {
    status?: QrStatus;
    bot_token?: string;
    ilink_bot_id?: string;
    baseurl?: string;
    ilink_user_id?: string;
}
export interface InboundItemWire {
    type?: number;
    text_item?: {
        text?: string;
    };
    voice_item?: {
        text?: string;
        playtime?: number;
        encode_type?: number;
    };
    file_item?: {
        file_name?: string;
        len?: string;
    };
    image_item?: {
        url?: string;
    };
    video_item?: {
        play_length?: number;
    };
    msg_id?: string;
}
export interface InboundMessageWire {
    message_id?: number;
    seq?: number;
    from_user_id?: string;
    to_user_id?: string;
    client_id?: string;
    group_id?: string;
    session_id?: string;
    create_time_ms?: number;
    message_type?: number;
    message_state?: number;
    context_token?: string;
    item_list?: InboundItemWire[];
}
export interface GetUpdatesResponse {
    ret?: number;
    errcode?: number;
    errmsg?: string;
    msgs?: InboundMessageWire[];
    get_updates_buf?: string;
    longpolling_timeout_ms?: number;
}
export interface SendMessageResponse {
    ret?: number;
    errmsg?: string;
}
/** X-WECHAT-UIN: random uint32 -> decimal string -> base64. */
export declare function randomWechatUin(): string;
export declare function buildHeaders(body: string, token?: string): Record<string, string>;
/** Fetch a fresh bot QR code. */
export declare function getQrCode(baseUrl: string): Promise<QrCodeResponse>;
/**
 * Long-poll the QR scan status. A client-side timeout is a normal long-poll
 * outcome and returns 'wait'.
 */
export declare function pollQrStatus(baseUrl: string, qrcode: string, timeoutMs?: number): Promise<QrStatusResponse>;
/**
 * Long-poll inbound messages. A client-side timeout returns an empty response
 * with the incoming cursor preserved (normal long-poll behavior).
 */
export declare function getUpdates(baseUrl: string, token: string, getUpdatesBuf: string, timeoutMs?: number): Promise<GetUpdatesResponse>;
/**
 * Send a text message. context_token comes from the inbound message being
 * replied to and is required for the reply to land in the right conversation.
 */
export declare function sendTextMessage(baseUrl: string, token: string, to: string, text: string, contextToken?: string): Promise<SendMessageResponse>;
export interface ProjectedItem {
    type: number;
    kind: 'text' | 'image' | 'voice' | 'file' | 'video' | 'other';
    text?: string;
    fileName?: string;
    fileSize?: string;
    playtimeMs?: number;
    url?: string;
}
export interface ProjectedMessage {
    id: number | string | null;
    from: string;
    to: string;
    groupId: string;
    sessionId: string;
    type: 1 | 2;
    state: number;
    timeMs: number | null;
    contextToken: string;
    items: ProjectedItem[];
}
export declare function projectMessage(m: InboundMessageWire): ProjectedMessage;
/** Extract plain text from a message (text + voice transcription items). */
export declare function messageText(m: ProjectedMessage): string;
export declare function isSessionExpired(resp: GetUpdatesResponse): boolean;
