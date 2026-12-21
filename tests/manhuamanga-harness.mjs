// 漫畫manga源本地测试 harness：模拟漫读宿主注入的全局 API，
// 加载 ../manhuamanga.js 并跑完整链路。
//
//   node tests/manhuamanga-harness.mjs          真实站点实测
//   node tests/manhuamanga-harness.mjs --mock   离线 mock 测试
//
// 宿主 HtmlDocument 在真机里是 DOMParser；Node 没有，这里用一个
// 最小 HTML 解析器 + 选择器引擎模拟（与 rumanhua-harness 同款）。
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const here = dirname(fileURLToPath(import.meta.url));
const code = readFileSync(join(here, "..", "manhuamanga.js"), "utf8");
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
  const res = await fetch(url, { method, headers, body: data });
  return { status: res.status, headers: Object.fromEntries(res.headers), body: await res.text() };
}
const Network = {
  get: (url, headers) => send("GET", url, headers),
  post: (url, headers, data) => send("POST", url, headers, data),
  setCookies(url, cookies) {
    cookieJar[new URL(url).hostname] = cookies.map((c) => ({ ...c }));
  },
  getCookies(url) {
    return (cookieJar[new URL(url).hostname] ?? []).map((c) => new Cookie(c));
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

/* ---------- mock 页面 ---------- */

const card = (slug, title) => `
  <div class="comic-item">
    <a href="/comic_${slug}.html" class="comic-cover">
      <img src="https://comic.5um.net/comic/cover/${slug}.webp" alt="${title}" />
      <span class="update-badge">连载中</span>
    </a>
    <h3><a href="/comic_${slug}.html" title="${title}">${title}</a></h3>
    <p class="comic-author">作者甲</p>
  </div>`;
const listingPage = `
<html><head><title>分类 - 漫画manga</title></head><body>
<div class="comic-list">
${card("yirenzhixia", "一人之下")}
${card("dafengdagengren", "大奉打更人")}
<div class="comic-item"><a href="https://ads.example.com/x">
  <img src="https://ads.example.com/banner.jpg" alt="广告" /></a>
  <h3><a href="https://ads.example.com/x" title="广告">广告</a></h3></div>
</div>
<div class="pagination">
  <a class="prev" href="/category/order/hits">上一页</a>
  <a class="on" href="/category/order/hits">1</a>
  <a href="/category/order/hits/page/2">2</a>
  <a href="/category/order/hits/page/4608">4608</a>
  <a class="next" href="/category/order/hits/page/2">下一页</a>
</div>
</body></html>`;
const topPage = `
<html><body>
<div class="rank-top-item"><div class="xuhao">1</div>
  <a href="/comic_yirenzhixia.html" class="comic-cover">
  <img src="https://comic.5um.net/comic/cover/yirenzhixia.webp" alt="一人之下"></a>
  <div class="info"><h3><a href="/comic_yirenzhixia.html" title="一人之下">一人之下</a></h3></div>
</div>
<div class="comic-list">${card("yirenzhixia", "一人之下")}${card("doupocangkong", "斗破苍穹")}</div>
</body></html>`;
const detailPage = `
<html><body>
<div class="comic-cover-large">
  <img src="https://comic.5um.net/comic/cover/yirenzhixia.webp" alt="封面" />
</div>
<div class="comic-main-info">
  <h1>《一人之下》</h1>
  <div class="stat-item"><span>评分：9.9</span></div>
  <div class="stat-item"><span>人气：204689</span></div>
  <div class="stat-item"><span>作者：米橙子</span></div>
  <div class="comic-tags">
    <span class="tag">热血 玄幻 搞笑</span>
    <span class="tag">连载</span>
  </div>
</div>
<div class="comic-description"><p>大学生张楚岚清明回乡。</p></div>
<div id="chapter-list">
  <div class="chapter-item"><a href="/chapter_13871_4992.html">第1话 姐姐1</a></div>
  <div class="chapter-item"><a href="/chapter_13871_4993.html">第2话 姐姐2</a></div>
  <div class="chapter-item"><a href="https://ads.example.com/">广告</a></div>
</div>
</body></html>`;
const chapterPage = `
<html><body><div class="reader-container">
<img class="comic-image lazyload" src="https://manhua.5um.net/colatj/yirenzhixia/1/a.webp"
  data-src="https://manhua.5um.net/colatj/yirenzhixia/1/a.webp" />
<img class="comic-image lazyload" src="https://manhua.5um.net/colatj/yirenzhixia/1/b.webp"
  data-src="https://manhua.5um.net/colatj/yirenzhixia/1/b.webp" />
<img src="https://ads.example.com/banner.jpg" />
</div></body></html>`;

function baseMock(url, headers, method, data) {
  if (url.includes("5um.net")) {
    if (!headers.Referer) {
      return { status: 200, body: "<html>blocked</html>",
        headers: { "content-type": "text/html" } };
    }
    return { status: 206, body: "x".repeat(262144),
      headers: { "content-type": "image/webp",
        "content-length": "262144",
        "content-range": "bytes 0-262143/48014" } };
  }
  const u = new URL(url);
  if (u.pathname === "/custom/top") return { body: topPage };
  if (u.pathname.startsWith("/custom/")) return { body: listingPage };
  if (u.pathname.startsWith("/category/")) return { body: listingPage };
  if (u.pathname.startsWith("/search/")) {
    if (u.pathname.includes("captcha")) {
      return { body: '<html><body><div id="code-div"></div></body></html>' };
    }
    if (u.pathname.includes("frequent")) {
      return { status: 429, body: "搜索过于频繁" };
    }
    return { body: listingPage };
  }
  if (u.pathname === "/comic_yirenzhixia.html") return { body: detailPage };
  if (u.pathname === "/comic_notexist.html") return { status: 404, body: "not found" };
  if (u.pathname.startsWith("/chapter_")) return { body: chapterPage };
  return { status: 404, body: "not found" };
}

async function mockTests() {
  resetState();
  mockHandler = baseMock;
  const src = loadSource();
  check("key manhuamanga", src.key === "manhuamanga");
  check("成人声明", src.isAdult === true);

  const explore = await src.explore[0].load();
  const titles = Object.keys(explore);
  check("发现分区", JSON.stringify(titles)
    === JSON.stringify(["总人气排行", "最近更新", "最新上架", "已完结"]),
    titles.join("/"));
  check("发现无推荐", !titles.some((t) => t.includes("推荐")));
  check("排行去重", explore["总人气排行"].length === 2,
    String(explore["总人气排行"].length));
  check("广告卡过滤",
    !explore["最近更新"].some((c) => c.title === "广告"));

  const cat = await src.categoryComics.load("热血", "tags:6",
    ["hits", "2"], 1);
  check("题材分类", cat.comics.length === 2 && cat.maxPage === 4608);
  check("组合分类路径", requestLog.some(
    (x) => x.includes("/category/finish/2/order/hits/tags/6/page/1")));
  const rank = await src.categoryComics.ranking.load("top", 1);
  check("排行", rank.comics.length === 2);
  const search = await src.search.load("一人之下", [], 1);
  check("搜索", search.comics.length === 2);

  // 搜索验证码/限流中文报错
  let err = "";
  try { await src.search.load("captcha", [], 1); } catch (e) { err = String(e.message || e); }
  check("搜索验证码中文提示", err.includes("验证码"), err);
  err = "";
  try { await src.search.load("frequent", [], 1); } catch (e) { err = String(e.message || e); }
  check("搜索限流中文提示", err.includes("429"), err);

  // 详情与章节
  const info = await src.comic.loadInfo("yirenzhixia");
  check("详情标题去书名号", info.title === "一人之下");
  check("详情作者/状态", info.subTitle === "米橙子"
    && info.tags["状态"][0] === "连载");
  check("章节升序+广告过滤",
    JSON.stringify([...info.chapters.keys()])
      === JSON.stringify(["chapter_13871_4992.html",
        "chapter_13871_4993.html"]));
  const before = requestLog.filter(
    (x) => x.includes("comic_yirenzhixia")).length;
  await src.comic.loadInfo("yirenzhixia");
  check("详情 5 分钟缓存", requestLog.filter(
    (x) => x.includes("comic_yirenzhixia")).length === before);

  // 正文图片+防盗链头
  const ep = await src.comic.loadEp(
    "yirenzhixia", "chapter_13871_4992.html");
  check("正文图片", ep.images.length === 2, ep.images[0]);
  const cfg = await src.comic.onImageLoad(
    ep.images[0], "yirenzhixia", "chapter_13871_4992.html");
  check("正文图带 Referer", !!cfg.headers.Referer);
  const thumb = await src.comic.onThumbnailLoad(info.cover);
  check("封面带 Referer", !!thumb.headers.Referer);

  // 不存在中文报错
  err = "";
  try { await src.comic.loadInfo("notexist"); } catch (e) { err = String(e.message || e); }
  check("不存在中文报错", err.includes("不存在"), err);

  // 域名失败自动切换：www 拦截页 -> apex 成功
  resetState();
  mockHandler = (url, headers, method, data) => {
    if (url.startsWith("https://www.mh03.com")
        && !url.includes("5um.net")) {
      return { status: 403, body: "blocked" };
    }
    return baseMock(url, headers, method, data);
  };
  const src2 = loadSource();
  const r = await src2.categoryComics.load("热血", "tags:6", [], 1);
  check("域名失败自动切换", r.comics.length === 2);
  check("成功域名记住",
    storedData._last_good_base === "https://mh03.com",
    storedData._last_good_base);

  // 图床无 Referer 拦截 -> 组合带 Referer 成功；
  // 首图床 403 时竞速换图床
  resetState();
  mockHandler = (url, headers, method, data) => {
    if (url.includes("manhua.5um.net")) {
      return { status: 403, body: "forbidden" };
    }
    return baseMock(url, headers, method, data);
  };
  const src3 = loadSource();
  const ep3 = await src3.comic.loadEp(
    "yirenzhixia", "chapter_13871_4992.html");
  check("图床竞速避开 403", ep3.images.length === 2
    && ep3.images[0].includes("comic.5um.net"), ep3.images[0]);

  // 全部域名失败中文报错
  resetState();
  mockHandler = () => ({ throw: "connect ECONNREFUSED" });
  const src4 = loadSource();
  err = "";
  try { await src4.categoryComics.load("热血", "tags:6", [], 1); } catch (e) { err = String(e.message || e); }
  check("全失败中文报错", err.includes("加载失败"), err);

  check("linkToId 详情",
    src.comic.link.linkToId("https://www.mh03.com/comic_yirenzhixia.html")
      === "yirenzhixia");
}

async function realTests() {
  const src = loadSource();
  const explore = await src.explore[0].load();
  for (const [title, comics] of Object.entries(explore)) {
    console.log(`发现 ${title}: ${comics.length} 本, 首本《${comics[0]?.title}》`);
    check(`发现 ${title} 有内容`, comics.length > 0);
  }
  const first = explore["总人气排行"][0];
  const cat = await src.categoryComics.load("热血", "tags:6",
    ["hits", ""], 1);
  console.log(`分类 热血: ${cat.comics.length} 本, maxPage ${cat.maxPage}`);
  check("分类有内容", cat.comics.length > 0);
  const rank = await src.categoryComics.ranking.load("hits", 1);
  check("排行有内容", rank.comics.length > 0);
  const search = await src.search.load(first.title, [], 1);
  console.log(`搜索「${first.title}」: ${search.comics.length} 本`);
  check("搜索有结果", search.comics.length > 0);

  const info = await src.comic.loadInfo(first.id);
  console.log(`详情《${info.title}》章节 ${info.chapters.size}, 作者 ${info.subTitle}`);
  check("详情有章节", info.chapters.size > 0);

  const thumb = await src.comic.onThumbnailLoad(info.cover);
  const coverRes = await fetch(thumb.url, {
    headers: { ...thumb.headers, Range: "bytes=0-262143" },
  });
  const coverBuf = Buffer.from(await coverRes.arrayBuffer());
  console.log(`封面 ${thumb.url} HTTP ${coverRes.status} ${coverBuf.length} bytes ${coverRes.headers.get("content-type")}`);
  check("封面可加载", (coverRes.status === 200 || coverRes.status === 206)
    && (coverBuf.subarray(0, 4).toString() === "RIFF"
      || (coverBuf[0] === 0xff && coverBuf[1] === 0xd8)
      || coverBuf[0] === 0x89));

  const firstEp = [...info.chapters.keys()][0];
  const ep = await src.comic.loadEp(first.id, firstEp);
  console.log(`正文 ${ep.images.length} 图, 首图 ${ep.images[0]}`);
  check("正文有图片", ep.images.length > 0);
  const cfg = await src.comic.onImageLoad(ep.images[0], first.id, firstEp);
  const imgRes = await fetch(cfg.url, {
    headers: { ...cfg.headers, Range: "bytes=0-262143" },
  });
  const imgBuf = Buffer.from(await imgRes.arrayBuffer());
  console.log(`首图 HTTP ${imgRes.status} ${imgBuf.length} bytes ${imgRes.headers.get("content-type")}`);
  check("正文图可加载", (imgRes.status === 200 || imgRes.status === 206)
    && (imgBuf.subarray(0, 4).toString() === "RIFF"
      || (imgBuf[0] === 0xff && imgBuf[1] === 0xd8)
      || imgBuf[0] === 0x89));
  console.log("胜出图床:", storedData._last_good_page_host,
    "组合:", storedData._last_good_image_combo);
}

try {
  if (mockMode) await mockTests();
  else await realTests();
} catch (e) {
  console.error("✗ harness 异常:", e);
  failures++;
}
console.log(failures ? `\n${failures} 项失败` : "\n全部通过");
process.exit(failures ? 1 : 0);
