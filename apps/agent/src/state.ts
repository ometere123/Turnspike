import Database from "better-sqlite3";
import { randomUUID } from "node:crypto";

export const limits = { application: 500_000, live: 50_000, task: 10_000, calls: 8, input: 6000, output: 500, purchases: 2, duration: 120_000 };
export type Limits = typeof limits;
export type Usage = { input: number; output: number; reasoning: number; cached: number };
export type Purchase = { key: string; run: string; url: string; service: string; amount: number; status: string; requestId: string | null; hash: string | null };
export type Event = { seq: number; run: string; at: string; type: string; data: unknown };

export class State {
  readonly db: Database.Database;
  constructor(path: string, readonly policy: Limits = limits) {
    for (const key of Object.keys(limits) as (keyof Limits)[]) {
      const maximum = key === "input" ? 12000 : key === "output" ? 1000 : limits[key];
      if (!Number.isSafeInteger(policy[key]) || policy[key] < 1 || policy[key] > maximum) throw new Error("invalid_budget_configuration");
    }
    this.db = new Database(path);
    this.db.pragma("journal_mode = WAL");
    this.db.pragma("synchronous = FULL");
    this.db.pragma("busy_timeout = 5000");
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS operational_holds (name TEXT PRIMARY KEY);
      CREATE TABLE IF NOT EXISTS session (id INTEGER PRIMARY KEY CHECK(id=1), pid INTEGER NOT NULL);
      CREATE TABLE IF NOT EXISTS runs (id TEXT PRIMARY KEY, objective TEXT, model TEXT, budget INTEGER, config TEXT,
        status TEXT, created TEXT, completed TEXT, result TEXT);
      CREATE TABLE IF NOT EXISTS calls (id TEXT PRIMARY KEY, run TEXT, cost INTEGER, usage TEXT);
      CREATE TABLE IF NOT EXISTS purchases (key TEXT PRIMARY KEY, run TEXT, url TEXT, service TEXT, amount INTEGER, status TEXT,
        requestId TEXT, hash TEXT);
      CREATE TABLE IF NOT EXISTS events (seq INTEGER PRIMARY KEY AUTOINCREMENT, run TEXT, at TEXT, type TEXT, data TEXT);
    `);
  }
  financialHold(){return !!this.db.prepare("SELECT 1 FROM operational_holds WHERE name='restore'").get();}
  acquire() {
    this.db.transaction(() => {
      if(this.financialHold()) throw new Error("financial_restore_hold");
      const row = this.db.prepare("SELECT pid FROM session WHERE id=1").get() as { pid: number } | undefined;
      if (row) {
        try { process.kill(row.pid, 0); } catch (e) {
          if ((e as NodeJS.ErrnoException).code === "ESRCH") {
            this.db.prepare("DELETE FROM session WHERE id=1").run();
            this.db.prepare("UPDATE runs SET status='interrupted', completed=? WHERE status='running'").run(new Date().toISOString());
          }
        }
        if (this.db.prepare("SELECT id FROM session").get()) throw new Error("agent_busy");
      }
      this.db.prepare("INSERT INTO session VALUES (1, ?)").run(process.pid);
    }).immediate();
    return () => this.db.prepare("DELETE FROM session WHERE pid=?").run(process.pid);
  }
  start(objective: string, model: string, budget: number, config: string) {
    const id = randomUUID();
    this.db.prepare("INSERT INTO runs VALUES (?,?,?,?,?,'running',?,NULL,NULL)").run(id, objective, model, budget, config, new Date().toISOString());
    return id;
  }
  run(id: string) {
    return this.db.prepare("SELECT * FROM runs WHERE id=?").get(id) as {
      id: string; budget: number; config: string; status: string; objective: string; model: string; result: string | null;
    } | undefined;
  }
  finish(id: string, status: string, result: string) {
    this.db.prepare("UPDATE runs SET status=?, completed=?, result=? WHERE id=?").run(status, new Date().toISOString(), result, id);
  }
  event(run: string, type: string, data: unknown): Event {
    const at = new Date().toISOString();
    const row = this.db.prepare("INSERT INTO events (run,at,type,data) VALUES(?,?,?,?)").run(run, at, type, JSON.stringify(data));
    return { seq: Number(row.lastInsertRowid), run, at, type, data };
  }
  events(run: string, after = 0): Event[] {
    return (this.db.prepare("SELECT * FROM events WHERE run=? AND seq>? ORDER BY seq LIMIT 250").all(run, after) as (Omit<Event, "data"> & { data: string })[])
      .map(event => ({ ...event, data: JSON.parse(event.data) }));
  }
  balance() {
    const { total } = this.db.prepare("SELECT COALESCE(SUM(cost),0) total FROM calls").get() as { total: number };
    return { accountedMicroUsd: total, liveRemainingMicroUsd: Math.max(0, this.policy.live-total), applicationRemainingMicroUsd: Math.max(0, this.policy.application-total) };
  }
  reserve(run: string, cost: number, finalHeadroom=0) {
    if (!Number.isSafeInteger(cost) || cost < 1) throw new Error("invalid_cost");
    return this.db.transaction(() => {
      const totals = this.db.prepare("SELECT COUNT(*) n, COALESCE(SUM(cost),0) total FROM calls WHERE run=?").get(run) as { n: number; total: number };
      const b = this.balance();
      if (totals.n >= this.policy.calls || totals.total+cost+finalHeadroom > this.policy.task || cost+finalHeadroom > b.liveRemainingMicroUsd || cost+finalHeadroom > b.applicationRemainingMicroUsd) {
        throw new Error("model_budget_exhausted");
      }
      const id = randomUUID();
      this.db.prepare("INSERT INTO calls VALUES (?,?,?,NULL)").run(id, run, cost);
      return id;
    }).immediate();
  }
  reconcile(id: string, cost: number, usage: Usage) {
    if (!Number.isSafeInteger(cost) || cost < 0) throw new Error("invalid_usage");
    this.db.prepare("UPDATE calls SET cost=?, usage=? WHERE id=? AND usage IS NULL").run(cost, JSON.stringify(usage), id);
  }
  purchases(run: string) { return this.db.prepare("SELECT * FROM purchases WHERE run=? ORDER BY rowid").all(run) as Purchase[]; }
  purchase(key: string) { return this.db.prepare("SELECT * FROM purchases WHERE key=?").get(key) as Purchase | undefined; }
  hold(p: Pick<Purchase, "key" | "run" | "url" | "service" | "amount">) {
    if (!Number.isSafeInteger(p.amount) || p.amount < 1) throw new Error("invalid_purchase_amount");
    this.db.transaction(() => {
      const run = this.run(p.run);
      const all = this.purchases(p.run);
      if (!run || all.length >= this.policy.purchases || all.reduce((sum,r) => sum+r.amount,0)+p.amount > run.budget) throw new Error("purchase_budget_exhausted");
      if (this.db.prepare("SELECT key FROM purchases WHERE status IN ('held','uncertain')").get()) throw new Error("unresolved_purchase");
      this.db.prepare("INSERT INTO purchases VALUES (?,?,?,?,?,'held',NULL,NULL)").run(p.key,p.run,p.url,p.service,p.amount);
    }).immediate();
  }
  payment(key: string, status: string, requestId?: string, hash?: string) {
    this.db.prepare("UPDATE purchases SET status=?, requestId=COALESCE(?,requestId), hash=COALESCE(?,hash) WHERE key=?")
      .run(status, requestId ?? null, hash ?? null, key);
  }
}
