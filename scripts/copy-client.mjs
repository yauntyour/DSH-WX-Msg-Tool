// Copies the hand-authored plain-JS client half into lib/, inlines the compiled
// QR encoder (lib/qr.js) at the bundle's placeholder, and emits the type stub.
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const src = join(root, "src", "client", "bundle.js");
const dest = join(root, "lib", "client.js");
mkdirSync(dirname(dest), { recursive: true });

const bundle = readFileSync(src, "utf-8");
const qrCode = readFileSync(join(root, "lib", "qr.js"), "utf-8")
  .replace(/^export /gm, "")
  .replace(/^export \{[^}]*\};?\s*$/m, "");
const PLACEHOLDER = "/* __QR_ENCODER__ */";
if (!bundle.includes(PLACEHOLDER)) throw new Error("bundle.js is missing the __QR_ENCODER__ placeholder");
writeFileSync(dest, bundle.replace(PLACEHOLDER, qrCode.trim()));

writeFileSync(
  join(root, "lib", "types", "client.d.ts"),
  `// Client half of @deepseek-ai/dsh-wx-msg-tool (browser bundle, plain JS).
import type { Context } from '@deepseek-ai/cordis';

/** Cordis client services this client half injects. */
export declare const inject: string[];
/** Register the WeChat settings section (slot 'settings.section', id 'wx-msg'). */
export declare function apply(ctx: Context): void;
`,
);
console.log("built client bundle -> lib/client.js (" + new Date().toISOString() + ")");
