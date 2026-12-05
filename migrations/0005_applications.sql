CREATE UNIQUE INDEX verified_email ON users(lower(email)) WHERE email <> '';
ALTER TABLE users ADD COLUMN free_application TEXT;
CREATE TABLE pathway_views (
  viewer TEXT NOT NULL, pathway_id TEXT NOT NULL, opened INTEGER NOT NULL,
  PRIMARY KEY(viewer,pathway_id)
);
CREATE INDEX views_by_time ON pathway_views(viewer,opened);
CREATE TABLE billing_prices (
  id TEXT PRIMARY KEY, currency TEXT NOT NULL, amount TEXT NOT NULL
);
CREATE TABLE billing_markets (
  country TEXT PRIMARY KEY, price_id TEXT NOT NULL REFERENCES billing_prices(id)
);
CREATE TABLE billing_orders (
  id TEXT PRIMARY KEY, mode TEXT NOT NULL, user_id TEXT NOT NULL REFERENCES users(id),
  price_id TEXT NOT NULL REFERENCES billing_prices(id), intent TEXT NOT NULL, state TEXT NOT NULL DEFAULT 'pending',
  checkout_id TEXT, checkout_url TEXT, customer_id TEXT, subscription_id TEXT,
  status TEXT, paid_until INTEGER NOT NULL DEFAULT 0, created INTEGER NOT NULL
);
CREATE UNIQUE INDEX pending_checkout ON billing_orders(mode,user_id) WHERE state='pending';
CREATE UNIQUE INDEX checkout_identity ON billing_orders(mode,checkout_id);
CREATE UNIQUE INDEX subscription_identity ON billing_orders(mode,subscription_id);
CREATE TABLE billing_events (
  mode TEXT NOT NULL, id TEXT NOT NULL, payload TEXT NOT NULL, attempts INTEGER NOT NULL DEFAULT 0,
  retry_at INTEGER NOT NULL DEFAULT 0, done INTEGER NOT NULL DEFAULT 0, PRIMARY KEY(mode,id)
);
CREATE INDEX events_due ON billing_events(mode,done,retry_at);
CREATE TABLE billing_products (
  mode TEXT NOT NULL, price_id TEXT NOT NULL REFERENCES billing_prices(id), product_id TEXT NOT NULL,
  PRIMARY KEY(mode,price_id)
);
