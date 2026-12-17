import { inflateZlib } from "./inflate";

/**
 * استخراج جدول من PDF نصّي (أفضل جهد، بلا اعتماديات): يقرأ تدفقات النص (Tj/TJ) ويجمّعها صفوفاً بحسب الإحداثي الرأسي.
 * لا يدعم PDF الممسوح ضوئياً (صور) ولا الخطوط ذات الترميز المخصص؛ عندها يُرمى خطأ واضح يوجّه لتصدير Excel/CSV.
 */
const latin1 = (bytes: Uint8Array, start: number, end: number): string => {
  let s = "";
  const stop = Math.min(end, bytes.length);
  for (let i = start; i < stop; i += 8192) s += String.fromCharCode.apply(null, Array.from(bytes.subarray(i, Math.min(stop, i + 8192))));
  return s;
};

function streams(bytes: Uint8Array): string[] {
  const text = latin1(bytes, 0, bytes.length);
  const out: string[] = [];
  let from = 0;
  for (;;) {
    const s = text.indexOf("stream", from);
    if (s < 0) break;
    if (text.slice(s - 3, s) === "end") { from = s + 6; continue; }
    let start = s + 6;
    if (text[start] === "\r") start++;
    if (text[start] === "\n") start++;
    const e = text.indexOf("endstream", start);
    if (e < 0) break;
    const dictStart = text.lastIndexOf("obj", s);
    const dict = text.slice(Math.max(0, dictStart), s);
    const raw = bytes.subarray(start, e);
    from = e + 9;
    if (/\/Subtype\s*\/(Image|Form)|\/XRef|\/ObjStm|\/FontFile/.test(dict)) continue;
    try {
      out.push(/FlateDecode/.test(dict) ? latin1(inflateZlib(raw), 0, Number.MAX_SAFE_INTEGER) : latin1(raw, 0, raw.length));
    } catch {
      /* تدفق غير مدعوم: يُتجاوز */
    }
  }
  return out;
}

function unescapeLiteral(src: string): string {
  return src.replace(/\\([nrtbf()\\]|[0-7]{1,3}|\r?\n)/g, (_m, c: string) => {
    if (c === "n") return "\n";
    if (c === "r") return "\r";
    if (c === "t") return "\t";
    if (c === "b") return "\b";
    if (c === "f") return "\f";
    if (/^[0-7]/.test(c)) return String.fromCharCode(parseInt(c, 8) & 255);
    if (c === "(" || c === ")" || c === "\\") return c;
    return "";
  });
}

function hexString(hex: string): string {
  const h = hex.replace(/[^0-9a-fA-F]/g, "");
  const padded = h.length % 2 ? `${h}0` : h;
  let s = "";
  for (let i = 0; i < padded.length; i += 2) s += String.fromCharCode(parseInt(padded.slice(i, i + 2), 16));
  if (s.startsWith("\xfe\xff")) {
    let u = "";
    for (let i = 2; i + 1 < s.length; i += 2) u += String.fromCharCode((s.charCodeAt(i) << 8) | s.charCodeAt(i + 1));
    return u;
  }
  return s;
}

/** يقرأ سلسلة نصية (حرفية أو سداسية) تبدأ عند index وتعيدها مع موضع النهاية. */
function readString(src: string, i: number): { value: string; end: number } | null {
  if (src[i] === "(") {
    let depth = 1, j = i + 1;
    while (j < src.length && depth > 0) {
      if (src[j] === "\\") j += 2;
      else { if (src[j] === "(") depth++; else if (src[j] === ")") depth--; j++; }
    }
    return { value: unescapeLiteral(src.slice(i + 1, j - 1)), end: j };
  }
  if (src[i] === "<" && src[i + 1] !== "<") {
    const j = src.indexOf(">", i);
    return j < 0 ? null : { value: hexString(src.slice(i + 1, j)), end: j + 1 };
  }
  return null;
}

export function pdfToGrid(bytes: Uint8Array): string[][] {
  if (latin1(bytes, 0, 5) !== "%PDF-") throw new Error("الملف ليس PDF صالحاً.");
  const rows: Array<{ y: number; cells: string[] }> = [];
  let sawContent = false;
  for (const content of streams(bytes)) {
    if (!/\bBT\b/.test(content)) continue;
    sawContent = true;
    let y = 0;
    const push = (cell: string) => {
      const t = cell.replace(/\s+/g, " ").trim();
      if (!t) return;
      const last = rows[rows.length - 1];
      if (last && last.y === y) last.cells.push(t);
      else rows.push({ y, cells: [t] });
    };
    const num = /(-?\d*\.?\d+)/g;
    let i = 0;
    let pending: string[] = [];
    while (i < content.length) {
      const c = content[i];
      if (c === "(" || (c === "<" && content[i + 1] !== "<")) {
        const s = readString(content, i);
        if (s) { pending.push(s.value); i = s.end; continue; }
      }
      if (c === "[") {
        // مصفوفة TJ: نجمع كل السلاسل داخلها كخلية واحدة
        let j = i + 1, joined = "";
        while (j < content.length && content[j] !== "]") {
          const s = readString(content, j);
          if (s) { joined += s.value; j = s.end; } else j++;
        }
        pending.push(joined);
        i = j + 1;
        continue;
      }
      if (/[A-Za-z'"*]/.test(c)) {
        let j = i;
        while (j < content.length && /[A-Za-z0-9'"*]/.test(content[j])) j++;
        const op = content.slice(i, j);
        if (op === "Tj" || op === "TJ" || op === "'" || op === '"') { push(pending.join("")); pending = []; }
        else if (op === "Td" || op === "TD" || op === "Tm" || op === "T*") {
          // آخر رقمين/ستة أرقام قبل المعامل: نأخذ ty
          const before = content.slice(Math.max(0, i - 80), i);
          const nums = (before.match(num) ?? []).map(Number);
          if (op === "Tm" && nums.length >= 6) y = nums[nums.length - 1];
          else if ((op === "Td" || op === "TD") && nums.length >= 2) y += nums[nums.length - 1];
          else if (op === "T*") y -= 1;
          pending = [];
        } else if (op === "BT") { y = 0; pending = []; }
        i = j;
        continue;
      }
      i++;
    }
  }
  if (!sawContent) throw new Error("لا يحتوي PDF على نص قابل للاستخراج (قد يكون مصوّراً ضوئياً). صدّر الملف من المصدر بصيغة Excel أو CSV.");
  const grid = rows.map((r) => r.cells).filter((cells) => cells.length > 0);
  const useful = grid.flat().filter((t) => /[A-Za-z0-9\u0600-\u06FF]/.test(t)).length;
  if (useful < 2) throw new Error("نص PDF يستخدم ترميز خطوط لا يمكن قراءته. صدّر الملف من المصدر بصيغة Excel أو CSV.");
  return grid;
}
