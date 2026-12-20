// 嬉皮漫画源本地测试 harness：模拟漫读宿主注入的全局 API，
// 加载 ../hipmh.js 并跑完整链路。
//
//   node tests/hipmh-harness.mjs          真实接口实测
//   node tests/hipmh-harness.mjs --mock   离线 mock 测试
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const here = dirname(fileURLToPath(import.meta.url));
const code = readFileSync(join(here, "..", "hipmh.js"), "utf8");
const mockMode = process.argv.includes("--mock");

class Comic {
  constructor(o = {}) { Object.assign(this, o); this.id = String(o.id ?? ""); this.title = String(o.title ?? ""); }
}
class ComicDetails {
  constructor(o = {}) { Object.assign(this, o); }
}
class HtmlDocument {
  constructor() {}
  querySelector() { return null; }
  querySelectorAll() { return []; }
  dispose() {}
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
const headerLog = [];
const Network = {
  async get(url, headers) {
    requestLog.push(url);
    headerLog.push({ url, headers });
    if (mockMode) {
      const r = mockHandler(url, headers);
      if (r.delay) await new Promise((res) => setTimeout(res, r.delay));
      if (r.throw) throw new Error(r.throw);
      return { status: r.status ?? 200, headers: r.headers ?? {}, body: r.body ?? "" };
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

/* ---------- mock 数据构造 ---------- */

const b64u = (s) => Buffer.from(s, "utf8").toString("base64")
  .replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const shortMid = b64u("m:23475");
const item = (n, title) => ({
  mid: `${b64u("m:" + (23000 + n))}-slug-${n}`,
  title,
  vertical_image_url: `/tx/vertical/${n}.webp`,
  author_names: ["作者甲"],
});
const listBody = (items, totalPages = 5) => JSON.stringify({
  code: 200, message: "ok",
  data: { page: 1, per_page: 30, total: 140, total_pages: totalPages, items },
});

// 图片载荷编码（源内解码的逆过程，用于 mock）
const ALPHA_ORIG = "_-9876543210abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ";
const ALPHA_STD = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";
function encodeImages(list) {
  let s = Buffer.from(JSON.stringify(list), "utf8").toString("base64")
    .replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  // 奇数块反转（自逆）
  let blocked = "";
  for (let i = 0, k = 0; i < s.length; i += 7, k++) {
    const chunk = s.substring(i, i + 7);
    blocked += (k % 2) ? chunk.split("").reverse().join("") : chunk;
  }
  s = [...blocked].map((c) => ALPHA_ORIG[ALPHA_STD.indexOf(c)]).join("");
  const n = s.length;
  const a = Math.floor(n / 3);
  const b = Math.floor((n - a) / 2);
  const c = n - a - b;
  const p4 = s.substring(0, a);
  const p1 = s.substring(a, a + b);
  const p2 = s.substring(a + b, a + b + c);
  return "qM9" + p1 + "Vx" + p2 + "pL0" + p4 + "Z7";
}

// 噪声图位置（与源内同公式，mock 里据此插入噪声图）
function noiseIndex(orderId, sid, count) {
  const mul = (x, y) => {
    const xLo = x % 65536, xHi = Math.floor(x / 65536);
    const yLo = y % 65536, yHi = Math.floor(y / 65536);
    const ll = xLo * yLo, lh = xLo * yHi + xHi * yLo, hh = xHi * yHi;
    let low = ll + (lh % 65536) * 65536;
    const carry = Math.floor(low / 4294967296);
    low %= 4294967296;
    return [(hh + Math.floor(lh / 65536) + carry) % 4294967296, low];
  };
  const L = mul(sid, 2654435761);
  const V = mul(count, 2246822507);
  const xHi = (L[0] ^ V[0]) >>> 0, xLo = (L[1] ^ V[1]) >>> 0;
  const b = (((xHi % count) * (4294967296 % count)) % count + (xLo % count)) % count;
  const h = (orderId ^ b) >>> 0;
  return h >= count ? -1 : h;
}

function baseMock(url) {
  if (url.includes(".s3imgs.top/")) {
    // 图床大 Range 探测：206 + 256KB 校验量判可达
    return { status: 206, body: "x".repeat(1024), headers: {
      "content-type": "image/webp",
      "content-length": "262144",
      "content-range": "bytes 0-262143/524288",
    } };
  }
  if (url.includes("/v1/mangas")) {
    return { body: listBody([item(1, "甲漫画"), item(2, "乙漫画")]) };
  }
  if (url.includes("/v1/search")) {
    return { body: JSON.stringify({ code: 200, data: {
      total: 2, total_pages: 1,
      data: [{ id: `${shortMid}-yi-ren`, title: "一人之下",
        vertical_image_url: "/tx/vertical/x.webp",
        authors: [{ name: "米二" }] }],
    } }) };
  }
  if (url.includes("/v1/manga/chapters")) {
    const page = Number(new URL(url).searchParams.get("page"));
    const items = page === 1
      ? [{ hid: `${b64u("m:23475-c:59595")}-${b64u("23475:1.00")}`,
           chapter_number: 1, title: "1.姐姐1" }]
      : [{ hid: `${b64u("m:23475-c:59596")}-${b64u("23475:2.00")}`,
           chapter_number: 2, title: "2.姐姐2" }];
    return { body: JSON.stringify({ code: 200, data: {
      page, per_page: 50, total: 2, total_pages: 2, items } }) };
  }
  if (url.includes("/v1/manga?")) {
    return { body: JSON.stringify({ code: 200, data: {
      title: "一人之下", description: "简介",
      vertical_image_url: "/tx/vertical/x.webp",
      authors: [{ name: "米二" }], categories: [{ name: "国漫" }],
      genres: [{ name: "战斗" }], status: "ongoing", total_chapters: 2,
    } }) };
  }
  if (url.includes("/v2/chapter")) {
    const pics = ["/a/001.webp", "/a/002.webp", "/a/003.webp", "/a/004.webp"];
    const withNoise = pics.slice();
    const idx = noiseIndex(1, 59595, pics.length + 1);
    if (idx >= 0) withNoise.splice(idx, 0, "/noise.webp");
    return { body: JSON.stringify({ code: 200, data: {
      images: encodeImages(withNoise), order_id: 1, sid: 59595, line: 2,
    } }) };
  }
  return { status: 404, body: JSON.stringify({ code: 404, message: "not found" }) };
}

async function runMock() {
  const src = loadSource();
  check("元信息（key 沿用上游 hipmh）",
    src.key === "hipmh" && src.version === "1.0.2" && src.name === "嬉皮漫画",
    `key=${src.key} version=${src.version}`);
  check("设置默认（站点 m / 接口 hipapi1 / 图片自动）",
    src.settings.siteHost.default === "m.hipmh.com"
    && src.settings.apiHost.default === "hipapi1.s3file.top"
    && src.settings.imageLine.default === "auto"
    && src.settings.apiHost.options.length === 2);

  mockHandler = baseMock;
  const explore = await src.explore[0].load(null);
  const parts = Object.entries(explore).map(([t, l]) => `${t}:${l.length}`);
  check("发现页分区（无推荐）",
    explore["人气榜"]?.length > 0 && explore["最近更新"]?.length > 0
    && !("推荐" in explore), parts.join(" "));
  check("列表 id 为短 mid、封面拼 CDN",
    explore["人气榜"][0].id === b64u("m:23001")
    && explore["人气榜"][0].cover.startsWith("https://cover.s3imgs.top/"));

  const cate = await src.categoryComics.load("武侠", "genre:39", [], 1);
  check("题材分类", cate.comics.length === 2 && cate.maxPage === 5);
  const random = await src.categoryComics.load("随机漫画", "random", [], 1);
  check("随机漫画入口", random.comics.length === 2 && random.maxPage === 1);
  const ranking = await src.categoryComics.ranking.load("popular", 1);
  check("排行（人气榜）", ranking.comics.length === 2);
  const search = await src.search.load("一人", [], 1);
  check("搜索（id 短 mid）",
    search.comics.length === 1 && search.comics[0].id === shortMid);

  requestLog.length = 0;
  const detail = await src.comic.loadInfo(`${shortMid}-yi-ren-zhi-xia`);
  check("详情+章节分页拉全",
    detail.title === "一人之下" && detail.chapters.size === 2
    && detail.tags["作者"]?.[0] === "米二",
    `章节=${detail.chapters.size}`);
  const before = requestLog.length;
  await src.comic.loadInfo(shortMid);
  check("详情缓存命中不发请求", requestLog.length === before);

  const epId = [...detail.chapters.keys()][0];
  const ep = await src.comic.loadEp(shortMid, epId);
  check("阅读图（解码+剔噪声+线路2图床）",
    ep.images.length === 4
    && ep.images[0] === "https://hip-cf-1.s3imgs.top/a/001.webp"
    && !ep.images.some((u) => u.includes("noise")),
    ep.images.join(" "));

  // 接口域名自动切换并记住
  const src2 = loadSource();
  mockHandler = (url) => url.includes("hipapi1.")
    ? { status: 403, body: "<html>Just a moment</html>" }
    : baseMock(url);
  const switched = await src2.categoryComics.load("人气榜", "popular", [], 1);
  check("接口域名 403 自动切换备用并记住",
    switched.comics.length === 2
    && storedData["_last_good_api_host"] === "hipapi.s3file.top");

  // 业务 401 中文报错不换域名
  mockHandler = () => ({ status: 401,
    body: JSON.stringify({ code: 401, message: "unauthorized" }) });
  let err = "";
  try { await src2.comic.loadEp(shortMid, epId); } catch (e) { err = String(e); }
  check("需登录/VIP 中文报错", err.includes("需要登录或 VIP"), err);

  // 404 中文报错
  mockHandler = () => ({ status: 404,
    body: JSON.stringify({ code: 404, message: "Chapter not found" }) });
  err = "";
  try { await src2.comic.loadEp(shortMid, epId); } catch (e) { err = String(e); }
  check("章节不存在中文报错", err.includes("不存在"), err);

  // 全部域名失败中文报错
  const src3 = loadSource();
  mockHandler = () => ({ throw: "network down" });
  err = "";
  try { await src3.categoryComics.load("人气榜", "popular", [], 1); }
  catch (e) { err = String(e); }
  check("全部接口域名失败中文报错", err.includes("已自动尝试"), err);

  // 图床竞速：tx-1 小请求能通但大 Range 慢（1.5 秒下完
  // 校验量，旧错峰探测会先选中它），cf-1 快（0.1 秒）；
  // 同时竞速应选 cf-1，且探测请求带大 Range
  const imgHeaders = {
    "content-type": "image/webp",
    "content-length": "262144",
    "content-range": "bytes 0-262143/524288",
  };
  const line1Mock = (url) => {
    if (url.includes("hip-tx-1.s3imgs.top")) {
      return { delay: 1500, status: 206, body: "x".repeat(1024),
        headers: imgHeaders };
    }
    if (url.includes("hip-cf-1.s3imgs.top")) {
      return { delay: 100, status: 206, body: "x".repeat(1024),
        headers: imgHeaders };
    }
    if (url.includes("-s1.s3imgs.top")) {
      // s1 图床对 tx 路径回 404（真实实测）
      return { status: 404, body: "" };
    }
    if (url.includes("/v2/chapter")) {
      const r = baseMock(url);
      const j = JSON.parse(r.body);
      j.data.line = 1;
      return { body: JSON.stringify(j) };
    }
    return baseMock(url);
  };
  // 旧版（1 字节探测）记住的 tx-1 记录应被版本化 key 失效
  storedData["_last_good_image_host"] = "https://hip-tx-1.s3imgs.top";
  storedData["_last_good_image_host_for"] = "auto";
  delete storedData["_last_good_image_host_v2"];
  delete storedData["_last_good_image_host_v2_for"];
  const src4 = loadSource();
  mockHandler = line1Mock;
  requestLog.length = 0;
  headerLog.length = 0;
  const epSwitched = await src4.comic.loadEp(shortMid, epId);
  const probedHosts = requestLog.filter((u) => u.includes(".s3imgs.top/"));
  const probeRanges = headerLog
    .filter((h) => h.url.includes(".s3imgs.top/"))
    .map((h) => h.headers?.Range);
  check("tx 慢 cf 快时同时竞速选 cf、旧记住记录失效重探",
    epSwitched.images.length === 4
    && epSwitched.images.every((u) => u.startsWith("https://hip-cf-1.s3imgs.top/"))
    && storedData["_last_good_image_host_v2"] === "https://hip-cf-1.s3imgs.top"
    && storedData["_last_good_image_host_v2_for"] === "auto"
    && probedHosts.some((u) => u.includes("hip-tx-1."))
    && probedHosts.some((u) => u.includes("hip-cf-1."))
    && probeRanges.every((r) => r === "bytes=0-262143"),
    `${epSwitched.images[0]} 探测=${probedHosts.length} Range=${probeRanges[0]}`);
  requestLog.length = 0;
  await src4.comic.loadEp(shortMid, epId);
  check("记住的图床短期内直接用不重探",
    !requestLog.some((u) => u.includes(".s3imgs.top/")));
  const src5 = loadSource();
  requestLog.length = 0;
  const epRemembered = await src5.comic.loadEp(shortMid, epId);
  check("新实例重新竞速验证图床（不盲信记住记录）",
    epRemembered.images[0].startsWith("https://hip-cf-1.s3imgs.top/")
    && requestLog.some((u) => u.includes("hip-cf-1."))
    && requestLog.some((u) => u.includes("hip-tx-1.")));

  // 吞吐太慢判不可用：tx 只下到 32KB/2MB 用了 2 秒，
  // 整图预计远超宿主 30 秒超时；其余图床 404 时报错带太慢
  const srcSlow = loadSource();
  mockHandler = (url) => {
    if (url.includes("hip-tx-1.s3imgs.top")) {
      return { delay: 2000, status: 206, body: "x".repeat(1024),
        headers: { "content-type": "image/webp",
          "content-length": "32768",
          "content-range": "bytes 0-32767/2097152" } };
    }
    if (url.includes(".s3imgs.top/")) return { status: 404, body: "" };
    return line1Mock(url);
  };
  err = "";
  try { await srcSlow.comic.loadEp(shortMid, epId); }
  catch (e) { err = String(e); }
  check("吞吐太慢判图床不可用并报错说明",
    err.includes("下载太慢") && err.includes("hip-tx-1.s3imgs.top"), err);

  // 手动选线路1（tx）慢于 cf 时也自动换
  delete storedData["_last_good_image_host_v2"];
  delete storedData["_last_good_image_host_v2_for"];
  storedSettings.imageLine = "1";
  const src6 = loadSource();
  mockHandler = line1Mock;
  const epManual = await src6.comic.loadEp(shortMid, epId);
  check("手动线路1慢于 CF 自动换图床",
    epManual.images.every((u) => u.startsWith("https://hip-cf-1.s3imgs.top/"))
    && storedData["_last_good_image_host_v2_for"] === "1");
  delete storedSettings.imageLine;

  // 全部图床不可达中文报错
  delete storedData["_last_good_image_host_v2"];
  delete storedData["_last_good_image_host_v2_for"];
  const src7 = loadSource();
  mockHandler = (url) => url.includes(".s3imgs.top/")
    ? { throw: "connection timed out" } : line1Mock(url);
  err = "";
  try { await src7.comic.loadEp(shortMid, epId); } catch (e) { err = String(e); }
  check("全部图床不可达中文报错",
    err.includes("已自动尝试 4 个图床") && err.includes("hip-tx-1.s3imgs.top")
    && err.includes("VPN"), err);

  const imgCfg = await src.comic.onImageLoad("https://hip-tx-1.s3imgs.top/a/001.webp");
  check("图片带 Referer 与移动 UA",
    imgCfg.headers.Referer === "https://m.hipmh.com/"
    && imgCfg.headers["User-Agent"].includes("Mobile"));

  console.log(failures ? `\n${failures} 项失败` : "\n全部通过");
  process.exit(failures ? 1 : 0);
}

/* ---------- 真实接口实测 ---------- */

async function runReal() {
  const src = loadSource();
  console.log(`源：${src.name} key=${src.key} version=${src.version} baseUrl=${src.baseUrl}`);

  const explore = await src.explore[0].load(null);
  const parts = Object.entries(explore).map(([t, l]) => `${t}:${l.length}`);
  check("发现页分区（无推荐）",
    Object.keys(explore).length >= 3 && !("推荐" in explore), parts.join(" "));
  const first = explore["人气榜"][0];
  console.log(`  首本：《${first.title}》id=${first.id}`);

  const hot = await src.categoryComics.load("人气榜", "popular", [], 1);
  check("人气榜", hot.comics.length > 0,
    `${hot.comics.length} 本 maxPage=${hot.maxPage}`);
  const latest = await src.categoryComics.load("最近更新", "updated", [], 1);
  check("最近更新", latest.comics.length > 0, `${latest.comics.length} 本`);
  const genre = await src.categoryComics.load("武侠", "genre:39", [], 1);
  check("题材（武侠）", genre.comics.length > 0, `${genre.comics.length} 本`);
  const zone = await src.categoryComics.load("国漫", "category:2", [], 1);
  check("分区（国漫）", zone.comics.length > 0, `${zone.comics.length} 本`);
  const random = await src.categoryComics.load("随机漫画", "random", [], 1);
  check("随机漫画", random.comics.length > 0, `${random.comics.length} 本`);
  const ranking = await src.categoryComics.ranking.load("popular", 1);
  check("排行（人气榜）", ranking.comics.length > 0, `${ranking.comics.length} 本`);
  const search = await src.search.load("一人之下", [], 1);
  check("搜索「一人之下」", search.comics.length > 0,
    `${search.comics.length} 本 maxPage=${search.maxPage} 首本《${search.comics[0]?.title}》`);

  const detail = await src.comic.loadInfo(first.id);
  check("详情", !!detail.title && !!detail.cover && detail.chapters.size > 0,
    `《${detail.title}》章节=${detail.chapters.size} 标签=${JSON.stringify(detail.tags)}`);
  const epId = [...detail.chapters.keys()][0];
  const ep = await src.comic.loadEp(first.id, epId);
  check("首章阅读图", ep.images.length > 0,
    `${ep.images.length} 张 首图 ${ep.images[0]}`);

  for (const [label, url] of [["首图", ep.images[0]], ["封面", detail.cover]]) {
    const cfg = await src.comic.onImageLoad(url);
    const res = await fetch(url, {
      headers: { ...cfg.headers, Range: "bytes=0-1023" },
    });
    check(`${label}可加载`, res.status === 200 || res.status === 206,
      `HTTP ${res.status} ${res.headers.get("content-type")}`);
    await res.arrayBuffer();
  }

  // 各候选图床同路径可达性（s1 对 tx 路径 404 属预期，探测会跳过）
  const firstPath = ep.images[0].replace(/^https:\/\/[^/]+/, "");
  const hostResults = [];
  for (const host of ["hip-tx-1.s3imgs.top", "hip-cf-1.s3imgs.top",
    "hip-tx-s1.s3imgs.top", "hip-cf-s1.s3imgs.top"]) {
    try {
      const res = await fetch(`https://${host}${firstPath}`, {
        headers: { Range: "bytes=0-0", Referer: "https://m.hipmh.com/" },
      });
      hostResults.push(`${host}=${res.status}`);
      await res.arrayBuffer();
    } catch (e) {
      hostResults.push(`${host}=ERR`);
    }
  }
  check("候选图床探测（至少两个可达）",
    hostResults.filter((r) => r.endsWith("=206") || r.endsWith("=200")).length >= 2,
    hostResults.join(" "));

  // tx/cf 首图整图下载耗时（模拟宿主图片管线整图下载）
  for (const host of ["hip-tx-1.s3imgs.top", "hip-cf-1.s3imgs.top"]) {
    const t0 = Date.now();
    try {
      const res = await fetch(`https://${host}${firstPath}`, {
        headers: { Referer: "https://m.hipmh.com/" },
      });
      const buf = await res.arrayBuffer();
      const ms = Date.now() - t0;
      check(`整图下载 ${host}`, res.status === 200 && buf.byteLength > 0,
        `HTTP ${res.status} ${Math.round(buf.byteLength / 1024)}KB ${ms}ms `
        + `${Math.round(buf.byteLength / Math.max(1, ms))}KB/s`);
    } catch (e) {
      check(`整图下载 ${host}`, false, String(e));
    }
  }

  console.log(failures ? `\n${failures} 项失败` : "\n全部通过");
  process.exit(failures ? 1 : 0);
}

(mockMode ? runMock() : runReal()).catch((e) => {
  console.error("harness 异常：", e);
  process.exit(1);
});
