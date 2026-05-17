import { Router, type IRouter } from "express";
import multer from "multer";
import * as XLSX from "xlsx";
import { db } from "@workspace/db";
import { narrationMappingsTable } from "@workspace/db";
import { asc } from "drizzle-orm";
import OpenAI from "openai";

const router: IRouter = Router();
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 30 * 1024 * 1024 } });

function requireAuth(req: any, res: any, next: any) {
  if (!(req.session as any).userId) { res.status(401).json({ error: "Not authenticated" }); return; }
  next();
}

const openai = new OpenAI({
  baseURL: process.env.AI_INTEGRATIONS_OPENAI_BASE_URL,
  apiKey: process.env.AI_INTEGRATIONS_OPENAI_API_KEY ?? "sk-placeholder",
});

// ─── Column detection ─────────────────────────────────────────────────────────

const COL_PATTERNS = {
  date: ["date", "transaction date", "txn date", "value date", "posting date", "booking date", "trans date", "value dt", "tran date"],
  narration: ["narration", "description", "particulars", "remarks", "details", "transaction remarks", "narration/description", "transaction details", "chq/ref remarks", "transaction narration", "chq. no./ref.no.", "particulars/narration"],
  debit: ["debit", "dr", "dr.", "dr amount", "withdrawal", "withdrawal amount", "debit amount", "debit(inr)", "debit(rs)", "debit(₹)", "withdrawal amt"],
  credit: ["credit", "cr", "cr.", "cr amount", "deposit", "deposit amount", "credit amount", "credit(inr)", "credit(rs)", "credit(₹)", "deposit amt"],
  balance: ["balance", "running balance", "closing balance", "available balance", "book balance", "bal"],
  amount: ["amount", "transaction amount", "txn amount", "net amount"],
  type: ["type", "dr/cr", "cr/dr", "transaction type", "txn type", "debit/credit", "cr./dr."],
};

const MEMBER_COL_PATTERNS = {
  name: ["name", "member name", "owner name", "full name", "resident name", "holder name", "shareholder name", "flat owner", "member"],
  flatNo: ["flat no", "flat", "unit no", "unit", "apartment no", "apartment", "flat number", "flat/unit", "unit number", "flat no.", "flat_no", "flatno", "apt no"],
  wing: ["wing", "block", "tower", "building", "section", "area"],
  phone: ["phone", "mobile", "contact", "phone no", "mobile no", "contact no", "cell", "phone number", "mobile number"],
  email: ["email", "email id", "email address", "mail", "e-mail"],
};

function detectColumn(headers: string[], patterns: string[]): string {
  const lower = headers.map(h => h.toLowerCase().trim());
  for (const pat of patterns) {
    const idx = lower.findIndex(h => h === pat || h.includes(pat));
    if (idx >= 0) return headers[idx];
  }
  return "";
}

function detectMapping(headers: string[], patterns: Record<string, string[]>) {
  const result: Record<string, string> = {};
  for (const [key, pats] of Object.entries(patterns)) result[key] = detectColumn(headers, pats);
  return result;
}

function safeNum(val: any): number {
  if (val === null || val === undefined || val === "") return 0;
  return parseFloat(String(val).replace(/,/g, "")) || 0;
}

// ─── PDF text → structured rows ───────────────────────────────────────────────

function parsePdfText(text: string): { rows: Record<string, any>[]; headers: string[]; detectedMapping: Record<string, string> } {
  const lines = text.split("\n").map(l => l.trim()).filter(Boolean);
  const DATE_RE = /\b(\d{1,2}[\/\-]\d{1,2}[\/\-]\d{2,4}|\d{2}[A-Za-z]{3}\d{2,4})\b/;
  const AMOUNT_RE = /(?<!\d)([\d,]+(?:\.\d{1,2})?)/g;

  const rows: Record<string, any>[] = [];
  for (const line of lines) {
    const dateMatch = line.match(DATE_RE);
    if (!dateMatch) continue;
    const amountMatches = [...line.matchAll(AMOUNT_RE)].map(m => parseFloat(m[0].replace(/,/g, "")));
    const amounts = amountMatches.filter(a => a > 0);
    if (amounts.length === 0) continue;

    // Narration: text that's not date or amounts
    const narration = line
      .replace(DATE_RE, "")
      .replace(/[\d,]+(?:\.\d{1,2})?/g, "")
      .replace(/\s+/g, " ").trim();

    // Last amount is usually balance, second-to-last is transaction amount
    const balance = amounts.length >= 2 ? amounts[amounts.length - 1] : 0;
    const amount = amounts.length >= 2 ? amounts[amounts.length - 2] : amounts[0];

    rows.push({ Date: dateMatch[0], Narration: narration || line.slice(0, 60), Credit: amount, Debit: "", Balance: balance });
  }

  const headers = ["Date", "Narration", "Debit", "Credit", "Balance"];
  const detectedMapping = { date: "Date", narration: "Narration", debit: "Debit", credit: "Credit", balance: "Balance", amount: "", type: "" };
  return { rows, headers, detectedMapping };
}

// ─── Parse statement (Excel / CSV / PDF) ────────────────────────────────────

router.post("/import/parse-statement", requireAuth, upload.single("file"), async (req, res): Promise<void> => {
  if (!req.file) { res.status(400).json({ error: "No file uploaded" }); return; }

  try {
    const mime = req.file.mimetype.toLowerCase();
    const name = req.file.originalname.toLowerCase();

    // PDF
    if (mime === "application/pdf" || name.endsWith(".pdf")) {
      const pdfLib = await import("pdf-parse");
      const pdfParse = (pdfLib as any).default ?? pdfLib;
      const pdfData = await pdfParse(req.file.buffer);
      const result = parsePdfText(pdfData.text);
      res.json({ ...result, sheetNames: ["PDF"], source: "pdf" });
      return;
    }

    // Excel / CSV
    const workbook = XLSX.read(req.file.buffer, { type: "buffer", cellDates: true });
    const sheetName = workbook.SheetNames[0];
    const ws = workbook.Sheets[sheetName];
    const rawMatrix: any[][] = XLSX.utils.sheet_to_json(ws, { header: 1, defval: "" }) as any[][];

    // Find header row
    let headerRowIdx = 0;
    for (let i = 0; i < Math.min(15, rawMatrix.length); i++) {
      const row = rawMatrix[i].map((c: any) => String(c ?? "").toLowerCase().trim());
      const hasDate = row.some(c => COL_PATTERNS.date.some(p => c.includes(p)));
      const hasNar = row.some(c => COL_PATTERNS.narration.some(p => c.includes(p)));
      if (hasDate || hasNar) { headerRowIdx = i; break; }
    }

    const headers: string[] = (rawMatrix[headerRowIdx] || []).map(c => String(c ?? "").trim()).filter(Boolean);
    const dataRows: Record<string, any>[] = [];
    for (let i = headerRowIdx + 1; i < rawMatrix.length; i++) {
      const row = rawMatrix[i];
      const obj: Record<string, any> = {};
      headers.forEach((h, j) => { obj[h] = row[j] ?? ""; });
      if (headers.some(h => String(obj[h] ?? "").trim())) dataRows.push(obj);
    }

    res.json({ rows: dataRows, headers, detectedMapping: detectMapping(headers, COL_PATTERNS), sheetNames: workbook.SheetNames, source: "excel" });
  } catch (err: any) {
    res.status(400).json({ error: "Failed to parse file: " + (err.message || "Unknown error") });
  }
});

// ─── Parse image with AI Vision ───────────────────────────────────────────────

router.post("/import/parse-image", requireAuth, upload.single("file"), async (req, res): Promise<void> => {
  if (!req.file) { res.status(400).json({ error: "No file uploaded" }); return; }
  try {
    const base64 = req.file.buffer.toString("base64");
    const mime = req.file.mimetype || "image/jpeg";
    const response = await openai.chat.completions.create({
      model: "gpt-5.1",
      max_completion_tokens: 4096,
      messages: [{
        role: "user",
        content: [
          { type: "image_url", image_url: { url: `data:${mime};base64,${base64}` } },
          {
            type: "text",
            text: `Extract ALL bank transactions visible in this bank statement image.
Return a JSON array only, no other text. Each element must have exactly:
- "Date": string in DD/MM/YYYY format
- "Narration": string (full transaction description/particulars)
- "Debit": number (withdrawal amount, 0 if not applicable)
- "Credit": number (deposit amount, 0 if not applicable)
- "Balance": number (running balance, 0 if not visible)

If no transactions visible, return []. Return only valid JSON, nothing else.`,
          },
        ],
      }],
    });

    const content = response.choices[0]?.message?.content?.trim() ?? "[]";
    const match = content.match(/\[[\s\S]*\]/);
    const rows: any[] = match ? JSON.parse(match[0]) : [];
    const headers = ["Date", "Narration", "Debit", "Credit", "Balance"];
    const detectedMapping = { date: "Date", narration: "Narration", debit: "Debit", credit: "Credit", balance: "Balance", amount: "", type: "" };
    res.json({ rows, headers, detectedMapping, sheetNames: ["AI Parsed"], source: "ai", rowCount: rows.length });
  } catch (err: any) {
    res.status(500).json({ error: "AI image parsing failed: " + (err.message || "Unknown error") });
  }
});

// ─── Parse member master ──────────────────────────────────────────────────────

router.post("/import/parse-member-master", requireAuth, upload.single("file"), (req, res): void => {
  if (!req.file) { res.status(400).json({ error: "No file uploaded" }); return; }
  try {
    const workbook = XLSX.read(req.file.buffer, { type: "buffer" });
    const ws = workbook.Sheets[workbook.SheetNames[0]];
    const rawMatrix: any[][] = XLSX.utils.sheet_to_json(ws, { header: 1, defval: "" }) as any[][];
    let headerRowIdx = 0;
    for (let i = 0; i < Math.min(10, rawMatrix.length); i++) {
      const row = rawMatrix[i].map((c: any) => String(c ?? "").toLowerCase().trim());
      if (row.some(c => MEMBER_COL_PATTERNS.name.some(p => c.includes(p))) || row.some(c => MEMBER_COL_PATTERNS.flatNo.some(p => c.includes(p)))) {
        headerRowIdx = i; break;
      }
    }
    const headers: string[] = (rawMatrix[headerRowIdx] || []).map(c => String(c ?? "").trim()).filter(Boolean);
    const dataRows: Record<string, any>[] = [];
    for (let i = headerRowIdx + 1; i < rawMatrix.length; i++) {
      const row = rawMatrix[i];
      const obj: Record<string, any> = {};
      headers.forEach((h, j) => { obj[h] = row[j] ?? ""; });
      if (headers.some(h => String(obj[h] ?? "").trim())) dataRows.push(obj);
    }
    res.json({ rows: dataRows, headers, detectedMapping: detectMapping(headers, MEMBER_COL_PATTERNS as any) });
  } catch {
    res.status(400).json({ error: "Failed to parse member master file." });
  }
});

// ─── Predict entries (with narration mapping + receipt/payment classification) ─

const JV_RULES: Array<{ keywords: string[]; debitAccount: string; creditAccount: string; label: string }> = [
  { keywords: ["salary", "security", "watchman", "guard"], debitAccount: "Security Expense", creditAccount: "Bank A/c", label: "Security salary" },
  { keywords: ["electricity", "light bill", "electric", "power", "mseb", "torrent"], debitAccount: "Electricity Expense", creditAccount: "Bank A/c", label: "Electricity" },
  { keywords: ["water", "water charges", "jal"], debitAccount: "Water Charges", creditAccount: "Bank A/c", label: "Water charges" },
  { keywords: ["repair", "plumber", "plumbing", "maintenance work", "carpenter", "electrician"], debitAccount: "Repair & Maintenance", creditAccount: "Bank A/c", label: "Repair & maintenance" },
  { keywords: ["maintenance received", "member transfer", "maintenance fees", "society charges", "monthly maintenance"], debitAccount: "Bank A/c", creditAccount: "Maintenance Received", label: "Maintenance received" },
  { keywords: ["insurance"], debitAccount: "Insurance Expense", creditAccount: "Bank A/c", label: "Insurance" },
  { keywords: ["audit", "ca fees", "accounting"], debitAccount: "Audit Fees", creditAccount: "Bank A/c", label: "Audit fees" },
  { keywords: ["internet", "broadband", "wifi"], debitAccount: "Internet Expense", creditAccount: "Bank A/c", label: "Internet expense" },
  { keywords: ["garden", "gardening", "horticulture"], debitAccount: "Garden Maintenance", creditAccount: "Bank A/c", label: "Garden maintenance" },
  { keywords: ["lift", "elevator"], debitAccount: "Lift Maintenance", creditAccount: "Bank A/c", label: "Lift maintenance" },
  { keywords: ["cleaning", "housekeeping", "sweeper", "sweeping"], debitAccount: "Cleaning Expense", creditAccount: "Bank A/c", label: "Cleaning expense" },
  { keywords: ["petrol", "fuel", "diesel"], debitAccount: "Vehicle Expense", creditAccount: "Bank A/c", label: "Fuel expense" },
  { keywords: ["bank charges", "bank fee", "service charge"], debitAccount: "Bank Charges", creditAccount: "Bank A/c", label: "Bank charges" },
  { keywords: ["painting", "paint"], debitAccount: "Painting Expense", creditAccount: "Bank A/c", label: "Painting expense" },
  { keywords: ["pump", "motor"], debitAccount: "Pump Maintenance", creditAccount: "Bank A/c", label: "Pump maintenance" },
  { keywords: ["pest", "fumigation"], debitAccount: "Pest Control", creditAccount: "Bank A/c", label: "Pest control" },
  { keywords: ["stationery", "printing"], debitAccount: "Stationery Expense", creditAccount: "Bank A/c", label: "Stationery" },
  { keywords: ["tax", "property tax", "gst"], debitAccount: "Taxes & Duties", creditAccount: "Bank A/c", label: "Taxes" },
];

router.post("/import/predict-entries", requireAuth, async (req, res): Promise<void> => {
  const { rows } = req.body as { rows: Array<{ date: string; narration: string; debitAmount: number; creditAmount: number }> };
  const mappings = await db.select().from(narrationMappingsTable).orderBy(asc(narrationMappingsTable.createdAt));

  const predictions = rows.map((row, i) => {
    const lower = row.narration.toLowerCase();
    const isCredit = (row.creditAmount ?? 0) > 0;
    const amount = isCredit ? row.creditAmount : row.debitAmount;
    const dateClean = (row.date ?? "").replace(/-/g, "");

    // 1. Check saved narration mappings first
    for (const m of mappings) {
      const pat = m.pattern.toLowerCase();
      let matched = false;
      if (m.matchType === "exact") matched = lower === pat;
      else if (m.matchType === "starts_with") matched = lower.startsWith(pat);
      else matched = lower.includes(pat);

      if (matched) {
        const prefix = m.entryType === "receipt" ? "RCP" : m.entryType === "payment" ? "PAY" : "JV";
        return {
          enabled: true, date: row.date, amount, sourceNarration: row.narration,
          voucherNo: `${prefix}-${dateClean}-${String(i + 1).padStart(3, "0")}`,
          entryType: m.entryType, accountName: m.accountName,
          debitAccount: m.debitAccount, creditAccount: m.creditAccount,
          narration: row.narration, mappingId: m.id,
        };
      }
    }

    // 2. Auto-classify by credit/debit
    if (isCredit) {
      // Receipt: incoming payment
      const isMaintenanceRelated = ["maintenance", "member", "society", "charges", "flat", "wing", "apt"].some(kw => lower.includes(kw));
      return {
        enabled: true, date: row.date, amount, sourceNarration: row.narration,
        voucherNo: `RCP-${dateClean}-${String(i + 1).padStart(3, "0")}`,
        entryType: "receipt", accountName: "Maintenance Received",
        debitAccount: "Bank A/c",
        creditAccount: isMaintenanceRelated ? "Maintenance Received" : "Other Receipts",
        narration: row.narration, mappingId: undefined,
      };
    }

    // 3. Check JV_RULES for debit (payment)
    for (const rule of JV_RULES) {
      if (rule.keywords.some(kw => lower.includes(kw))) {
        return {
          enabled: true, date: row.date, amount, sourceNarration: row.narration,
          voucherNo: `PAY-${dateClean}-${String(i + 1).padStart(3, "0")}`,
          entryType: "payment", accountName: rule.label,
          debitAccount: rule.debitAccount, creditAccount: rule.creditAccount,
          narration: row.narration, mappingId: undefined,
        };
      }
    }

    // 4. Default payment
    return {
      enabled: true, date: row.date, amount, sourceNarration: row.narration,
      voucherNo: `PAY-${dateClean}-${String(i + 1).padStart(3, "0")}`,
      entryType: "payment", accountName: "Miscellaneous Expense",
      debitAccount: "Miscellaneous Expense", creditAccount: "Bank A/c",
      narration: row.narration, mappingId: undefined,
    };
  });

  res.json(predictions);
});

// ─── Generate output Excel ────────────────────────────────────────────────────

router.post("/import/generate-excel", requireAuth, (req, res): void => {
  try {
    const { rows, entryRows, customColumns } = req.body as {
      rows: Array<{
        date: string; narration: string; debitAmount: number; creditAmount: number;
        memberName: string; flatNo: string; wing: string; paymentMode: string; bankRef: string;
      }>;
      entryRows: Array<{
        date: string; voucherNo: string; entryType: string; debitAccount: string;
        creditAccount: string; narration: string; amount: number; sourceNarration: string;
      }>;
      customColumns?: Array<{ name: string; value: string }>;
    };

    const wb = XLSX.utils.book_new();

    // ── Transactions sheet ──
    const txCols = ["Sr No", "Date", "Receipt No", "Wing", "Flat No", "Member Name", "Cr Amount (₹)", "Dr Amount (₹)", "Payment Mode", "Narration / Particulars", "Bank Ref / Cheque No"];
    const customColNames = (customColumns ?? []).map(c => c.name);
    const txHeader = [...txCols, ...customColNames];
    const txData = rows.map((r, i) => {
      const base = [
        i + 1, r.date, `RCP-${String(i + 1).padStart(4, "0")}`,
        r.wing || "", r.flatNo || "", r.memberName || "",
        r.creditAmount || "", r.debitAmount || "",
        r.paymentMode || "", r.narration || "", r.bankRef || "",
      ];
      const extras = (customColumns ?? []).map(c => {
        if (c.value === "{memberName}") return r.memberName;
        if (c.value === "{flatNo}") return r.flatNo;
        if (c.value === "{wing}") return r.wing;
        if (c.value === "{paymentMode}") return r.paymentMode;
        if (c.value === "{bankRef}") return r.bankRef;
        if (c.value === "{narration}") return r.narration;
        if (c.value === "{date}") return r.date;
        return c.value;
      });
      return [...base, ...extras];
    });
    const txWs = XLSX.utils.aoa_to_sheet([txHeader, ...txData]);
    txWs["!cols"] = txHeader.map((_, ci) => ({ wch: ci < 6 ? 12 : ci < 9 ? 14 : 44 }));
    XLSX.utils.book_append_sheet(wb, txWs, "Transactions");

    // ── Receipt Entries sheet ──
    const receipts = (entryRows ?? []).filter(e => e.entryType === "receipt");
    if (receipts.length) {
      const rcpHeader = ["Date", "Receipt No", "Debit A/c", "Credit A/c", "Narration", "Amount (₹)", "Source Narration"];
      const rcpData = receipts.map(e => [e.date, e.voucherNo, e.debitAccount, e.creditAccount, e.narration, e.amount, e.sourceNarration]);
      const rcpWs = XLSX.utils.aoa_to_sheet([rcpHeader, ...rcpData]);
      rcpWs["!cols"] = [{ wch: 14 }, { wch: 18 }, { wch: 26 }, { wch: 26 }, { wch: 44 }, { wch: 14 }, { wch: 44 }];
      XLSX.utils.book_append_sheet(wb, rcpWs, "Receipt Entries");
    }

    // ── Payment Entries sheet ──
    const payments = (entryRows ?? []).filter(e => e.entryType === "payment");
    if (payments.length) {
      const payHeader = ["Date", "Voucher No", "Debit A/c", "Credit A/c", "Narration", "Amount (₹)", "Source Narration"];
      const payData = payments.map(e => [e.date, e.voucherNo, e.debitAccount, e.creditAccount, e.narration, e.amount, e.sourceNarration]);
      const payWs = XLSX.utils.aoa_to_sheet([payHeader, ...payData]);
      payWs["!cols"] = [{ wch: 14 }, { wch: 18 }, { wch: 26 }, { wch: 26 }, { wch: 44 }, { wch: 14 }, { wch: 44 }];
      XLSX.utils.book_append_sheet(wb, payWs, "Payment Entries");
    }

    // ── JV Entries sheet ──
    const jvs = (entryRows ?? []).filter(e => e.entryType === "jv");
    if (jvs.length) {
      const jvHeader = ["Date", "Voucher No", "Debit A/c", "Credit A/c", "Narration", "Amount (₹)", "Source Narration"];
      const jvData = jvs.map(e => [e.date, e.voucherNo, e.debitAccount, e.creditAccount, e.narration, e.amount, e.sourceNarration]);
      const jvWs = XLSX.utils.aoa_to_sheet([jvHeader, ...jvData]);
      jvWs["!cols"] = [{ wch: 14 }, { wch: 18 }, { wch: 26 }, { wch: 26 }, { wch: 44 }, { wch: 14 }, { wch: 44 }];
      XLSX.utils.book_append_sheet(wb, jvWs, "JV Entries");
    }

    const buf = XLSX.write(wb, { type: "buffer", bookType: "xlsx" });
    res.setHeader("Content-Type", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
    res.setHeader("Content-Disposition", `attachment; filename="esociety_import_${Date.now()}.xlsx"`);
    res.send(buf);
  } catch (err: any) {
    res.status(500).json({ error: "Failed to generate Excel: " + err.message });
  }
});

export default router;
