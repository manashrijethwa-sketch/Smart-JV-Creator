import { useState, useEffect, useRef } from "react";
import { useToast } from "@/hooks/use-toast";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Download, Upload, Plus, Pencil, Trash2, Save, X, Lock, BookOpen } from "lucide-react";

interface Mapping {
  id: number; pattern: string; matchType: string; entryType: string;
  accountName: string; debitAccount: string; creditAccount: string; notes?: string | null;
}

const ENTRY_TYPE_OPTIONS = [
  { value: "receipt", label: "Receipt", className: "bg-green-100 text-green-800 border-green-200" },
  { value: "payment", label: "Payment", className: "bg-orange-100 text-orange-800 border-orange-200" },
  { value: "jv", label: "JV", className: "bg-blue-100 text-blue-800 border-blue-200" },
];

const MATCH_TYPE_OPTIONS = [
  { value: "keyword", label: "Contains" },
  { value: "exact", label: "Exact Match" },
  { value: "starts_with", label: "Starts With" },
];

function entryBadge(type: string) {
  const opt = ENTRY_TYPE_OPTIONS.find(o => o.value === type);
  if (!opt) return <Badge variant="outline">{type}</Badge>;
  return <Badge className={`text-xs border ${opt.className}`}>{opt.label}</Badge>;
}

const emptyForm = () => ({ pattern: "", matchType: "keyword", entryType: "payment", accountName: "", debitAccount: "", creditAccount: "", notes: "" });

function MappingForm({ form, onChange, onSave, onCancel, saving, isEdit }: {
  form: ReturnType<typeof emptyForm>; onChange: (f: ReturnType<typeof emptyForm>) => void;
  onSave: () => void; onCancel: () => void; saving: boolean; isEdit: boolean;
}) {
  const set = (k: string, v: string) => onChange({ ...form, [k]: v });
  const inp = "h-8 text-sm";
  const sel = "h-8 rounded-md border border-input bg-background px-2 text-sm focus:outline-none focus:ring-2 focus:ring-ring";
  return (
    <div className="bg-muted/30 border border-border/60 rounded-xl p-4 space-y-3">
      <div className="flex items-center gap-2 mb-1">
        <Lock className="w-4 h-4 text-primary" />
        <span className="font-semibold text-sm">{isEdit ? "Edit Mapping" : "New Mapping"}</span>
      </div>
      <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
        <div className="md:col-span-2 flex flex-col gap-1">
          <label className="text-xs text-muted-foreground font-semibold uppercase tracking-wide">Pattern (keyword / name)</label>
          <Input value={form.pattern} onChange={e => set("pattern", e.target.value)} placeholder='e.g. "Nisar Usmani" or "electricity"' className={inp} />
        </div>
        <div className="flex flex-col gap-1">
          <label className="text-xs text-muted-foreground font-semibold uppercase tracking-wide">Match Type</label>
          <select value={form.matchType} onChange={e => set("matchType", e.target.value)} className={sel}>
            {MATCH_TYPE_OPTIONS.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
          </select>
        </div>
      </div>
      <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
        <div className="flex flex-col gap-1">
          <label className="text-xs text-muted-foreground font-semibold uppercase tracking-wide">Entry Type</label>
          <select value={form.entryType} onChange={e => set("entryType", e.target.value)} className={sel}>
            {ENTRY_TYPE_OPTIONS.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
          </select>
        </div>
        <div className="flex flex-col gap-1">
          <label className="text-xs text-muted-foreground font-semibold uppercase tracking-wide">Account / Ledger Name</label>
          <Input value={form.accountName} onChange={e => set("accountName", e.target.value)} placeholder='e.g. "Sweeper Expense"' className={inp} />
        </div>
        <div className="flex flex-col gap-1">
          <label className="text-xs text-muted-foreground font-semibold uppercase tracking-wide">Debit Account</label>
          <Input value={form.debitAccount} onChange={e => set("debitAccount", e.target.value)} placeholder='e.g. "Cleaning Expense"' className={inp} />
        </div>
        <div className="flex flex-col gap-1">
          <label className="text-xs text-muted-foreground font-semibold uppercase tracking-wide">Credit Account</label>
          <Input value={form.creditAccount} onChange={e => set("creditAccount", e.target.value)} placeholder='e.g. "Bank A/c"' className={inp} />
        </div>
      </div>
      <div className="flex flex-col gap-1">
        <label className="text-xs text-muted-foreground font-semibold uppercase tracking-wide">Notes (optional)</label>
        <Input value={form.notes} onChange={e => set("notes", e.target.value)} placeholder="Optional description" className={inp} />
      </div>
      <div className="flex gap-2 justify-end">
        <Button variant="outline" size="sm" onClick={onCancel}><X className="w-3 h-3 mr-1" /> Cancel</Button>
        <Button size="sm" onClick={onSave} disabled={saving || !form.pattern || !form.accountName}>
          <Save className="w-3 h-3 mr-1" /> {isEdit ? "Update" : "Save Mapping"}
        </Button>
      </div>
    </div>
  );
}

export default function NarrationMappings() {
  const { toast } = useToast();
  const [mappings, setMappings] = useState<Mapping[]>([]);
  const [loading, setLoading] = useState(true);
  const [showAdd, setShowAdd] = useState(false);
  const [editId, setEditId] = useState<number | null>(null);
  const [form, setForm] = useState(emptyForm());
  const [saving, setSaving] = useState(false);
  const importRef = useRef<HTMLInputElement>(null);

  useEffect(() => { loadMappings(); }, []);

  async function loadMappings() {
    setLoading(true);
    try {
      const r = await fetch("/api/narration-mappings", { credentials: "include" });
      if (r.ok) setMappings(await r.json());
    } finally { setLoading(false); }
  }

  async function save() {
    setSaving(true);
    try {
      const url = editId ? `/api/narration-mappings/${editId}` : "/api/narration-mappings";
      const method = editId ? "PUT" : "POST";
      const r = await fetch(url, {
        method, credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(form),
      });
      if (!r.ok) throw new Error((await r.json()).error);
      await loadMappings();
      setForm(emptyForm()); setShowAdd(false); setEditId(null);
      toast({ title: editId ? "Mapping updated" : "Mapping saved" });
    } catch (e: any) {
      toast({ title: "Save failed", description: e.message, variant: "destructive" });
    } finally { setSaving(false); }
  }

  async function deleteMapping(id: number) {
    await fetch(`/api/narration-mappings/${id}`, { method: "DELETE", credentials: "include" });
    await loadMappings();
    toast({ title: "Mapping deleted" });
  }

  function startEdit(m: Mapping) {
    setEditId(m.id); setShowAdd(false);
    setForm({ pattern: m.pattern, matchType: m.matchType, entryType: m.entryType, accountName: m.accountName, debitAccount: m.debitAccount, creditAccount: m.creditAccount, notes: m.notes ?? "" });
  }

  async function handleImport(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0]; if (!file) return;
    const fd = new FormData(); fd.append("file", file);
    const r = await fetch("/api/narration-mappings/import", { method: "POST", body: fd, credentials: "include" });
    if (r.ok) { const d = await r.json(); await loadMappings(); toast({ title: `Imported ${d.imported} mappings` }); }
    else toast({ title: "Import failed", variant: "destructive" });
    e.target.value = "";
  }

  async function handleExport() {
    const r = await fetch("/api/narration-mappings/export", { credentials: "include" });
    const blob = await r.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a"); a.href = url; a.download = "narration_mappings.xlsx"; a.click();
    URL.revokeObjectURL(url);
  }

  const receipts = mappings.filter(m => m.entryType === "receipt");
  const payments = mappings.filter(m => m.entryType === "payment");
  const jvs = mappings.filter(m => m.entryType === "jv");

  return (
    <div className="space-y-6 animate-in fade-in slide-in-from-bottom-4 duration-500">
      <div className="flex items-start justify-between gap-4">
        <div>
          <h1 className="text-3xl font-serif font-bold text-foreground">Narration Mappings</h1>
          <p className="text-muted-foreground mt-1">Save patterns so the import wizard auto-predicts accounts. Example: "Nisar Usmani" → Sweeper Expense (Payment).</p>
        </div>
        <div className="flex gap-2 flex-shrink-0">
          <input ref={importRef} type="file" accept=".xlsx,.xls" className="hidden" onChange={handleImport} />
          <Button variant="outline" size="sm" onClick={() => importRef.current?.click()} className="gap-1.5">
            <Upload className="w-3.5 h-3.5" /> Import Excel
          </Button>
          <Button variant="outline" size="sm" onClick={handleExport} disabled={mappings.length === 0} className="gap-1.5">
            <Download className="w-3.5 h-3.5" /> Export Excel
          </Button>
          <Button size="sm" onClick={() => { setShowAdd(v => !v); setEditId(null); setForm(emptyForm()); }} className="gap-1.5">
            <Plus className="w-3.5 h-3.5" /> Add Mapping
          </Button>
        </div>
      </div>

      {/* Summary */}
      <div className="grid grid-cols-3 gap-4">
        {[
          { label: "Receipt Mappings", count: receipts.length, color: "text-green-700 bg-green-50 border-green-100" },
          { label: "Payment Mappings", count: payments.length, color: "text-orange-700 bg-orange-50 border-orange-100" },
          { label: "JV Mappings", count: jvs.length, color: "text-blue-700 bg-blue-50 border-blue-100" },
        ].map(s => (
          <Card key={s.label} className={`border shadow-sm ${s.color}`}>
            <CardContent className="p-4">
              <p className="text-xs font-semibold uppercase tracking-wide mb-1">{s.label}</p>
              <p className="text-2xl font-bold">{s.count}</p>
            </CardContent>
          </Card>
        ))}
      </div>

      {/* Add/Edit form */}
      {(showAdd || editId !== null) && (
        <MappingForm form={form} onChange={setForm} onSave={save} onCancel={() => { setShowAdd(false); setEditId(null); setForm(emptyForm()); }} saving={saving} isEdit={editId !== null} />
      )}

      {/* Table */}
      <Card className="border-border/60 shadow-sm">
        <CardHeader className="pb-3 pt-5 px-5">
          <CardTitle className="text-base font-semibold flex items-center gap-2">
            <BookOpen className="w-4 h-4 text-primary" /> All Mappings ({mappings.length})
          </CardTitle>
        </CardHeader>
        <CardContent className="p-0 pb-2">
          {loading ? (
            <div className="p-8 text-center text-muted-foreground text-sm">Loading mappings...</div>
          ) : mappings.length === 0 ? (
            <div className="p-12 text-center space-y-2">
              <Lock className="w-8 h-8 text-muted-foreground mx-auto" />
              <p className="font-semibold text-foreground">No mappings yet</p>
              <p className="text-sm text-muted-foreground">Add patterns like vendor names or keywords to auto-predict accounts during import.</p>
            </div>
          ) : (
            <Table>
              <TableHeader>
                <TableRow className="bg-muted/20">
                  <TableHead className="text-xs pl-5">Pattern</TableHead>
                  <TableHead className="text-xs">Match</TableHead>
                  <TableHead className="text-xs">Type</TableHead>
                  <TableHead className="text-xs">Account Name</TableHead>
                  <TableHead className="text-xs">Debit A/c</TableHead>
                  <TableHead className="text-xs">Credit A/c</TableHead>
                  <TableHead className="text-xs">Notes</TableHead>
                  <TableHead className="text-xs w-20 text-right pr-5">Actions</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {mappings.map(m => (
                  editId === m.id ? (
                    <TableRow key={m.id} className="bg-muted/10">
                      <TableCell colSpan={8} className="p-2">
                        <MappingForm form={form} onChange={setForm} onSave={save} onCancel={() => { setEditId(null); setForm(emptyForm()); }} saving={saving} isEdit />
                      </TableCell>
                    </TableRow>
                  ) : (
                    <TableRow key={m.id} className="hover:bg-muted/10 group">
                      <TableCell className="text-sm font-medium pl-5">{m.pattern}</TableCell>
                      <TableCell className="text-xs text-muted-foreground">{MATCH_TYPE_OPTIONS.find(o => o.value === m.matchType)?.label ?? m.matchType}</TableCell>
                      <TableCell>{entryBadge(m.entryType)}</TableCell>
                      <TableCell className="text-xs font-medium">{m.accountName}</TableCell>
                      <TableCell className="text-xs text-muted-foreground">{m.debitAccount}</TableCell>
                      <TableCell className="text-xs text-muted-foreground">{m.creditAccount}</TableCell>
                      <TableCell className="text-xs text-muted-foreground max-w-[120px] truncate">{m.notes ?? "—"}</TableCell>
                      <TableCell className="pr-4 text-right">
                        <div className="flex gap-1 justify-end opacity-0 group-hover:opacity-100 transition-opacity">
                          <Button variant="ghost" size="icon" className="h-7 w-7" onClick={() => startEdit(m)}><Pencil className="w-3.5 h-3.5" /></Button>
                          <Button variant="ghost" size="icon" className="h-7 w-7 text-destructive hover:text-destructive" onClick={() => deleteMapping(m.id)}><Trash2 className="w-3.5 h-3.5" /></Button>
                        </div>
                      </TableCell>
                    </TableRow>
                  )
                ))}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>

      {/* Help card */}
      <Card className="border-border/60 bg-muted/10 shadow-sm">
        <CardContent className="p-5 space-y-3">
          <p className="font-semibold text-sm">How to use Excel import</p>
          <p className="text-sm text-muted-foreground">Download the export template, fill in your mappings, and re-import. Required columns:</p>
          <div className="flex flex-wrap gap-2 text-xs font-mono">
            {["Pattern", "Match Type", "Entry Type", "Account Name", "Debit Account", "Credit Account", "Notes"].map(c => (
              <span key={c} className="bg-background border border-border rounded px-2 py-0.5">{c}</span>
            ))}
          </div>
          <p className="text-xs text-muted-foreground">Match Type: <strong>keyword</strong> (contains), <strong>exact</strong>, <strong>starts_with</strong> · Entry Type: <strong>receipt</strong>, <strong>payment</strong>, <strong>jv</strong></p>
        </CardContent>
      </Card>
    </div>
  );
}
