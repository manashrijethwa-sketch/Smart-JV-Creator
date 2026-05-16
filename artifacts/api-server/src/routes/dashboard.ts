import { Router, type IRouter } from "express";
import { db, membersTable, transactionsTable, journalVouchersTable } from "@workspace/db";
import { eq, sql, gte } from "drizzle-orm";

function monthLabel(year: number, month: number): string {
  const d = new Date(year, month - 1, 1);
  return d.toLocaleString("en-US", { month: "short" }) + " " + String(year).slice(2);
}

function yearMonthStr(year: number, month: number): string {
  return `${year}-${String(month).padStart(2, "0")}`;
}

const router: IRouter = Router();

function requireAuth(req: any, res: any, next: any) {
  if (!(req.session as any).userId) {
    res.status(401).json({ error: "Not authenticated" });
    return;
  }
  next();
}

router.get("/dashboard/summary", requireAuth, async (_req, res): Promise<void> => {
  const [memberCount] = await db.select({ count: sql<number>`count(*)::int` }).from(membersTable);
  const [jvCount] = await db.select({ count: sql<number>`count(*)::int` }).from(journalVouchersTable);

  const creditSum = await db
    .select({ total: sql<string>`coalesce(sum(amount::numeric), 0)` })
    .from(transactionsTable)
    .where(eq(transactionsTable.type, "credit"));

  const debitSum = await db
    .select({ total: sql<string>`coalesce(sum(amount::numeric), 0)` })
    .from(transactionsTable)
    .where(eq(transactionsTable.type, "debit"));

  const recentRows = await db
    .select({
      id: transactionsTable.id,
      date: transactionsTable.date,
      description: transactionsTable.description,
      amount: transactionsTable.amount,
      type: transactionsTable.type,
      memberId: transactionsTable.memberId,
      memberName: membersTable.name,
      flatNo: membersTable.flatNo,
      createdAt: transactionsTable.createdAt,
    })
    .from(transactionsTable)
    .leftJoin(membersTable, eq(transactionsTable.memberId, membersTable.id))
    .orderBy(transactionsTable.createdAt)
    .limit(5);

  res.json({
    totalMembers: memberCount.count,
    totalCredits: parseFloat(creditSum[0].total),
    totalDebits: parseFloat(debitSum[0].total),
    totalJVs: jvCount.count,
    recentTransactions: recentRows.map(r => ({
      ...r,
      amount: parseFloat(r.amount),
      createdAt: r.createdAt.toISOString(),
    })),
  });
});

router.get("/dashboard/monthly-trends", requireAuth, async (_req, res): Promise<void> => {
  // Build 6 month buckets (oldest → newest)
  const now = new Date();
  const months: { label: string; yearMonth: string }[] = [];
  for (let i = 5; i >= 0; i--) {
    const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
    const y = d.getFullYear();
    const m = d.getMonth() + 1;
    months.push({ label: monthLabel(y, m), yearMonth: yearMonthStr(y, m) });
  }

  const cutoff = months[0].yearMonth + "-01";

  const rows = await db
    .select({
      yearMonth: sql<string>`to_char(to_date(${transactionsTable.date}, 'YYYY-MM-DD'), 'YYYY-MM')`,
      type: transactionsTable.type,
      total: sql<string>`coalesce(sum(${transactionsTable.amount}::numeric), 0)`,
    })
    .from(transactionsTable)
    .where(gte(transactionsTable.date, cutoff))
    .groupBy(
      sql`to_char(to_date(${transactionsTable.date}, 'YYYY-MM-DD'), 'YYYY-MM')`,
      transactionsTable.type,
    );

  const map = new Map<string, { credits: number; debits: number }>();
  for (const m of months) map.set(m.yearMonth, { credits: 0, debits: 0 });

  for (const row of rows) {
    const bucket = map.get(row.yearMonth);
    if (!bucket) continue;
    if (row.type === "credit") bucket.credits = parseFloat(row.total);
    else bucket.debits = parseFloat(row.total);
  }

  const result = months.map((m) => ({
    month: m.label,
    ...map.get(m.yearMonth)!,
  }));

  res.json(result);
});

export default router;
