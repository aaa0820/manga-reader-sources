// vomic漫源本地测试 harness：模拟漫读宿主注入的全局 API，
// 加载 ../vomic.js 并跑完整链路。
//
//   node tests/vomic-harness.mjs          真实接口实测
//   node tests/vomic-harness.mjs --mock   离线 mock 测试
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const here = dirname(fileURLToPath(import.meta.url));
const code = readFileSync(join(here, "..", "vomic.js"), "utf8");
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

/* ---------- 签名复算（与 Mihon SignInterceptor 一致） ---------- */

function expectedSign(params, timestamp) {
  const payload = Object.entries(params)
    .filter(([, v]) => String(v) !== "")
    .sort(([a], [b]) => (a < b ? -1 : 1))
    .map(([k, v]) => `${k}=${v}`).join("&");
  const encoded = Buffer.from(`${payload}${timestamp}hhhasda`, "utf8")
    .toString("base64");
  const data = `${encoded}${timestamp}hhhasda`;
  const key = Buffer.from("hhhasda", "utf8");
  const rotl = (x, n) => ((x << n) | (x >>> (32 - n))) | 0;
  let hash = -1640531527;
  for (const b of key) hash = rotl(hash ^ (b & 0xff), 7);
  Buffer.from(data, "utf8").forEach((byte, i) => {
    const k = key[i % key.length] & 0xff;
    const mix = i % 2 === 0 ? k * 8 : k >> 1;
    hash = rotl(hash ^ (byte & 0xff), 5) ^ mix;
  });
  for (const b of key) hash = rotl(hash ^ ((b & 0xff) * 16), 9);
  return (hash >>> 0).toString(16).padStart(8, "0");
}

/* ---------- mock 数据 ---------- */

const comic = (id, title) => ({
  id, name: title, intro: title + "简介",
  cover: `https://cdm.vomicer.com/hash${id}?sign=abc&t=1797849696&imageMogr2/thumbnail/576x/format/webp/quality/75`,
  author: "作者甲", process: "连载中", tags: "摇滚",
  cat: [{ id: 13, name: "百合" }], tag: [{ name: "摇滚" }],
  likes_num: 10, view_num: 100, region: "日本",
  creativity: "汉化", dis_type: "条漫",
  process_at: "2026-12-20 10:00:00",
});
const list20 = Array.from({ length: 20 }, (_, i) => comic(1000 + i, "作品" + i));
const detail = {
  ...comic(12607, "我在意的人不是异性"),
  chapter_list: [{
    values: [
      { id: 103, name: "第3话", car_id: 12607, group_name: "正篇", sort: "3.00" },
      { id: 102, name: "第2话", car_id: 12607, group_name: "正篇", sort: "2.00" },
      { id: 101, name: "第1话", car_id: 12607, group_name: "正篇", sort: "1.00" },
      { id: 201, name: "特典", car_id: 12607, group_name: "特典", sort: "-9998.00" },
    ],
  }],
};

function baseMock(url, headers, method, data) {
  if (url.includes("cdm.vomicer.com")) {
    return { status: 206, body: "x".repeat(262144),
      headers: { "content-type": "image/webp",
        "content-length": "262144",
        "content-range": "bytes 0-262143/677396" } };
  }
  const u = new URL(url);
  if (u.pathname.endsWith("/login")) {
    const body = JSON.parse(data);
    if (body.identity === "user@example.com"
        && body.password === "secret123") {
      return { body: JSON.stringify({ code: 200, token: "tok-abc" }) };
    }
    return { body: JSON.stringify(
      { code: 400, message: "账号未注册，请先注册" }) };
  }
  if (u.pathname.endsWith("c/getChapterInfo")) {
    if (headers.Authorization !== "Bearer tok-abc") {
      return { status: 401,
        body: JSON.stringify({ message: "Unauthenticated." }) };
    }
    return { body: JSON.stringify({ code: 200, data: {
      img_list: [1, 2, 3].map((i) => ({
        url: `https://cdm.vomicer.com/p${i}.jpg?sign=x&t=1&imageMogr2/format/webp/quality/75`,
      })),
    } }) };
  }
  if (u.pathname.endsWith("c/getCartoonInfoV1")) {
    if (u.searchParams.get("car_id") === "404404") {
      return { body: JSON.stringify(
        { code: 404, message: "漫画不存在" }) };
    }
    return { body: JSON.stringify({ code: 200, data: detail }) };
  }
  if (u.pathname.endsWith("c/getDetailRecommendList")) {
    return { body: JSON.stringify(
      { code: 200, data: [comic(2001, "相关一")] }) };
  }
  if (u.pathname.endsWith("c/getUpdateBook")) {
    return { body: JSON.stringify({ code: 200, data: list20.slice(0, 15) }) };
  }
  if (u.pathname.endsWith("c/getCartoonList")) {
    return { body: JSON.stringify({ code: 200, data: list20 }) };
  }
  return { status: 404, body: "not found" };
}

async function mockTests() {
  resetState();
  mockHandler = baseMock;
  const src = loadSource();
  check("key 沿用上游 vomic", src.key === "vomic");
  check("名称 vomic漫", src.name === "vomic漫");

  // 发现页无推荐分区
  const explore = await src.explore[0].load();
  const titles = Object.keys(explore);
  check("发现分区", JSON.stringify(titles)
    === JSON.stringify(["热门漫画", "最近更新", "最新上架", "已完结"]),
    titles.join("/"));
  check("发现无推荐", !titles.some((t) => t.includes("推荐")));
  check("封面原图剥离 imageMogr2",
    explore["热门漫画"][0].cover
      === "https://cdm.vomicer.com/hash1000?sign=abc&t=1797849696",
    explore["热门漫画"][0].cover);

  // 签名头复算
  const signed = headerLog.find((h) => h.url.includes("getCartoonList"));
  const u = new URL(signed.url);
  const params = Object.fromEntries(u.searchParams);
  check("签名头 s 复算一致",
    signed.headers.s === expectedSign(params, signed.headers.t),
    signed.headers.s);
  check("App 请求头", signed.headers.platform === "android"
    && signed.headers.name === "pics");

  // 分类/排行/搜索
  const cat = await src.categoryComics.load("百合", "cat:13",
    ["hot_value", ""], 1);
  check("题材分类", cat.comics.length === 20 && cat.maxPage === 2);
  check("分类参数 cat_id",
    requestLog.some((x) => x.includes("cat_id=13")));
  const rank = await src.categoryComics.ranking.load("hot_value", 1);
  check("排行", rank.comics.length === 20);
  const search = await src.search.load("作品", [], 1);
  check("搜索", search.comics.length === 20
    && requestLog.some((x) => x.includes("keyword=")));

  // 详情分组+升序+缓存
  requestLog.length = 0;
  const info = await src.comic.loadInfo("12607");
  check("详情标题", info.title === "我在意的人不是异性");
  const groups = [...info.chapters.keys()];
  check("章节分组", JSON.stringify(groups)
    === JSON.stringify(["正篇", "特典"]), groups.join("/"));
  check("组内升序+ep_ key",
    JSON.stringify([...info.chapters.get("正篇").keys()])
      === JSON.stringify(["ep_101", "ep_102", "ep_103"]));
  check("相关作品", info.recommend.length === 1);
  const before = requestLog.filter(
    (x) => x.includes("getCartoonInfoV1")).length;
  await src.comic.loadInfo("12607");
  check("详情 5 分钟缓存", requestLog.filter(
    (x) => x.includes("getCartoonInfoV1")).length === before);

  // 游客读正文：中文登录提示，不发正文请求
  let err = "";
  try { await src.comic.loadEp("12607", "ep_101"); } catch (e) { err = String(e.message || e); }
  check("游客正文中文登录提示", err.includes("需要登录"), err);

  // 错误账号：带服务器提示
  err = "";
  try { await src.login("nobody@example.com", "wrong"); } catch (e) { err = String(e.message || e); }
  check("错账号报错带服务器提示",
    err.includes("账号未注册"), err);

  // 登录后读正文
  storedSettings.account = "user@example.com";
  storedSettings.password = "secret123";
  await src.login();
  check("登录 token 存本机", storedData.token === "tok-abc");
  const ep = await src.comic.loadEp("12607", "ep_101");
  check("正文图片", ep.images.length === 3
    && ep.images[0].endsWith("sign=x&t=1"), ep.images[0]);
  const imgCfg = await src.comic.onImageLoad(ep.images[0], "12607", "ep_101");
  check("正文图请求头", !!imgCfg.headers["User-Agent"]);

  // token 失效自动重登
  storedData.token = "stale";
  const ep2 = await src.comic.loadEp("12607", "ep_102");
  check("401 自动重登", ep2.images.length === 3
    && storedData.token === "tok-abc");

  // 退出后不自动登录
  src.logout();
  err = "";
  try { await src.comic.loadEp("12607", "ep_101"); } catch (e) { err = String(e.message || e); }
  check("退出后不自动登录", err.includes("需要登录"), err);

  // 业务拒绝不误报网络（不存在的作品）
  resetState();
  mockHandler = baseMock;
  const src2 = loadSource();
  err = "";
  try { await src2.comic.loadInfo("404404"); } catch (e) { err = String(e.message || e); }
  check("不存在报错带服务器提示",
    err.includes("漫画不存在") && !err.includes("加载失败"), err);

  // 域名失败自动切换：自填镜像 403 -> 官方成功并记住
  resetState();
  storedSettings.api_host = "mirror.example.com";
  mockHandler = (url, headers, method, data) => {
    if (url.includes("mirror.example.com")) {
      return { status: 403, body: "blocked" };
    }
    return baseMock(url, headers, method, data);
  };
  const src3 = loadSource();
  const r = await src3.categoryComics.load("热门漫画", "hot", [], 1);
  check("镜像失败自动换官方", r.comics.length === 20);
  check("成功域名记住",
    storedData._last_good_base === "https://api.vomicmh.com",
    storedData._last_good_base);

  // 图片 403 换请求头组合
  resetState();
  storedSettings.account = "user@example.com";
  storedSettings.password = "secret123";
  let imgCalls = 0;
  mockHandler = (url, headers, method, data) => {
    if (url.includes("cdm.vomicer.com")) {
      imgCalls++;
      if (imgCalls === 1) return { status: 403, body: "forbidden" };
      return baseMock(url, headers, method, data);
    }
    return baseMock(url, headers, method, data);
  };
  const src4 = loadSource();
  const ep3 = await src4.comic.loadEp("12607", "ep_101");
  check("图片 403 换组合成功", ep3.images.length === 3 && imgCalls >= 2);
  check("胜出组合记住", storedData._last_good_image_combo != null);

  // 全部域名失败中文报错
  resetState();
  mockHandler = () => ({ throw: "connect ECONNREFUSED" });
  const src5 = loadSource();
  err = "";
  try { await src5.categoryComics.load("热门漫画", "hot", [], 1); } catch (e) { err = String(e.message || e); }
  check("全失败中文报错", err.includes("加载失败"), err);

  // 链接解析
  check("linkToId 详情",
    src.comic.link.linkToId("https://www.vomicmh.com/detail/12607")
      === "12607");
  check("linkToId 章节",
    src.comic.link.linkToId("https://www.vomicmh.com/chapter/12607/101")
      === "12607|ep_101");
}

async function realTests() {
  const src = loadSource();
  const explore = await src.explore[0].load();
  for (const [title, comics] of Object.entries(explore)) {
    console.log(`发现 ${title}: ${comics.length} 本, 首本《${comics[0]?.title}》`);
    check(`发现 ${title} 有内容`, comics.length > 0);
  }
  const first = explore["热门漫画"][0];
  const cat = await src.categoryComics.load("百合", "cat:13",
    ["hot_value", ""], 1);
  console.log(`分类 百合: ${cat.comics.length} 本`);
  check("分类有内容", cat.comics.length > 0);
  const rank = await src.categoryComics.ranking.load("hot_value", 1);
  check("排行有内容", rank.comics.length > 0);
  const search = await src.search.load(first.title.slice(0, 4), [], 1);
  console.log(`搜索「${first.title.slice(0, 4)}」: ${search.comics.length} 本`);
  check("搜索有结果", search.comics.length > 0);

  const info = await src.comic.loadInfo(first.id);
  const chapterCount = info.chapters instanceof Map
    && [...info.chapters.values()].every((v) => v instanceof Map)
    ? [...info.chapters.values()].reduce((n, m) => n + m.size, 0)
    : info.chapters.size;
  console.log(`详情《${info.title}》章节 ${chapterCount}, 相关 ${info.recommend?.length}`);
  check("详情有章节", chapterCount > 0);

  // 封面可达（大 Range 探测组合）
  const thumb = await src.comic.onThumbnailLoad(info.cover);
  const coverRes = await fetch(thumb.url, {
    headers: { ...thumb.headers, Range: "bytes=0-262143" },
  });
  const coverBuf = Buffer.from(await coverRes.arrayBuffer());
  console.log(`封面 HTTP ${coverRes.status} ${coverBuf.length} bytes ${coverRes.headers.get("content-type")}`);
  check("封面可加载", coverRes.status === 200 || coverRes.status === 206);

  // 游客正文应中文提示登录；错误账号登录带服务器提示
  const firstEp = info.chapters instanceof Map
    && [...info.chapters.values()].every((v) => v instanceof Map)
    ? [...[...info.chapters.values()][0].keys()][0]
    : [...info.chapters.keys()][0];
  let err = "";
  try { await src.comic.loadEp(first.id, firstEp); } catch (e) { err = String(e.message || e); }
  console.log("游客正文报错:", err);
  check("游客正文中文登录提示", err.includes("需要登录"));
  err = "";
  try { await src.login("nobody-xyz@example.com", "wrong-password-123"); } catch (e) { err = String(e.message || e); }
  console.log("错误账号登录报错:", err);
  check("错误账号带服务器提示", err.includes("服务器提示"));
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
