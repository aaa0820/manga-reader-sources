// W漫画源本地测试 harness：模拟漫读宿主注入的全局 API，
// 加载 ../guazimanhua.js 并跑完整链路。
//
//   node tests/wmanhua-harness.mjs          真实站点实测
//   node tests/wmanhua-harness.mjs --mock   离线 mock 测试
//
// 宿主 HtmlDocument 在真机里是 DOMParser；Node 没有，这里用一个
// 最小 HTML 解析器 + 选择器引擎模拟（tag、.class、#id、[attr]、
// 后代与 > 子代组合，与 dm5-harness 同款）。
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const here = dirname(fileURLToPath(import.meta.url));
const code = readFileSync(join(here, "..", "wmanhua.js"), "utf8");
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
  `https://image4.wmanhua.com/mh/hash${id}/cover.webp`;
const bookCard = (id, title) => `<a class="book" href="/comic/${id}.html">
  <div class="thumb" role="img" aria-label="${title}"
    data-title="第3话"
    style="background-image:url('${cover(id)}')"></div>
  <h3>${title}</h3></a>`;
const adCard = `<a class="book" href="https://ads.example.com/">
  <div class="thumb" style="background-image:url('https://ads.example.com/ad.webp')"></div>
  <h3>广告</h3></a>`;
const catalogPage = (cards) => `<html><body>
  <section class="catalog">${cards.join("")}</section>
  <div class="pager"><span>第 1 / 408 页</span>
  <input class="pager-input" value="1" min="1" max="408"></div>
  </body></html>`;
const homePage = `<html><body><main>
  <section aria-labelledby="featured-title">
  <div class="comic-heading"><h2>今日推荐</h2></div>
  <article class="comic-feature">
  <a class="comic-cover" href="/comic/999.html">
  <img src="${cover(999)}" alt="推荐漫画封面"></a>
  <h3><a href="/comic/999.html">推荐漫画</a></h3></article></section>
  <section aria-labelledby="popular-title">
  <div class="comic-heading"><h2>热门漫画</h2></div>
  <article class="comic-book">
  <a class="comic-cover" href="/comic/100.html">
  <img src="${cover(100)}" alt="甲漫画封面"></a>
  <h3><a href="/comic/100.html">甲漫画</a></h3>
  <p class="comic-meta">大陆漫画</p></article></section>
  <aside><h2>本周排行</h2><ol>
  <li><span class="comic-rank-number">1</span>
  <a class="comic-cover" href="/comic/100.html">
  <img src="${cover(100)}" alt="甲漫画封面"></a>
  <div><h3><a href="/comic/100.html">甲漫画</a></h3>
  <p class="comic-meta">大陆漫画</p></div></li>
  <li><span class="comic-rank-number">2</span>
  <div><h3><a href="/comic/101.html">乙漫画</a></h3>
  <p class="comic-meta">日本漫画</p></div></li>
  </ol></aside>
  <section aria-labelledby="latest-title">
  <div class="comic-heading"><h2>最近更新</h2></div>
  <article class="comic-update">
  <a class="comic-cover" href="/comic/101.html">
  <img src="${cover(101)}" alt="乙漫画封面"></a>
  <h3><a href="/comic/101.html">乙漫画</a></h3>
  <p class="comic-meta">作者乙</p>
  <a class="comic-latest-chapter" href="/comic/101.html">第9话</a>
  </article></section>
  </main></body></html>`;
const hotPage = `<html><body><main>
  <div class="tab-panel active" data-panel="hot">
  <div class="rank-card-grid">${bookCard(100, "甲漫画")}${bookCard(101, "乙漫画")}</div></div>
  <div class="tab-panel" data-panel="new">
  <div class="rank-card-grid">${bookCard(102, "丙漫画")}</div></div>
  <div class="tab-panel" data-panel="fav">
  <div class="rank-card-grid">${bookCard(103, "丁漫画")}</div></div>
  </main></body></html>`;
const detailPage = (id, contentId) => `<html><body><main>
  <section class="section comic-profile">
  <div class="cover" data-line-path="/mh/hash${contentId}/cover.webp"
    role="img" aria-label="甲漫画"
    style="background-image:url('${cover(contentId)}')"></div>
  <div class="profile-info">
  <div class="profile-title"><h1>甲漫画</h1><span>连载中</span></div>
  <div class="profile-meta">
  <p><b>作者：</b>作者甲</p>
  <p><b>类型：</b>大陆漫画</p>
  <p><b>更新：</b><time datetime="2026-12-21T16:22:39+08:00">2026-12-21 16:22</time></p>
  </div>
  <div class="profile-tags"><a href="/sort?tag=27">热血</a>
  <a href="/sort?tag=13">玄幻</a></div>
  <p class="profile-desc">甲漫画简介</p>
  </div></section>
  <section class="section">
  <span class="more" id="chapterCount">共 3 话</span>
  <div class="chapters" id="chaptersList">
  <a href="/chapter/${contentId}-1003.html">第3话 决战</a>
  <a href="/chapter/${contentId}-1002.html">第2话 修行</a>
  <a href="/chapter/${contentId}-1001.html">第1话 开始</a>
  </div></section>
  <section class="section"><h2>猜你喜欢</h2>
  <div class="grid">${bookCard(999, "推荐漫画")}</div></section>
  </main><script>var contentId = '${contentId}';</script>
  </body></html>`;
const chaptersJson = (contentId) => JSON.stringify({
  code: 0,
  data: { chapters: [
    { id: 1001, contentId: Number(contentId), chapterName: "第1话 开始" },
    { id: 1002, contentId: Number(contentId), chapterName: "第2话 修行" },
    { id: 1003, contentId: Number(contentId), chapterName: "第3话 决战" },
  ] },
});
const chapterPage = `<html><body><main>
  <img class="lazy" data-src="/resource/image/loading.svg"
    src="/resource/image/loading.svg" alt="甲漫画 第1话">
  <script>
  var totalPages = parseInt('3');
  var imgBaseUrl = 'https://image4.wmanhua.com/mh/hash100/'
    + ('uuid-1' || '第1话') + '/';
  </script></main></body></html>`;
const payChapterPage = `<html><body>
  <p>本章为会员专享，请先登录后阅读</p></body></html>`;

let mockLoggedIn = false;
function baseMock(url, headers, method, data) {
  if (url.includes("wmanhua.com/mh/")) {
    return { status: 206, body: "x".repeat(262144),
      headers: { "content-type": "image/webp",
        "content-range": "bytes 0-262143/300000",
        "content-length": "262144" } };
  }
  if (method === "POST" && url.endsWith("/login")) {
    const body = JSON.parse(data);
    if (body.email.startsWith("bad")) {
      return { body: JSON.stringify({ success: false,
        message: "登录失败", captchaRequired: true }) };
    }
    mockLoggedIn = true;
    return { body: JSON.stringify({ success: true }) };
  }
  if (method === "POST" && /\/comic\/\d+$/.test(url)) {
    const contentId = url.split("/").pop();
    return { body: chaptersJson(contentId) };
  }
  const u = new URL(url);
  if (u.pathname === "/") return { body: homePage };
  if (u.pathname === "/hot") return { body: hotPage };
  if (u.pathname === "/search"
      && u.searchParams.get("query")?.includes("zzz")) {
    return { body: `<html><body><p>共找到 0 部作品</p>
      <p>未找到相关漫画</p></body></html>` };
  }
  if (u.pathname === "/comic/100.html") {
    return { body: detailPage("100", "100") };
  }
  if (u.pathname === "/comic/jia.html") {
    return { body: detailPage("jia", "100") };
  }
  if (u.pathname.startsWith("/comic/")) {
    return { status: 404,
      body: "<html><body><p>当前内容不存在</p></body></html>" };
  }
  if (u.pathname === "/chapter/100-1009.html") {
    return { body: mockLoggedIn ? chapterPage : payChapterPage };
  }
  if (u.pathname.startsWith("/chapter/")) return { body: chapterPage };
  if (u.pathname === "/sort" || u.pathname === "/search"
      || u.pathname === "/new") {
    return { body: catalogPage(
      [bookCard(100, "甲漫画"), bookCard("jia", "甲漫画别册"), adCard]) };
  }
  return { status: 404, body: "<html>not found</html>" };
}

async function runMock() {
  resetState();
  mockLoggedIn = false;
  mockHandler = baseMock;
  const src = loadSource();
  check("元信息（key 沿用上游 wmanhua）",
    src.key === "wmanhua" && src.version === "1.0.0"
    && src.name === "W漫画" && !src.isAdult);
  check("设置默认（domain=www.wmanhua.com，邮箱密码齐全）",
    src.settings.domain.default === "www.wmanhua.com"
    && !!src.settings.account && !!src.settings.password);
  check("链接识别（数字与 slug）",
    src.comic.link.linkToId(
      "https://www.wmanhua.com/comic/839.html") === "839"
    && src.comic.link.linkToId(
      "https://www.wmanhua.com/comic/doupocangqiong.html")
      === "doupocangqiong");

  const explore = await src.explore[0].load();
  check("发现三分区无今日推荐",
    Object.keys(explore).join() === "热门漫画,本周排行,最近更新"
    && explore["热门漫画"][0].id === "100"
    && explore["本周排行"].length === 2
    && explore["最近更新"][0].subTitle === "第9话"
    && !JSON.stringify(explore).includes("推荐漫画"));

  const cat = await src.categoryComics.load(
    "热血", "tag=27", ["status=1", "order=asc"], 1);
  check("标签分类（tag+status+order 参数、分页 408、广告卡过滤）",
    cat.comics.length === 2 && cat.maxPage === 408
    && cat.comics[1].id === "jia"
    && requestLog.some((u) => u.includes(
      "/sort?tag=27&status=1&order=asc&page=1")));
  await src.categoryComics.load("日本漫画", "category=1", ["x", "order=desc"], 2);
  await src.categoryComics.load("已完结", "status=2", ["x", "order=desc"], 1);
  const fresh = await src.categoryComics.load("最近更新", "new", [], 1);
  check("分类/状态/最近更新参数",
    requestLog.some((u) => u.includes("category=1&order=desc&page=2"))
    && requestLog.some((u) => u.includes("status=2&order=desc"))
    && !requestLog.some((u) => u.includes("status=2&status"))
    && fresh.comics.length === 2
    && requestLog.some((u) => u.includes("/new?page=1")));
  const rank = await src.categoryComics.ranking.load("new", 1);
  const fav = await src.categoryComics.ranking.load("fav", 1);
  check("新作榜/收藏榜排行面板",
    rank.comics.length === 1 && rank.comics[0].id === "102"
    && fav.comics.length === 1 && fav.comics[0].id === "103");
  const search = await src.search.load("甲漫画", [], 1);
  const empty = await src.search.load("zzz不存在", [], 1);
  check("搜索与空结果",
    search.comics.length === 2
    && requestLog.some((u) => u.includes("/search?query="))
    && empty.comics.length === 0 && empty.maxPage === 1);

  const info = await src.comic.loadInfo("100");
  check("详情（全量目录正序、纯数字章节 key）",
    info.title === "甲漫画" && info.tags["作者"][0] === "作者甲"
    && info.tags["标签"].join() === "热血,玄幻"
    && info.tags["状态"][0] === "连载中"
    && [...info.chapters.keys()].join() === "1001,1002,1003"
    && info.subId === "100");
  const info2 = await src.comic.loadInfo("100");
  check("详情 5 分钟缓存", info2 === info);

  // slug 作品：详情 subId 为数字 contentId，阅读走数字章节 URL
  const slugInfo = await src.comic.loadInfo("jia");
  const slugEp = await src.comic.loadEp("jia", "1001");
  check("slug 作品详情与阅读（数字 contentId 映射）",
    slugInfo.subId === "100" && slugEp.images.length === 3
    && requestLog.some((u) => u.includes("/chapter/100-1001.html"))
    && !requestLog.some((u) => u.includes("/chapter/jia-")));

  const ep = await src.comic.loadEp("100", "1001");
  check("正文图片（totalPages+imgBaseUrl 拼接）",
    ep.images.length === 3
    && ep.images[0].endsWith("/uuid-1/1.webp")
    && ep.images[2].endsWith("/uuid-1/3.webp"),
    ep.images.join(" "));
  const img = await src.comic.onImageLoad(ep.images[0], "100", "1001");
  check("onImageLoad 章节页 Referer + 桌面 UA",
    img.headers.Referer.includes("/chapter/100-1001.html")
    && img.headers["User-Agent"].includes("Windows"));

  // 图床竞速：image4 慢 image1 快，选 image1 并记住改写封面
  resetState();
  mockLoggedIn = false;
  const src2 = loadSource();
  mockHandler = (url, headers, method, data) => {
    if (url.includes("image4.wmanhua.com")) {
      return { ...baseMock(url, headers, method, data), delay: 300 };
    }
    if (url.includes("image1.wmanhua.com")) {
      return { ...baseMock(url, headers, method, data), delay: 10 };
    }
    return baseMock(url, headers, method, data);
  };
  const ep2 = await src2.comic.loadEp("100", "1001");
  const thumb2 = await src2.comic.onThumbnailLoad(cover(100));
  check("图床大 Range 竞速选快并记住改写",
    ep2.images.every((u) => u.includes("image1.wmanhua.com"))
    && src2.rememberedImageHost() === "image1.wmanhua.com"
    && thumb2.url.includes("image1.wmanhua.com"));

  // 图片 403 换请求头组合（章节 Referer 组合被拦）
  resetState();
  const src3 = loadSource();
  mockHandler = (url, headers, method, data) => {
    if (url.includes("/mh/")
        && String(headers.Referer || "").includes("/chapter/")) {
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
    if (url.includes("/mh/")) {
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
  const cat4 = await src4.categoryComics.load("热血", "tag=27", [], 1);
  check("镜像域名故障自动切换并记住",
    cat4.comics.length === 2
    && src4.activeHost === "www.wmanhua.com");

  // 连接提前关闭自动重试同域名
  resetState();
  let flaky = 0;
  const srcFlaky = loadSource();
  mockHandler = (url, headers, method, data) => {
    if (url.includes("/sort") && flaky++ === 0) {
      return { throw: "socket closed" };
    }
    return baseMock(url, headers, method, data);
  };
  const catFlaky = await srcFlaky.categoryComics.load(
    "热血", "tag=27", [], 1);
  check("连接提前关闭自动重试成功", catFlaky.comics.length === 2);

  // 404 业务拒绝不换域名、带服务器提示
  resetState();
  const src5 = loadSource();
  mockHandler = baseMock;
  let err404 = "";
  try { await src5.comic.loadInfo("999"); } catch (e) { err404 = String(e); }
  check("404 中文报错带服务器提示不空转",
    err404.includes("不存在") && err404.includes("当前内容不存在")
    && requestLog.length === 1);

  // 付费/需登录章节：游客中文报错；填账号自动登录重试
  resetState();
  mockLoggedIn = false;
  const src6 = loadSource();
  mockHandler = baseMock;
  let payErr = "";
  try { await src6.comic.loadEp("100", "1009"); } catch (e) { payErr = String(e); }
  check("需登录章节游客中文报错不误报网络",
    payErr.includes("登录") && payErr.includes("会员专享")
    && !payErr.includes("VPN"));
  storedSettings.account = "good@example.com";
  storedSettings.password = "secret123";
  storedSettings.domain = "mirror.example.com";
  mockHandler = (url, headers, method, data) => {
    if (url.includes("mirror.example.com")) {
      return baseMock(url.replace("mirror.example.com",
        "www.wmanhua.com"), headers, method, data);
    }
    return baseMock(url, headers, method, data);
  };
  const ep6 = await src6.comic.loadEp("100", "1009");
  const loginPosts = headerLog.filter(
    (h) => h.method === "POST" && String(h.data).includes("secret123"));
  check("填账号自动登录重试读付费章、密码只发官方 HTTPS",
    ep6.images.length === 3 && loginPosts.length === 1
    && loginPosts[0].url === "https://www.wmanhua.com/login");
  src6.logout();
  mockLoggedIn = false;
  let payErr2 = "";
  try { await src6.comic.loadEp("100", "1009"); } catch (e) { payErr2 = String(e); }
  check("退出后不自动登录",
    payErr2.includes("登录")
    && headerLog.filter((h) => h.method === "POST"
      && h.url.endsWith("/login")).length === 1);

  // 错误账号登录：服务器要求验证码时中文报错带提示
  resetState();
  mockLoggedIn = false;
  const src7 = loadSource();
  mockHandler = baseMock;
  let loginErr = "";
  try {
    await src7.login("bad@example.com", "wrong123");
  } catch (e) { loginErr = String(e); }
  check("错误账号登录中文报错（验证码不绕过）",
    loginErr.includes("登录失败") && loginErr.includes("服务器提示")
    && loginErr.includes("验证码"));

  // 登录网络失败自动重试
  resetState();
  mockLoggedIn = false;
  let loginAttempts = 0;
  const src8 = loadSource();
  mockHandler = (url, headers, method, data) => {
    if (method === "POST" && url.endsWith("/login")) {
      loginAttempts++;
      if (loginAttempts === 1) return { throw: "socket closed" };
    }
    return baseMock(url, headers, method, data);
  };
  await src8.login("good@example.com", "secret123");
  check("登录网络失败自动重试成功", loginAttempts === 2);
}

/* ---------- 真实站点 ---------- */

async function runReal() {
  const src = loadSource();
  check("元信息", src.key === "wmanhua" && src.version === "1.0.0");
  const explore = await src.explore[0].load();
  for (const [k, v] of Object.entries(explore)) {
    check(`发现「${k}」`, v.length > 0,
      `${v.length} 本，首本 ${v[0]?.title} id=${v[0]?.id}`);
  }
  check("发现无推荐分区",
    !Object.keys(explore).some((k) => k.includes("推荐")));
  const cat = await src.categoryComics.load(
    "日本漫画", "category=1", ["x", "order=desc"], 1);
  check("分类日本漫画", cat.comics.length > 0,
    `${cat.comics.length} 本 maxPage=${cat.maxPage}`);
  const tag = await src.categoryComics.load(
    "热血", "tag=27", ["status=1", "order=desc"], 1);
  check("标签热血+连载中", tag.comics.length > 0,
    `${tag.comics.length} 本 maxPage=${tag.maxPage}`);
  const fresh = await src.categoryComics.load("最近更新", "new", [], 1);
  check("最近更新", fresh.comics.length > 0,
    `${fresh.comics.length} 本 maxPage=${fresh.maxPage}，首本 ${fresh.comics[0]?.title}`);
  for (const [name, panel] of [["人气榜", "hot"],
      ["新作榜", "new"], ["收藏榜", "fav"]]) {
    const rank = await src.categoryComics.ranking.load(panel, 1);
    check(`排行${name}`, rank.comics.length > 0,
      `${rank.comics.length} 本，首本 ${rank.comics[0]?.title}`);
  }
  const search = await src.search.load("斗破苍穹", [], 1);
  check("搜索斗破苍穹", search.comics.length > 0,
    `${search.comics.length} 本，首本 ${search.comics[0]?.title} id=${search.comics[0]?.id}`);

  const first = explore["最近更新"][0];
  const info = await src.comic.loadInfo(first.id);
  const epIds = [...info.chapters.keys()];
  check("详情", !!info.title && epIds.length > 0,
    `${info.title}，${epIds.length} 章，首章 ${info.chapters.get(epIds[0])}，末章 ${info.chapters.get(epIds[epIds.length - 1])}`);
  const ep = await src.comic.loadEp(info.subId, epIds[0]);
  check("正文图片（首章）", ep.images.length > 0,
    `${ep.images.length} 页，图床 ${new URL(ep.images[0]).hostname}`);
  const latest = await src.comic.loadEp(
    info.subId, epIds[epIds.length - 1]);
  check("正文图片（最新章游客可读）", latest.images.length > 0,
    `${latest.images.length} 页`);
  const imgHeaders = (await src.comic.onImageLoad(
    ep.images[0], info.subId, epIds[0])).headers;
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

  // slug 作品全链路（上游阅读 404 的修复点）
  const slug = search.comics.find((c) => !/^\d+$/.test(c.id));
  if (slug) {
    const slugInfo = await src.comic.loadInfo(slug.id);
    const slugEpIds = [...slugInfo.chapters.keys()];
    const slugEp = await src.comic.loadEp(slug.id, slugEpIds[0]);
    check("slug 作品详情与阅读", slugEp.images.length > 0,
      `${slug.title} id=${slug.id} subId=${slugInfo.subId}，${slugEpIds.length} 章，首章 ${slugEp.images.length} 页`);
  } else {
    check("slug 作品样本", false, "搜索结果无 slug 作品");
  }

  let loginErr = "";
  try {
    await src.login("nonexistent_test_000@example.com", "wrongpass123");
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
