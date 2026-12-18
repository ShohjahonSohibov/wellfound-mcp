import { DatabaseSync } from "node:sqlite";
import { dbPath, ensureDirs } from "./config.js";

export interface ApplicationRow {
  job_id: string;
  url: string;
  title: string | null;
  company: string | null;
  status: string;
  note: string | null;
  created_at: string;
}

/** Local ledger of applications; prevents double-applying and enforces the daily cap. */
export class Store {
  private db: DatabaseSync;

  constructor(path: string = dbPath) {
    if (path !== ":memory:") ensureDirs();
    this.db = new DatabaseSync(path);
    this.db.exec(`CREATE TABLE IF NOT EXISTS applications (
      job_id TEXT PRIMARY KEY,
      url TEXT NOT NULL,
      title TEXT,
      company TEXT,
      status TEXT NOT NULL,
      note TEXT,
      created_at TEXT NOT NULL
    )`);
  }

  has(jobId: string): boolean {
    return this.db.prepare("SELECT 1 FROM applications WHERE job_id = ?").get(jobId) !== undefined;
  }

  record(row: Omit<ApplicationRow, "created_at">, now: Date = new Date()): void {
    this.db
      .prepare(
        `INSERT OR REPLACE INTO applications (job_id,url,title,company,status,note,created_at)
         VALUES (?,?,?,?,?,?,?)`,
      )
      .run(row.job_id, row.url, row.title, row.company, row.status, row.note, now.toISOString());
  }

  /** Applications submitted since 00:00 UTC today. */
  countToday(now: Date = new Date()): number {
    const start = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
    const r = this.db
      .prepare("SELECT COUNT(*) AS n FROM applications WHERE status = 'submitted' AND created_at >= ?")
      .get(start.toISOString()) as { n: number };
    return Number(r.n);
  }

  list(limit = 50): ApplicationRow[] {
    return this.db
      .prepare("SELECT * FROM applications ORDER BY created_at DESC LIMIT ?")
      .all(limit) as unknown as ApplicationRow[];
  }

  close(): void {
    this.db.close();
  }
}
