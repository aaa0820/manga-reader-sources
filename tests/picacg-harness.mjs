// 哔咔漫画源本地测试 harness：模拟漫读宿主（src/sources/venera.ts）
// 注入的全局 API，加载 ../picacg.js 并跑完整链路。
//
//   node tests/picacg-harness.mjs          真实接口实测到登录墙
//                                          （无账号：游客 401、
//                                          登录提示，不伪造登录）
//   node tests/picacg-harness.mjs --mock   离线 mock 测试（签名、
//                                          登录/重登/退出、分流
//                                          切换、图床竞速、报错映射）
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { createHash, createHmac, randomUUID } from "node:crypto";

const here = dirname(fileURLToPath(import.meta.url));
const code = readFileSync(join(here, "..", "picacg.js"), "utf8");
const mockMode = process.argv.includes("--mock");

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
const Convert = {
  encodeUtf8: (s) => new TextEncoder().encode(s).buffer,
  decodeUtf8: (b) => new TextDecoder().decode(b),
  encodeBase64: (b) => Buffer.from(b).toString("base64"),
  decodeBase64: (s) => Uint8Array.from(Buffer.from(s, "base64")).buffer,
  md5: (b) => Uint8Array.from(createHash("md5").update(Buffer.from(b)).digest()).buffer,
  sha256: (b) => Uint8Array.from(createHash("sha256").update(Buffer.from(b)).digest()).buffer,
  hmacString: (key, value, hash) =>
    createHmac(hash, Buffer.from(key)).update(Buffer.from(value)).digest("hex"),
  hexEncode: (b) => Buffer.from(b).toString("hex"),
};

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
  setCookies() {}, getCookies() { return []; }, deleteCookies() {},
};

function loadSource() {
  const m = code.match(/class\s+([A-Za-z_$][\w$]*)\s+extends\s+ComicSource/);
  if (!m) throw new Error("找不到 class X extends ComicSource");
  const host = {
    ComicSource, Comic, ComicDetails, Cookie, UI, Network, Convert,
    createUuid: () => randomUUID(),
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
let checks = 0;
function check(label, cond, extra = "") {
  checks++;
  console.log(`${cond ? "✓" : "✗"} ${label}${extra ? " — " + extra : ""}`);
  if (!cond) failures++;
}
const resetState = () => {
  for (const k of Object.keys(storedSettings)) delete storedSettings[k];
  for (const k of Object.keys(storedData)) delete storedData[k];
  requestLog.length = 0;
  headerLog.length = 0;
};

/* ---------- mock 接口 ---------- */

const API_KEY = "C69BAF41DA5ABD1FFEDC6D2FEA56B";
const SECRET = "~d}$Q7$eIni=V)9\\RK/P.RM4;9[7|@/CA}b~OW!3?EV`:<>M7pddUBL5n|0/*Cn";
let signatureOk = 0;
let signatureBad = 0;
function verifySignature(url, headers, method) {
  const u = new URL(url);
  const path = u.pathname.replace(/^\//, "") + u.search;
  const raw = (path + headers.time + headers.nonce + method + API_KEY).toLowerCase();
  const expect = createHmac("sha256", SECRET).update(raw).digest("hex");
  if (expect === headers.signature) signatureOk++; else signatureBad++;
}
const comic = (id, title, extra = {}) => ({
  _id: id, title, author: "作者甲", finished: false,
  categories: ["全彩"], tags: ["标签甲"], totalLikes: 123,
  thumb: { fileServer: "https://storage1.picacomic.com", path: `thumb/${id}.jpg` },
  ...extra,
});
const adComic = { _id: "ad1", title: "广告推广", categories: [], tags: [],
  thumb: { fileServer: "https://storage1.picacomic.com", path: "thumb/ad.jpg" } };
const paged = (docs, pages = 1, page = 1) => JSON.stringify({
  code: 200, message: "success",
  data: { comics: { docs, total: docs.length, limit: 20, page, pages } },
});
const flat = (docs) => JSON.stringify({
  code: 200, message: "success", data: { comics: docs },
});
const probeOk = {
  status: 206, body: "x".repeat(1024),
  headers: {
    "content-type": "image/jpeg",
    "content-length": "262144",
    "content-range": "bytes 0-262143/524288",
  },
};

// 可变行为开关（各测试段改）
let channelBlock = {};   // channel -> status
let randomFails = false;
let signedImage = false;

function baseMock(url, headers, method, data) {
  const u = new URL(url);
  if (u.pathname.startsWith("/static/")) return probeOk;
  verifySignature(url, headers, method);
  const channel = headers["app-channel"];
  if (channelBlock[channel]) {
    return { status: channelBlock[channel], body: "blocked" };
  }
  if (u.pathname === "/auth/sign-in") {
    const body = JSON.parse(data);
    if (body.email === "user01" && body.password === "secret123") {
      return { body: JSON.stringify({
        code: 200, message: "success", data: { token: "tok-good" } }) };
    }
    return { status: 400, body: JSON.stringify({
      code: 400, error: "1004", message: "invalid email or password" }) };
  }
  if (headers.authorization !== "tok-good") {
    return { status: 401, body: JSON.stringify({
      code: 401, error: "1005", message: "unauthorized" }) };
  }
  if (u.pathname === "/comics/random") {
    if (randomFails) return { status: 404, body: JSON.stringify({
      code: 404, message: "not found" }) };
    return { body: flat([comic("rand1", "随机甲")]) };
  }
  if (u.pathname === "/comics/leaderboard") {
    return { body: flat([comic("rank-" + u.searchParams.get("tt"), "榜单甲")]) };
  }
  if (u.pathname === "/comics/advanced-search") {
    const body = JSON.parse(data);
    if (body.keyword.includes("不存在")) return { body: paged([], 1) };
    return { body: paged([comic("search1", "搜索甲")], 3,
      Number(u.searchParams.get("page"))) };
  }
  if (u.pathname === "/comics") {
    if (u.searchParams.get("c")) {
      return { body: paged([comic("cat1", "分类甲")], 5) };
    }
    if (u.searchParams.get("a")) {
      return { body: paged([comic("auth1", "作者甲作品")], 1) };
    }
    return { body: paged(
      [comic("new1", "最新甲"), comic("new2", "最新乙"), adComic,
       comic("blk1", "屏蔽甲", { categories: ["重口地帶"] })], 9) };
  }
  let m;
  if ((m = /^\/comics\/([^/]+)\/order\/(\d+)\/pages$/.exec(u.pathname))) {
    const page = Number(u.searchParams.get("page"));
    const doc = (n) => ({ media: {
      fileServer: "https://storage1.picacomic.com",
      path: signedImage ? `p/${n}.jpg?sign=abc` : `p/${n}.jpg`,
    } });
    return { body: JSON.stringify({ code: 200, message: "success",
      data: { pages: { docs: page === 1 ? [doc(1), doc(2)] : [doc(3)],
        total: 3, limit: 2, page, pages: 2 } } }) };
  }
  if ((m = /^\/comics\/([^/]+)\/eps$/.exec(u.pathname))) {
    const page = Number(u.searchParams.get("page"));
    const eps = page === 1
      ? [{ order: 2, title: "第2话", updated_at: "2026-12-01T00:00:00Z" },
         { order: 1, title: "第1话", updated_at: "2026-11-01T00:00:00Z" }]
      : [{ order: 3, title: "第3话", updated_at: "2026-12-10T00:00:00Z" }];
    return { body: JSON.stringify({ code: 200, message: "success",
      data: { eps: { docs: eps, total: 3, limit: 2, page, pages: 2 } } }) };
  }
  if ((m = /^\/comics\/([^/]+)$/.exec(u.pathname))) {
    if (m[1] === "not-exist") {
      return { status: 404, body: JSON.stringify({
        code: 404, message: "comic not found" }) };
    }
    return { body: JSON.stringify({ code: 200, message: "success",
      data: { comic: { ...comic(m[1], "详情甲"),
        description: "简介文字", chineseTeam: "汉化组甲",
        updated_at: "2026-12-15T00:00:00Z" } } }) };
  }
  return { status: 404, body: JSON.stringify({ code: 404, message: "nf" }) };
}

/* ---------- mock 测试 ---------- */

async function mockTests() {
  channelBlock = {}; randomFails = false; signedImage = false;
  resetState();
  mockHandler = baseMock;
  const src = loadSource();
  check("key/version/isAdult", src.key === "picacg"
    && src.version === "1.0.0" && src.isAdult === true);
  const catNames = src.category.parts.flatMap((p) => p.categories);
  check("分类无推荐", !catNames.some((n) => n.includes("推薦") || n.includes("推荐")),
    catNames.slice(0, 5).join("/"));

  // 游客：发现直接登录提示且不发请求；分类真实走 401 墙
  let err = "";
  try { await src.explore[0].load(null); } catch (e) { err = String(e); }
  check("游客发现登录提示不发请求", err.includes("需要登录")
    && requestLog.length === 0, err.slice(0, 60));
  err = "";
  try { await src.categoryComics.load("全彩", "c:全彩", ["dd"], 1); }
  catch (e) { err = String(e); }
  check("游客分类401登录提示带服务器提示", err.includes("401")
    && err.includes("unauthorized") && requestLog.length === 1, err.slice(0, 80));

  // 登录成功：token 保存、密码只发官方接口
  resetState();
  storedSettings.accountUsername = "user01";
  storedSettings.accountPassword = "secret123";
  storedSettings.blockGenres = "重口地帶";
  const src2 = loadSource();
  await src2.login();
  check("登录成功存token", storedData.token === "tok-good");
  check("密码只发官方HTTPS登录接口", headerLog.every((h) =>
    !String(h.data || "").includes("secret123")
    || h.url === "https://picaapi.picacomic.com/auth/sign-in"));

  const explore = await src2.explore[0].load(null);
  const titles = Object.keys(explore);
  check("发现无推荐分区", !titles.some((t) => t.includes("推荐") || t.includes("推薦")),
    titles.join("/"));
  check("发现五分区", ["最新更新", "日榜", "周榜", "月榜", "随机"]
    .every((t) => explore[t]?.length >= 1));
  check("广告+屏蔽词过滤", explore["最新更新"].length === 2
    && explore["最新更新"].every((c) => c.id.startsWith("new")));

  const cat = await src2.categoryComics.load("全彩", "c:全彩", ["ld"], 2);
  check("分类+排序+分页", cat.comics.length === 1 && cat.maxPage === 5
    && requestLog.some((u) => u.includes("page=2&c=%E5%85%A8%E5%BD%A9&s=ld")));
  const byAuthor = await src2.categoryComics.load("作者甲", "a", ["dd"], 1);
  check("作者分类(上游旧param)", byAuthor.comics[0].id === "auth1");
  const rank = await src2.categoryComics.ranking.load("D7", 1);
  check("排行周榜", rank.comics[0].id === "rank-D7");
  const search = await src2.search.load("甲", ["vd"], 1);
  check("搜索+排序+分页", search.comics.length === 1 && search.maxPage === 3
    && headerLog.some((h) => h.url.includes("advanced-search")
      && JSON.parse(h.data).sort === "vd"));
  const empty = await src2.search.load("不存在的漫画", ["dd"], 1);
  check("搜索无结果空列表", empty.comics.length === 0);

  const before = requestLog.length;
  const info = await src2.comic.loadInfo("detail1");
  check("详情+章节order键排序", info.title === "详情甲"
    && [...info.chapters.keys()].join(",") === "1,2,3"
    && info.tags["作者"][0] === "作者甲"
    && info.tags["汉化组"][0] === "汉化组甲");
  await src2.comic.loadInfo("detail1");
  check("详情5分钟缓存", requestLog.length === before + 3,
    `请求增量 ${requestLog.length - before}`);

  // 阅读：分页拉全 + 图床竞速（storage1 慢、s3 快）
  mockHandler = (url, headers, method, data) => {
    if (url.includes("/static/")) {
      return { ...probeOk, delay: url.includes("s3.picacomic") ? 10
        : url.includes("storage1") ? 400 : 200 };
    }
    return baseMock(url, headers, method, data);
  };
  const ep = await src2.comic.loadEp("detail1", "1");
  check("阅读分页拉全3图", ep.images.length === 3, ep.images.join(","));
  check("图床竞速选快并记住", ep.images.every((u) =>
    u.startsWith("https://s3.picacomic.com/static/"))
    && storedData._last_good_image_host === "s3.picacomic.com");
  check("图床探测大Range", headerLog.some((h) =>
    h.url.includes("/static/") && h.headers?.Range === "bytes=0-262143"));
  const imgHead = await src2.comic.onImageLoad(ep.images[0]);
  check("防盗链头", imgHead.headers["User-Agent"] === "okhttp/3.8.1"
    && !!imgHead.headers.Referer);
  check("签名全对", signatureBad === 0 && signatureOk >= 10,
    `ok=${signatureOk} bad=${signatureBad}`);
  check("固定头对齐", headerLog.some((h) => h.url.includes("/comics?")
    && h.headers["api-key"] === API_KEY
    && h.headers.accept === "application/vnd.picacomic.com.v1+json"
    && h.headers["app-channel"] === "2"
    && h.headers["image-quality"] === "original"
    && h.headers.authorization === "tok-good"));

  // 封面竞速：并发逐张共享一次探测
  resetState();
  storedData.token = "tok-good";
  mockHandler = (url, headers, method, data) => {
    if (url.includes("/static/")) {
      if (url.includes("storage-b")) return { status: 503, body: "x" };
      return { ...probeOk, delay: url.includes("s3.picacomic") ? 10 : 300 };
    }
    return baseMock(url, headers, method, data);
  };
  const srcCover = loadSource();
  const thumbs = await Promise.all([1, 2, 3].map((n) =>
    srcCover.comic.onThumbnailLoad(
      `https://storage1.picacomic.com/static/thumb/c${n}.jpg`)));
  check("封面竞速选快图床", thumbs.every((t) =>
    t.url.startsWith("https://s3.picacomic.com/static/thumb/"))
    && storedData._last_good_image_host === "s3.picacomic.com",
    thumbs[0].url);
  const coverProbes = requestLog.filter((u) => u.includes("/static/"));
  check("封面探测共享一次", coverProbes.length === 3
    && new Set(coverProbes.map((u) => new URL(u).hostname)).size === 3,
    coverProbes.join(","));
  await srcCover.comic.onThumbnailLoad(
    "https://storage1.picacomic.com/static/thumb/c9.jpg");
  check("记住图床10分钟不重探",
    requestLog.filter((u) => u.includes("/static/")).length === 3);

  // 封面全失败退回原地址 + 失败缓存
  resetState();
  storedData.token = "tok-good";
  mockHandler = (url, headers, method, data) =>
    url.includes("/static/") ? { status: 503, body: "x" }
      : baseMock(url, headers, method, data);
  const srcCoverFail = loadSource();
  const thumbFail = await srcCoverFail.comic.onThumbnailLoad(
    "https://storage1.picacomic.com/static/thumb/x.jpg");
  check("封面全失败退回原地址",
    thumbFail.url === "https://storage1.picacomic.com/static/thumb/x.jpg");
  const failProbes = requestLog.filter((u) => u.includes("/static/")).length;
  await srcCoverFail.comic.onThumbnailLoad(
    "https://storage1.picacomic.com/static/thumb/y.jpg");
  check("封面失败缓存不反复探测",
    requestLog.filter((u) => u.includes("/static/")).length === failProbes);

  // 正文图床全失败中文报错
  err = "";
  try { await srcCoverFail.comic.loadEp("detail1", "1"); }
  catch (e) { err = String(e); }
  check("图床全失败报错", err.includes("图床均不可用") && err.includes("503"),
    err.slice(0, 80));

  // 签名图片不改写不探测
  resetState();
  storedData.token = "tok-good";
  signedImage = true;
  mockHandler = baseMock;
  const srcSigned = loadSource();
  const epSigned = await srcSigned.comic.loadEp("detail1", "1");
  check("签名图不改写", epSigned.images[0].endsWith("?sign=abc")
    && !requestLog.some((u) => u.includes("/static/")));
  signedImage = false;

  // 登录失败：业务拒绝带服务器提示、不空转分流、不回显密码
  resetState();
  storedSettings.accountUsername = "user01";
  storedSettings.accountPassword = "wrong-pass";
  mockHandler = baseMock;
  const srcBad = loadSource();
  err = "";
  try { await srcBad.login(); } catch (e) { err = String(e); }
  check("登录失败带服务器提示不空转", err.includes("invalid email or password")
    && requestLog.length === 1 && !err.includes("wrong-pass"), err);

  // token 失效自动重登
  resetState();
  storedData.token = "tok-stale";
  storedSettings.accountUsername = "user01";
  storedSettings.accountPassword = "secret123";
  const srcRelogin = loadSource();
  const latest = await srcRelogin.categoryComics.load("最新更新", "latest", ["dd"], 1);
  check("401自动重登后成功", latest.comics.length >= 2
    && storedData.token === "tok-good"
    && headerLog.some((h) => h.url.includes("/auth/sign-in")));

  // 退出后不自动登录
  srcRelogin.logout();
  headerLog.length = 0; requestLog.length = 0;
  const srcOut = loadSource();
  err = "";
  try { await srcOut.categoryComics.load("全彩", "c:全彩", ["dd"], 1); }
  catch (e) { err = String(e); }
  check("退出后不自动登录", err.includes("需要登录")
    && !headerLog.some((h) => h.url.includes("/auth/sign-in")), err.slice(0, 60));

  // 分流 403 自动切换并记住
  resetState();
  storedData.token = "tok-good";
  channelBlock = { "2": 403 };
  const srcCh = loadSource();
  const chCat = await srcCh.categoryComics.load("全彩", "c:全彩", ["dd"], 1);
  check("分流403自动切换记住", chCat.comics.length === 1
    && storedData._last_good_channel === "1");
  headerLog.length = 0;
  await srcCh.categoryComics.load("全彩", "c:全彩", ["dd"], 1);
  check("记住分流优先", headerLog[0]?.headers["app-channel"] === "1");
  channelBlock = {};

  // 404 业务拒绝不空转线路
  resetState();
  storedData.token = "tok-good";
  const src404 = loadSource();
  err = "";
  try { await src404.comic.loadInfo("not-exist"); } catch (e) { err = String(e); }
  check("404中文报错不空转", err.includes("不存在")
    && requestLog.filter((u) => /\/comics\/not-exist$/.test(u)).length === 1,
    err);

  // 发现单分区失败不拖垮整页
  resetState();
  storedData.token = "tok-good";
  randomFails = true;
  const srcPartial = loadSource();
  const partial = await srcPartial.explore[0].load(null);
  check("发现单分区失败容错", !!partial["最新更新"] && !partial["随机"]);
  randomFails = false;

  // 旧上游设置/数据兼容：base_url 镜像、appChannel 3、
  // imageQuality low、account 旧凭证自动重登
  resetState();
  storedSettings.base_url = "https://mirror.example.com/";
  storedSettings.appChannel = "3";
  storedSettings.imageQuality = "low";
  storedData.account = ["user01", "secret123"];
  const srcOld = loadSource();
  check("旧设置兼容解析", srcOld.selectedBase === "https://mirror.example.com"
    && srcOld.selectedChannel === "3" && srcOld.imageQuality === "low");
  const oldLatest = await srcOld.categoryComics.load("最新更新", "latest", ["dd"], 1);
  check("旧account凭证自动登录+镜像读接口", oldLatest.comics.length >= 2
    && headerLog.some((h) => h.url.startsWith("https://mirror.example.com/comics"))
    && headerLog.filter((h) => String(h.data || "").includes("secret123"))
      .every((h) => h.url === "https://picaapi.picacomic.com/auth/sign-in"));
  check("签名全程无误", signatureBad === 0, `ok=${signatureOk} bad=${signatureBad}`);
}

/* ---------- 真实接口实测（到登录墙为止） ---------- */

async function realTests() {
  const src = loadSource();
  console.log("真实模式：无账号，只验证游客登录墙，不伪造登录成功");
  let err = "";
  try { await src.explore[0].load(null); } catch (e) { err = String(e); }
  console.log("发现游客:", err);
  check("真实发现登录提示", err.includes("需要登录") && requestLog.length === 0);

  err = "";
  try { await src.categoryComics.load("全彩", "c:全彩", ["dd"], 1); }
  catch (e) { err = String(e); }
  console.log("分类游客:", err);
  check("真实分类到登录墙401", err.includes("401") && err.includes("unauthorized"));

  err = "";
  try { await src.search.load("test", ["dd"], 1); } catch (e) { err = String(e); }
  console.log("搜索游客:", err);
  check("真实搜索到登录墙401", err.includes("401"));

  err = "";
  try { await src.comic.loadInfo("000000000000000000000000"); }
  catch (e) { err = String(e); }
  console.log("详情游客:", err);
  check("真实详情到登录墙401", err.includes("401"));

  try {
    const site = await fetch("https://manhuabika.com/", {
      headers: { "user-agent": "Mozilla/5.0" },
      signal: AbortSignal.timeout(15000),
    });
    const html = await site.text();
    console.log("官网 manhuabika.com:", site.status,
      (html.match(/<title>([^<]*)<\/title>/) || [])[1] || "");
    check("真实官网可达", site.status === 200 && html.includes("哔咔"));
  } catch (e) {
    check("真实官网可达", false, e.message);
  }
  for (const host of ["storage1.picacomic.com", "s3.picacomic.com",
    "storage-b.picacomic.com"]) {
    try {
      const r = await fetch(`https://${host}/`, {
        headers: { "user-agent": "okhttp/3.8.1" },
        signal: AbortSignal.timeout(10000), redirect: "manual",
      });
      console.log(`图床根路径 ${host}:`, r.status,
        r.headers.get("content-type"));
      await r.arrayBuffer().catch(() => {});
    } catch (e) {
      console.log(`图床根路径 ${host}: 失败 ${e.message}`);
    }
  }
  console.log("未测（无账号）：登录成功、登录后发现/分类/排行/搜索/"
    + "详情/章节/阅读整图、图床同路径互通。");
}

try {
  if (mockMode) await mockTests();
  else await realTests();
} catch (e) {
  console.error("harness 异常:", e);
  failures++;
}
console.log(failures ? `\n${failures}/${checks} 项失败` : `\n全部通过（${checks} 项）`);
process.exit(failures ? 1 : 0);
