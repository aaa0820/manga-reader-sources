// 绅士漫画源本地测试 harness：模拟漫读宿主（src/sources/venera.ts）
// 注入的全局 API，加载 ../wnacg.js 并跑完整链路。
//
//   node tests/wnacg-harness.mjs          真实站点实测（发现→热门→
//                                          最近更新→分类→排行→搜索→
//                                          详情→章节→图片）
//   node tests/wnacg-harness.mjs --mock   离线 mock 测试（镜像自动
//                                          切换、标题屏蔽扫描、单话/
//                                          合集详情、报错映射）
//
// 宿主 HtmlDocument 在真机里是 DOMParser；Node 没有，这里用一个
// 最小 HTML 解析器 + 选择器引擎模拟（只支持源里用到的选择器：
// tag、.class、tag.class、[attr]、后代与 > 子代组合）。
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const here = dirname(fileURLToPath(import.meta.url));
const code = readFileSync(join(here, "..", "wnacg.js"), "utf8");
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
  const m = /^([a-zA-Z][\w-]*)?((?:\.[\w-]+|\[[^\]]+\])*)$/.exec(compound);
  if (!m) return false;
  if (m[1] && el.tag !== m[1].toLowerCase()) return false;
  for (const token of m[2].match(/\.[\w-]+|\[[^\]]+\]/g) || []) {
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
  dispose() {}
}

/* ---------- 宿主 API 模拟（与 venera.ts instantiate 一致） ---------- */

class Comic {
  constructor(o = {}) { Object.assign(this, o); this.id = String(o.id ?? ""); this.title = String(o.title ?? ""); }
}
class ComicDetails {
  constructor(o = {}) { Object.assign(this, o); }
}

const storedSettings = {};
const storedData = {};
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
const Network = {
  async get(url, headers) {
    requestLog.push(url);
    if (mockMode) {
      const r = mockHandler(url, headers);
      if (r.delay) await new Promise((res) => setTimeout(res, r.delay));
      if (r.throw) throw new Error(r.throw);
      return { status: r.status ?? 200, headers: {}, body: r.body ?? "" };
    }
    const res = await fetch(url, { headers });
    return { status: res.status, headers: Object.fromEntries(res.headers), body: await res.text() };
  },
};

function loadSource() {
  const m = code.match(/class\s+([A-Za-z_$][\w$]*)\s+extends\s+ComicSource/);
  if (!m) throw new Error("找不到 class X extends ComicSource");
  const host = {
    ComicSource, Comic, ComicDetails, Network, HtmlDocument,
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

/* ---------- mock 页面构造 ---------- */

const item = (id, title) => `<li class="li gallary_item">
  <div class="pic_box"><a href="/photos-index-aid-${id}.html" title="${title}">
  <img src="//t4.wnimg2.cfd/data/t/${id}.webp"></a></div>
  <div class="info"><div class="title">
  <a href="/photos-index-aid-${id}.html">${title}</a></div>
  <div class="info_col">2026-12-20, 30張圖片</div></div></li>`;

const listPage = (items, page = 1, maxPage = 3) => `<html><body>
  <div class="grid"><div class="gallary_wrap"><ul class="cc">
  ${items.join("")}</ul></div></div>
  <div class="f_left paginator"><span class="thispage">${page}</span>
  ${page < maxPage ? `<a href="/albums-index-page-${page + 1}.html">${page + 1}</a>
  <a href="/albums-index-page-${maxPage}.html">${maxPage}</a>
  <span class="next"><a href="/albums-index-page-${page + 1}.html">後頁&gt;</a></span>` : ""}
  </div></body></html>`;

const detailSingle = `<html><body><div class="userwrap"><h2>单话本子</h2>
  <div class="asTB"><div class="asTBcell uwthumb">
  <img src="////t4.wnimg2.cfd/data/t/1.webp"></div>
  <div class="asTBcell uwconn"><label>分類：同人誌／漢化</label>
  <label>頁數：30P</label><label>編號：wnacg111</label>
  <div class="addtags">標籤：<a class="tagshow" href="/albums-index-tag-x.html">标签甲</a></div>
  <p>簡介：这是简介</p></div>
  <div class="asTBcell uwuinfo"><a href="/albums-user-uid-1.html"><p>上传者甲</p></a></div>
  </div></div></body></html>`;

const detailSeries = `<html><body><div class="userwrap"><h2>合集本子</h2>
  <div class="asTB"><div class="asTBcell uwthumb">
  <img src="//t4.wnimg2.cfd/data/t/2.webp"></div>
  <div class="asTBcell uwconn"><label>分類：同人誌／合集</label>
  <label>章節：2 話</label><label>狀態：連載中</label>
  <div class="addtags">標籤：<a class="tagshow" href="/albums-index-tag-y.html">标签乙</a></div>
  <p>簡介：合集简介</p></div>
  <div class="asTBcell uwuinfo"><a href="/albums-user-uid-2.html"><p>上传者乙</p></a></div>
  </div></div><div id="sr_pub"></div><div class="sr_compact">
  <a class="tagshow" data-chid="1001" href="/photos-slide-aid-1001-sid-222.html">第1話</a>
  <a class="tagshow" data-chid="1002" href="/photos-slide-aid-1002-sid-222.html">第2話</a>
  </div><div class="f_left paginator"><span class="thispage">1</span></div>
  </body></html>`;

const gallery = (n) => `<html><body><script>var imglist = [${
  Array.from({ length: n }, (_, i) =>
    `{ url: "//img5.wnimg2.cfd/data/1/${String(i + 1).padStart(3, "0")}.webp?verify=x" }`)
    .join(",")}];</script></body></html>`;

async function runMock() {
  const src = loadSource();
  check("元信息（key 沿用官方 wnacg）",
    src.key === "wnacg" && src.name === "绅士漫画" && src.version === "1.0.0"
    && src.isAdult === true, `key=${src.key} version=${src.version}`);

  const mirrorDef = src.settings.mirror;
  check("镜像下拉 6 个、默认 wnacghub.shop",
    mirrorDef.type === "select" && mirrorDef.options.length === 6
    && mirrorDef.default === "www.wnacghub.shop"
    && src.baseUrl === "https://www.wnacghub.shop", src.baseUrl);
  check("屏蔽词/搜索屏蔽/扫描页数设置存在",
    src.settings.titleBlacklist.type === "input"
    && src.settings.filterSearchResults.default === true
    && src.settings.blacklistMaxScanPages.default === "5");

  // 旧官方源自定义域名兼容
  storedSettings.domain0 = "www.example-mirror.com";
  check("旧官方源 domain0 自定义域名被认",
    loadSource().selectedHost === "www.example-mirror.com");
  storedSettings.domain0 = "wnacg.com";
  check("旧官方源默认 domain0 不抢默认镜像",
    loadSource().selectedHost === "www.wnacghub.shop");
  delete storedSettings.domain0;

  // 镜像自动切换：默认镜像 403、第二个超时、第三个成功
  requestLog.length = 0;
  mockHandler = (url) => {
    if (url.includes("wnacghub")) return { status: 403, body: "blocked" };
    if (url.includes("wnadult")) return { delay: 30000, body: "" };
    if (url.includes("westnote")) {
      return { body: listPage([item(1, "好本子"), item(2, "另一个")]) };
    }
    return { status: 500, body: "" };
  };
  const t0 = Date.now();
  const latest = await src.categoryComics.load("最近更新", "latest", [], 1);
  check("镜像自动切换（403+超时后第三个成功）",
    latest.comics.length === 2 && latest.maxPage === 3
    && src.activeHost === "www.westnote.shop"
    && storedData._last_good_mirror === "www.westnote.shop",
    `${Date.now() - t0}ms active=${src.activeHost}`);

  // 记住成功镜像：下一次直接用 westnote
  requestLog.length = 0;
  mockHandler = (url) => url.includes("westnote")
    ? { body: listPage([item(3, "第三本")]) }
    : { status: 500, body: "" };
  const again = await src.categoryComics.load("最近更新", "latest", [], 1);
  check("记住成功镜像后续直接用",
    again.comics.length === 1 && requestLog[0].includes("westnote"),
    requestLog[0]);

  // 标题屏蔽：热门整页被屏蔽时向后扫描
  delete storedData._last_good_mirror;
  delete storedData._last_good_mirror_for;
  const src2 = loadSource();
  storedSettings.titleBlacklist = "屏蔽词, BLOCKED\n另一个词";
  mockHandler = (url) => {
    if (url.includes("type-week") && url.includes("page-1")) {
      return { body: listPage([item(10, "含屏蔽词的本子"), item(11, "BLOCKED title")], 1, 3) };
    }
    if (url.includes("type-week") && url.includes("page-2")) {
      return { body: listPage([item(12, "正常本子")], 2, 3) };
    }
    return { status: 404, body: "<html>紳士漫畫</html>" };
  };
  const hot = await src2.categoryComics.load("热门", "popular", [], 1);
  check("标题屏蔽整页过滤后自动扫描下一页",
    hot.comics.length === 1 && hot.comics[0].title === "正常本子",
    hot.comics.map((c) => c.title).join("/"));

  // 搜索屏蔽开关关闭时不过滤
  storedSettings.filterSearchResults = false;
  mockHandler = (url) => url.includes("/search/index.php")
    ? { body: listPage([item(20, "含屏蔽词的搜索结果")], 1, 1) }
    : { status: 500, body: "" };
  const searchOff = await src2.search.load("屏蔽词", ["create_time_DESC"], 1);
  check("搜索屏蔽开关关闭时不过滤", searchOff.comics.length === 1);
  storedSettings.filterSearchResults = true;
  mockHandler = (url) => {
    if (url.includes("p=1")) return { body: listPage([item(20, "含屏蔽词")], 1, 2) };
    if (url.includes("p=2")) return { body: listPage([item(21, "干净结果")], 2, 2) };
    return { status: 500, body: "" };
  };
  const searchOn = await src2.search.load("屏蔽词", ["create_time_DESC"], 1);
  check("搜索屏蔽开启时过滤并扫描",
    searchOn.comics.length === 1 && searchOn.comics[0].title === "干净结果");
  delete storedSettings.titleBlacklist;
  delete storedSettings.filterSearchResults;

  // 详情：单话与合集
  mockHandler = (url) => {
    if (url.includes("photos-index-aid-111")) return { body: detailSingle };
    if (url.includes("photos-index-aid-222")) return { body: detailSeries };
    if (url.includes("photos-gallery-aid-111")) return { body: gallery(30) };
    if (url.includes("photos-gallery-aid-1001")) return { body: gallery(20) };
    return { status: 404, body: "<html>紳士漫畫 404</html>" };
  };
  const single = await src2.comic.loadInfo("111");
  check("单话详情（无章节、封面归一化、标签/简介/上传者）",
    single.title === "单话本子" && !single.chapters
    && single.cover === "https://t4.wnimg2.cfd/data/t/1.webp"
    && single.tags.get("標籤")?.[0] === "标签甲"
    && single.description === "这是简介" && single.uploader === "上传者甲",
    single.cover);
  const epSingle = await src2.comic.loadEp("111", null);
  check("单话阅读图片", epSingle.images.length === 30
    && epSingle.images[0].startsWith("https://img5.wnimg2.cfd/"));
  const series = await src2.comic.loadInfo("222");
  check("合集详情章节列表",
    series.chapters instanceof Map && series.chapters.size === 2
    && series.chapters.get("1001") === "第1話");
  const epSeries = await src2.comic.loadEp("222", "1001");
  check("合集章节阅读图片", epSeries.images.length === 20);

  // 404 需登录：中文报错且不换镜像刷屏
  requestLog.length = 0;
  mockHandler = () => ({ status: 404, body: "<html><title>紳士漫畫</title>404</html>" });
  let err = "";
  try { await src2.comic.loadInfo("999"); } catch (e) { err = String(e); }
  check("404 给中文需登录说明",
    err.includes("需要登录") && requestLog.length <= 2, err);

  // 全部镜像失败：中文报错带尝试数
  mockHandler = () => ({ status: 500, body: "" });
  err = "";
  try { await src2.categoryComics.load("最近更新", "latest", [], 1); }
  catch (e) { err = String(e); }
  check("全部镜像失败中文报错", err.includes("已自动尝试"), err);

  // 图片防盗链头
  const imgCfg = await src2.comic.onImageLoad("https://img5.wnimg2.cfd/x.webp");
  const thumbCfg = await src2.comic.onThumbnailLoad("https://t4.wnimg2.cfd/x.webp");
  check("图片带 Referer 与桌面 UA",
    imgCfg.headers.Referer.includes("wnacg")
    && imgCfg.headers["User-Agent"].includes("Windows NT")
    && thumbCfg.headers.Referer === imgCfg.headers.Referer);

  console.log(failures ? `\n${failures} 项失败` : "\n全部通过");
  process.exit(failures ? 1 : 0);
}

/* ---------- 真实站点实测 ---------- */

async function runReal() {
  const src = loadSource();
  console.log(`源：${src.name} key=${src.key} version=${src.version} baseUrl=${src.baseUrl}`);

  const explore = await src.explore[0].load(null);
  const parts = Object.entries(explore).map(([t, list]) => `${t}:${list.length}`);
  check("发现页分区（热门+首页分区，无推荐）",
    parts.length >= 3 && explore["热门"]?.length > 0 && !("推荐" in explore),
    parts.join(" "));
  const first = (explore["最近更新"] || Object.values(explore)[0])[0];
  console.log(`  首本：《${first.title}》id=${first.id} 封面=${first.cover ? "有" : "无"}`);

  const hot = await src.categoryComics.load("热门", "popular", [], 1);
  check("热门（本周排行）", hot.comics.length > 0,
    `${hot.comics.length} 本 maxPage=${hot.maxPage} 首本《${hot.comics[0]?.title}》`);
  const latest = await src.categoryComics.load("最近更新", "latest", [], 1);
  check("最近更新", latest.comics.length > 0,
    `${latest.comics.length} 本 maxPage=${latest.maxPage}`);
  const cate = await src.categoryComics.load(
    "同人誌-漢化", "/albums-index-page-{page}-cate-1.html", [], 1);
  check("分类（同人誌-漢化）", cate.comics.length > 0, `${cate.comics.length} 本`);
  const ranking = await src.categoryComics.ranking.load("month", 1);
  check("排行榜（本月）", ranking.comics.length > 0, `${ranking.comics.length} 本`);
  const search = await src.search.load("合集", ["create_time_DESC"], 1);
  check("搜索「合集」", search.comics.length > 0,
    `${search.comics.length} 本 maxPage=${search.maxPage}`);

  const detail = await src.comic.loadInfo(first.id);
  check("详情", !!detail.title && !!detail.cover,
    `《${detail.title}》标签=${JSON.stringify(Object.fromEntries(detail.tags || []))}`);
  const epId = detail.chapters ? [...detail.chapters.keys()][0] : null;
  console.log(`  章节：${detail.chapters ? detail.chapters.size + " 话" : "单话"}`);
  const ep = await src.comic.loadEp(first.id, epId);
  check("阅读页图片列表", ep.images.length > 0,
    `${ep.images.length} 张 首图 ${ep.images[0]}`);

  // 合集样本（7 话）：章节列表与章节阅读
  const series = await src.comic.loadInfo("415597");
  const seriesEpId = series.chapters ? [...series.chapters.keys()][0] : null;
  const seriesEp = seriesEpId ? await src.comic.loadEp("415597", seriesEpId) : { images: [] };
  check("合集详情与章节阅读",
    series.chapters?.size >= 2 && seriesEp.images.length > 0,
    `${series.chapters?.size} 话 首章 ${seriesEp.images.length} 张`);

  for (const [label, url] of [["首图", ep.images[0]], ["封面", detail.cover]]) {
    const cfg = await src.comic.onImageLoad(url);
    const res = await fetch(url, {
      headers: { ...cfg.headers, Range: "bytes=0-1023" },
    });
    check(`${label}可加载（带防盗链头）`,
      res.status === 200 || res.status === 206,
      `HTTP ${res.status} ${res.headers.get("content-type")}`);
    await res.arrayBuffer();
  }

  console.log(failures ? `\n${failures} 项失败` : "\n全部通过");
  process.exit(failures ? 1 : 0);
}

(mockMode ? runMock() : runReal()).catch((e) => {
  console.error("harness 异常：", e);
  process.exit(1);
});
