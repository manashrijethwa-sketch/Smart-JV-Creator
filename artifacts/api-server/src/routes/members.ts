import { Router, type IRouter } from "express";
import { db, membersTable, transactionsTable } from "@workspace/db";
import { eq, and, gte, lt, isNotNull } from "drizzle-orm";
import {
  CreateMemberBody,
  UpdateMemberBody,
  GetMemberParams,
  UpdateMemberParams,
  DeleteMemberParams,
} from "@workspace/api-zod";

const router: IRouter = Router();

function requireAuth(req: any, res: any, next: any) {
  if (!(req.session as any).userId) {
    res.status(401).json({ error: "Not authenticated" });
    return;
  }
  next();
}

router.get("/members", requireAuth, async (_req, res): Promise<void> => {
  const members = await db.select().from(membersTable).orderBy(membersTable.flatNo);
  res.json(members.map(m => ({
    ...m,
    maintenanceAmount: m.maintenanceAmount ? parseFloat(m.maintenanceAmount) : null,
  })));
});

router.post("/members", requireAuth, async (req, res): Promise<void> => {
  const parsed = CreateMemberBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }

  const [member] = await db.insert(membersTable).values({
    name: parsed.data.name,
    flatNo: parsed.data.flatNo,
    phone: parsed.data.phone ?? null,
    email: parsed.data.email ?? null,
    maintenanceAmount: parsed.data.maintenanceAmount?.toString() ?? null,
  }).returning();

  res.status(201).json({
    ...member,
    maintenanceAmount: member.maintenanceAmount ? parseFloat(member.maintenanceAmount) : null,
  });
});

router.get("/members/maintenance-due", requireAuth, async (req, res): Promise<void> => {
  const now = new Date();
  const rawMonth = typeof req.query.month === "string" ? req.query.month : null;
  const yearMonth = rawMonth ?? `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`;

  const monthStart = `${yearMonth}-01`;
  // First day of next month
  const [y, m] = yearMonth.split("-").map(Number);
  const nextYear = m === 12 ? y + 1 : y;
  const nextMonth = m === 12 ? 1 : m + 1;
  const monthEnd = `${nextYear}-${String(nextMonth).padStart(2, "0")}-01`;

  // All members that have a maintenanceAmount set
  const members = await db
    .select()
    .from(membersTable)
    .where(isNotNull(membersTable.maintenanceAmount))
    .orderBy(membersTable.flatNo);

  // Credit transactions linked to members in the selected month
  const credits = await db
    .select({
      memberId: transactionsTable.memberId,
      total: transactionsTable.amount,
    })
    .from(transactionsTable)
    .where(
      and(
        eq(transactionsTable.type, "credit"),
        gte(transactionsTable.date, monthStart),
        lt(transactionsTable.date, monthEnd),
        isNotNull(transactionsTable.memberId),
      ),
    );

  // Sum credits per member
  const paidMap = new Map<number, number>();
  for (const c of credits) {
    if (c.memberId == null) continue;
    paidMap.set(c.memberId, (paidMap.get(c.memberId) ?? 0) + parseFloat(c.total));
  }

  const result = members.map((m) => {
    const due = parseFloat(m.maintenanceAmount!);
    const paid = paidMap.get(m.id) ?? 0;
    return {
      id: m.id,
      name: m.name,
      flatNo: m.flatNo,
      phone: m.phone ?? null,
      email: m.email ?? null,
      maintenanceAmount: due,
      paid: paid >= due,
      amountPaid: paid,
      amountDue: Math.max(0, due - paid),
    };
  });

  const totalExpected = result.reduce((s, r) => s + r.maintenanceAmount, 0);
  const totalCollected = result.reduce((s, r) => s + r.amountPaid, 0);
  const paidCount = result.filter((r) => r.paid).length;

  res.json({
    month: yearMonth,
    totalMembers: result.length,
    paidCount,
    dueCount: result.length - paidCount,
    totalExpected,
    totalCollected,
    totalDue: totalExpected - totalCollected,
    members: result,
  });
});

router.get("/members/:id", requireAuth, async (req, res): Promise<void> => {
  const params = GetMemberParams.safeParse({ id: parseInt(Array.isArray(req.params.id) ? req.params.id[0] : req.params.id, 10) });
  if (!params.success) {
    res.status(400).json({ error: params.error.message });
    return;
  }

  const [member] = await db.select().from(membersTable).where(eq(membersTable.id, params.data.id));
  if (!member) {
    res.status(404).json({ error: "Member not found" });
    return;
  }

  res.json({
    ...member,
    maintenanceAmount: member.maintenanceAmount ? parseFloat(member.maintenanceAmount) : null,
  });
});

router.patch("/members/:id", requireAuth, async (req, res): Promise<void> => {
  const params = UpdateMemberParams.safeParse({ id: parseInt(Array.isArray(req.params.id) ? req.params.id[0] : req.params.id, 10) });
  if (!params.success) {
    res.status(400).json({ error: params.error.message });
    return;
  }

  const parsed = UpdateMemberBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }

  const updateData: Record<string, any> = {};
  if (parsed.data.name !== undefined) updateData.name = parsed.data.name;
  if (parsed.data.flatNo !== undefined) updateData.flatNo = parsed.data.flatNo;
  if (parsed.data.phone !== undefined) updateData.phone = parsed.data.phone;
  if (parsed.data.email !== undefined) updateData.email = parsed.data.email;
  if (parsed.data.maintenanceAmount !== undefined) updateData.maintenanceAmount = parsed.data.maintenanceAmount?.toString();

  const [member] = await db.update(membersTable).set(updateData).where(eq(membersTable.id, params.data.id)).returning();
  if (!member) {
    res.status(404).json({ error: "Member not found" });
    return;
  }

  res.json({
    ...member,
    maintenanceAmount: member.maintenanceAmount ? parseFloat(member.maintenanceAmount) : null,
  });
});

router.delete("/members/:id", requireAuth, async (req, res): Promise<void> => {
  const params = DeleteMemberParams.safeParse({ id: parseInt(Array.isArray(req.params.id) ? req.params.id[0] : req.params.id, 10) });
  if (!params.success) {
    res.status(400).json({ error: params.error.message });
    return;
  }

  await db.delete(membersTable).where(eq(membersTable.id, params.data.id));
  res.sendStatus(204);
});

export default router;
