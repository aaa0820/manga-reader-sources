// 瓜子漫画源本地测试 harness：模拟漫读宿主注入的全局 API，
// 加载 ../guazimanhua.js 并跑完整链路。
//
//   node tests/guazimanhua-harness.mjs          真实站点实测
//   node tests/guazimanhua-harness.mjs --mock   离线 mock 测试
//
// 宿主 HtmlDocument 在真机里是 DOMParser；Node 没有，这里用一个
// 最小 HTML 解析器 + 选择器引擎模拟（tag、.class、#id、[attr]、
// 后代与 > 子代组合，与 dm5-harness 同款）。
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const here = dirname(fileURLToPath(import.meta.url));
const code = readFileSync(join(here, "..", "guazimanhua.js"), "utf8");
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

const cover = (id) =>
  `https://img.guazicdn.com/th/comics/cover/${id}/260501/cover.webp`;
const card = (id, title) => `<article class="card">
  <a class="cover-wrap" href="/comic.php?id=${id}">
  <img class="cover" src="${cover(id)}" alt="${title}漫画封面">
  <span class="score">8.8</span><span class="genre">连载</span></a>
  <h3><a href="/comic.php?id=${id}">${title}</a></h3>
  <div class="meta">作者甲 · 热血 · 冒险</div></article>`;
const adCard = `<article class="card">
  <a class="cover-wrap" href="https://guazidsj.xyz/">
  <img class="cover" src="https://guazidsj.xyz/ad.webp"></a>
  <h3><a href="https://guazidsj.xyz/">成人漫画</a></h3></article>`;
const listPage = (cards) => `<html><body>
  <section class="grid">${cards.join("")}</section>
  <nav class="pager"><a class="on" href="/category.php?sort=hits">1</a>
  <a href="/category.php?sort=hits&amp;page=2">2</a>
  <a href="/category.php?sort=hits&amp;page=746">746</a>
  <a href="/category.php?sort=hits&amp;page=2">&gt;</a></nav>
  </body></html>`;
const rankCard = (id, title, n) => `<article class="mobile-rank-card">
  <a class="mobile-rank-cover" href="/comic.php?id=${id}">
  <span class="mobile-rank-no">NO.${n}</span>
  <img src="${cover(id)}" alt="${title}漫画封面"></a>
  <h2><a href="/comic.php?id=${id}">${title}</a></h2>
  <p>热血 / 冒险</p>
  <div class="mobile-rank-meta"><span>NO.${n}</span>
  <small>220.39万 热度</small></div></article>`;
const rankPage = `<html><body><section class="mobile-rank-grid">
  ${rankCard(100, "甲漫画", 1)}${rankCard(101, "乙漫画", 2)}
  </section></body></html>`;
const detailPage = `<html><head>
  <script type="application/ld+json">${JSON.stringify({
    "@context": "https://schema.org",
    "@graph": [
      { "@type": "ComicStory", name: "甲漫画",
        author: { "@type": "Person", name: "作者甲" },
        genre: ["热血", "冒险", "玄幻"],
        image: cover(100), description: "甲漫画简介",
        dateModified: "2026-12-18" },
      { "@type": "ItemList", numberOfItems: 3, itemListElement: [
        { "@type": "ListItem", position: 1,
          url: "https://www.guazimanhua.com/chapter.php?id=1001",
          name: "第1话 开始" },
      ] },
    ],
  })}</script></head><body>
  <section class="mobile-comic-hero">
  <img class="mobile-comic-cover cover" src="${cover(100)}">
  <div class="mobile-comic-title">甲漫画</div>
  <p class="mobile-comic-meta">连载<span>·</span>3话</p>
  <p class="mobile-comic-tags">热血 / 冒险 / 玄幻</p>
  <p class="mobile-comic-tags" data-mobile-comic-author>作者：
  <a href="/author.php?name=x">作者甲</a></p>
  <p class="mobile-comic-desc">甲漫画简介</p></section>
  <div class="all-chapter-grid" data-chapter-list>
  <a class="new" href="/chapter.php?id=1003"><span>第3话 决战</span><em>阅读</em></a>
  <a href="/chapter.php?id=1002"><span>第2话 修行</span><em>阅读</em></a>
  <a href="/chapter.php?id=1001"><span>第1话 开始</span><em>阅读</em></a>
  </div></body></html>`;
const chapterPage = `<html><head>
  <meta name="description" content="本章共3张漫画图片"></head><body>
  <div class="mobile-reader-top-static-ad" aria-label="广告">
  <img src="https://guazidsj.xyz/ad.webp"></div>
  <section class="comic-page-stream" data-reader-images>
  <img class="reading-image" data-page="2"
    src="https://img.guazicdn.com/th/comics/chapters/100/260501/1_2.webp">
  <img class="reading-image" data-page="1"
    src="https://img.guazicdn.com/th/comics/chapters/100/260501/1_1.webp">
  <img class="reading-image" data-page="3"
    src="https://img.guazicdn.com/th/comics/chapters/100/260501/1_3.webp">
  <img class="reading-image" data-page="4" src="${cover(100)}">
  </section></body></html>`;
const payChapterPage = `<html><body>
  <div class="form-alert error">请先登录后阅读本章</div>
  <p>本章为会员专享，登录后解锁</p></body></html>`;
const loginWrongPage = `<html><body><h1>账号登录</h1>
  <div class="form-alert error">账号不存在，请注册~</div>
  <input id="account" name="account">
  <input id="password" name="password" type="password">
  </body></html>`;
const loginOkPage = `<html><body><h1>个人中心</h1>
  <a href="/logout.php">退出登录</a></body></html>`;

let mockLoggedIn = false;
function baseMock(url, headers, method, data) {
  if (url.includes("guazicdn.com")) {
    return { status: 206, body: "x".repeat(262144),
      headers: { "content-type": "image/webp",
        "content-range": "bytes 0-262143/300000",
        "content-length": "262144" } };
  }
  if (method === "POST" && url.includes("/login.php")) {
    if (String(data).includes("account=baduser")) {
      return { body: loginWrongPage };
    }
    mockLoggedIn = true;
    return { body: loginOkPage };
  }
  if (url.includes("/top.php")) return { body: rankPage };
  if (url.includes("keyword=zzz")) {
    return { body: "<html><body><p>暂无相关漫画</p></body></html>" };
  }
  if (url.includes("/comic.php?id=100")) return { body: detailPage };
  if (url.includes("/comic.php")) {
    return { status: 404,
      body: "<html><title>页面不存在 - 瓜子漫画</title></html>" };
  }
  if (url.includes("/chapter.php?id=1009")) {
    return { body: mockLoggedIn ? chapterPage : payChapterPage };
  }
  if (url.includes("/chapter.php")) return { body: chapterPage };
  if (url.includes("/category.php")) {
    return { body: listPage([card(100, "甲漫画"),
      card(101, "乙漫画"), adCard]) };
  }
  return { status: 404, body: "<html>not found</html>" };
}

async function runMock() {
  resetState();
  mockLoggedIn = false;
  mockHandler = baseMock;
  const src = loadSource();
  check("元信息（key 沿用上游 guazimanhua）",
    src.key === "guazimanhua" && src.version === "1.0.0"
    && src.name === "瓜子漫画" && !src.isAdult);
  check("设置默认（domain=www.guazimanhua.com，账号密码齐全）",
    src.settings.domain.default === "www.guazimanhua.com"
    && !!src.settings.account && !!src.settings.password);
  check("链接识别（comic.php?id= 纯数字）",
    src.comic.link.linkToId(
      "https://www.guazimanhua.com/comic.php?id=26470") === "26470");

  const explore = await src.explore[0].load();
  check("发现四分区无推荐、广告卡过滤",
    Object.keys(explore).join() === "今日热门,最近更新,人气排行,已完结"
    && explore["今日热门"].length === 2
    && explore["今日热门"][0].id === "100");

  const cat = await src.categoryComics.load(
    "热血", "cid=13", ["sort=update", "is_end=2"], 1);
  check("题材分类（cid+sort+is_end 参数、分页 746）",
    cat.comics.length === 2 && cat.maxPage === 746
    && requestLog.some((u) => u.includes(
      "/category.php?cid=13&sort=update&is_end=2&page=1")));
  await src.categoryComics.load("国漫", "city=338", ["sort=hits", "x"], 2);
  await src.categoryComics.load("女频", "audience=2", ["sort=hits", "x"], 1);
  await src.categoryComics.load("已完结", "is_end=1", ["sort=hits"], 1);
  check("地区/受众/状态分类参数",
    requestLog.some((u) => u.includes("city=338&sort=hits&page=2"))
    && requestLog.some((u) => u.includes("audience=2&sort=hits"))
    && requestLog.some((u) => u.includes("is_end=1&sort=hits"))
    && !requestLog.some((u) => u.includes("is_end=1&sort=hits&is_end")));
  const rank = await src.categoryComics.ranking.load("week", 1);
  check("本周榜排行",
    rank.comics.length === 2 && rank.comics[0].id === "100"
    && rank.comics[0].description.includes("NO.1")
    && requestLog.some((u) => u.includes("/top.php?period=week")));
  const search = await src.search.load("甲漫画", ["sort=update"], 1);
  const empty = await src.search.load("zzz不存在", [], 1);
  check("搜索与空结果",
    search.comics.length === 2
    && requestLog.some((u) => u.includes("keyword=")
      && u.includes("sort=update"))
    && empty.comics.length === 0 && empty.maxPage === 1);

  const info = await src.comic.loadInfo("100");
  check("详情（章节倒序反转正序、纯数字 key、去阅读后缀）",
    info.title === "甲漫画" && info.tags["作者"][0] === "作者甲"
    && info.tags["标签"].join() === "热血,冒险,玄幻"
    && info.tags["状态"][0] === "连载中"
    && [...info.chapters.keys()].join() === "1001,1002,1003"
    && info.chapters.get("1001") === "第1话 开始");
  const info2 = await src.comic.loadInfo("100");
  check("详情 5 分钟缓存", info2 === info);

  const ep = await src.comic.loadEp("100", "1001");
  check("正文图片（页序还原、广告/封面图过滤）",
    ep.images.length === 3
    && ep.images[0].endsWith("/1_1.webp")
    && ep.images[2].endsWith("/1_3.webp")
    && ep.images.every((u) => u.includes("guazicdn.com")));
  const img = await src.comic.onImageLoad(ep.images[0], "100", "1001");
  check("onImageLoad 章节页 Referer + 桌面 UA",
    img.headers.Referer.includes("/chapter.php?id=1001")
    && img.headers["User-Agent"].includes("Windows"));

  // 图床竞速：img 慢 cdn 快，选 cdn 并记住改写封面
  resetState();
  mockLoggedIn = false;
  const src2 = loadSource();
  mockHandler = (url, headers, method, data) => {
    if (url.includes("img.guazicdn.com")) {
      return { ...baseMock(url, headers, method, data), delay: 300 };
    }
    if (url.includes("cdn.guazicdn.com")) {
      return { ...baseMock(url, headers, method, data), delay: 10 };
    }
    return baseMock(url, headers, method, data);
  };
  const ep2 = await src2.comic.loadEp("100", "1001");
  const thumb2 = await src2.comic.onThumbnailLoad(cover(100));
  check("图床大 Range 竞速选快并记住改写",
    ep2.images.every((u) => u.includes("cdn.guazicdn.com"))
    && src2.rememberedImageHost() === "cdn.guazicdn.com"
    && thumb2.url.includes("cdn.guazicdn.com"));

  // 图片 403 换请求头组合（章节 Referer 组合被拦）
  resetState();
  const src3 = loadSource();
  mockHandler = (url, headers, method, data) => {
    if (url.includes("guazicdn.com")
      && String(headers.Referer || "").includes("chapter.php")) {
      return { status: 403, body: "forbidden" };
    }
    return baseMock(url, headers, method, data);
  };
  const ep3 = await src3.comic.loadEp("100", "1001");
  check("图片 403 自动换请求头组合",
    ep3.images.length === 3 && src3.rememberedCombo === 1);

  // 图床太慢判不可用（吞吐估算）
  resetState();
  const srcSlow = loadSource();
  mockHandler = (url, headers, method, data) => {
    if (url.includes("guazicdn.com")) {
      return { status: 206, body: "x".repeat(1024), delay: 300,
        headers: { "content-type": "image/webp",
          "content-range": "bytes 0-1023/1000000",
          "content-length": "1024" } };
    }
    return baseMock(url, headers, method, data);
  };
  let slowErr = "";
  try { await srcSlow.comic.loadEp("100", "1001"); } catch (e) { slowErr = String(e); }
  check("图床太慢中文报错（吞吐判不可用）",
    slowErr.includes("图片加载失败") && slowErr.includes("太慢"));

  // 自定义镜像域名故障自动回默认
  resetState();
  storedSettings.domain = "mirror.example.com";
  const src4 = loadSource();
  mockHandler = (url, headers, method, data) => {
    if (url.includes("mirror.example.com")) {
      return { status: 500, body: "err" };
    }
    return baseMock(url, headers, method, data);
  };
  const cat4 = await src4.categoryComics.load("热血", "cid=13", [], 1);
  check("镜像域名故障自动切换并记住",
    cat4.comics.length === 2
    && src4.activeHost === "www.guazimanhua.com");

  // 404 业务拒绝不换域名、带服务器提示
  resetState();
  const src5 = loadSource();
  mockHandler = baseMock;
  let err404 = "";
  try { await src5.comic.loadInfo("999"); } catch (e) { err404 = String(e); }
  check("404 中文报错带服务器提示不空转",
    err404.includes("不存在") && err404.includes("页面不存在")
    && requestLog.length === 1);

  // 付费/需登录章节：游客中文报错；填账号自动登录重试
  resetState();
  mockLoggedIn = false;
  const src6 = loadSource();
  mockHandler = baseMock;
  let payErr = "";
  try { await src6.comic.loadEp("100", "1009"); } catch (e) { payErr = String(e); }
  check("需登录章节游客中文报错不误报网络",
    payErr.includes("登录") && payErr.includes("请先登录后阅读本章")
    && !payErr.includes("VPN"));
  storedSettings.account = "gooduser";
  storedSettings.password = "secret123";
  storedSettings.domain = "mirror.example.com";
  const ep6 = await src6.comic.loadEp("100", "1009");
  const loginPosts = headerLog.filter(
    (h) => h.method === "POST" && String(h.data).includes("secret123"));
  check("填账号自动登录重试读付费章、密码只发官方 HTTPS",
    ep6.images.length === 3 && loginPosts.length === 1
    && loginPosts[0].url
      === "https://www.guazimanhua.com/login.php");
  // 退出后不再自动登录
  src6.logout();
  mockLoggedIn = false;
  let payErr2 = "";
  try { await src6.comic.loadEp("100", "1009"); } catch (e) { payErr2 = String(e); }
  check("退出后不自动登录",
    payErr2.includes("登录")
    && headerLog.filter((h) => h.method === "POST").length === 1);

  // 错误账号登录带服务器提示
  resetState();
  mockLoggedIn = false;
  const src7 = loadSource();
  mockHandler = baseMock;
  let loginErr = "";
  try { await src7.login("baduser", "wrong123"); } catch (e) { loginErr = String(e); }
  check("错误账号登录中文报错带服务器提示",
    loginErr.includes("登录失败")
    && loginErr.includes("账号不存在，请注册~"));

  // 登录网络失败自动重试（socket 提前关闭实测）
  resetState();
  mockLoggedIn = false;
  let loginAttempts = 0;
  const src8 = loadSource();
  mockHandler = (url, headers, method, data) => {
    if (method === "POST" && url.includes("/login.php")) {
      loginAttempts++;
      if (loginAttempts === 1) return { throw: "socket closed" };
    }
    return baseMock(url, headers, method, data);
  };
  await src8.login("gooduser", "secret123");
  check("登录网络失败自动重试成功", loginAttempts === 2);
}

/* ---------- 真实站点 ---------- */

async function runReal() {
  const src = loadSource();
  check("元信息", src.key === "guazimanhua" && src.version === "1.0.0");
  const explore = await src.explore[0].load();
  for (const [k, v] of Object.entries(explore)) {
    check(`发现「${k}」`, v.length > 0,
      `${v.length} 本，首本 ${v[0]?.title} id=${v[0]?.id}`);
  }
  const cat = await src.categoryComics.load(
    "热血", "cid=13", ["sort=hits", "x"], 1);
  check("题材分类热血", cat.comics.length > 0,
    `${cat.comics.length} 本 maxPage=${cat.maxPage}`);
  const area = await src.categoryComics.load(
    "国漫", "city=338", ["sort=hits", "x"], 1);
  check("地区分类国漫", area.comics.length > 0,
    `${area.comics.length} 本`);
  for (const [name, period] of [["本周榜", "week"], ["总榜", "all"]]) {
    const rank = await src.categoryComics.ranking.load(period, 1);
    check(`排行${name}`, rank.comics.length > 0,
      `${rank.comics.length} 本，首本 ${rank.comics[0]?.title}`);
  }
  const search = await src.search.load("一人之下", ["sort=hits"], 1);
  check("搜索一人之下", search.comics.length > 0,
    `${search.comics.length} 本，首本 ${search.comics[0]?.title} id=${search.comics[0]?.id}`);

  const first = explore["今日热门"][0];
  const info = await src.comic.loadInfo(first.id);
  const epIds = [...info.chapters.keys()];
  check("详情", !!info.title && epIds.length > 0,
    `${info.title}，${epIds.length} 章，首章 ${info.chapters.get(epIds[0])}，末章 ${info.chapters.get(epIds[epIds.length - 1])}`);
  const ep = await src.comic.loadEp(first.id, epIds[0]);
  check("正文图片（首章）", ep.images.length > 0,
    `${ep.images.length} 页，图床 ${new URL(ep.images[0]).hostname}`);
  const latest = await src.comic.loadEp(
    first.id, epIds[epIds.length - 1]);
  check("正文图片（最新章游客可读）", latest.images.length > 0,
    `${latest.images.length} 页`);
  const imgHeaders = (await src.comic.onImageLoad(
    ep.images[0], first.id, epIds[0])).headers;
  const imgRes = await fetch(ep.images[0], {
    headers: { ...imgHeaders, Range: "bytes=0-262143" },
  });
  await imgRes.arrayBuffer();
  check("正文图可达", imgRes.status === 200 || imgRes.status === 206,
    `HTTP ${imgRes.status} ${imgRes.headers.get("content-type")}`);
  const thumb = await src.comic.onThumbnailLoad(first.cover);
  const coverRes = await fetch(thumb.url, {
    headers: { ...thumb.headers, Range: "bytes=0-262143" },
  });
  await coverRes.arrayBuffer();
  check("封面可达", coverRes.status === 200 || coverRes.status === 206,
    `HTTP ${coverRes.status} ${coverRes.headers.get("content-type")} ${thumb.url}`);

  let loginErr = "";
  try {
    await src.login("nonexistent_test_000", "wrongpass123");
  } catch (e) { loginErr = String(e); }
  check("错误账号登录中文报错带服务器提示",
    loginErr.includes("登录失败") && loginErr.includes("服务器提示"),
    loginErr);
  let err404 = "";
  try { await src.comic.loadInfo("99999999"); } catch (e) { err404 = String(e); }
  check("不存在详情中文报错", err404.includes("不存在"), err404);
}

try {
  if (mockMode) await runMock(); else await runReal();
} catch (e) {
  console.error("✗ harness 异常:", e);
  failures++;
}
console.log(failures ? `\n${failures} 项失败` : "\n全部通过");
process.exit(failures ? 1 : 0);
