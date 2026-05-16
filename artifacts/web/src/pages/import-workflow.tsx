import { useState, useRef } from "react";
import { useListMembers } from "@workspace/api-client-react";
import { useToast } from "@/hooks/use-toast";
import { format } from "date-fns";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import {
  Upload, ChevronRight, ChevronLeft, CheckCircle2, FileSpreadsheet,
  Users, Zap, Download, Save, AlertTriangle, RefreshCw,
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

interface JVRow {
  enabled: boolean; date: string; voucherNo: string;
  debitAccount: string; creditAccount: string;
  narration: string; amount: number; sourceNarration: string;
}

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
  // dd/mm/yyyy or dd-mm-yyyy
  const dmy = s.match(/^(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{2,4})$/);
  if (dmy) {
    const y = dmy[3].length === 2 ? "20" + dmy[3] : dmy[3];
    return `${y}-${dmy[2].padStart(2, "0")}-${dmy[1].padStart(2, "0")}`;
  }
  // yyyy-mm-dd already
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;
  try {
    const d = new Date(s);
    if (!isNaN(d.getTime())) return format(d, "yyyy-MM-dd");
  } catch { /* */ }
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
    if (m.wing && m.wing.trim().length >= 1) {
      const wingRe = new RegExp(`\\b${m.wing.trim()}[-/]?\\d`, "i");
      if (wingRe.test(narration)) score += 10;
    }
    const nameParts = m.name.toLowerCase().split(/\s+/).filter(p => p.length > 2);
    for (const part of nameParts) {
      if (lower.includes(part)) score += 15;
    }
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

// ─── Step indicator ───────────────────────────────────────────────────────────

const STEPS = [
  { label: "Upload Statement" },
  { label: "Map Columns" },
  { label: "Member Master" },
  { label: "Match Members" },
  { label: "JV Prediction" },
  { label: "Preview & Export" },
];

function StepBar({ current }: { current: number }) {
  return (
    <div className="flex items-center justify-between relative mb-8">
      <div className="absolute left-0 right-0 top-4 h-0.5 bg-border mx-6" />
      {STEPS.map((s, i) => {
        const n = i + 1;
        const done = n < current;
        const active = n === current;
        return (
          <div key={i} className="flex flex-col items-center gap-1.5 relative z-10">
            <div className={`w-8 h-8 rounded-full flex items-center justify-center text-sm font-bold transition-all
              ${done ? "bg-primary text-primary-foreground" : active ? "bg-primary text-primary-foreground ring-4 ring-primary/20" : "bg-muted text-muted-foreground border border-border"}`}>
              {done ? <CheckCircle2 className="w-4 h-4" /> : n}
            </div>
            <span className={`text-[10px] font-medium text-center max-w-[64px] leading-tight ${active ? "text-primary" : "text-muted-foreground"}`}>
              {s.label}
            </span>
          </div>
        );
      })}
    </div>
  );
}

// ─── File drop zone ───────────────────────────────────────────────────────────

function DropZone({ accept, label, onFile, file }: { accept: string; label: string; onFile: (f: File) => void; file?: File | null }) {
  const ref = useRef<HTMLInputElement>(null);
  return (
    <div
      onClick={() => ref.current?.click()}
      onDragOver={e => { e.preventDefault(); }}
      onDrop={e => { e.preventDefault(); const f = e.dataTransfer.files[0]; if (f) onFile(f); }}
      className="border-2 border-dashed border-border/60 rounded-xl p-10 flex flex-col items-center gap-3 cursor-pointer hover:border-primary/50 hover:bg-primary/[0.02] transition-all"
    >
      <Upload className="w-8 h-8 text-muted-foreground" />
      {file ? (
        <>
          <p className="font-semibold text-foreground">{file.name}</p>
          <p className="text-sm text-muted-foreground">Click to replace</p>
        </>
      ) : (
        <>
          <p className="font-semibold text-foreground">{label}</p>
          <p className="text-sm text-muted-foreground">Click or drag & drop • {accept}</p>
        </>
      )}
      <input ref={ref} type="file" accept={accept} className="hidden" onChange={e => { const f = e.target.files?.[0]; if (f) onFile(f); }} />
    </div>
  );
}

// ─── Column selector ──────────────────────────────────────────────────────────

function ColSelect({ label, value, headers, onChange, optional }: {
  label: string; value: string; headers: string[]; onChange: (v: string) => void; optional?: boolean;
}) {
  return (
    <div className="flex flex-col gap-1">
      <label className="text-xs font-semibold text-muted-foreground uppercase tracking-wide">
        {label}{optional && <span className="ml-1 text-muted-foreground font-normal">(optional)</span>}
      </label>
      <select
        value={value}
        onChange={e => onChange(e.target.value)}
        className="h-9 rounded-md border border-input bg-background px-3 py-1 text-sm ring-offset-background focus:outline-none focus:ring-2 focus:ring-ring focus:ring-offset-2"
      >
        <option value="">— not mapped —</option>
        {headers.map(h => <option key={h} value={h}>{h}</option>)}
      </select>
    </div>
  );
}

// ─── Main Wizard ──────────────────────────────────────────────────────────────

export default function ImportWorkflow() {
  const { toast } = useToast();
  const { data: dbMembers } = useListMembers();
  const [step, setStep] = useState(1);
  const [loading, setLoading] = useState(false);

  // Step 1
  const [statementFile, setStatementFile] = useState<File | null>(null);
  const [rawRows, setRawRows] = useState<RawRow[]>([]);
  const [rawHeaders, setRawHeaders] = useState<string[]>([]);

  // Step 2
  const [colMap, setColMap] = useState<ColMap>({ date: "", narration: "", debit: "", credit: "", balance: "", amount: "", type: "" });
  const [mappedRows, setMappedRows] = useState<MappedRow[]>([]);

  // Step 3
  const [memberSource, setMemberSource] = useState<"db" | "upload">("db");
  const [memberFile, setMemberFile] = useState<File | null>(null);
  const [memberHeaders, setMemberHeaders] = useState<string[]>([]);
  const [memberRawRows, setMemberRawRows] = useState<RawRow[]>([]);
  const [memberColMap, setMemberColMap] = useState<{ name: string; flatNo: string; wing: string; phone: string }>({ name: "", flatNo: "", wing: "", phone: "" });
  const [members, setMembers] = useState<MemberRow[]>([]);

  // Step 4
  const [matchedRows, setMatchedRows] = useState<MatchedRow[]>([]);

  // Step 5
  const [jvRows, setJvRows] = useState<JVRow[]>([]);

  // ── Step 1: Parse statement ──────────────────────────────────────────────────

  async function parseStatement() {
    if (!statementFile) return;
    setLoading(true);
    try {
      const fd = new FormData();
      fd.append("file", statementFile);
      const r = await fetch("/api/import/parse-statement", { method: "POST", body: fd, credentials: "include" });
      if (!r.ok) throw new Error((await r.json()).error || "Parse failed");
      const data = await r.json();
      setRawRows(data.rows);
      setRawHeaders(data.headers);
      const dm = data.detectedMapping;
      setColMap({ date: dm.date || "", narration: dm.narration || "", debit: dm.debit || "", credit: dm.credit || "", balance: dm.balance || "", amount: dm.amount || "", type: dm.type || "" });
      toast({ title: `Parsed ${data.rows.length} rows from ${statementFile.name}` });
      setStep(2);
    } catch (e: any) {
      toast({ title: "Parse failed", description: e.message, variant: "destructive" });
    } finally { setLoading(false); }
  }

  // ── Step 2: Apply column mapping ─────────────────────────────────────────────

  function applyMapping() {
    const rows: MappedRow[] = rawRows.map((row, i) => {
      const dateRaw = row[colMap.date];
      const narration = String(row[colMap.narration] ?? "").trim();
      let debit = safeNum(row[colMap.debit]);
      let credit = safeNum(row[colMap.credit]);
      if (!debit && !credit && colMap.amount) {
        const amt = safeNum(row[colMap.amount]);
        const typeStr = colMap.type ? String(row[colMap.type] ?? "").toLowerCase() : "";
        if (typeStr.includes("dr") || typeStr.includes("debit") || typeStr.includes("withdrawal")) debit = amt;
        else credit = amt;
      }
      return {
        rowIndex: i + 1,
        date: normalizeDate(dateRaw),
        narration,
        debitAmount: debit,
        creditAmount: credit,
        balance: safeNum(row[colMap.balance]),
        raw: row,
      };
    }).filter(r => r.narration && (r.debitAmount || r.creditAmount));
    setMappedRows(rows);
    setStep(3);
  }

  // ── Step 3: Parse member master ──────────────────────────────────────────────

  async function parseMemberMaster() {
    if (!memberFile) return;
    setLoading(true);
    try {
      const fd = new FormData();
      fd.append("file", memberFile);
      const r = await fetch("/api/import/parse-member-master", { method: "POST", body: fd, credentials: "include" });
      if (!r.ok) throw new Error((await r.json()).error || "Parse failed");
      const data = await r.json();
      setMemberHeaders(data.headers);
      setMemberRawRows(data.rows);
      const dm = data.detectedMapping;
      setMemberColMap({ name: dm.name || "", flatNo: dm.flatNo || "", wing: dm.wing || "", phone: dm.phone || "" });
      toast({ title: `Parsed ${data.rows.length} members from ${memberFile.name}` });
    } catch (e: any) {
      toast({ title: "Parse failed", description: e.message, variant: "destructive" });
    } finally { setLoading(false); }
  }

  function applyMemberMapping() {
    let resolvedMembers: MemberRow[] = [];
    if (memberSource === "db") {
      resolvedMembers = (dbMembers ?? []).map(m => ({
        id: m.id, name: m.name, flatNo: m.flatNo ?? "", wing: "", phone: m.phone ?? undefined, email: m.email ?? undefined,
      }));
    } else {
      resolvedMembers = memberRawRows.map(row => ({
        name: String(row[memberColMap.name] ?? "").trim(),
        flatNo: String(row[memberColMap.flatNo] ?? "").trim(),
        wing: String(row[memberColMap.wing] ?? "").trim(),
        phone: memberColMap.phone ? String(row[memberColMap.phone] ?? "").trim() : undefined,
      })).filter(m => m.name || m.flatNo);
    }
    setMembers(resolvedMembers);
    // Auto-match
    const matched: MatchedRow[] = mappedRows.map(row => {
      const { member, confidence } = matchMember(row.narration, resolvedMembers);
      return { ...row, matchedMember: member, paymentMode: detectPaymentMode(row.narration), bankRef: extractBankRef(row.narration), confidence };
    });
    setMatchedRows(matched);
    setStep(4);
  }

  // ── Step 5: JV prediction ────────────────────────────────────────────────────

  async function runJVPrediction() {
    setLoading(true);
    try {
      const payload = { rows: matchedRows.map(r => ({ date: r.date, narration: r.narration, amount: r.debitAmount || r.creditAmount })) };
      const resp = await fetch("/api/journal-vouchers/predict", {
        method: "POST", credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      if (!resp.ok) throw new Error("Prediction failed");
      const preds: any[] = await resp.json();
      setJvRows(preds.map(p => ({ ...p, enabled: true })));
      setStep(5);
    } catch (e: any) {
      toast({ title: "JV Prediction failed", description: e.message, variant: "destructive" });
    } finally { setLoading(false); }
  }

  // ── Step 6: Export ────────────────────────────────────────────────────────────

  async function downloadExcel() {
    setLoading(true);
    try {
      const payload = {
        rows: matchedRows.map(r => ({
          date: r.date, narration: r.narration,
          debitAmount: r.debitAmount, creditAmount: r.creditAmount,
          memberName: r.matchedMember?.name ?? "",
          flatNo: r.matchedMember?.flatNo ?? "",
          wing: r.matchedMember?.wing ?? "",
          paymentMode: r.paymentMode, bankRef: r.bankRef,
        })),
        jvRows: jvRows.filter(j => j.enabled),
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
      toast({ title: `Downloaded Excel with ${matchedRows.length} rows and ${jvRows.filter(j => j.enabled).length} JV entries` });
    } catch (e: any) {
      toast({ title: "Export failed", description: e.message, variant: "destructive" });
    } finally { setLoading(false); }
  }

  async function saveJVsToDB() {
    const enabled = jvRows.filter(j => j.enabled);
    if (!enabled.length) { toast({ title: "No JV entries to save" }); return; }
    setLoading(true);
    try {
      const resp = await fetch("/api/journal-vouchers/bulk", {
        method: "POST", credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ vouchers: enabled.map(j => ({ date: j.date, voucherNo: j.voucherNo, debitAccount: j.debitAccount, creditAccount: j.creditAccount, narration: j.narration, amount: j.amount, sourceNarration: j.sourceNarration })) }),
      });
      if (!resp.ok) throw new Error("Save failed");
      toast({ title: `Saved ${enabled.length} JV entries to the database` });
    } catch (e: any) {
      toast({ title: "Save failed", description: e.message, variant: "destructive" });
    } finally { setLoading(false); }
  }

  // ─── Render ─────────────────────────────────────────────────────────────────

  const creditTotal = matchedRows.reduce((s, r) => s + r.creditAmount, 0);
  const debitTotal = matchedRows.reduce((s, r) => s + r.debitAmount, 0);
  const jvEnabled = jvRows.filter(j => j.enabled).length;

  return (
    <div className="space-y-6 animate-in fade-in slide-in-from-bottom-4 duration-500">
      <div>
        <h1 className="text-3xl font-serif font-bold text-foreground">Import Workflow</h1>
        <p className="text-muted-foreground mt-1">Convert bank statements to e-Society Manager import format.</p>
      </div>

      <Card className="shadow-sm border-border/60">
        <CardContent className="p-6">
          <StepBar current={step} />

          {/* ── Step 1: Upload Statement ── */}
          {step === 1 && (
            <div className="space-y-5">
              <div>
                <h2 className="text-lg font-semibold mb-1">Upload Bank Statement</h2>
                <p className="text-sm text-muted-foreground">Supports .xlsx and .xls files. For PDFs or images, please convert to Excel first.</p>
              </div>
              <DropZone accept=".xlsx,.xls,.csv" label="Drag & drop your bank statement Excel here" onFile={setStatementFile} file={statementFile} />
              {rawRows.length > 0 && (
                <div className="rounded-lg border border-border/60 overflow-auto max-h-52">
                  <Table>
                    <TableHeader><TableRow className="bg-muted/20">
                      {rawHeaders.slice(0, 6).map(h => <TableHead key={h} className="text-xs font-semibold">{h}</TableHead>)}
                    </TableRow></TableHeader>
                    <TableBody>
                      {rawRows.slice(0, 8).map((row, i) => (
                        <TableRow key={i}>
                          {rawHeaders.slice(0, 6).map(h => <TableCell key={h} className="text-xs py-2">{String(row[h] ?? "")}</TableCell>)}
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </div>
              )}
              <div className="flex justify-end">
                <Button onClick={parseStatement} disabled={!statementFile || loading} className="gap-2">
                  {loading ? <RefreshCw className="w-4 h-4 animate-spin" /> : <FileSpreadsheet className="w-4 h-4" />}
                  Parse Statement
                </Button>
              </div>
            </div>
          )}

          {/* ── Step 2: Map Columns ── */}
          {step === 2 && (
            <div className="space-y-5">
              <div>
                <h2 className="text-lg font-semibold mb-1">Map Columns</h2>
                <p className="text-sm text-muted-foreground">We've auto-detected these column mappings. Adjust if needed.</p>
              </div>
              <div className="grid grid-cols-2 md:grid-cols-3 gap-4">
                <ColSelect label="Date" value={colMap.date} headers={rawHeaders} onChange={v => setColMap(m => ({ ...m, date: v }))} />
                <ColSelect label="Narration / Particulars" value={colMap.narration} headers={rawHeaders} onChange={v => setColMap(m => ({ ...m, narration: v }))} />
                <ColSelect label="Debit Amount" value={colMap.debit} headers={rawHeaders} onChange={v => setColMap(m => ({ ...m, debit: v }))} optional />
                <ColSelect label="Credit Amount" value={colMap.credit} headers={rawHeaders} onChange={v => setColMap(m => ({ ...m, credit: v }))} optional />
                <ColSelect label="Single Amount Column" value={colMap.amount} headers={rawHeaders} onChange={v => setColMap(m => ({ ...m, amount: v }))} optional />
                <ColSelect label="Dr/Cr Type Column" value={colMap.type} headers={rawHeaders} onChange={v => setColMap(m => ({ ...m, type: v }))} optional />
              </div>
              <div className="rounded-lg border border-border/60 overflow-auto max-h-52 mt-2">
                <Table>
                  <TableHeader><TableRow className="bg-muted/20">
                    <TableHead className="text-xs">Date</TableHead>
                    <TableHead className="text-xs">Narration</TableHead>
                    <TableHead className="text-xs text-right">Debit</TableHead>
                    <TableHead className="text-xs text-right">Credit</TableHead>
                  </TableRow></TableHeader>
                  <TableBody>
                    {rawRows.slice(0, 8).map((row, i) => {
                      let dr = safeNum(row[colMap.debit]), cr = safeNum(row[colMap.credit]);
                      if (!dr && !cr && colMap.amount) {
                        const amt = safeNum(row[colMap.amount]);
                        const t = colMap.type ? String(row[colMap.type] ?? "").toLowerCase() : "";
                        if (t.includes("dr") || t.includes("withdrawal")) dr = amt; else cr = amt;
                      }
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
                <Button variant="outline" onClick={() => setStep(1)}><ChevronLeft className="w-4 h-4 mr-1" /> Back</Button>
                <Button onClick={applyMapping} disabled={!colMap.date || !colMap.narration}>
                  Continue <ChevronRight className="w-4 h-4 ml-1" />
                </Button>
              </div>
            </div>
          )}

          {/* ── Step 3: Member Master ── */}
          {step === 3 && (
            <div className="space-y-5">
              <div>
                <h2 className="text-lg font-semibold mb-1">Member Master</h2>
                <p className="text-sm text-muted-foreground">Provide the member list to auto-match names and flat numbers.</p>
              </div>
              <div className="flex gap-3">
                <Button size="sm" variant={memberSource === "db" ? "default" : "outline"} onClick={() => setMemberSource("db")}>
                  <Users className="w-4 h-4 mr-2" /> Use Database Members ({dbMembers?.length ?? 0})
                </Button>
                <Button size="sm" variant={memberSource === "upload" ? "default" : "outline"} onClick={() => setMemberSource("upload")}>
                  <Upload className="w-4 h-4 mr-2" /> Upload Member Master Excel
                </Button>
              </div>

              {memberSource === "upload" && (
                <div className="space-y-4">
                  <DropZone accept=".xlsx,.xls" label="Drag & drop your member master Excel here" onFile={f => { setMemberFile(f); setMemberRawRows([]); }} file={memberFile} />
                  {memberFile && memberRawRows.length === 0 && (
                    <Button onClick={parseMemberMaster} disabled={loading} variant="outline" className="gap-2">
                      {loading ? <RefreshCw className="w-4 h-4 animate-spin" /> : <FileSpreadsheet className="w-4 h-4" />} Parse File
                    </Button>
                  )}
                  {memberRawRows.length > 0 && (
                    <div className="space-y-3">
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
                      <TableHead className="text-xs">Flat No</TableHead>
                      <TableHead className="text-xs">Name</TableHead>
                      <TableHead className="text-xs">Phone</TableHead>
                    </TableRow></TableHeader>
                    <TableBody>
                      {(dbMembers ?? []).map(m => (
                        <TableRow key={m.id}>
                          <TableCell className="text-xs py-2 font-mono">{m.flatNo}</TableCell>
                          <TableCell className="text-xs py-2">{m.name}</TableCell>
                          <TableCell className="text-xs py-2 text-muted-foreground">{m.phone ?? "—"}</TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </div>
              )}

              <div className="flex justify-between">
                <Button variant="outline" onClick={() => setStep(2)}><ChevronLeft className="w-4 h-4 mr-1" /> Back</Button>
                <Button onClick={applyMemberMapping} disabled={memberSource === "upload" && memberRawRows.length === 0}>
                  Auto-Match Members <ChevronRight className="w-4 h-4 ml-1" />
                </Button>
              </div>
            </div>
          )}

          {/* ── Step 4: Match Members ── */}
          {step === 4 && (
            <div className="space-y-5">
              <div className="flex items-start justify-between">
                <div>
                  <h2 className="text-lg font-semibold mb-1">Member Matching</h2>
                  <p className="text-sm text-muted-foreground">Review and correct auto-matched members. Edit the Member column to override.</p>
                </div>
                <div className="flex gap-4 text-sm">
                  <span className="text-green-700 font-medium">{matchedRows.filter(r => r.confidence >= 60).length} high confidence</span>
                  <span className="text-yellow-600 font-medium">{matchedRows.filter(r => r.confidence > 0 && r.confidence < 60).length} medium</span>
                  <span className="text-muted-foreground">{matchedRows.filter(r => r.confidence === 0).length} unmatched</span>
                </div>
              </div>
              <div className="rounded-lg border border-border/60 overflow-auto max-h-[360px]">
                <Table>
                  <TableHeader><TableRow className="bg-muted/20 sticky top-0">
                    <TableHead className="text-xs w-24">Date</TableHead>
                    <TableHead className="text-xs">Narration</TableHead>
                    <TableHead className="text-xs text-right w-24">Amount</TableHead>
                    <TableHead className="text-xs w-40">Matched Member</TableHead>
                    <TableHead className="text-xs w-20">Flat No</TableHead>
                    <TableHead className="text-xs w-20">Mode</TableHead>
                    <TableHead className="text-xs w-16 text-center">Conf</TableHead>
                  </TableRow></TableHeader>
                  <TableBody>
                    {matchedRows.map((row, i) => (
                      <TableRow key={i} className={`hover:bg-muted/10 ${row.confidence === 0 ? "bg-red-50/30" : ""}`}>
                        <TableCell className="text-xs py-2 font-mono">{row.date}</TableCell>
                        <TableCell className="text-xs py-2 max-w-[200px] truncate">{row.narration}</TableCell>
                        <TableCell className="text-xs py-2 text-right font-mono">
                          {row.creditAmount ? <span className="text-green-700">+{fmtCurrency(row.creditAmount)}</span>
                            : <span className="text-destructive">−{fmtCurrency(row.debitAmount)}</span>}
                        </TableCell>
                        <TableCell className="text-xs py-1">
                          <select
                            value={row.matchedMember?.id ?? row.matchedMember?.name ?? ""}
                            onChange={e => {
                              const found = members.find(m => (m.id ? String(m.id) : m.name) === e.target.value) ?? null;
                              setMatchedRows(prev => prev.map((r, j) => j === i ? { ...r, matchedMember: found, confidence: found ? 100 : 0 } : r));
                            }}
                            className="w-full h-7 rounded border border-input bg-background px-2 text-xs focus:outline-none focus:ring-1 focus:ring-ring"
                          >
                            <option value="">— Unmatched —</option>
                            {members.map(m => (
                              <option key={m.id ?? m.name} value={m.id ?? m.name}>{m.name} ({m.flatNo})</option>
                            ))}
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
                <Button variant="outline" onClick={() => setStep(3)}><ChevronLeft className="w-4 h-4 mr-1" /> Back</Button>
                <Button onClick={runJVPrediction} disabled={loading} className="gap-2">
                  {loading ? <RefreshCw className="w-4 h-4 animate-spin" /> : <Zap className="w-4 h-4" />} Run JV Prediction
                </Button>
              </div>
            </div>
          )}

          {/* ── Step 5: JV Prediction ── */}
          {step === 5 && (
            <div className="space-y-5">
              <div className="flex items-start justify-between">
                <div>
                  <h2 className="text-lg font-semibold mb-1">JV Prediction</h2>
                  <p className="text-sm text-muted-foreground">AI-predicted journal voucher entries from narrations. Toggle and edit as needed.</p>
                </div>
                <div className="flex gap-2">
                  <Button size="sm" variant="outline" onClick={() => setJvRows(prev => prev.map(j => ({ ...j, enabled: true })))}>Select All</Button>
                  <Button size="sm" variant="outline" onClick={() => setJvRows(prev => prev.map(j => ({ ...j, enabled: false })))}>Deselect All</Button>
                </div>
              </div>
              <div className="rounded-lg border border-border/60 overflow-auto max-h-[360px]">
                <Table>
                  <TableHeader><TableRow className="bg-muted/20 sticky top-0">
                    <TableHead className="w-10 text-center"></TableHead>
                    <TableHead className="text-xs w-24">Date</TableHead>
                    <TableHead className="text-xs w-28">Voucher No</TableHead>
                    <TableHead className="text-xs">Debit Account</TableHead>
                    <TableHead className="text-xs">Credit Account</TableHead>
                    <TableHead className="text-xs">Narration</TableHead>
                    <TableHead className="text-xs text-right w-24">Amount</TableHead>
                  </TableRow></TableHeader>
                  <TableBody>
                    {jvRows.map((row, i) => (
                      <TableRow key={i} className={`${!row.enabled ? "opacity-50" : ""} hover:bg-muted/10`}>
                        <TableCell className="text-center py-2">
                          <Checkbox checked={row.enabled} onCheckedChange={v => setJvRows(prev => prev.map((r, j) => j === i ? { ...r, enabled: !!v } : r))} />
                        </TableCell>
                        <TableCell className="text-xs py-2 font-mono">{row.date}</TableCell>
                        <TableCell className="text-xs py-2 font-mono text-primary">{row.voucherNo}</TableCell>
                        <TableCell className="text-xs py-1">
                          <Input value={row.debitAccount} onChange={e => setJvRows(prev => prev.map((r, j) => j === i ? { ...r, debitAccount: e.target.value } : r))} className="h-7 text-xs" />
                        </TableCell>
                        <TableCell className="text-xs py-1">
                          <Input value={row.creditAccount} onChange={e => setJvRows(prev => prev.map((r, j) => j === i ? { ...r, creditAccount: e.target.value } : r))} className="h-7 text-xs" />
                        </TableCell>
                        <TableCell className="text-xs py-2 max-w-[160px] truncate">{row.narration}</TableCell>
                        <TableCell className="text-xs py-2 text-right font-mono">{fmtCurrency(row.amount)}</TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
              <div className="flex justify-between">
                <Button variant="outline" onClick={() => setStep(4)}><ChevronLeft className="w-4 h-4 mr-1" /> Back</Button>
                <Button onClick={() => setStep(6)}>
                  Preview & Export <ChevronRight className="w-4 h-4 ml-1" />
                </Button>
              </div>
            </div>
          )}

          {/* ── Step 6: Preview & Export ── */}
          {step === 6 && (
            <div className="space-y-5">
              <div>
                <h2 className="text-lg font-semibold mb-1">Preview & Export</h2>
                <p className="text-sm text-muted-foreground">Review the final output before downloading the e-Society Manager import Excel.</p>
              </div>

              {/* Summary cards */}
              <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
                {[
                  { label: "Total Rows", value: matchedRows.length, sub: "transactions" },
                  { label: "Credits", value: fmtCurrency(creditTotal), sub: `${matchedRows.filter(r => r.creditAmount > 0).length} entries` },
                  { label: "Debits", value: fmtCurrency(debitTotal), sub: `${matchedRows.filter(r => r.debitAmount > 0).length} entries` },
                  { label: "JV Entries", value: jvEnabled, sub: `${jvRows.length - jvEnabled} excluded` },
                ].map(c => (
                  <Card key={c.label} className="border-border/60 shadow-sm">
                    <CardContent className="p-4">
                      <p className="text-xs text-muted-foreground uppercase tracking-wide font-semibold mb-1">{c.label}</p>
                      <p className="text-xl font-bold text-foreground">{c.value}</p>
                      <p className="text-xs text-muted-foreground">{c.sub}</p>
                    </CardContent>
                  </Card>
                ))}
              </div>

              {/* Preview table */}
              <div className="rounded-lg border border-border/60 overflow-auto max-h-64">
                <Table>
                  <TableHeader><TableRow className="bg-muted/20">
                    <TableHead className="text-xs">#</TableHead>
                    <TableHead className="text-xs">Date</TableHead>
                    <TableHead className="text-xs">Narration</TableHead>
                    <TableHead className="text-xs">Member</TableHead>
                    <TableHead className="text-xs">Flat No</TableHead>
                    <TableHead className="text-xs">Wing</TableHead>
                    <TableHead className="text-xs text-right">Cr (₹)</TableHead>
                    <TableHead className="text-xs text-right">Dr (₹)</TableHead>
                    <TableHead className="text-xs">Mode</TableHead>
                  </TableRow></TableHeader>
                  <TableBody>
                    {matchedRows.slice(0, 12).map((row, i) => (
                      <TableRow key={i} className="hover:bg-muted/10">
                        <TableCell className="text-xs py-2 text-muted-foreground">{i + 1}</TableCell>
                        <TableCell className="text-xs py-2 font-mono">{row.date}</TableCell>
                        <TableCell className="text-xs py-2 max-w-[180px] truncate">{row.narration}</TableCell>
                        <TableCell className="text-xs py-2">{row.matchedMember?.name ?? <span className="text-muted-foreground italic">Unmatched</span>}</TableCell>
                        <TableCell className="text-xs py-2 font-mono text-primary">{row.matchedMember?.flatNo ?? "—"}</TableCell>
                        <TableCell className="text-xs py-2">{row.matchedMember?.wing ?? "—"}</TableCell>
                        <TableCell className="text-xs py-2 text-right text-green-700">{row.creditAmount ? fmtCurrency(row.creditAmount) : "—"}</TableCell>
                        <TableCell className="text-xs py-2 text-right text-destructive">{row.debitAmount ? fmtCurrency(row.debitAmount) : "—"}</TableCell>
                        <TableCell className="text-xs py-2">{row.paymentMode}</TableCell>
                      </TableRow>
                    ))}
                    {matchedRows.length > 12 && (
                      <TableRow><TableCell colSpan={9} className="text-center text-xs text-muted-foreground py-3">
                        + {matchedRows.length - 12} more rows in the export
                      </TableCell></TableRow>
                    )}
                  </TableBody>
                </Table>
              </div>

              <div className="flex flex-col sm:flex-row gap-3 justify-between">
                <Button variant="outline" onClick={() => setStep(5)}><ChevronLeft className="w-4 h-4 mr-1" /> Back</Button>
                <div className="flex gap-3">
                  <Button variant="outline" onClick={saveJVsToDB} disabled={loading || jvEnabled === 0} className="gap-2">
                    <Save className="w-4 h-4" /> Save {jvEnabled} JVs to Database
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
