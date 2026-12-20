// H-Comic 源本地测试 harness：模拟漫读宿主（src/sources/venera.ts）
// 注入的全局 API，加载 ../hcomic.js 并跑完整链路。
//
//   node tests/hcomic-harness.mjs          真实站点实测（发现→分类→
//                                          排行→搜索→详情→首章图片）
//   node tests/hcomic-harness.mjs --mock   离线 mock 测试（域名/图床自动
//                                          切换、403 换头、
//                                          报错映射、内嵌数据解析）
//
// 宿主 HtmlDocument 在真机里是 DOMParser；Node 没有，这里用一个
// 最小 HTML 解析器 + 选择器引擎模拟（tag、.class、#id、[attr]、
// 后代与 > 子代组合）。
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const here = dirname(fileURLToPath(import.meta.url));
const code = readFileSync(join(here, "..", "hcomic.js"), "utf8");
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

/* ---------- mock 数据构造 ---------- */

// SvelteKit 内嵌 JS 字面量页面（裸键、字符串转义与真站一致）
function comicObj(id, title, extra = {}) {
  return {
    _id: "abc" + id, id: String(id),
    images: { cover: { w: 350, h: 490, t: "w" }, pages: [] },
    tags: [
      { id: 1, type: "artist", name: "artist" + id, name_zh: "作者" + id },
      { id: 2, type: "parody", name: "parody", name_zh: "原作甲" },
      { id: 3, type: "character", name: "char", name_zh: "角色乙" },
      { id: 4, type: "tag", name: "full color", name_zh: "全彩" },
      { id: 5, type: "language", name: "chinese" },
    ],
    title: { japanese: title + "日文", english: title + " EN",
      pretty: title, display: title },
    upload_date: 1797763876, num_pages: 3,
    media_id: "900" + id, comic_source: "nh",
    thumbnail: "https://h-comic.link/api/nh/900" + id,
    ...extra,
  };
}
function jsLiteral(v) {
  if (v === null) return "null";
  if (Array.isArray(v)) return "[" + v.map(jsLiteral).join(",") + "]";
  if (typeof v === "object") {
    return "{" + Object.entries(v)
      .map(([k, val]) => k + ":" + jsLiteral(val)).join(",") + "}";
  }
  if (typeof v === "string") return JSON.stringify(v);
  return String(v);
}
function pageHtml(data) {
  return "<html><head><title>H-Comic</title></head><body><script>"
    + "kit.start({data: [null,{\"type\":\"data\",\"data\":"
    + jsLiteral(data)
    + ",\"uses\":{\"search_params\":[\"page\",\"q\",\"tag\"]}}],"
    + "form: null,error: null})</script></body></html>";
}
const listData = (ids, pages = 5) => ({
  comics: ids.map((id) => comicObj(id, "漫画" + id)),
  pages: { pages, total: pages * 10, limit: 10 },
  tagTranslate: [],
});
const detailData = (id) => ({ comic: comicObj(id, "漫画" + id), page: 1 });

// devalue 扁平格式构造（与 __data.json 一致）
function devalue(root) {
  const flat = [];
  const seen = new Map();
  const push = (v) => {
    if (v === undefined) return -1;
    if (seen.has(v)) return seen.get(v);
    const idx = flat.length;
    flat.push(null);
    seen.set(v, idx);
    if (Array.isArray(v)) flat[idx] = v.map(push);
    else if (v && typeof v === "object") {
      flat[idx] = Object.fromEntries(
        Object.entries(v).map(([k, val]) => [k, push(val)]));
    } else flat[idx] = v;
    return idx;
  };
  push(root);
  return JSON.stringify({ type: "data",
    nodes: [null, { type: "data", data: flat }] });
}

const imgOk = {
  status: 206,
  headers: { "content-type": "image/webp",
    "content-range": "bytes 0-262143/300000",
    "content-length": "262144" },
  body: "x".repeat(1024),
};

function baseMock(url) {
  const u = new URL(url);
  if (u.hostname === "h-comic.link") return imgOk;
  if (u.pathname === "/random") {
    return { body: pageHtml({ q: "",
      comics: [comicObj(31, "随机甲"), comicObj(32, "随机乙")],
      tagTranslate: [] }) };
  }
  const detail = /^\/comics\/(\d+)\/1$/.exec(u.pathname);
  if (detail) return { body: pageHtml(detailData(detail[1])) };
  if (u.pathname === "/") {
    const q = u.searchParams.get("q") || "";
    if (q.includes("不存在")) {
      return { body: pageHtml({ comics: [],
        pages: { pages: 0, total: 0, limit: 10 }, tagTranslate: [] }) };
    }
    return { body: pageHtml(listData([11, 12, 13])) };
  }
  return { status: 404, body: "not found" };
}

async function mockTests() {
  resetState();
  mockHandler = baseMock;
  const src = loadSource();
  check("key/isAdult/版本", src.key === "hcomic"
    && src.isAdult === true && src.version === "1.0.0");

  // 发现：三分区、无推荐、id 格式沿用上游
  const explore = await src.explore[0].load(null);
  const titles = Object.keys(explore);
  check("发现分区无推荐", titles.join() === "最新更新,随机漫画,全彩",
    titles.join("/"));
  check("发现 id 格式", explore["最新更新"][0].id === "11|漫画11",
    explore["最新更新"][0].id);
  check("发现封面图床", explore["最新更新"][0].cover
    === "https://h-comic.link/api/nh/90011");
  check("发现标签中文", explore["最新更新"][0].tags.includes("全彩"));

  // 分类：最新/标签/随机/旧裸标签参数
  const latest = await src.categoryComics.load("最新更新", "latest",
    ["latest"], 2);
  check("分类最新分页", latest.comics.length === 3
    && latest.maxPage === 5
    && requestLog.some((u) => u.includes("page=2")));
  const tagged = await src.categoryComics.load("全彩", "tag:全彩",
    ["latest"], 1);
  check("分类标签参数", tagged.comics.length === 3
    && requestLog.some((u) => u.includes("tag="
      + encodeURIComponent("全彩"))));
  const random = await src.categoryComics.load("随机漫画", "random",
    ["latest"], 1);
  check("分类随机", random.comics[0].title === "随机甲"
    && random.maxPage === 1);
  const oldParam = await src.categoryComics.load("巨乳", "巨乳",
    ["latest"], 1);
  check("旧裸标签参数兼容", oldParam.comics.length === 3);

  // 搜索：q+tag 选项、空结果不报错
  const search = await src.search.load("漫画", ["全彩"], 1);
  check("搜索带标签过滤", search.comics.length === 3
    && requestLog.some((u) => u.includes("q="
      + encodeURIComponent("漫画")) && u.includes("tag="
      + encodeURIComponent("全彩"))));
  const empty = await src.search.load("不存在的东西", ["all"], 1);
  check("搜索空结果", empty.comics.length === 0 && empty.maxPage === 1);

  // 详情：分组章节、标签分组、缓存
  requestLog.length = 0;
  const info = await src.comic.loadInfo("11|漫画11");
  check("详情标题/封面", info.title === "漫画11"
    && info.cover === "https://h-comic.link/api/nh/90011");
  const group = info.chapters.get("章节");
  check("详情全一话章节key沿用上游",
    group && group.get("nh|90011|3") === "全一话");
  check("详情标签分组", info.tags["作者"]?.[0] === "作者11"
    && info.tags["原作"]?.[0] === "原作甲"
    && info.tags["角色"]?.[0] === "角色乙"
    && info.tags["标签"]?.includes("全彩"));
  const before = requestLog.length;
  await src.comic.loadInfo("11|漫画11");
  check("详情缓存", requestLog.length === before);

  // 阅读：图片 URL 顺序与探测
  const ep = await src.comic.loadEp("11|漫画11", "nh|90011|3");
  check("阅读图片", ep.images.length === 3
    && ep.images[0] === "https://h-comic.link/api/nh/90011/pages/1"
    && ep.images[2] === "https://h-comic.link/api/nh/90011/pages/3");
  check("阅读探测带大Range", headerLog.some((h) =>
    h.url.includes("/pages/1")
    && h.headers.Range === "bytes=0-262143"));
  // 坏章节 key 回详情重建
  const ep2 = await src.comic.loadEp("11|漫画11", "bad");
  check("坏章节key重建", ep2.images.length === 3);

  // 链接识别与点标签
  check("linkToId 数字路径",
    src.link.linkToId("https://h-comic.com/comics/707486/1")
    === "707486");
  check("linkToId 旧格式",
    src.link.linkToId("https://h-comic.com/comics/view/1?id=707486")
    === "707486|view");
  check("onClickTag 标签进分类",
    src.comic.onClickTag("标签", "全彩").param === "tag:全彩");
  check("onClickTag 作者进搜索",
    src.comic.onClickTag("作者", "作者11").action === "search");

  // 标题含引号/花括号/转义的内嵌数据解析（不 eval）
  resetState();
  mockHandler = (url) => {
    const u = new URL(url);
    if (u.hostname === "h-comic.link") return imgOk;
    return { body: pageHtml({ comics: [comicObj(41,
      '题"目{含}括号\\斜杠\n换行')], pages: { pages: 1, total: 1,
      limit: 10 }, tagTranslate: [] }) };
  };
  const src2 = loadSource();
  const tricky = await src2.categoryComics.load("最新更新", "latest",
    ["latest"], 1);
  check("内嵌数据转义解析",
    tricky.comics[0].title === '题"目{含}括号\\斜杠\n换行',
    tricky.comics[0].title);

  // 内嵌数据坏了回退 __data.json（devalue 解包）
  resetState();
  mockHandler = (url) => {
    const u = new URL(url);
    if (u.hostname === "h-comic.link") return imgOk;
    if (u.pathname === "/__data.json") {
      return { body: devalue(listData([51, 52], 7)) };
    }
    return { body: "<html><body>改版页面无内嵌数据</body></html>" };
  };
  const src3 = loadSource();
  const fallback = await src3.categoryComics.load("最新更新", "latest",
    ["latest"], 1);
  check("__data.json回退", fallback.comics.length === 2
    && fallback.maxPage === 7
    && fallback.comics[0].cover
      === "https://h-comic.link/api/nh/90051");

  // 域名自动切换：自填镜像 403 -> 默认成功并记住
  resetState();
  storedSettings.customDomain = "mirror.example.com";
  mockHandler = (url) => {
    const u = new URL(url);
    if (u.hostname === "mirror.example.com") {
      return { status: 403, body: "Just a moment..." };
    }
    return baseMock(url);
  };
  const src4 = loadSource();
  const switched = await src4.categoryComics.load("最新更新", "latest",
    ["latest"], 1);
  check("镜像403自动换默认", switched.comics.length === 3
    && storedData._last_good_domain === "h-comic.com");

  // 详情 id 不一致判不存在、不空转域名
  resetState();
  storedSettings.customDomain = "mirror.example.com";
  mockHandler = (url) => {
    const u = new URL(url);
    if (/^\/comics\//.test(u.pathname)) {
      return { body: pageHtml(detailData(999)) };
    }
    return baseMock(url);
  };
  const src5 = loadSource();
  let mismatchError = "";
  try { await src5.comic.loadInfo("11|漫画11"); }
  catch (e) { mismatchError = String(e); }
  check("详情id不一致中文报错", mismatchError.includes("不存在"),
    mismatchError);
  check("详情id不一致不空转",
    requestLog.filter((u) => u.includes("/comics/")).length === 1);

  // 404 业务拒绝
  resetState();
  mockHandler = () => ({ status: 404, body: "not found" });
  const src6 = loadSource();
  let notFound = "";
  try { await src6.comic.loadInfo("11"); }
  catch (e) { notFound = String(e); }
  check("404中文报错", notFound.includes("不存在"), notFound);

  // 全部域名失败中文报错
  resetState();
  mockHandler = () => ({ throw: "connect ECONNREFUSED" });
  const src7 = loadSource();
  let allFail = "";
  try {
    await src7.categoryComics.load("最新更新", "latest", ["latest"], 1);
  } catch (e) { allFail = String(e); }
  check("全部域名失败报错", allFail.includes("已自动尝试"), allFail);

  // 图床 403 换请求头组合：组合0/1 403、组合2 放行
  resetState();
  mockHandler = (url, headers) => {
    const u = new URL(url);
    if (u.hostname === "h-comic.link") {
      const lang = headers["Accept-Language"] || "";
      if (lang === "zh") return imgOk;
      return { status: 403, body: "blocked" };
    }
    return baseMock(url);
  };
  const src8 = loadSource();
  const ep8 = await src8.comic.loadEp("11|漫画11", "nh|90011|3");
  check("图床403换组合成功", ep8.images.length === 3
    && storedData._last_good_image_combo === 2);
  const imgCfg = await src8.comic.onImageLoad(ep8.images[0]);
  check("正文头用胜出组合",
    imgCfg.headers["Accept-Language"] === "zh");

  // 自填图床慢、默认快：竞速选默认并改写
  resetState();
  storedSettings.customImageHost = "slow.example.com";
  mockHandler = (url) => {
    const u = new URL(url);
    if (u.hostname === "slow.example.com") {
      return { ...imgOk, delay: 1500 };
    }
    return baseMock(url);
  };
  const src9 = loadSource();
  const ep9 = await src9.comic.loadEp("11|漫画11", "nh|90011|3");
  check("图床竞速选快", ep9.images[0].startsWith("https://h-comic.link/")
    && storedData._last_good_image_host === "h-comic.link");

  // 封面竞速共享探测 + 全失败退回原地址
  resetState();
  mockHandler = baseMock;
  const src10 = loadSource();
  requestLog.length = 0;
  const thumbs = await Promise.all([
    src10.comic.onThumbnailLoad("https://h-comic.link/api/nh/90011"),
    src10.comic.onThumbnailLoad("https://h-comic.link/api/nh/90012"),
    src10.comic.onThumbnailLoad("https://h-comic.link/api/nh/90013"),
  ]);
  check("封面共享一次探测",
    requestLog.filter((u) => u.includes("h-comic.link")).length === 1
    && thumbs.every((t) => t.url.startsWith("https://h-comic.link/")));
  resetState();
  mockHandler = (url) => {
    const u = new URL(url);
    if (u.hostname === "h-comic.link") {
      return { status: 403, body: "blocked" };
    }
    return baseMock(url);
  };
  const src11 = loadSource();
  const thumbFail = await src11.comic.onThumbnailLoad(
    "https://h-comic.link/api/nh/90011");
  check("封面全失败退回原地址",
    thumbFail.url === "https://h-comic.link/api/nh/90011");
  let epFail = "";
  try { await src11.comic.loadEp("11|漫画11", "nh|90011|3"); }
  catch (e) { epFail = String(e); }
  check("图床全403报错带组合原因", epFail.includes("403")
    && epFail.includes("组合"), epFail);

  // 设置默认值与非法自填域名
  resetState();
  storedSettings.customDomain = "not a domain!!";
  mockHandler = baseMock;
  const src12 = loadSource();
  check("非法自填域名忽略", src12.activeDomain === "h-comic.com");
}

/* ---------- 真实接口实测 ---------- */

async function realTests() {
  const src = loadSource();
  const explore = await src.explore[0].load(null);
  const titles = Object.keys(explore);
  console.log("发现分区:", titles.map(
    (t) => `${t}:${explore[t].length}`).join(" / "));
  check("真实发现无推荐", titles.length >= 2
    && !titles.some((t) => t.includes("推荐")));

  const latest = await src.categoryComics.load("最新更新", "latest",
    ["latest"], 1);
  console.log("最新更新:", latest.comics.length,
    latest.comics[0]?.title, "maxPage", latest.maxPage);
  check("真实最新更新", latest.comics.length > 0
    && latest.maxPage > 1000);
  const tagged = await src.categoryComics.load("全彩", "tag:全彩",
    ["latest"], 1);
  console.log("标签全彩:", tagged.comics.length,
    tagged.comics[0]?.title, "maxPage", tagged.maxPage);
  check("真实标签分类", tagged.comics.length > 0);
  const random = await src.categoryComics.load("随机漫画", "random",
    ["latest"], 1);
  console.log("随机:", random.comics.length, random.comics[0]?.title);
  check("真实随机", random.comics.length > 0);

  const search = await src.search.load("azur lane", ["all"], 1);
  console.log("搜索 azur lane:", search.comics.length,
    search.comics[0]?.id, "maxPage", search.maxPage);
  check("真实搜索", search.comics.length > 0);

  const first = latest.comics[0];
  const info = await src.comic.loadInfo(first.id);
  const group = info.chapters.get("章节");
  const chapterId = group && [...group.keys()][0];
  console.log("详情:", info.title, "章节key", chapterId,
    "标签组", Object.keys(info.tags).join("/"));
  check("真实详情全一话", !!chapterId && group.get(chapterId) === "全一话");

  const ep = await src.comic.loadEp(first.id, chapterId);
  console.log("正文图片:", ep.images.length, ep.images[0]);
  check("真实正文图片", ep.images.length > 0);
  const imgCfg = await src.comic.onImageLoad(ep.images[0]);
  const imgRes = await fetch(ep.images[0], {
    headers: { ...imgCfg.headers, Range: "bytes=0-262143" },
  });
  const imgBytes = (await imgRes.arrayBuffer()).byteLength;
  console.log("首图可达:", imgRes.status,
    imgRes.headers.get("content-type"), imgBytes + "B");
  check("真实首图大Range", (imgRes.status === 206
    || imgRes.status === 200) && imgBytes > 1024);

  const thumb = await src.comic.onThumbnailLoad(info.cover);
  const thRes = await fetch(thumb.url, {
    headers: { ...thumb.headers, Range: "bytes=0-262143" },
  });
  const thBytes = (await thRes.arrayBuffer()).byteLength;
  console.log("封面可达:", thumb.url, thRes.status,
    thRes.headers.get("content-type"), thBytes + "B");
  check("真实封面大Range", (thRes.status === 206
    || thRes.status === 200) && thBytes > 1024);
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
