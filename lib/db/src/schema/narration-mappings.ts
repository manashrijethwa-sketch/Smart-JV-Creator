import { pgTable, text, serial, timestamp } from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod/v4";

export const narrationMappingsTable = pgTable("narration_mappings", {
  id: serial("id").primaryKey(),
  pattern: text("pattern").notNull(),
  matchType: text("match_type").notNull().default("keyword"),
  entryType: text("entry_type").notNull().default("jv"),
  accountName: text("account_name").notNull(),
  debitAccount: text("debit_account").notNull(),
  creditAccount: text("credit_account").notNull(),
  notes: text("notes"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const insertNarrationMappingSchema = createInsertSchema(narrationMappingsTable).omit({ id: true, createdAt: true });
export type InsertNarrationMapping = z.infer<typeof insertNarrationMappingSchema>;
export type NarrationMapping = typeof narrationMappingsTable.$inferSelect;
