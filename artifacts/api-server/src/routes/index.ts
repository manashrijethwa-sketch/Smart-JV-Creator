import { Router, type IRouter } from "express";
import healthRouter from "./health";
import authRouter from "./auth";
import membersRouter from "./members";
import transactionsRouter from "./transactions";
import journalVouchersRouter from "./journal-vouchers";
import dashboardRouter from "./dashboard";
import uploadRouter from "./upload";
import importWorkflowRouter from "./import-workflow";
import narrationMappingsRouter from "./narration-mappings";

const router: IRouter = Router();

router.use(healthRouter);
router.use(authRouter);
router.use(membersRouter);
router.use(transactionsRouter);
router.use(journalVouchersRouter);
router.use(dashboardRouter);
router.use(uploadRouter);
router.use(importWorkflowRouter);
router.use(narrationMappingsRouter);

export default router;
