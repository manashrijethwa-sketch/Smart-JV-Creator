import { Router, type IRouter } from "express";
import multer from "multer";
import * as XLSX from "xlsx";
import { db } from "@workspace/db";
import { narrationMappingsTable } from "@workspace/db";
import { eq, asc } from "drizzle-orm";

const router: IRouter = Router();
const upload = multer({ storage: multer.memoryStorage() });

function requireAuth(req: any, res: any, next: any) {
  if (!(req.session as any).userId) { res.status(401).json({ error: "Not authenticated" }); return; }
  next();
}

function serializeMapping(m: any) {
  return { ...m, createdAt: m.createdAt instanceof Date ? m.createdAt.toISOString() : m.createdAt };
}

router.get("/narration-mappings/export", requireAuth, async (_req, res): Promise<void> => {
  const mappings = await db.select().from(narrationMappingsTable).orderBy(asc(narrationMappingsTable.createdAt));
  const data = [
    ["Pattern", "Match Type", "Entry Type", "Account Name", "Debit Account", "Credit Account", "Notes"],
    ...mappings.map(m => [m.pattern, m.matchType, m.entryType, m.accountName, m.debitAccount, m.creditAccount, m.notes ?? ""]),
  ];
  const wb = XLSX.utils.book_new();
  const ws = XLSX.utils.aoa_to_sheet(data);
  ws["!cols"] = [{ wch: 32 }, { wch: 14 }, { wch: 12 }, { wch: 26 }, { wch: 26 }, { wch: 26 }, { wch: 32 }];
  XLSX.utils.book_append_sheet(wb, ws, "Narration Mappings");
  const buf = XLSX.write(wb, { type: "buffer", bookType: "xlsx" });
  res.setHeader("Content-Type", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
  res.setHeader("Content-Disposition", "attachment; filename=\"narration_mappings.xlsx\"");
  res.send(buf);
});

router.post("/narration-mappings/import", requireAuth, upload.single("file"), async (req, res): Promise<void> => {
  if (!req.file) { res.status(400).json({ error: "No file" }); return; }
  try {
    const wb = XLSX.read(req.file.buffer, { type: "buffer" });
    const ws = wb.Sheets[wb.SheetNames[0]];
    const rows = XLSX.utils.sheet_to_json(ws) as any[];
    let count = 0;
    for (const row of rows) {
      const pattern = String(row["Pattern"] ?? row["pattern"] ?? "").trim();
      const accountName = String(row["Account Name"] ?? row["account_name"] ?? "").trim();
      const debitAccount = String(row["Debit Account"] ?? row["debit_account"] ?? "").trim();
      const creditAccount = String(row["Credit Account"] ?? row["credit_account"] ?? "").trim();
      if (!pattern || !accountName || !debitAccount || !creditAccount) continue;
      await db.insert(narrationMappingsTable).values({
        pattern,
        matchType: String(row["Match Type"] ?? row["match_type"] ?? "keyword").toLowerCase().trim(),
        entryType: String(row["Entry Type"] ?? row["entry_type"] ?? "jv").toLowerCase().trim(),
        accountName, debitAccount, creditAccount,
        notes: String(row["Notes"] ?? row["notes"] ?? "").trim() || null,
      });
      count++;
    }
    res.json({ imported: count });
  } catch {
    res.status(400).json({ error: "Failed to parse Excel file" });
  }
});

router.get("/narration-mappings", requireAuth, async (_req, res): Promise<void> => {
  const mappings = await db.select().from(narrationMappingsTable).orderBy(asc(narrationMappingsTable.createdAt));
  res.json(mappings.map(serializeMapping));
});

router.post("/narration-mappings", requireAuth, async (req, res): Promise<void> => {
  const { pattern, matchType, entryType, accountName, debitAccount, creditAccount, notes } = req.body;
  if (!pattern || !accountName || !debitAccount || !creditAccount) {
    res.status(400).json({ error: "pattern, accountName, debitAccount, creditAccount are required" });
    return;
  }
  const [row] = await db.insert(narrationMappingsTable).values({
    pattern, matchType: matchType ?? "keyword", entryType: entryType ?? "jv",
    accountName, debitAccount, creditAccount, notes: notes || null,
  }).returning();
  res.status(201).json(serializeMapping(row));
});

router.put("/narration-mappings/:id", requireAuth, async (req, res): Promise<void> => {
  const id = parseInt(req.params.id);
  const { pattern, matchType, entryType, accountName, debitAccount, creditAccount, notes } = req.body;
  const [row] = await db.update(narrationMappingsTable).set({
    pattern, matchType, entryType, accountName, debitAccount, creditAccount, notes: notes || null,
  }).where(eq(narrationMappingsTable.id, id)).returning();
  if (!row) { res.status(404).json({ error: "Not found" }); return; }
  res.json(serializeMapping(row));
});

router.delete("/narration-mappings/:id", requireAuth, async (req, res): Promise<void> => {
  const id = parseInt(req.params.id);
  await db.delete(narrationMappingsTable).where(eq(narrationMappingsTable.id, id));
  res.json({ ok: true });
});

export default router;
