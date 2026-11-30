# 佩筠 × Benson 的小帳本♡

一起吃飯、一起旅行，也一起記下幸福。

## 目前開發內容

- 新版可愛奇幻 RPG 首頁與雙人角色面板。
- 專屬一次性邀請碼登入（Callable Function + App Check）。
- 支出新增：平分、佩筠全額負擔、Benson 全額負擔；可先建立待補金額。
- 待補紀錄補登金額後轉為已確認。
- 還款新增，依目前結算方向及未結清金額限制。
- 支出與還款可作廢，保留作廢原因與稽核紀錄。
- Realtime Database 即時監聽同步。
- EXP、等級、日常任務與里程碑成就由有效紀錄推算，不以消費金額計分。
- JSON 備份與 CSV 匯出。
- CI 檢查帳務核心測試、JavaScript 語法及 Firebase JSON 格式。

## 資料模型

所有新版資料放在 `/ourLittleLedger/`，與舊版 `/transactions/`、`/logs/` 分開。

- `transactions/{id}`：支出及還款；狀態為 `pending`、`confirmed`、`voided`。
- `auditLogs/{id}`：建立、補登、作廢事件；採新增式紀錄。
- `memberUids/{member}`：由 Admin SDK 管理固定成員 UID，客戶端不可讀寫。
- `invitations/{sha256}`：只存邀請碼 SHA-256、成員、期限及使用時間；客戶端不可讀寫。

金額採 TWD 正整數。平分遇奇數時由付款人多負擔 1 元。待補與作廢紀錄不納入統計及結算。正結餘代表 Benson 應付給佩筠，負結餘代表佩筠應付給 Benson。

## 尚待正式啟用前確認

1. Firebase App Check 已建立 Web reCAPTCHA v3 site key，並將 site key 放入 GitHub Secret `FIREBASE_CONFIG_JS` 的 `appCheckSiteKey` 欄位。
2. Firebase Realtime Database 的 instance URL 與 GitHub Secret 中的 `firebaseConfig` 相符。
3. 使用 Firebase Emulator Suite / 測試專案驗證 Rules 的讀寫、待補、還款、作廢與跨成員同步。
4. 以管理者身分建立兩組不同、一次性、具期限的邀請碼；資料庫只存 SHA-256 雜湊。
5. 確認後才部署新版至 GitHub Pages。正式網站與舊資料在此之前保持不變。

## 重要

目前程式碼位於 `rebuild/our-little-ledger` 開發分支及 Draft PR。尚未合併、尚未部署，也沒有修改或刪除舊版 Firebase 資料。新版安全規則尚未套用至正式資料庫。
