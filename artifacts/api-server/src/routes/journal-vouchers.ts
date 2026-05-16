import { Router, type IRouter } from "express";
import { db, journalVouchersTable } from "@workspace/db";
import { eq, desc } from "drizzle-orm";
import {
  CreateJournalVoucherBody,
  UpdateJournalVoucherBody,
  GetJournalVoucherParams,
  UpdateJournalVoucherParams,
  DeleteJournalVoucherParams,
  BulkCreateJournalVouchersBody,
  PredictJournalVouchersBody,
} from "@workspace/api-zod";

const router: IRouter = Router();

function requireAuth(req: any, res: any, next: any) {
  if (!(req.session as any).userId) {
    res.status(401).json({ error: "Not authenticated" });
    return;
  }
  next();
}

// JV keyword prediction rules
const JV_RULES: Array<{ keywords: string[]; debitAccount: string; creditAccount: string; label: string }> = [
  { keywords: ["salary", "security", "watchman", "guard"], debitAccount: "Security Expense", creditAccount: "Bank", label: "Security salary" },
  { keywords: ["electricity", "light bill", "electric", "power"], debitAccount: "Electricity Expense", creditAccount: "Bank", label: "Electricity expense" },
  { keywords: ["water", "water charges", "jal"], debitAccount: "Water Charges", creditAccount: "Bank", label: "Water charges" },
  { keywords: ["repair", "plumber", "plumbing", "maintenance", "carpenter", "electrician"], debitAccount: "Repair & Maintenance", creditAccount: "Bank", label: "Repair & maintenance" },
  { keywords: ["maintenance received", "member transfer", "maintenance fees", "society charges"], debitAccount: "Bank", creditAccount: "Maintenance Received", label: "Maintenance received" },
  { keywords: ["insurance"], debitAccount: "Insurance Expense", creditAccount: "Bank", label: "Insurance" },
  { keywords: ["audit", "ca fees", "accounting"], debitAccount: "Audit Fees", creditAccount: "Bank", label: "Audit fees" },
  { keywords: ["internet", "broadband", "wifi"], debitAccount: "Internet Expense", creditAccount: "Bank", label: "Internet expense" },
  { keywords: ["garden", "gardening", "horticulture"], debitAccount: "Garden Maintenance", creditAccount: "Bank", label: "Garden maintenance" },
  { keywords: ["lift", "elevator"], debitAccount: "Lift Maintenance", creditAccount: "Bank", label: "Lift maintenance" },
  { keywords: ["cleaning", "housekeeping", "sweeper"], debitAccount: "Cleaning Expense", creditAccount: "Bank", label: "Cleaning expense" },
  { keywords: ["petrol", "fuel", "diesel"], debitAccount: "Vehicle Expense", creditAccount: "Bank", label: "Fuel expense" },
  { keywords: ["bank charges", "bank fee", "service charge"], debitAccount: "Bank Charges", creditAccount: "Bank", label: "Bank charges" },
  { keywords: ["painting", "paint"], debitAccount: "Painting Expense", creditAccount: "Bank", label: "Painting expense" },
  { keywords: ["pump", "motor"], debitAccount: "Pump Maintenance", creditAccount: "Bank", label: "Pump maintenance" },
];

function predictJVEntry(narration: string, date: string, amount: number, index: number) {
  const lower = narration.toLowerCase();
  const voucherNo = `JV-${date.replace(/-/g, "")}-${String(index + 1).padStart(3, "0")}`;

  for (const rule of JV_RULES) {
    if (rule.keywords.some(kw => lower.includes(kw))) {
      // Generate a clean narration
      let cleanNarration = narration;

      // Try to generate a descriptive narration based on keyword match
      if (lower.includes("salary") && (lower.includes("security") || lower.includes("watchman") || lower.includes("guard"))) {
        const monthMatch = lower.match(/january|february|march|april|may|june|july|august|september|october|november|december|jan|feb|mar|apr|jun|jul|aug|sep|oct|nov|dec/i);
        const month = monthMatch ? monthMatch[0] : "";
        // Try to extract name from narration
        cleanNarration = month
          ? `Paid security salary for ${month} month`
          : `Paid security salary`;
      } else if (lower.includes("electricity") || lower.includes("electric") || lower.includes("light bill")) {
        cleanNarration = "Paid electricity bill";
      } else if (lower.includes("water")) {
        cleanNarration = "Paid water charges";
      } else if (lower.includes("repair") || lower.includes("plumber")) {
        cleanNarration = "Paid for repair & maintenance";
      } else if (lower.includes("maintenance received") || lower.includes("member transfer")) {
        cleanNarration = "Maintenance received from member";
      }

      return {
        date,
        voucherNo,
        debitAccount: rule.debitAccount,
        creditAccount: rule.creditAccount,
        narration: cleanNarration,
        amount,
        sourceNarration: narration,
      };
    }
  }

  // Default / unclassified
  return {
    date,
    voucherNo,
    debitAccount: "Miscellaneous Expense",
    creditAccount: "Bank",
    narration: narration,
    amount,
    sourceNarration: narration,
  };
}

router.get("/journal-vouchers", requireAuth, async (_req, res): Promise<void> => {
  const vouchers = await db.select().from(journalVouchersTable).orderBy(desc(journalVouchersTable.createdAt));
  res.json(vouchers.map(v => ({
    ...v,
    amount: parseFloat(v.amount),
    createdAt: v.createdAt.toISOString(),
  })));
});

router.post("/journal-vouchers/bulk", requireAuth, async (req, res): Promise<void> => {
  const parsed = BulkCreateJournalVouchersBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }

  const insertData = parsed.data.vouchers.map(v => ({
    date: v.date,
    voucherNo: v.voucherNo,
    debitAccount: v.debitAccount,
    creditAccount: v.creditAccount,
    narration: v.narration,
    amount: v.amount.toString(),
    sourceNarration: v.sourceNarration ?? null,
  }));

  const vouchers = await db.insert(journalVouchersTable).values(insertData).returning();
  res.status(201).json(vouchers.map(v => ({
    ...v,
    amount: parseFloat(v.amount),
    createdAt: v.createdAt.toISOString(),
  })));
});

router.post("/journal-vouchers/predict", requireAuth, async (req, res): Promise<void> => {
  const parsed = PredictJournalVouchersBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }

  const predictions = parsed.data.rows.map((row, i) =>
    predictJVEntry(row.narration, row.date, row.amount, i)
  );

  res.json(predictions);
});

router.post("/journal-vouchers", requireAuth, async (req, res): Promise<void> => {
  const parsed = CreateJournalVoucherBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }

  const [voucher] = await db.insert(journalVouchersTable).values({
    date: parsed.data.date,
    voucherNo: parsed.data.voucherNo,
    debitAccount: parsed.data.debitAccount,
    creditAccount: parsed.data.creditAccount,
    narration: parsed.data.narration,
    amount: parsed.data.amount.toString(),
    sourceNarration: parsed.data.sourceNarration ?? null,
  }).returning();

  res.status(201).json({
    ...voucher,
    amount: parseFloat(voucher.amount),
    createdAt: voucher.createdAt.toISOString(),
  });
});

router.get("/journal-vouchers/:id", requireAuth, async (req, res): Promise<void> => {
  const params = GetJournalVoucherParams.safeParse({ id: parseInt(Array.isArray(req.params.id) ? req.params.id[0] : req.params.id, 10) });
  if (!params.success) {
    res.status(400).json({ error: params.error.message });
    return;
  }

  const [voucher] = await db.select().from(journalVouchersTable).where(eq(journalVouchersTable.id, params.data.id));
  if (!voucher) {
    res.status(404).json({ error: "Journal voucher not found" });
    return;
  }

  res.json({
    ...voucher,
    amount: parseFloat(voucher.amount),
    createdAt: voucher.createdAt.toISOString(),
  });
});

router.patch("/journal-vouchers/:id", requireAuth, async (req, res): Promise<void> => {
  const params = UpdateJournalVoucherParams.safeParse({ id: parseInt(Array.isArray(req.params.id) ? req.params.id[0] : req.params.id, 10) });
  if (!params.success) {
    res.status(400).json({ error: params.error.message });
    return;
  }

  const parsed = UpdateJournalVoucherBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }

  const updateData: Record<string, any> = {};
  if (parsed.data.date !== undefined) updateData.date = parsed.data.date;
  if (parsed.data.voucherNo !== undefined) updateData.voucherNo = parsed.data.voucherNo;
  if (parsed.data.debitAccount !== undefined) updateData.debitAccount = parsed.data.debitAccount;
  if (parsed.data.creditAccount !== undefined) updateData.creditAccount = parsed.data.creditAccount;
  if (parsed.data.narration !== undefined) updateData.narration = parsed.data.narration;
  if (parsed.data.amount !== undefined) updateData.amount = parsed.data.amount.toString();

  const [voucher] = await db.update(journalVouchersTable).set(updateData).where(eq(journalVouchersTable.id, params.data.id)).returning();
  if (!voucher) {
    res.status(404).json({ error: "Journal voucher not found" });
    return;
  }

  res.json({
    ...voucher,
    amount: parseFloat(voucher.amount),
    createdAt: voucher.createdAt.toISOString(),
  });
});

router.delete("/journal-vouchers/:id", requireAuth, async (req, res): Promise<void> => {
  const params = DeleteJournalVoucherParams.safeParse({ id: parseInt(Array.isArray(req.params.id) ? req.params.id[0] : req.params.id, 10) });
  if (!params.success) {
    res.status(400).json({ error: params.error.message });
    return;
  }

  await db.delete(journalVouchersTable).where(eq(journalVouchersTable.id, params.data.id));
  res.sendStatus(204);
});

export default router;
