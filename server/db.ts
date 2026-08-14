import { Pool as NeonPool, neonConfig } from '@neondatabase/serverless';
import pg from 'pg';
const { Pool: PgPool } = pg;
import { drizzle as drizzleNeon } from 'drizzle-orm/neon-serverless';
import { drizzle as drizzlePg } from 'drizzle-orm/node-postgres';
import ws from "ws";
import * as schema from "@shared/schema";

if (!process.env.DATABASE_URL) {
  throw new Error(
    "DATABASE_URL must be set. Did you forget to provision a database?",
  );
}

// Detect if we're using a local PostgreSQL database (for CI/testing)
// vs Neon serverless database (for production/development)
const isLocalPostgres = process.env.DATABASE_URL.includes('localhost') ||
                       process.env.DATABASE_URL.includes('127.0.0.1');

// Use separate initialization to avoid type union issues
let pool: NeonPool | InstanceType<typeof PgPool>;
let db: ReturnType<typeof drizzleNeon> | ReturnType<typeof drizzlePg>;

if (isLocalPostgres) {
  // Use regular pg driver for local PostgreSQL
  const pgPool = new PgPool({ connectionString: process.env.DATABASE_URL });
  pool = pgPool;
  db = drizzlePg({ client: pgPool, schema });
} else {
  // Use Neon serverless driver for Neon databases
  neonConfig.webSocketConstructor = ws;
  const neonPool = new NeonPool({ connectionString: process.env.DATABASE_URL });
  pool = neonPool;
  db = drizzleNeon({ client: neonPool, schema });
}

export { pool, db };