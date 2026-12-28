// アカウントとフレンドのための、Firebase の準備の案内（管理ページの #/firebase）
// できたかどうかを確かめられる所は確かめて、自動で次へ進む。最後に、サイトに入れる設定（公開してよい値だけ）を出す
(function () {
  "use strict";
  var SITE = "riu11.github.io", KEY = "riuadmin:firebase", step = 0, away = false;
  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
  function saved() { try { return JSON.parse(localStorage.getItem(KEY) || "null"); } catch (e) { return null; } }

  // 貼られた「const firebaseConfig = { … }」から値を取り出す
  function parse(text) {
    var c = {};
    ["apiKey", "authDomain", "databaseURL", "projectId", "storageBucket", "messagingSenderId", "appId"].forEach(function (k) {
      var m = new RegExp(k + "\\s*:\\s*[\"']([^\"']+)[\"']").exec(text); if (m) c[k] = m[1];
    });
    return c.apiKey && c.projectId && c.appId ? c : null;
  }

  var steps = [
    ["プロジェクトを作る", function () {
      return '<ol class="how"><li>「Firebase を開く」を押す（RiuGames2140 のアカウントで開いてください）</li><li>「<b>Firebase プロジェクトを設定して開始</b>」（または「プロジェクトを作成」）。右の「サンプルアプリ」は押さない</li><li>名前は「<b>riu-gameroom</b>」→「続行」</li><li>「Gemini」や「Google アナリティクス」は<b>オフ</b>のままでよい →「プロジェクトを作成」</li><li>「新しいプロジェクトの準備ができました」→「続行」</li></ol>' +
        '<a class="btn" href="https://console.firebase.google.com/" target="_blank" rel="noopener">Firebase を開く</a><p class="note">このページにもどってくると、次に進みます。</p>';
    }],
    ["ログインの方法をオンにする", function () {
      return '<ol class="how"><li>左の「<b>セキュリティ</b>」→「<b>Authentication</b>」→「始める」（右の大きな案内や Gemini は使わなくてよい）</li><li>「ログイン方法」で「<b>メール / パスワード</b>」→ 上のスイッチを<b>有効</b>に（下の「メールリンク」はオフのまま）→「保存」</li><li>「<b>新しいプロバイダを追加</b>」→「<b>Google</b>」→ 右上のスイッチを<b>有効</b>に</li><li>「プロジェクトの公開名」は「<b>RIUのゲーム制作部屋</b>」、「サポートメール」は自分のアドレスを選ぶ →「保存」</li></ol><p class="note">「メール / パスワード」と「Google」の2つが「有効」と出ていれば完了です。</p>';
    }],
    ["サイトの場所を登録する", function () {
      return '<ol class="how"><li>同じ Authentication の上のタブ「<b>設定</b>」→ 左の「<b>承認済みドメイン</b>」</li><li>「<b>ドメインを追加</b>」→ <code>' + SITE + '</code> を入れて「追加」</li></ol><p class="note">「localhost」は最初から入っています。ランチャーはこれで動くので、消さないでください。</p>' +
        '<button class="btn quiet" data-fbcopy="' + SITE + '">' + SITE + ' をコピー</button>';
    }],
    ["データベースを作る", function () {
      return '<ol class="how"><li>左の「<b>Database と Storage</b>」→「<b>Realtime Database</b>」→「<b>データベースを作成</b>」</li><li>場所は「<b>シンガポール（asia-southeast1）</b>」→「次へ」</li><li>「<b>ロックモードで開始</b>」→「有効にする」</li><li>上のタブ「<b>ルール</b>」→ 中の文字を<b>全部消して</b>、下のボタンでコピーした物を貼る →「<b>公開</b>」</li></ol>' +
        '<button class="btn" data-fbrules>決まり（ルール）をコピー</button><p class="note">決まりは、だれが何を読み書きできるかです。たとえば、フレンドだけがあなたのオンライン状態を見られる、同じ名前は付けられない、などが書いてあります。</p>';
    }],
    ["サイト用の設定をもらう", function () {
      return '<ol class="how"><li>左の「<b>設定</b>」（歯車）→「<b>全般</b>」（プロジェクトの設定）</li><li>下の「マイアプリ」で、<b>&lt;/&gt;</b>（ウェブ）のボタン</li><li>ニックネームは「<b>サイト</b>」、「Firebase Hosting も設定する」は<b>チェックしない</b> →「アプリを登録」</li><li>出てきた <code>const firebaseConfig = { … };</code> を、<b>{ から } まで全部</b>コピーして、下に貼る</li></ol>' +
        '<label class="f"><span>firebaseConfig を貼る</span><textarea id="fbconf" rows="7" spellcheck="false" placeholder="const firebaseConfig = {&#10;  apiKey: &quot;…&quot;,&#10;  …&#10;};"></textarea></label><p class="said" id="fbsaid"></p>' +
        '<p class="note">この値は、サイトに入れてだれでも見られる物です（秘密の値ではありません）。守りは、前の手順の「決まり」でかけています。</p>';
    }],
    ["できた", function () {
      var c = saved() || {};
      return '<p>準備ができました。下の文を、そのまま Claude に送ってください。サイトとランチャーに、この設定を入れて作り始めます。</p><pre class="conf" id="fbout">Firebase の準備ができた。設定はこれ：\n' + esc(JSON.stringify(c, null, 2)) + '</pre><button class="btn" data-fbcopy-out>コピー</button>';
    }]
  ];

  function view(page, n) {
    step = n == null ? (saved() ? 5 : 0) : n;
    page.innerHTML = '<a class="back" href="#/">一覧へもどる</a><div class="setup"><h1 class="title">アカウントとフレンドの準備</h1><ol class="dots">' + steps.map(function (s, i) { return '<li class="' + (i < step ? "done" : i === step ? "on" : "") + '"><span>' + (i + 1) + "</span>" + s[0] + "</li>"; }).join("") + '</ol><section class="card">' +
      "<h2>" + steps[step][0] + "</h2>" + steps[step][1]() + '<p class="manual">' + (step ? '<button class="link" data-fbstep="' + (step - 1) + '">もどる</button>　' : "") + (step < 4 ? '<button class="link" data-fbstep="' + (step + 1) + '">次へ</button>' : "") + (step === 5 ? '<button class="link" data-fbstep="4">設定を貼り直す</button>' : "") + "</p></section></div>";
    var box = document.getElementById("fbconf");
    if (box) { box.focus(); box.addEventListener("input", function () { check(page, box.value); }); }
  }

  // 貼られた設定を確かめる：鍵が使えるか、サイトの場所が登録されているか、データベースがあるか
  function check(page, text) {
    var said = document.getElementById("fbsaid"), c = parse(text);
    if (!c) { said.className = "said" + (text.trim() ? " bad" : ""); said.textContent = text.trim() ? "apiKey・projectId・appId が見つかりません。{ から } まで全部貼ってください。" : ""; return; }
    said.className = "said"; said.textContent = "確かめています…";
    var bad = function (t) { said.className = "said bad"; said.innerHTML = t; };
    fetch("https://www.googleapis.com/identitytoolkit/v3/relyingparty/getProjectConfig?key=" + encodeURIComponent(c.apiKey))
      .then(function (r) { return r.json(); })
      .then(function (j) {
        if (j.error) throw new Error("key");
        if ((j.authorizedDomains || []).indexOf(SITE) < 0) return bad("サイトの場所がまだ登録されていません。手順3（<code>" + SITE + "</code> を承認済みドメインに追加）をしてから、もう一度貼ってください。");
        if (!c.databaseURL) return bad("設定に databaseURL がありません。手順4でデータベースを作ってから、プロジェクトの設定の「マイアプリ」→「サイト」の設定を<b>もう一度コピー</b>して貼ってください。");
        return fetch(c.databaseURL.replace(/\/$/, "") + "/names.json").then(function (r) {
          if (r.status === 401 || r.status === 403) { localStorage.setItem(KEY, JSON.stringify(c)); view(page, 5); return; }
          bad("データベースが見つかりません。手順4をしてから、もう一度貼ってください。");
        });
      })
      .catch(function () { bad("この apiKey は使えないようです。プロジェクトの設定の「マイアプリ」→「サイト」の設定を、もう一度コピーして貼ってください。"); });
  }

  document.addEventListener("click", function (e) {
    var page = document.getElementById("page"), t;
    if (!/^#\/firebase/.test(location.hash)) return;
    if ((t = e.target.closest("[data-fbstep]"))) view(page, +t.dataset.fbstep);
    if ((t = e.target.closest("[data-fbcopy]"))) navigator.clipboard.writeText(t.dataset.fbcopy).then(function () { t.textContent = "コピーしました"; });
    if ((t = e.target.closest("[data-fbrules]"))) {
      var b = t; fetch("firebase.rules.json", { cache: "no-store" }).then(function (r) { return r.text(); }).then(function (s) { return navigator.clipboard.writeText(s); }).then(function () { b.textContent = "コピーしました"; });
    }
    if ((t = e.target.closest("[data-fbcopy-out]"))) { var b2 = t; navigator.clipboard.writeText(document.getElementById("fbout").textContent).then(function () { b2.textContent = "コピーしました"; }); }
  });
  // Firebase を開いてもどってきたら、次の手順へ（手順1〜4）
  document.addEventListener("visibilitychange", function () {
    if (!/^#\/firebase/.test(location.hash)) return;
    if (document.hidden) { away = true; return; }
    if (away && step < 4) view(document.getElementById("page"), step + 1);
    away = false;
  });

  window.RIUFirebaseSetup = function (page) { view(page); };
})();
