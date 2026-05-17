import { useState, useRef } from "react";
import { useListMembers } from "@workspace/api-client-react";
import { useToast } from "@/hooks/use-toast";
import { format } from "date-fns";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import {
  Upload, ChevronRight, ChevronLeft, CheckCircle2, FileSpreadsheet,
  Users, Zap, Download, Save, RefreshCw, Plus, Trash2, Sparkles, Lock,
} from "lucide-react";

// ─── Types ────────────────────────────────────────────────────────────────────

interface RawRow { [key: string]: any }

interface ColMap {
  date: string; narration: string; debit: string; credit: string;
  balance: string; amount: string; type: string;
}

interface MappedRow {
  rowIndex: number; date: string; narration: string;
  debitAmount: number; creditAmount: number; balance: number; raw: RawRow;
}

interface MemberRow {
  id?: number; name: string; flatNo: string; wing: string; phone?: string; email?: string;
}

interface MatchedRow extends MappedRow {
  matchedMember: MemberRow | null; paymentMode: string; bankRef: string; confidence: number;
}

interface EntryRow {
  enabled: boolean; date: string; voucherNo: string;
  entryType: string; accountName: string;
  debitAccount: string; creditAccount: string;
  narration: string; amount: number; sourceNarration: string;
  mappingId?: number;
}

interface CustomColumn { name: string; value: string; }

// ─── Helpers ──────────────────────────────────────────────────────────────────

function detectPaymentMode(narration: string): string {
  const l = narration.toLowerCase();
  if (l.includes("neft")) return "NEFT";
  if (l.includes("imps")) return "IMPS";
  if (l.includes("upi") || l.includes("gpay") || l.includes("phonepe") || l.includes("paytm") || l.includes("googlepay")) return "UPI";
  if (l.includes("rtgs")) return "RTGS";
  if (l.includes("cheque") || l.includes("chq")) return "Cheque";
  if (l.includes("cash")) return "Cash";
  return "Online";
}

function extractBankRef(narration: string): string {
  const m = narration.match(/[A-Z0-9]{12,22}/);
  return m ? m[0] : "";
}

function normalizeDate(val: any): string {
  if (!val) return "";
  if (val instanceof Date) return format(val, "yyyy-MM-dd");
  const s = String(val).trim();
  const dmy = s.match(/^(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{2,4})$/);
  if (dmy) {
    const y = dmy[3].length === 2 ? "20" + dmy[3] : dmy[3];
    return `${y}-${dmy[2].padStart(2, "0")}-${dmy[1].padStart(2, "0")}`;
  }
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;
  try { const d = new Date(s); if (!isNaN(d.getTime())) return format(d, "yyyy-MM-dd"); } catch { /* */ }
  return s;
}

function matchMember(narration: string, members: MemberRow[]): { member: MemberRow | null; confidence: number } {
  const lower = narration.toLowerCase();
  let best: MemberRow | null = null;
  let bestScore = 0;
  for (const m of members) {
    let score = 0;
    if (m.flatNo) {
      const flat = m.flatNo.toLowerCase().replace(/[-/\s]/g, "");
      const nar = lower.replace(/[-/\s]/g, "");
      if (nar.includes(flat) && flat.length >= 2) score += 60;
    }
    if (m.wing?.trim()) {
      const wingRe = new RegExp(`\\b${m.wing.trim()}[-/]?\\d`, "i");
      if (wingRe.test(narration)) score += 10;
    }
    const nameParts = m.name.toLowerCase().split(/\s+/).filter(p => p.length > 2);
    for (const part of nameParts) { if (lower.includes(part)) score += 15; }
    if (score > bestScore) { bestScore = score; best = m; }
  }
  return { member: best, confidence: Math.min(bestScore, 100) };
}

function safeNum(val: any): number {
  if (val === null || val === undefined || val === "") return 0;
  return parseFloat(String(val).replace(/,/g, "")) || 0;
}

function fmtCurrency(n: number) {
  return new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: 0 }).format(n);
}

function confidenceBadge(score: number) {
  if (score >= 60) return <Badge className="bg-green-100 text-green-800 border-green-200 text-xs">High</Badge>;
  if (score >= 20) return <Badge className="bg-yellow-100 text-yellow-800 border-yellow-200 text-xs">Medium</Badge>;
  return <Badge variant="outline" className="text-xs text-muted-foreground">Low</Badge>;
}

function entryTypeBadge(type: string) {
  if (type === "receipt") return <Badge className="bg-green-100 text-green-800 border-green-200 text-xs">Receipt</Badge>;
  if (type === "payment") return <Badge className="bg-orange-100 text-orange-800 border-orange-200 text-xs">Payment</Badge>;
  return <Badge className="bg-blue-100 text-blue-800 border-blue-200 text-xs">JV</Badge>;
}

// ─── Step indicator ───────────────────────────────────────────────────────────

const STEPS = [
  { label: "Upload Statement" }, { label: "Map Columns" }, { label: "Member Master" },
  { label: "Match Members" }, { label: "Entry Prediction" }, { label: "Preview & Export" },
];

function StepBar({ current }: { current: number }) {
  return (
    <div className="flex items-center justify-between relative mb-8">
      <div className="absolute left-0 right-0 top-4 h-0.5 bg-border mx-6" />
      {STEPS.map((s, i) => {
        const n = i + 1; const done = n < current; const active = n === current;
        return (
          <div key={i} className="flex flex-col items-center gap-1.5 relative z-10">
            <div className={`w-8 h-8 rounded-full flex items-center justify-center text-sm font-bold transition-all
              ${done ? "bg-primary text-primary-foreground" : active ? "bg-primary text-primary-foreground ring-4 ring-primary/20" : "bg-muted text-muted-foreground border border-border"}`}>
              {done ? <CheckCircle2 className="w-4 h-4" /> : n}
            </div>
            <span className={`text-[10px] font-medium text-center max-w-[64px] leading-tight ${active ? "text-primary" : "text-muted-foreground"}`}>{s.label}</span>
          </div>
        );
      })}
    </div>
  );
}

function DropZone({ accept, label, hint, onFile, file }: { accept: string; label: string; hint: string; onFile: (f: File) => void; file?: File | null }) {
  const ref = useRef<HTMLInputElement>(null);
  return (
    <div onClick={() => ref.current?.click()} onDragOver={e => e.preventDefault()}
      onDrop={e => { e.preventDefault(); const f = e.dataTransfer.files[0]; if (f) onFile(f); }}
      className="border-2 border-dashed border-border/60 rounded-xl p-10 flex flex-col items-center gap-3 cursor-pointer hover:border-primary/50 hover:bg-primary/[0.02] transition-all">
      <Upload className="w-8 h-8 text-muted-foreground" />
      {file ? (<><p className="font-semibold text-foreground">{file.name}</p><p className="text-sm text-muted-foreground">Click to replace</p></>) :
        (<><p className="font-semibold text-foreground">{label}</p><p className="text-sm text-muted-foreground">{hint}</p></>)}
      <input ref={ref} type="file" accept={accept} className="hidden" onChange={e => { const f = e.target.files?.[0]; if (f) onFile(f); }} />
    </div>
  );
}

function ColSelect({ label, value, headers, onChange, optional }: { label: string; value: string; headers: string[]; onChange: (v: string) => void; optional?: boolean }) {
  return (
    <div className="flex flex-col gap-1">
      <label className="text-xs font-semibold text-muted-foreground uppercase tracking-wide">
        {label}{optional && <span className="ml-1 font-normal">(optional)</span>}
      </label>
      <select value={value} onChange={e => onChange(e.target.value)}
        className="h-9 rounded-md border border-input bg-background px-3 py-1 text-sm focus:outline-none focus:ring-2 focus:ring-ring">
        <option value="">— not mapped —</option>
        {headers.map(h => <option key={h} value={h}>{h}</option>)}
      </select>
    </div>
  );
}

const CUSTOM_COL_VALUES = [
  { value: "", label: "Static text…" },
  { value: "{memberName}", label: "Member Name" },
  { value: "{flatNo}", label: "Flat No" },
  { value: "{wing}", label: "Wing" },
  { value: "{paymentMode}", label: "Payment Mode" },
  { value: "{bankRef}", label: "Bank Ref" },
  { value: "{narration}", label: "Narration" },
  { value: "{date}", label: "Date" },
];

// ─── Main Wizard ──────────────────────────────────────────────────────────────

export default function ImportWorkflow() {
  const { toast } = useToast();
  const { data: dbMembers } = useListMembers();
  const [step, setStep] = useState(1);
  const [loading, setLoading] = useState(false);
  const [parseProgress, setParseProgress] = useState("");

  // Step 1
  const [statementFile, setStatementFile] = useState<File | null>(null);
  const [rawRows, setRawRows] = useState<RawRow[]>([]);
  const [rawHeaders, setRawHeaders] = useState<string[]>([]);
  const [aiParsed, setAiParsed] = useState(false);

  // Step 2
  const [colMap, setColMap] = useState<ColMap>({ date: "", narration: "", debit: "", credit: "", balance: "", amount: "", type: "" });
  const [mappedRows, setMappedRows] = useState<MappedRow[]>([]);
  const [customColumns, setCustomColumns] = useState<CustomColumn[]>([]);

  // Step 3
  const [memberSource, setMemberSource] = useState<"db" | "upload">("db");
  const [memberFile, setMemberFile] = useState<File | null>(null);
  const [memberHeaders, setMemberHeaders] = useState<string[]>([]);
  const [memberRawRows, setMemberRawRows] = useState<RawRow[]>([]);
  const [memberColMap, setMemberColMap] = useState({ name: "", flatNo: "", wing: "", phone: "" });
  const [members, setMembers] = useState<MemberRow[]>([]);

  // Step 4
  const [matchedRows, setMatchedRows] = useState<MatchedRow[]>([]);

  // Step 5
  const [entryRows, setEntryRows] = useState<EntryRow[]>([]);

  // ── Step 1 ───────────────────────────────────────────────────────────────────

  async function parseStatement() {
    if (!statementFile) return;
    setLoading(true);
    const isImage = statementFile.type.startsWith("image/") || /\.(jpg|jpeg|png|webp|gif)$/i.test(statementFile.name);
    setParseProgress(isImage ? "Analyzing image with AI…" : "Parsing file…");
    try {
      const fd = new FormData();
      fd.append("file", statementFile);
      const endpoint = isImage ? "/api/import/parse-image" : "/api/import/parse-statement";
      const r = await fetch(endpoint, { method: "POST", body: fd, credentials: "include" });
      if (!r.ok) throw new Error((await r.json()).error || "Parse failed");
      const data = await r.json();
      setRawRows(data.rows); setRawHeaders(data.headers);
      setAiParsed(data.source === "ai");
      const dm = data.detectedMapping ?? {};
      setColMap({ date: dm.date || "", narration: dm.narration || "", debit: dm.debit || "", credit: dm.credit || "", balance: dm.balance || "", amount: dm.amount || "", type: dm.type || "" });
      toast({ title: `Parsed ${data.rows.length} rows from ${statementFile.name}` });
      setStep(2);
    } catch (e: any) {
      toast({ title: "Parse failed", description: e.message, variant: "destructive" });
    } finally { setLoading(false); setParseProgress(""); }
  }

  // ── Step 2 ───────────────────────────────────────────────────────────────────

  function applyMapping() {
    const rows: MappedRow[] = rawRows.map((row, i) => {
      let debit = safeNum(row[colMap.debit]), credit = safeNum(row[colMap.credit]);
      if (!debit && !credit && colMap.amount) {
        const amt = safeNum(row[colMap.amount]);
        const t = colMap.type ? String(row[colMap.type] ?? "").toLowerCase() : "";
        if (t.includes("dr") || t.includes("withdrawal")) debit = amt; else credit = amt;
      }
      return {
        rowIndex: i + 1, date: normalizeDate(row[colMap.date]),
        narration: String(row[colMap.narration] ?? "").trim(),
        debitAmount: debit, creditAmount: credit, balance: safeNum(row[colMap.balance]), raw: row,
      };
    }).filter(r => r.narration && (r.debitAmount || r.creditAmount));
    setMappedRows(rows);
    setStep(3);
  }

  // ── Step 3 ───────────────────────────────────────────────────────────────────

  async function parseMemberMaster() {
    if (!memberFile) return;
    setLoading(true);
    try {
      const fd = new FormData(); fd.append("file", memberFile);
      const r = await fetch("/api/import/parse-member-master", { method: "POST", body: fd, credentials: "include" });
      if (!r.ok) throw new Error((await r.json()).error);
      const data = await r.json();
      setMemberHeaders(data.headers); setMemberRawRows(data.rows);
      const dm = data.detectedMapping;
      setMemberColMap({ name: dm.name || "", flatNo: dm.flatNo || "", wing: dm.wing || "", phone: dm.phone || "" });
      toast({ title: `Parsed ${data.rows.length} members` });
    } catch (e: any) {
      toast({ title: "Parse failed", description: e.message, variant: "destructive" });
    } finally { setLoading(false); }
  }

  function applyMemberMapping() {
    let resolved: MemberRow[] = [];
    if (memberSource === "db") {
      resolved = (dbMembers ?? []).map(m => ({ id: m.id, name: m.name, flatNo: m.flatNo ?? "", wing: "", phone: m.phone ?? undefined }));
    } else {
      resolved = memberRawRows.map(row => ({
        name: String(row[memberColMap.name] ?? "").trim(),
        flatNo: String(row[memberColMap.flatNo] ?? "").trim(),
        wing: String(row[memberColMap.wing] ?? "").trim(),
        phone: memberColMap.phone ? String(row[memberColMap.phone] ?? "").trim() : undefined,
      })).filter(m => m.name || m.flatNo);
    }
    setMembers(resolved);
    const matched: MatchedRow[] = mappedRows.map(row => {
      const { member, confidence } = matchMember(row.narration, resolved);
      return { ...row, matchedMember: member, paymentMode: detectPaymentMode(row.narration), bankRef: extractBankRef(row.narration), confidence };
    });
    setMatchedRows(matched);
    setStep(4);
  }

  // ── Step 5 ───────────────────────────────────────────────────────────────────

  async function runEntryPrediction() {
    setLoading(true);
    try {
      const payload = { rows: matchedRows.map(r => ({ date: r.date, narration: r.narration, debitAmount: r.debitAmount, creditAmount: r.creditAmount })) };
      const resp = await fetch("/api/import/predict-entries", {
        method: "POST", credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      if (!resp.ok) throw new Error("Prediction failed");
      const preds: EntryRow[] = await resp.json();
      setEntryRows(preds);
      setStep(5);
    } catch (e: any) {
      toast({ title: "Prediction failed", description: e.message, variant: "destructive" });
    } finally { setLoading(false); }
  }

  // ── Step 6 ───────────────────────────────────────────────────────────────────

  async function downloadExcel() {
    setLoading(true);
    try {
      const payload = {
        rows: matchedRows.map(r => ({
          date: r.date, narration: r.narration, debitAmount: r.debitAmount, creditAmount: r.creditAmount,
          memberName: r.matchedMember?.name ?? "", flatNo: r.matchedMember?.flatNo ?? "",
          wing: r.matchedMember?.wing ?? "", paymentMode: r.paymentMode, bankRef: r.bankRef,
        })),
        entryRows: entryRows.filter(e => e.enabled),
        customColumns,
      };
      const resp = await fetch("/api/import/generate-excel", {
        method: "POST", credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      if (!resp.ok) throw new Error("Export failed");
      const blob = await resp.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url; a.download = `esociety_import_${format(new Date(), "yyyy-MM-dd")}.xlsx`;
      a.click(); URL.revokeObjectURL(url);
      toast({ title: `Downloaded Excel with ${matchedRows.length} transactions and ${entryRows.filter(e => e.enabled).length} entries` });
    } catch (e: any) {
      toast({ title: "Export failed", description: e.message, variant: "destructive" });
    } finally { setLoading(false); }
  }

  async function saveEntriesToDB() {
    const enabled = entryRows.filter(e => e.enabled);
    if (!enabled.length) { toast({ title: "No entries to save" }); return; }
    setLoading(true);
    try {
      const resp = await fetch("/api/journal-vouchers/bulk", {
        method: "POST", credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ vouchers: enabled.map(e => ({ date: e.date, voucherNo: e.voucherNo, debitAccount: e.debitAccount, creditAccount: e.creditAccount, narration: e.narration, amount: e.amount, sourceNarration: e.sourceNarration })) }),
      });
      if (!resp.ok) throw new Error("Save failed");
      toast({ title: `Saved ${enabled.length} entries to the database` });
    } catch (e: any) {
      toast({ title: "Save failed", description: e.message, variant: "destructive" });
    } finally { setLoading(false); }
  }

  // ─── Stats ────────────────────────────────────────────────────────────────────

  const creditTotal = matchedRows.reduce((s, r) => s + r.creditAmount, 0);
  const debitTotal = matchedRows.reduce((s, r) => s + r.debitAmount, 0);
  const receipts = entryRows.filter(e => e.enabled && e.entryType === "receipt");
  const payments = entryRows.filter(e => e.enabled && e.entryType === "payment");
  const jvs = entryRows.filter(e => e.enabled && e.entryType === "jv");

  // ─── Render ────────────────────────────────────────────────────────────────────

  return (
    <div className="space-y-6 animate-in fade-in slide-in-from-bottom-4 duration-500">
      <div>
        <h1 className="text-3xl font-serif font-bold text-foreground">Import Workflow</h1>
        <p className="text-muted-foreground mt-1">Convert bank statements to e-Society Manager import format.</p>
      </div>

      <Card className="shadow-sm border-border/60">
        <CardContent className="p-6">
          <StepBar current={step} />

          {/* ── Step 1: Upload ── */}
          {step === 1 && (
            <div className="space-y-5">
              <div>
                <h2 className="text-lg font-semibold mb-0.5">Upload Bank Statement</h2>
                <p className="text-sm text-muted-foreground">Excel, PDF, or a photo/screenshot of your bank statement.</p>
              </div>
              <DropZone
                accept=".xlsx,.xls,.csv,.pdf,.jpg,.jpeg,.png,.webp"
                label="Drag & drop your bank statement here"
                hint="Excel (.xlsx/.xls), PDF, or Image (.jpg, .png)"
                onFile={setStatementFile} file={statementFile}
              />
              {statementFile && (
                <div className="flex items-center gap-2 text-sm text-muted-foreground">
                  {statementFile.type.startsWith("image/") ? (
                    <><Sparkles className="w-4 h-4 text-purple-500" /><span>Image detected — will be parsed using <strong>AI Vision</strong></span></>
                  ) : statementFile.name.toLowerCase().endsWith(".pdf") ? (
                    <><FileSpreadsheet className="w-4 h-4 text-orange-500" /><span>PDF detected — text will be extracted and parsed</span></>
                  ) : (
                    <><FileSpreadsheet className="w-4 h-4 text-green-600" /><span>Excel/CSV — will be parsed directly</span></>
                  )}
                </div>
              )}
              {rawRows.length > 0 && (
                <div className="rounded-lg border border-border/60 overflow-auto max-h-52">
                  <Table>
                    <TableHeader><TableRow className="bg-muted/20">
                      {rawHeaders.slice(0, 6).map(h => <TableHead key={h} className="text-xs">{h}</TableHead>)}
                    </TableRow></TableHeader>
                    <TableBody>
                      {rawRows.slice(0, 6).map((row, i) => (
                        <TableRow key={i}>{rawHeaders.slice(0, 6).map(h => <TableCell key={h} className="text-xs py-2">{String(row[h] ?? "")}</TableCell>)}</TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </div>
              )}
              <div className="flex justify-end">
                <Button onClick={parseStatement} disabled={!statementFile || loading} className="gap-2">
                  {loading ? <><RefreshCw className="w-4 h-4 animate-spin" />{parseProgress || "Parsing…"}</> : <><FileSpreadsheet className="w-4 h-4" />Parse Statement</>}
                </Button>
              </div>
            </div>
          )}

          {/* ── Step 2: Map Columns ── */}
          {step === 2 && (
            <div className="space-y-5">
              <div className="flex items-start gap-2">
                <div>
                  <h2 className="text-lg font-semibold mb-0.5">Map Columns</h2>
                  <p className="text-sm text-muted-foreground">Review auto-detected mappings. All source columns from your file are selectable.</p>
                </div>
                {aiParsed && <Badge className="ml-auto bg-purple-100 text-purple-800 border-purple-200 gap-1 shrink-0"><Sparkles className="w-3 h-3" /> AI Parsed</Badge>}
              </div>
              <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-4">
                <ColSelect label="Date" value={colMap.date} headers={rawHeaders} onChange={v => setColMap(m => ({ ...m, date: v }))} />
                <ColSelect label="Narration / Particulars" value={colMap.narration} headers={rawHeaders} onChange={v => setColMap(m => ({ ...m, narration: v }))} />
                <ColSelect label="Debit Amount" value={colMap.debit} headers={rawHeaders} onChange={v => setColMap(m => ({ ...m, debit: v }))} optional />
                <ColSelect label="Credit Amount" value={colMap.credit} headers={rawHeaders} onChange={v => setColMap(m => ({ ...m, credit: v }))} optional />
                <ColSelect label="Single Amount Column" value={colMap.amount} headers={rawHeaders} onChange={v => setColMap(m => ({ ...m, amount: v }))} optional />
                <ColSelect label="Dr/Cr Type Column" value={colMap.type} headers={rawHeaders} onChange={v => setColMap(m => ({ ...m, type: v }))} optional />
                <ColSelect label="Balance" value={colMap.balance} headers={rawHeaders} onChange={v => setColMap(m => ({ ...m, balance: v }))} optional />
              </div>

              {/* Custom output columns */}
              <div className="border-t border-border/40 pt-4">
                <div className="flex items-center justify-between mb-3">
                  <div>
                    <p className="text-sm font-semibold">Custom Output Columns</p>
                    <p className="text-xs text-muted-foreground">Add extra columns to the exported Excel (e.g. Society Name, Bank Name).</p>
                  </div>
                  <Button variant="outline" size="sm" onClick={() => setCustomColumns(c => [...c, { name: "", value: "" }])} className="gap-1.5">
                    <Plus className="w-3.5 h-3.5" /> Add Column
                  </Button>
                </div>
                {customColumns.length === 0 ? (
                  <p className="text-xs text-muted-foreground italic">No custom columns added. Click "Add Column" to add extras.</p>
                ) : (
                  <div className="space-y-2">
                    {customColumns.map((col, i) => (
                      <div key={i} className="flex gap-2 items-center">
                        <Input value={col.name} onChange={e => setCustomColumns(c => c.map((cc, j) => j === i ? { ...cc, name: e.target.value } : cc))}
                          placeholder="Column header name" className="h-8 text-sm flex-1" />
                        <select value={col.value} onChange={e => setCustomColumns(c => c.map((cc, j) => j === i ? { ...cc, value: e.target.value } : cc))}
                          className="h-8 rounded-md border border-input bg-background px-2 text-sm flex-1 focus:outline-none focus:ring-2 focus:ring-ring">
                          {CUSTOM_COL_VALUES.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
                        </select>
                        {col.value === "" && (
                          <Input value={col.value} onChange={e => setCustomColumns(c => c.map((cc, j) => j === i ? { ...cc, value: e.target.value } : cc))}
                            placeholder="Static value" className="h-8 text-sm flex-1" />
                        )}
                        <Button variant="ghost" size="icon" className="h-8 w-8 text-muted-foreground hover:text-destructive"
                          onClick={() => setCustomColumns(c => c.filter((_, j) => j !== i))}><Trash2 className="w-4 h-4" /></Button>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Preview */}
              <div className="rounded-lg border border-border/60 overflow-auto max-h-44">
                <Table>
                  <TableHeader><TableRow className="bg-muted/20">
                    <TableHead className="text-xs">Date</TableHead><TableHead className="text-xs">Narration</TableHead>
                    <TableHead className="text-xs text-right">Debit</TableHead><TableHead className="text-xs text-right">Credit</TableHead>
                  </TableRow></TableHeader>
                  <TableBody>
                    {rawRows.slice(0, 6).map((row, i) => {
                      let dr = safeNum(row[colMap.debit]), cr = safeNum(row[colMap.credit]);
                      if (!dr && !cr && colMap.amount) { const amt = safeNum(row[colMap.amount]); const t = String(row[colMap.type] ?? "").toLowerCase(); if (t.includes("dr")) dr = amt; else cr = amt; }
                      return (
                        <TableRow key={i}>
                          <TableCell className="text-xs py-2">{normalizeDate(row[colMap.date])}</TableCell>
                          <TableCell className="text-xs py-2 max-w-xs truncate">{String(row[colMap.narration] ?? "")}</TableCell>
                          <TableCell className="text-xs py-2 text-right text-destructive">{dr ? fmtCurrency(dr) : "—"}</TableCell>
                          <TableCell className="text-xs py-2 text-right text-green-700">{cr ? fmtCurrency(cr) : "—"}</TableCell>
                        </TableRow>
                      );
                    })}
                  </TableBody>
                </Table>
              </div>
              <div className="flex justify-between">
                <Button variant="outline" onClick={() => setStep(1)}><ChevronLeft className="w-4 h-4 mr-1" />Back</Button>
                <Button onClick={applyMapping} disabled={!colMap.date || !colMap.narration}>Continue<ChevronRight className="w-4 h-4 ml-1" /></Button>
              </div>
            </div>
          )}

          {/* ── Step 3: Member Master ── */}
          {step === 3 && (
            <div className="space-y-5">
              <div>
                <h2 className="text-lg font-semibold mb-0.5">Member Master</h2>
                <p className="text-sm text-muted-foreground">Provide the member list to auto-match names and flat numbers.</p>
              </div>
              <div className="flex gap-3">
                <Button size="sm" variant={memberSource === "db" ? "default" : "outline"} onClick={() => setMemberSource("db")}>
                  <Users className="w-4 h-4 mr-2" />Use Database Members ({dbMembers?.length ?? 0})
                </Button>
                <Button size="sm" variant={memberSource === "upload" ? "default" : "outline"} onClick={() => setMemberSource("upload")}>
                  <Upload className="w-4 h-4 mr-2" />Upload Member Master Excel
                </Button>
              </div>
              {memberSource === "upload" && (
                <div className="space-y-3">
                  <DropZone accept=".xlsx,.xls" label="Drag & drop member master Excel" hint=".xlsx or .xls" onFile={f => { setMemberFile(f); setMemberRawRows([]); }} file={memberFile} />
                  {memberFile && memberRawRows.length === 0 && (
                    <Button onClick={parseMemberMaster} disabled={loading} variant="outline" className="gap-2">
                      {loading ? <RefreshCw className="w-4 h-4 animate-spin" /> : <FileSpreadsheet className="w-4 h-4" />}Parse File
                    </Button>
                  )}
                  {memberRawRows.length > 0 && (
                    <div className="space-y-2">
                      <p className="text-sm text-green-700 font-medium">✓ {memberRawRows.length} rows found. Map columns:</p>
                      <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
                        <ColSelect label="Member Name" value={memberColMap.name} headers={memberHeaders} onChange={v => setMemberColMap(m => ({ ...m, name: v }))} />
                        <ColSelect label="Flat No" value={memberColMap.flatNo} headers={memberHeaders} onChange={v => setMemberColMap(m => ({ ...m, flatNo: v }))} />
                        <ColSelect label="Wing" value={memberColMap.wing} headers={memberHeaders} onChange={v => setMemberColMap(m => ({ ...m, wing: v }))} optional />
                        <ColSelect label="Phone" value={memberColMap.phone} headers={memberHeaders} onChange={v => setMemberColMap(m => ({ ...m, phone: v }))} optional />
                      </div>
                    </div>
                  )}
                </div>
              )}
              {memberSource === "db" && (
                <div className="rounded-lg border border-border/60 overflow-auto max-h-52">
                  <Table>
                    <TableHeader><TableRow className="bg-muted/20">
                      <TableHead className="text-xs">Flat No</TableHead><TableHead className="text-xs">Name</TableHead><TableHead className="text-xs">Phone</TableHead>
                    </TableRow></TableHeader>
                    <TableBody>
                      {(dbMembers ?? []).map(m => (
                        <TableRow key={m.id}><TableCell className="text-xs py-2 font-mono">{m.flatNo}</TableCell><TableCell className="text-xs py-2">{m.name}</TableCell><TableCell className="text-xs py-2 text-muted-foreground">{m.phone ?? "—"}</TableCell></TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </div>
              )}
              <div className="flex justify-between">
                <Button variant="outline" onClick={() => setStep(2)}><ChevronLeft className="w-4 h-4 mr-1" />Back</Button>
                <Button onClick={applyMemberMapping} disabled={memberSource === "upload" && memberRawRows.length === 0}>
                  Auto-Match Members<ChevronRight className="w-4 h-4 ml-1" />
                </Button>
              </div>
            </div>
          )}

          {/* ── Step 4: Match Members ── */}
          {step === 4 && (
            <div className="space-y-5">
              <div className="flex items-start justify-between">
                <div>
                  <h2 className="text-lg font-semibold mb-0.5">Member Matching</h2>
                  <p className="text-sm text-muted-foreground">Review and correct matches. Edit the Member dropdown to override.</p>
                </div>
                <div className="flex gap-3 text-sm">
                  <span className="text-green-700 font-medium">{matchedRows.filter(r => r.confidence >= 60).length} high</span>
                  <span className="text-yellow-600">{matchedRows.filter(r => r.confidence > 0 && r.confidence < 60).length} medium</span>
                  <span className="text-muted-foreground">{matchedRows.filter(r => r.confidence === 0).length} unmatched</span>
                </div>
              </div>
              <div className="rounded-lg border border-border/60 overflow-auto max-h-[340px]">
                <Table>
                  <TableHeader><TableRow className="bg-muted/20 sticky top-0">
                    <TableHead className="text-xs w-24">Date</TableHead><TableHead className="text-xs">Narration</TableHead>
                    <TableHead className="text-xs text-right w-24">Amount</TableHead>
                    <TableHead className="text-xs w-44">Matched Member</TableHead>
                    <TableHead className="text-xs w-20">Flat No</TableHead>
                    <TableHead className="text-xs w-20">Mode</TableHead>
                    <TableHead className="text-xs w-16 text-center">Conf</TableHead>
                  </TableRow></TableHeader>
                  <TableBody>
                    {matchedRows.map((row, i) => (
                      <TableRow key={i} className={`hover:bg-muted/10 ${row.confidence === 0 ? "bg-red-50/30" : ""}`}>
                        <TableCell className="text-xs py-2 font-mono">{row.date}</TableCell>
                        <TableCell className="text-xs py-2 max-w-[180px] truncate">{row.narration}</TableCell>
                        <TableCell className="text-xs py-2 text-right font-mono">
                          {row.creditAmount ? <span className="text-green-700">+{fmtCurrency(row.creditAmount)}</span> : <span className="text-destructive">−{fmtCurrency(row.debitAmount)}</span>}
                        </TableCell>
                        <TableCell className="text-xs py-1">
                          <select value={row.matchedMember?.id ?? row.matchedMember?.name ?? ""}
                            onChange={e => { const found = members.find(m => (m.id ? String(m.id) : m.name) === e.target.value) ?? null; setMatchedRows(prev => prev.map((r, j) => j === i ? { ...r, matchedMember: found, confidence: found ? 100 : 0 } : r)); }}
                            className="w-full h-7 rounded border border-input bg-background px-2 text-xs focus:outline-none focus:ring-1 focus:ring-ring">
                            <option value="">— Unmatched —</option>
                            {members.map(m => <option key={m.id ?? m.name} value={m.id ?? m.name}>{m.name} ({m.flatNo})</option>)}
                          </select>
                        </TableCell>
                        <TableCell className="text-xs py-2 font-mono text-primary">{row.matchedMember?.flatNo ?? "—"}</TableCell>
                        <TableCell className="text-xs py-2">{row.paymentMode}</TableCell>
                        <TableCell className="text-xs py-2 text-center">{confidenceBadge(row.confidence)}</TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
              <div className="flex justify-between">
                <Button variant="outline" onClick={() => setStep(3)}><ChevronLeft className="w-4 h-4 mr-1" />Back</Button>
                <Button onClick={runEntryPrediction} disabled={loading} className="gap-2">
                  {loading ? <RefreshCw className="w-4 h-4 animate-spin" /> : <Zap className="w-4 h-4" />}Predict Entries
                </Button>
              </div>
            </div>
          )}

          {/* ── Step 5: Entry Prediction ── */}
          {step === 5 && (
            <div className="space-y-5">
              <div className="flex items-start justify-between">
                <div>
                  <h2 className="text-lg font-semibold mb-0.5">Entry Prediction</h2>
                  <p className="text-sm text-muted-foreground">Predicted entries using your saved narration mappings + built-in rules. Toggle, edit, and change types as needed.</p>
                </div>
                <div className="flex gap-2">
                  <div className="flex gap-2 text-xs">
                    <span className="text-green-700 font-medium">{receipts.length} receipts</span>
                    <span className="text-orange-700 font-medium">{payments.length} payments</span>
                    <span className="text-blue-700 font-medium">{jvs.length} JVs</span>
                  </div>
                  <div className="flex gap-1 ml-2">
                    <Button size="sm" variant="outline" className="h-7 text-xs" onClick={() => setEntryRows(r => r.map(e => ({ ...e, enabled: true })))}>All</Button>
                    <Button size="sm" variant="outline" className="h-7 text-xs" onClick={() => setEntryRows(r => r.map(e => ({ ...e, enabled: false })))}>None</Button>
                  </div>
                </div>
              </div>
              <div className="rounded-lg border border-border/60 overflow-auto max-h-[380px]">
                <Table>
                  <TableHeader><TableRow className="bg-muted/20 sticky top-0">
                    <TableHead className="w-10 text-center"></TableHead>
                    <TableHead className="text-xs w-24">Date</TableHead>
                    <TableHead className="text-xs w-16">Type</TableHead>
                    <TableHead className="text-xs">Account</TableHead>
                    <TableHead className="text-xs">Debit A/c</TableHead>
                    <TableHead className="text-xs">Credit A/c</TableHead>
                    <TableHead className="text-xs text-right w-24">Amount</TableHead>
                    <TableHead className="text-xs w-8"></TableHead>
                  </TableRow></TableHeader>
                  <TableBody>
                    {entryRows.map((row, i) => (
                      <TableRow key={i} className={`${!row.enabled ? "opacity-40" : ""} hover:bg-muted/10`}>
                        <TableCell className="text-center py-2">
                          <Checkbox checked={row.enabled} onCheckedChange={v => setEntryRows(r => r.map((e, j) => j === i ? { ...e, enabled: !!v } : e))} />
                        </TableCell>
                        <TableCell className="text-xs py-2 font-mono">{row.date}</TableCell>
                        <TableCell className="py-2">
                          <select value={row.entryType}
                            onChange={e => setEntryRows(r => r.map((er, j) => j === i ? { ...er, entryType: e.target.value } : er))}
                            className="h-7 rounded border border-input bg-background px-1 text-xs w-24 focus:outline-none focus:ring-1 focus:ring-ring">
                            <option value="receipt">Receipt</option>
                            <option value="payment">Payment</option>
                            <option value="jv">JV</option>
                          </select>
                        </TableCell>
                        <TableCell className="text-xs py-2">
                          <div className="flex items-center gap-1">
                            {row.mappingId && <Lock className="w-3 h-3 text-primary shrink-0" aria-label="Matched by saved mapping" />}
                            <span className="truncate max-w-[120px]">{row.accountName}</span>
                          </div>
                        </TableCell>
                        <TableCell className="text-xs py-1">
                          <Input value={row.debitAccount} onChange={e => setEntryRows(r => r.map((er, j) => j === i ? { ...er, debitAccount: e.target.value } : er))} className="h-7 text-xs" />
                        </TableCell>
                        <TableCell className="text-xs py-1">
                          <Input value={row.creditAccount} onChange={e => setEntryRows(r => r.map((er, j) => j === i ? { ...er, creditAccount: e.target.value } : er))} className="h-7 text-xs" />
                        </TableCell>
                        <TableCell className="text-xs py-2 text-right font-mono">{fmtCurrency(row.amount)}</TableCell>
                        <TableCell className="py-2 text-center">
                          {row.mappingId && <span title="Saved mapping matched" className="text-primary text-[10px]">⚡</span>}
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
              <div className="flex justify-between">
                <Button variant="outline" onClick={() => setStep(4)}><ChevronLeft className="w-4 h-4 mr-1" />Back</Button>
                <Button onClick={() => setStep(6)}>Preview & Export<ChevronRight className="w-4 h-4 ml-1" /></Button>
              </div>
            </div>
          )}

          {/* ── Step 6: Preview & Export ── */}
          {step === 6 && (
            <div className="space-y-5">
              <div>
                <h2 className="text-lg font-semibold mb-0.5">Preview & Export</h2>
                <p className="text-sm text-muted-foreground">Review the final output before downloading the e-Society Manager import Excel.</p>
              </div>
              <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
                {[
                  { label: "Total Transactions", value: matchedRows.length, sub: "rows" },
                  { label: "Receipt Entries", value: receipts.length, sub: fmtCurrency(receipts.reduce((s, e) => s + e.amount, 0)), color: "text-green-700" },
                  { label: "Payment Entries", value: payments.length, sub: fmtCurrency(payments.reduce((s, e) => s + e.amount, 0)), color: "text-orange-700" },
                  { label: "JV Entries", value: jvs.length, sub: `${entryRows.filter(e => !e.enabled).length} excluded`, color: "text-blue-700" },
                ].map(c => (
                  <div key={c.label} className="border border-border/60 rounded-lg p-4">
                    <p className="text-xs text-muted-foreground uppercase tracking-wide font-semibold mb-1">{c.label}</p>
                    <p className={`text-xl font-bold ${c.color ?? ""}`}>{c.value}</p>
                    <p className="text-xs text-muted-foreground">{c.sub}</p>
                  </div>
                ))}
              </div>

              <div className="rounded-lg border border-border/60 overflow-auto max-h-60">
                <Table>
                  <TableHeader><TableRow className="bg-muted/20">
                    <TableHead className="text-xs">#</TableHead><TableHead className="text-xs">Date</TableHead>
                    <TableHead className="text-xs">Narration</TableHead><TableHead className="text-xs">Member</TableHead>
                    <TableHead className="text-xs">Flat No</TableHead><TableHead className="text-xs text-right">Cr (₹)</TableHead>
                    <TableHead className="text-xs text-right">Dr (₹)</TableHead><TableHead className="text-xs">Mode</TableHead>
                  </TableRow></TableHeader>
                  <TableBody>
                    {matchedRows.slice(0, 12).map((row, i) => (
                      <TableRow key={i} className="hover:bg-muted/10">
                        <TableCell className="text-xs py-2 text-muted-foreground">{i + 1}</TableCell>
                        <TableCell className="text-xs py-2 font-mono">{row.date}</TableCell>
                        <TableCell className="text-xs py-2 max-w-[160px] truncate">{row.narration}</TableCell>
                        <TableCell className="text-xs py-2">{row.matchedMember?.name ?? <span className="italic text-muted-foreground">Unmatched</span>}</TableCell>
                        <TableCell className="text-xs py-2 font-mono text-primary">{row.matchedMember?.flatNo ?? "—"}</TableCell>
                        <TableCell className="text-xs py-2 text-right text-green-700">{row.creditAmount ? fmtCurrency(row.creditAmount) : "—"}</TableCell>
                        <TableCell className="text-xs py-2 text-right text-destructive">{row.debitAmount ? fmtCurrency(row.debitAmount) : "—"}</TableCell>
                        <TableCell className="text-xs py-2">{row.paymentMode}</TableCell>
                      </TableRow>
                    ))}
                    {matchedRows.length > 12 && <TableRow><TableCell colSpan={8} className="text-center text-xs text-muted-foreground py-3">+{matchedRows.length - 12} more rows in export</TableCell></TableRow>}
                  </TableBody>
                </Table>
              </div>

              {customColumns.length > 0 && (
                <div className="bg-muted/20 rounded-lg p-3 text-xs text-muted-foreground">
                  <strong>Custom columns included:</strong> {customColumns.map(c => c.name).join(", ")}
                </div>
              )}

              <div className="flex flex-col sm:flex-row gap-3 justify-between">
                <Button variant="outline" onClick={() => setStep(5)}><ChevronLeft className="w-4 h-4 mr-1" />Back</Button>
                <div className="flex gap-3">
                  <Button variant="outline" onClick={saveEntriesToDB} disabled={loading || entryRows.filter(e => e.enabled).length === 0} className="gap-2">
                    <Save className="w-4 h-4" />Save {entryRows.filter(e => e.enabled).length} Entries to DB
                  </Button>
                  <Button onClick={downloadExcel} disabled={loading} className="gap-2">
                    {loading ? <RefreshCw className="w-4 h-4 animate-spin" /> : <Download className="w-4 h-4" />}
                    Download e-Society Excel
                  </Button>
                </div>
              </div>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
