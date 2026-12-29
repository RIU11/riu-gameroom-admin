// RIUのゲーム制作部屋の管理ページ：届いた物の一覧と、回答を書いて自分の Gmail に送るだけ
// 届いた物は自分の Google ドライブ（Apps Script「Code.gs」が受け取る）。ログインはなく、このブラウザーが覚えた「合い鍵」で開く
(function () {
  "use strict";
  var page = document.getElementById("page"), acts = document.getElementById("acts");
  var STATES = [["保留", "hold"], ["要検討", "todo"], ["解決済み", "solved"]], SCLS = { "保留": "hold", "要検討": "todo", "解決済み": "solved" };
  var URLKEY = "riuadmin:gas", KEY = "riuadmin:key", KIND = { feedback: "フィードバック", contact: "お問い合わせ" };
  // 学校や会社のアカウント（/a/macros/…/）や、いくつかのアカウントでログインしているとき（/u/1/）の形も受け付けて、ふつうの形に直す
  var GAS = /https:\/\/script\.google\.com\/(?:a\/macros\/[^\/\s]+|macros)(?:\/u\/\d+)?\/s\/([A-Za-z0-9_-]{20,})\/(exec|dev)/;
  function plain(id) { return "https://script.google.com/macros/s/" + id + "/exec"; }
  var gas = pickUrl(), key = pickKey(), items = [], ready = false, old = false;

  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
  function when(t) { var d = new Date(t); return d.toLocaleDateString("ja-JP", { month: "numeric", day: "numeric" }) + " " + d.toLocaleTimeString("ja-JP", { hour: "2-digit", minute: "2-digit" }); }
  function talk(t, bad) { var el = document.getElementById("talk"); el.textContent = t; el.className = "on" + (bad ? " bad" : ""); clearTimeout(talk.t); talk.t = setTimeout(function () { el.className = ""; }, 3200); }
  function route() { return location.hash.replace(/^#\/?/, "").split("/"); }
  function title(m) { if (m.subject) return m.subject; var t = m.body.split("\n")[0]; return t.length > 40 ? t.slice(0, 40) + "…" : t; }

  // ---------------------------------------------------------------- つなぎ先と合い鍵
  function pickUrl() { var c = (window.RIU_ADMIN || {}).gas; if (c) return c; var s = localStorage.getItem(URLKEY) || ""; var m = GAS.exec(s); return m ? plain(m[1]) : ""; }
  function pickKey() {
    var m = /[#&]k=([0-9a-f]{64})/.exec(location.hash);
    if (m) { localStorage.setItem(KEY, m[1]); history.replaceState(null, "", location.pathname + "#/"); }
    return localStorage.getItem(KEY) || "";
  }
  // 頼みは全部ここを通す（Content-Type を付けないので、Google 側で止められない）
  function call(action, more) {
    return fetch(gas, { method: "POST", body: JSON.stringify(Object.assign({ action: action, key: key }, more || {})) })
      .then(function (r) { return r.json(); })
      .then(function (j) { if (j.error) { var e = new Error(j.error); e.fresh = j.fresh; e.denied = j.denied; throw e; } return j; });
  }

  // ---------------------------------------------------------------- はじめの準備（画面つき。できたら自動で次へ）
  var step = 0;
  function setupView(n) {
    step = n || 0;
    var steps = [
      ["コードをコピー", '<p>下のボタンを押して、プログラムをコピーします。</p><button class="btn" data-copy="Code.gs" data-auto>コードをコピー</button>'],
      ["Apps Script に貼る", '<p>「Apps Script を開く」を押すと、Google の新しいプロジェクトが開きます。</p><ol class="how"><li>中に最初から入っている文字を<b>全部消す</b>（Ctrl + A → Delete）</li><li>コピーした物を貼る（Ctrl + V）</li><li>保存する（Ctrl + S）</li></ol><a class="btn" href="https://script.new" target="_blank" rel="noopener">Apps Script を開く</a><p class="note">このページにもどってくると、次に進みます。</p>'],
      ["ウェブアプリにする", '<ol class="how"><li>右上の青い「<b>デプロイ</b>」→「<b>新しいデプロイ</b>」</li><li>左の歯車 →「<b>ウェブアプリ</b>」を選ぶ</li><li>「次のユーザーとして実行」は<b>自分</b>、「アクセスできるユーザー」は<b>全員</b></li><li>「デプロイ」→「アクセスを承認」→ 自分の Google アカウントを選ぶ</li><li>「このアプリは Google で確認されていません」と出たら、左下の「<b>詳細</b>」→「<b>（安全ではないページ）に移動</b>」→「<b>許可</b>」（自分で作ったプログラムなので大丈夫です）</li><li>出てきた「<b>ウェブアプリ</b>」の URL の横の「コピー」を押す</li><li>編集の画面にもどり、上の関数の選択を「<b>mailTest</b>」にして「<b>実行</b>」→ 承認の画面で「<b>すべて選択</b>」→「続行」（表・フォルダー・メールの許可が入り、自分に確認のメールが届きます）</li></ol><p class="note">Google のアカウントにいくつもログインしていると、承認の窓が「ファイルを開くことができません」になります。そのときは InPrivate の窓（Ctrl + Shift + N）で、そのアカウントだけでログインして実行してください。</p>' +
        '<label class="f"><span>コピーした URL を貼る</span><input id="gasurl" placeholder="https://script.google.com/macros/s/…/exec" autocomplete="off" spellcheck="false"></label><p class="said" id="said"></p>'],
      ["できた", '<p>つながりました。最後に、このブラウザーで管理できるようにします。</p><button class="btn" data-claim>このブラウザーで管理する</button><p class="said" id="said"></p>' + (gas ? '<p class="note">ほかの端末と公開サイトでも使えるように、この URL を Claude に伝えてください：<br><code>' + esc(gas) + "</code></p>" : "")]
    ];
    page.innerHTML = '<div class="setup"><h1 class="title">はじめの準備</h1><ol class="dots">' + steps.map(function (s, i) { return '<li class="' + (i < step ? "done" : i === step ? "on" : "") + '"><span>' + (i + 1) + "</span>" + s[0] + "</li>"; }).join("") + '</ol><section class="card">' +
      "<h2>" + steps[step][0] + "</h2>" + steps[step][1] + (step < 3 ? '<p class="manual">' + (step ? '<button class="link" data-back>もどる</button>　' : "") + (step < 2 ? '<button class="link" data-next>次へ</button>' : "") + "</p>" : "") + "</section></div>";
    var input = document.getElementById("gasurl");
    if (input) {
      input.focus();
      input.addEventListener("input", function () {
        var v = input.value.trim(), m = GAS.exec(v), said = document.getElementById("said");
        if (!m) { said.className = "said" + (v ? " bad" : ""); said.textContent = v ? (/\/macros\/library\//.test(v) ? "これは「ライブラリ」の URL です。「デプロイ」→「新しいデプロイ」→ 歯車で「ウェブアプリ」を選んでデプロイし、出てきた「ウェブアプリ」の URL（/exec で終わる物）を貼ってください。" : /script\.google\.com\/(home|d\/|u\/\d+\/home)/.test(v) ? "これは編集の画面の URL です。「デプロイ」→「デプロイを管理」の「ウェブアプリ」の URL（/exec で終わる物）を貼ってください。" : "「/exec」で終わる、ウェブアプリの URL を貼ってください。") : ""; return; }
        if (m[2] === "dev") { said.className = "said bad"; said.textContent = "これはテスト用の URL（/dev）です。「デプロイ」→「デプロイを管理」の「ウェブアプリ」の URL（/exec で終わる物）を貼ってください。"; return; }
        var url = plain(m[1]);
        said.className = "said"; said.textContent = "確かめています…";
        fetch(url).then(function (r) { return r.text(); }).then(function (t) {
          var j = null; try { j = JSON.parse(t); } catch (e) { /* JSON でない */ }
          if (j && j.name === "riu-gameroom") { gas = url; localStorage.setItem(URLKEY, gas); start(); return; }
          throw new Error(/doGet/.test(t) ? "nocode" : "other");
        }).catch(function (e) {
          said.className = "said bad";
          said.innerHTML = (e && e.message === "nocode" ? "つながりましたが、コードが入っていません。Apps Script で貼ったあと<b>保存（Ctrl + S）</b>してから、「デプロイ」→「デプロイを管理」→ 鉛筆 → バージョンを「<b>新しいバージョン</b>」にして「デプロイ」を押してください。"
            : "つながりません。<a href=\"" + url + "\" target=\"_blank\" rel=\"noopener\">この URL を新しいタブで開いて</a>、何が出るかを見てください。<ul class=\"how\"><li><code>{\"ok\":true,\"name\":\"riu-gameroom\"}</code> と出る → もう一度ここに貼り直す</li><li>Google のログインや「アクセス権が必要です」が出る → 「アクセスできるユーザー」を「全員」にして、<b>新しいバージョンでデプロイし直す</b>（設定を変えただけでは前の版のまま）。学校のアカウントで作ったときは、ふだんの Gmail のアカウントで作り直す</li><li>「スクリプト関数が見つかりません：doGet」→ コードを貼って保存してから、新しいバージョンでデプロイし直す</li></ul>");
        });
      });
    }
  }
  var away = false;
  document.addEventListener("visibilitychange", function () { if (document.hidden) { away = true; return; } if (away && !gas && step === 1) setupView(2); away = false; });

  function lockedView(msg) {
    page.innerHTML = '<section class="card narrow"><h2>合い鍵がありません</h2><p>' + esc(msg) + '</p><p>管理しているブラウザーで右上の「ほかの端末で開く」を押してリンクをコピーし、そのリンクをこのブラウザーで開いてください。</p>' +
      '<label class="f"><span>リンクを貼って開く</span><input id="link" placeholder="https://riu11.github.io/riu-gameroom-admin/#k=…" autocomplete="off"></label></section>';
    document.getElementById("link").addEventListener("input", function (e) { var m = /k=([0-9a-f]{64})/.exec(e.target.value); if (m) { key = m[1]; localStorage.setItem(KEY, key); start(); } });
  }
  function failView(msg) { page.innerHTML = '<section class="card narrow"><h2>つながりません</h2><p>' + esc(msg) + '</p><button class="btn quiet" data-reset>URL を入れ直す</button></section>'; }

  // ---------------------------------------------------------------- 一覧と回答
  function stateOf(m) { return m.status || (m.answered_at ? "解決済み" : "保留"); }
  // Google 側のコードが前の版のときだけ出す案内
  function oldNote() {
    return old ? '<section class="card warn"><b>お問い合わせの状態の保存と、画像つきフィードバックの受け取りには、Google 側のコードの貼りかえが1回だけ必要です。</b><ol class="how"><li><button class="link" data-copy="Code.gs">コードをコピー</button></li><li><a href="https://script.google.com/home" target="_blank" rel="noopener">Apps Script</a> で、今使っているプロジェクトを開く</li><li>中の文字を全部消して貼り、保存する（Ctrl + A → Ctrl + V → Ctrl + S）</li><li>上の関数の選択を「<b>mailTest</b>」にして「<b>実行</b>」→ 承認の画面が出たら「<b>すべて選択</b>」→「続行」（画像を置くドライブの許可が入り、確認のメールが届きます）</li><li>「デプロイ」→「デプロイを管理」→ 鉛筆 → バージョンを「<b>新しいバージョン</b>」→「デプロイ」</li></ol><p class="note">終わったら、このページを読み直してください。URL と合い鍵は変わりません。</p></section>' : "";
  }
  function bar() {
    acts.innerHTML = ready ? '<button class="ask" data-share>ほかの端末で開く</button>' : "";
    var n = items.filter(function (m) { return stateOf(m) === "要検討" || m.kind === "contact" && !m.answered_at && stateOf(m) !== "解決済み"; }).length; // 要検討の物と、返事がまだのお問い合わせ（解決済みにした物は数えない）
    document.title = (n ? "(" + n + ") " : "") + "管理｜RIUのゲーム制作部屋";
  }
  function list() {
    return '<div class="titlebar"><h1 class="title">届いた物</h1><a class="link" href="#/firebase">アカウントとフレンドの準備 ›</a></div>' + oldNote() + (items.length ? '<ul class="list">' + items.map(function (m) {
      return '<li><a href="#/m/' + m.id + '" class="row' + (stateOf(m) === "解決済み" ? " done" : "") + '"><span class="tag ' + m.kind + '">' + KIND[m.kind] + '</span><span class="main"><b>' + esc(title(m)) + (m.shots && m.shots.length ? ' <em class="pic">画像 ' + m.shots.length + "</em>" : "") + (m.kind === "contact" && m.answered_at ? ' <em class="pic">回答済み</em>' : "") + "</b><small>" + esc(m.body.slice(0, 90)) + '</small></span>' + '<span class="st s-' + (SCLS[stateOf(m)] || "hold") + '">' + esc(stateOf(m)) + "</span>" + "<time>" + when(m.created_at) + "</time></a></li>";
    }).join("") + "</ul>" : '<p class="empty">まだ何も届いていません。公開サイトのフォームから届くと、ここに出ます。</p>');
  }
  function detail(m, pics) {
    var fb = m.kind === "feedback";
    var env = [["page", "ページ"], ["browser", "ブラウザー"], ["language", "言語"], ["screen", "画面"], ["window", "窓"], ["scale", "倍率"], ["timezone", "時間帯"], ["site", "サイトの版"]];
    return '<a class="back" href="#/">一覧へもどる</a><article class="card msg"><div class="head"><span class="tag ' + m.kind + '">' + KIND[m.kind] + "</span><time>" + new Date(m.created_at).toLocaleString("ja-JP") + "</time></div><h1>" + esc(title(m)) + "</h1>" +
      (m.kind === "contact" ? '<dl class="kv"><dt>返信用のメール</dt><dd>' + (m.reply_email ? esc(m.reply_email) : "なし") + "</dd></dl>" : "") +
      '<div class="body">' + esc(m.body) + "</div>" + (pics.length ? '<div class="shots">' + pics.map(function (u, i) { return u ? '<a class="shot" href="' + esc(u) + '" download="shot' + (i + 1) + '"><img src="' + esc(u) + '" alt="スクリーンショット ' + (i + 1) + '"></a>' : '<span class="shot">見つかりません</span>'; }).join("") + "</div>" : "") +
      (m.info ? '<details class="env"><summary>環境の情報</summary><dl class="kv">' + env.map(function (k) { return m.info[k[0]] != null ? "<dt>" + k[1] + "</dt><dd>" + esc(m.info[k[0]]) + "</dd>" : ""; }).join("") + "</dl></details>" : "") + "</article>" + (fb ? "" : oldNote()) +
      '<section class="card answer"><h2>' + (fb ? "状態とメモ" : "状態と回答") + "</h2>" +
      '<div class="states" role="radiogroup" aria-label="状態">' + STATES.map(function (x) { return '<button type="button" data-state="' + x[0] + '" class="s-' + x[1] + (stateOf(m) === x[0] ? " on" : "") + '" aria-pressed="' + (stateOf(m) === x[0]) + '">' + x[0] + "</button>"; }).join("") + "</div>" +
      (m.answered_at ? '<p class="note">' + new Date(m.answered_at).toLocaleString("ja-JP") + " に送りました。直して、もう一度送ることもできます。</p>" : "") +
      '<form data-answer' + (m.kind === "contact" && m.reply_email ? ' data-to="' + esc(m.reply_email) + '"' : "") + '><textarea name="answer" rows="8" maxlength="8000" placeholder="' + (fb ? "メモ（今後すること・直した内容など）" : "回答を書く") + '">' + esc(m.answer || "") + '</textarea><div class="two"><button class="btn quiet" type="button" data-save>保存</button><button class="btn" type="submit">送信</button></div><p class="said"></p><p class="note">「保存」は、ここに残すだけでメールは送りません。「送信」すると、' + (fb ? "メモともとの文が、自分の Gmail に届きます（送った人には届きません）。" : (m.reply_email ? "質問した人（" + esc(m.reply_email) + "）に、あなたの Gmail から回答が届きます。控えは自分にも届き、相手が返信すると自分の Gmail に来ます。" : "返信用のメールがないので、自分の Gmail に届きます。")) + "</p></form></section>";
  }
  function draw() {
    bar();
    var r = route();
    if (r[0] === "firebase") { window.RIUFirebaseSetup(page); return; }
    if (r[0] !== "m") { page.innerHTML = list(); return; }
    page.innerHTML = '<a class="back" href="#/">一覧へもどる</a><p class="empty">読みこんでいます…</p>';
    call("get", { id: r[1] }).then(function (j) { if (route()[1] === r[1]) page.innerHTML = detail(j.item, j.pics || []); })
      .catch(function (e) { page.innerHTML = '<a class="back" href="#/">一覧へもどる</a><p class="empty">' + esc(e.message) + "</p>"; });
  }
  function refresh() { return call("list").then(function (j) { items = j.items || []; old = !(j.version >= 3); }); }

  // 足りない物を順に確かめて、その画面を出す
  function start() {
    ready = false; bar();
    if (!gas) { setupView(0); return; }
    if (!key) {
      // 管理用のブラウザーがもうあるかを、ためしの合い鍵で聞く
      return fetch(gas, { method: "POST", body: JSON.stringify({ action: "check", key: "0".repeat(64) }) }).then(function (r) { return r.json(); })
        .then(function (j) { if (j.fresh) setupView(3); else lockedView("このブラウザーは、まだ合い鍵を覚えていません。"); })
        .catch(function () { failView("インターネットを確かめてください。直らないときは、Apps Script の URL が変わったのかもしれません。"); });
    }
    page.innerHTML = '<p class="empty">読みこんでいます…</p>';
    return refresh().then(function () { ready = true; draw(); }).catch(function (e) {
      if (e.fresh) { key = ""; localStorage.removeItem(KEY); setupView(3); }
      else if (e.denied) lockedView("このブラウザーの合い鍵は、使えなくなっています。");
      else failView(e.message || "インターネットを確かめてください。");
    });
  }

  document.addEventListener("click", function (e) {
    var t;
    if ((t = e.target.closest("[data-copy]"))) {
      var b = t; fetch(t.dataset.copy, { cache: "no-store" }).then(function (r) { return r.text(); }).then(function (s) { return navigator.clipboard.writeText(s); })
        .then(function () { b.textContent = "コピーしました"; if (b.hasAttribute("data-auto")) setTimeout(function () { setupView(1); }, 700); }).catch(function () { talk("コピーできませんでした", true); });
    }
    if (e.target.closest("[data-next]")) setupView(step + 1);
    if (e.target.closest("[data-back]")) setupView(step - 1);
    if (e.target.closest("[data-reset]")) { localStorage.removeItem(URLKEY); gas = (window.RIU_ADMIN || {}).gas || ""; if (!gas) setupView(2); else start(); }
    if ((t = e.target.closest("[data-claim]"))) {
      var btn = t; btn.disabled = true; var a = new Uint8Array(32); crypto.getRandomValues(a); var k = Array.from(a).map(function (x) { return x.toString(16).padStart(2, "0"); }).join("");
      // 先に覚えておく（返事が届かなくても、登録だけできていたときに合い鍵をなくさない）
      key = k; localStorage.setItem(KEY, k);
      var said = document.getElementById("said"); said.className = "said"; said.textContent = "登録しています…（はじめは10秒くらいかかります）";
      var done = function () { talk("このブラウザーで管理できるようになりました"); start(); };
      call("claim").then(done).catch(function (err) {
        // 登録できていたかを、覚えた合い鍵で確かめる
        call("check").then(done).catch(function () {
          key = ""; localStorage.removeItem(KEY); said.className = "said bad"; btn.disabled = false;
          said.innerHTML = /もう別/.test(err.message) ? "もう別の合い鍵が登録されています。自分の端末で登録したのに合い鍵が残っていないときは、Apps Script の左の歯車（プロジェクトの設定）→ いちばん下の「スクリプト プロパティ」で <b>adminHash</b> を削除して保存し、もう一度押してください。" : esc(err.message);
        });
      });
    }
    if (e.target.closest("[data-share]")) {
      var link = location.origin + location.pathname + "#k=" + key;
      if (confirm("ほかの端末で開くためのリンクをコピーします。\nこのリンクを知っている人は、届いた物を読んで回答できます。自分の端末にだけ送ってください。")) navigator.clipboard.writeText(link).then(function () { talk("リンクをコピーしました"); });
    }
  });
  document.addEventListener("submit", function (e) {
    var f = e.target.closest("[data-answer]"); if (!f) return; e.preventDefault();
    var id = route()[1], said = f.querySelector(".said"), b = f.querySelector("[type=submit]"), text = f.answer.value.trim();
    if (!text) { said.className = "said bad"; said.textContent = "送る文を書いてください。"; return; }
    var to = f.dataset.to;
    if (to && !confirm(to + " に回答を送ります。よろしいですか？")) return;
    b.disabled = true; said.className = "said"; said.textContent = "送っています…";
    call("answer", { id: id, answer: text, status: nowState() }).then(refresh).then(function () { talk(to ? "回答を送りました" : "送りました"); draw(); })
      .catch(function (err) { said.className = "said bad"; said.textContent = "送れませんでした：" + err.message; b.disabled = false; });
  });
  // 今えらんでいる状態
  function nowState() { var on = document.querySelector("[data-state].on"); return on ? on.dataset.state : ""; }
  // メモと状態を保存する（メールは送らない）
  function save(msg) {
    var f = document.querySelector("[data-answer]"); if (!f) return;
    var id = route()[1], said = f.querySelector(".said"), st = nowState();
    said.className = "said"; said.textContent = "保存しています…";
    call("save", { id: id, answer: f.answer.value, status: st }).then(function () {
      // Google 側が前の版だと、お問い合わせの状態は保存されない
      if (old && items.some(function (m) { return m.id === id && m.kind === "contact"; })) { talk("状態は保存できていません（コードの貼りかえが必要です）", true); draw(); return; }
      said.textContent = ""; talk(msg || "保存しました");
      items.forEach(function (m) { if (m.id === id && st) m.status = st; }); bar();
    }).catch(function (err) { said.className = "said bad"; said.textContent = "保存できませんでした：" + err.message; });
  }
  document.addEventListener("click", function (e) {
    var t = e.target.closest("[data-state]");
    if (t) { document.querySelectorAll("[data-state]").forEach(function (b) { b.classList.toggle("on", b === t); b.setAttribute("aria-pressed", b === t); }); save("「" + t.dataset.state + "」にしました"); }
    if (e.target.closest("[data-save]")) save();
  });
  window.addEventListener("hashchange", function () { if (ready) draw(); });
  // 開いている間は、1分ごとと、ページにもどったときに新しい物を見る
  function tick() { if (ready && route()[0] === "") refresh().then(function () { if (route()[0] === "") draw(); }).catch(function () { /* 次で */ }); }
  setInterval(tick, 60000); document.addEventListener("visibilitychange", function () { if (!document.hidden) tick(); });

  start();
})();
