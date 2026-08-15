import type { Context } from '@deepseek-ai/cordis';
import z from '@deepseek-ai/schemastery';
export declare const name = "@deepseek-ai/dsh-wx-msg-tool";
export declare const inject: string[];
export declare const SETTINGS_NS: import("@deepseek-ai/dsh-settings").SettingsNamespace;
export declare function settingsSchema(): z<Schemastery.ObjectS<{
    baseUrl: z<string, string>;
    autoPoll: z<boolean, boolean>;
    autoReply: z<boolean, boolean>;
    apiToken: z<string, string>;
    botId: z<string, string>;
    userId: z<string, string>;
    login: z<Schemastery.ObjectS<{
        command: z<string, string>;
        status: z<string, string>;
        message: z<string, string>;
        qrImage: z<string, string>;
    }>, Schemastery.ObjectT<{
        command: z<string, string>;
        status: z<string, string>;
        message: z<string, string>;
        qrImage: z<string, string>;
    }>>;
}>, Schemastery.ObjectT<{
    baseUrl: z<string, string>;
    autoPoll: z<boolean, boolean>;
    autoReply: z<boolean, boolean>;
    apiToken: z<string, string>;
    botId: z<string, string>;
    userId: z<string, string>;
    login: z<Schemastery.ObjectS<{
        command: z<string, string>;
        status: z<string, string>;
        message: z<string, string>;
        qrImage: z<string, string>;
    }>, Schemastery.ObjectT<{
        command: z<string, string>;
        status: z<string, string>;
        message: z<string, string>;
        qrImage: z<string, string>;
    }>>;
}>>;
export declare function apply(ctx: Context): void;
