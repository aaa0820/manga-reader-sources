// 禁漫天堂源本地测试 harness：模拟漫读宿主（src/sources/venera.ts）
// 注入的全局 API，加载 ../jm.js 并跑完整链路。
//
//   node tests/jm-harness.mjs          真实接口实测（发现→热门→
//                                       最近更新→分类→排行→搜索→
//                                       详情→章节→图片/解扰条带数）
//   node tests/jm-harness.mjs --mock   离线 mock 测试（纯 JS AES
//                                       解密、域名自动切换、旧设置
//                                       兼容、类别屏蔽、解扰脚本
//                                       条带顺序、报错映射）
//
// 注意：宿主 Convert.decryptAesEcb 在漫读里是 unsupported 占位，
// 这里同样模拟成抛错，验证源内纯 JS AES 解密不依赖宿主。
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { createHash, createCipheriv } from "node:crypto";

const here = dirname(fileURLToPath(import.meta.url));
const code = readFileSync(join(here, "..", "jm.js"), "utf8");
const mockMode = process.argv.includes("--mock");

/* ---------- 宿主 API 模拟（与 venera.ts instantiate 一致） ---------- */

class Comic {
  constructor(o = {}) {
    Object.assign(this, o);
    this.id = String(o.id ?? "");
    this.title = String(o.title ?? "");
  }
}
class ComicDetails {
  constructor(o = {}) { Object.assign(this, o); }
}

const Convert = {
  encodeUtf8: (s) => new TextEncoder().encode(s).buffer,
  decodeUtf8: (b) => new TextDecoder().decode(b),
  encodeBase64: (b) => Buffer.from(b).toString("base64"),
  decodeBase64: (s) => Uint8Array.from(Buffer.from(s, "base64")).buffer,
  md5: (b) => Uint8Array.from(
    createHash("md5").update(Buffer.from(b)).digest()).buffer,
  hexEncode: (b) => Buffer.from(b).toString("hex"),
  // 漫读宿主现状：不支持，源必须自己解
  decryptAesEcb: () => { throw new Error("unsupported: Convert.decryptAesEcb"); },
};

const storedSettings = {};
const storedData = {};
class ComicSource {
  name = ""; key = ""; version = ""; minAppVersion = ""; url = "";
  loadSetting(k) {
    if (k in storedSettings && storedSettings[k] != null) {
      return storedSettings[k];
    }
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
    return {
      status: res.status,
      headers: Object.fromEntries(res.headers),
      body: await res.text(),
    };
  },
};

function loadSource() {
  const m = code.match(/class\s+([A-Za-z_$][\w$]*)\s+extends\s+ComicSource/);
  if (!m) throw new Error("找不到 class X extends ComicSource");
  const host = {
    ComicSource, Comic, ComicDetails, Network, Convert,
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

/* ---------- mock API 响应构造（AES-256-ECB 加密信封） ---------- */

const md5hex = (s) => createHash("md5").update(s).digest("hex");

function encryptData(plain, secret) {
  const key = Buffer.from(md5hex(secret), "utf8"); // 32 字节
  const cipher = createCipheriv("aes-256-ecb", key, null);
  return Buffer.concat([
    cipher.update(Buffer.from(plain, "utf8")), cipher.final(),
  ]).toString("base64");
}

// 按请求头 tokenparam 里的 time 加密，模拟真实接口
function apiResponse(headers, payload) {
  const time = String(headers.tokenparam || "").split(",")[0];
  return {
    body: JSON.stringify({
      code: 200,
      data: encryptData(JSON.stringify(payload), `${time}185Hcomic3PAPP7R`),
    }),
  };
}

const comicItem = (id, title, category = "同人", sub = "漢化") => ({
  id, name: title, author: "作者甲", description: "简介",
  category: { title: category }, category_sub: { title: sub },
});
const listPayload = (items, total = 160) => ({ content: items, total });

function defaultMock(url, headers) {
  if (url.includes("newsvr-2025.txt")) {
    return {
      body: encryptData(JSON.stringify({
        Server: ["www.remote1.example.com", "www.remote2.example.com"],
      }), "diosfjckwpqpdfjkvnqQjsik"),
    };
  }
  if (url.includes("/setting?")) {
    return apiResponse(headers, { img_host: "https://cdn-msp.example.net" });
  }
  if (url.includes("/promote")) {
    return apiResponse(headers, [
      { title: "站長推薦", type: "promote", id: 1,
        content: [comicItem(900, "推荐本子")] },
      { title: "小說", type: "novels", id: 2,
        content: [comicItem(901, "小说")] },
      { title: "最新更新", type: "category_id", id: 3, slug: "0",
        content: [comicItem(902, "分区本子")] },
    ]);
  }
  if (url.includes("/categories/filter")) {
    if (url.includes("c=doujin")) {
      return apiResponse(headers,
        listPayload([comicItem(4, "分类本子", "同人", "漢化"),
          comicItem(5, "韩漫本子", "韓漫", "")]));
    }
    if (url.includes("o=mv&")) {
      return apiResponse(headers,
        listPayload([comicItem(1, "热门本子"), comicItem(2, "热门二")]));
    }
    if (url.includes("o=mr")) {
      return apiResponse(headers,
        listPayload([comicItem(3, "最新本子")]));
    }
    return apiResponse(headers,
      listPayload([comicItem(4, "分类本子", "同人", "漢化"),
        comicItem(5, "韩漫本子", "韓漫", "")]));
  }
  if (url.includes("/week/filter")) {
    return apiResponse(headers, { list: [comicItem(6, "每週本子")] });
  }
  if (url.includes("/week")) {
    return apiResponse(headers,
      { categories: [{ id: 99, time: "2026-12-20" }] });
  }
  if (url.includes("/search?")) {
    return apiResponse(headers,
      listPayload([comicItem(7, "搜索本子")], 80));
  }
  if (url.includes("/album?id=100")) {
    return apiResponse(headers, {
      name: "详情本子", author: ["作者甲"], description: "这是简介",
      tags: ["标签甲"], works: [], actors: [], total_views: 12345,
      addtime: 1766000000,
      series: [
        { id: 500002, name: "", sort: 2 },
        { id: 500001, name: "第一話", sort: 1 },
      ],
      related_list: [comicItem(8, "相关本子")],
    });
  }
  if (url.includes("/album?id=200")) {
    return apiResponse(headers, {
      name: "单话本子", author: [], description: "", tags: [],
      series: [], related_list: [],
    });
  }
  if (url.includes("/chapter?id=500001")) {
    return apiResponse(headers, {
      images: ["00001.webp", "00002.webp", "00003.gif"],
    });
  }
  if (url.includes("/chapter?id=200")) {
    return apiResponse(headers, { images: ["00001.jpg"] });
  }
  return { status: 500, body: "" };
}

async function runMock() {
  const src = loadSource();
  check("元信息（key 沿用官方 jm）",
    src.key === "jm" && src.name === "禁漫天堂"
    && src.version === "1.0.0" && src.isAdult === true,
    `key=${src.key} version=${src.version}`);

  const domainDef = src.settings.apiDomain;
  check("域名下拉 8 条、默认线路1",
    domainDef.type === "select" && domainDef.options.length === 8
    && domainDef.default === "www.cdnhjk.net"
    && src.selectedHost === "www.cdnhjk.net", src.selectedHost);
  check("图片分流/屏蔽词/刷新设置存在",
    src.settings.imageStream.default === "1"
    && src.settings.blockGenres.type === "input"
    && src.settings.refreshDomainsOnStart.default === true);

  // 旧官方源设置兼容：apiDomain 存值是线路序号
  storedSettings.apiDomain = "3";
  check("旧官方源 apiDomain=\"3\" 映射线路3",
    loadSource().selectedHost === "www.cdnaspa.cc");
  storedSettings.apiDomain = "null";
  check("写坏的域名设置回退默认",
    loadSource().selectedHost === "www.cdnhjk.net");
  delete storedSettings.apiDomain;

  // 纯 JS AES 解密 + 域名自动切换：默认域名 403、第二个成功
  requestLog.length = 0;
  mockHandler = (url, headers) => {
    if (url.includes("cdnhjk") && url.includes("/categories/filter")) {
      return { status: 403, body: "blocked" };
    }
    return defaultMock(url, headers);
  };
  const hot = await src.categoryComics.load("热门", "popular", [], 1);
  check("纯 JS AES 解密 + 域名自动切换（403 后第二个成功）",
    hot.comics.length === 2 && hot.comics[0].title === "热门本子"
    && hot.maxPage === 2 && src.activeHost === "www.cdnutc.cc"
    && storedData._last_good_domain === "www.cdnutc.cc",
    `active=${src.activeHost} 首本《${hot.comics[0]?.title}》`);
  check("封面 URL 按图床拼 _3x4.jpg",
    /\/media\/albums\/1_3x4\.jpg$/.test(hot.comics[0].cover),
    hot.comics[0].cover);

  // 后台刷新：远端域名列表 + 图片域名（等微任务/定时器跑完）
  await new Promise((res) => setTimeout(res, 50));
  check("后台刷新远端域名列表并缓存",
    Array.isArray(storedData._remote_domains)
    && storedData._remote_domains[0] === "www.remote1.example.com",
    JSON.stringify(storedData._remote_domains));
  check("后台刷新图片域名并缓存",
    storedData._img_host === "https://cdn-msp.example.net",
    storedData._img_host);

  // 记住成功域名：下一次直接用 cdnutc.cc
  requestLog.length = 0;
  mockHandler = defaultMock;
  const latest = await src.categoryComics.load("最近更新", "latest", [], 1);
  check("记住成功域名后续直接用",
    latest.comics.length === 1
    && requestLog[0].includes("cdnutc.cc"), requestLog[0]);

  // 发现页：热门/最近更新在前，推荐与 novels 分区被过滤
  const explore = await src.explore[0].load(null);
  check("发现页无推荐分区",
    explore["热门"]?.length === 2 && explore["最近更新"]?.length === 1
    && explore["最新更新"]?.length === 1
    && !("站長推薦" in explore) && !("小說" in explore),
    Object.keys(explore).join("/"));

  // 分类 / 每週必看 / 排行 / 搜索
  const cate = await src.categoryComics.load("同人", "doujin", ["mv"], 1);
  check("分类（doujin + 排序选项）", cate.comics.length === 2);
  const weekly = await src.categoryComics.load("每週必看", "weekly", [], 1);
  check("每週必看（最新一期日漫）",
    weekly.comics.length === 1 && weekly.maxPage === 1);
  const ranking = await src.categoryComics.ranking.load("mv_w", 1);
  check("排行榜（周排行走分类接口）", ranking.comics.length >= 1);
  const search = await src.search.load("搜索 本子", ["mr"], 1);
  check("搜索", search.comics.length === 1 && search.maxPage === 1
    && requestLog.some((u) => u.includes("search_query=")
      && u.includes("+")), requestLog.at(-1));

  // 类别屏蔽（对齐 Mihon：空格分隔、// 注释、全等匹配）
  storedSettings.blockGenres = "韓漫 cos // 注释部分";
  const filtered = await src.categoryComics.load("同人", "doujin", ["mv"], 1);
  check("类别屏蔽剔除韓漫本子",
    filtered.comics.length === 1
    && filtered.comics[0].title === "分类本子");
  delete storedSettings.blockGenres;

  // 详情：多章节排序、缓存、单话
  requestLog.length = 0;
  const detail = await src.comic.loadInfo("jm100");
  check("详情（jm 前缀、章节按 sort 排序、标签）",
    detail.title === "详情本子" && detail.chapters.size === 2
    && [...detail.chapters.keys()][0] === "500001"
    && detail.chapters.get("500002") === "第2話"
    && detail.tags.get("標籤")?.[0] === "标签甲",
    [...detail.chapters.entries()].map(([k, v]) => `${k}:${v}`).join(" "));
  const albumRequests = requestLog.filter((u) => u.includes("/album")).length;
  await src.comic.loadInfo("100");
  check("详情 5 分钟缓存（第二次不发请求）",
    requestLog.filter((u) => u.includes("/album")).length === albumRequests);
  const single = await src.comic.loadInfo("200");
  check("单话详情章节 id = album id",
    single.chapters.size === 1 && single.chapters.get("200") === "第1話");

  // 阅读页图片
  const ep = await src.comic.loadEp("100", "500001");
  check("章节图片 URL 拼接",
    ep.images.length === 3
    && ep.images[0].endsWith("/media/photos/500001/00001.webp"),
    ep.images[0]);

  // 解扰条带数算法边界
  check("scrambleNum：<220980 不乱序",
    src.scrambleNum("https://x/media/photos/220979/00001.webp", 220979) === 0);
  check("scrambleNum：220980~268849 固定 10",
    src.scrambleNum("https://x/media/photos/220980/00001.webp", 220980) === 10
    && src.scrambleNum("https://x/media/photos/268849/00001.webp", 268849) === 10);
  const expectNum = (epId, name, mod) => {
    const h = md5hex(epId.toString() + name);
    return (h.charCodeAt(h.length - 1) % mod) * 2 + 2;
  };
  check("scrambleNum：268850~421925 按 md5 %10",
    src.scrambleNum("https://x/media/photos/300000/00001.webp", 300000)
      === expectNum(300000, "00001", 10));
  check("scrambleNum：>=421926 按 md5 %8（.jpg 文件名截取正确）",
    src.scrambleNum("https://x/media/photos/500001/00001.jpg", 500001)
      === expectNum(500001, "00001", 8));
  check("scrambleNum：GIF 不解扰",
    src.scrambleNum("https://x/media/photos/500001/00003.gif", 500001) === 0);

  // onImageLoad 声明 modifyImage + descrambleNum；封面不声明
  const cfg = src.comic.onImageLoad(ep.images[0], "100", "500001");
  const num = expectNum(500001, "00001", 8);
  check("onImageLoad 带 modifyImage 脚本与 descrambleNum",
    cfg.descrambleNum === num
    && typeof cfg.modifyImage === "string"
    && cfg.modifyImage.includes(`const num = ${num}`)
    && cfg.headers.Referer === "https://localhost/",
    `num=${num}`);
  const gifCfg = src.comic.onImageLoad(ep.images[2], "100", "500001");
  const thumbCfg = src.comic.onThumbnailLoad(detail.cover);
  check("GIF 与封面不声明 modifyImage",
    !gifCfg.modifyImage && !thumbCfg.modifyImage
    && !!thumbCfg.headers["User-Agent"]);

  // modifyImage 脚本条带顺序：height=103, num=10（余数并入最后一条）
  const script = src.comic.onImageLoad(
    "https://x/media/photos/220980/00001.webp", "1", "220980").modifyImage;
  const strips = [];
  const fakeImage = { width: 800, height: 103 };
  const Image = {
    empty: (w, h) => ({
      width: w, height: h,
      fillImageRangeAt: (dx, dy, srcImg, sx, sy, w2, h2) => {
        strips.push({ dy, sy, h: h2 });
      },
    }),
  };
  const modifyImage = new Function("Image",
    `${script}\nreturn modifyImage;`)(Image);
  modifyImage(fakeImage);
  const expectStrips = [];
  {
    const blockSize = Math.floor(103 / 10);
    const remainder = 103 % 10;
    let y = 0;
    for (let i = 9; i >= 0; i--) {
      const start = i * blockSize;
      const h = blockSize + (i === 9 ? remainder : 0);
      expectStrips.push({ dy: y, sy: start, h });
      y += h;
    }
  }
  check("modifyImage 条带逆序拼接（含余数条）",
    JSON.stringify(strips) === JSON.stringify(expectStrips),
    JSON.stringify(strips.slice(0, 3)));

  // 401 需登录：中文报错且不换域名刷屏
  delete storedData._last_good_domain;
  delete storedData._last_good_domain_for;
  delete storedData._remote_domains;
  const src2 = loadSource();
  src2._refreshStarted = true; // 关后台刷新，请求计数干净
  requestLog.length = 0;
  mockHandler = () => ({
    status: 401,
    body: JSON.stringify({ code: 401, errorMsg: "請先登入會員" }),
  });
  let err = "";
  try { await src2.comic.loadInfo("999"); } catch (e) { err = String(e); }
  check("401 给中文需登录说明且不刷域名",
    err.includes("需要登录") && requestLog.length === 1, err);

  // 全部域名失败：中文报错带尝试数
  mockHandler = () => ({ status: 500, body: "" });
  err = "";
  try {
    await src2.categoryComics.load("最近更新", "latest", [], 1);
  } catch (e) { err = String(e); }
  check("全部域名失败中文报错", err.includes("已自动尝试"), err);

  console.log(failures ? `\n${failures} 项失败` : "\n全部通过");
  process.exit(failures ? 1 : 0);
}

/* ---------- 真实接口实测 ---------- */

function imageSize(buf) {
  // PNG
  if (buf.length > 24 && buf[0] === 0x89 && buf[1] === 0x50) {
    return [buf.readUInt32BE(16), buf.readUInt32BE(20), "png"];
  }
  // GIF
  if (buf.length > 10 && buf.toString("ascii", 0, 3) === "GIF") {
    return [buf.readUInt16LE(6), buf.readUInt16LE(8), "gif"];
  }
  // WebP VP8X
  if (buf.length > 30 && buf.toString("ascii", 0, 4) === "RIFF"
    && buf.toString("ascii", 8, 12) === "WEBP"
    && buf.toString("ascii", 12, 16) === "VP8X") {
    const w = 1 + (buf[24] | (buf[25] << 8) | (buf[26] << 16));
    const h = 1 + (buf[27] | (buf[28] << 8) | (buf[29] << 16));
    return [w, h, "webp"];
  }
  // WebP VP8L（无损）：14 位宽高打包在签名后
  if (buf.length > 25 && buf.toString("ascii", 0, 4) === "RIFF"
    && buf.toString("ascii", 12, 16) === "VP8L") {
    const bits = buf.readUInt32LE(21);
    return [(bits & 0x3fff) + 1, ((bits >> 14) & 0x3fff) + 1, "webp"];
  }
  // WebP VP8（有损）：帧头 14 位宽高
  if (buf.length > 30 && buf.toString("ascii", 0, 4) === "RIFF"
    && buf.toString("ascii", 12, 16) === "VP8 ") {
    return [buf.readUInt16LE(26) & 0x3fff,
      buf.readUInt16LE(28) & 0x3fff, "webp"];
  }
  // JPEG SOF0/SOF2
  if (buf.length > 4 && buf[0] === 0xff && buf[1] === 0xd8) {
    let i = 2;
    while (i + 9 < buf.length) {
      if (buf[i] !== 0xff) { i++; continue; }
      const marker = buf[i + 1];
      const len = buf.readUInt16BE(i + 2);
      if (marker === 0xc0 || marker === 0xc2) {
        return [buf.readUInt16BE(i + 7), buf.readUInt16BE(i + 5), "jpeg"];
      }
      i += 2 + len;
    }
  }
  return [0, 0, "unknown"];
}

async function runReal() {
  const src = loadSource();
  console.log(`源：${src.name} key=${src.key} version=${src.version} `
    + `默认域名=${src.selectedHost} 图床=${src.imageHost}`);

  const explore = await src.explore[0].load(null);
  const parts = Object.entries(explore)
    .map(([t, list]) => `${t}:${list.length}`);
  check("发现页分区（热门/最近更新在前，无推荐）",
    explore["热门"]?.length > 0 && explore["最近更新"]?.length > 0
    && !Object.keys(explore).some((t) => /推薦|推荐/.test(t)),
    parts.join(" "));
  console.log(`  生效域名=${src.activeHost} 图床=${src.imageHost}`);
  const first = explore["最近更新"][0];
  console.log(`  首本：《${first.title}》id=${first.id}`);

  const hot = await src.categoryComics.load("热门", "popular", [], 1);
  check("热门（日排行）", hot.comics.length > 0,
    `${hot.comics.length} 本 maxPage=${hot.maxPage}`);
  const latest = await src.categoryComics.load("最近更新", "latest", [], 1);
  check("最近更新", latest.comics.length > 0,
    `${latest.comics.length} 本 maxPage=${latest.maxPage}`);
  const cate = await src.categoryComics.load("同人", "doujin", ["mr"], 1);
  check("分类（同人）", cate.comics.length > 0, `${cate.comics.length} 本`);
  const ranking = await src.categoryComics.ranking.load("mv_w", 1);
  check("排行榜（周排行）", ranking.comics.length > 0,
    `${ranking.comics.length} 本`);
  const weekly = await src.categoryComics.load("每週必看", "weekly", [], 1);
  check("每週必看", weekly.comics.length > 0, `${weekly.comics.length} 本`);
  const search = await src.search.load("禁漫漢化組", ["mr"], 1);
  check("搜索「禁漫漢化組」", search.comics.length > 0,
    `${search.comics.length} 本 maxPage=${search.maxPage}`);

  const detail = await src.comic.loadInfo(first.id);
  check("详情", !!detail.title && !!detail.cover,
    `《${detail.title}》章节=${detail.chapters?.size} `
    + `标签=${JSON.stringify(Object.fromEntries(detail.tags || []))}`);
  const epId = [...detail.chapters.keys()][0];
  const ep = await src.comic.loadEp(first.id, epId);
  check("章节图片列表", ep.images.length > 0,
    `epId=${epId} ${ep.images.length} 张 首图 ${ep.images[0]}`);

  // 首图与封面可加载 + 尺寸 + 解扰条带数
  for (const [label, url, imgEpId] of [
    ["首图", ep.images[0], epId],
    ["封面", detail.cover, null],
  ]) {
    const cfg = imgEpId
      ? src.comic.onImageLoad(url, first.id, imgEpId)
      : src.comic.onThumbnailLoad(url);
    const res = await fetch(url, { headers: cfg.headers });
    const buf = Buffer.from(await res.arrayBuffer());
    const [w, h, fmt] = imageSize(buf);
    check(`${label}可加载`, res.status === 200 && w > 0,
      `HTTP ${res.status} ${fmt} ${w}x${h} ${buf.length} 字节`
      + (imgEpId ? ` descrambleNum=${cfg.descrambleNum ?? 0}` : ""));
  }
  const cfg = src.comic.onImageLoad(ep.images[0], first.id, epId);
  check("首图解扰声明（modifyImage 脚本）",
    Number(epId) < 220980 || cfg.descrambleNum > 1
      && cfg.modifyImage.includes(`const num = ${cfg.descrambleNum}`),
    `epId=${epId} num=${cfg.descrambleNum ?? 0}`);

  // 远端域名列表后台刷新结果
  await new Promise((res) => setTimeout(res, 1000));
  console.log(`  远端域名列表：${JSON.stringify(storedData._remote_domains)}`
    + ` 图片域名缓存：${storedData._img_host}`);

  console.log(failures ? `\n${failures} 项失败` : "\n全部通过");
  process.exit(failures ? 1 : 0);
}

(mockMode ? runMock() : runReal()).catch((e) => {
  console.error("harness 异常：", e);
  process.exit(1);
});
