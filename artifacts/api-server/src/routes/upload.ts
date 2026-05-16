import { Router, type IRouter } from "express";
import multer from "multer";
import * as XLSX from "xlsx";

const router: IRouter = Router();
const upload = multer({ storage: multer.memoryStorage() });

function requireAuth(req: any, res: any, next: any) {
  if (!(req.session as any).userId) {
    res.status(401).json({ error: "Not authenticated" });
    return;
  }
  next();
}

router.post("/upload/bank-statement", requireAuth, upload.single("file"), (req, res): void => {
  if (!req.file) {
    res.status(400).json({ error: "No file uploaded" });
    return;
  }

  try {
    const workbook = XLSX.read(req.file.buffer, { type: "buffer" });
    const sheetName = workbook.SheetNames[0];
    const worksheet = workbook.Sheets[sheetName];
    const rows: any[] = XLSX.utils.sheet_to_json(worksheet, { defval: "" });

    // Try to normalize the column names
    const normalized = rows.map((row, i) => {
      // Common column name variations
      const dateVal = row["Date"] || row["date"] || row["DATE"] || row["Transaction Date"] || row["TXN Date"] || "";
      const narrationVal = row["Narration"] || row["narration"] || row["Description"] || row["description"] || row["NARRATION"] || row["Particulars"] || row["particulars"] || "";
      const amountVal = row["Amount"] || row["amount"] || row["Debit"] || row["Credit"] || row["AMOUNT"] || row["Transaction Amount"] || 0;
      const typeVal = row["Type"] || row["type"] || row["Dr/Cr"] || "";

      return {
        rowIndex: i + 1,
        date: String(dateVal).trim(),
        narration: String(narrationVal).trim(),
        amount: parseFloat(String(amountVal).replace(/,/g, "")) || 0,
        type: String(typeVal).trim(),
        raw: row,
      };
    }).filter(r => r.narration && r.amount);

    res.json({
      rows: normalized,
      totalRows: normalized.length,
      headers: Object.keys(rows[0] || {}),
    });
  } catch (err) {
    res.status(400).json({ error: "Failed to parse Excel file. Please ensure it is a valid .xlsx or .xls file." });
  }
});

export default router;
