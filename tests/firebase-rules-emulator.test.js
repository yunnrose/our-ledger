import test, { before, after } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { initializeTestEnvironment, assertSucceeds, assertFails } from "@firebase/rules-unit-testing";
import { ref, get, set, update } from "firebase/database";

const projectId = "demo-our-little-ledger";
let env;

before(async()=>{
  env = await initializeTestEnvironment({
    projectId,
    database: {
      host: "127.0.0.1",
      port: 9000,
      rules: readFileSync(new URL("../database.rules.v2.json", import.meta.url), "utf8")
    }
  });
  await env.withSecurityRulesDisabled(async context=>{
    const db=context.database();
    await set(ref(db,"ourLittleLedger/memberUids"),{peijun:"uid-peijun-000000000000000000",benson:"uid-benson-000000000000000000"});
  });
});

after(async()=>{ if(env) await env.cleanup(); });

function memberDb(member="peijun",uid=member==="peijun"?"uid-peijun-000000000000000000":"uid-benson-000000000000000000",claims={}) {
  return env.authenticatedContext(uid,{app:"ourLittleLedger",member,...claims}).database();
}
const expense=(overrides={})=>({
  type:"expense",title:"晚餐",amount:1000,payer:"peijun",
  shares:{peijun:501,benson:499},date:"2026-11-30",status:"confirmed",
  createdBy:"peijun",createdAt:Date.now(),...overrides
});

test("已授權成員可讀取共同帳本，未授權身分不可讀取",async()=>{
  await assertSucceeds(get(ref(memberDb(),"ourLittleLedger/transactions")));
  await assertFails(get(ref(env.unauthenticatedContext().database(),"ourLittleLedger/transactions")));
  await assertFails(get(ref(memberDb("peijun","wrong-uid"),"ourLittleLedger/transactions")));
  await assertFails(get(ref(memberDb("peijun","uid-peijun-000000000000000000",{app:"other"}),"ourLittleLedger/transactions")));
});

test("有效支出可新增；金額小數、負數、錯誤 shares 及偽造建立者會被拒絕",async()=>{
  const db=memberDb();
  await assertSucceeds(set(ref(db,"ourLittleLedger/transactions/valid-expense"),expense()));
  await assertFails(set(ref(db,"ourLittleLedger/transactions/fraction"),expense({amount:10.5,shares:{peijun:5,benson:5.5}})));
  await assertFails(set(ref(db,"ourLittleLedger/transactions/negative"),expense({amount:-10,shares:{peijun:0,benson:-10}})));
  await assertFails(set(ref(db,"ourLittleLedger/transactions/bad-split"),expense({shares:{peijun:600,benson:300}})));
  await assertFails(set(ref(db,"ourLittleLedger/transactions/forged"),expense({createdBy:"benson"})));
});

test("待補紀錄只允許金額 0；待補不能帶有非零 shares",async()=>{
  const db=memberDb();
  await assertSucceeds(set(ref(db,"ourLittleLedger/transactions/pending"),expense({amount:0,status:"pending",shares:{peijun:0,benson:0}})));
  await assertFails(set(ref(db,"ourLittleLedger/transactions/pending-bad"),expense({amount:5,status:"pending",shares:{peijun:2,benson:3}})));
});

test("有效還款可新增；同一人不能同時是付款人與收款人",async()=>{
  const db=memberDb();
  const repayment={type:"repayment",title:"還款",amount:300,payer:"benson",receiver:"peijun",date:"2026-11-30",status:"confirmed",createdBy:"peijun",createdAt:Date.now()};
  await assertSucceeds(set(ref(db,"ourLittleLedger/transactions/repayment"),repayment));
  await assertFails(set(ref(db,"ourLittleLedger/transactions/repayment-bad"),{...repayment,receiver:"benson"}));
});

test("有效紀錄可作廢但不可刪除；作廢後資料仍保留",async()=>{
  const db=memberDb();
  const record=ref(db,"ourLittleLedger/transactions/voidable");
  await assertSucceeds(set(record,expense()));
  await assertSucceeds(update(record,{status:"voided",voidReason:"重複紀錄",voidedBy:"peijun",voidedAt:Date.now()}));
  const snapshot=await get(record);
  assert.equal(snapshot.val().status,"voided");
  await assertFails(set(record,null));
});

test("稽核紀錄允許新增，不允許覆寫或刪除",async()=>{
  const db=memberDb();
  const log=ref(db,"ourLittleLedger/auditLogs/log-1");
  const data={transactionId:"valid-expense",action:"create",operator:"peijun",at:Date.now(),reason:""};
  await assertSucceeds(set(log,data));
  await assertFails(set(log,{...data,reason:"tampered"}));
  await assertFails(set(log,null));
});
