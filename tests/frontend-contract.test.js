import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const app = readFileSync(new URL("../v2/app.js", import.meta.url), "utf8");
const html = readFileSync(new URL("../v2/index.html", import.meta.url), "utf8");
const functions = readFileSync(new URL("../functions/index.js", import.meta.url), "utf8");

test("首頁統計欄位與帳務 domain 回傳契約一致", () => {
  assert.match(app, /money\(s\.monthlyExpense\)/);
  assert.match(app, /s\.pendingCount\s*\+\s*["'] 筆["']/);
  assert.doesNotMatch(app, /money\(s\.month\)/);
  assert.doesNotMatch(app, /s\.pending\s*\+\s*["'] 筆["']/);
});

test("正式登入必須啟用 App Check，不可靜默略過", () => {
  assert.match(app, /if\s*\(!appCheckSiteKey\)\s*throw new Error/);
  assert.match(app, /initializeAppCheck\(app/);
  assert.match(functions, /enforceAppCheck:\s*true/);
});

test("前端程式引用的固定 DOM ID 均存在於 HTML", () => {
  const referenced = new Set([...app.matchAll(/\$\(["']([A-Za-z][A-Za-z0-9_-]*)["']\)/g)].map(m => m[1]));
  const declared = new Set([...html.matchAll(/\bid=["']([A-Za-z][A-Za-z0-9_-]*)["']/g)].map(m => m[1]));
  const missing = [...referenced].filter(id => !declared.has(id));
  assert.deepEqual(missing, [], "HTML 缺少 app.js 使用的元素 ID");
});
