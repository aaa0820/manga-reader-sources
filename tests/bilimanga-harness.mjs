// 哔哩漫画源本地测试 harness：模拟漫读宿主（src/sources/venera.ts）
// 注入的全局 API，加载 ../bilimanga.js 并跑完整链路。
//
//   node tests/bilimanga-harness.mjs          真实站点实测（发现→分类→
//                                          排行→搜索→详情→首章图片）
//   node tests/bilimanga-harness.mjs --mock   离线 mock 测试（域名自动
//                                          切换、图床竞速、登录、
//                                          报错映射、旧设置兼容）
//
// 宿主 HtmlDocument 在真机里是 DOMParser；Node 没有，这里用一个
// 最小 HTML 解析器 + 选择器引擎模拟（tag、.class、#id、[attr]、
// 后代与 > 子代组合）。
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const here = dirname(fileURLToPath(import.meta.url));
const code = readFileSync(join(here, "..", "bilimanga.js"), "utf8");
const mockMode = process.argv.includes("--mock");

/* ---------- 最小 DOM ---------- */

const VOID_TAGS = new Set(["img", "br", "hr", "input", "meta", "link",
  "area", "base", "col", "embed", "source", "track", "wbr"]);

function decodeEntities(s) {
  return s.replace(/&(#x?[0-9a-fA-F]+|[a-zA-Z]+);/g, (m, e) => {
    if (e[0] === "#") {
      const n = e[1] === "x" || e[1] === "X"
        ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      return Number.isFinite(n) ? String.fromCodePoint(n) : m;
    }
    return { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'",
      nbsp: " " }[e] ?? m;
  });
}

class El {
  constructor(tag, attrs, parent) {
    this.tag = tag; this.attrs = attrs; this.parent = parent;
    this.children = []; this.textParts = [];
  }
  get text() {
    let out = this.textParts.join("");
    for (const c of this.children) out += c.text;
    return decodeEntities(out);
  }
  get attributes() { return this.attrs; }
  get classNames() { return (this.attrs.class || "").split(/\s+/).filter(Boolean); }
  querySelector(sel) { return this.querySelectorAll(sel)[0] ?? null; }
  querySelectorAll(sel) {
    const parts = sel.trim().split(/\s*(>)\s*|\s+/).filter(Boolean);
    // parts 形如 [compound, ">", compound, compound...]
    let current = [this];
    let childOnly = false;
    for (const part of parts) {
      if (part === ">") { childOnly = true; continue; }
      const next = [];
      for (const base of current) {
        const pool = childOnly ? base.children : descendants(base);
        for (const el of pool) if (matches(el, part)) next.push(el);
      }
      current = [...new Set(next)];
      childOnly = false;
    }
    return current;
  }
}
function descendants(el) {
  const out = [];
  for (const c of el.children) { out.push(c, ...descendants(c)); }
  return out;
}
function matches(el, compound) {
  const m = /^([a-zA-Z][\w-]*)?((?:\.[\w-]+|#[\w-]+|\[[^\]]+\])*)$/.exec(compound);
  if (!m) return false;
  if (m[1] && el.tag !== m[1].toLowerCase()) return false;
  for (const token of m[2].match(/\.[\w-]+|#[\w-]+|\[[^\]]+\]/g) || []) {
    if (token[0] === "#") {
      if (el.attrs.id !== token.slice(1)) return false;
      continue;
    }
    if (token[0] === ".") {
      if (!el.classNames.includes(token.slice(1))) return false;
    } else {
      const inner = token.slice(1, -1);
      const eq = inner.indexOf("=");
      if (eq < 0) {
        if (!(inner.trim() in el.attrs)) return false;
      } else {
        const name = inner.slice(0, eq).trim();
        const value = inner.slice(eq + 1).trim().replace(/^["']|["']$/g, "");
        if (el.attrs[name] !== value) return false;
      }
    }
  }
  return true;
}

class HtmlDocument {
  constructor(html) {
    this.root = new El("#root", {}, null);
    const stack = [this.root];
    const re = /<!--[\s\S]*?-->|<!\[CDATA\[[\s\S]*?\]\]>|<\/?[a-zA-Z][^>]*>|[^<]+/g;
    let m;
    const src = String(html || "");
    while ((m = re.exec(src))) {
      const tok = m[0];
      const top = stack[stack.length - 1];
      if (tok.startsWith("<!--") || tok.startsWith("<![")) continue;
      if (tok[0] !== "<") { top.textParts.push(tok); continue; }
      if (tok.startsWith("</")) {
        const tag = tok.slice(2, -1).trim().toLowerCase();
        for (let i = stack.length - 1; i > 0; i--) {
          if (stack[i].tag === tag) { stack.length = i; break; }
        }
        continue;
      }
      const tagMatch = /^<([a-zA-Z][\w-]*)/.exec(tok);
      if (!tagMatch) continue;
      const tag = tagMatch[1].toLowerCase();
      const attrs = {};
      for (const am of tok.matchAll(/([\w-]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+)))?/g)) {
        if (am[1].toLowerCase() === tag) continue;
        // 重复属性浏览器保留第一个（如 class="bodywrap" class="cc"）
        if (am[1].toLowerCase() in attrs) continue;
        attrs[am[1].toLowerCase()] = decodeEntities(am[2] ?? am[3] ?? am[4] ?? "");
      }
      const el = new El(tag, attrs, top);
      top.children.push(el);
      if (tag === "script" || tag === "style") {
        const close = src.toLowerCase().indexOf(`</${tag}>`, re.lastIndex);
        if (close >= 0) {
          el.textParts.push(src.slice(re.lastIndex, close));
          re.lastIndex = close;
        }
        continue;
      }
      if (!VOID_TAGS.has(tag) && !tok.endsWith("/>")) stack.push(el);
    }
  }
  querySelector(sel) { return this.root.querySelector(sel); }
  querySelectorAll(sel) { return this.root.querySelectorAll(sel); }
  getElementById(id) { return this.root.querySelector("#" + id); }
  dispose() {}
}

/* ---------- 宿主 API 模拟（与 venera.ts instantiate 一致） ---------- */

class Comic {
  constructor(o = {}) { Object.assign(this, o); this.id = String(o.id ?? ""); this.title = String(o.title ?? ""); }
}
class ComicDetails {
  constructor(o = {}) { Object.assign(this, o); }
}
class Cookie {
  constructor(o = {}) { this.name = o.name; this.value = o.value; this.domain = o.domain; }
}
const UI = { showMessage() {}, launchUrl() { throw new Error("unsupported"); } };

const storedSettings = {};
const storedData = {};
const cookieJar = {};
class ComicSource {
  name = ""; key = ""; version = ""; minAppVersion = ""; url = "";
  loadSetting(k) {
    if (k in storedSettings && storedSettings[k] != null) return storedSettings[k];
    const cur = this.settings?.[k];
    if (cur != null && typeof cur !== "object") return cur;
    return cur?.default ?? cur?.defaultValue ?? null;
  }
  loadData(k) { return storedData[k] ?? null; }
  saveData(k, v) { storedData[k] = v; }
  deleteData(k) { delete storedData[k]; }
}

let mockHandler = null;
const requestLog = [];
const headerLog = [];
async function send(method, url, headers, data) {
  requestLog.push(url);
  headerLog.push({ method, url, headers, data });
  if (mockMode) {
    const r = mockHandler(url, headers, method, data);
    if (r.delay) await new Promise((res) => setTimeout(res, r.delay));
    if (r.throw) throw new Error(r.throw);
    return { status: r.status ?? 200, headers: r.headers ?? {}, body: r.body ?? "" };
  }
  // 真实模式模拟宿主 cookie 罐：附带 Cookie、保存 Set-Cookie
  const host = new URL(url).hostname;
  const pairs = [];
  for (const [domain, list] of Object.entries(cookieJar)) {
    if (host === domain || host.endsWith("." + domain.replace(/^\./, ""))) {
      for (const c of list) pairs.push(`${c.name}=${c.value}`);
    }
  }
  const h = { ...(headers || {}) };
  if (pairs.length && !Object.keys(h).some((k) => k.toLowerCase() === "cookie")) {
    h.Cookie = pairs.join("; ");
  }
  const res = await fetch(url, { method, headers: h, body: data });
  const setCookie = res.headers.get("set-cookie");
  if (setCookie) {
    const list = cookieJar[host] ?? [];
    for (const part of setCookie.split(/,(?=[^;,]+=)/)) {
      const pair = part.split(";")[0].trim();
      const eq = pair.indexOf("=");
      if (eq <= 0) continue;
      const name = pair.slice(0, eq).trim();
      const value = pair.slice(eq + 1).trim();
      const idx = list.findIndex((c) => c.name === name);
      if (!value) { if (idx >= 0) list.splice(idx, 1); continue; }
      if (idx >= 0) list[idx].value = value;
      else list.push({ name, value, domain: host });
    }
    cookieJar[host] = list;
  }
  return { status: res.status, headers: Object.fromEntries(res.headers), body: await res.text() };
}
const Network = {
  get: (url, headers) => send("GET", url, headers),
  post: (url, headers, data) => send("POST", url, headers, data),
  setCookies(url, cookies) {
    cookieJar[new URL(url).hostname] = cookies.map((c) => ({ ...c }));
  },
  getCookies(url) {
    const host = new URL(url).hostname;
    return Object.entries(cookieJar)
      .filter(([d]) => host === d || host.endsWith("." + d.replace(/^\./, "")))
      .flatMap(([, list]) => list.map((c) => new Cookie(c)));
  },
  deleteCookies(url) { delete cookieJar[new URL(url).hostname]; },
};

function loadSource() {
  const m = code.match(/class\s+([A-Za-z_$][\w$]*)\s+extends\s+ComicSource/);
  if (!m) throw new Error("找不到 class X extends ComicSource");
  const host = {
    ComicSource, Comic, ComicDetails, Cookie, UI, Network, HtmlDocument,
    APP: { version: "1.6.0", locale: "zh_CN", platform: "android" },
    console,
  };
  const names = Object.keys(host);
  const Cls = new Function(...names, `"use strict";\n${code}\nreturn ${m[1]};`)(
    ...names.map((n) => host[n]));
  const inst = new Cls();
  inst.init?.();
  return inst;
}

let failures = 0;
function check(label, cond, extra = "") {
  console.log(`${cond ? "✓" : "✗"} ${label}${extra ? " — " + extra : ""}`);
  if (!cond) failures++;
}
const resetState = () => {
  for (const k of Object.keys(storedSettings)) delete storedSettings[k];
  for (const k of Object.keys(storedData)) delete storedData[k];
  for (const k of Object.keys(cookieJar)) delete cookieJar[k];
  requestLog.length = 0;
  headerLog.length = 0;
};

/* ---------- mock 页面构造 ---------- */

const card = (id, title) => `<li class="book-li"><a href="/detail/${id}.html" class="book-layout">
  <div class="book-cover"><img src="https://www.bilimanga.net/themes/mobile/images/book-cover-no.svg"
  data-src="https://www.bilimanga.net/files/cartoon/image/1/${id}/${id}s.jpg?123" class="lazyload" alt="${title}"></div>
  <div class="book-cell"><h4 class="book-title">${title}</h4>
  <p class="book-desc">${title}简介</p>
  <span class="book-author">作者${id}</span>
  <span class="tag-small-group origin-right"><em class="tag-small yellow">奇幻 冒险</em></span>
  </div></a></li>`;
const adCard = `<li class="book-li"><a href="https://ads.example.com/x" class="book-layout">
  <img data-src="https://ads.example.com/a.jpg" alt="广告推广">
  <h4 class="book-title">广告推广</h4></a></li>`;
const listPage = (title, cards, pager = "") =>
  `<html><head><title>${title}</title></head><body><ol class="book-ol">${cards.join("")}</ol>${pager}</body></html>`;
const topPage = listPage("周点击榜", [card(1601, "甲漫画"), card(1500, "乙漫画"), adCard]);
const filterPager = `<div id="pagelink"><strong>1</strong><a href="/filter/lastupdate_1_0_0_0_0_0_0_2_0_0_0.html">2</a><a href="/filter/lastupdate_1_0_0_0_0_0_0_9_0_0_0.html" class="last">9</a></div>`;
const filterPage = listPage("漫画大全", [card(1601, "甲漫画"), card(978, "丙漫画")], filterPager);
const searchPage = `<html><head><title>搜索结果 - 哔哩漫画</title></head><body>
  <ol class="book-ol">${card(1601, "甲漫画")}</ol>
  <div id="pagelink"><span>第1/3页</span></div></body></html>`;
const searchEmptyPage = `<html><head><title>搜索结果 - 哔哩漫画</title></head>
  <body><p>没有找到相关漫画</p></body></html>`;
const captchaPage = `<html><head><title>搜尋驗證</title></head><body>
  <form method="post" action=""><input type="hidden" name="searchkey" value="甲">
  <input type="hidden" name="searchtype" value="all">
  <input type="hidden" name="search_challenge" value="abc">
  <input id="search_code" name="search_code">
  <img id="search-captcha" src="/checkcode.php?x=1"></form></body></html>`;
const detailPage = `<html><head><title>甲漫画_哔哩漫画</title></head><body>
  <img src="https://www.bilimanga.net/files/cartoon/image/1/1601/1601s.jpg?123" class="book-cover" alt="甲漫画">
  <h4 class="book-title">甲漫画</h4>
  <p class="authorname"><a href="/author/x.html">作者甲</a></p>
  <p class="illname"><a href="/author/y.html">原作乙</a></p>
  <p class="book-meta"><em>連載中</em></p>
  <span class="tag-small-group origin-left"><a class="tag-small pink" href="/filter/x">奇幻</a><a class="tag-small" href="/filter/y">冒险</a></span>
  <div id="bookSummary"><content>甲漫画简介文字</content></div>
  <div class="book-meta-l"><strong>最後更新</strong>2026-08-23</div>
  <a href="/read/1601/catalog">目录</a></body></html>`;
const chapterLi = (href, title) =>
  `<li class="chapter-li jsChapter"><a href="${href}" class="chapter-li-a"><span class="chapter-index">${title}</span></a></li>`;
const catalogPage = `<html><head><title>甲漫画目录</title></head><body>
  <div class="catalog-volume"><div class="chapter-bar"><a href="/detail/1601/vol_1.html"><h3>甲漫画 1</h3></a></div>
  <ul>${chapterLi("/read/1601/132012.html", "第1话")}
  ${chapterLi("javascript:cid(1)", "第2话")}
  ${chapterLi("/read/1601/132014.html", "第3话")}</ul></div>
  <div class="catalog-volume"><div class="chapter-bar"><a href="/detail/1601/vol_2.html"><h3>甲漫画 2</h3></a></div>
  <ul>${chapterLi("/read/1601/132015.html", "第1话")}</ul></div>
  </body></html>`;
const img = (n) => `https://i.motiezw.com/img/hash${n}.avif`;
const epPage = (chapterId, imgs, next, prev, vip = "0") =>
  `<html><head><title>甲漫画 第${chapterId}话</title></head><body>
  <div id="acontentz">${imgs.map((u) =>
    `<img src="/images/sloading.svg" data-src="${u}" class="imagecontent lazyload">`).join("")}</div>
  <script>ReadParams={url_previous:'${prev}',url_next:'${next}',mangaid:'1601',chapterid:'${chapterId}',chapterisvip:'${vip}'}</script>
  <script src="https://www.bilimanga.net/scripts/json2.js"></script>
  <script src="https://www.bilimanga.net/themes/mobile/js/psdkimr3.js"></script>
  </body></html>`;
const readerScript = `/* JIEQI_READER_RULES_BEGIN */
  var a=2,b=[],seed=Number(ch)*(689)+(149),state=seed;
  for(var i=0;i<order.length;i++)order[i]=i;
  for(var i=order.length-1;i>0;i--){state=(state*(9302)+(49397))%(233280);
  var j=Math.floor(state/(233280)*(i+(1))),tmp=order[i];
  order[i]=order[j],order[j]=tmp;}
  /* JIEQI_READER_RULES_END */`;
const probeOk = {
  status: 206, body: "x".repeat(1024),
  headers: {
    "content-type": "image/avif",
    "content-length": "262144",
    "content-range": "bytes 0-262143/524288",
  },
};
const desktopPage = `<html><head><title>甲漫画 第1话</title></head><body>
  <div id="acontentz"><center class="center-note">抱歉，章節不支持桌面電腦端瀏覽器顯示～</center></div>
  <script>ReadParams={url_previous:'',url_next:'/read/1601/132013.html',mangaid:'1601',chapterid:'132012',chapterisvip:'0'}</script>
  </body></html>`;
const errorPage = (msg) => `<html><head><title>錯誤_嗶哩漫畫</title></head>
  <body><div class="aui-ver-form">${msg}<br><br>請 <a class="btn0" href="javascript:history.back(1)">返 回</a></div></body></html>`;

function baseMock(url, headers, method, data) {
  const u = new URL(url);
  if (u.hostname === "i.motiezw.com") return probeOk;
  if (u.pathname.includes("/files/")) return probeOk;
  if (u.pathname.startsWith("/top/")) return { body: topPage };
  if (u.pathname.startsWith("/filter/")) return { body: filterPage };
  if (u.pathname === "/search.html") {
    if (method === "POST") {
      const kw = new URLSearchParams(data).get("searchkey") || "";
      if (kw.includes("验证码")) return { body: captchaPage };
      if (kw.includes("不存在")) return { body: searchEmptyPage };
      if (kw.includes("唯一")) return { body: detailPage };
      return { body: searchPage };
    }
    if (u.searchParams.get("search_guard") === "js") {
      return { body: `<script>document.cookie="jieqiSearchJs=ticket123"</script>` };
    }
    return { body: `<html><head><title>漫画搜索</title></head><body><form id="searchForm" method="post" action="/search.html"><input name="searchkey"></form></body></html>` };
  }
  if (u.pathname.startsWith("/search/")) return { body: searchPage };
  if (u.pathname === "/detail/1601.html") return { body: detailPage };
  if (u.pathname === "/detail/999999.html") {
    return { body: errorPage("抱歉，該漫畫不存在！") };
  }
  if (u.pathname === "/read/1601/catalog") return { body: catalogPage };
  if (u.pathname === "/read/1601/132012.html") {
    return { body: epPage(132012,
      [1, 2, 3, 4, 5, 6, 7, 8].map(img),
      "/read/1601/132013.html", "/read/1601/catalog") };
  }
  if (u.pathname === "/read/1601/132013.html") {
    return { body: epPage(132013, [img(11), img(12)],
      "/read/1601/132014.html", "/read/1601/132012.html") };
  }
  if (u.pathname === "/read/1601/132014.html") {
    return { body: epPage(132014, [],
      "/read/1601/132015.html", "/read/1601/132013.html", "1") };
  }
  if (u.pathname === "/themes/mobile/js/psdkimr3.js") {
    return { body: readerScript };
  }
  if (u.pathname === "/login.php" && method === "POST") {
    const form = new URLSearchParams(data);
    if (form.get("password") === "wrong") {
      return { body: errorPage("該用戶不存在，請注意字母大小寫是否輸入正確！") };
    }
    // 模拟宿主保存 Set-Cookie 后的登录 cookie
    cookieJar[u.hostname] = [
      ...(cookieJar[u.hostname] || []).filter((c) => c.name !== "jieqiUserInfo"),
      { name: "jieqiUserInfo", value: "tok", domain: u.hostname },
    ];
    return { body: `<html><head><title>哔哩漫画</title></head><body>欢迎回来 <a href="/logout.php">登出</a></body></html>` };
  }
  return { status: 404, body: "<html><title>404</title></html>" };
}

/* ---------- mock 测试 ---------- */

async function mockTests() {
  resetState();
  mockHandler = baseMock;
  const src = loadSource();
  check("key/version/isAdult", src.key === "bilimanga"
    && src.version === "1.0.5" && src.isAdult === true);
  check("night cookie 已种", Object.values(cookieJar).flat()
    .some((c) => c.name === "night" && c.value === "0"));

  const explore = await src.explore[0].load(null);
  const titles = Object.keys(explore);
  check("发现无推荐分区", !titles.some((t) => t.includes("推荐")),
    titles.join("/"));
  check("发现周点击榜2本(广告过滤)",
    explore["周点击榜"]?.length === 2);
  check("发现封面走站点域名",
    explore["周点击榜"][0].cover.includes("/files/cartoon/image/1/1601/"),
    explore["周点击榜"][0].cover);

  const cat = await src.categoryComics.load("奇幻", "theme:1",
    ["monthvisit"], 1);
  check("主题分类+排序选项", cat.comics.length === 2
    && cat.maxPage === 9
    && requestLog.some((u) =>
      u.includes("/filter/monthvisit_1_0_0_0_0_0_0_1_0_0_0.html")));
  const region = await src.categoryComics.load("日本", "region:1",
    ["lastupdate"], 2);
  check("地区分类参数序", region.comics.length === 2
    && requestLog.some((u) =>
      u.includes("/filter/lastupdate_0_0_0_1_0_0_0_2_0_0_0.html")));
  const status = await src.categoryComics.load("连载中", "status:1",
    ["lastupdate"], 1);
  check("状态分类", status.comics.length === 2
    && requestLog.some((u) =>
      u.includes("/filter/lastupdate_0_1_0_0_0_0_0_1_0_0_0.html")));
  const legacy = await src.categoryComics.load("奇幻", "1",
    ["lastupdate"], 1);
  check("上游裸theme参数兼容", legacy.comics.length === 2);
  const rank = await src.categoryComics.ranking.load("weekvisit", 1);
  check("排行周点击", rank.comics.length === 2);
  const rankBad = await src.categoryComics.ranking.load("bogus", 1);
  check("排行非法选项回默认", rankBad.comics.length === 2);

  const search = await src.search.load("甲漫画", [], 1);
  check("搜索guard+POST", search.comics.length === 1
    && search.maxPage === 3
    && requestLog.some((u) => u.includes("search_guard=css"))
    && requestLog.some((u) => u.includes("search_guard=redeem"))
    && headerLog.some((h) => h.method === "POST"
      && String(h.data).includes("searchkey=")));
  const searchP2 = await src.search.load("甲漫画", [], 2);
  check("搜索分页直达", searchP2.comics.length === 1
    && requestLog.some((u) => u.includes("/search/")
      && u.includes("_2.html")));
  const single = await src.search.load("唯一命中", [], 1);
  check("搜索唯一命中还原详情", single.comics.length === 1
    && single.comics[0].id === "1601");
  const empty = await src.search.load("不存在的漫画", [], 1);
  check("搜索无结果空列表", empty.comics.length === 0);
  let captchaErr = "";
  try { await src.search.load("验证码漫画", [], 1); }
  catch (e) { captchaErr = String(e); }
  check("搜索验证码中文报错", captchaErr.includes("验证码")
    && captchaErr.includes("分类"), captchaErr);

  const before = requestLog.length;
  const info = await src.comic.loadInfo("1601");
  check("详情", info.title === "甲漫画"
    && info.tags["作者"][0] === "作者甲"
    && info.tags["原作"][0] === "原作乙"
    && info.tags["状态"][0] === "连载中"
    && info.updateTime === "2026-08-23");
  check("目录含隐藏章+重名卷缀", info.chapters.size === 4
    && info.chapters.get("132012~next") === "第2话"
    && info.chapters.get("132012") === "第1卷 · 第1话"
    && info.chapters.get("132015") === "第2卷 · 第1话",
    [...info.chapters.entries()].join(","));
  await src.comic.loadInfo("1601");
  check("详情5分钟缓存", requestLog.length === before + 2);

  const ep = await src.comic.loadEp("1601", "132012");
  check("阅读页序还原", ep.images.map((u) =>
    u.match(/hash(\d+)/)[1]).join(",") === "1,2,6,5,7,3,8,4",
    ep.images.join(","));
  check("图床探测大Range+Accept-Language", headerLog.some((h) =>
    h.url.includes("i.motiezw.com")
    && h.headers?.Range === "bytes=0-262143"
    && !!h.headers?.["Accept-Language"]));
  const hidden = await src.comic.loadEp("1601", "132012~next");
  check("隐藏章经相邻章定位", hidden.images.length === 2
    && requestLog.some((u) => u.includes("/read/1601/132013.html")));
  let vipErr = "";
  try { await src.comic.loadEp("1601", "132014"); }
  catch (e) { vipErr = String(e); }
  check("VIP章中文报错", vipErr.includes("VIP")
    && vipErr.includes("登录"), vipErr);

  const thumb = await src.comic.onThumbnailLoad(
    "https://www.bilimanga.net/files/cartoon/image/1/1601/1601s.jpg?123");
  const image = await src.comic.onImageLoad(ep.images[0], "1601", "132012");
  check("防盗链头", !!thumb.headers.Referer
    && !!image.headers["Accept-Language"]
    && image.headers.Referer.includes("/read/1601/132012.html"));
  check("直连正文不带Range", !("Range" in image.headers)
    && !("Range" in thumb.headers));
  const thumbOther = await src.comic.onThumbnailLoad(
    "https://i.motiezw.com/cover/1601/2889218.jpg");
  check("motiezw封面不探测改写",
    thumbOther.url === "https://i.motiezw.com/cover/1601/2889218.jpg");

  // 封面域名竞速：www.bilimanga 503、bilimanga 慢、
  // www.bilicomic 快 -> 选 bilicomic 并记住；并发共享探测
  resetState();
  mockHandler = (url, headers, method, data) => {
    if (url.includes("/files/")) {
      if (url.includes("www.bilimanga")) return { status: 503, body: "x" };
      if (url.includes("www.bilicomic")) return { ...probeOk, delay: 10 };
      return { ...probeOk, delay: 300 };
    }
    return baseMock(url, headers, method, data);
  };
  const srcCover = loadSource();
  const thumbs = await Promise.all([1, 2, 3].map((n) =>
    srcCover.comic.onThumbnailLoad(
      `https://www.bilimanga.net/files/cartoon/image/1/${n}/${n}s.jpg?1`)));
  check("封面竞速选快域名", thumbs.every((t) =>
    t.url.startsWith("https://www.bilicomic.net/files/"))
    && storedData._last_good_cover_host === "www.bilicomic.net",
    thumbs[0].url);
  const coverProbes = requestLog.filter((u) => u.includes("/files/"));
  check("封面探测共享一次", coverProbes.length === 4
    && new Set(coverProbes.map((u) => new URL(u).hostname)).size === 4,
    coverProbes.join(","));

  // 封面全失败退回原地址且不反复探测
  resetState();
  mockHandler = (url, headers, method, data) => {
    if (url.includes("/files/")) return { status: 503, body: "x" };
    return baseMock(url, headers, method, data);
  };
  const srcCoverFail = loadSource();
  const thumbFail = await srcCoverFail.comic.onThumbnailLoad(
    "https://www.bilimanga.net/files/cartoon/image/1/9/9s.jpg?1");
  check("封面全失败退回原地址",
    thumbFail.url
      === "https://www.bilimanga.net/files/cartoon/image/1/9/9s.jpg?1",
    thumbFail.url);
  const failProbes = requestLog.filter((u) => u.includes("/files/")).length;
  await srcCoverFail.comic.onThumbnailLoad(
    "https://www.bilimanga.net/files/cartoon/image/1/8/8s.jpg?1");
  check("封面失败缓存不重探",
    requestLog.filter((u) => u.includes("/files/")).length === failProbes);

  // 域名自动切换：www.bilimanga 403 验证页 -> bilimanga 成功记住
  resetState();
  mockHandler = (url, headers, method, data) => {
    if (url.includes("www.bilimanga.net")) {
      return { status: 403, body: "<html><title>Just a moment...</title></html>" };
    }
    return baseMock(url, headers, method, data);
  };
  const src2 = loadSource();
  const rank2 = await src2.categoryComics.ranking.load("weekvisit", 1);
  check("域名403自动切换", rank2.comics.length === 2
    && storedData._last_good_domain === "bilimanga.net",
    storedData._last_good_domain);

  // 不存在业务拒绝不空转域名
  resetState();
  mockHandler = baseMock;
  const src3 = loadSource();
  let err3 = "";
  try { await src3.comic.loadInfo("999999"); } catch (e) { err3 = String(e); }
  check("不存在中文报错带服务器提示不空转",
    err3.includes("不存在") && requestLog.length <= 2, err3);

  // 图床全失败中文报错带原因
  resetState();
  mockHandler = (url, headers, method, data) => {
    if (url.includes("i.motiezw.com")) return { status: 503, body: "x" };
    return baseMock(url, headers, method, data);
  };
  const src4 = loadSource();
  let err4 = "";
  try { await src4.comic.loadEp("1601", "132012"); }
  catch (e) { err4 = String(e); }
  check("图床全失败报错", err4.includes("均不可用")
    && err4.includes("503"), err4.slice(0, 90));

  // 图床 403 自动换 headers 组合：组合0/1 被拦、组合2
  // (zh-Hans-CN) 放行 -> 阅读成功、组合记住、正文头用组合2
  resetState();
  mockHandler = (url, headers, method, data) => {
    if (url.includes("i.motiezw.com")) {
      const al = headers?.["Accept-Language"] || "";
      if (!al.includes("zh-Hans")) return { status: 403, body: "x" };
      return probeOk;
    }
    return baseMock(url, headers, method, data);
  };
  const src403 = loadSource();
  const ep403 = await src403.comic.loadEp("1601", "132012");
  check("图床403换组合成功", ep403.images.length === 8
    && storedData._last_good_image_combo === 2,
    JSON.stringify(storedData));
  const imgHead403 = await src403.comic.onImageLoad(
    ep403.images[0], "1601", "132012");
  check("正文头用胜出组合", (imgHead403.headers["Accept-Language"] || "")
    .includes("zh-Hans")
    && imgHead403.headers.Referer.includes("bilicomic"),
    JSON.stringify(imgHead403.headers));
  check("403组合探测带night cookie", headerLog.some((h) =>
    h.url.includes("i.motiezw.com")
    && h.headers?.Cookie === "night=1"));

  // 阅读页桌面提示重试：活跃域名(bilicomic)回桌面页、
  // www 显式 night cookie 出图 -> 成功且记住 www
  resetState();
  storedData._last_good_domain = "www.bilicomic.net";
  storedData._last_good_domain_for = "www.bilimanga.net";
  mockHandler = (url, headers, method, data) => {
    const u = new URL(url);
    if (u.pathname === "/read/1601/132012.html"
      && u.hostname !== "www.bilimanga.net") {
      return { body: desktopPage };
    }
    if (u.pathname === "/read/1601/132012.html"
      && !(headers?.Cookie || "").includes("night=")) {
      return { body: desktopPage };
    }
    return baseMock(url, headers, method, data);
  };
  const srcDesk = loadSource();
  const epDesk = await srcDesk.comic.loadEp("1601", "132012");
  check("桌面页重试换域名出图", epDesk.images.length === 8
    && storedData._last_good_domain === "www.bilimanga.net",
    epDesk.images.length + " " + storedData._last_good_domain);
  check("阅读页显式night+cache-time", headerLog.some((h) =>
    h.url.includes("/read/1601/132012.html")
    && (h.headers?.Cookie || "").includes("night=1")
    && h.headers?.["cache-time"] === "no"));

  // 全组合桌面页 -> 报错带各组合摘要
  resetState();
  mockHandler = (url, headers, method, data) => {
    if (new URL(url).pathname === "/read/1601/132012.html") {
      return { body: desktopPage };
    }
    return baseMock(url, headers, method, data);
  };
  const srcDeskAll = loadSource();
  let deskErr = "";
  try { await srcDeskAll.comic.loadEp("1601", "132012"); }
  catch (e) { deskErr = String(e); }
  check("全桌面页报错带组合摘要", deskErr.includes("桌面端提示")
    && deskErr.includes("night=1") && deskErr.includes("桌面UA"),
    deskErr.slice(0, 160));

  // 登录成功/失败带服务器提示
  resetState();
  storedSettings.accountUsername = "user1";
  storedSettings.accountPassword = "secret123";
  mockHandler = baseMock;
  const src5 = loadSource();
  await src5.login();
  check("登录成功", src5.hasLoginCookie()
    && headerLog.some((h) => h.method === "POST"
      && h.url.includes("/login.php?do=submit")
      && String(h.data).includes("act=login")));
  check("登录后night cookie仍在", Object.values(cookieJar).flat()
    .some((c) => c.name === "night"));
  resetState();
  storedSettings.accountUsername = "user1";
  storedSettings.accountPassword = "wrong";
  mockHandler = baseMock;
  const src6 = loadSource();
  let err6 = "";
  try { await src6.login(); } catch (e) { err6 = String(e); }
  check("登录失败带服务器提示", err6.includes("該用戶不存在"), err6);

  // 自动登录：填了账号无 cookie 时读章先登录；退出后不再自动
  resetState();
  storedSettings.accountUsername = "user1";
  storedSettings.accountPassword = "secret123";
  mockHandler = baseMock;
  const src7 = loadSource();
  await src7.comic.loadEp("1601", "132012");
  check("读章自动登录", headerLog.some((h) =>
    h.method === "POST" && h.url.includes("/login.php")));
  src7.logout();
  headerLog.length = 0;
  const src8 = loadSource();
  await src8.comic.loadEp("1601", "132012");
  check("退出后不自动登录", !headerLog.some((h) => h.method === "POST"));
  check("退出后night cookie补回", Object.values(cookieJar).flat()
    .some((c) => c.name === "night"));

  // 图片代理改写两种格式（占位符编码 / 前缀拼接）
  resetState();
  storedSettings.imageProxy = "https://img.example.com/?url={url}";
  mockHandler = baseMock;
  const srcP0 = loadSource();
  check("代理占位符改写编码", srcP0.applyImageProxy(
    "https://i.motiezw.com/img/a.avif")
    === "https://img.example.com/?url="
    + encodeURIComponent("https://i.motiezw.com/img/a.avif"));
  storedSettings.imageProxy = "https://img.example.com/?url=";
  const srcP0b = loadSource();
  check("代理前缀拼接", srcP0b.applyImageProxy(
    "https://i.motiezw.com/img/a.avif")
    === "https://img.example.com/?url="
    + "https://i.motiezw.com/img/a.avif");
  storedSettings.imageProxy = "not-a-url";
  const srcP0c = loadSource();
  check("非法代理设置忽略", srcP0c.imageProxy === ""
    && srcP0c.applyImageProxy("https://i.motiezw.com/img/a.avif")
      === "https://i.motiezw.com/img/a.avif");

  // 直连图床全 403 + 填了代理 -> 优先走代理成功并记住
  resetState();
  storedSettings.imageProxy = "https://img.example.com/?url={url}";
  mockHandler = (url, headers, method, data) => {
    const u = new URL(url);
    if (u.hostname === "img.example.com") return probeOk;
    if (u.hostname === "i.motiezw.com") {
      return { status: 403, body: "blocked" };
    }
    return baseMock(url, headers, method, data);
  };
  const srcP1 = loadSource();
  const epP1 = await srcP1.comic.loadEp("1601", "132012");
  check("直连403走代理", epP1.images.length === 8
    && epP1.images.every((u) => u.startsWith(
      "https://img.example.com/?url="
      + encodeURIComponent("https://i.motiezw.com/"))),
    epP1.images[0]);
  check("代理胜出路径记住",
    storedData._last_good_image_path === "proxy");
  check("代理探测带中文语言头", headerLog.some((h) =>
    h.url.startsWith("https://img.example.com/")
    && (h.headers["Accept-Language"] || "").includes("zh")));
  const imgCfgP1 = await srcP1.comic.onImageLoad(
    epP1.images[0], "1601", "132012");
  check("已代理URL不重复代理", imgCfgP1.url === epP1.images[0]);
  check("代理正文带界Range", imgCfgP1.headers.Range === "bytes=0-262143",
    JSON.stringify(imgCfgP1.headers));
  const thumbP1 = await srcP1.comic.onThumbnailLoad(
    "https://www.bilimanga.net/files/cartoon/image/1/1601/1601s.jpg?123");
  check("封面走代理", thumbP1.url.startsWith(
    "https://img.example.com/?url="), thumbP1.url);
  check("代理封面带界Range", thumbP1.headers.Range === "bytes=0-262143");

  // 代理失败 -> 回退直连组合成功，路径记 direct
  resetState();
  storedSettings.imageProxy = "https://img.example.com/?url={url}";
  mockHandler = (url, headers, method, data) => {
    const u = new URL(url);
    if (u.hostname === "img.example.com") {
      return { status: 502, body: "bad gateway" };
    }
    return baseMock(url, headers, method, data);
  };
  const srcP2 = loadSource();
  const epP2 = await srcP2.comic.loadEp("1601", "132012");
  check("代理失败回退直连", epP2.images.length === 8
    && epP2.images.every((u) => u.startsWith("https://i.motiezw.com/"))
    && storedData._last_good_image_path === "direct",
    epP2.images[0]);

  // 代理与直连全失败 -> 报错带代理原因
  resetState();
  storedSettings.imageProxy = "https://img.example.com/?url={url}";
  mockHandler = (url, headers, method, data) => {
    const u = new URL(url);
    if (u.hostname === "img.example.com") {
      return { status: 403, body: "upstream HTTP 403 (colo=HKG)" };
    }
    if (u.hostname === "i.motiezw.com") {
      return { status: 403, body: "blocked" };
    }
    return baseMock(url, headers, method, data);
  };
  const srcP3 = loadSource();
  let errP3 = "";
  try { await srcP3.comic.loadEp("1601", "132012"); }
  catch (e) { errP3 = String(e); }
  check("代理直连全失败报错", errP3.includes("图片代理")
    && errP3.includes("403"), errP3);
  check("代理403报错带响应体摘要",
    errP3.includes("upstream HTTP 403 (colo=HKG)"), errP3);

  // 设置兼容：非法域名回默认
  resetState();
  storedSettings.domain = "evil.example.com";
  mockHandler = baseMock;
  const src9 = loadSource();
  check("非法域名回默认", src9.selectedDomain === "www.bilimanga.net");
}

/* ---------- 真实接口实测 ---------- */

async function realTests() {
  const src = loadSource();
  const explore = await src.explore[0].load(null);
  const titles = Object.keys(explore);
  console.log("发现分区:", titles.map((t) => `${t}:${explore[t].length}`).join(" / "));
  check("真实发现无推荐", titles.length >= 3
    && !titles.some((t) => t.includes("推荐")));

  const cat = await src.categoryComics.load("奇幻", "theme:1",
    ["lastupdate"], 1);
  console.log("分类奇幻:", cat.comics.length, cat.comics[0]?.title,
    "maxPage", cat.maxPage);
  check("真实分类", cat.comics.length > 0);
  const region = await src.categoryComics.load("日本", "region:1",
    ["lastupdate"], 1);
  console.log("地区日本:", region.comics.length, region.comics[0]?.title);
  check("真实地区", region.comics.length > 0);
  const rank = await src.categoryComics.ranking.load("weekvisit", 1);
  console.log("排行周点击:", rank.comics.length, rank.comics[0]?.title);
  check("真实排行", rank.comics.length > 0);

  // 搜索：站点可能触发图片验证码（源内无法输入），
  // 触发时如实报告，不算 harness 失败
  try {
    const search = await src.search.load("海賊", [], 1);
    console.log("搜索海賊:", search.comics.length,
      search.comics[0]?.id, search.comics[0]?.title);
    check("真实搜索", search.comics.length > 0);
  } catch (e) {
    console.log("搜索未完成（站点验证码/拦截）:", String(e));
    check("真实搜索验证码中文报错", String(e).includes("验证码")
      || String(e).includes("搜索失败"));
  }

  const info = await src.comic.loadInfo("1601");
  console.log("详情:", info.title, "章节", info.chapters.size,
    "首章", [...info.chapters.entries()][0]);
  check("真实详情章节", info.chapters.size > 50);
  const hiddenKey = [...info.chapters.keys()]
    .find((k) => k.includes("~next"));
  console.log("隐藏章 key:", hiddenKey,
    hiddenKey ? info.chapters.get(hiddenKey) : "");
  check("真实目录含隐藏章", !!hiddenKey);

  const firstEp = [...info.chapters.keys()][0];
  const ep = await src.comic.loadEp("1601", firstEp);
  console.log("首章图片:", ep.images.length, ep.images[0]);
  check("真实首章图片", ep.images.length > 0);
  const imgCfg = await src.comic.onImageLoad(ep.images[0], "1601", firstEp);
  const imgRes = await fetch(ep.images[0], {
    headers: { ...imgCfg.headers, Range: "bytes=0-262143" },
  });
  const imgBytes = (await imgRes.arrayBuffer()).byteLength;
  console.log("首图可达:", imgRes.status,
    imgRes.headers.get("content-type"), imgBytes + "B");
  check("真实首图206大Range", (imgRes.status === 206
    || imgRes.status === 200) && imgBytes > 1024);

  if (hiddenKey) {
    const hiddenEp = await src.comic.loadEp("1601", hiddenKey);
    console.log("隐藏章图片:", hiddenEp.images.length,
      hiddenEp.images[0]);
    check("真实隐藏章可读", hiddenEp.images.length > 0);
  }

  // 真机桌面页问题回归：《學生會也有洞！》917 第1话
  // 73015（19图）与《碧藍之海》159 第1话 13203（51图）
  for (const [cid, epId, expect] of [["917", "73015", 19],
    ["159", "13203", 51]]) {
    const realEp = await src.comic.loadEp(cid, epId);
    console.log(`真实 ${cid}/${epId} 图片:`, realEp.images.length,
      realEp.images[0]);
    check(`真实 ${cid} 首章图片数`, realEp.images.length === expect,
      String(realEp.images.length));
    const cfg = await src.comic.onImageLoad(realEp.images[0], cid, epId);
    const r = await fetch(realEp.images[0], {
      headers: { ...cfg.headers, Range: "bytes=0-262143" },
    });
    const n = (await r.arrayBuffer()).byteLength;
    console.log(`真实 ${cid} 首图:`, r.status,
      r.headers.get("content-type"), n + "B");
    check(`真实 ${cid} 首图206`, (r.status === 206
      || r.status === 200) && n > 1024);
  }

  const coverRes = await fetch(info.cover, {
    headers: {
      "User-Agent": "Mozilla/5.0 (Linux; Android 14; Pixel 7)",
      "Accept-Language": "zh-TW,zh;q=0.9",
      Referer: "https://www.bilimanga.net/",
      Range: "bytes=0-262143",
    },
  });
  const coverBytes = (await coverRes.arrayBuffer()).byteLength;
  console.log("封面可达:", info.cover, coverRes.status,
    coverRes.headers.get("content-type"), coverBytes + "B");
  check("真实封面206", (coverRes.status === 206
    || coverRes.status === 200) && coverBytes > 1024);

  const firstCover = Object.values(explore)[0][0].cover;
  const thumbReal = await src.comic.onThumbnailLoad(firstCover);
  const thRes = await fetch(thumbReal.url, {
    headers: { ...thumbReal.headers, Range: "bytes=0-262143" },
  });
  console.log("onThumbnailLoad封面:", thumbReal.url, thRes.status,
    thRes.headers.get("content-type"));
  check("真实封面竞速206", thRes.status === 206 || thRes.status === 200);
}

try {
  if (mockMode) await mockTests();
  else await realTests();
} catch (e) {
  console.error("harness 异常:", e);
  failures++;
}
console.log(failures ? `\n${failures} 项失败` : "\n全部通过");
process.exit(failures ? 1 : 0);
