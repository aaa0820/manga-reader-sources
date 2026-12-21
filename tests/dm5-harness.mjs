// 动漫屋源本地测试 harness：模拟漫读宿主注入的全局 API，
// 加载 ../dm5.js 并跑完整链路。
//
//   node tests/dm5-harness.mjs          真实站点实测
//   node tests/dm5-harness.mjs --mock   离线 mock 测试
//
// 宿主 HtmlDocument 在真机里是 DOMParser；Node 没有，这里用一个
// 最小 HTML 解析器 + 选择器引擎模拟（tag、.class、#id、[attr]、
// 后代与 > 子代组合，与 bilimanga-harness 同款）。
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const here = dirname(fileURLToPath(import.meta.url));
const code = readFileSync(join(here, "..", "dm5.js"), "utf8");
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

const cover = (n) =>
  `https://mhfm${n}us.cdndm5.com/1/432/20200101000000_180x240_1.jpg`;
const mobileCard = (slug, title, n = 5) => `<li>
  <div class="manga-list-2-cover"><a href="/manhua-${slug}/?from=%2fmanhua-list%2f">
  <img class="manga-list-2-cover-img" src="${cover(n)}"></a></div>
  <p class="manga-list-2-title"><a href="/manhua-${slug}/">${title}</a></p>
  <p class="manga-list-2-tip"><a href="/m1001/">最新 第3话</a></p></li>`;
const adCard = `<li><div class="manga-list-2-cover">
  <a href="https://ads.example.com/x"><img class="manga-list-2-cover-img"
  src="https://ads.example.com/a_880x385.jpg"></a></div>
  <p class="manga-list-2-title"><a href="https://ads.example.com/x">广告</a></p></li>`;
const listPage = (cards, pageSize = 2) => `<html><body>
  <script>var pagesize = "${pageSize}";</script>
  <ul class="manga-list-2">${cards.join("")}</ul></body></html>`;
const searchPage = `<html><body><ul class="book-list"><li>
  <div class="book-list-cover"><a href="/manhua-haizei/" title="海贼王">
  <img class="book-list-cover-img" src="${cover(5)}" alt="海贼王"></a></div>
  <div class="book-list-info"><a href="/manhua-haizei/">
  <p class="book-list-info-title">海贼王</p>
  <p class="book-list-info-desc">海贼简介</p></a></div></li></ul></body></html>`;
const rankItem = (slug, title, i) => `<a href="/manhua-${slug}/" title="${title}"><li>
  <div class="rank-list-cover"><img class="rank-list-cover-img"
  src="https://mhfm7us.cdndm5.com/1/432/20200101000000_320x246_1.jpg"></div>
  <div class="rank-list-info"><div class="rank-list-info-left">
  <span class="rank-list-info-left-index top-${i}">${i}</span></div>
  <div class="rank-list-info-right">
  <p class="rank-list-info-right-title">${title}</p>
  <p class="rank-list-info-right-subtitle">${title}简介</p>
  </div></div></li></a>`;
const rankPage = `<html><body><div class="rank-list-con">
  <ul class="rank-list" id="rankList_1">${rankItem("jia", "甲漫画", 1)}${rankItem("yi", "乙漫画", 2)}</ul>
  <ul class="rank-list" id="rankList_2">${rankItem("bing", "丙漫画", 1)}</ul>
  <ul class="rank-list" id="rankList_3">${rankItem("ding", "丁漫画", 1)}</ul>
  <ul class="rank-list" id="rankList_4">${rankItem("wu", "戊漫画", 1)}</ul>
  </div></body></html>`;
const detailPage = `<html><head><meta name="Description" content="甲简介"></head><body>
  <div class="detail-main"><img class="detail-main-bg" src="${cover(5)}">
  <div class="detail-main-cover"><img src="${cover(5)}"></div>
  <div class="detail-main-info"><p class="detail-main-info-title">甲漫画</p>
  <p class="detail-main-info-author">作者：<a href="/search?title=x">作者甲</a></p>
  <p class="detail-main-info-class"><span><a>热血</a></span><span><a>冒险</a></span></p>
  </div></div>
  <p class="detail-desc">甲漫画简介</p>
  <div class="detail-list-title"><span class="detail-list-title-1">连载中</span>
  <span class="detail-list-title-3">12月18号</span></div>
  <div class="detail-selector">
  <a class="detail-selector-item active" href="javascript:void(0);"
    onclick="titleSelect(this, 'detail-list-select', 'detail-list-select-1');">连载</a>
  <a class="detail-selector-item" href="javascript:void(0);"
    onclick="titleSelect(this, 'detail-list-select', 'detail-list-select-3');">番外</a></div>
  <ul class="detail-list-select" id="detail-list-select-1">
  <li><a href="/m1003/" class="chapteritem">第3话</a></li>
  <li><a href="/m1002/" class="chapteritem">第2话</a></li>
  <li><a href="/m1001/" class="chapteritem">第1话</a></li></ul>
  <ul class="detail-list-select" id="detail-list-select-3">
  <li><a href="/m1009/" class="chapteritem">番外篇</a></li></ul>
  </body></html>`;
// P.A.C.K.E.R. 打包样本：解包后为
// var newImgs=['https://img.example.com/1.jpg?cid=1001&key=abc&type=1',...]
const packedChapter = `<html><body><script>
  var DM5_MID=432; var DM5_CID=1001;
  eval(function(p,a,c,k,e,d){e=function(c){return c};return p}('0 1=[\\'2://3.4/5.6?7=8&9=a&b=c\\',\\'2://3.4/d.6?7=8&9=a&b=c\\'];',14,14,'var|newImgs|https|img|example|1x|jpg|cid|1001|key|abc|type|one|2x'.split('|'),0,{}))
  </script></body></html>`;
const desktopList = `<html><body><ul class="mh-list"><li>
  <div class="mh-item mh-card-wrap">
  <p class="mh-cover" style="background-image: url(${cover(2)})"></p>
  <div class="mh-item-detali"><h2 class="title">
  <a href="/manhua-jia/" title="甲漫画">甲漫画</a></h2>
  <p class="chapter"><span>最新</span><a href="/m1003/">第3话</a></p>
  </div></div></li></ul></body></html>`;
const desktopDetail = `<html><body>
  <div class="banner_detail_form"><div class="cover"><img src="${cover(1)}"></div>
  <div class="info"><p class="title">甲漫画 <span class="right">
  <span class="score">9.8分</span></span></p>
  <p class="subtitle">作者：<a href="/search?title=x">作者甲</a></p>
  <p class="tip"><span class="block">状态：<span>连载中</span></span>
  <span class="block">题材：<a href="/manhua-rexue/"><span>热血</span></a></span></p>
  <p class="content">甲漫画简介</p></div></div>
  <div id="chapterlistload"><ul class="detail-list-select">
  <li><a href="/m1001/">第1话</a></li>
  <li><a href="/m1002/">第2话</a></li></ul></div></body></html>`;
const desktopChapter = `<html><body><script>
  var DM5_MID=432; var DM5_CID=1001; var DM5_IMAGE_COUNT=2;
  var DM5_VIEWSIGN="sign123"; var DM5_VIEWSIGN_DT="2026-12-21 17:00:00";
  </script></body></html>`;
const chapterfunPage = (page) =>
  `eval(function(p,a,c,k,e,d){return p}('0 1="2://3.4/";0 5=["/p${page}x.6"];0 7=8+5[i]+"?9=a&b=c"',13,13,'var|pix|https|img|example|pvalue|jpg|query|pix|cid|1001|key|abc'.split('|'),0,{}))`;

function baseMock(url, headers) {
  if (url.includes("cdndm5.com") || url.includes("img.example")) {
    return { status: 206, body: "x".repeat(262144) };
  }
  if (url.includes("/manhua-rank/")) return { body: rankPage };
  if (url.includes("/search?")) return { body: searchPage };
  if (url.includes("/manhua-jia/")) return { body: detailPage };
  if (url.includes("/m1001/")) return { body: packedChapter };
  if (url.includes("/manhua-list")) {
    return { body: listPage([mobileCard("jia", "甲漫画"),
      mobileCard("yi", "乙漫画"), adCard]) };
  }
  return { status: 404, body: "<html>not found</html>" };
}

async function runMock() {
  resetState();
  mockHandler = baseMock;
  const src = loadSource();
  check("元信息（key 沿用上游 dm5）",
    src.key === "dm5" && src.version === "1.0.0" && src.name === "动漫屋");
  check("设置默认（domain=m.dm5.com，与上游同名）",
    src.settings.domain.default === "m.dm5.com");

  const explore = await src.explore[0].load();
  check("发现四分区无推荐、广告卡过滤",
    Object.keys(explore).join() === "人气排行,最近更新,最新上架,已完结"
    && explore["人气排行"].length === 2
    && explore["人气排行"][0].id === "manhua-jia");

  const cat = await src.categoryComics.load("热血", "tag31", ["s2", "x"], 1);
  check("题材分类（tag31+s2 路径）",
    cat.comics.length === 2 && cat.maxPage === 2
    && requestLog.some((u) => u.includes("/manhua-list-tag31-s2/")));
  const common = await src.categoryComics.load("最近更新", "s2", ["x"], 2);
  check("常用分类分页路径",
    requestLog.some((u) => u.includes("/manhua-list-s2-p2/"))
    && common.maxPage === 3);
  const rank = await src.categoryComics.ranking.load("rankList_3", 1);
  check("收藏榜排行", rank.comics.length === 1
    && rank.comics[0].id === "manhua-ding"
    && rank.comics[0].description.includes("第1名"));
  const search = await src.search.load("海贼王", [], 1);
  check("搜索", search.comics.length === 1
    && search.comics[0].id === "manhua-haizei");

  const info = await src.comic.loadInfo("manhua-jia");
  const groupNames = [...info.chapters.keys()];
  const chs = [...info.chapters.get("连载").entries()];
  check("详情（分组返回、倒序主序列重排升序）",
    info.title === "甲漫画" && info.tags["作者"][0] === "作者甲"
    && info.tags["标签"].join() === "热血,冒险"
    && groupNames.join() === "连载,番外"
    && chs.map((c) => c[0]).join() === "m1001,m1002,m1003"
    && [...info.chapters.get("番外").keys()].join() === "m1009");
  const info2 = await src.comic.loadInfo("manhua-jia");
  check("详情 5 分钟缓存", info2 === info);

  const ep = await src.comic.loadEp("manhua-jia", "m1001");
  check("正文 P.A.C.K.E.R. 解包 newImgs",
    ep.images.length === 2
    && ep.images[0] === "https://img.example/1x.jpg?cid=1001&key=abc&type=one");
  const img = await src.comic.onImageLoad(ep.images[0], "manhua-jia", "m1001");
  check("onImageLoad 章节页 Referer",
    img.headers.Referer === "https://m.dm5.com/m1001/"
    && img.headers["Accept-Language"].includes("zh-TW"));

  // 图片 403 换组合（首选域名 Referer 被拦）
  resetState();
  const src2 = loadSource();
  mockHandler = (url, headers) => {
    if (url.includes("img.example")
      && headers.Referer === "https://m.dm5.com/m1001/") {
      return { status: 403, body: "forbidden" };
    }
    return baseMock(url, headers);
  };
  const ep2 = await src2.comic.loadEp("manhua-jia", "m1001");
  check("图片 403 自动换请求头组合",
    ep2.images.length === 2 && src2.rememberedCombo === 1);

  // 域名故障切换到桌面版并解析桌面结构
  resetState();
  const src3 = loadSource();
  mockHandler = (url, headers) => {
    if (url.includes("m.dm5.com")) return { status: 500, body: "err" };
    if (url.includes("/manhua-list")) return { body: desktopList };
    if (url.includes("/manhua-jia/")) return { body: desktopDetail };
    if (url.includes("chapterfun.ashx")) {
      const page = /[?&]page=(\d+)/.exec(url)[1];
      return { body: chapterfunPage(page) };
    }
    if (url.includes("/m1001/")) return { body: desktopChapter };
    return baseMock(url, headers);
  };
  const cat3 = await src3.categoryComics.load("热血", "tag31", ["s10", "x"], 1);
  check("域名自动切换+桌面列表解析",
    cat3.comics.length === 1 && src3.activeHost === "www.dm5.com");
  const info3 = await src3.comic.loadInfo("manhua-jia");
  check("桌面详情解析（标题去评分、章节正序不重排）",
    info3.title === "甲漫画"
    && [...info3.chapters.keys()].join() === "m1001,m1002");
  const ep3 = await src3.comic.loadEp("manhua-jia", "m1001");
  check("桌面 chapterfun 逐页取图",
    ep3.images.length === 2
    && ep3.images[0].includes("img.example") && ep3.images[0].includes("p1x.jpg"));

  // 封面图床竞速选快并记住改写
  resetState();
  const src4 = loadSource();
  mockHandler = (url, headers) => {
    if (url.includes("mhfm1us.cdndm5.com")) {
      return { status: 206, body: "x".repeat(262144), delay: 10 };
    }
    if (url.includes("cdndm5.com")) {
      return { status: 206, body: "x".repeat(262144), delay: 300 };
    }
    return baseMock(url, headers);
  };
  const thumb = await src4.comic.onThumbnailLoad(cover(5));
  check("封面图床竞速选快并改写",
    thumb.url.includes("mhfm1us.cdndm5.com")
    && src4.rememberedCoverHost === "mhfm1us.cdndm5.com");

  // 404 业务拒绝不换域名
  resetState();
  const src5 = loadSource();
  mockHandler = () => ({ status: 404, body: "<html>404</html>" });
  let err404 = "";
  try { await src5.comic.loadInfo("manhua-none"); } catch (e) { err404 = String(e); }
  check("404 中文报错不空转域名",
    err404.includes("不存在") && requestLog.length === 1);

  // 付费章节中文报错带服务器提示
  resetState();
  const src6 = loadSource();
  mockHandler = (url, headers) => {
    if (url.includes("/m1001/")) {
      return { body: `<html><body><div class="view-pay-form">
        <p class="subtitle">本章为付费章节</p></div></body></html>` };
    }
    return baseMock(url, headers);
  };
  let payErr = "";
  try { await src6.comic.loadEp("manhua-jia", "m1001"); } catch (e) { payErr = String(e); }
  check("付费章节中文报错带服务器提示",
    payErr.includes("付费") && payErr.includes("本章为付费章节")
    && !payErr.includes("VPN"));
}

/* ---------- 真实站点 ---------- */

async function runReal() {
  const src = loadSource();
  check("元信息", src.key === "dm5" && src.version === "1.0.0");
  const explore = await src.explore[0].load();
  for (const [k, v] of Object.entries(explore)) {
    check(`发现「${k}」`, v.length > 0, `${v.length} 本，首本 ${v[0]?.title}`);
  }
  const cat = await src.categoryComics.load("热血", "tag31", ["s10", "x"], 1);
  check("题材分类热血", cat.comics.length > 0,
    `${cat.comics.length} 本 maxPage=${cat.maxPage}`);
  const area = await src.categoryComics.load("日韩", "area36", ["s2", "x"], 1);
  check("地区分类日韩", area.comics.length > 0, `${area.comics.length} 本`);
  for (const [name, listId] of [["人气榜", "rankList_1"],
    ["收藏榜", "rankList_3"]]) {
    const rank = await src.categoryComics.ranking.load(listId, 1);
    check(`排行${name}`, rank.comics.length > 0,
      `${rank.comics.length} 本，首本 ${rank.comics[0]?.title}`);
  }
  const search = await src.search.load("海贼王", [], 1);
  check("搜索海贼王", search.comics.length > 0,
    `${search.comics.length} 本，首本 ${search.comics[0]?.title}`);

  const first = explore["人气排行"][0];
  const info = await src.comic.loadInfo(first.id);
  const firstGroup = info.chapters.values().next().value;
  const isGrouped = firstGroup instanceof Map;
  const chapterMap = isGrouped ? firstGroup : info.chapters;
  const epIds = [...chapterMap.keys()];
  const totalChapters = isGrouped
    ? [...info.chapters.values()].reduce((n, m) => n + m.size, 0)
    : epIds.length;
  check("详情", !!info.title && epIds.length > 0,
    `${info.title}，${totalChapters} 章，首章 ${chapterMap.get(epIds[0])}`);
  const ep = await src.comic.loadEp(first.id, epIds[0]);
  check("正文图片", ep.images.length > 0, `${ep.images.length} 页`);
  const imgRes = await fetch(ep.images[0], {
    headers: { ...(await src.comic.onImageLoad(ep.images[0], first.id, epIds[0])).headers,
      Range: "bytes=0-262143" },
  });
  check("正文图可达", imgRes.status === 200 || imgRes.status === 206,
    `HTTP ${imgRes.status} ${imgRes.headers.get("content-type")}`);
  const thumb = await src.comic.onThumbnailLoad(first.cover);
  const coverRes = await fetch(thumb.url, {
    headers: { ...thumb.headers, Range: "bytes=0-262143" },
  });
  check("封面可达", coverRes.status === 200 || coverRes.status === 206,
    `HTTP ${coverRes.status} ${coverRes.headers.get("content-type")} ${thumb.url}`);
}

try {
  if (mockMode) await runMock(); else await runReal();
} catch (e) {
  console.error("✗ harness 异常:", e);
  failures++;
}
console.log(failures ? `\n${failures} 项失败` : "\n全部通过");
process.exit(failures ? 1 : 0);
