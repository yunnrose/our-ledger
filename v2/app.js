import * as firebaseWebConfig from "../js/firebase-config.js";
import { initializeApp } from "https://www.gstatic.com/firebasejs/10.14.1/firebase-app.js";
import { initializeAppCheck, ReCaptchaV3Provider } from "https://www.gstatic.com/firebasejs/10.14.1/firebase-app-check.js";
import { getAuth, signInWithCustomToken, onAuthStateChanged, signOut } from "https://www.gstatic.com/firebasejs/10.14.1/firebase-auth.js";
import { getDatabase, ref, onValue, push, update, serverTimestamp } from "https://www.gstatic.com/firebasejs/10.14.1/firebase-database.js";
import { getFunctions, httpsCallable } from "https://www.gstatic.com/firebasejs/10.14.1/firebase-functions.js";

const $ = id => document.getElementById(id);
const money = n => "NT$ " + Math.round(Number(n)||0).toLocaleString("zh-TW");
const today = () => new Intl.DateTimeFormat("en-CA",{timeZone:"Asia/Taipei",year:"numeric",month:"2-digit",day:"2-digit"}).format(new Date());
const memberName = key => key === "peijun" ? "佩筠" : "Benson";
const members = ["peijun","benson"];
const config = firebaseWebConfig.firebaseConfig;
if (!config) throw new Error("Firebase 設定缺少 firebaseConfig 匯出。");
const app = initializeApp(config);
const appCheckSiteKey = firebaseWebConfig.appCheckSiteKey || "";
if (appCheckSiteKey) initializeAppCheck(app,{provider:new ReCaptchaV3Provider(appCheckSiteKey),isTokenAutoRefreshEnabled:true});
const auth = getAuth(app), db = getDatabase(app), functions = getFunctions(app,"asia-southeast1");
const redeemInvitation = httpsCallable(functions,"redeemInvitation");
let currentMember = null, transactions = {}, unsubscribe = null, busy = false;

$("todayLabel").textContent = new Intl.DateTimeFormat("zh-TW",{month:"numeric",day:"numeric",weekday:"short",timeZone:"Asia/Taipei"}).format(new Date());
$("expenseDate").value = today(); $("repayDate").value = today();
$("expensePayer").value = "peijun"; $("repayPayer").value = "peijun"; $("repayReceiver").value = "benson";

function status(message, target="loginHint"){ const el=$(target); if(el) el.textContent=message; }
function validAmount(v){ const n=Number(v); return Number.isSafeInteger(n)&&n>0?n:null; }
function calc(){
  let net=0, month=0, pending=0, confirmed=0, pendingDone=0;
  const m=today().slice(0,7);
  for(const tx of Object.values(transactions)){
    if(!tx||tx.status==="voided") continue;
    if(tx.type==="expense"&&tx.status==="pending"){pending++;continue;}
    if(tx.type==="expense"&&tx.status==="confirmed"){
      const amount=validAmount(tx.amount); if(!amount) continue;
      const shares=tx.shares||{};
      const own=Number(shares[tx.payer]||0);
      if(tx.payer==="peijun") net+=amount-own; else net-=amount-own;
      if(String(tx.date||"").startsWith(m)) month+=amount;
      confirmed++;
    } else if(tx.type==="repayment"&&tx.status==="confirmed"){
      const amount=validAmount(tx.amount); if(!amount) continue;
      net += tx.payer==="benson" ? -amount : amount;
      confirmed++;
    }
  }
  return {net,month,pending,confirmed,pendingDone};
}
function calcXp(){
  const live=Object.values(transactions).filter(t=>t&&t.status!=="voided");
  const expenses=live.filter(t=>t.type==="expense"&&t.status==="confirmed").length;
  const repayments=live.filter(t=>t.type==="repayment"&&t.status==="confirmed").length;
  const pendingCompleted=live.filter(t=>t.type==="expense"&&t.status==="confirmed"&&t.completedFromPending===true).length;
  return expenses*10+repayments*10+pendingCompleted*15;
}
function renderRpg(){
  const xp=calcXp(), level=Math.floor(xp/100)+1, within=xp%100;
  $("xpLabel").textContent="Lv. "+level+" · "+within+" / 100 EXP";
  $("xpProgress").style.width=within+"%";
  const todays=Object.values(transactions).filter(t=>t&&t.status!=="voided"&&t.date===today());
  const dailyRecorded=todays.some(t=>t.type==="expense"&&t.status==="confirmed");
  const hasPending=Object.values(transactions).some(t=>t&&t.type==="expense"&&t.status==="pending");
  const questList=document.querySelector(".quest-list");
  questList.innerHTML="";
  const quests=[
    {icon:"📜",title:"記下今天的共同花費",desc:"完成一筆今天的支出紀錄",reward:"+10 EXP",done:dailyRecorded},
    {icon:"🪄",title:"整理待補紀錄",desc:"將尚未確認的金額補齊",reward:"+15 EXP",done:!hasPending}
  ];
  for(const q of quests){
    const item=document.createElement("div");item.className="quest-item";
    const icon=document.createElement("span");icon.className="quest-icon";icon.textContent=q.done?"✓":q.icon;
    const info=document.createElement("div");const strong=document.createElement("strong");strong.textContent=q.title;
    const small=document.createElement("small");small.textContent=q.done?"今日任務已完成":" "+q.desc;info.append(strong,small);
    const reward=document.createElement("span");reward.className="quest-reward";reward.textContent=q.done?"已完成":q.reward;
    item.append(icon,info,reward);questList.append(item);
  }
  let badge=$("achievementSummary");
  if(!badge){badge=document.createElement("div");badge.id="achievementSummary";badge.className="achievement-summary";$("xpProgress").parentElement.insertAdjacentElement("afterend",badge);}
  const milestones=[{n:1,label:"初次記錄"},{n:10,label:"日常收藏家"},{n:25,label:"默契冒險家"}];
  const count=Object.values(transactions).filter(t=>t&&t.type==="expense"&&t.status==="confirmed").length;
  badge.textContent="✧ 成就："+milestones.filter(x=>count>=x.n).map(x=>x.label).join(" · ")+"（"+count+"/25）";
}
function render(){
  const s=calc();
  $("balanceValue").textContent=money(Math.abs(s.net));
  $("balanceCaption").textContent=s.net>0?"Benson 應付給佩筠":s.net<0?"佩筠應付給 Benson":"目前帳目已平衡 ♡";
  $("monthTotal").textContent=money(s.month); $("pendingTotal").textContent=s.pending+" 筆";
  $("signedInAs").textContent=memberName(currentMember)+" · 即時雲端同步中";
  renderRpg();
  const root=$("recentRecords");root.className="records";
  const list=Object.entries(transactions).filter(([,t])=>t&&t.status!=="voided").sort((a,b)=>(b[1].date||"").localeCompare(a[1].date||"")).slice(0,12);
  root.innerHTML="";
  if(!list.length){root.className="records empty-state";root.innerHTML='<div class="empty-heart">♡</div><strong>第一筆共同回憶，從今天開始</strong><p>新增一筆支出，讓你們的小帳本慢慢累積。</p>';return;}
  for(const [id,tx] of list){
    const row=document.createElement("article");row.className="record-row";
    const title=document.createElement("strong");title.textContent=tx.title||(tx.type==="repayment"?"還款":"未命名支出");
    const meta=document.createElement("span");meta.textContent=(tx.date||"")+" · "+(tx.type==="repayment"?"還款："+memberName(tx.payer)+" → "+memberName(tx.receiver):memberName(tx.payer)+" 付款")+" · "+(tx.status==="pending"?"待補":"已確認");
    const amount=document.createElement("b");amount.textContent=tx.status==="pending"?"待補金額":money(tx.amount);
    row.append(title,meta,amount);
    const actions=document.createElement("div");actions.className="record-actions";
    if(tx.type==="expense"&&tx.status==="pending"){
      const complete=document.createElement("button");complete.textContent="補上金額";complete.onclick=()=>completePending(id,tx);actions.append(complete);
    }
    const voidBtn=document.createElement("button");voidBtn.textContent="作廢";voidBtn.onclick=()=>voidRecord(id,tx);actions.append(voidBtn);
    row.append(actions);root.append(row);
  }
}
function recordPath(){return "ourLittleLedger/transactions";}
async function writeAudit(id,action,reason){
  const auditRef=push(ref(db,"ourLittleLedger/auditLogs"));
  return {[auditRef.key]:{transactionId:id,action,reason:reason||"",operator:currentMember,at:serverTimestamp()}};
}
async function addTransaction(tx){
  if(busy) return;busy=true;
  try{
    const itemRef=push(ref(db,recordPath()));
    const audit=await writeAudit(itemRef.key,"create","");
    await update(ref(db),{[recordPath()+"/"+itemRef.key]:{...tx,createdBy:currentMember,createdAt:serverTimestamp()},...Object.fromEntries(Object.entries(audit).map(([k,v])=>["ourLittleLedger/auditLogs/"+k,v]))});
    $("expenseDialog").close();$("repaymentDialog").close();status("紀錄已同步。","loginHint");
  }catch(e){alert("儲存失敗，請確認網路後重試。\n"+e.message);}
  finally{busy=false;}
}
async function completePending(id,tx){
  const raw=prompt("請輸入「"+(tx.title||"這筆紀錄")+"」的實際金額（NT$）");
  if(raw===null)return;
  const amount=validAmount(raw);if(!amount){alert("金額必須是大於 0 的整數。");return;}
  const payerShare=tx.splitType==="peijun"?0:tx.splitType==="benson"?amount:Math.ceil(amount/2);
  const shares=tx.splitType==="peijun"?{peijun:amount,benson:0}:tx.splitType==="benson"?{peijun:0,benson:amount}:{peijun:tx.payer==="peijun"?payerShare:amount-payerShare,benson:tx.payer==="benson"?payerShare:amount-payerShare};
  try{
    const audit=await writeAudit(id,"complete_pending","補上金額："+amount);
    await update(ref(db),{[recordPath()+"/"+id+"/amount"]:amount,[recordPath()+"/"+id+"/shares"]:shares,[recordPath()+"/"+id+"/status"]:"confirmed",[recordPath()+"/"+id+"/completedFromPending"]:true,[recordPath()+"/"+id+"/updatedAt"]:serverTimestamp(),...Object.fromEntries(Object.entries(audit).map(([k,v])=>["ourLittleLedger/auditLogs/"+k,v]))});
  }catch(e){alert("補登失敗："+e.message);}
}
async function voidRecord(id,tx){
  const reason=prompt("請輸入作廢原因（此紀錄會保留在稽核紀錄中）");if(reason===null)return;
  if(!reason.trim()){alert("請填寫作廢原因。");return;}
  try{
    const audit=await writeAudit(id,"void",reason.trim());
    await update(ref(db),{[recordPath()+"/"+id+"/status"]:"voided",[recordPath()+"/"+id+"/voidedBy"]:currentMember,[recordPath()+"/"+id+"/voidedAt"]:serverTimestamp(),[recordPath()+"/"+id+"/voidReason"]:reason.trim(),...Object.fromEntries(Object.entries(audit).map(([k,v])=>["ourLittleLedger/auditLogs/"+k,v]))});
  }catch(e){alert("作廢失敗："+e.message);}
}
$("loginForm").addEventListener("submit",async e=>{
  e.preventDefault();if(busy)return;busy=true;$("loginButton").disabled=true;
  try{const code=$("inviteCode").value.trim();const result=await redeemInvitation({code});await signInWithCustomToken(auth,result.data.customToken);$("inviteCode").value="";}
  catch(err){status("登入失敗："+(err.message||"請檢查邀請碼與 App Check 設定"));}
  finally{busy=false;$("loginButton").disabled=false;}
});
onAuthStateChanged(auth,user=>{
  if(unsubscribe){unsubscribe();unsubscribe=null;}
  if(!user){currentMember=null;transactions={};$("loginPanel").hidden=false;$("ledgerPanel").hidden=true;$("bottomNav").hidden=true;return;}
  currentMember=user.getIdTokenResult?null:null;
  user.getIdTokenResult().then(token=>{
    const member=token.claims.member;
    if(!members.includes(member)){signOut(auth);status("登入身分驗證失敗。");return;}
    currentMember=member;$("loginPanel").hidden=true;$("ledgerPanel").hidden=false;$("bottomNav").hidden=false;
    unsubscribe=onValue(ref(db,recordPath()),snap=>{transactions=snap.val()||{};render();},err=>status("雲端同步失敗："+err.message));
  }).catch(()=>{status("無法取得登入身分。");signOut(auth);});
});
$("addExpense").addEventListener("click",()=>{$("expensePayer").value=currentMember||"peijun";$("expenseDialog").showModal();});
$("repaymentBtn").addEventListener("click",()=>{$("repayPayer").value=currentMember||"peijun";$("repayReceiver").value=currentMember==="peijun"?"benson":"peijun";$("repaymentDialog").showModal();});
$("expenseForm").addEventListener("submit",async e=>{
  e.preventDefault();
  const title=$("expenseTitle").value.trim(),raw=$("expenseAmount").value,amount=raw===""?null:validAmount(raw);
  if(!title){alert("請輸入項目名稱。");return;}if(raw!==""&&!amount){alert("金額必須是大於 0 的整數。");return;}
  const payer=$("expensePayer").value,split=$("expenseSplit").value;
  let shares={peijun:0,benson:0};
  if(amount!==null){
    if(split==="peijun")shares.peijun=amount;
    else if(split==="benson")shares.benson=amount;
    else{const payerShare=Math.ceil(amount/2);shares[payer]=payerShare;shares[payer==="peijun"?"benson":"peijun"]=amount-payerShare;}
  }
  await addTransaction({type:"expense",title,amount:amount??0,payer,splitType:split,shares,date:$("expenseDate").value,category:$("expenseCategory").value,note:$("expenseNote").value.trim(),status:amount===null?"pending":"confirmed"});
  $("expenseForm").reset();$("expenseDate").value=today();
});
$("repaymentForm").addEventListener("submit",async e=>{
  e.preventDefault();const payer=$("repayPayer").value,receiver=$("repayReceiver").value,amount=validAmount($("repayAmount").value);
  if(!amount||payer===receiver){alert("請確認還款人、收款人與正整數金額。");return;}
  const net=calc().net,expected=net>0?"benson":net<0?"peijun":null;
  if(!expected){alert("目前沒有待結清款項。");return;}
  if(payer!==expected){alert("目前應由"+memberName(expected)+"還款。");return;}
  if(amount>Math.abs(net)){alert("還款金額不可超過目前未結清金額 "+money(Math.abs(net))+"。");return;}
  await addTransaction({type:"repayment",title:"還款",amount,payer,receiver,date:$("repayDate").value,status:"confirmed"});
  $("repaymentForm").reset();$("repayDate").value=today();
});
$("signOutBtn").addEventListener("click",()=>signOut(auth));
$("exportJsonBtn").addEventListener("click",()=>download("our-little-ledger-"+today()+".json",JSON.stringify({exportedAt:new Date().toISOString(),transactions},null,2),"application/json"));
$("exportCsvBtn").addEventListener("click",()=>{
  const rows=[["日期","類型","項目","金額","付款人","收款人","狀態","分類","備註"]];
  for(const t of Object.values(transactions)){if(!t)continue;rows.push([t.date||"",t.type||"",t.title||"",t.amount??"",t.payer||"",t.receiver||"",t.status||"",t.category||"",t.note||""]);}
  const csv="\uFEFF"+rows.map(r=>r.map(v=>'"'+String(v).replace(/"/g,'""')+'"').join(",")).join("\r\n");
  download("our-little-ledger-"+today()+".csv",csv,"text/csv;charset=utf-8");
});
function download(name,content,type){const a=document.createElement("a"),url=URL.createObjectURL(new Blob([content],{type}));a.href=url;a.download=name;a.click();URL.revokeObjectURL(url);}
$("allRecords").addEventListener("click",()=>alert("完整紀錄清單功能仍在開發中。"));
document.querySelectorAll(".nav-item").forEach(btn=>btn.addEventListener("click",()=>{document.querySelectorAll(".nav-item").forEach(x=>x.classList.remove("active"));btn.classList.add("active");if(btn.dataset.view!=="home")alert("此分頁仍在開發中，首頁與記帳功能可正常使用。");}));
