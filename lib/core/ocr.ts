import { MAX_ITEM_CODE_LENGTH, normalizeCode, parseQuantity } from "./codes";

/**
 * OCR سحابي اختياري (Google Cloud Vision) للصور وPDF الممسوح ضوئياً، بتلميح لغة عربية وإنجليزية.
 * يحتاج إنترنت ومفتاح API يضبطه المشرف؛ باقي التطبيق يبقى يعمل دون اتصال.
 */
export const OCR_KEY_SETTING = "ocr:key";
export const OCR_LANGUAGE_HINTS = ["ar", "en"];

export type OcrMime = "image/png" | "image/jpeg" | "image/webp" | "image/gif" | "image/bmp" | "application/pdf";

export function detectOcrMime(bytes: Uint8Array, fileName: string): OcrMime | null {
  const b = bytes;
  if (b.length > 4 && b[0] === 0x25 && b[1] === 0x50 && b[2] === 0x44 && b[3] === 0x46) return "application/pdf";
  if (b.length > 8 && b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) return "image/png";
  if (b.length > 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return "image/jpeg";
  if (b.length > 12 && b[0] === 0x52 && b[1] === 0x49 && b[8] === 0x57 && b[9] === 0x45) return "image/webp";
  if (/\.pdf$/i.test(fileName)) return "application/pdf";
  if (/\.png$/i.test(fileName)) return "image/png";
  if (/\.jpe?g$/i.test(fileName)) return "image/jpeg";
  if (/\.webp$/i.test(fileName)) return "image/webp";
  if (/\.bmp$/i.test(fileName)) return "image/bmp";
  if (/\.gif$/i.test(fileName)) return "image/gif";
  return null;
}

/** جسم الطلب: images:annotate للصور، وfiles:annotate لـPDF (أول 5 صفحات). */
export function buildVisionRequest(base64: string, mime: OcrMime): { path: "images:annotate" | "files:annotate"; body: unknown } {
  const features = [{ type: "DOCUMENT_TEXT_DETECTION" }];
  const imageContext = { languageHints: OCR_LANGUAGE_HINTS };
  if (mime === "application/pdf") {
    return { path: "files:annotate", body: { requests: [{ inputConfig: { content: base64, mimeType: mime }, features, imageContext, pages: [1, 2, 3, 4, 5] }] } };
  }
  return { path: "images:annotate", body: { requests: [{ image: { content: base64 }, features, imageContext }] } };
}

interface VisionResponse { error?: { message?: string }; fullTextAnnotation?: { text?: string }; responses?: VisionResponse[] }

export function parseVisionResponse(json: unknown): string {
  const root = json as VisionResponse;
  if (root?.error?.message) throw new Error(`خدمة OCR: ${root.error.message}`);
  const parts: string[] = [];
  for (const r of root?.responses ?? []) {
    if (r.error?.message) throw new Error(`خدمة OCR: ${r.error.message}`);
    if (r.fullTextAnnotation?.text) parts.push(r.fullTextAnnotation.text);
    for (const inner of r.responses ?? []) if (inner.fullTextAnnotation?.text) parts.push(inner.fullTextAnnotation.text);
  }
  const text = parts.join("\n").trim();
  if (!text) throw new Error("لم يُستخرج أي نص من الملف. تأكد من وضوح الصورة أو جرّب ملفاً أوضح.");
  return text;
}

export async function ocrViaVision(fetchFn: typeof fetch, apiKey: string, base64: string, mime: OcrMime): Promise<string> {
  if (!apiKey.trim()) throw new Error("مفتاح OCR غير مضبوط. يضبطه المشرف من الإعدادات.");
  const { path, body } = buildVisionRequest(base64, mime);
  let response: Response;
  try {
    response = await fetchFn(`https://vision.googleapis.com/v1/${path}?key=${encodeURIComponent(apiKey.trim())}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  } catch {
    throw new Error("تعذّر الاتصال بخدمة OCR. تحتاج هذه الميزة إلى إنترنت.");
  }
  const json = await response.json().catch(() => null);
  if (!response.ok) throw new Error(`خدمة OCR: ${(json as VisionResponse | null)?.error?.message ?? `خطأ ${response.status}`}`);
  return parseVisionResponse(json);
}

/**
 * يحوّل نص OCR (سطر لكل صف) إلى شبكة [كود، كمية]. اتجاه القراءة في الجداول العربية قد يعكس ترتيب الأعمدة،
 * لذا لا نعتمد الموضع: الكود = أطول رمز رقمي (حتى 10 خانات)، والكمية = رمز رقمي آخر (الأخير في السطر).
 */
export function ocrTextToGrid(text: string): string[][] {
  const grid: string[][] = [["كود الصنف", "الكمية"]];
  for (const raw of text.split(/\r?\n/)) {
    const tokens = raw.split(/[\s|،,;:\t]+/).map((t) => normalizeCode(t)).filter((t) => /^\d+(\.\d+)?$/.test(t));
    if (tokens.length < 2) continue;
    const codeCandidates = tokens.filter((t) => /^\d+$/.test(t) && t.length <= MAX_ITEM_CODE_LENGTH);
    if (codeCandidates.length === 0) continue;
    const code = codeCandidates.reduce((a, b) => (b.length > a.length ? b : a));
    const rest = tokens.filter((t, i) => !(t === code && i === tokens.indexOf(code)));
    const qtyToken = rest[rest.length - 1];
    if (qtyToken === undefined || parseQuantity(qtyToken) === undefined) continue;
    grid.push([code, qtyToken]);
  }
  if (grid.length === 1) throw new Error("لم أجد في النص أسطراً بصيغة «كود + كمية». جرّب صورة أوضح أو صدّر الجدول Excel/CSV.");
  return grid;
}
