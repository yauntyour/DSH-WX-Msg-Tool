// Client half of @deepseek-ai/dsh-wx-msg-tool (browser bundle, plain JS).
import type { Context } from '@deepseek-ai/cordis';

/** Cordis client services this client half injects. */
export declare const inject: string[];
/** Register the WeChat settings section (slot 'settings.section', id 'wx-msg'). */
export declare function apply(ctx: Context): void;
