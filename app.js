// RIUのゲーム制作部屋の管理ページ：届いたフィードバックと直接連絡の一覧、回答を書いて自分のメールに送る
// データは Supabase。読めるのはログインした管理者だけ（決まりは setup.sql）
(function () {
  "use strict";
  var page = document.getElementById("page"), nav = document.getElementById("nav"), acts = document.getElementById("acts");
  var SAVED = "riuadmin:conn", conf = pick(), db = null, me = null, items = [], view = { status: "未対応", kind: "" }, live = null;
  var STATUS = ["未対応", "対応中", "済み"], KIND = { feedback: "フィードバック", contact: "直接連絡" };

  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
  function when(t) { var d = new Date(t); return d.toLocaleDateString("ja-JP", { month: "numeric", day: "numeric" }) + " " + d.toLocaleTimeString("ja-JP", { hour: "2-digit", minute: "2-digit" }); }
  function talk(t, bad) { var el = document.getElementById("talk"); el.textContent = t; el.className = "on" + (bad ? " bad" : ""); clearTimeout(talk.t); talk.t = setTimeout(function () { el.className = ""; }, 3200); }
  function route() { return location.hash.replace(/^#\/?/, "").split("/"); }
  function title(m) { if (m.subject) return m.subject; if (m.category) return m.category + (m.game ? "／" + m.game : ""); var t = m.body.split("\n")[0]; return t.length > 40 ? t.slice(0, 40) + "…" : t; }

  // ---------------------------------------------------------------- つなぎ先
  function pick() {
    var c = window.RIU_ADMIN || {};
    if (c.url && c.key) return { url: c.url, key: c.key, fixed: true };
    try { var s = JSON.parse(localStorage.getItem(SAVED) || "null"); if (s && s.url && s.key) return s; } catch (e) { /* 読めないときは準備から */ }
    return null;
  }
  function ref(url) { var m = /^https:\/\/([a-z0-9]+)\.supabase\.co/.exec(url || ""); return m ? m[1] : ""; }
  function dash(path) { return "https://supabase.com/dashboard/project/" + ref(conf.url) + path; }
  function headers(c) { return { apikey: c.key, Authorization: "Bearer " + c.key }; }
  function connect() { db = window.supabase.createClient(conf.url, conf.key, { auth: { persistSession: true, storageKey: "riuadmin:auth" } }); }

  // ---------------------------------------------------------------- 最初の準備（画面つきの案内。できたことが分かったら自動で次へ）
  var step = 0, timer = null, away = false;
  var STEPS = [
    { name: "プロジェクト", draw: function () {
      return "<h2>Supabase のプロジェクトを作る</h2><ol class=\"how\"><li>下のボタンで Supabase を開き、アカウントを作る（GitHub でログインできます）</li><li>「New project」を押す。名前は <code>riu-gameroom</code>、Region は <b>Northeast Asia (Tokyo)</b></li><li>Database Password は「Generate a password」でよい（ファイルやチャットには書かない）</li><li>「Create new project」を押して、準備が終わるまで待つ</li></ol>" +
        '<a class="btn" href="https://supabase.com/dashboard/new" target="_blank" rel="noopener" data-away>Supabase を開く</a><p class="note">このページにもどってくると、次の画面に進みます。</p>';
    }, back: function () { go(1); } },
    { name: "つなぐ", draw: function () {
      return "<h2>URL と公開用の鍵を貼る</h2><ol class=\"how\"><li>Supabase のプロジェクトで、左下の歯車（Project Settings）→「Data API」を開き、<b>Project URL</b> をコピーして下に貼る</li><li>「API Keys」を開き、<b>Publishable key</b>（<code>sb_publishable_</code> で始まる）か、「Legacy」の <b>anon public</b>（<code>eyJ</code> で始まる）をコピーして下に貼る</li></ol>" +
        '<label class="f"><span>Project URL</span><input id="u" placeholder="https://xxxx.supabase.co" autocomplete="off" spellcheck="false"></label><label class="f"><span>公開用の鍵</span><input id="k" placeholder="sb_publishable_… または eyJ…" autocomplete="off" spellcheck="false"></label>' +
        '<p class="said" id="said"></p><p class="note">secret key（<code>sb_secret_</code>）と service_role は秘密の鍵です。ここには貼らないでください。</p>';
    }, after: function () {
      var u = document.getElementById("u"), k = document.getElementById("k"), said = document.getElementById("said");
      if (conf) { u.value = conf.url; k.value = conf.key; }
      function check() {
        var url = u.value.trim().replace(/\/+$/, ""), key = k.value.trim();
        if (/^sb_secret_/.test(key) || /service_role/.test(atobSafe(key))) { said.className = "said bad"; said.textContent = "それは秘密の鍵です。消して、公開用の鍵を貼ってください。"; return; }
        if (!ref(url) || !(/^sb_publishable_/.test(key) || /^eyJ/.test(key))) { said.className = "said"; said.textContent = ""; return; }
        said.className = "said"; said.textContent = "確かめています…";
        fetch(url + "/auth/v1/settings", { headers: headers({ key: key }) }).then(function (r) {
          if (!r.ok) throw 0;
          conf = { url: url, key: key }; localStorage.setItem(SAVED, JSON.stringify(conf)); connect(); said.textContent = "つながりました"; setTimeout(function () { go(2); }, 600);
        }).catch(function () { said.className = "said bad"; said.textContent = "つながりません。URL と鍵をもう一度コピーしてください。"; });
      }
      u.addEventListener("input", check); k.addEventListener("input", check); check();
    } },
    { name: "表", draw: function () {
      return "<h2>質問をためる表を作る</h2><ol class=\"how\"><li>「SQL をコピー」を押す</li><li>「SQL Editor を開く」を押し、出てきた所に貼って、右下の <b>Run</b> を押す（「destructive operation」と出たら「Run this query」）</li></ol>" +
        '<div class="two"><button class="btn" data-copy="setup.sql">SQL をコピー</button><a class="btn quiet" href="' + dash("/sql/new") + '" target="_blank" rel="noopener">SQL Editor を開く</a></div><p class="said" id="said">表ができるのを待っています…</p>';
    }, poll: function () {
      return fetch(conf.url + "/rest/v1/messages?select=id&limit=1", { headers: headers(conf) }).then(function (r) { return r.status !== 404; });
    } },
    { name: "アカウント", draw: function () {
      return "<h2>管理用のアカウントを作る</h2><ol class=\"how\"><li>「Users を開く」を押し、右上の「Add user」→「Create new user」</li><li>メールアドレスとパスワードを決めて、<b>Auto Confirm User</b> にチェックを入れて「Create user」（最初に作った1人だけが管理者になります）</li><li>同じメールアドレスとパスワードを下に入れて「ログイン」</li></ol>" +
        '<a class="btn quiet" href="' + dash("/auth/users") + '" target="_blank" rel="noopener">Users を開く</a>' + loginForm() ;
    }, after: function () { bindLogin(function () { go(4); }); } },
    { name: "登録を止める", draw: function () {
      return "<h2>ほかの人がアカウントを作れないようにする</h2><ol class=\"how\"><li>「設定を開く」を押す</li><li><b>Allow new users to sign up</b> をオフにして「Save changes」</li></ol><p class=\"note\">オフにしても、もう作ったアカウントではログインできます。</p>" +
        '<a class="btn" href="' + dash("/auth/providers") + '" target="_blank" rel="noopener">設定を開く</a><p class="said" id="said">オフになるのを待っています…</p>';
    }, poll: function () {
      return fetch(conf.url + "/auth/v1/settings", { headers: headers(conf) }).then(function (r) { return r.json(); }).then(function (s) { return !!s.disable_signup; });
    } },
    { name: "メール", draw: function () {
      return "<h2>回答を自分のメールで受け取る</h2><ol class=\"how\">" +
        '<li><a href="https://resend.com/signup" target="_blank" rel="noopener">Resend</a> で、回答を受け取りたいメールアドレスのアカウントを作る（無料。<b>このメールアドレスにだけ送れます</b>）</li>' +
        "<li>Resend の「API Keys」→「Create API Key」。出てきた <code>re_</code> で始まる鍵をコピーする（どこにも保存しない）</li>" +
        '<li>Supabase の <a href="' + dash("/functions/secrets") + '" target="_blank" rel="noopener">Edge Function Secrets</a> で、2つ足して「Save」<br><code>RESEND_API_KEY</code> ＝ さっきの鍵<br><code>ADMIN_EMAIL</code> ＝ Resend のメールアドレス</li>' +
        '<li>「コードをコピー」を押す。<a href="' + dash("/functions") + '" target="_blank" rel="noopener">Edge Functions</a> の「Deploy a new function」→「Via Editor」で、名前を <code>send-answer</code> にして、中身を全部消してから貼り、「Deploy function」</li></ol>' +
        '<button class="btn quiet" data-copy="send-answer.ts">コードをコピー</button><p class="said" id="said">関数ができるのを待っています…</p><div id="test" hidden><button class="btn" data-test>テストのメールを送る</button></div>';
    }, poll: function () {
      return fetch(conf.url + "/functions/v1/send-answer", { method: "OPTIONS" }).then(function (r) { return r.status !== 404; }).catch(function () { return false; });
    }, ready: function () { document.getElementById("said").textContent = "関数ができました。テストのメールを送ってみてください。"; document.getElementById("test").hidden = false; } },
    { name: "できた", draw: function () {
      return "<h2>準備ができました</h2><p>公開サイトのフォームから届いた物が、ここに出ます。ほかの端末でもこのページを使うには、Claude に「管理ページの準備ができた」と伝えてください（URL と公開用の鍵を、管理ページと公開サイトに入れます）。</p>" +
        '<dl class="kv"><dt>Project URL</dt><dd><code>' + esc(conf.url) + "</code></dd><dt>公開用の鍵</dt><dd><code>" + esc(conf.key) + '</code></dd></dl><a class="btn" href="#/">一覧を見る</a>';
    } }
  ];
  function atobSafe(k) { try { return atob(k.split(".")[1] || ""); } catch (e) { return ""; } }
  function go(n) {
    step = n; clearInterval(timer); away = false;
    var s = STEPS[n];
    page.innerHTML = '<div class="setup"><ol class="dots">' + STEPS.map(function (x, i) { return '<li class="' + (i < n ? "done" : i === n ? "on" : "") + '"><span>' + (i + 1) + "</span>" + x.name + "</li>"; }).join("") + '</ol><section class="card">' + s.draw() +
      (s.poll || s.back ? '<p class="manual"><button class="link" data-next>できたら押す（自動で進まないとき）</button></p>' : "") + "</section></div>";
    if (s.after) s.after();
    if (s.poll) {
      var tick = function () { s.poll().then(function (ok) { if (!ok || step !== n) return; clearInterval(timer); if (s.ready) s.ready(); else go(n + 1); }).catch(function () { /* まだ */ }); };
      timer = setInterval(tick, 3000); tick();
    }
  }
  document.addEventListener("visibilitychange", function () {
    if (document.hidden) { away = true; return; }
    if (away && route()[0] === "setup" && STEPS[step].back) STEPS[step].back();
    away = false;
  });

  // ---------------------------------------------------------------- ログイン
  function loginForm() {
    return '<form class="login" data-login><label class="f"><span>メールアドレス</span><input type="email" name="email" required autocomplete="username"></label><label class="f"><span>パスワード</span><input type="password" name="password" required autocomplete="current-password"></label><button class="btn" type="submit">ログイン</button><p class="said"></p></form>';
  }
  function bindLogin(done) {
    var f = page.querySelector("[data-login]");
    f.addEventListener("submit", function (e) {
      e.preventDefault(); var said = f.querySelector(".said"), b = f.querySelector("button"); b.disabled = true; said.className = "said"; said.textContent = "ログインしています…";
      db.auth.signInWithPassword({ email: f.email.value.trim(), password: f.password.value }).then(function (r) {
        if (r.error) throw r.error;
        return db.rpc("is_admin");
      }).then(function (r) {
        if (!r.data) { said.className = "said bad"; said.textContent = "このアカウントは管理者ではありません（最初に作ったアカウントだけが管理者です）。"; db.auth.signOut(); return; }
        me = true; done();
      }).catch(function (err) { said.className = "said bad"; said.textContent = /Invalid login/.test(err && err.message) ? "メールアドレスかパスワードがちがいます。" : "ログインできません：" + (err && err.message || ""); })
        .then(function () { b.disabled = false; });
    });
  }

  // ---------------------------------------------------------------- 一覧と回答
  function load() {
    return db.from("messages").select("*").order("created_at", { ascending: false }).limit(500).then(function (r) { if (r.error) throw r.error; items = r.data; });
  }
  function count(s) { return items.filter(function (m) { return m.status === s; }).length; }
  function chrome() {
    var n = count("未対応");
    document.title = (n ? "(" + n + ") " : "") + "管理｜RIUのゲーム制作部屋";
    nav.innerHTML = me ? '<a href="#/" class="' + (route()[0] === "" ? "on" : "") + '">届いた物' + (n ? "<i>" + n + "</i>" : "") + '</a><a href="#/setup" class="' + (route()[0] === "setup" ? "on" : "") + '">準備</a>' : "";
    acts.innerHTML = me ? (("Notification" in window) && Notification.permission !== "granted" ? '<button class="ask" data-notify>通知をオン</button>' : "") + '<button class="ask" data-out>ログアウト</button>' : "";
  }
  function list() {
    var shown = items.filter(function (m) { return (!view.status || m.status === view.status) && (!view.kind || m.kind === view.kind); });
    function tab(key, value, label, n) { return '<button class="' + (view[key] === value ? "on" : "") + '" data-view="' + key + '" data-value="' + value + '">' + label + (n != null ? " <small>" + n + "</small>" : "") + "</button>"; }
    return '<h1 class="title">届いた物</h1><div class="bar"><div class="tabs">' + tab("status", "", "すべて", items.length) + STATUS.map(function (s) { return tab("status", s, s, count(s)); }).join("") + '</div><div class="tabs">' + tab("kind", "", "両方") + tab("kind", "feedback", "フィードバック") + tab("kind", "contact", "直接連絡") + "</div></div>" +
      (shown.length ? '<ul class="list">' + shown.map(function (m) {
        return '<li><a href="#/m/' + m.id + '" class="row s' + STATUS.indexOf(m.status) + '"><span class="tag ' + m.kind + '">' + KIND[m.kind] + '</span><span class="main"><b>' + esc(title(m)) + (m.shots && m.shots.length ? ' <em class="pic">画像 ' + m.shots.length + "</em>" : "") + "</b><small>" + esc(m.body.slice(0, 90)) + '</small></span><span class="st">' + esc(m.status) + '</span><time>' + when(m.created_at) + "</time></a></li>";
      }).join("") + "</ul>" : '<p class="empty">' + (items.length ? "ここに当てはまる物はありません。" : "まだ何も届いていません。公開サイトのフォームから届くと、ここに出ます。") + "</p>");
  }
  function detail(id) {
    var m = items.filter(function (x) { return x.id === id; })[0];
    if (!m) return '<a class="back" href="#/">一覧へもどる</a><p class="empty">見つかりません。消されたかもしれません。</p>';
    return '<a class="back" href="#/">一覧へもどる</a><article class="card msg"><div class="head"><span class="tag ' + m.kind + '">' + KIND[m.kind] + "</span><time>" + new Date(m.created_at).toLocaleString("ja-JP") + "</time></div><h1>" + esc(title(m)) + '</h1><dl class="kv">' +
      (m.game ? "<dt>どれについて</dt><dd>" + esc(m.game) + "</dd>" : "") + (m.category ? "<dt>種類</dt><dd>" + esc(m.category) + "</dd>" : "") +
      (m.kind === "feedback" && !m.reply_email ? "" : "<dt>返信用のメール</dt><dd>" + (m.reply_email ? '<a href="mailto:' + esc(m.reply_email) + "?subject=" + encodeURIComponent("Re: " + title(m)) + '">' + esc(m.reply_email) + "</a>" : "なし") + "</dd>") + '</dl><div class="body">' + esc(m.body) + "</div>" + (m.shots && m.shots.length ? '<div class="shots" data-shots>' + m.shots.map(function () { return '<a class="shot" target="_blank" rel="noopener"><span>読みこみ中…</span></a>'; }).join("") + "</div>" : "") +
      (m.info ? '<details class="env"><summary>環境の情報</summary><dl class="kv">' + [["page", "ページ"], ["browser", "ブラウザー"], ["language", "言語"], ["screen", "画面"], ["window", "窓"], ["scale", "倍率"], ["timezone", "時間帯"], ["site", "サイトの版"]].map(function (k) { return m.info[k[0]] != null ? "<dt>" + k[1] + "</dt><dd>" + esc(m.info[k[0]]) + "</dd>" : ""; }).join("") + "</dl></details>" : "") + "</article>" +
      '<section class="card"><div class="line"><label class="f inline"><span>状態</span><select data-status>' + STATUS.map(function (s) { return "<option" + (s === m.status ? " selected" : "") + ">" + s + "</option>"; }).join("") + '</select></label><button class="link danger" data-del>消す</button></div>' +
      '<label class="f"><span>メモ<small>自分だけが見る</small></span><textarea data-note rows="2" maxlength="4000">' + esc(m.note || "") + "</textarea></label></section>" +
      '<section class="card answer"><h2>回答</h2>' + (m.answered_at ? '<p class="note">' + new Date(m.answered_at).toLocaleString("ja-JP") + " に送りました。直して、もう一度送ることもできます。</p>" : "") +
      '<form data-answer><textarea name="answer" rows="8" required maxlength="8000" placeholder="回答を書く">' + esc(m.answer || "") + '</textarea><div class="two"><button class="btn" type="submit">送信</button></div><p class="said"></p><p class="note">送信すると、回答ともとの文が、設定した自分のメールアドレスに届きます。' + (m.reply_email ? "届いたメールに「返信」すると、送り先が質問した人（" + esc(m.reply_email) + "）になります。" : "この人は返信用のメールを入れていません。") + "</p></form></section>";
  }
  function draw() {
    var r = route();
    if (!conf) { if (r[0] !== "setup") { location.hash = "#/setup"; return; } }
    if (r[0] === "setup") { chrome(); if (!conf) go(0); else if (step === 0 && !me) go(1); else go(Math.max(step, 1)); return; }
    clearInterval(timer);
    if (!me) { chrome(); page.innerHTML = '<section class="card narrow"><h2>ログイン</h2>' + loginForm() + '<p class="note"><a class="link" href="#/setup">準備の画面</a></p></section>'; bindLogin(start); return; }
    chrome();
    page.innerHTML = r[0] === "m" ? detail(r[1]) : list();
    if (r[0] === "m") pictures(r[1]);
  }

  // 画像は外から見えない所にあるので、1時間だけ開ける URL をもらって出す
  function pictures(id) {
    var m = items.filter(function (x) { return x.id === id; })[0], box = page.querySelector("[data-shots]");
    if (!m || !box) return;
    db.storage.from("shots").createSignedUrls(m.shots, 3600).then(function (r) {
      if (r.error) throw r.error;
      [].forEach.call(box.children, function (a, i) { var u = r.data[i] && r.data[i].signedUrl; if (!u) { a.innerHTML = "<span>見つかりません</span>"; return; } a.href = u; a.innerHTML = '<img src="' + esc(u) + '" alt="スクリーンショット ' + (i + 1) + '">'; });
    }).catch(function () { [].forEach.call(box.children, function (a) { a.innerHTML = "<span>読みこめません</span>"; }); });
  }
  function save(id, patch, msg) {
    return db.from("messages").update(patch).eq("id", id).select().single().then(function (r) {
      if (r.error) throw r.error;
      items = items.map(function (x) { return x.id === id ? r.data : x; }); if (msg) talk(msg); chrome();
    }).catch(function (e) { talk("保存できませんでした：" + (e.message || ""), true); });
  }
  function call(body) {
    return db.functions.invoke("send-answer", { body: body }).then(function (r) {
      if (r.error) return (r.error.context && r.error.context.json ? r.error.context.json() : Promise.resolve({})).then(function (j) { throw new Error(j.error || r.error.message); });
      return r.data;
    });
  }

  document.addEventListener("click", function (e) {
    var t;
    if ((t = e.target.closest("[data-view]"))) { view[t.dataset.view] = t.dataset.value; draw(); }
    if (e.target.closest("[data-out]")) { db.auth.signOut().then(function () { me = null; items = []; if (live) db.removeChannel(live); location.hash = "#/"; draw(); }); }
    if (e.target.closest("[data-notify]")) { Notification.requestPermission().then(function () { chrome(); if (Notification.permission === "granted") talk("新しく届いたら知らせます（このページを開いている間）"); }); }
    if (e.target.closest("[data-next]")) go(step + 1);
    if ((t = e.target.closest("[data-copy]"))) {
      var b = t; fetch(t.dataset.copy, { cache: "no-store" }).then(function (r) { return r.text(); }).then(function (s) { return navigator.clipboard.writeText(s); }).then(function () { b.textContent = "コピーしました"; }).catch(function () { talk("コピーできませんでした", true); });
    }
    if ((t = e.target.closest("[data-test]"))) {
      t.disabled = true; var said = document.getElementById("said"); said.className = "said"; said.textContent = "送っています…";
      (me ? Promise.resolve() : db.auth.getSession().then(function (s) { if (!s.data.session) throw new Error("先にアカウントの画面でログインしてください"); me = true; }))
        .then(function () { return call({ test: true }); })
        .then(function () { said.textContent = "送りました。メールが届いたら完了です。"; setTimeout(function () { go(STEPS.length - 1); }, 2500); })
        .catch(function (err) { said.className = "said bad"; said.textContent = err.message; }).then(function () { t.disabled = false; });
    }
    if (e.target.closest("[data-del]") && confirm("この1件を消しますか？もとにはもどせません。")) {
      var id = route()[1], gone = (items.filter(function (x) { return x.id === id; })[0] || {}).shots || [];
      (gone.length ? db.storage.from("shots").remove(gone) : Promise.resolve()).then(function () { return db.from("messages").delete().eq("id", id); }).then(function (r) { if (r.error) return talk("消せませんでした", true); items = items.filter(function (x) { return x.id !== id; }); talk("消しました"); location.hash = "#/"; });
    }
  });
  document.addEventListener("change", function (e) {
    if (e.target.matches("[data-status]")) save(route()[1], { status: e.target.value }, "状態を「" + e.target.value + "」にしました");
    if (e.target.matches("[data-note]")) save(route()[1], { note: e.target.value || null }, "メモを保存しました");
  });
  document.addEventListener("submit", function (e) {
    var f = e.target.closest("[data-answer]"); if (!f) return; e.preventDefault();
    var id = route()[1], said = f.querySelector(".said"), b = f.querySelector("button"), text = f.answer.value.trim(); if (!text) return;
    b.disabled = true; said.className = "said"; said.textContent = "送っています…";
    call({ id: id, answer: text }).then(function () { return load(); }).then(function () { draw(); talk("回答を送りました"); })
      .catch(function (err) { said.className = "said bad"; said.textContent = "送れませんでした：" + err.message; b.disabled = false; });
  });
  window.addEventListener("hashchange", draw);

  // 新しく届いたら、一覧を直して知らせる
  function listen() {
    if (live) db.removeChannel(live);
    live = db.channel("messages").on("postgres_changes", { event: "INSERT", schema: "public", table: "messages" }, function (p) {
      var m = p.new; if (items.some(function (x) { return x.id === m.id; })) return;
      items.unshift(m); if (route()[0] === "") draw(); else chrome();
      talk(KIND[m.kind] + "が届きました");
      if ("Notification" in window && Notification.permission === "granted") { var n = new Notification(KIND[m.kind] + "が届きました", { body: title(m) + "\n" + m.body.slice(0, 80), tag: m.id }); n.onclick = function () { window.focus(); location.hash = "#/m/" + m.id; }; }
    }).subscribe();
  }
  function start() { return load().then(function () { listen(); if (route()[0] === "setup") location.hash = "#/"; draw(); }).catch(function (e) { page.innerHTML = '<p class="empty">読みこめませんでした：' + esc(e.message || "") + '</p><p><a class="link" href="#/setup">準備の画面</a></p>'; }); }

  if (!window.supabase) { page.innerHTML = '<p class="empty">部品を読みこめませんでした。インターネットを確かめて、開き直してください。</p>'; return; }
  if (!conf) { draw(); return; }
  connect();
  db.auth.getSession().then(function (s) {
    if (!s.data.session) { draw(); return; }
    return db.rpc("is_admin").then(function (r) { if (r.data) { me = true; return start(); } draw(); });
  }).catch(function () { draw(); });
})();
