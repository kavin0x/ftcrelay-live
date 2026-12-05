export const config = { runtime: "nodejs" };

export default async function handler(): Promise<Response> {
  const database = Boolean(process.env.DATABASE_URL?.trim());
  const blob = Boolean(process.env.BLOB_READ_WRITE_TOKEN?.trim());
  let dbOk: boolean | null = null;
  if (database) {
    try {
      const pg = (await import("pg")).default;
      const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL });
      await pool.query("select 1");
      await pool.end();
      dbOk = true;
    } catch {
      dbOk = false;
    }
  }
  return Response.json({
    ok: dbOk !== false,
    databaseConfigured: database,
    blobConfigured: blob,
    db: dbOk,
  });
}
