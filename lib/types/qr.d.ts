/**
 * Minimal QR encoder (byte mode, EC level M, versions 1-10, mask 0-7 with
 * penalty selection). Pure functions — runs in the browser client bundle
 * (inlined by scripts/copy-client.mjs) and in node tests. Verified in tests
 * by decoding the produced matrix with jsQR.
 *
 * The iLink login QR encodes the URL of Tencent's liteapp QR page
 * (qrcode_img_content) — that page renders its own QR from location.href,
 * so a canvas drawn from this URL is exactly what WeChat scans.
 */
export interface QrMatrix {
    size: number;
    cells: Uint8Array;
}
export declare function qrMatrix(text: string, maskOverride?: number): QrMatrix;
