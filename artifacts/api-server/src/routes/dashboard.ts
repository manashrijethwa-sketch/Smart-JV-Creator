import { Router, type IRouter } from "express";
import { db, membersTable, transactionsTable, journalVouchersTable } from "@workspace/db";
import { eq, sql } from "drizzle-orm";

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

export default router;
