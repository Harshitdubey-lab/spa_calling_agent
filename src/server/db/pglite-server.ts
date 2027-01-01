import fs from "node:fs";
import path from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { PGLiteSocketServer } from "@electric-sql/pglite-socket";

export interface EmbeddedPostgresHandle {
  db: PGlite;
  server: PGLiteSocketServer;
  url: string;
  stop: () => Promise<void>;
}

export async function startEmbeddedPostgres(options?: {
  dataDir?: string;
  port?: number;
}): Promise<EmbeddedPostgresHandle> {
  const dataDir = options?.dataDir;
  if (dataDir && !fs.existsSync(dataDir)) {
    fs.mkdirSync(dataDir, { recursive: true });
  }

  const db = dataDir ? await PGlite.create(dataDir) : await PGlite.create();
  const port = options?.port ?? 0;

  const server = new PGLiteSocketServer({
    db,
    host: "127.0.0.1",
    port,
  });

  await server.start();
  const serverAny = server as unknown as {
    port?: number;
    server?: { address?: () => { port?: number } | string | null };
  };
  let boundPort = port;
  if (!boundPort) {
    const addr = serverAny.server?.address?.();
    if (addr && typeof addr === "object" && addr.port) {
      boundPort = addr.port;
    } else if (typeof serverAny.port === "number" && serverAny.port > 0) {
      boundPort = serverAny.port;
    } else {
      boundPort = 54329;
    }
  }

  const url = `postgresql://postgres:postgres@127.0.0.1:${boundPort}/postgres?sslmode=disable&connection_limit=1&pool_timeout=30`;

  return {
    db,
    server,
    url,
    stop: async () => {
      await server.stop();
      await db.close();
    },
  };
}

export async function applyPrismaMigrationsToPglite(
  db: PGlite,
  migrationsDir = path.resolve(process.cwd(), "prisma/migrations")
): Promise<void> {
  if (!fs.existsSync(migrationsDir)) return;

  await db.exec(`
    CREATE TABLE IF NOT EXISTS "_pglite_applied_migrations" (
      "name" TEXT PRIMARY KEY,
      "applied_at" TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
    );
  `);

  const existingSpaTable = await db.query<{ exists: boolean }>(
    `SELECT EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name = 'Spa') AS "exists";`
  );
  const alreadyInitialized = Boolean(existingSpaTable.rows[0]?.exists);

  const appliedRes = await db.query<{ name: string }>(
    `SELECT "name" FROM "_pglite_applied_migrations";`
  );
  const applied = new Set(appliedRes.rows.map((r) => r.name));

  const entries = fs
    .readdirSync(migrationsDir, { withFileTypes: true })
    .filter((d) => d.isDirectory())
    .map((d) => d.name)
    .sort();

  for (const dir of entries) {
    if (applied.has(dir)) continue;
    // Handle pre-existing .pglite-data initialized before tracking table existed
    if (alreadyInitialized && dir === "20261231000000_init") {
      await db.query(
        `INSERT INTO "_pglite_applied_migrations" ("name") VALUES ($1) ON CONFLICT DO NOTHING;`,
        [dir]
      );
      continue;
    }
    const sqlPath = path.join(migrationsDir, dir, "migration.sql");
    if (fs.existsSync(sqlPath)) {
      const sql = fs.readFileSync(sqlPath, "utf8").replace(/^\uFEFF/, "");
      await db.exec(sql);
      await db.query(
        `INSERT INTO "_pglite_applied_migrations" ("name") VALUES ($1) ON CONFLICT DO NOTHING;`,
        [dir]
      );
    }
  }
}
