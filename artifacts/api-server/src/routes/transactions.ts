import { Router, type IRouter } from "express";
import { db, transactionsTable, membersTable } from "@workspace/db";
import { eq } from "drizzle-orm";
import {
  CreateTransactionBody,
  GetTransactionParams,
  DeleteTransactionParams,
  ListTransactionsQueryParams,
} from "@workspace/api-zod";

const router: IRouter = Router();

function requireAuth(req: any, res: any, next: any) {
  if (!(req.session as any).userId) {
    res.status(401).json({ error: "Not authenticated" });
    return;
  }
  next();
}

router.get("/transactions", requireAuth, async (req, res): Promise<void> => {
  const qp = ListTransactionsQueryParams.safeParse(req.query);
  const memberId = qp.success && qp.data.memberId ? qp.data.memberId : undefined;

  const rows = await db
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
    .orderBy(transactionsTable.createdAt);

  const filtered = memberId ? rows.filter(r => r.memberId === memberId) : rows;

  res.json(filtered.map(r => ({
    ...r,
    amount: parseFloat(r.amount),
    createdAt: r.createdAt.toISOString(),
  })));
});

router.post("/transactions", requireAuth, async (req, res): Promise<void> => {
  const parsed = CreateTransactionBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }

  const [tx] = await db.insert(transactionsTable).values({
    date: parsed.data.date,
    description: parsed.data.description,
    amount: parsed.data.amount.toString(),
    type: parsed.data.type,
    memberId: parsed.data.memberId ?? null,
  }).returning();

  res.status(201).json({
    ...tx,
    amount: parseFloat(tx.amount),
    memberName: null,
    flatNo: null,
    createdAt: tx.createdAt.toISOString(),
  });
});

router.get("/transactions/:id", requireAuth, async (req, res): Promise<void> => {
  const params = GetTransactionParams.safeParse({ id: parseInt(Array.isArray(req.params.id) ? req.params.id[0] : req.params.id, 10) });
  if (!params.success) {
    res.status(400).json({ error: params.error.message });
    return;
  }

  const [row] = await db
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
    .where(eq(transactionsTable.id, params.data.id));

  if (!row) {
    res.status(404).json({ error: "Transaction not found" });
    return;
  }

  res.json({
    ...row,
    amount: parseFloat(row.amount),
    createdAt: row.createdAt.toISOString(),
  });
});

router.delete("/transactions/:id", requireAuth, async (req, res): Promise<void> => {
  const params = DeleteTransactionParams.safeParse({ id: parseInt(Array.isArray(req.params.id) ? req.params.id[0] : req.params.id, 10) });
  if (!params.success) {
    res.status(400).json({ error: params.error.message });
    return;
  }

  await db.delete(transactionsTable).where(eq(transactionsTable.id, params.data.id));
  res.sendStatus(204);
});

export default router;
