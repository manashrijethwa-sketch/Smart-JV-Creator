import { pgTable, text, serial, timestamp, numeric } from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod/v4";

export const journalVouchersTable = pgTable("journal_vouchers", {
  id: serial("id").primaryKey(),
  date: text("date").notNull(),
  voucherNo: text("voucher_no").notNull(),
  debitAccount: text("debit_account").notNull(),
  creditAccount: text("credit_account").notNull(),
  narration: text("narration").notNull(),
  amount: numeric("amount", { precision: 12, scale: 2 }).notNull(),
  sourceNarration: text("source_narration"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const insertJournalVoucherSchema = createInsertSchema(journalVouchersTable).omit({ id: true, createdAt: true });
export type InsertJournalVoucher = z.infer<typeof insertJournalVoucherSchema>;
export type JournalVoucher = typeof journalVouchersTable.$inferSelect;
