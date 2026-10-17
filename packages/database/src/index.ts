import { pgTable, timestamp, uuid, varchar } from 'drizzle-orm/pg-core';

/** Read-only schema descriptions of V1. They do not connect to a database or manage migrations. */
const contactColumns = () => ({
  id: uuid('id').primaryKey(),
  name: varchar('name', { length: 160 }).notNull(),
  email: varchar('email', { length: 254 }),
  phone: varchar('phone', { length: 60 }),
  country: varchar('country', { length: 100 }),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});
export const customers = pgTable('customers', contactColumns());
export const suppliers = pgTable('suppliers', contactColumns());
export type LegacyContactRow = typeof customers.$inferSelect;
