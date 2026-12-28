// RIUのゲーム制作部屋の管理ページ：届いた物の一覧と、回答を書いて自分のメールに送るだけ
// ログインはない。このブラウザーが覚えた「合い鍵」を、Supabase の Edge Function「admin」が確かめる
(function () {
  "use strict";
  var page = document.getElementById("page"), acts = document.getElementById("acts");
  var CONN = "riuadmin:conn", KEY = "riuadmin:key", KIND = { feedback: "フィードバック", contact: "直接連絡" };
  var conf = pickConf(), key = pickKey(), items = [], mailReady = true;

  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
  function when(t) { var d = new Date(t); return d.toLocaleDateString("ja-JP", { month: "numeric", day: "numeric" }) + " " + d.toLocaleTimeString("ja-JP", { hour: "2-digit", minute: "2-digit" }); }
  function talk(t, bad) { var el = document.getElementById("talk"); el.textContent = t; el.className = "on" + (bad ? " bad" : ""); clearTimeout(talk.t); talk.t = setTimeout(function () { el.className = ""; }, 3200); }
  function route() { return location.hash.replace(/^#\/?/, "").split("/"); }
  function title(m) { if (m.subject) return m.subject; var t = m.body.split("\n")[0]; return t.length > 40 ? t.slice(0, 40) + "…" : t; }

  // ---------------------------------------------------------------- つなぎ先と合い鍵
  // URL の後ろに何が付いていても、管理画面の URL（/project/xxxx）でも、プロジェクトの番号だけを取り出す
  function ref(s) { var m = /([a-z0-9]{20})\.supabase\.co/.exec(s || "") || /\/project\/([a-z0-9]{20})/.exec(s || ""); return m ? m[1] : ""; }
  function pickConf() {
    var c = window.RIU_ADMIN || {};
    if (c.url && c.key) return { url: c.url, key: c.key };
    try { var s = JSON.parse(localStorage.getItem(CONN) || "null"); if (s && ref(s.url) && s.key) return { url: "https://" + ref(s.url) + ".supabase.co", key: s.key }; } catch (e) { /* 準備から */ }
    localStorage.removeItem(CONN); return null;
  }
  function pickKey() {
    var m = /[#&]k=([0-9a-f]{64})/.exec(location.hash);
    if (m) { localStorage.setItem(KEY, m[1]); history.replaceState(null, "", location.pathname + "#/"); }
    return localStorage.getItem(KEY) || "";
  }
  function headers() { var h = { apikey: conf.key, "Content-Type": "application/json" }; if (/^eyJ/.test(conf.key)) h.Authorization = "Bearer " + conf.key; return h; }
  function dash(path) { return "https://supabase.com/dashboard/project/" + ref(conf.url) + path; }
  // 管理の頼みは全部ここを通す
  function call(action, more) {
    if (navigator.onLine === false) return Promise.reject(new Error("インターネットにつながっていません"));
    return fetch(conf.url + "/functions/v1/admin", { method: "POST", headers: headers(), body: JSON.stringify(Object.assign({ action: action, key: key }, more || {})) })
      .then(function (r) {
        if (r.status === 404) { var e = new Error("関数がまだありません"); e.missing = true; throw e; }
        return r.json().catch(function () { return {}; }).then(function (j) { if (!r.ok) { var e = new Error(j.error || j.msg || j.message || "うまくいきませんでした（" + r.status + "）"); e.status = r.status; e.fresh = j.fresh; throw e; } return j; });
      });
  }

  // ---------------------------------------------------------------- 準備（足りない物だけを出す）
  function connectView() {
    page.innerHTML = '<section class="card narrow"><h2>Supabase とつなぐ</h2><p>Supabase のプロジェクトの画面で、左下の歯車（Project Settings）→「API Keys」を開き、<b>Publishable key</b> をコピーして貼ってください。URL は、ブラウザーの上のアドレスをそのまま貼れば大丈夫です。</p>' +
      '<label class="f"><span>URL</span><input id="u" placeholder="https://supabase.com/dashboard/project/…" autocomplete="off" spellcheck="false"></label><label class="f"><span>Publishable key</span><input id="k" placeholder="sb_publishable_…" autocomplete="off" spellcheck="false"></label><p class="said" id="said"></p></section>';
    var u = document.getElementById("u"), k = document.getElementById("k"), said = document.getElementById("said");
    function check() {
      var r = ref(u.value), m = k.value.match(/sb_publishable_[A-Za-z0-9_-]+|sb_secret_[A-Za-z0-9_-]+|eyJ[A-Za-z0-9_.-]+/), v = m ? m[0] : "";
      if (/^sb_secret_/.test(v) || /service_role/.test(jwt(v))) { said.className = "said bad"; said.textContent = "それは秘密の鍵です。消して、Publishable key を貼ってください。"; return; }
      if (!r || !v) { said.className = "said"; said.textContent = u.value && !r ? "URL の中に、プロジェクトの番号が見つかりません。" : ""; return; }
      said.className = "said"; said.textContent = "確かめています…";
      var c = { url: "https://" + r + ".supabase.co", key: v }, h = { apikey: v }; if (/^eyJ/.test(v)) h.Authorization = "Bearer " + v;
      fetch(c.url + "/auth/v1/settings", { headers: h }).then(function (res) {
        if (res.status === 401 || res.status === 403) throw new Error("鍵");
        if (!res.ok) throw new Error("URL");
        conf = c; localStorage.setItem(CONN, JSON.stringify(c)); said.textContent = "つながりました"; setTimeout(start, 500);
      }).catch(function (e) { said.className = "said bad"; said.textContent = e.message === "鍵" ? "鍵がちがうようです。Publishable key をもう一度コピーしてください。" : "つながりません。URL をもう一度コピーしてください。"; });
    }
    u.addEventListener("input", check); k.addEventListener("input", check);
  }
  function jwt(k) { try { return atob(k.split(".")[1] || ""); } catch (e) { return ""; } }

  function offline() { page.innerHTML = '<p class="empty">インターネットにつながっていません。つながったら、開き直してください。</p>'; }
  function setupView() {
    // 表があるか（無ければ 404）。関数は call で分かる
    var h = { apikey: conf.key }; if (/^eyJ/.test(conf.key)) h.Authorization = "Bearer " + conf.key;
    fetch(conf.url + "/rest/v1/messages?select=id&limit=1", { headers: h }).then(function (r) { return r.status !== 404; }).catch(function () { return false; }).then(function (table) {
      page.innerHTML = '<div class="setup"><h1 class="title">はじめの準備</h1><p class="note top">2つだけです。終わると自動で次に進みます。</p>' +
        '<section class="card step' + (table ? " ok" : "") + '"><h2><span>1</span>表を作る' + (table ? "<em>できました</em>" : "") + '</h2><p>「SQL をコピー」→「SQL Editor を開く」→ 貼って右下の <b>Run</b>。</p><div class="two"><button class="btn" data-copy="setup.sql">SQL をコピー</button><a class="btn quiet" href="' + dash("/sql/new") + '" target="_blank" rel="noopener">SQL Editor を開く</a></div></section>' +
        '<section class="card step"><h2><span>2</span>管理の仕組みを置く</h2><p>「コードをコピー」→「Edge Functions を開く」→「Deploy a new function」→「Via Editor」。名前を <code>admin</code> にして、中身を全部消してから貼り、「Deploy function」。そのあと、その関数の設定で <b>Verify JWT</b>（Enforce JWT Verification）を<b>オフ</b>にして保存。</p><div class="two"><button class="btn" data-copy="admin.ts">コードをコピー</button><a class="btn quiet" href="' + dash("/functions") + '" target="_blank" rel="noopener">Edge Functions を開く</a></div></section>' +
        '<p class="said" id="said">待っています…</p><p class="note">つなぎ先：<code>' + esc(conf.url) + '</code>　' + (window.RIU_ADMIN && window.RIU_ADMIN.url ? "" : '<button class="link" data-reconnect>つなぎ直す</button>') + "</p></div>";
      clearInterval(setupView.t); setupView.t = setInterval(probe, 4000);
    });
  }
  // 関数ができたか（404 でなくなったか）を見る。Verify JWT がオンのままなら、そう知らせる
  function probe() {
    fetch(conf.url + "/functions/v1/admin", { method: "POST", headers: headers(), body: JSON.stringify({ action: "check", key: "0".repeat(64) }) }).then(function (r) {
      if (r.status === 404) return;
      return r.json().catch(function () { return {}; }).then(function (j) {
        if (j.fresh || r.status === 403) { start(); return; }
        var said = document.getElementById("said"); if (!said) return;
        said.className = "said bad"; said.textContent = r.status === 401 ? "関数はできました。あとは、その関数の設定で Verify JWT をオフにして保存してください。" : (j.error || j.message || "関数がうまく動いていません（" + r.status + "）");
      });
    }).catch(function () { /* 次で */ });
  }
  function claimView() {
    page.innerHTML = '<section class="card narrow"><h2>このブラウザーで管理する</h2><p>押すと、このブラウザーが管理ページの合い鍵を覚えます。次からは開くだけで一覧が出ます。</p><button class="btn" data-claim>このブラウザーで管理する</button><p class="said" id="said"></p></section>';
  }
  function lockedView(msg) {
    page.innerHTML = '<section class="card narrow"><h2>合い鍵がありません</h2><p>' + esc(msg) + '</p><p>管理しているブラウザーで右上の「ほかの端末で開く」を押してリンクをコピーし、そのリンクをこのブラウザーで開いてください。</p>' +
      '<label class="f"><span>リンクを貼って開く</span><input id="link" placeholder="https://riu11.github.io/riu-gameroom-admin/#k=…" autocomplete="off"></label></section>';
    document.getElementById("link").addEventListener("input", function (e) { var m = /k=([0-9a-f]{64})/.exec(e.target.value); if (m) { key = m[1]; localStorage.setItem(KEY, key); e.target.value = ""; start(); } });
  }

  // ---------------------------------------------------------------- 一覧と回答
  function bar() {
    acts.innerHTML = key && items ? '<button class="ask" data-share>ほかの端末で開く</button>' : "";
    var n = items.filter(function (m) { return !m.answered_at; }).length;
    document.title = (n ? "(" + n + ") " : "") + "管理｜RIUのゲーム制作部屋";
  }
  function mailNote() {
    return mailReady ? "" : '<section class="card warn"><b>回答のメールの設定がまだです。</b> <a href="https://resend.com/signup" target="_blank" rel="noopener">Resend</a> に、回答を受け取りたいメールアドレスで登録して「API Keys」で鍵を作り、Supabase の <a href="' + dash("/functions/secrets") + '" target="_blank" rel="noopener">Edge Function Secrets</a> に <code>RESEND_API_KEY</code>（その鍵）と <code>ADMIN_EMAIL</code>（そのメールアドレス）を足してください。 <button class="link" data-recheck>足したら押す</button></section>';
  }
  function list() {
    return mailNote() + '<h1 class="title">届いた物</h1>' + (items.length ? '<ul class="list">' + items.map(function (m) {
      return '<li><a href="#/m/' + m.id + '" class="row' + (m.answered_at ? " done" : "") + '"><span class="tag ' + m.kind + '">' + KIND[m.kind] + '</span><span class="main"><b>' + esc(title(m)) + (m.shots && m.shots.length ? ' <em class="pic">画像 ' + m.shots.length + "</em>" : "") + "</b><small>" + esc(m.body.slice(0, 90)) + '</small></span><span class="st">' + (m.answered_at ? "回答済み" : "") + "</span><time>" + when(m.created_at) + "</time></a></li>";
    }).join("") + "</ul>" : '<p class="empty">まだ何も届いていません。公開サイトのフォームから届くと、ここに出ます。</p>');
  }
  function detail(m, pics) {
    var env = [["page", "ページ"], ["browser", "ブラウザー"], ["language", "言語"], ["screen", "画面"], ["window", "窓"], ["scale", "倍率"], ["timezone", "時間帯"], ["site", "サイトの版"]];
    return '<a class="back" href="#/">一覧へもどる</a>' + mailNote() + '<article class="card msg"><div class="head"><span class="tag ' + m.kind + '">' + KIND[m.kind] + "</span><time>" + new Date(m.created_at).toLocaleString("ja-JP") + "</time></div><h1>" + esc(title(m)) + "</h1>" +
      (m.kind === "contact" ? '<dl class="kv"><dt>返信用のメール</dt><dd>' + (m.reply_email ? esc(m.reply_email) : "なし") + "</dd></dl>" : "") +
      '<div class="body">' + esc(m.body) + "</div>" + (pics.length ? '<div class="shots">' + pics.map(function (u, i) { return u ? '<a class="shot" href="' + esc(u) + '" target="_blank" rel="noopener"><img src="' + esc(u) + '" alt="スクリーンショット ' + (i + 1) + '"></a>' : '<span class="shot">見つかりません</span>'; }).join("") + "</div>" : "") +
      (m.info ? '<details class="env"><summary>環境の情報</summary><dl class="kv">' + env.map(function (k) { return m.info[k[0]] != null ? "<dt>" + k[1] + "</dt><dd>" + esc(m.info[k[0]]) + "</dd>" : ""; }).join("") + "</dl></details>" : "") + "</article>" +
      '<section class="card answer"><h2>回答</h2>' + (m.answered_at ? '<p class="note">' + new Date(m.answered_at).toLocaleString("ja-JP") + " に送りました。直して、もう一度送ることもできます。</p>" : "") +
      '<form data-answer><textarea name="answer" rows="8" required maxlength="8000" placeholder="回答を書く">' + esc(m.answer || "") + '</textarea><div class="two"><button class="btn" type="submit">送信</button></div><p class="said"></p><p class="note">送信すると、回答ともとの文が、自分のメールアドレスに届きます。' + (m.reply_email ? "届いたメールに「返信」すると、送り先が質問した人（" + esc(m.reply_email) + "）になります。" : "") + "</p></form></section>";
  }
  var ready = false;
  function draw() {
    bar();
    var r = route();
    if (r[0] !== "m") { page.innerHTML = list(); return; }
    page.innerHTML = '<a class="back" href="#/">一覧へもどる</a><p class="empty">読みこんでいます…</p>';
    call("get", { id: r[1] }).then(function (j) { if (route()[1] === r[1]) page.innerHTML = detail(j.item, j.pics || []); })
      .catch(function (e) { page.innerHTML = '<a class="back" href="#/">一覧へもどる</a><p class="empty">' + esc(e.message) + "</p>"; });
  }
  function refresh() { return call("list").then(function (j) { items = j.items || []; }); }

  // 足りない物を順に確かめて、その画面を出す
  function start() {
    clearInterval(setupView.t); ready = false;
    if (!conf) { bar(); connectView(); return; }
    if (!key) {
      // 管理用の端末がもうあるかは、ためしの合い鍵で聞く
      return fetch(conf.url + "/functions/v1/admin", { method: "POST", headers: headers(), body: JSON.stringify({ action: "check", key: "0".repeat(64) }) })
        .then(function (r) { if (r.status === 404 || r.status === 401) throw { missing: true }; return r.json(); })
        .then(function (j) { bar(); if (j.fresh) claimView(); else if (j.error) lockedView("このブラウザーは、まだ合い鍵を覚えていません。"); else setupView(); })
        .catch(function () { bar(); if (navigator.onLine === false) offline(); else setupView(); });
    }
    return call("check").then(function (j) { mailReady = j.mail; return refresh(); }).then(function () { ready = true; draw(); }).catch(function (e) {
      bar();
      if (e.missing || e.status === 401 && !e.fresh || e instanceof TypeError) setupView();
      else if (e.fresh) { key = ""; localStorage.removeItem(KEY); claimView(); }
      else if (e.status === 403) lockedView("このブラウザーの合い鍵は、使えなくなっています。");
      else page.innerHTML = '<p class="empty">' + esc(e.message) + "</p>";
    });
  }

  document.addEventListener("click", function (e) {
    var t;
    if ((t = e.target.closest("[data-copy]"))) {
      var b = t; fetch(t.dataset.copy, { cache: "no-store" }).then(function (r) { return r.text(); }).then(function (s) { return navigator.clipboard.writeText(s); }).then(function () { b.textContent = "コピーしました"; }).catch(function () { talk("コピーできませんでした", true); });
    }
    if ((t = e.target.closest("[data-claim]"))) {
      var btn = t; btn.disabled = true; var a = new Uint8Array(32); crypto.getRandomValues(a); var k = Array.from(a).map(function (x) { return x.toString(16).padStart(2, "0"); }).join("");
      key = k;
      call("claim").then(function () { localStorage.setItem(KEY, k); talk("このブラウザーで管理できるようになりました"); start(); })
        .catch(function (err) { key = ""; var said = document.getElementById("said"); said.className = "said bad"; said.textContent = err.message; btn.disabled = false; });
    }
    if (e.target.closest("[data-share]")) {
      var link = location.origin + location.pathname + "#k=" + key;
      if (confirm("ほかの端末で開くためのリンクをコピーします。\nこのリンクを知っている人は、届いた物を読んで回答できます。自分の端末にだけ送ってください。")) navigator.clipboard.writeText(link).then(function () { talk("リンクをコピーしました"); });
    }
    if (e.target.closest("[data-recheck]")) start();
    if (e.target.closest("[data-reconnect]")) { localStorage.removeItem(CONN); conf = null; start(); }
  });
  document.addEventListener("submit", function (e) {
    var f = e.target.closest("[data-answer]"); if (!f) return; e.preventDefault();
    var id = route()[1], said = f.querySelector(".said"), b = f.querySelector("button"), text = f.answer.value.trim(); if (!text) return;
    b.disabled = true; said.className = "said"; said.textContent = "送っています…";
    call("answer", { id: id, answer: text }).then(refresh).then(function () { talk("回答を送りました"); draw(); })
      .catch(function (err) { said.className = "said bad"; said.textContent = "送れませんでした：" + err.message; b.disabled = false; });
  });
  window.addEventListener("hashchange", function () { if (ready) draw(); });
  // 開いている間は、1分ごとと、ページにもどったときに新しい物を見る
  function tick() { if (ready && route()[0] !== "m") refresh().then(function () { if (route()[0] !== "m") draw(); }).catch(function () { /* 次で */ }); }
  setInterval(tick, 60000); document.addEventListener("visibilitychange", function () { if (!document.hidden) tick(); });

  start();
})();
