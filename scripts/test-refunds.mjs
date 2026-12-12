import assert from "node:assert/strict";
import { readFile, readdir } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";

const db = new PGlite();
try {
  await db.exec("create role anon; create role authenticated; create role service_role bypassrls;");
  for (const file of (await readdir("supabase/migrations")).filter(f => f.endsWith(".sql")).sort()) {
    await db.exec(await readFile("supabase/migrations/" + file, "utf8"));
  }
  await db.exec(`
    insert into challenges(name,start_date,end_date,penalty_start_date,is_active)
      values ('Test',current_date-7,current_date+7,current_date-7,true);
    insert into operators(name) values ('Test');
    insert into participants(challenge_id,name,joined_at,paid_amount,paid_at)
      values (1,'Member',current_date-7,80000,current_date-7);
  `);
  await assert.rejects(db.exec("delete from participants where id=1"), /payment history/);
  const record = "update participants set refunded_amount=78000, refunded_on=current_date, refunded_by=1 where id=1";
  await assert.rejects(db.exec(record.replace("78000", "80001")), /Invalid return/);
  await assert.rejects(db.exec(record.replace("refunded_by=1", "refunded_by=99")));
  const once = record + " and refunded_amount is null returning id";
  assert.equal((await db.query(once)).rows.length, 1);
  assert.equal((await db.query(once)).rows.length, 0);
  await assert.rejects(db.exec("update participants set paid_amount=0 where id=1"), /already recorded/);
  await assert.rejects(db.exec("update participants set refunded_amount=0 where id=1"), /already recorded/);
  const { rows } = await db.query("select operator_id,after_data from audit_logs where action='refund_record'");
  assert.equal(rows.length, 1);
  assert.equal(rows[0].operator_id, 1);
  assert.equal(rows[0].after_data.refunded_amount, 78000);
  console.log("Refund protection, rollback, duplicate prevention and audit passed.");
} finally {
  await db.close();
}
