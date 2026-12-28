import { Pool, type PoolClient } from "pg";
import { databaseUrl } from "./config";

/**
 * `mode` keeps test purchases away from real stock even if Preview and Production are pointed at
 * the same database.
 *
 * inventory.available can never go below zero: the CHECK is a second line of defence behind the
 * conditional UPDATE in `reserveOrder`.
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
    stripe_session_id text UNIQUE,
    stripe_payment_intent_id text,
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
  CREATE INDEX IF NOT EXISTS orders_pending_expiry ON orders (expires_at) WHERE status = 'pending';
  CREATE TABLE IF NOT EXISTS order_items (
    order_id uuid NOT NULL REFERENCES orders (id) ON DELETE CASCADE,
    sku text NOT NULL,
    title text NOT NULL,
    variant text,
    unit_price_cents integer NOT NULL,
    quantity integer NOT NULL CHECK (quantity > 0),
    PRIMARY KEY (order_id, sku)
  );
  CREATE TABLE IF NOT EXISTS stripe_webhooks (
    key_id text NOT NULL,
    url text NOT NULL,
    secret text NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (key_id, url)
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
