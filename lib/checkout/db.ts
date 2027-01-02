import { Pool, type PoolClient } from "pg";
import { databaseUrl } from "./config";

/**
 * `mode` keeps sandbox purchases away from real stock even if Preview and Production are pointed at
 * the same database.
 *
 * inventory.available can never go below zero: the CHECK is a second line of defence behind the
 * conditional UPDATE in `takeStock`.
 *
 * Changes to existing tables only ever add columns. Databases made before the move to Clover keep
 * their `stripe_*` columns and every order row.
 */
const SCHEMA = `
  CREATE TABLE IF NOT EXISTS inventory (
    mode text NOT NULL CHECK (mode IN ('test', 'live')),
    sku text NOT NULL,
    received integer NOT NULL CHECK (received >= 0),
    available integer NOT NULL CHECK (available >= 0),
    updated_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (mode, sku)
  );
  CREATE TABLE IF NOT EXISTS orders (
    id uuid PRIMARY KEY,
    mode text NOT NULL CHECK (mode IN ('test', 'live')),
    reference text NOT NULL UNIQUE,
    status text NOT NULL CHECK (status IN ('pending', 'paid', 'canceled', 'expired', 'failed', 'needs_review')),
    currency text NOT NULL DEFAULT 'usd',
    subtotal_cents integer NOT NULL,
    shipping_cents integer,
    tax_cents integer,
    total_cents integer,
    customer_name text,
    customer_email text,
    shipping_address jsonb,
    created_at timestamptz NOT NULL DEFAULT now(),
    expires_at timestamptz NOT NULL,
    paid_at timestamptz,
    released_at timestamptz
  );
  ALTER TABLE orders
    ADD COLUMN IF NOT EXISTS clover_session_id text,
    ADD COLUMN IF NOT EXISTS clover_payment_id text,
    ADD COLUMN IF NOT EXISTS checkout_url text,
    ADD COLUMN IF NOT EXISTS session_expires_at timestamptz,
    ADD COLUMN IF NOT EXISTS declined_at timestamptz,
    ADD COLUMN IF NOT EXISTS returned_at timestamptz,
    ADD COLUMN IF NOT EXISTS fulfillment_id text,
    ADD COLUMN IF NOT EXISTS fulfillment_label text,
    ADD COLUMN IF NOT EXISTS fingerprint text,
    ADD COLUMN IF NOT EXISTS shopper_key text,
    ADD COLUMN IF NOT EXISTS review_reason text,
    ADD COLUMN IF NOT EXISTS fulfillment_kind text,
    ADD COLUMN IF NOT EXISTS shipping_service text,
    ADD COLUMN IF NOT EXISTS parcel jsonb,
    ADD COLUMN IF NOT EXISTS packed_oz numeric(7, 2),
    ADD COLUMN IF NOT EXISTS fulfillment_status text NOT NULL DEFAULT 'to_pack'
      CHECK (fulfillment_status IN ('to_pack', 'ready', 'done')),
    ADD COLUMN IF NOT EXISTS tracking_number text,
    ADD COLUMN IF NOT EXISTS fulfilled_at timestamptz;
  CREATE UNIQUE INDEX IF NOT EXISTS orders_clover_session ON orders (clover_session_id);
  CREATE INDEX IF NOT EXISTS orders_pending_expiry ON orders (expires_at) WHERE status = 'pending';
  CREATE INDEX IF NOT EXISTS orders_shopper ON orders (shopper_key, created_at);
  CREATE TABLE IF NOT EXISTS order_items (
    order_id uuid NOT NULL REFERENCES orders (id) ON DELETE CASCADE,
    sku text NOT NULL,
    title text NOT NULL,
    variant text,
    unit_price_cents integer NOT NULL,
    quantity integer NOT NULL CHECK (quantity > 0),
    PRIMARY KEY (order_id, sku)
  );
  CREATE TABLE IF NOT EXISTS measurements (
    sku text PRIMARY KEY,
    weight_oz numeric(7, 2) CHECK (weight_oz > 0),
    length_in numeric(5, 2) CHECK (length_in > 0),
    width_in numeric(5, 2) CHECK (width_in > 0),
    height_in numeric(5, 2) CHECK (height_in > 0),
    media_mail boolean,
    updated_at timestamptz NOT NULL DEFAULT now()
  );
  CREATE TABLE IF NOT EXISTS owner_failed_sign_ins (
    visitor_key text NOT NULL,
    at timestamptz NOT NULL DEFAULT now()
  );
`;

const store = globalThis as typeof globalThis & { __otpPool?: Pool; __otpSchema?: Promise<void> };

function getPool(): Pool {
  const connectionString = databaseUrl();
  if (!connectionString) throw new Error("DATABASE_URL is not set");
  if (!store.__otpPool) {
    store.__otpPool = new Pool({ connectionString, max: 5, idleTimeoutMillis: 5_000, connectionTimeoutMillis: 8_000 });
    // An idle connection dropped by the host must not crash the process.
    store.__otpPool.on("error", (err) => console.error("[checkout] idle database connection error", err.message));
  }
  return store.__otpPool;
}

async function runTransaction<T>(fn: (client: PoolClient) => Promise<T>): Promise<T> {
  const client = await getPool().connect();
  try {
    await client.query("BEGIN");
    const result = await fn(client);
    await client.query("COMMIT");
    return result;
  } catch (err) {
    await client.query("ROLLBACK").catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}

/** Creates the tables on first use. The advisory lock stops two cold starts racing each other. */
function ensureSchema(): Promise<void> {
  store.__otpSchema ??= runTransaction(async (client) => {
    await client.query("SELECT pg_advisory_xact_lock(734120611)");
    await client.query(SCHEMA);
  }).catch((err) => {
    store.__otpSchema = undefined;
    throw err;
  });
  return store.__otpSchema;
}

export async function transaction<T>(fn: (client: PoolClient) => Promise<T>): Promise<T> {
  await ensureSchema();
  return runTransaction(fn);
}

export async function query<Row extends object>(text: string, params: unknown[] = []): Promise<Row[]> {
  await ensureSchema();
  return (await getPool().query(text, params)).rows as Row[];
}

export async function closeDatabase(): Promise<void> {
  await store.__otpPool?.end();
  store.__otpPool = undefined;
  store.__otpSchema = undefined;
}
