// 漫蛙2Plus源本地测试 harness：模拟漫读宿主注入的全局 API，
// 加载 ../manwayuplus.js 并跑完整链路。
//
//   node tests/manwayuplus-harness.mjs          真实接口实测
//   node tests/manwayuplus-harness.mjs --mock   离线 mock 测试
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import crypto from "node:crypto";

const here = dirname(fileURLToPath(import.meta.url));
const code = readFileSync(join(here, "..", "manwayuplus.js"), "utf8");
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
// 宿主 Convert.decryptAesCbc 目前不支持（抛错），
// 源内纯 JS 兜底应接管
const Convert = {
  encodeUtf8: (s) => new TextEncoder().encode(s).buffer,
  decryptAesCbc: () => { throw new Error("unsupported"); },
};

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
    ComicSource, Comic, ComicDetails, Cookie, UI, Network, Convert,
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

/* ---------- AES 加密 mock 图片 ---------- */

const AES_KEY = "0B6666A0-BB59-1381-B746-a0E4C9AC";
function encryptImage(plain) {
  const iv = crypto.randomBytes(16);
  const cipher = crypto.createCipheriv(
    "aes-256-cbc", Buffer.from(AES_KEY, "utf8"), iv);
  return Buffer.concat([iv, cipher.update(plain), cipher.final()]);
}
const plainWebp = Buffer.concat([
  Buffer.from("RIFF"), Buffer.from([0x24, 0, 0, 0]),
  Buffer.from("WEBPVP8 "), crypto.randomBytes(5000),
]);

/* ---------- mock 数据 ---------- */

const comic = (id, title) => ({
  title, pic: `https://52.128.238.250:5367/en_images/202612/cover/hash${id}.jpg`,
  author: "作者甲", intro: title + "简介", tags: "恋爱,甜文",
  status: 0, url: `/comic/${id}`,
});
const list36 = Array.from({ length: 36 }, (_, i) => comic(1000 + i, "作品" + i));

function baseMock(url, headers, method, data) {
  if (url.includes("mwmw.cc")) {
    const list = ["https://manwacs.cc", "https://manwamm.cc"]
      .map((u) => Buffer.from(u).toString("base64"));
    return { body: `<script>const e=${JSON.stringify(list)}</script>` };
  }
  if (url.includes("/en_images/")) {
    return { status: 206, body: "x".repeat(262144),
      headers: { "content-type": "image/webp",
        "content-length": "262144",
        "content-range": "bytes 0-262143/390432" } };
  }
  const u = new URL(url);
  if (u.pathname === "/api/user/login") {
    const body = JSON.parse(data);
    if (body.username === "user1" && body.password === "secret123") {
      return { body: JSON.stringify({ code: 200, msg: "success",
        data: { token: "tok-abc", userId: 42 } }) };
    }
    return { body: JSON.stringify(
      { code: 400, msg: "用户名或密码错误" }) };
  }
  if (u.pathname === "/api/cate" || u.pathname.startsWith("/api/cate/")) {
    return { body: JSON.stringify({ code: 200, msg: "Success",
      data: { list: list36, total: 15226 } }) };
  }
  if (u.pathname === "/api/search") {
    return { body: JSON.stringify({ code: 200, msg: "success",
      data: { total: 478, list: list36.slice(0, 20).map((c, i) => ({
        id: 1000 + i, title: c.title, cover: c.pic,
        author: c.author, description: c.intro, tags: c.tags,
        status: 0, url: c.url })) } }) };
  }
  if (/^\/api\/comic\/\d+\/$/.test(u.pathname)) {
    if (u.pathname.includes("404404")) {
      return { body: JSON.stringify(
        { code: 404, msg: "漫画不存在" }) };
    }
    return { body: JSON.stringify({ code: 200, msg: "success",
      data: { id: 699, title: "错撩",
        cover: "https://52.128.238.250:5367/en_images/202612/cover/abc.jpg",
        status: 0, author: "绿绿绿酱", tags: "年上,甜文",
        intro: "简介", editTime: 1796840697 } }) };
  }
  if (/^\/api\/comic\/\d+\/chapters$/.test(u.pathname)) {
    return { body: JSON.stringify({ code: 200, msg: "success",
      data: { list: [
        { id: 102, title: "第2话", comicId: 699, isVip: true, coin: 10, sortId: 2, editTime: 1 },
        { id: 101, title: "第1话", comicId: 699, isVip: false, coin: 0, sortId: 1, editTime: 1 },
      ] } }) };
  }
  if (/^\/api\/comic\/image\/\d+$/.test(u.pathname)) {
    if (u.pathname.endsWith("/102")
        && !(headers.Cookie || "").includes("authToken=tok-abc")) {
      return { body: JSON.stringify(
        { code: 403, msg: "该章节为VIP章节" }) };
    }
    return { body: JSON.stringify({ code: 200, msg: "success",
      data: { images: [1, 2, 3].map((i) => ({
        url: `https://tu.mhttu.cc/en_images/202610/699/0/p${i}.webp`,
        width: 0, height: 0 })),
        pagination: { current_page: 1, page_size: 100,
          total: 3, total_pages: 1 } } }) };
  }
  return { status: 404, body: "not found" };
}

async function mockTests() {
  resetState();
  mockHandler = baseMock;
  const src = loadSource();
  check("key manwayuplus", src.key === "manwayuplus");
  check("成人声明", src.isAdult === true);

  // AES 纯 JS 解密（Convert 不支持时兜底）
  const encrypted = encryptImage(plainWebp);
  const decrypted = Buffer.from(src.decryptImageBytes(
    encrypted.buffer.slice(
      encrypted.byteOffset, encrypted.byteOffset + encrypted.length)));
  check("AES-256-CBC 纯 JS 解密", decrypted.equals(plainWebp),
    `${encrypted.length} -> ${decrypted.length}`);
  const plainOut = Buffer.from(src.decryptImageBytes(
    plainWebp.buffer.slice(
      plainWebp.byteOffset, plainWebp.byteOffset + plainWebp.length)));
  check("明文图原样返回", plainOut.equals(plainWebp));

  // 发现页无推荐分区
  const explore = await src.explore[0].load();
  const titles = Object.keys(explore);
  check("发现分区", JSON.stringify(titles)
    === JSON.stringify(["热门漫画", "最近更新", "新作上架", "已完结"]),
    titles.join("/"));
  check("发现无推荐", !titles.some((t) => t.includes("推荐")));
  check("封面改写到图床",
    explore["热门漫画"][0].cover.startsWith("https://tu.mwzu.cc/en_images/"),
    explore["热门漫画"][0].cover);

  // 域名页刷新（后台）
  await new Promise((r) => setTimeout(r, 50));
  check("域名页刷新缓存",
    Array.isArray(storedData._domain_list)
      && storedData._domain_list.includes("https://manwacs.cc"),
    JSON.stringify(storedData._domain_list));

  // 分类/排行/搜索
  const cat = await src.categoryComics.load("热血", "theme:hotblooded",
    ["3", "-1", "0"], 1);
  check("主题分类", cat.comics.length === 36 && cat.maxPage > 100);
  check("主题路径", requestLog.some((x) => x.includes("/api/cate/hotblooded")));
  const rank = await src.categoryComics.ranking.load("3", 1);
  check("排行", rank.comics.length === 36);
  const search = await src.search.load("错撩", [], 1);
  check("搜索", search.comics.length === 20);

  // 详情章节升序+VIP 标记+缓存
  const info = await src.comic.loadInfo("699");
  check("详情标题", info.title === "错撩");
  check("章节升序", JSON.stringify([...info.chapters.keys()])
    === JSON.stringify(["101", "102"]));
  check("VIP 标记", info.chapters.get("102").includes("VIP"));
  const before = requestLog.filter((x) => x.includes("/chapters")).length;
  await src.comic.loadInfo("699");
  check("详情 5 分钟缓存",
    requestLog.filter((x) => x.includes("/chapters")).length === before);

  // 游客免费正文 + onResponse 解密声明
  const ep = await src.comic.loadEp("699", "101");
  check("正文图片改写图床", ep.images.length === 3
    && ep.images[0].startsWith("https://"), ep.images[0]);
  const cfg = await src.comic.onImageLoad(ep.images[0], "699", "101");
  check("onResponse 解密声明", typeof cfg.onResponse === "function");
  const out = Buffer.from(cfg.onResponse(encrypted.buffer.slice(
    encrypted.byteOffset, encrypted.byteOffset + encrypted.length)));
  check("onResponse 解密正确", out.equals(plainWebp));
  const thumb = await src.comic.onThumbnailLoad(info.cover);
  check("封面 onResponse 声明", typeof thumb.onResponse === "function");

  // VIP 章节游客中文报错带服务器提示
  let err = "";
  try { await src.comic.loadEp("699", "102"); } catch (e) { err = String(e.message || e); }
  check("VIP 中文报错", err.includes("VIP") && err.includes("服务器提示"), err);

  // 错误账号 + 登录后 VIP 可读
  err = "";
  try { await src.login("nobody", "wrong"); } catch (e) { err = String(e.message || e); }
  check("错账号报错带服务器提示", err.includes("用户名或密码错误"), err);
  storedSettings.account = "user1";
  storedSettings.password = "secret123";
  await src.login();
  check("登录 token 存本机", storedData.token === "tok-abc");
  const epVip = await src.comic.loadEp("699", "102");
  check("登录后 VIP 章节可读", epVip.images.length === 3);
  src.logout();
  check("退出清 token", !storedData.token);

  // 域名轮换：直连域名返回 HTML 跳转页 -> 换下一个成功
  resetState();
  let firstBase = null;
  mockHandler = (url, headers, method, data) => {
    const host = new URL(url).hostname;
    if (host === "mwmw.cc") return baseMock(url, headers, method, data);
    if (!firstBase) firstBase = host;
    if (host === firstBase && !url.includes("/en_images/")) {
      return { status: 200, body: "<html>301 Moved</html>",
        headers: { "content-type": "text/html" } };
    }
    return baseMock(url, headers, method, data);
  };
  const src2 = loadSource();
  const r = await src2.categoryComics.load("热门漫画", "hot", [], 1);
  check("域名失效自动切换", r.comics.length === 36);
  check("成功域名记住", !!storedData._last_good_base
    && !storedData._last_good_base.includes(firstBase),
    storedData._last_good_base);

  // 图床 403 换组合/图床
  resetState();
  let imgCalls = 0;
  mockHandler = (url, headers, method, data) => {
    if (url.includes("/en_images/")) {
      imgCalls++;
      if (url.includes("tu.mwzu.cc")) return { status: 403, body: "forbidden" };
      return baseMock(url, headers, method, data);
    }
    return baseMock(url, headers, method, data);
  };
  const src3 = loadSource();
  const ep3 = await src3.comic.loadEp("699", "101");
  check("图床竞速避开 403", ep3.images.length === 3
    && !ep3.images[0].includes("tu.mwzu.cc"), ep3.images[0]);

  // 业务拒绝不误报网络
  resetState();
  mockHandler = baseMock;
  const src4 = loadSource();
  err = "";
  try { await src4.comic.loadInfo("404404"); } catch (e) { err = String(e.message || e); }
  check("不存在报错带服务器提示",
    err.includes("漫画不存在") && !err.includes("加载失败"), err);

  // 全部域名失败中文报错
  resetState();
  mockHandler = (url) => url.includes("mwmw.cc")
    ? { status: 500, body: "" } : { throw: "connect ECONNREFUSED" };
  const src5 = loadSource();
  err = "";
  try { await src5.categoryComics.load("热门漫画", "hot", [], 1); } catch (e) { err = String(e.message || e); }
  check("全失败中文报错", err.includes("加载失败"), err);

  check("linkToId 详情",
    src.comic.link.linkToId("https://manwari.cc/comic/699") === "699");
  check("linkToId 章节",
    src.comic.link.linkToId("https://manwari.cc/comic/699/101")
      === "699|101");
}

async function realTests() {
  const src = loadSource();
  const explore = await src.explore[0].load();
  for (const [title, comics] of Object.entries(explore)) {
    console.log(`发现 ${title}: ${comics.length} 本, 首本《${comics[0]?.title}》`);
    check(`发现 ${title} 有内容`, comics.length > 0);
  }
  console.log("胜出域名:", storedData._last_good_base);
  const first = explore["热门漫画"][0];
  const cat = await src.categoryComics.load("热血", "theme:hotblooded",
    ["3", "-1", "0"], 1);
  console.log(`分类 热血: ${cat.comics.length} 本`);
  check("分类有内容", cat.comics.length > 0);
  const rank = await src.categoryComics.ranking.load("3", 1);
  check("排行有内容", rank.comics.length > 0);
  const search = await src.search.load(first.title.slice(0, 2), [], 1);
  console.log(`搜索「${first.title.slice(0, 2)}」: ${search.comics.length} 本`);
  check("搜索有结果", search.comics.length > 0);

  const info = await src.comic.loadInfo(first.id);
  console.log(`详情《${info.title}》章节 ${info.chapters.size}`);
  check("详情有章节", info.chapters.size > 0);

  // 封面：下载密文 -> 源内解密 -> 明文图片魔数
  const thumb = await src.comic.onThumbnailLoad(info.cover);
  const coverRes = await fetch(thumb.url, { headers: thumb.headers });
  const coverBuf = Buffer.from(await coverRes.arrayBuffer());
  const coverPlain = Buffer.from(thumb.onResponse(
    coverBuf.buffer.slice(
      coverBuf.byteOffset, coverBuf.byteOffset + coverBuf.length)));
  console.log(`封面 HTTP ${coverRes.status} 密文 ${coverBuf.length} -> 解密 ${coverPlain.length} magic ${coverPlain.subarray(0, 4).toString("hex")}`);
  check("封面解密为图片",
    coverPlain[0] === 0xff && coverPlain[1] === 0xd8
    || coverPlain.subarray(0, 4).toString() === "RIFF"
    || coverPlain[0] === 0x89);

  // 正文首章首图解密
  const firstEp = [...info.chapters.keys()][0];
  const ep = await src.comic.loadEp(first.id, firstEp);
  console.log(`正文 ${ep.images.length} 图, 首图 ${ep.images[0]}`);
  check("正文有图片", ep.images.length > 0);
  const cfg = await src.comic.onImageLoad(ep.images[0], first.id, firstEp);
  const imgRes = await fetch(cfg.url, { headers: cfg.headers });
  const imgBuf = Buffer.from(await imgRes.arrayBuffer());
  const imgPlain = Buffer.from(cfg.onResponse(
    imgBuf.buffer.slice(
      imgBuf.byteOffset, imgBuf.byteOffset + imgBuf.length)));
  console.log(`首图 HTTP ${imgRes.status} 密文 ${imgBuf.length} -> 解密 ${imgPlain.length} magic ${imgPlain.subarray(0, 4).toString("hex")}`);
  check("正文图解密为图片",
    imgPlain.subarray(0, 4).toString() === "RIFF"
    || (imgPlain[0] === 0xff && imgPlain[1] === 0xd8)
    || imgPlain[0] === 0x89);

  // 错误账号登录带服务器提示
  let err = "";
  try { await src.login("nobody-xyz-123", "wrong-password-123"); } catch (e) { err = String(e.message || e); }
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
