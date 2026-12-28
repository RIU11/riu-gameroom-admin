// RIUのゲーム制作部屋：フィードバックとお問い合わせを受け取る Google Apps Script
// 使い方：script.new で新しいプロジェクトを作り、この中身を全部貼って保存 →「デプロイ」→「新しいデプロイ」→ 種類「ウェブアプリ」
//         「次のユーザーとして実行」＝自分、「アクセスできるユーザー」＝全員 →「デプロイ」→ 出てきた URL を管理ページに貼る
// 届いた物はスプレッドシート「RIUのゲーム制作部屋 届いた物」、画像はフォルダー「RIUのゲーム制作部屋 スクリーンショット」（どちらも自分のドライブ、自分だけ見られる）
// 回答は自分の Gmail から自分あてに送る（返信先は質問した人）

var COLS = ["id", "届いた日時", "種類", "用件", "本文", "返信用メール", "画像", "環境", "回答", "回答した日時"];
var KINDS = { feedback: "フィードバック", contact: "お問い合わせ" };

function doGet() { return out({ ok: true, name: "riu-gameroom" }); }

function doPost(e) {
  var input = {};
  try { input = JSON.parse(e.postData.contents); } catch (err) { return out({ error: "読めませんでした" }); }
  try {
    if (input.action === "send") return out(receive(input));
    return out(admin(input));
  } catch (err) { return out({ error: String(err && err.message || err) }); }
}

function out(o) { return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON); }
function props() { return PropertiesService.getScriptProperties(); }

// 表と画像の置き場（無ければ作る）
function sheet() {
  var id = props().getProperty("sheet"), ss = null;
  if (id) { try { ss = SpreadsheetApp.openById(id); } catch (err) { ss = null; } }
  if (!ss) { ss = SpreadsheetApp.create("RIUのゲーム制作部屋 届いた物"); props().setProperty("sheet", ss.getId()); }
  var sh = ss.getSheets()[0];
  if (sh.getLastRow() === 0) { sh.appendRow(COLS); sh.setFrozenRows(1); sh.getRange(1, 1, 1, COLS.length).setFontWeight("bold"); }
  return sh;
}
function folder() {
  var id = props().getProperty("folder");
  if (id) { try { return DriveApp.getFolderById(id); } catch (err) { /* 作り直す */ } }
  var f = DriveApp.createFolder("RIUのゲーム制作部屋 スクリーンショット"); props().setProperty("folder", f.getId()); return f;
}

// サイトから届いた物を1行足す
function receive(m) {
  if (m.botcheck) return { ok: true };
  var cache = CacheService.getScriptCache(), n = Number(cache.get("count") || 0);
  if (n > 40) return { error: "いま混み合っています。少し待ってから送ってください。" };
  cache.put("count", String(n + 1), 60);
  var kind = m.kind === "contact" ? "contact" : "feedback";
  var body = String(m.body || "").trim().slice(0, 4000), subject = String(m.subject || "").trim().slice(0, 120), mail = String(m.reply_email || "").trim().slice(0, 200);
  if (!body) return { error: "本文が空です" };
  if (kind === "contact" && !/^[^@\s]+@[^@\s]+$/.test(mail)) return { error: "返信用のメールアドレスを確かめてください" };
  var id = Utilities.getUuid(), shots = [];
  (m.shots || []).slice(0, 3).forEach(function (s, i) {
    if (!/^image\/(png|jpeg|webp|gif)$/.test(s.type || "")) return;
    var bytes = Utilities.base64Decode(String(s.data || ""));
    if (bytes.length > 5 * 1024 * 1024) return;
    var file = folder().createFile(Utilities.newBlob(bytes, s.type, id + "-" + (i + 1) + "." + s.type.split("/")[1]));
    shots.push(file.getId());
  });
  var info = m.info ? JSON.stringify(m.info).slice(0, 3000) : "";
  var lock = LockService.getScriptLock(); lock.waitLock(10000);
  try { sheet().appendRow([id, new Date(), KINDS[kind], subject, body, kind === "contact" ? mail : "", shots.join(","), info, "", ""]); } finally { lock.releaseLock(); }
  return { ok: true };
}

// ---------------------------------------------------------------- 管理ページから（合い鍵がいる）
function digest(s) { return Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, s).map(function (b) { return ("0" + (b & 255).toString(16)).slice(-2); }).join(""); }
function admin(m) {
  var key = String(m.key || "");
  if (key.length < 32) return { error: "合い鍵がありません" };
  var saved = props().getProperty("adminHash");
  if (m.action === "claim") {
    if (saved) return { error: "もう別の合い鍵で使われています。その端末の「ほかの端末で開く」を使ってください" };
    props().setProperty("adminHash", digest(key)); sheet(); folder(); return { ok: true };
  }
  if (!saved) return { error: "まだ管理用の端末がありません", fresh: true };
  if (digest(key) !== saved) return { error: "合い鍵がちがいます", denied: true };

  if (m.action === "check") return { ok: true, mail: true };
  if (m.action === "list") return { items: rows().map(function (r) { return { id: r.id, created_at: r.created_at, kind: r.kind, subject: r.subject, body: r.body.slice(0, 200), shots: r.shots, answered_at: r.answered_at }; }) };
  var r = rows().filter(function (x) { return x.id === m.id; })[0];
  if (!r) return { error: "見つかりません" };
  if (m.action === "get") {
    var pics = r.shots.map(function (fid) { try { var b = DriveApp.getFileById(fid).getBlob(); return "data:" + b.getContentType() + ";base64," + Utilities.base64Encode(b.getBytes()); } catch (err) { return ""; } });
    return { item: r, pics: pics };
  }
  if (m.action === "answer") {
    var answer = String(m.answer || "").trim().slice(0, 8000);
    if (!answer) return { error: "回答が空です" };
    var what = r.kind === "contact" ? "お問い合わせ" : "フィードバック";
    var text = answer + "\n\n──── もとの" + what + "（" + Utilities.formatDate(new Date(r.created_at), "Asia/Tokyo", "yyyy/MM/dd HH:mm") + "）────\n" + (r.subject ? "用件：" + r.subject + "\n\n" : "") + r.body +
      "\n\n返信用のメール：" + (r.reply_email || "なし") + (r.reply_email ? "\n（このメールに「返信」すると、送り先がこの人になります）" : "");
    var opt = { name: "RIUのゲーム制作部屋" }; if (r.reply_email) opt.replyTo = r.reply_email;
    MailApp.sendEmail(Session.getEffectiveUser().getEmail(), "【回答】" + (r.subject || r.body.split("\n")[0].slice(0, 40)), text, opt);
    var sh = sheet(); sh.getRange(r.row, 9, 1, 2).setValues([[answer, new Date()]]);
    return { ok: true };
  }
  return { error: "知らない頼みです" };
}
function rows() {
  var sh = sheet(), n = sh.getLastRow(); if (n < 2) return [];
  return sh.getRange(2, 1, n - 1, COLS.length).getValues().map(function (v, i) {
    var info = null; try { info = v[7] ? JSON.parse(v[7]) : null; } catch (err) { info = null; }
    return { row: i + 2, id: String(v[0]), created_at: v[1] ? new Date(v[1]).toISOString() : "", kind: v[2] === "お問い合わせ" ? "contact" : "feedback", subject: String(v[3] || ""), body: String(v[4] || ""), reply_email: String(v[5] || ""),
      shots: v[6] ? String(v[6]).split(",") : [], info: info, answer: String(v[8] || ""), answered_at: v[9] ? new Date(v[9]).toISOString() : null };
  }).reverse();
}
