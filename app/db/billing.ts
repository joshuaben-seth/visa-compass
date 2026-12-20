import { sql } from 'drizzle-orm';
import {
  index,
  integer,
  primaryKey,
  sqliteTable,
  text,
  uniqueIndex,
} from 'drizzle-orm/sqlite-core';
import { users } from './identity.ts';

export const billingPrices = sqliteTable('billing_prices', {
  id: text('id').primaryKey(),
  currency: text('currency').notNull(),
  amount: text('amount').notNull(),
});

export const billingMarkets = sqliteTable('billing_markets', {
  country: text('country').primaryKey(),
  priceId: text('price_id')
    .notNull()
    .references(() => billingPrices.id),
});

export const billingOrders = sqliteTable(
  'billing_orders',
  {
    id: text('id').primaryKey(),
    mode: text('mode').notNull(),
    userId: text('user_id')
      .notNull()
      .references(() => users.id),
    priceId: text('price_id')
      .notNull()
      .references(() => billingPrices.id),
    intent: text('intent').notNull(),
    state: text('state')
      .notNull()
      .default(sql`('pending')`),
    checkoutId: text('checkout_id'),
    checkoutUrl: text('checkout_url'),
    customerId: text('customer_id'),
    subscriptionId: text('subscription_id'),
    status: text('status'),
    paidUntil: integer('paid_until')
      .notNull()
      .default(sql`(0)`),
    created: integer('created').notNull(),
  },
  (table) => [
    index('orders_by_member').on(
      table.userId,
      table.mode,
      sql`paid_until DESC`,
      sql`created DESC`,
    ),
    uniqueIndex('subscription_identity').on(table.mode, table.subscriptionId),
    uniqueIndex('checkout_identity').on(table.mode, table.checkoutId),
    uniqueIndex('pending_checkout')
      .on(table.mode, table.userId)
      .where(sql`state='pending'`),
  ],
);

export const billingEvents = sqliteTable(
  'billing_events',
  {
    mode: text('mode').notNull(),
    id: text('id').notNull(),
    payload: text('payload').notNull(),
    attempts: integer('attempts')
      .notNull()
      .default(sql`(0)`),
    retryAt: integer('retry_at')
      .notNull()
      .default(sql`(0)`),
    done: integer('done')
      .notNull()
      .default(sql`(0)`),
  },
  (table) => [
    primaryKey({ columns: [table.mode, table.id] }),
    index('events_due').on(table.mode, table.done, table.retryAt),
  ],
);

export const billingProducts = sqliteTable(
  'billing_products',
  {
    mode: text('mode').notNull(),
    priceId: text('price_id')
      .notNull()
      .references(() => billingPrices.id),
    productId: text('product_id').notNull(),
  },
  (table) => [primaryKey({ columns: [table.mode, table.priceId] })],
);

export const accessSettings = sqliteTable('access_settings', {
  id: integer('id').primaryKey(),
  pathwayLimit: integer('pathway_limit'),
  preparationLimit: integer('preparation_limit').notNull().default(1),
});

export const billingCustomers = sqliteTable(
  'billing_customers',
  {
    mode: text('mode').notNull(),
    userId: text('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    customerId: text('customer_id').notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.mode, table.userId] }),
    uniqueIndex('billing_customer_identity').on(table.mode, table.customerId),
  ],
);
