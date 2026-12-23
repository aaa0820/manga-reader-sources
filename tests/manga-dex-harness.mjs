// MangaDex 源本地测试 harness：模拟漫读宿主注入的全局 API，
// 加载 ../manga_dex.js 并跑完整链路。
//
//   node tests/manga-dex-harness.mjs          真实接口实测
//   node tests/manga-dex-harness.mjs --mock   离线 mock 测试
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const here = dirname(fileURLToPath(import.meta.url));
const code = readFileSync(join(here, "..", "manga_dex.js"), "utf8");
const mockMode = process.argv.includes("--mock");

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
let nodeDown = false;
const requestLog = [];
const headerLog = [];
async function send(method, url, headers, data) {
  requestLog.push(url);
  headerLog.push(headers ?? {});
  if (mockMode) {
    const r = mockHandler(url, headers, method, data);
    if (r.delay) await new Promise((res) => setTimeout(res, r.delay));
    if (r.throw) throw new Error(r.throw);
    return { status: r.status ?? 200, headers: r.headers ?? {}, body: r.body ?? "" };
  }
  const res = await fetch(url, {
    method, headers, body: data, redirect: "manual",
  });
  return {
    status: res.status,
    headers: Object.fromEntries(res.headers),
    body: await res.text(),
  };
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
    ComicSource, Comic, ComicDetails, Cookie, UI, Network,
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
  nodeDown = false;
};

/* ---------- mock 数据 ---------- */

const manga = (i) => ({
  id: `00000000-0000-4000-8000-${String(i).padStart(12, "0")}`,
  type: "manga",
  attributes: {
    title: { zh: `作品${i}`, en: `Work ${i}` },
    altTitles: [{ ja: `作品${i}日文` }],
    description: { zh: `简介${i}` },
    status: "ongoing",
    contentRating: "safe",
    tags: [{
      id: "391b0423-d847-456f-aff0-8b0cfc03066b",
      attributes: { name: { en: "Action" }, group: "genre" },
    }],
    availableTranslatedLanguages: i === 30 ? ["en"] : ["zh", "en"],
    createdAt: "2024-01-01T00:00:00+00:00",
    updatedAt: "2026-12-20T00:00:00+00:00",
  },
  relationships: [
    { id: "a1", type: "author", attributes: { name: "作者甲" } },
    { id: "c1", type: "cover_art", attributes: { fileName: `cover${i}.jpg` } },
  ],
});
const chapter = (i, lang, num, extra = {}) => ({
  id: `11111111-1111-4111-8111-${String(i).padStart(12, "0")}`,
  type: "chapter",
  attributes: {
    volume: "1", chapter: String(num), title: `标题${num}`,
    translatedLanguage: lang, externalUrl: null, pages: 20,
    publishAt: "2026-12-20T00:00:00+00:00", ...extra,
  },
  relationships: [{
    id: "g1", type: "scanlation_group",
    attributes: { name: "汉化组甲" },
  }],
});

function installMock() {
  mockHandler = (url, headers) => {
    const u = new URL(url);
    // 图片探测：大 Range 回 206
    if (nodeDown && u.hostname === "node.example.net") {
      return { status: 404, body: "" };
    }
    if (u.pathname.includes("/covers/")
      || u.pathname.includes("/data/")
      || u.pathname.includes("/data-saver/")) {
      return {
        status: 206,
        headers: {
          "content-type": "image/jpeg",
          "content-range": "bytes 0-262143/524288",
          "content-length": "262144",
        },
        body: "x".repeat(1024),
      };
    }
    if (u.pathname === "/manga") {
      return {
        body: JSON.stringify({
          result: "ok", total: 65,
          data: Array.from({ length: 30 }, (_, i) => manga(i + 1)),
        }),
      };
    }
    if (/^\/manga\/[0-9a-f-]{36}$/.test(u.pathname)) {
      return { body: JSON.stringify({ result: "ok", data: manga(1) }) };
    }
    if (/^\/manga\/[0-9a-f-]{36}\/feed$/.test(u.pathname)) {
      if (u.pathname.includes(manga(2).id)) {
        const hasLang = u.search.includes("translatedLanguage");
        return { body: JSON.stringify(hasLang
          ? { result: "ok", total: 0, data: [] }
          : { result: "ok", total: 1, data: [chapter(9, "en", 1)] }) };
      }
      const offset = Number(u.searchParams.get("offset") || 0);
      if (offset > 0) {
        return { body: JSON.stringify({ result: "ok", total: 4, data: [] }) };
      }
      return {
        body: JSON.stringify({
          result: "ok", total: 4,
          data: [
            chapter(1, "zh", 1),
            chapter(2, "zh", 1), // 同话另一组
            chapter(3, "zh-hk", 2),
            chapter(4, "zh", 3, {
              externalUrl: "https://example.com", pages: 0,
            }),
          ],
        }),
      };
    }
    if (u.pathname.startsWith("/statistics/manga/")) {
      const id = u.pathname.split("/").pop();
      return {
        body: JSON.stringify({
          result: "ok",
          statistics: { [id]: { rating: { average: 8.4 }, follows: 12345 } },
        }),
      };
    }
    if (u.pathname.startsWith("/at-home/server/")) {
      return {
        body: JSON.stringify({
          result: "ok",
          baseUrl: "https://node.example.net",
          chapter: {
            hash: "abc123",
            data: ["1.png", "2.png", "3.png"],
            dataSaver: ["1.jpg", "2.jpg", "3.jpg"],
          },
        }),
      };
    }
    return { status: 404, body: JSON.stringify({ result: "error" }) };
  };
}

async function runMock() {
  installMock();
  resetState();
  const src = loadSource();
  check("key 沿用官方 manga_dex", src.key === "manga_dex");
  check("默认语言简中+繁中",
    JSON.stringify(src.languages()) === '["zh","zh-hk"]');
  check("默认过滤成人",
    JSON.stringify(src.contentRatings()) === '["safe","suggestive"]');

  const explore = await src.explore[0].load();
  check("发现三分区", ["最近更新", "热门", "评分"]
    .every((t) => explore[t]?.length === 12));
  check("发现请求带语言+分级过滤", requestLog.some((u) =>
    u.includes("availableTranslatedLanguage[]=zh")
    && u.includes("contentRating[]=safe")
    && !u.includes("pornographic")));
  check("封面 uploads 域名",
    explore["最近更新"][0].cover.startsWith(
      "https://uploads.mangadex.org/covers/"));

  const cat = await src.categoryComics.load(
    "动作", "391b0423-d847-456f-aff0-8b0cfc03066b",
    ["popular", "ongoing"], 2);
  check("分类标签+分页", cat.comics.length === 29 && cat.maxPage === 3);
  check("分类请求带标签/状态/offset", requestLog.some((u) =>
    u.includes("includedTags[]=391b0423")
    && u.includes("status[]=ongoing")
    && u.includes("offset=30")));

  const rank = await src.categoryComics.ranking.load("rating", 1);
  check("排行评分", rank.comics.length === 29
    && requestLog.some((u) => u.includes("order[rating]=desc")));

  const search = await src.search.load("作品", ["popular", ""], 1);
  check("搜索标题", search.comics.length === 29
    && requestLog.some((u) =>
      u.includes("title=" + encodeURIComponent("作品"))));
  const tagSearch = await src.search.load("tag:动作", [], 1);
  check("搜索 tag: 语法", tagSearch.comics.length === 29);

  check("列表剔除无中文章节作品",
    !search.comics.some((c) => c.id === manga(30).id));
  const fb = await src.comic.loadInfo(manga(2).id);
  check("无简繁章节退回全部语言",
    fb.chapters.get("英文")?.size === 1
    && fb.tags["章节语言"]?.[0].includes("全部语言"));
  const info = await src.comic.loadInfo(manga(1).id);
  check("详情标题/作者/标签中文", info.title === "作品1"
    && info.subtitle === "作者甲"
    && info.tags["标签"].includes("动作")
    && info.tags["状态"][0] === "连载中");
  check("详情评分换算五星", Math.abs(info.stars - 4.2) < 0.01);
  const zhGroup = info.chapters.get("简体中文");
  const hkGroup = info.chapters.get("繁体中文");
  check("章节按语言分组+外链剔除",
    zhGroup?.size === 2 && hkGroup?.size === 1);
  check("同话多组带组名区分",
    [...zhGroup.values()].some((t) => t.includes("汉化组甲")));

  const ep = await src.comic.loadEp(manga(1).id, chapter(1, "zh", 1).id);
  check("阅读原图 3 页", ep.images.length === 3
    && ep.images[0].includes("/data/abc123/1.png"));
  check("正文图优先 at-home 节点不改写 uploads",
    ep.images.every((u) => u.startsWith("https://node.example.net/")));
  check("全部请求应用 UA（浏览器 UA 被 edge 拦）",
    headerLog.length > 0 && headerLog.every((h) =>
      (h["User-Agent"] ?? "").startsWith("MangaReader/")));
  check("loginUserAgent 与请求 UA 一致",
    src.loginUserAgent === src.imageCombos()[0]["User-Agent"]
    && src.loginUserAgent === src.apiHeaders()["User-Agent"]);
  const cfg = src.comic.onImageLoad(ep.images[0]);
  check("onImageLoad 带 Referer+失败兜底",
    cfg.headers.Referer === "https://mangadex.org/"
    && cfg.url === ep.images[0]
    && typeof cfg.onLoadFailed === "function"
    && cfg.onLoadFailed().url.includes("/data-saver/"));
  // 旧版记住的 uploads 域名不能改写正文图
  storedData["_last_good_image_host"] =
    "https://uploads.mangadex.org";
  const cfgPoisoned = src.comic.onImageLoad(ep.images[0]);
  check("旧记住 uploads 不改写正文图",
    cfgPoisoned.url === ep.images[0]);
  delete storedData["_last_good_image_host"];
  // at-home 节点不可用才退 uploads
  nodeDown = true;
  const epFallback = await src.comic.loadEp(
    manga(1).id, chapter(1, "zh", 1).id);
  check("节点不可用退 uploads 兜底",
    epFallback.images[0].startsWith(
      "https://uploads.mangadex.org/data/abc123/"));
  nodeDown = false;

  storedSettings.image_quality = "Compressed";
  const epSaver = await src.comic.loadEp(
    manga(1).id, chapter(1, "zh", 1).id);
  check("dataSaver 开关", epSaver.images[0]
    .includes("/data-saver/abc123/1.jpg"));
  delete storedSettings.image_quality;

  storedSettings.content_rating = "all";
  check("成人分级可开", src.contentRatings().includes("pornographic"));
  storedSettings.language = "en";
  check("语言可改英文",
    JSON.stringify(src.languages()) === '["en"]');
  resetState();

  // challenge 识别
  mockHandler = () => ({
    status: 302,
    headers: { location: "https://mangadex.org/edge/challenge?src=x" },
    body: "",
  });
  let challengeMsg = "";
  try { await src.search.load("x", [], 1); } catch (e) { challengeMsg = String(e); }
  check("edge 验证中文报错", challengeMsg.includes("人机验证"));

  // 429 / 404
  mockHandler = () => ({ status: 429, body: "" });
  let msg429 = "";
  try { await src.search.load("x", [], 1); } catch (e) { msg429 = String(e); }
  check("429 限流中文报错", msg429.includes("限流"));
  mockHandler = () => ({
    status: 404,
    body: JSON.stringify({
      result: "error",
      errors: [{ title: "not_found", detail: "Manga not found" }],
    }),
  });
  let msg404 = "";
  try { await src.comic.loadInfo(manga(9).id); } catch (e) { msg404 = String(e); }
  check("404 带服务器提示", msg404.includes("Manga not found"));
}

async function runReal() {
  resetState();
  const src = loadSource();
  try {
    const r = await src.loadList({
      orderKey: "latestUploadedChapter", page: 1,
    });
    check("真实接口最近更新", r.comics.length > 0,
      `${r.comics.length} 本，首本 ${r.comics[0]?.title}`);
    const first = r.comics[0];
    const info = await src.comic.loadInfo(first.id);
    const groups = [...info.chapters.entries()];
    check("真实详情+章节", groups.some(([, g]) => g.size > 0),
      groups.map(([k, g]) => `${k}:${g.size}`).join(" "));
    const epId = [...groups[0][1].keys()][0];
    const ep = await src.comic.loadEp(first.id, epId);
    check("真实 at-home 图片", ep.images.length > 0,
      `${ep.images.length} 页 ${ep.images[0]}`);
    // 整图实抓首图
    const res = await fetch(ep.images[0], {
      headers: src.imageCombos()[0],
    });
    const buf = await res.arrayBuffer();
    check("真实首图整图下载", res.status === 200 && buf.byteLength > 10240,
      `HTTP ${res.status} ${Math.round(buf.byteLength / 1024)}KB`);
  } catch (e) {
    console.log("✗ 真实接口未通：" + String(e));
    console.log("（应用 UA 下本机应可通；仍失败多半出口 IP 被拦）");
    failures++;
  }
}

if (mockMode) await runMock(); else await runReal();
console.log(failures ? `\n${failures} 项失败` : "\n全部通过");
process.exit(failures ? 1 : 0);
