// 包子漫画源本地测试 harness：模拟漫读宿主（src/sources/venera.ts）
// 注入的全局 API，加载 ../baozi.js 并跑完整链路。
//
//   node tests/baozi-harness.mjs          真实站点实测（发现→分类→
//                                          排行→搜索→详情→首章图片）
//   node tests/baozi-harness.mjs --mock   离线 mock 测试（域名自动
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
const code = readFileSync(join(here, "..", "baozi.js"), "utf8");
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

const card = (id, title) => `<div class="comics-card pure-u-1-3">
  <a href="/comic/${id}" class="comics-card__poster">
  <amp-img src="https://static-tw.baozimh.com/cover/${id}.jpg?w=285&amp;h=375&amp;q=100"></amp-img>
  <div class="tabs"><span class="tab">热血</span></div>
  <div class="comics-card__title"><h3>${title}</h3></div>
  <small class="tags">更新至 第10话</small></a></div>`;
const adCard = `<div class="comics-card"><a href="https://ads.example.com/x">
  <amp-img src="https://ads.example.com/a.jpg"></amp-img>
  <h3>广告推广</h3><small>广告</small></a></div>`;
const section = (title, cards) => `<div class="index-recommend-items">
  <h2 class="catalog-title">${title}</h2>${cards.join("")}</div>`;
const homePage = `<html><head><title>包子漫画</title></head><body>
  ${section("热门漫画", [card("hot-one", "热门甲"), card("hot-two", "热门乙"), adCard])}
  ${section("推荐国漫", [card("rec-one", "推荐甲")])}
  ${section("热血漫画", [card("rexie-one", "热血甲")])}
  ${section("最新上架", [card("new-one", "新上架甲")])}
  ${section("最近更新", [card("upd-one", "更新甲"), card("upd-two", "更新乙")])}
  </body></html>`;
const listNewPage = `<html><head><title>最新上架 - 包子漫画</title></head><body>
  ${card("new-one", "新上架甲")}${card("new-two", "新上架乙")}</body></html>`;
const searchPage = `<html><head><title>搜索 - 包子漫画</title></head><body>
  <form class="search-form"></form>${card("yirenzhixia-dongmantang", "一人之下")}
  </body></html>`;
const searchEmptyPage = `<html><head><title>搜索 - 包子漫画</title></head>
  <body><form class="search-form"></form><p>没有找到相关漫画</p></body></html>`;
const chapterLink = (id, s, c, title) =>
  `<div class="comics-chapters"><a href="/user/page_direct?comic_id=${id}&amp;section_slot=${s}&amp;chapter_slot=${c}" class="comics-chapters__item"><div><span>${title}</span></div></a></div>`;
const detailPage = (id) => `<html><head><title>一人之下 - 包子漫画</title></head><body>
  <div class="l-content"><amp-img src="https://static-tw.baozimh.com/cover/${id}.jpg?w=285&amp;h=375&amp;q=100"></amp-img></div>
  <h1 class="comics-detail__title"> 一人之下 </h1>
  <p class="comics-detail__author">动漫堂</p>
  <div class="tag-list"><span>连载中</span><span>国漫</span><span>热血</span></div>
  <p class="comics-detail__desc">简介文字</p>
  <div class="supporting-text"><div><span><em>(2026年12月20日)</em></span></div></div>
  <div id="chapter-items">${chapterLink(id, 0, 0, "1.姐姐1")}${chapterLink(id, 0, 1, "2.姐姐2")}</div>
  <div id="chapters_other_list" hidden>${chapterLink(id, 0, 2, "3.丧尸")}${chapterLink(id, 1, 0, "番外1")}</div>
  </body></html>`;
const chapterPage = (imgs, next) => `<html><head><title>1.姐姐1 (1/2) - 一人之下</title></head>
  <body><ul class="comic-contain">${imgs.map((u) =>
    `<amp-img data-src="${u}" src="${u}" class="comic-contain__item"></amp-img>`).join("")}</ul>
  ${next ? `<a href="${next}">下一页</a>` : ""}</body></html>`;
const img = (n) => `https://s1.bzcdn.net/scomic/yirenzhixia-dongmantang/0/0-a1k5/${n}.jpg`;
const catApi = JSON.stringify({
  next: "https://cn.webmota.com/api/bzmhq/amp_comic_list?page=2",
  items: [
    { comic_id: "cat-one", name: "分类甲", author: "作者甲", topic_img: "cat-one.jpg", type_names: ["恋爱"] },
    { comic_id: "cat-two", name: "分类乙", author: "作者乙", topic_img: "cat-two.jpg", type_names: ["古风"] },
  ],
});
const probeOk = {
  status: 206, body: "x".repeat(1024),
  headers: {
    "content-type": "image/webp",
    "content-length": "262144",
    "content-range": "bytes 0-262143/524288",
  },
};

function baseMock(url, headers, method) {
  const u = new URL(url);
  if (u.pathname.includes("/scomic/")) return probeOk;
  if (u.pathname.includes("/cover/")) return probeOk;
  if (method === "POST" && u.pathname === "/api/bui/signin") {
    return { body: JSON.stringify({ code: "OK", result: true, data: "tok123" }) };
  }
  if (u.pathname === "/api/bzmhq/amp_comic_list") return { body: catApi };
  if (u.pathname === "/") return { body: homePage };
  if (u.pathname === "/list/new") return { body: listNewPage };
  if (u.pathname === "/search") {
    return { body: u.searchParams.get("q")?.includes("不存在") ? searchEmptyPage : searchPage };
  }
  if (u.pathname === "/comic/chapter/yirenzhixia-dongmantang/0_0_2.html") {
    return { body: chapterPage([img(3)], null) };
  }
  if (u.pathname.startsWith("/comic/")) {
    return { body: detailPage(u.pathname.split("/").pop()) };
  }
  if (u.pathname === "/user/page_direct") {
    return { body: chapterPage([img(1), img(2)],
      "https://cn.twbzmg.com/comic/chapter/yirenzhixia-dongmantang/0_0_2.html") };
  }
  return { status: 404, body: "<html><title>404</title></html>" };
}

/* ---------- mock 测试 ---------- */

async function mockTests() {
  resetState();
  mockHandler = baseMock;
  const src = loadSource();
  check("key/version", src.key === "baozi" && src.version === "1.0.1");

  const explore = await src.explore[0].load(null);
  const titles = Object.keys(explore);
  check("发现无推荐分区", !titles.some((t) => t.includes("推荐")), titles.join("/"));
  check("发现热门2本(广告过滤)", explore["热门漫画"]?.length === 2);
  check("发现最近更新", explore["最近更新"]?.length === 2);

  const cat = await src.categoryComics.load("恋爱", "type:lianai", ["kr", "serial"], 1);
  check("分类API", cat.comics.length === 2 && cat.maxPage === 2
    && cat.comics[0].cover.includes("as.baozimh.com/cover/cat-one.jpg"));
  check("发现封面改写正文图床+尺寸参数保留",
    explore["热门漫画"][0].cover
      === "https://as.baozimh.com/cover/hot-one.jpg?w=285&h=375&q=100",
    explore["热门漫画"][0].cover);
  check("分类参数透传", requestLog.some((u) =>
    u.includes("type=lianai&region=kr&state=serial")));
  const region = await src.categoryComics.load("韩国", "region:kr", ["all", "all"], 1);
  check("地区分类", region.comics.length === 2
    && requestLog.some((u) => u.includes("type=all&region=kr")));
  const rank = await src.categoryComics.ranking.load("new", 1);
  check("排行最新上架", rank.comics.length === 2);
  const rankHot = await src.categoryComics.ranking.load("hot", 1);
  check("排行热门", rankHot.comics.length === 2);

  const search = await src.search.load("一人之下", [], 1);
  check("搜索", search.comics.length === 1
    && search.comics[0].id === "yirenzhixia-dongmantang");
  const empty = await src.search.load("不存在的漫画", [], 1);
  check("搜索无结果空列表", empty.comics.length === 0);

  const before = requestLog.length;
  const info = await src.comic.loadInfo("yirenzhixia-dongmantang");
  check("详情", info.title === "一人之下" && info.chapters.size === 4
    && info.chapters.get("0") === "1.姐姐1"
    && info.chapters.get("1_0") === "番外1"
    && info.tags["作者"][0] === "动漫堂");
  await src.comic.loadInfo("yirenzhixia-dongmantang");
  check("详情5分钟缓存", requestLog.length === before + 1);

  const ep = await src.comic.loadEp("yirenzhixia-dongmantang", "0");
  check("阅读分页拉全3图", ep.images.length === 3, ep.images.join(","));
  check("图片改写图床+w640", ep.images.every((u) =>
    u.includes("/w640/scomic/") && !u.includes("s1.bzcdn.net")));
  check("图床探测大Range", headerLog.some((h) =>
    h.headers?.Range === "bytes=0-262143"));

  check("详情封面改写正文图床",
    info.cover.startsWith("https://") && !info.cover.includes("static-tw")
    && info.cover.includes("/cover/yirenzhixia-dongmantang.jpg?w=285&h=375&q=100"),
    info.cover);
  const thumb = await src.comic.onThumbnailLoad("https://static-tw.baozimh.com/cover/x.jpg?w=285&h=375&q=100");
  const image = await src.comic.onImageLoad(ep.images[0]);
  check("防盗链头", !!thumb.headers.Referer && !!image.headers["User-Agent"]);
  check("旧static封面经onThumbnailLoad改写",
    !thumb.url.includes("static-tw") && thumb.url.includes("/cover/x.jpg?w=285&h=375&q=100"),
    thumb.url);

  // 封面图床竞速：static-tw 503、as 慢、s1 快 -> 选 s1 并记住；
  // 并发逐张调用共享一次探测（每图床只探一次）
  resetState();
  mockHandler = (url, headers, method) => {
    if (url.includes("/cover/")) {
      if (url.includes("static-tw")) return { status: 503, body: "x" };
      if (url.includes("as.baozimh.com")) return { ...probeOk, delay: 400 };
      return { ...probeOk, delay: url.includes("s1.bzcdn") ? 10 : 200 };
    }
    return baseMock(url, headers, method);
  };
  const srcCover = loadSource();
  const thumbs = await Promise.all([1, 2, 3].map((n) =>
    srcCover.comic.onThumbnailLoad(
      `https://static-tw.baozimh.com/cover/c${n}.jpg?w=285&h=375&q=100`)));
  check("封面竞速选快图床", thumbs.every((t) =>
    t.url.startsWith("https://s1.bzcdn.net/cover/"))
    && storedData._last_good_cover_cdn === "s1.bzcdn.net",
    thumbs[0].url);
  const coverProbes = requestLog.filter((u) => u.includes("/cover/"));
  check("封面探测共享一次", coverProbes.length === 7
    && new Set(coverProbes.map((u) => new URL(u).hostname)).size === 7,
    coverProbes.join(","));
  check("封面探测大Range", headerLog.some((h) =>
    h.url.includes("/cover/") && h.headers?.Range === "bytes=0-262143"));
  const probesBefore = requestLog.filter((u) => u.includes("/cover/")).length;
  await srcCover.comic.onThumbnailLoad("https://static-tw.baozimh.com/cover/c9.jpg");
  check("记住封面图床10分钟不重探",
    requestLog.filter((u) => u.includes("/cover/")).length === probesBefore);

  // 封面全图床失败退回原地址且不反复探测；非封面不探测
  resetState();
  mockHandler = (url, headers, method) => {
    if (url.includes("/cover/")) return { status: 503, body: "x" };
    return baseMock(url, headers, method);
  };
  const srcCoverFail = loadSource();
  const thumbFail = await srcCoverFail.comic.onThumbnailLoad(
    "https://static-tw.baozimh.com/cover/x.jpg?w=285&h=375&q=100");
  check("封面全失败退回原地址",
    thumbFail.url === "https://static-tw.baozimh.com/cover/x.jpg?w=285&h=375&q=100",
    thumbFail.url);
  const failProbes = requestLog.filter((u) => u.includes("/cover/")).length;
  await srcCoverFail.comic.onThumbnailLoad("https://static-tw.baozimh.com/cover/y.jpg");
  const thumbOther = await srcCoverFail.comic.onThumbnailLoad("https://example.com/a.jpg");
  check("封面失败缓存+非封面不探测",
    requestLog.filter((u) => u.includes("/cover/")).length === failProbes
    && thumbOther.url === "https://example.com/a.jpg");

  // 域名自动切换：webmota 403 验证页 -> kukuc 成功并记住
  resetState();
  mockHandler = (url, headers, method) => {
    if (url.includes("webmota.com")) return { status: 403, body: "blocked" };
    return baseMock(url, headers, method);
  };
  const src2 = loadSource();
  const ex2 = await src2.explore[0].load(null);
  check("域名403自动切换", Object.keys(ex2).length >= 4
    && storedData._last_good_domain === "kukuc.co");

  // 404 业务拒绝不空转域名
  resetState();
  mockHandler = () => ({ status: 404, body: "<html><title>404 - 包子漫画</title></html>" });
  const src3 = loadSource();
  let err3 = "";
  try { await src3.comic.loadInfo("not-exist-xyz"); } catch (e) { err3 = String(e); }
  check("404中文报错不空转", err3.includes("不存在") && requestLog.length === 1, err3);

  // 需登录章节业务拒绝
  resetState();
  mockHandler = (url, headers, method) => {
    if (url.includes("/user/page_direct")) {
      return { body: "<html><body><p>本章为VIP付费章节，请登录后购买</p></body></html>" };
    }
    return baseMock(url, headers, method);
  };
  const src4 = loadSource();
  let err4 = "";
  try { await src4.comic.loadEp("yirenzhixia-dongmantang", "0"); } catch (e) { err4 = String(e); }
  check("VIP章节中文报错", err4.includes("VIP") && err4.includes("登录"), err4);

  // 图床竞速：as 慢、s1 快 -> 选 s1 并记住
  resetState();
  mockHandler = (url, headers, method) => {
    if (url.includes("as.baozimh.com")) return { ...probeOk, delay: 400 };
    if (url.includes("/scomic/")) return { ...probeOk, delay: url.includes("s1.bzcdn") ? 10 : 200 };
    return baseMock(url, headers, method);
  };
  const src5 = loadSource();
  const ep5 = await src5.comic.loadEp("yirenzhixia-dongmantang", "0");
  check("图床竞速选快", ep5.images[0].includes("s1.bzcdn.net")
    && storedData._last_good_cdn === "s1.bzcdn.net", ep5.images[0]);

  // 手动选慢图床也自动换
  resetState();
  storedSettings.cdn_domains = "as.baozimh.com";
  mockHandler = (url, headers, method) => {
    if (url.includes("as.baozimh.com")) return { status: 503, body: "x" };
    return baseMock(url, headers, method);
  };
  const src6 = loadSource();
  const ep6 = await src6.comic.loadEp("yirenzhixia-dongmantang", "0");
  check("手动图床失败自动换", !ep6.images[0].includes("as.baozimh.com"));

  // 全部图床不可达中文报错带原因
  resetState();
  mockHandler = (url, headers, method) => {
    if (url.includes("/scomic/")) return { status: 503, body: "x" };
    return baseMock(url, headers, method);
  };
  const src7 = loadSource();
  let err7 = "";
  try { await src7.comic.loadEp("yirenzhixia-dongmantang", "0"); } catch (e) { err7 = String(e); }
  check("图床全失败报错", err7.includes("图床均不可用") && err7.includes("503"), err7.slice(0, 80));

  // 签名图片不改写不探测
  resetState();
  mockHandler = (url, headers, method) => {
    if (url.includes("/user/page_direct")) {
      return { body: chapterPage([img(1) + "?sign=abc"], null) };
    }
    return baseMock(url, headers, method);
  };
  const src8 = loadSource();
  const ep8 = await src8.comic.loadEp("yirenzhixia-dongmantang", "0");
  check("签名图不改写", ep8.images[0].endsWith("?sign=abc")
    && !requestLog.some((u) => u.includes("/w640/")));

  // 登录成功种 cookie 到各域名 + 错账号报错带服务器提示
  resetState();
  storedSettings.accountUsername = "user@example.com";
  storedSettings.accountPassword = "secret123";
  mockHandler = baseMock;
  const src9 = loadSource();
  await src9.login();
  check("登录成功种TSID", Object.keys(cookieJar).length >= 4
    && Object.values(cookieJar).every((l) => l[0].name === "TSID"));
  check("登录请求multipart", headerLog.some((h) =>
    h.method === "POST" && String(h.data).includes('name="username"')
    && String(h.data).includes("user@example.com")));
  resetState();
  storedSettings.accountUsername = "user@example.com";
  storedSettings.accountPassword = "wrong";
  mockHandler = (url, headers, method) => {
    if (method === "POST") return { body: JSON.stringify({ code: "ERR_MAIL", result: false }) };
    return baseMock(url, headers, method);
  };
  const src10 = loadSource();
  let err10 = "";
  try { await src10.login(); } catch (e) { err10 = String(e); }
  check("登录失败带服务器提示", err10.includes("ERR_MAIL"), err10);

  // 自动登录：填了账号无 cookie 时读章先登录；退出后不再自动
  resetState();
  storedSettings.accountUsername = "user@example.com";
  storedSettings.accountPassword = "secret123";
  mockHandler = baseMock;
  const src11 = loadSource();
  await src11.comic.loadEp("yirenzhixia-dongmantang", "0");
  check("读章自动登录", headerLog.some((h) => h.method === "POST"));
  src11.logout();
  headerLog.length = 0;
  const src12 = loadSource();
  await src12.comic.loadEp("yirenzhixia-dongmantang", "0");
  check("退出后不自动登录", !headerLog.some((h) => h.method === "POST"));

  // 旧设置兼容：简体选 baozimhcn 自动回 webmota；cdn 空=自动
  resetState();
  storedSettings.domains = "baozimhcn.com";
  storedSettings.cdn_domains = "";
  storedSettings.image_quality = "/w640";
  mockHandler = baseMock;
  const src13 = loadSource();
  check("旧设置兼容", src13.selectedDomain === "webmota.com"
    && src13.selectedCdn === "" && src13.imageQuality === "/w640");
}

/* ---------- 真实接口实测 ---------- */

async function realTests() {
  const src = loadSource();
  const explore = await src.explore[0].load(null);
  const titles = Object.keys(explore);
  console.log("发现分区:", titles.map((t) => `${t}:${explore[t].length}`).join(" / "));
  check("真实发现无推荐", titles.length >= 3 && !titles.some((t) => t.includes("推荐")));

  const cat = await src.categoryComics.load("恋爱", "type:lianai", ["all", "all"], 1);
  console.log("分类恋爱:", cat.comics.length, cat.comics[0]?.title);
  check("真实分类", cat.comics.length > 0);
  const region = await src.categoryComics.load("韩国", "region:kr", ["all", "all"], 1);
  console.log("地区韩国:", region.comics.length, region.comics[0]?.title);
  check("真实地区", region.comics.length > 0);
  const rank = await src.categoryComics.ranking.load("hot", 1);
  console.log("排行热门:", rank.comics.length, rank.comics[0]?.title);
  check("真实排行", rank.comics.length > 0);
  const rankNew = await src.categoryComics.ranking.load("new", 1);
  console.log("排行最新上架:", rankNew.comics.length, rankNew.comics[0]?.title);
  check("真实最新上架", rankNew.comics.length > 0);

  const search = await src.search.load("一人之下", [], 1);
  console.log("搜索一人之下:", search.comics.length, search.comics[0]?.id);
  check("真实搜索", search.comics.length > 0);
  const id = search.comics[0].id;
  const info = await src.comic.loadInfo(id);
  console.log("详情:", info.title, "章节", info.chapters.size,
    "首章", [...info.chapters.values()][0]);
  check("真实详情章节", info.chapters.size > 100);
  const firstEp = [...info.chapters.keys()][0];
  const ep = await src.comic.loadEp(id, firstEp);
  console.log("首章图片:", ep.images.length, ep.images[0]);
  check("真实首章图片", ep.images.length > 0);
  const imgRes = await fetch(ep.images[0], {
    headers: { "User-Agent": "Mozilla/5.0", Referer: "https://cn.webmota.com/", Range: "bytes=0-0" },
  });
  console.log("首图可达:", imgRes.status, imgRes.headers.get("content-type"));
  check("真实首图206", imgRes.status === 206 || imgRes.status === 200);
  const coverRes = await fetch(info.cover, {
    headers: { "User-Agent": "Mozilla/5.0", Referer: "https://cn.webmota.com/", Range: "bytes=0-0" },
  });
  console.log("封面可达:", info.cover, coverRes.status, coverRes.headers.get("content-type"));
  check("真实封面206", coverRes.status === 206 || coverRes.status === 200);
  check("真实封面不在static-tw", !info.cover.includes("static-tw"));

  // 发现页封面实际下载（整张）+ onThumbnailLoad 改写后下载
  const firstCover = Object.values(explore)[0][0].cover;
  const fcRes = await fetch(firstCover, {
    headers: { "User-Agent": "Mozilla/5.0", Referer: "https://cn.webmota.com/" },
  });
  const fcBytes = (await fcRes.arrayBuffer()).byteLength;
  console.log("发现页封面整张:", firstCover, fcRes.status,
    fcRes.headers.get("content-type"), fcBytes + "B");
  check("真实发现封面整张下载", fcRes.status === 200 && fcBytes > 1024);
  const thumbReal = await src.comic.onThumbnailLoad(
    firstCover.replace(/^https:\/\/[^/]+/, "https://static-tw.baozimh.com"));
  const thRes = await fetch(thumbReal.url, {
    headers: { "User-Agent": "Mozilla/5.0", Referer: "https://cn.webmota.com/", Range: "bytes=0-1023" },
  });
  console.log("onThumbnailLoad改写封面:", thumbReal.url, thRes.status,
    thRes.headers.get("content-type"));
  check("真实封面改写206", (thRes.status === 206 || thRes.status === 200)
    && !thumbReal.url.includes("static-tw"));

  // 封面同路径图床互通实测表
  const coverPath = new URL(firstCover).pathname + new URL(firstCover).search;
  for (const host of ["static-tw.baozimh.com", "as.baozimh.com",
    "s1.bzcdn.net", "s2.bzcdn.net", "s1.baozicdn.com",
    "s2.baozicdn.com", "as-rsa1-usla.baozicdn.com"]) {
    try {
      const r = await fetch(`https://${host}${coverPath}`, {
        headers: { "User-Agent": "Mozilla/5.0", Referer: "https://cn.webmota.com/", Range: "bytes=0-1023" },
        signal: AbortSignal.timeout(10000),
      });
      console.log(`封面互通 ${host}:`, r.status, r.headers.get("content-type"));
      if (host === "as.baozimh.com" || host === "s1.bzcdn.net") {
        check(`真实封面互通 ${host}`, r.status === 206 || r.status === 200);
      }
    } catch (e) {
      console.log(`封面互通 ${host}: 失败 ${e.message}`);
      if (host === "as.baozimh.com" || host === "s1.bzcdn.net") {
        check(`真实封面互通 ${host}`, false);
      }
    }
  }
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
