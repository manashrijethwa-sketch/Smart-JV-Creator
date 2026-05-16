import { Router, type IRouter } from "express";
import multer from "multer";
import * as XLSX from "xlsx";

const router: IRouter = Router();
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 20 * 1024 * 1024 } });

function requireAuth(req: any, res: any, next: any) {
  if (!(req.session as any).userId) {
    res.status(401).json({ error: "Not authenticated" });
    return;
  }
  next();
}

// ─── Column detection helpers ─────────────────────────────────────────────────

const COL_PATTERNS = {
  date: ["date", "transaction date", "txn date", "value date", "posting date", "booking date", "trans date"],
  narration: ["narration", "description", "particulars", "remarks", "details", "transaction remarks", "narration/description", "transaction details", "chq/ref remarks", "transaction narration"],
  debit: ["debit", "dr", "dr.", "dr amount", "withdrawal", "withdrawal amount", "debit amount", "debit(inr)", "debit(rs)", "debit(₹)"],
  credit: ["credit", "cr", "cr.", "cr amount", "deposit", "deposit amount", "credit amount", "credit(inr)", "credit(rs)", "credit(₹)"],
  balance: ["balance", "running balance", "closing balance", "available balance", "book balance"],
  amount: ["amount", "transaction amount", "txn amount", "net amount"],
  type: ["type", "dr/cr", "cr/dr", "transaction type", "txn type", "debit/credit"],
};

const MEMBER_COL_PATTERNS = {
  name: ["name", "member name", "owner name", "full name", "resident name", "holder name", "shareholder name", "flat owner"],
  flatNo: ["flat no", "flat", "unit no", "unit", "apartment no", "apartment", "flat number", "flat/unit", "unit number", "flat no.", "flat_no", "flatno"],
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

function detectMapping(headers: string[], patterns: typeof COL_PATTERNS) {
  const result: Record<string, string> = {};
  for (const [key, pats] of Object.entries(patterns)) {
    result[key] = detectColumn(headers, pats);
  }
  return result;
}

function safeNum(val: any): number {
  if (val === null || val === undefined || val === "") return 0;
  const s = String(val).replace(/,/g, "").trim();
  return parseFloat(s) || 0;
}

// ─── Parse bank statement ─────────────────────────────────────────────────────

router.post("/import/parse-statement", requireAuth, upload.single("file"), (req, res): void => {
  if (!req.file) {
    res.status(400).json({ error: "No file uploaded" });
    return;
  }

  try {
    const workbook = XLSX.read(req.file.buffer, { type: "buffer", cellDates: true });
    const sheetName = workbook.SheetNames[0];
    const ws = workbook.Sheets[sheetName];

    // Try to find the header row — scan first 15 rows
    let headerRowIdx = 0;
    const rawMatrix: any[][] = XLSX.utils.sheet_to_json(ws, { header: 1, defval: "" }) as any[][];

    for (let i = 0; i < Math.min(15, rawMatrix.length); i++) {
      const row = rawMatrix[i].map((c: any) => String(c ?? "").toLowerCase().trim());
      const hasDateLike = row.some(c => COL_PATTERNS.date.some(p => c.includes(p)));
      const hasNarrationLike = row.some(c => COL_PATTERNS.narration.some(p => c.includes(p)));
      if (hasDateLike || hasNarrationLike) {
        headerRowIdx = i;
        break;
      }
    }

    const headers: string[] = (rawMatrix[headerRowIdx] || []).map(c => String(c ?? "").trim()).filter(Boolean);
    const dataRows: Record<string, any>[] = [];
    for (let i = headerRowIdx + 1; i < rawMatrix.length; i++) {
      const row = rawMatrix[i];
      const obj: Record<string, any> = {};
      headers.forEach((h, j) => { obj[h] = row[j] ?? ""; });
      // Skip completely empty rows
      if (headers.some(h => String(obj[h] ?? "").trim())) {
        dataRows.push(obj);
      }
    }

    const detectedMapping = detectMapping(headers, COL_PATTERNS);

    res.json({ rows: dataRows, headers, detectedMapping, sheetNames: workbook.SheetNames });
  } catch (err) {
    res.status(400).json({ error: "Failed to parse file. Please use a valid .xlsx or .xls file." });
  }
});

// ─── Parse member master ──────────────────────────────────────────────────────

router.post("/import/parse-member-master", requireAuth, upload.single("file"), (req, res): void => {
  if (!req.file) {
    res.status(400).json({ error: "No file uploaded" });
    return;
  }

  try {
    const workbook = XLSX.read(req.file.buffer, { type: "buffer" });
    const sheetName = workbook.SheetNames[0];
    const ws = workbook.Sheets[sheetName];

    const rawMatrix: any[][] = XLSX.utils.sheet_to_json(ws, { header: 1, defval: "" }) as any[][];
    let headerRowIdx = 0;
    for (let i = 0; i < Math.min(10, rawMatrix.length); i++) {
      const row = rawMatrix[i].map((c: any) => String(c ?? "").toLowerCase().trim());
      const hasNameLike = row.some(c => MEMBER_COL_PATTERNS.name.some(p => c.includes(p)));
      const hasFlatLike = row.some(c => MEMBER_COL_PATTERNS.flatNo.some(p => c.includes(p)));
      if (hasNameLike || hasFlatLike) {
        headerRowIdx = i;
        break;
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

    const detectedMapping = detectMapping(headers, MEMBER_COL_PATTERNS as any);

    res.json({ rows: dataRows, headers, detectedMapping });
  } catch (err) {
    res.status(400).json({ error: "Failed to parse member master file." });
  }
});

// ─── Generate output Excel ────────────────────────────────────────────────────

router.post("/import/generate-excel", requireAuth, (req, res): void => {
  try {
    const { rows, jvRows } = req.body as {
      rows: Array<{
        date: string; narration: string; debitAmount: number; creditAmount: number;
        memberName: string; flatNo: string; wing: string; paymentMode: string; bankRef: string;
      }>;
      jvRows: Array<{
        date: string; voucherNo: string; debitAccount: string; creditAccount: string;
        narration: string; amount: number; sourceNarration: string;
      }>;
    };

    const wb = XLSX.utils.book_new();

    // ── Sheet 1: Transactions (e-Society Manager format) ──
    const txHeader = [
      "Sr No", "Date", "Receipt No", "Wing", "Flat No", "Member Name",
      "Cr Amount (₹)", "Dr Amount (₹)", "Payment Mode", "Narration / Particulars", "Bank Ref / Cheque No",
    ];
    const txData = rows.map((r, i) => [
      i + 1,
      r.date,
      `RCP-${String(i + 1).padStart(4, "0")}`,
      r.wing || "",
      r.flatNo || "",
      r.memberName || "",
      r.creditAmount || "",
      r.debitAmount || "",
      r.paymentMode || "",
      r.narration || "",
      r.bankRef || "",
    ]);

    const txWs = XLSX.utils.aoa_to_sheet([txHeader, ...txData]);
    txWs["!cols"] = [
      { wch: 7 }, { wch: 14 }, { wch: 12 }, { wch: 8 }, { wch: 10 }, { wch: 24 },
      { wch: 14 }, { wch: 14 }, { wch: 14 }, { wch: 44 }, { wch: 22 },
    ];
    // Style header row dark green
    const range = XLSX.utils.decode_range(txWs["!ref"] || "A1");
    for (let C = range.s.c; C <= range.e.c; C++) {
      const cell = XLSX.utils.encode_cell({ r: 0, c: C });
      if (!txWs[cell]) continue;
      txWs[cell].s = { font: { bold: true, color: { rgb: "FFFFFF" } }, fill: { fgColor: { rgb: "1A4A3A" } } };
    }
    XLSX.utils.book_append_sheet(wb, txWs, "Transactions");

    // ── Sheet 2: JV Entries ──
    if (jvRows?.length) {
      const jvHeader = ["Date", "Voucher No", "Debit Account", "Credit Account", "Narration", "Amount (₹)", "Source Narration"];
      const jvData = jvRows.map(j => [
        j.date, j.voucherNo, j.debitAccount, j.creditAccount, j.narration, j.amount, j.sourceNarration,
      ]);
      const jvWs = XLSX.utils.aoa_to_sheet([jvHeader, ...jvData]);
      jvWs["!cols"] = [
        { wch: 14 }, { wch: 20 }, { wch: 28 }, { wch: 28 }, { wch: 44 }, { wch: 14 }, { wch: 44 },
      ];
      XLSX.utils.book_append_sheet(wb, jvWs, "JV Entries");
    }

    const buf = XLSX.write(wb, { type: "buffer", bookType: "xlsx" });
    res.setHeader("Content-Type", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
    res.setHeader("Content-Disposition", `attachment; filename="esociety_import_${Date.now()}.xlsx"`);
    res.send(buf);
  } catch (err) {
    res.status(500).json({ error: "Failed to generate Excel." });
  }
});

export default router;
