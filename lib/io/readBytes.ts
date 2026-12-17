import * as LegacyFileSystem from "expo-file-system/legacy";
import { File } from "expo-file-system";
import { base64ToBytes } from "@/lib/core/base64";

/** يقرأ الملف بأكثر من طريقة لأن سلوك مسارات Android (content:// و file://) يختلف بين الأجهزة. */
export async function readBytes(uri: string): Promise<Uint8Array> {
  const failures: string[] = [];
  try {
    const base64 = await LegacyFileSystem.readAsStringAsync(uri, { encoding: LegacyFileSystem.EncodingType.Base64 });
    const bytes = base64ToBytes(base64);
    if (bytes.byteLength > 0) return bytes;
    failures.push("القراءة الأولى أعادت ملفاً فارغاً");
  } catch (cause) {
    failures.push(cause instanceof Error ? cause.message : String(cause));
  }
  try {
    const buffer = await new File(uri).arrayBuffer();
    if (buffer.byteLength > 0) return new Uint8Array(buffer);
    failures.push("القراءة الثانية أعادت ملفاً فارغاً");
  } catch (cause) {
    failures.push(cause instanceof Error ? cause.message : String(cause));
  }
  try {
    const response = await fetch(uri);
    const buffer = await response.arrayBuffer();
    if (buffer.byteLength > 0) return new Uint8Array(buffer);
    failures.push("القراءة الثالثة أعادت ملفاً فارغاً");
  } catch (cause) {
    failures.push(cause instanceof Error ? cause.message : String(cause));
  }
  throw new Error(`تعذرت قراءة الملف من الجهاز. (${failures.join(" | ")})`);
}
