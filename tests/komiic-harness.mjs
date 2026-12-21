// Komiic 源本地测试 harness：模拟漫读宿主注入的全局 API，
// 加载 ../komiic.js 并跑完整链路。
//
//   node tests/komiic-harness.mjs          真实接口实测
//   node tests/komiic-harness.mjs --mock   离线 mock 测试
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const here = dirname(fileURLToPath(import.meta.url));
const code = readFileSync(join(here, "..", "komiic.js"), "utf8");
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
};

/* ---------- mock GraphQL ---------- */

const comic = (id, title) => ({
  id: String(id), title, description: title + "简介",
  status: "ONGOING", year: 2023,
  imageUrl: `https://public.komiic.com/comics/hash${id}/cover.jpg`,
  authors: [{ id: "1", name: "作者甲" }],
  categories: [{ id: "2", name: "後宮" }, { id: "8", name: "冒險" }],
  dateUpdated: "2026-12-21T09:52:09Z",
  monthViews: 100, views: 1000, favoriteCount: 10, warnings: [],
});
const list30 = Array.from({ length: 30 }, (_, i) =>
  comic(2000 + i, "作品" + i));
const chapters = [
  { id: "101", serial: "01", type: "chapter", size: 20 },
  { id: "102", serial: "01", type: "book", size: 200 },
  { id: "103", serial: "02", type: "chapter", size: 18 },
];
const tickets = [1, 2, 3].map((i) => ({
  url: `https://img.komiic.com/comics/hash2033/chapter/01/00${i}.jpg`,
  ticket: "ticket-" + i, kid: "kid-" + i,
  width: 822, height: 1200, expiresAt: "2026-12-21T10:24:38Z",
}));

function gql(data) { return { body: JSON.stringify({ data }) }; }

function baseMock(url, headers, method, data) {
  if (url.includes("img.komiic.") || url.includes("public.komiic.")) {
    if (url.includes("img.komiic.")
        && headers["X-Image-Ticket"] !== "ticket-1") {
      return { status: 401, body: "unauthorized" };
    }
    return { status: 200, body: "x".repeat(262144),
      headers: { "content-type": "application/octet-stream",
        "content-length": "262144" } };
  }
  const u = new URL(url);
  if (u.pathname === "/api/login") {
    const body = JSON.parse(data);
    if (body.email === "user@example.com"
        && body.password === "secret123") {
      return { body: JSON.stringify({ token: "tok-abc" }) };
    }
    return { status: 200, body: "" }; // 错密实测回 200 空体
  }
  if (u.pathname !== "/api/query") return { status: 404, body: "" };
  const payload = JSON.parse(data);
  const op = payload.operationName;
  const vars = payload.variables || {};
  switch (op) {
    case "recentUpdate":
      return gql({ recentUpdate: vars.pagination.offset ? list30.slice(0, 5) : list30 });
    case "hotComics":
      return gql({ hotComics: list30 });
    case "comicByCategories":
      return gql({ comicByCategories: [comic(2033, "鶴子的報恩")] });
    case "searchComicAndAuthorQuery":
      return gql({ searchComicsAndAuthors: {
        comics: vars.keyword.includes("zzz") ? [] : [comic(2033, "鶴子的報恩")],
      } });
    case "comicByIds":
      return gql({ comicByIds: vars.comicIds
        .filter((id) => id !== "999999999")
        .map((id) => comic(id, id === "2033" ? "鶴子的報恩" : "相关" + id)) });
    case "chapterByComicId":
      return gql({ chaptersByComicId: vars.comicId === "999999999" ? [] : chapters });
    case "recommendComicById":
      return gql({ recommendComicById: ["3319", "2514"] });
    case "imageTicketsByChapterId":
      return gql({ imageTicketsByChapterId:
        vars.chapterId === "103" ? [] : tickets });
    case "imagesByChapterId":
      return gql({ imagesByChapterId:
        vars.chapterId === "103"
          ? [{ id: "1", kid: "old-kid-1" }] : [] });
    default:
      return { body: JSON.stringify({
        errors: [{ message: "unknown operation" }] }) };
  }
}

const ops = () => headerLog
  .filter((h) => h.url.endsWith("/api/query"))
  .map((h) => JSON.parse(h.data).operationName);

async function runMock() {
  resetState();
  mockHandler = baseMock;
  const src = loadSource();
  check("元信息（key 沿用上游 Komiic）",
    src.key === "Komiic" && src.version === "1.0.0"
    && src.name === "Komiic" && src.isAdult === true);
  check("设置兼容（base_url 上游同名同值 + CHAPTER_FILTER + 账号）",
    src.settings.base_url.default === "https://komiic.cc"
    && src.settings.base_url.options.length === 2
    && src.settings.CHAPTER_FILTER.default === "all"
    && !!src.settings.account && !!src.settings.password);
  check("链接识别",
    src.comic.link.linkToId("https://komiic.com/comic/2033") === "2033"
    && src.comic.link.linkToId(
      "https://komiic.cc/comic/2033/chapter/101/images/all") === "2033");

  const explore = await src.explore[0].load();
  check("发现三榜无推荐分区",
    Object.keys(explore).join() === "最近更新,月排行,綜合排行"
    && explore["最近更新"].length === 12
    && explore["最近更新"][0].id === "2000"
    && explore["最近更新"][0].subTitle === "作者甲");
  check("发现走 recentUpdate/hotComics（不打推荐接口）",
    ops().includes("recentUpdate") && ops().includes("hotComics")
    && !ops().includes("recommendComicById"));

  const cat = await src.categoryComics.load("後宮", "2", ["VIEWS", "END"], 1);
  const catPayload = JSON.parse(headerLog.at(-1).data);
  check("主题分类带排序/状态选项",
    cat.comics.length === 1 && cat.comics[0].id === "2033"
    && catPayload.variables.categoryId.join() === "2"
    && catPayload.variables.pagination.orderBy === "VIEWS"
    && catPayload.variables.pagination.status === "END");
  const page2 = await src.categoryComics.load("最近更新", "recent", [], 2);
  check("分页 maxPage（满页续、不足页停）",
    page2.comics.length === 5 && page2.maxPage === 2);
  const rank = await src.categoryComics.ranking.load("VIEWS", 1);
  check("排行两榜", rank.comics.length === 30 && rank.maxPage === 2
    && src.categoryComics.ranking.options.length === 2);

  const search = await src.search.load("鶴子", [], 1);
  const empty = await src.search.load("zzz不存在", [], 1);
  check("搜索与空结果",
    search.comics.length === 1 && search.maxPage === 1
    && empty.comics.length === 0);

  const info = await src.comic.loadInfo("2033");
  check("详情（简介/作者/标签/状态/年份/相关）",
    info.title === "鶴子的報恩"
    && info.description === "鶴子的報恩简介"
    && info.tags["作者"][0] === "作者甲"
    && info.tags["标签"].join() === "後宮,冒險"
    && info.tags["状态"][0] === "連載中"
    && info.tags["年份"][0] === "2023"
    && info.recommend.length === 2);
  check("章节保持服务器顺序、key/名上游格式",
    [...info.chapters.entries()].map(([k, v]) => k + "=" + v).join()
      === "101=01,102=卷01,103=02");
  const info2 = await src.comic.loadInfo("2033");
  check("详情 5 分钟缓存", info2 === info);

  // 章节筛选设置
  resetState();
  storedSettings.CHAPTER_FILTER = "chapter";
  mockHandler = baseMock;
  const srcFilter = loadSource();
  const infoFilter = await srcFilter.comic.loadInfo("2033");
  check("CHAPTER_FILTER=chapter 只显示章節",
    [...infoFilter.chapters.keys()].join() === "101,103");

  // 正文票据 + 图床竞速选快（img.com 慢、img.cc 快）
  resetState();
  mockHandler = (url, headers, method, data) => {
    if (url.includes("img.komiic.com")) {
      return { ...baseMock(url, headers, method, data), delay: 300 };
    }
    if (url.includes("img.komiic.cc")) {
      return { ...baseMock(url, headers, method, data), delay: 10 };
    }
    return baseMock(url, headers, method, data);
  };
  const src2 = loadSource();
  const ep = await src2.comic.loadEp("2033", "101");
  check("正文票据图片（komiic-ticket 标记沿用上游）",
    ep.images.length === 3
    && ep.images.every((u) => u.startsWith("komiic-ticket:")));
  const img = await src2.comic.onImageLoad(ep.images[0], "2033", "101");
  check("onImageLoad 解票据加头、图床竞速胜出 cc 改写",
    img.url === "https://img.komiic.cc/comics/hash2033/chapter/01/001.jpg"
    && img.headers["X-Image-Ticket"] === "ticket-1"
    && src2.rememberedSuffix("image") === "cc");
  const old = await src2.comic.loadEp("2033", "103");
  check("票据为空退回旧 /api/image 接口",
    old.images.length === 1 && old.images[0].includes("/api/image/old-kid-1"));

  // 封面竞速
  resetState();
  mockHandler = (url, headers, method, data) => {
    if (url.includes("public.komiic.com")) {
      return { ...baseMock(url, headers, method, data), delay: 300 };
    }
    if (url.includes("public.komiic.cc")) {
      return { ...baseMock(url, headers, method, data), delay: 10 };
    }
    return baseMock(url, headers, method, data);
  };
  const src3 = loadSource();
  const thumb = await src3.comic.onThumbnailLoad(
    "https://public.komiic.com/comics/hash2033/cover.jpg");
  check("封面图床大 Range 竞速选快并记住改写",
    thumb.url.includes("public.komiic.cc")
    && src3.rewriteMediaSuffix(
      "https://public.komiic.com/comics/x/cover.jpg", "cover")
      .includes("public.komiic.cc"));

  // 图片 403 换请求头组合（章节 Referer 组合被拦）
  resetState();
  mockHandler = (url, headers, method, data) => {
    if (url.includes("img.komiic.")
        && String(headers.Referer || "").includes("/chapter/")) {
      return { status: 403, body: "forbidden" };
    }
    return baseMock(url, headers, method, data);
  };
  const src4 = loadSource();
  const ep4 = await src4.comic.loadEp("2033", "101");
  check("图片 403 自动换请求头组合",
    ep4.images.length === 3 && src4.rememberedCombo === 1);

  // 域名故障自动切换并记住（.cc 500 → .com）
  resetState();
  mockHandler = (url, headers, method, data) => {
    if (url.startsWith("https://komiic.cc/")) {
      return { status: 500, body: "err" };
    }
    return baseMock(url, headers, method, data);
  };
  const src5 = loadSource();
  const cat5 = await src5.categoryComics.load("後宮", "2", [], 1);
  check("域名故障自动切换并记住",
    cat5.comics.length === 1 && src5.activeBase === "https://komiic.com");

  // 连接提前关闭自动重试
  resetState();
  let flaky = 0;
  mockHandler = (url, headers, method, data) => {
    if (url.includes("/api/query") && flaky++ < 2) {
      return { throw: "socket closed" };
    }
    return baseMock(url, headers, method, data);
  };
  const src6 = loadSource();
  const cat6 = await src6.categoryComics.load("後宮", "2", [], 1);
  check("连接提前关闭自动重试成功", cat6.comics.length === 1);

  // 业务拒绝不换域名、带服务器提示
  resetState();
  mockHandler = (url, headers, method, data) => {
    if (url.includes("/api/query")) {
      return { body: JSON.stringify({
        errors: [{ message: "comic not found in region" }] }) };
    }
    return baseMock(url, headers, method, data);
  };
  const src7 = loadSource();
  let bizErr = "";
  try { await src7.categoryComics.load("後宮", "2", [], 1); } catch (e) {
    bizErr = String(e);
  }
  check("业务拒绝中文报错带服务器提示不空转",
    bizErr.includes("comic not found in region")
    && !bizErr.includes("VPN")
    && requestLog.filter((u) => u.includes("/api/query")).length === 1);

  // 额度用尽 + 已填账号：自动登录重试
  resetState();
  storedSettings.account = "user@example.com";
  storedSettings.password = "secret123";
  let quotaOnce = true;
  mockHandler = (url, headers, method, data) => {
    if (url.includes("/api/query") && quotaOnce
        && !headers.Authorization) {
      quotaOnce = false;
      return { body: JSON.stringify({
        errors: [{ message: "daily image quota exceeded" }] }) };
    }
    return baseMock(url, headers, method, data);
  };
  const src8 = loadSource();
  const cat8 = await src8.categoryComics.load("後宮", "2", [], 1);
  const loginReq = headerLog.find((h) => h.url.includes("/api/login"));
  check("额度用尽自动登录重试、密码只发官方 HTTPS",
    cat8.comics.length === 1
    && loginReq.url.startsWith("https://komiic.cc/")
    && storedData.token === "tok-abc"
    && JSON.stringify(storedData.account)
      === JSON.stringify(["user@example.com", "secret123"]));

  // token 失效 + 上游存的 account：自动重登
  resetState();
  storedData.token = "expired-token";
  storedData.account = ["user@example.com", "secret123"];
  mockHandler = (url, headers, method, data) => {
    if (url.includes("/api/query")
        && headers.Authorization === "Bearer expired-token") {
      return { body: JSON.stringify({
        errors: [{ message: "token is expired" }] }) };
    }
    return baseMock(url, headers, method, data);
  };
  const src9 = loadSource();
  const cat9 = await src9.categoryComics.load("後宮", "2", [], 1);
  check("token 失效用上游存账号自动重登",
    cat9.comics.length === 1 && storedData.token === "tok-abc");

  // 坏 token 无账号：清 token 游客重试
  resetState();
  storedData.token = "bad-token";
  mockHandler = (url, headers, method, data) => {
    if (url.includes("/api/query") && headers.Authorization) {
      return { body: JSON.stringify({
        errors: [{ message: "no token" }] }) };
    }
    return baseMock(url, headers, method, data);
  };
  const src10 = loadSource();
  const cat10 = await src10.categoryComics.load("後宮", "2", [], 1);
  check("坏 token 无账号清掉以游客重试",
    cat10.comics.length === 1 && !storedData.token);

  // 错误账号登录中文报错
  resetState();
  storedSettings.account = "user@example.com";
  storedSettings.password = "wrong";
  mockHandler = baseMock;
  const src11 = loadSource();
  let loginErr = "";
  try { await src11.login(); } catch (e) { loginErr = String(e); }
  check("错误账号登录中文报错", loginErr.includes("登录失败")
    && loginErr.includes("核对邮箱密码"));

  // 退出后不自动登录
  resetState();
  storedSettings.account = "user@example.com";
  storedSettings.password = "secret123";
  mockHandler = (url, headers, method, data) => {
    if (url.includes("/api/query")) {
      return { body: JSON.stringify({
        errors: [{ message: "daily image quota exceeded" }] }) };
    }
    return baseMock(url, headers, method, data);
  };
  const src12 = loadSource();
  src12.logout();
  let quotaErr = "";
  try { await src12.categoryComics.load("後宮", "2", [], 1); } catch (e) {
    quotaErr = String(e);
  }
  check("退出登录后额度报错不自动登录",
    quotaErr.includes("额度已用尽")
    && !requestLog.some((u) => u.includes("/api/login")));

  // 不存在作品 / 章节无图
  resetState();
  mockHandler = baseMock;
  const src13 = loadSource();
  let notFound = "";
  try { await src13.comic.loadInfo("999999999"); } catch (e) {
    notFound = String(e);
  }
  check("不存在作品中文报错不误报网络",
    notFound.includes("不存在") && !notFound.includes("VPN"));
  mockHandler = (url, headers, method, data) => {
    if (url.includes("/api/query")) {
      const op = JSON.parse(data).operationName;
      if (op === "imageTicketsByChapterId") {
        return gql({ imageTicketsByChapterId: [] });
      }
      if (op === "imagesByChapterId") {
        return gql({ imagesByChapterId: [] });
      }
    }
    return baseMock(url, headers, method, data);
  };
  let noImg = "";
  try { await src13.comic.loadEp("2033", "999"); } catch (e) {
    noImg = String(e);
  }
  check("章节无图中文报错带额度提示",
    noImg.includes("没有返回图片") && noImg.includes("额度"));

  // 图床太慢判不可用
  resetState();
  mockHandler = (url, headers, method, data) => {
    if (url.includes("img.komiic.")) {
      return { status: 206, body: "x".repeat(1024), delay: 300,
        headers: { "content-type": "image/jpeg",
          "content-range": "bytes 0-1023/1000000",
          "content-length": "1024" } };
    }
    return baseMock(url, headers, method, data);
  };
  const src14 = loadSource();
  let slowErr = "";
  try { await src14.comic.loadEp("2033", "101"); } catch (e) {
    slowErr = String(e);
  }
  check("图床太慢中文报错（吞吐判不可用）",
    slowErr.includes("图片加载失败") && slowErr.includes("太慢"));
}

/* ---------- 真实接口 ---------- */

async function fetchRetry(url, headers) {
  let last;
  for (let i = 0; i < 4; i++) {
    try {
      const res = await fetch(url, { headers });
      const buf = await res.arrayBuffer();
      return { status: res.status, type: res.headers.get("content-type"),
        bytes: buf.byteLength };
    } catch (e) {
      last = e;
      await new Promise((r) => setTimeout(r, 700));
    }
  }
  throw last;
}

async function runReal() {
  const src = loadSource();
  check("元信息", src.key === "Komiic" && src.version === "1.0.0");
  const explore = await src.explore[0].load();
  for (const [k, v] of Object.entries(explore)) {
    check(`发现「${k}」`, v.length > 0,
      `${v.length} 本，首本 ${v[0]?.title} id=${v[0]?.id}`);
  }
  check("发现无推荐分区",
    !Object.keys(explore).some((k) => k.includes("推荐")));
  const cat = await src.categoryComics.load("後宮", "2", [], 1);
  check("分类後宮", cat.comics.length > 0,
    `${cat.comics.length} 本 maxPage=${cat.maxPage}，首本 ${cat.comics[0]?.title}`);
  const all = await src.categoryComics.load("全部", "0", ["VIEWS", "END"], 1);
  check("分类全部+觀看數+完結", all.comics.length > 0,
    `${all.comics.length} 本，首本 ${all.comics[0]?.title}`);
  for (const opt of ["MONTH_VIEWS", "VIEWS"]) {
    const rank = await src.categoryComics.ranking.load(opt, 1);
    check(`排行${opt}`, rank.comics.length > 0,
      `${rank.comics.length} 本，首本 ${rank.comics[0]?.title}`);
  }
  const first = explore["最近更新"][0];
  const keyword = first.title.slice(0, 3);
  const search = await src.search.load(keyword, [], 1);
  check(`搜索「${keyword}」`, search.comics.length > 0,
    `${search.comics.length} 本，首本 ${search.comics[0]?.title} id=${search.comics[0]?.id}`);

  const info = await src.comic.loadInfo(first.id);
  const epIds = [...info.chapters.keys()];
  check("详情（首本）", info.title === first.title && epIds.length > 0,
    `${epIds.length} 章，首章 ${info.chapters.get(epIds[0])}，末章 ${info.chapters.get(epIds[epIds.length - 1])}，相关 ${info.recommend.length} 本`);
  const ep = await src.comic.loadEp(first.id, epIds[0]);
  check("正文图片（首章票据）", ep.images.length > 0,
    `${ep.images.length} 页`);
  const latest = await src.comic.loadEp(first.id, epIds[epIds.length - 1]);
  check("正文图片（末章游客可读）", latest.images.length > 0,
    `${info.chapters.get(epIds[epIds.length - 1])}，${latest.images.length} 页`);
  const imgCfg = await src.comic.onImageLoad(ep.images[0], first.id, epIds[0]);
  const imgRes = await fetchRetry(imgCfg.url, {
    ...imgCfg.headers, Range: "bytes=0-262143",
  });
  check("正文图可达（带票据头）",
    imgRes.status === 200 || imgRes.status === 206,
    `HTTP ${imgRes.status} ${imgRes.type} ${imgRes.bytes}B ${new URL(imgCfg.url).hostname}`);
  const thumb = await src.comic.onThumbnailLoad(info.cover);
  const coverRes = await fetchRetry(thumb.url, {
    ...thumb.headers, Range: "bytes=0-262143",
  });
  check("封面可达", coverRes.status === 200 || coverRes.status === 206,
    `HTTP ${coverRes.status} ${coverRes.type} ${coverRes.bytes}B ${thumb.url}`);

  let notFound = "";
  try { await src.comic.loadInfo("999999999"); } catch (e) {
    notFound = String(e);
  }
  check("不存在作品中文报错", notFound.includes("不存在"), notFound);

  storedSettings.account = "nobody-zzz@example.com";
  storedSettings.password = "wrongpass123";
  let loginErr = "";
  try { await src.login(); } catch (e) { loginErr = String(e); }
  check("错误账号登录中文报错", loginErr.includes("登录失败"), loginErr);
  console.log("活跃域名:", src.activeBase,
    "图床后缀:", src.rememberedSuffix("image"),
    "封面后缀:", src.rememberedSuffix("cover"));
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
