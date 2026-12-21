// 如漫画源本地测试 harness：模拟漫读宿主注入的全局 API，
// 加载 ../rumanhua.js 并跑完整链路。
//
//   node tests/rumanhua-harness.mjs          真实站点实测
//   node tests/rumanhua-harness.mjs --mock   离线 mock 测试
//
// 宿主 HtmlDocument 在真机里是 DOMParser；Node 没有，这里用一个
// 最小 HTML 解析器 + 选择器引擎模拟（tag、.class、#id、[attr]、
// 后代与 > 子代组合，与 dm5-harness 同款）。
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const here = dirname(fileURLToPath(import.meta.url));
const code = readFileSync(join(here, "..", "rumanhua.js"), "utf8");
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
  `https://p6.ecombdimg.com/tos-cn-i-scl3phc04j/${id}~tplv-scl3phc04j-image.jpeg`;
const likeCard = (id, title) => `<div class="likedata">
  <div class="likeimg"><a href="/${id}/">
  <img src="/static/images/load.gif" data-src="${cover(id)}"
    alt="${title}" title="${title}"></a></div>
  <div class="likeinfo">
  <a href="/${id}/"><p class="le-t">${title}</p></a>
  <p>作者：作者甲</p><p>最新：第3话</p>
  <p class="le-j">${title}简介</p></div></div>`;
const adCard = `<div class="likedata">
  <div class="likeimg"><a href="https://ads.example.com/">
  <img data-src="https://ads.example.com/ad.jpg" title="广告"></a></div>
  <div class="likeinfo"><p class="le-t">广告</p></div></div>`;
const listPage = (cards) =>
  `<html><body><div class="wholike">${cards.join("")}</div></body></html>`;
const searchPage = `<html><body><div class="item-data">
  <div class="col-auto"><a href="/OjQucQi/">
  <div class="edit-top"><img src="/static/images/load.gif"
    data-src="${cover("OjQucQi")}" title="三眼哮天录"></div>
  <p class="e-title">三眼哮天录</p><p class="tip">刘飒</p></a></div>
  <div class="col-auto"><a href="https://ads.example.com/">
  <img data-src="https://ads.example.com/ad.jpg" title="广告">
  <p class="e-title">广告</p></a></div>
  </div></body></html>`;
const detailPage = `<html><head>
  <meta property="og:image" content="${cover("OjQucQi")}"></head>
  <body><div class="comicInfo">
  <div class="mhcover"><div class="himg">
  <img src="/static/images/load.gif" data-src="${cover("OjQucQi")}"
    title="三眼哮天录"></div></div>
  <div class="detinfo"><h1 class="name_mh">三眼哮天录</h1>
  <p><span>作  者：  刘飒</span><span>更新时间：06月13日</span></p>
  <p class="gray"><span>标  签： 热血 玄幻 神话</span>
  <span>状  态： 连载中</span></p>
  <p class="content">三眼哮天录简介</p></div></div>
  <div class="chapterList"><div class="chapterlistload"><ul>
  <a href="/OjQucQi/chap3.html"><li>第2季3话 决战</li></a>
  <a href="/OjQucQi/chap2.html"><li>第2季2话 修行</li></a>
  <a href="/OjQucQi/note.html"><li>公告</li></a>
  <div class="chaplist-more"><button>更多话</button></div>
  </ul></div></div>
  </body></html>`;
const moreJson = JSON.stringify({
  code: "200", msg: "获取成功",
  data: [
    { chapterid: "chap1s2", chaptername: "第2季1话 开始" },
    { chapterid: "chap2s1", chaptername: "第2话 旧事" },
    { chapterid: "chap1", chaptername: "第1话 天上的猴子" },
  ],
});

// 正文图加密往返：json -> base64 -> XOR -> base64，
// 再塞进 eval 打包脚本形状（解包只做字符串替换）
const imageKey = "8kihnt9"; // data-id=7
function encodeChapter(images, nonce = "") {
  const json = JSON.stringify(images.map((u) => u + nonce));
  const inner = Buffer.from(json, "utf8").toString("base64");
  const xored = Buffer.from([...inner].map(
    (ch, i) => ch.charCodeAt(0)
      ^ imageKey.charCodeAt(i % imageKey.length)));
  return xored.toString("base64");
}
function chapterPage(images) {
  let enc = encodeChapter(images);
  // 打包词表 token a/b 不能与密文片段撞词，撞了换 nonce
  for (let n = 0; enc.split(/[^A-Za-z0-9_]+/).some(
    (seg) => seg === "a" || seg === "b"); n++) {
    enc = encodeChapter(images, `?n=${n}`);
  }
  const words = Array(12).fill("");
  words[10] = "var";
  words[11] = "__c0rst96";
  return `<html><body>
  <div class="readerContainer" data-id="7"></div>
  <script>eval(function(p,a,c,k,e,d){}('a b="${enc}";',36,12,'${words.join("|")}'.split('|')))</script>
  </body></html>`;
}
const signedImages = [1, 2, 3].map((i) =>
  `https://p6-zhuxiaobang-sign.shimolife.com/tos-cn-i-0813/img${i}paddingpaddingpadding~tplv-hra1ikqiyn-29.jpeg?lk3s=76a1794c&x-expires=1798080828&x-signature=sig${i}%3D`);
const payChapterPage = `<html><body>
  <p>本章为会员专享，请先登录后阅读</p></body></html>`;

function baseMock(url, headers, method, data) {
  if (url.includes("ecombdimg.com")
      || url.includes("shimolife.com")) {
    return { status: 206, body: "x".repeat(262144),
      headers: { "content-type": "image/jpeg",
        "content-range": "bytes 0-262143/300000",
        "content-length": "262144" } };
  }
  const u = new URL(url);
  if (method === "POST" && u.pathname === "/morechapter") {
    return { body: data === "id=OjQucQi" ? moreJson
      : JSON.stringify({ code: "404", msg: "获取失败", data: [] }) };
  }
  if (method === "POST" && u.pathname === "/s") {
    const k = new URLSearchParams(data).get("k") || "";
    if (k.includes("zzz")) {
      return { body: `<html><body><p>搜索与“ ${k} ” `
        + `相关 0 条结果</p></body></html>` };
    }
    return { body: searchPage };
  }
  if (u.pathname === "/OjQucQi/") return { body: detailPage };
  if (/^\/[A-Za-z]{7}\/$/.test(u.pathname)) {
    return { status: 404,
      body: "<html><body><p>404 Not Found</p></body></html>" };
  }
  if (u.pathname === "/OjQucQi/pay.html") {
    return { body: payChapterPage };
  }
  if (/^\/OjQucQi\/[\w-]+\.html$/.test(u.pathname)) {
    return { body: chapterPage(signedImages) };
  }
  if (/^\/(?:rank|sort)\/\d+$/.test(u.pathname)) {
    return { body: listPage([
      likeCard("OjQucQi", "三眼哮天录"),
      likeCard("IVXypXq", "斗破苍穹"), adCard]) };
  }
  return { status: 404, body: "<html>not found</html>" };
}

async function runMock() {
  resetState();
  mockHandler = baseMock;
  const src = loadSource();
  check("元信息（key 沿用上游 rumanhua_fixed_v15）",
    src.key === "rumanhua_fixed_v15" && src.version === "1.0.0"
    && src.name === "如漫画" && !src.isAdult);
  check("设置兼容（image_quality 上游同名 + 域名/封面图床）",
    src.settings.image_quality.default === "default"
    && src.settings.domain.default === "www.rumanhua2.com"
    && !!src.settings.customImageHost && !src.settings.account);
  check("链接识别",
    src.comic.link.linkToId(
      "http://www.rumanhua2.com/OjQucQi/") === "OjQucQi"
    && src.comic.link.linkToId(
      "https://www.rumanhua.com/OjQucQi/chap1.html") === "OjQucQi");

  const explore = await src.explore[0].load();
  check("发现三榜无精选/推荐分区",
    Object.keys(explore).join() === "人气榜,最近更新,新漫画"
    && explore["人气榜"].length === 2
    && explore["人气榜"][0].id === "OjQucQi"
    && explore["人气榜"][0].subTitle === "第3话"
    && !JSON.stringify(explore).includes("广告"));
  check("发现走 rank/2、5、6（不打首页/推荐榜）",
    requestLog.some((u) => u.includes("/rank/2"))
    && requestLog.some((u) => u.includes("/rank/5"))
    && requestLog.some((u) => u.includes("/rank/6"))
    && !requestLog.some((u) => u.endsWith("rumanhua2.com/")
      || u.includes("/rank/3")));

  const cat = await src.categoryComics.load("热血", "sort/2", [], 1);
  const fresh = await src.categoryComics.load(
    "最近更新", "rank/5", [], 1);
  check("题材/常用分类（单页 maxPage=1、广告卡过滤）",
    cat.comics.length === 2 && cat.maxPage === 1
    && fresh.comics.length === 2
    && requestLog.some((u) => u.includes("/sort/2"))
    && requestLog.some((u) => u.includes("/rank/5")));
  const rank = await src.categoryComics.ranking.load("rank/1", 1);
  const rankBad = await src.categoryComics.ranking.load("rank/3", 1);
  check("排行五榜（推荐榜 rank/3 不收、回退人气榜）",
    rank.comics.length === 2
    && src.categoryComics.ranking.options.length === 5
    && !src.categoryComics.ranking.options.join().includes("rank/3")
    && rankBad.comics.length === 2);

  const search = await src.search.load("三眼哮天录", [], 1);
  const empty = await src.search.load("zzz不存在", [], 1);
  check("搜索与空结果（POST /s、广告卡过滤）",
    search.comics.length === 1
    && search.comics[0].id === "OjQucQi"
    && search.comics[0].subTitle === "刘飒"
    && empty.comics.length === 0 && empty.maxPage === 1
    && headerLog.some((h) => h.method === "POST"
      && h.url.endsWith("/s")));

  const info = await src.comic.loadInfo("OjQucQi");
  check("详情（作者/标签/状态/更新时间）",
    info.title === "三眼哮天录"
    && info.tags["作者"][0] === "刘飒"
    && info.tags["标签"].join() === "热血,玄幻,神话"
    && info.tags["状态"][0] === "连载中"
    && info.updateTime === "06月13日"
    && info.cover === cover("OjQucQi"));
  check("章节合并全量目录并倒序重排升序、公告留尾、key 上游格式",
    [...info.chapters.keys()].join()
      === "/OjQucQi/chap1.html,/OjQucQi/chap2s1.html,"
        + "/OjQucQi/chap1s2.html,/OjQucQi/chap2.html,"
        + "/OjQucQi/chap3.html,/OjQucQi/note.html",
    [...info.chapters.values()].join(" | "));
  const info2 = await src.comic.loadInfo("OjQucQi");
  check("详情 5 分钟缓存", info2 === info);

  const ep = await src.comic.loadEp("OjQucQi", "/OjQucQi/chap1.html");
  check("正文图片（打包解包+XOR 解密、签名图不改写）",
    ep.images.length === 3
    && ep.images.every((u) => u.includes("shimolife.com")
      && u.includes("x-signature=")),
    ep.images.join(" "));
  const epBare = await src.comic.loadEp("OjQucQi", "chap1.html");
  const epUrl = await src.comic.loadEp("OjQucQi",
    "http://www.rumanhua2.com/OjQucQi/chap1.html");
  check("章节 key 兼容裸文件名/完整链接（历史记录）",
    epBare.images.length === 3 && epUrl.images.length === 3);
  const img = await src.comic.onImageLoad(
    ep.images[0], "OjQucQi", "/OjQucQi/chap1.html");
  check("onImageLoad 章节页 Referer + 桌面 UA、URL 不变",
    img.url === ep.images[0]
    && img.headers.Referer
      === "http://www.rumanhua2.com/OjQucQi/chap1.html"
    && img.headers["User-Agent"].includes("Windows"));

  // 封面图床竞速：p6 慢 p9 快，选 p9 并记住改写
  resetState();
  const src2 = loadSource();
  mockHandler = (url, headers, method, data) => {
    if (url.includes("p6.ecombdimg.com")) {
      return { ...baseMock(url, headers, method, data), delay: 300 };
    }
    if (url.includes("p9.ecombdimg.com")) {
      return { ...baseMock(url, headers, method, data), delay: 10 };
    }
    return baseMock(url, headers, method, data);
  };
  const thumb2 = await src2.comic.onThumbnailLoad(cover("OjQucQi"));
  check("封面图床大 Range 竞速选快并记住改写",
    thumb2.url.includes("p9.ecombdimg.com")
    && src2.rememberedCoverHost() === "p9.ecombdimg.com"
    && src2.rewriteCoverHost(cover("IVXypXq"))
      .includes("p9.ecombdimg.com"));

  // 正文图 403 换请求头组合（章节 Referer 组合被拦）
  resetState();
  const src3 = loadSource();
  mockHandler = (url, headers, method, data) => {
    if (url.includes("shimolife.com")
        && String(headers.Referer || "").includes("/OjQucQi/")) {
      return { status: 403, body: "forbidden" };
    }
    return baseMock(url, headers, method, data);
  };
  const ep3 = await src3.comic.loadEp("OjQucQi", "/OjQucQi/chap1.html");
  check("图片 403 自动换请求头组合",
    ep3.images.length === 3 && src3.rememberedCombo === 1);

  // 图床太慢判不可用（吞吐估算）
  resetState();
  const srcSlow = loadSource();
  mockHandler = (url, headers, method, data) => {
    if (url.includes("shimolife.com")) {
      return { status: 206, body: "x".repeat(1024), delay: 300,
        headers: { "content-type": "image/jpeg",
          "content-range": "bytes 0-1023/1000000",
          "content-length": "1024" } };
    }
    return baseMock(url, headers, method, data);
  };
  let slowErr = "";
  try {
    await srcSlow.comic.loadEp("OjQucQi", "/OjQucQi/chap1.html");
  } catch (e) { slowErr = String(e); }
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
  const cat4 = await src4.categoryComics.load("热血", "sort/2", [], 1);
  check("镜像域名故障自动切换并记住",
    cat4.comics.length === 2
    && src4.activeHost === "www.rumanhua2.com");

  // 连接提前关闭自动重试同域名
  resetState();
  let flaky = 0;
  const srcFlaky = loadSource();
  mockHandler = (url, headers, method, data) => {
    if (url.includes("/sort/") && flaky++ === 0) {
      return { throw: "socket closed" };
    }
    return baseMock(url, headers, method, data);
  };
  const catFlaky = await srcFlaky.categoryComics.load(
    "热血", "sort/2", [], 1);
  check("连接提前关闭自动重试成功", catFlaky.comics.length === 2);

  // 404 业务拒绝不换域名
  resetState();
  const src5 = loadSource();
  mockHandler = baseMock;
  let err404 = "";
  try { await src5.comic.loadInfo("ZZZZZZZ"); } catch (e) {
    err404 = String(e);
  }
  check("404 中文报错不空转",
    err404.includes("不存在") && requestLog.length === 1);

  // 需登录/付费章节中文报错不误报网络
  resetState();
  const src6 = loadSource();
  mockHandler = baseMock;
  let payErr = "";
  try {
    await src6.comic.loadEp("OjQucQi", "/OjQucQi/pay.html");
  } catch (e) { payErr = String(e); }
  check("需登录章节中文报错带服务器提示不误报网络",
    payErr.includes("登录") && payErr.includes("会员专享")
    && !payErr.includes("VPN"));

  // morechapter 业务拒绝：不静默返回半截目录
  resetState();
  const src7 = loadSource();
  mockHandler = (url, headers, method, data) => {
    if (url.includes("/morechapter")) {
      return { body: JSON.stringify(
        { code: "500", msg: "获取失败", data: [] }) };
    }
    return baseMock(url, headers, method, data);
  };
  let moreErr = "";
  try { await src7.comic.loadInfo("OjQucQi"); } catch (e) {
    moreErr = String(e);
  }
  check("完整目录接口拒绝中文报错带服务器提示",
    moreErr.includes("完整目录加载失败")
    && moreErr.includes("获取失败"));
}

/* ---------- 真实站点 ---------- */

async function runReal() {
  const src = loadSource();
  check("元信息", src.key === "rumanhua_fixed_v15"
    && src.version === "1.0.0");
  const explore = await src.explore[0].load();
  for (const [k, v] of Object.entries(explore)) {
    check(`发现「${k}」`, v.length > 0,
      `${v.length} 本，首本 ${v[0]?.title} id=${v[0]?.id}`);
  }
  check("发现无精选/推荐分区",
    !Object.keys(explore).some(
      (k) => k.includes("推荐") || k.includes("精选")));
  const cat = await src.categoryComics.load("热血", "sort/2", [], 1);
  check("分类热血", cat.comics.length > 0,
    `${cat.comics.length} 本 maxPage=${cat.maxPage}`);
  const done = await src.categoryComics.load("完结", "sort/16", [], 1);
  check("分类完结", done.comics.length > 0,
    `${done.comics.length} 本，首本 ${done.comics[0]?.title}`);
  for (const [name, key] of [["精品榜", "rank/1"],
      ["人气榜", "rank/2"], ["黑马榜", "rank/4"],
      ["最近更新", "rank/5"], ["新漫画", "rank/6"]]) {
    const rank = await src.categoryComics.ranking.load(key, 1);
    check(`排行${name}`, rank.comics.length > 0,
      `${rank.comics.length} 本，首本 ${rank.comics[0]?.title}`);
  }
  const search = await src.search.load("斗破苍穹", [], 1);
  check("搜索斗破苍穹", search.comics.length > 0,
    `${search.comics.length} 本，首本 ${search.comics[0]?.title} id=${search.comics[0]?.id}`);
  const empty = await src.search.load("zzzqqq不存在xyz", [], 1);
  check("搜索无结果", empty.comics.length === 0);

  const info = await src.comic.loadInfo("OjQucQi");
  const epIds = [...info.chapters.keys()];
  check("详情三眼哮天录（全量目录）",
    info.title === "三眼哮天录" && epIds.length > 600,
    `${epIds.length} 章，首章 ${info.chapters.get(epIds[0])}，末章 ${info.chapters.get(epIds[epIds.length - 1])}`);
  const ep = await src.comic.loadEp("OjQucQi", epIds[0]);
  check("正文图片（首章）", ep.images.length > 0,
    `${ep.images.length} 页，图床 ${new URL(ep.images[0]).hostname}`);
  const latestId = [...info.chapters.entries()]
    .filter(([, name]) => /话|回/.test(name)).at(-1)[0];
  const latest = await src.comic.loadEp("OjQucQi", latestId);
  check("正文图片（最新章游客可读）", latest.images.length > 0,
    `${info.chapters.get(latestId)}，${latest.images.length} 页`);
  const imgHeaders = (await src.comic.onImageLoad(
    ep.images[0], "OjQucQi", epIds[0])).headers;
  const imgRes = await fetch(ep.images[0], {
    headers: { ...imgHeaders, Range: "bytes=0-262143" },
  });
  await imgRes.arrayBuffer();
  check("正文图可达", imgRes.status === 200 || imgRes.status === 206,
    `HTTP ${imgRes.status} ${imgRes.headers.get("content-type")}`);
  const thumb = await src.comic.onThumbnailLoad(info.cover);
  const coverRes = await fetch(thumb.url, {
    headers: { ...thumb.headers, Range: "bytes=0-262143" },
  });
  await coverRes.arrayBuffer();
  check("封面可达", coverRes.status === 200
    || coverRes.status === 206,
    `HTTP ${coverRes.status} ${coverRes.headers.get("content-type")} ${thumb.url}`);

  // 搜索首本详情+首章（另一作品全链路）
  const first = search.comics[0];
  const info2 = await src.comic.loadInfo(first.id);
  const epIds2 = [...info2.chapters.keys()];
  const ep2 = await src.comic.loadEp(first.id, epIds2[0]);
  check("搜索作品详情与阅读", ep2.images.length > 0,
    `${first.title} id=${first.id}，${epIds2.length} 章，首章 ${ep2.images.length} 页`);

  let err404 = "";
  try { await src.comic.loadInfo("ZZZZZZZ"); } catch (e) {
    err404 = String(e);
  }
  check("不存在详情中文报错", err404.includes("不存在"), err404);
}

try {
  if (mockMode) await runMock(); else await runReal();
} catch (e) {
  console.error("✗ harness 异常:", e);
  console.error("最近请求:", requestLog.slice(-6).join(" | "));
  failures++;
}
console.log(failures ? `\n${failures} 项失败` : "\n全部通过");
process.exit(failures ? 1 : 0);
