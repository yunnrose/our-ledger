import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const rules = JSON.parse(readFileSync(new URL("../database.rules.v2.json", import.meta.url), "utf8")).rules;

test("RTDB defaults deny all access",()=>{
  assert.equal(rules[".read"],false);
  assert.equal(rules[".write"],false);
});

test("ledger records require authenticated fixed member and matching UID",()=>{
  const read=rules.ourLittleLedger.transactions[".read"];
  const write=rules.ourLittleLedger.transactions["$transactionId"][".write"];
  for(const expression of [read,write]){
    assert.match(expression,/auth != null/);
    assert.match(expression,/auth\.token\.app === 'ourLittleLedger'/);
    assert.match(expression,/auth\.token\.member === 'peijun'/);
    assert.match(expression,/auth\.token\.member === 'benson'/);
    assert.match(expression,/memberUids/);
    assert.match(expression,/auth\.uid/);
  }
});

test("invitation hashes and member UID registry cannot be accessed by clients",()=>{
  for(const node of ["invitations","memberUids"]){
    assert.equal(rules.ourLittleLedger[node][".read"],false);
    assert.equal(rules.ourLittleLedger[node][".write"],false);
  }
});

test("audit log is append-only and binds operator to authenticated member",()=>{
  const node=rules.ourLittleLedger.auditLogs["$auditId"];
  assert.match(node[".write"],/!data\.exists\(\)/);
  assert.match(node[".write"],/newData\.exists\(\)/);
  assert.match(node[".validate"],/operator/);
  assert.match(node[".validate"],/auth\.token\.member/);
});

test("record rules validate integer TWD, supported types, status and exact split sum",()=>{
  const validate=rules.ourLittleLedger.transactions["$transactionId"][".validate"];
  for(const fragment of ["type","title","amount","payer","date","status","createdBy","createdAt","shares","receiver"]) assert.ok(validate.includes(fragment));
  assert.match(validate,/amount.*% 1 === 0/);
  assert.match(validate,/shares/);
  assert.match(validate,/status/);
});
