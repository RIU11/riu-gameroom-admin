// RIUのゲーム制作部屋：フィードバックとお問い合わせを受け取る Google Apps Script
// 使い方：script.new で新しいプロジェクトを作り、この中身を全部貼って保存 →「デプロイ」→「新しいデプロイ」→ 種類「ウェブアプリ」
//         「次のユーザーとして実行」＝自分、「アクセスできるユーザー」＝全員 →「デプロイ」→ 出てきた URL を管理ページに貼る
// 届いた物はスプレッドシート「RIUのゲーム制作部屋 届いた物」、画像はフォルダー「RIUのゲーム制作部屋 スクリーンショット」（どちらも自分のドライブ、自分だけ見られる）
// 回答は自分の Gmail から自分あてに送る（返信先は質問した人）

var COLS = ["id", "届いた日時", "種類", "用件", "本文", "返信用メール", "画像", "環境", "メモ", "回答した日時", "状態"];
var VERSION = 3; // 管理ページが、新しいコードに貼りかえてあるかを見分ける番号
var STATES = ["保留", "要検討", "解決済み"]; // フィードバックとお問い合わせの状態（新しく届いた物は保留）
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
  if (sh.getLastRow() === 0) { sh.appendRow(COLS); sh.setFrozenRows(1); }
  if (sh.getRange(1, COLS.length).getValue() !== COLS[COLS.length - 1]) sh.getRange(1, 1, 1, COLS.length).setValues([COLS]).setFontWeight("bold"); // 前の版の表にも新しい列の名前を足す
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
  var id = Utilities.getUuid(), shots = [], lost = 0;
  (m.shots || []).slice(0, 3).forEach(function (s, i) {
    if (!/^image\/(png|jpeg|webp|gif)$/.test(s.type || "")) return;
    var bytes = Utilities.base64Decode(String(s.data || ""));
    if (bytes.length > 5 * 1024 * 1024) return;
    // 画像を置けなくても（ドライブの許可が無いなど）、文は必ず受け取る
    try { shots.push(folder().createFile(Utilities.newBlob(bytes, s.type, id + "-" + (i + 1) + "." + s.type.split("/")[1])).getId()); }
    catch (err) { lost++; console.error(err); }
  });
  if (lost) body += "\n\n（画像を" + lost + "枚受け取れませんでした。Apps Script で mailTest を実行して、ドライブの許可を入れてください）";
  var info = m.info ? JSON.stringify(m.info).slice(0, 3000) : "";
  var lock = LockService.getScriptLock(); lock.waitLock(10000);
  try { sheet().appendRow([id, new Date(), KINDS[kind], subject, body, kind === "contact" ? mail : "", shots.join(","), info, "", "", "保留"]); } finally { lock.releaseLock(); }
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
    sheet(); folder(); props().setProperty("adminHash", digest(key)); return { ok: true }; // 表とフォルダーを作れてから登録する（許可が足りないときに合い鍵だけ残らないように）
  }
  if (!saved) return { error: "まだ管理用の端末がありません", fresh: true };
  if (digest(key) !== saved) return { error: "合い鍵がちがいます", denied: true };

  if (m.action === "check") return { ok: true, mail: true };
  if (m.action === "list") return { version: VERSION, items: rows().map(function (r) { return { id: r.id, created_at: r.created_at, kind: r.kind, subject: r.subject, body: r.body.slice(0, 200), shots: r.shots, answered_at: r.answered_at, status: r.status }; }) };
  var r = rows().filter(function (x) { return x.id === m.id; })[0];
  if (!r) return { error: "見つかりません" };
  if (m.action === "get") {
    var pics = r.shots.map(function (fid) { try { var b = DriveApp.getFileById(fid).getBlob(); return "data:" + b.getContentType() + ";base64," + Utilities.base64Encode(b.getBytes()); } catch (err) { return ""; } });
    return { item: r, pics: pics };
  }
  // メモと状態だけ保存する（メールは送らない）
  if (m.action === "save") {
    var st = STATES.indexOf(m.status) >= 0 ? m.status : r.status;
    var sh0 = sheet(); sh0.getRange(r.row, 9).setValue(String(m.answer || "").slice(0, 8000)); sh0.getRange(r.row, 11).setValue(st);
    return { ok: true, status: st };
  }
  if (m.action === "answer") {
    var answer = String(m.answer || "").trim().slice(0, 8000);
    if (!answer) return { error: "回答が空です" };
    var what = r.kind === "contact" ? "お問い合わせ" : "フィードバック";
    var when = Utilities.formatDate(new Date(r.created_at), "Asia/Tokyo", "yyyy/MM/dd HH:mm"), me = Session.getEffectiveUser().getEmail();
    var quote = "\n\n──── もとの" + what + "（" + when + "）────\n" + (r.subject ? "用件：" + r.subject + "\n\n" : "") + r.body;
    if (r.kind === "contact" && r.reply_email) {
      // お問い合わせ：質問した人に直接送る（控えは BCC で自分にも届く）。相手が返信すると自分に届く
      MailApp.sendEmail(r.reply_email, "【RIUのゲーム制作部屋】" + (r.subject ? "「" + r.subject + "」への" : "お問い合わせへの") + "回答", answer + "\n\n――\nRIUのゲーム制作部屋\nhttps://riu11.github.io/riu-gameroom/" + quote, { name: "RIUのゲーム制作部屋", replyTo: me, bcc: me });
    } else {
      // フィードバック：メモを自分あてに送る
      MailApp.sendEmail(me, "【メモ】" + r.body.split("\n")[0].slice(0, 40), answer + quote, { name: "RIUのゲーム制作部屋" });
    }
    var sh = sheet(); sh.getRange(r.row, 9, 1, 2).setValues([[answer, new Date()]]);
    if (STATES.indexOf(m.status) >= 0) sh.getRange(r.row, 11).setValue(m.status);
    return { ok: true };
  }
  return { error: "知らない頼みです" };
}
function rows() {
  var sh = sheet(), n = sh.getLastRow(); if (n < 2) return [];
  return sh.getRange(2, 1, n - 1, COLS.length).getValues().map(function (v, i) {
    var info = null; try { info = v[7] ? JSON.parse(v[7]) : null; } catch (err) { info = null; }
    return { row: i + 2, id: String(v[0]), created_at: v[1] ? new Date(v[1]).toISOString() : "", kind: v[2] === "お問い合わせ" ? "contact" : "feedback", subject: String(v[3] || ""), body: String(v[4] || ""), reply_email: String(v[5] || ""),
      shots: v[6] ? String(v[6]).split(",") : [], info: info, answer: String(v[8] || ""), answered_at: v[9] ? new Date(v[9]).toISOString() : null,
      status: STATES.indexOf(String(v[10])) >= 0 ? String(v[10]) : (v[2] === "お問い合わせ" && v[9] ? "解決済み" : "保留") }; // 状態がまだ無い前のお問い合わせは、回答していれば解決済み
  }).reverse();
}

// 許可を入れるための関数：Apps Script の画面で「mailTest」を選んで実行し、承認の画面で「すべて選択」→「続行」
// （表・フォルダーを作り、自分あてに確認のメールを1通送る）
function mailTest() {
  ScriptApp.requireAllScopes(ScriptApp.AuthMode.FULL); // 足りない許可があれば、ここで承認の画面が出る
  sheet(); folder();
  MailApp.sendEmail(Session.getEffectiveUser().getEmail(), "RIUのゲーム制作部屋：メールの確認", "メールの許可が入りました。このメールは消してかまいません。");
}
