/* Livessa の読み込み係（2026-12-01 に Task Board と同じ形へ作り直し。1回開けば電波の無いところでも開ける）
   ・入るとき（install）に、画面に要るもの全部（index.html と、そこに書いてある css・js・アイコン）を先に控える。
     ★控えきれなかったら入れ替わらない（前の係と前の控えが、そのまま残る）。
       前は「開いたあとに読んだもの」だけを控えていたので、1回目に開いたときは何も控えられず、
       電波の無いところで開けるのは2回目に開いたあとからだった
   ・ページを開くとき … サーバーを先に見に行く。3秒で返ってこなければ（電波が弱い）控えを出す。つながらなければ控え。
     URL に ?v=… が付いていても、控えの index.html を出す
   ・index.html を取れたら、そこに書いてある css・js を先に控えてから、index.html を入れ替える
     （新しい index.html だけが控えに入って、電波の無いところで js が無い、とならないように）
   ・?v= の付いた css・js … 中身が変われば印も変わるので、控えがあれば控えを出す（速い・電波が要らない）
   ・ほか … サーバーを先に。取れたときだけ控えを入れ替える
   ・res.ok を必ず見ます。見ないと、エラー画面そのものを控えてしまいます
   ・★控えを消すのは、自分の分（lv- で始まるもの）だけ。kodai0625.github.io には個人のアプリが並んでいて、
     控えの置き場（Cache Storage）は全部のアプリで共有のため
   ・受け口（Google）とのやり取りは、よその住所なので触らない
   ・VERSION は 道具/公開用を作る.py が中身から計算して書きかえます */
var VERSION = 'lv-8ce9cd09';
var PREFIX = 'lv-';
var SHELL = ['./manifest.json', './icons/icon-180.png', './icons/icon-192.png', './icons/icon-512.png', './icons/livessa.svg'];
var WAIT_MS = 3000;

/** サーバーから、ブラウザの控えを通さずに取る。ok でなければ失敗にする */
function fresh(url) {
  return fetch(new Request(url, { cache: 'reload' })).then(function (r) {
    if (!r.ok) throw new Error(url + ' ' + r.status);
    return r;
  });
}

/** index.html に書いてある css・js・アイコン（./js/app.js?v=… など） */
function refsOf(html) {
  var out = [], re = /(?:src|href)="((?:js|css|icons)\/[^"]+)"/g, m;
  while ((m = re.exec(html))) out.push('./' + m[1]);
  return out;
}

/** 控えに無ければ取ってきて入れる */
function keep(c, u) {
  return c.match(u).then(function (hit) { return hit || fresh(u).then(function (r) { return c.put(u, r); }); });
}

/** index.html を控えに入れる。先に、そこに書いてある css・js（無いものだけ）を控える。
    css・js が1つでも取れなければ、index.html は入れ替えない。manifest などは取れなくても止めない */
function adopt(c, res) {
  return res.clone().text().then(function (html) {
    return Promise.all(refsOf(html).map(function (u) { return keep(c, u); })
      .concat(SHELL.map(function (u) { return keep(c, u).catch(function () {}); })));
  }).then(function () { return c.put('./index.html', res); });
}

self.addEventListener('install', function (e) {
  e.waitUntil(caches.open(VERSION).then(function (c) {
    return fresh('./index.html').then(function (res) { return adopt(c, res); });
  }).then(function () { return self.skipWaiting(); }));
});

self.addEventListener('activate', function (e) {
  e.waitUntil(caches.keys().then(function (keys) {
    return Promise.all(keys.map(function (k) { return k.indexOf(PREFIX) === 0 && k !== VERSION ? caches.delete(k) : null; }));
  }).then(function () { return self.clients.claim(); }));
});

/** 控えの index.html（URL の ?v= などは見ない） */
function cachedPage() {
  return caches.open(VERSION).then(function (c) { return c.match('./index.html'); });
}

self.addEventListener('fetch', function (e) {
  var req = e.request;
  if (req.method !== 'GET') return;
  var url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  var scope = new URL('./', self.location).pathname;
  if (url.pathname.indexOf(scope) !== 0) return;                 // 自分のフォルダの中だけ
  var isPage = req.mode === 'navigate' || url.pathname === scope || url.pathname === scope + 'index.html';

  if (isPage) {
    // 写しは、画面に渡す前に取っておく（画面が読み始めると写せないため）
    var got = fetch(req).then(function (res) { return { res: res, copy: res && res.ok ? res.clone() : null }; });
    var net = got.then(function (x) { return x.res; });
    // 画面に返したあとも、css・js を控えきるまで係を止めない
    e.waitUntil(got.then(function (x) {
      return x.copy && caches.open(VERSION).then(function (c) { return adopt(c, x.copy); });
    }).catch(function () {}));
    e.respondWith(new Promise(function (ok) {
      var done = false;
      function give(r) { if (!done && r) { done = true; ok(r); } }
      function fallback() {
        return cachedPage().then(function (hit) { give(hit); return hit; });
      }
      // ページを開くときだけ、3秒待っても返ってこなければ控えを出す（取れたら、あとで控えを入れ替える）
      var timer = req.mode === 'navigate' ? setTimeout(fallback, WAIT_MS) : null;
      net.then(function (res) {
        clearTimeout(timer);
        if (res.ok) { give(res); return; }
        fallback().then(function (hit) { give(hit || res); });
      }, function () {
        clearTimeout(timer);
        fallback().then(function (hit) { give(hit || Response.error()); });
      });
    }));
    return;
  }

  // ?v= の付いた css・js は、控えを先に
  if (/[?&]v=/.test(url.search)) {
    e.respondWith(caches.open(VERSION).then(function (c) {
      return c.match(req).then(function (hit) {
        return hit || fetch(req).then(function (res) {
          if (res && res.ok) e.waitUntil(c.put(req, res.clone()));
          return res;
        });
      });
    }));
    return;
  }

  e.respondWith(
    fetch(req).then(function (res) {
      if (res && res.ok) {
        var copy = res.clone();
        e.waitUntil(caches.open(VERSION).then(function (c) { return c.put(req, copy); }));
        return res;
      }
      return caches.open(VERSION).then(function (c) { return c.match(req); }).then(function (hit) { return hit || res; });
    }).catch(function () {
      // つながらないとき。js や css の代わりに index.html を渡すと、文法の誤りで画面ごと止まるので、ここでは出さない
      return caches.open(VERSION).then(function (c) { return c.match(req); }).then(function (hit) { return hit || Response.error(); });
    })
  );
});
