import test from "node:test";
import assert from "node:assert/strict";
import {
  integerAmount, buildExpenseShares, calculateV2Settlement,
  calculateExperience, validateRepayment, validateNewTransaction
} from "../v2/ledger-domain.js";

const now = new Date("2026-11-25T04:00:00.000Z");
const expense = (overrides={}) => ({
  type:"expense",title:"晚餐",amount:1000,payer:"benson",
  shares:{peijun:500,benson:500},date:"2026-11-25",
  status:"confirmed",...overrides
});

test("金額只接受正整數；待補的 0 僅在 schema 驗證中允許",()=>{
  for(const v of [null,"",0,-1,1.5,"2.5",NaN,Infinity]) assert.equal(integerAmount(v),null);
  assert.equal(integerAmount("12"),12);
  assert.equal(integerAmount(0,{allowZero:true}),0);
});

test("平分奇數金額由付款人多負擔 1 元",()=>{
  assert.deepEqual(buildExpenseShares(101,"peijun"),{peijun:51,benson:50});
  assert.deepEqual(buildExpenseShares(101,"benson"),{peijun:50,benson:51});
});

test("全額負擔模式正確",()=>{
  assert.deepEqual(buildExpenseShares(500,"peijun","peijun"),{peijun:500,benson:0});
  assert.deepEqual(buildExpenseShares(500,"benson","benson"),{peijun:0,benson:500});
  assert.throws(()=>buildExpenseShares(0,"benson"));
  assert.throws(()=>buildExpenseShares(100,"invalid"));
});

test("Benson 付平分支出，結算為 Benson 欠佩筠 500",()=>{
  const r=calculateV2Settlement({a:expense()},now);
  assert.equal(r.net,500);
  assert.equal(r.monthlyExpense,1000);
  assert.equal(r.pendingCount,0);
});

test("佩筠付平分支出，結算為佩筠欠 Benson 500",()=>{
  const r=calculateV2Settlement({a:expense({payer:"peijun",shares:{peijun:500,benson:500}})},now);
  assert.equal(r.net,-500);
});

test("單方負擔與付款人相符時計算正確",()=>{
  const r=calculateV2Settlement({a:expense({amount:300,payer:"benson",shares:{peijun:300,benson:0}})},now);
  assert.equal(r.net,-300);
});

test("還款抵銷欠款；不同方向不會被誤算為支出",()=>{
  const r=calculateV2Settlement({
    a:expense(),
    b:{type:"repayment",title:"還款",amount:200,payer:"benson",receiver:"peijun",date:"2026-11-25",status:"confirmed"}
  },now);
  assert.equal(r.net,300);
  assert.equal(r.monthlyExpense,1000);
});

test("待補紀錄不計入月支出與結算；作廢紀錄完全排除",()=>{
  const r=calculateV2Settlement({
    a:expense({amount:0,shares:{peijun:0,benson:0},status:"pending"}),
    b:expense({amount:900,status:"voided"}),
    c:expense()
  },now);
  assert.equal(r.pendingCount,1);
  assert.equal(r.net,500);
  assert.equal(r.monthlyExpense,1000);
});

test("無效 split 合計、無效付款人、負數及小數不參與結算",()=>{
  const r=calculateV2Settlement({
    a:expense({shares:{peijun:100,benson:100}}),
    b:expense({payer:"hacker"}),
    c:expense({amount:10.5,shares:{peijun:5,benson:5.5}}),
    d:expense({amount:-10})
  },now);
  assert.equal(r.net,0);
  assert.equal(r.monthlyExpense,0);
});

test("非當月支出不計入本月統計，但仍影響終身結算",()=>{
  const r=calculateV2Settlement({a:expense({date:"2026-10-31"})},now);
  assert.equal(r.net,500);
  assert.equal(r.monthlyExpense,0);
});

test("EXP 只獎勵有效支出、還款及完成待補，不看金額",()=>{
  const r=calculateExperience({
    a:expense({amount:10}),
    b:{type:"repayment",status:"confirmed",amount:1,payer:"benson",receiver:"peijun"},
    c:expense({completedFromPending:true}),
    d:expense({status:"pending",amount:0,shares:{peijun:0,benson:0}}),
    e:expense({status:"voided"})
  });
  assert.equal(r.xp,45);
  assert.equal(r.level,1);
  assert.equal(r.progress,45);
});

test("EXP 每 100 點升級，等級與進度不受消費金額影響",()=>{
  const records={};
  for(let i=0;i<10;i++) records[i]=expense({amount:1});
  assert.deepEqual(calculateExperience(records),{xp:100,level:2,progress:0});
});

test("還款驗證方向、金額、超額及收款人",()=>{
  assert.equal(validateRepayment({payer:"benson",receiver:"peijun",amount:300},500),null);
  assert.equal(validateRepayment({payer:"peijun",receiver:"benson",amount:300},500),"wrong_payer");
  assert.equal(validateRepayment({payer:"benson",receiver:"peijun",amount:501},500),"overpayment");
  assert.equal(validateRepayment({payer:"benson",receiver:"benson",amount:1},500),"payer_receiver");
  assert.equal(validateRepayment({payer:"benson",receiver:"peijun",amount:0},500),"invalid_amount");
  assert.equal(validateRepayment({payer:"benson",receiver:"peijun",amount:1},0),"nothing_due");
});

test("新增支出 schema 驗證：有效、待補及無效 shares",()=>{
  assert.equal(validateNewTransaction(expense(),"peijun"),null);
  assert.equal(validateNewTransaction(expense({amount:0,status:"pending",shares:{peijun:0,benson:0}}),"peijun"),null);
  assert.equal(validateNewTransaction(expense({shares:{peijun:600,benson:500}}),"peijun"),"invalid_shares");
  assert.equal(validateNewTransaction(expense({title:""}),"peijun"),"invalid_title");
  assert.equal(validateNewTransaction(expense({date:"2026-02-30"}),"peijun"),null); // date shape is checked; calendar validity is server-side TODO
});

test("還款 schema 驗證拒絕付款人等於收款人",()=>{
  assert.equal(validateNewTransaction({type:"repayment",title:"還款",amount:100,payer:"benson",receiver:"peijun",date:"2026-11-25",status:"confirmed"},"peijun"),null);
  assert.equal(validateNewTransaction({type:"repayment",title:"還款",amount:100,payer:"benson",receiver:"benson",date:"2026-11-25",status:"confirmed"},"peijun"),"invalid_repayment");
});
