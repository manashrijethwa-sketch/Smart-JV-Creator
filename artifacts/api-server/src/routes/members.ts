import { Router, type IRouter } from "express";
import { db, membersTable } from "@workspace/db";
import { eq } from "drizzle-orm";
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
