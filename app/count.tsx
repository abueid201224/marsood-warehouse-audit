import { useCallback, useEffect, useMemo, useState } from "react";
import { Alert, Pressable, StyleSheet, Text, TextInput, View } from "react-native";
import { router } from "expo-router";
import { Button, Card, EmptyState, Header, Notice, Screen, SectionTitle } from "@/components/MarsoodUI";
import { ScannerInput } from "@/components/ScannerInput";
import type { CountLine, CountMode, CountTotal } from "@/lib/core/engine";
import { codeKey } from "@/lib/core/codes";
import * as DocumentPicker from "expo-document-picker";
import * as XLSX from "xlsx";
import { useEngine, usePermissions } from "@/lib/core/hooks";
import { COUNT_IMPORT_FORMATS, gridFromFile, parseCountGrid, type CountImportResult } from "@/lib/core/countImport";
import { deniedMessage } from "@/lib/core/permissions";
import { ensureStorageAccess } from "@/lib/access";
import { readBytes } from "@/lib/io/readBytes";
import { bytesToBase64 } from "@/lib/core/base64";
import { OCR_KEY_SETTING, detectOcrMime, ocrTextToGrid, ocrViaVision } from "@/lib/core/ocr";
import { asUnit, breakdown, compose, describeComposite, findRule, fromPieces, loadRules, parseScope, type PackRule, type PackScope } from "@/lib/core/packaging";
import { exportCountXlsx, saveTextFile } from "@/lib/export/files";
import { palette } from "@/lib/palette";

/** شاشة الاستلام والجرد: الكمية تُدخل «كرتون + علبة + حبة» ويحوّلها محرك التعبئة إلى حبات ووحدة رئيسية. (الفواتير والمرتجع لا تستخدمه.) */
const intOf = (text: string) => (/^\d{1,7}$/.test(text.trim()) ? Number(text.trim()) : text.trim() === "" ? 0 : NaN);

export default function CountScreen() {
  const { engine } = useEngine();
  const { allowed } = usePermissions(engine);
  const [imp, setImp] = useState<{ name: string; result: CountImportResult } | null>(null);
  const [busy, setBusy] = useState(false);
  const [ocrText, setOcrText] = useState("");
  const [mode, setMode] = useState<CountMode>("receive");
  const [rules, setRules] = useState<PackRule[]>([]);
  const [scope, setScope] = useState<PackScope | null>(null);
  const [code, setCode] = useState("");
  const [cartons, setCartons] = useState("");
  const [boxes, setBoxes] = useState("");
  const [loose, setLoose] = useState("");
  const [lines, setLines] = useState<CountLine[]>([]);
  const [totals, setTotals] = useState<CountTotal[]>([]);
  const [error, setError] = useState("");
  const [note, setNote] = useState("");

  useEffect(() => {
    if (!engine) return;
    Promise.all([engine.getSetting("pack_rules"), engine.getSetting("pack_scope")]).then(([r, s]) => {
      setRules(loadRules(r));
      setScope(parseScope(s));
    }).catch(() => undefined);
  }, [engine]);

  const reload = useCallback(() => {
    if (!engine) return;
    engine.listCountLines(mode, 30).then(setLines).catch(() => undefined);
    engine.countTotals(mode).then(setTotals).catch(() => undefined);
  }, [engine, mode]);
  useEffect(reload, [reload]);

  const rule = useMemo(() => (code ? findRule(code, rules, scope) : null), [code, rules, scope]);
  const c = intOf(cartons);
  const b = intOf(boxes);
  const l = intOf(loose);
  const valid = [c, b, l].every(Number.isFinite);
  const pieces = useMemo(() => {
    if (!valid) return 0;
    if (rule) {
      try {
        return compose({ cartons: c, boxes: b, pieces: l }, rule);
      } catch {
        return 0;
      }
    }
    return l; // لا قاعدة: الحبات فقط
  }, [valid, rule, c, b, l]);
  const mainUnit = rule?.mainUnit ?? "EH";
  const mainQty = pieces > 0 ? fromPieces(pieces, mainUnit, rule) : 0;

  function onScan(scanned: string) {
    setError("");
    setNote("");
    setCode(codeKey(scanned));
    setCartons("");
    setBoxes("");
    setLoose("");
  }

  async function add() {
    if (!engine) return;
    setError("");
    setNote("");
    if (!code) return setError("امسح كود الصنف أولاً.");
    if (!valid || pieces <= 0) return setError("أدخل كمية صحيحة.");
    if (!rule && (c > 0 || b > 0)) return setError("لا توجد قاعدة تعبئة لهذا الباركود؛ أدخل الحبات فقط أو أضف مدى من «محرك التعبئة».");
    try {
      await engine.addCountLine({ mode, itemCode: code, cartons: rule ? c : 0, boxes: rule ? b : 0, loose: l, pieces, mainUnit, mainQty, ruleName: rule?.name ?? null });
      setNote(`سُجّل ${code}: ${pieces} حبة.`);
      setCode("");
      setCartons("");
      setBoxes("");
      setLoose("");
      reload();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "تعذر التسجيل.");
    }
  }

  async function exportCsv() {
    if (!engine) return;
    try {
      const head = "الصنف,إجمالي الحبات,التفصيل,الوحدة الرئيسية,الكمية بالوحدة الرئيسية";
      const body = totals.map((t) => {
        const r = findRule(t.item_code, rules, scope);
        const unit = r?.mainUnit ?? asUnit(t.main_unit);
        return [t.item_code, t.pieces, r ? describeComposite(breakdown(t.pieces, r)) : `${t.pieces} حبة`, unit, fromPieces(t.pieces, unit, r)].join(",");
      });
      const name = await saveTextFile(engine, mode === "receive" ? "marsood-receiving" : "marsood-stocktake", `﻿${[head, ...body].join("\n")}`);
      setNote(`حُفظ الملف ${name}.`);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "تعذر الحفظ.");
    }
  }

  async function chooseImport() {
    if (!engine) return;
    if (!allowed("count-import")) return setError(deniedMessage("count-import"));
    setError("");
    setNote("");
    setBusy(true);
    try {
      await ensureStorageAccess().catch(() => undefined);
      const picked = await DocumentPicker.getDocumentAsync({ type: "*/*", copyToCacheDirectory: true, multiple: false });
      if (picked.canceled || !picked.assets?.[0]) return;
      const asset = picked.assets[0];
      if (asset.size && asset.size > 25 * 1024 * 1024) return setError("حجم الملف أكبر من 25 ميغابايت.");
      const bytes = await readBytes(asset.uri);
      const { grid, format } = gridFromFile(XLSX, bytes, asset.name);
      const result = parseCountGrid(grid, rules, scope, format);
      setImp({ name: asset.name, result });
      if (result.lines.length === 0) setError(result.errors[0]?.message ? `لا أسطر صالحة. أول خطأ: ${result.errors[0].message}` : "لا أسطر صالحة في الملف.");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "تعذر قراءة الملف.");
    } finally {
      setBusy(false);
    }
  }

  async function chooseOcr() {
    if (!engine) return;
    if (!allowed("count-import")) return setError(deniedMessage("count-import"));
    setError("");
    setNote("");
    const key = await engine.getSetting(OCR_KEY_SETTING);
    if (!key) return setError("مفتاح OCR غير مضبوط. يضبطه المشرف من الإعدادات ← قراءة النص من الصور (OCR).");
    const proceed = await new Promise<boolean>((resolve) => Alert.alert("قراءة OCR عبر الإنترنت", "سيُرسَل الملف المختار إلى خدمة OCR السحابية لاستخراج النص العربي، ثم تراجع النتيجة قبل الحفظ. هل تتابع؟", [
      { text: "إلغاء", style: "cancel", onPress: () => resolve(false) },
      { text: "متابعة", onPress: () => resolve(true) },
    ]));
    if (!proceed) return;
    setBusy(true);
    try {
      const picked = await DocumentPicker.getDocumentAsync({ type: ["image/*", "application/pdf"], copyToCacheDirectory: true, multiple: false });
      if (picked.canceled || !picked.assets?.[0]) return;
      const asset = picked.assets[0];
      if (asset.size && asset.size > 10 * 1024 * 1024) return setError("حجم الملف أكبر من 10 ميغابايت لـOCR. صغّر الصورة أو قسّم الملف.");
      const bytes = await readBytes(asset.uri);
      const mime = detectOcrMime(bytes, asset.name);
      if (!mime) return setError("صيغة غير مدعومة لـOCR. اختر صورة (PNG/JPG/WEBP) أو PDF.");
      const text = await ocrViaVision(fetch, key, bytesToBase64(bytes), mime);
      setOcrText(text);
      const result = parseCountGrid(ocrTextToGrid(text), rules, scope, "OCR");
      setImp({ name: asset.name, result });
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "تعذرت قراءة الملف بـOCR.");
    } finally {
      setBusy(false);
    }
  }

  async function confirmImport() {
    if (!engine || !imp) return;
    setBusy(true);
    try {
      const lines = imp.result.lines.map((l) => {
        const r = findRule(l.itemCode, rules, scope);
        const unit = r?.mainUnit ?? "EH";
        return { itemCode: l.itemCode, cartons: l.cartons, boxes: l.boxes, loose: l.loose, pieces: l.pieces, mainUnit: unit, mainQty: fromPieces(l.pieces, unit, r), ruleName: l.ruleName };
      });
      const n = await engine.addCountLines(mode, lines, imp.name);
      setNote(`استُورد ${n} سطر ${mode === "receive" ? "استلام" : "جرد"} من «${imp.name}».`);
      setImp(null);
      reload();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "تعذر الاستيراد.");
    } finally {
      setBusy(false);
    }
  }

  async function exportXlsx() {
    if (!engine) return;
    try {
      const rows = totals.map((t) => {
        const r = findRule(t.item_code, rules, scope);
        const unit = r?.mainUnit ?? asUnit(t.main_unit);
        return [t.item_code, t.pieces, r ? describeComposite(breakdown(t.pieces, r)) : `${t.pieces} حبة`, unit, fromPieces(t.pieces, unit, r)] as Array<string | number>;
      });
      const name = await exportCountXlsx(engine, mode === "receive" ? "marsood-receiving" : "marsood-stocktake", mode === "receive" ? "الاستلام" : "الجرد", rows);
      setNote(`حُفظ الملف ${name}.`);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "تعذر الحفظ.");
    }
  }

  function remove(line: CountLine) {
    Alert.alert("حذف السطر", `حذف ${line.item_code} (${line.pieces} حبة)؟`, [
      { text: "إلغاء", style: "cancel" },
      { text: "حذف", style: "destructive", onPress: () => { engine?.deleteCountLine(line.id).then(reload).catch((e: unknown) => setError(e instanceof Error ? e.message : "تعذر الحذف.")); } },
    ]);
  }

  return (
    <Screen>
      <Header title="الاستلام والجرد" subtitle="الكميات بالكرتون والعلبة والحبة وفق قواعد التعبئة" />
      <Button title="رجوع" icon="arrow-right" variant="outline" onPress={() => router.back()} />
      <View style={styles.chips}>
        {(["receive", "count"] as const).map((m) => (
          <Pressable key={m} accessibilityRole="button" onPress={() => setMode(m)} style={[styles.chip, mode === m && styles.chipOn]}>
            <Text style={[styles.chipText, mode === m && styles.chipTextOn]}>{m === "receive" ? "استلام" : "جرد"}</Text>
          </Pressable>
        ))}
      </View>
      {error ? <Notice tone="danger" title="تنبيه" body={error} /> : null}
      {note ? <Notice tone="success" title="تم" body={note} /> : null}

      <Card>
        <SectionTitle title="كود الصنف" hint={code ? (rule ? `${rule.name} — كرتون ${rule.cartonPieces} حبة / ${rule.boxesPerCarton} علبة` : "لا توجد قاعدة تعبئة لهذا الباركود") : "امسح الباركود"} />
        <ScannerInput onScan={onScan} placeholder="امسح كود الصنف" />
        {code ? <Text style={styles.code} selectable>{code}</Text> : null}
        <View style={styles.row}>
          <View style={styles.field}><Text style={styles.label}>كرتون</Text><TextInput value={cartons} onChangeText={setCartons} keyboardType="number-pad" editable={!!rule} style={[styles.input, !rule && styles.off]} /></View>
          <View style={styles.field}><Text style={styles.label}>علبة</Text><TextInput value={boxes} onChangeText={setBoxes} keyboardType="number-pad" editable={!!rule} style={[styles.input, !rule && styles.off]} /></View>
          <View style={styles.field}><Text style={styles.label}>حبة</Text><TextInput value={loose} onChangeText={setLoose} keyboardType="number-pad" style={styles.input} /></View>
        </View>
        {pieces > 0 ? <Text style={styles.result}>= {pieces} حبة = {mainQty} {mainUnit}</Text> : null}
        <Button title="تسجيل" icon="check" variant="success" onPress={add} disabled={!engine || !code || pieces <= 0} />
      </Card>

      <Card>
        <SectionTitle title="استيراد من ملف" hint={`الصيغ: ${COUNT_IMPORT_FORMATS}`} />
        <Text style={styles.label}>أعمدة الملف: كود الصنف + الكمية (حبات)، أو كرتون / علبة / حبة (تُحوَّل بقواعد التعبئة).</Text>
        <Button title={mode === "receive" ? "استيراد ملف استلام" : "استيراد ملف جرد"} icon="file-upload-outline" variant="outline" onPress={() => void chooseImport()} disabled={!engine || busy || !allowed("count-import")} />
        <Button title="قراءة OCR من صورة / PDF ممسوح (عربي)" icon="text-recognition" variant="outline" onPress={() => void chooseOcr()} disabled={!engine || busy || !allowed("count-import")} />
        {imp ? (
          <>
            <Notice tone={imp.result.errors.length ? "warning" : "success"} title={`معاينة «${imp.name}» (${imp.result.format})`} body={`${imp.result.lines.length} سطر صالح من ${imp.result.totalRows}${imp.result.errors.length ? ` — ${imp.result.errors.length} سطر مرفوض: ${imp.result.errors.slice(0, 3).map((e) => `سطر ${e.sourceRow}: ${e.message}`).join("؛ ")}` : ""}.`} />
            {imp.result.format === "OCR" && ocrText ? <View style={styles.ocrBox}><Text style={styles.ocrLabel}>النص المقروء (راجعه قبل التأكيد):</Text><Text style={styles.ocrText} selectable>{ocrText.slice(0, 1500)}</Text></View> : null}
            <Button title={`تأكيد استيراد ${imp.result.lines.length} سطر`} icon="check" variant="success" onPress={() => void confirmImport()} disabled={busy || imp.result.lines.length === 0} />
            <Button title="إلغاء المعاينة" icon="close" variant="outline" onPress={() => { setImp(null); setOcrText(""); }} />
          </>
        ) : null}
      </Card>

      <Card>
        <SectionTitle title="إجمالي الأصناف" hint={`${totals.length} صنف`} />
        {totals.length === 0 ? <EmptyState icon="package-variant" title="لا توجد عمليات" body="امسح صنفاً وسجّل كميته." /> : totals.map((t) => {
          const r = findRule(t.item_code, rules, scope);
          const unit = r?.mainUnit ?? asUnit(t.main_unit);
          return (
            <View key={t.item_code} style={styles.tr}>
              <Text style={[styles.td, { flex: 1.2, fontWeight: "800" }]} selectable>{t.item_code}</Text>
              <Text style={[styles.td, { flex: 2 }]}>{r ? describeComposite(breakdown(t.pieces, r)) : `${t.pieces} حبة`}</Text>
              <Text style={[styles.td, { flex: 1 }]}>{fromPieces(t.pieces, unit, r)} {unit}</Text>
            </View>
          );
        })}
        <Button title="تصدير CSV" icon="file-delimited-outline" variant="outline" onPress={exportCsv} disabled={totals.length === 0} />
        <Button title="تصدير Excel" icon="file-excel-outline" variant="outline" onPress={exportXlsx} disabled={totals.length === 0} />
      </Card>

      <Card>
        <SectionTitle title="آخر العمليات" />
        {lines.map((line) => (
          <View key={line.id} style={styles.tr}>
            <Text style={[styles.td, { flex: 1.2 }]} selectable>{line.item_code}</Text>
            <Text style={[styles.td, { flex: 2 }]}>{[line.cartons && `${line.cartons} كرتون`, line.boxes && `${line.boxes} علبة`, line.loose && `${line.loose} حبة`].filter(Boolean).join(" + ")}</Text>
            <Pressable accessibilityRole="button" onPress={() => remove(line)}><Text style={styles.del}>حذف</Text></Pressable>
          </View>
        ))}
      </Card>
    </Screen>
  );
}

const styles = StyleSheet.create({
  chips: { flexDirection: "row", gap: 8 },
  chip: { borderWidth: 1, borderColor: palette.line, borderRadius: 999, paddingHorizontal: 18, paddingVertical: 9, backgroundColor: palette.surface },
  chipOn: { backgroundColor: palette.ink, borderColor: palette.ink },
  chipText: { color: palette.inkSoft, fontWeight: "800", fontSize: 15 },
  chipTextOn: { color: palette.white },
  row: { flexDirection: "row", gap: 10 },
  field: { flex: 1 },
  label: { color: palette.muted, fontSize: 14, fontWeight: "800", textAlign: "right", marginBottom: 4 },
  input: { borderWidth: 1, borderColor: palette.line, borderRadius: 10, paddingHorizontal: 12, paddingVertical: 10, fontSize: 18, color: palette.text, textAlign: "center", backgroundColor: palette.surface },
  off: { opacity: 0.4 },
  code: { color: palette.ink, fontSize: 20, fontWeight: "900", textAlign: "right" },
  result: { color: palette.teal, fontSize: 16, fontWeight: "800", textAlign: "right" },
  tr: { flexDirection: "row", alignItems: "center", gap: 8, paddingVertical: 8, borderBottomWidth: 1, borderBottomColor: palette.line },
  td: { color: palette.text, fontSize: 15, textAlign: "right" },
  ocrBox: { borderWidth: 1, borderColor: palette.line, borderRadius: 10, padding: 10, backgroundColor: palette.surface, gap: 4 },
  ocrLabel: { color: palette.muted, fontSize: 14, fontWeight: "800", textAlign: "right", writingDirection: "rtl" },
  ocrText: { color: palette.text, fontSize: 15, textAlign: "right", writingDirection: "rtl" },
  del: { color: palette.red, fontWeight: "800", fontSize: 15 },
});
