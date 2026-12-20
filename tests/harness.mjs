// 本地测试 harness：模拟漫读宿主（src/sources/venera.ts）注入的全局 API，
// 加载 ../copymanga.js 并跑一遍完整链路。
//
//   node tests/harness.mjs          真实接口实测（发现→搜索→分类→详情→章节→图片）
//   node tests/harness.mjs --mock   离线 mock 测试（域名归一化、报错映射、
//                                   章节分页、图片排序、选项 token 映射）
//
// 真实接口请求之间间隔 1.1 秒，模拟宿主对 api.copy2000.online 的串行节流队列。
import { readFileSync } from "node:fs";
import { createHmac } from "node:crypto";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const here = dirname(fileURLToPath(import.meta.url));
const code = readFileSync(join(here, "..", "copymanga.js"), "utf8");
const mockMode = process.argv.includes("--mock");

/* ---------- 宿主 API 模拟（与 venera.ts instantiate 一致） ---------- */

class Comic {
  constructor(o = {}) { Object.assign(this, o); this.id = String(o.id ?? ""); this.title = String(o.title ?? ""); }
}
class ComicDetails {
  constructor(o = {}) { Object.assign(this, o); }
}
const Convert = {
  encodeUtf8: (s) => new TextEncoder().encode(s).buffer,
  decodeUtf8: (b) => new TextDecoder().decode(b),
  encodeBase64: (b) => Buffer.from(b).toString("base64"),
  decodeBase64: (s) => Uint8Array.from(Buffer.from(s, "base64")).buffer,
  hmacString: (key, value, hash) =>
    createHmac(hash, Buffer.from(key)).update(Buffer.from(value)).digest("hex"),
};

const storedSettings = {}; // 测试可改，模拟用户设置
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
let lastRequestAt = 0;
const requestLog = [];
const Network = {
  async get(url, headers) {
    requestLog.push(url);
    if (mockMode) {
      const r = mockHandler(url, headers);
      if (r.delay) await new Promise((res) => setTimeout(res, r.delay));
      return { status: r.status ?? 200, headers: {}, body: JSON.stringify(r.body) };
    }
    const wait = lastRequestAt + 1100 - Date.now();
    if (wait > 0) await new Promise((r) => setTimeout(r, wait));
    lastRequestAt = Date.now();
    const res = await fetch(url, { headers });
    return { status: res.status, headers: Object.fromEntries(res.headers), body: await res.text() };
  },
};

function loadSource() {
  const m = code.match(/class\s+([A-Za-z_$][\w$]*)\s+extends\s+ComicSource/);
  if (!m) throw new Error("找不到 class X extends ComicSource");
  const host = {
    ComicSource, Comic, ComicDetails, Network, Convert,
    APP: { version: "1.6.0", locale: "zh_CN", platform: "android" },
    randomInt: (min, max) => Math.floor(Math.random() * (max - min + 1)) + min,
    console,
  };
  const names = Object.keys(host);
  const Cls = new Function(...names, `"use strict";\n${code}\nreturn ${m[1]};`)(
    ...names.map((n) => host[n]));
  const inst = new Cls();
  inst.init?.();
  return inst;
}

/* ---------- 断言小工具 ---------- */

let failures = 0;
function check(label, cond, extra = "") {
  console.log(`${cond ? "✓" : "✗"} ${label}${extra ? " — " + extra : ""}`);
  if (!cond) failures++;
}

/* ---------- mock 测试 ---------- */

async function runMock() {
  const src = loadSource();
  check("元信息", src.key === "copy_manga" && src.name === "拷贝漫画" && !!src.version,
    `key=${src.key} version=${src.version}`);

  // 域名归一化：默认值、null、带协议头、空值
  check("默认域名（大陆专线 copy5000）", src.apiUrl === "https://api.copy5000.com", src.apiUrl);
  storedSettings.base_url = "null";
  check("base_url=null 回退默认（不再拼 https://null/）",
    src.apiUrl === "https://api.copy5000.com", src.apiUrl);
  storedSettings.base_url = "https://api.example.com/path";
  check("带协议头/路径的自定义域名归一化", src.apiUrl === "https://api.example.com", src.apiUrl);
  storedSettings.base_url = "";
  check("空域名回退默认", src.apiUrl === "https://api.copy5000.com", src.apiUrl);

  // v1.0.1 域名选择：select 选项、旧默认迁移、显式选原默认、线路配对
  const baseDef = src.settings.base_url;
  check("API 域名是 select 且默认 copy5000",
    baseDef.type === "select" && baseDef.default === "api.copy5000.com"
    && baseDef.options.length === 15
    && baseDef.options.some((o) => o.value === "api.copy5000.com")
    && baseDef.options.some((o) => o.value === "https://api.copy2000.online"),
    `${baseDef.options.length} 个选项`);
  storedSettings.base_url = "api.copy2000.online"; // 旧版默认的已存裸值
  check("旧默认域名自动迁移到 copy5000",
    src.apiUrl === "https://api.copy5000.com", src.apiUrl);
  storedSettings.base_url = "https://api.copy2000.online"; // 下拉显式选原默认
  check("显式选原默认不迁移且线路配海外",
    src.apiUrl === "https://api.copy2000.online" && src.region === "0", src.apiUrl);
  storedSettings.base_url = "api.copy5000.com";
  storedSettings.region = "1"; // 用户存过大陆线路，已知域名仍按 Mihon 固定 Region=0
  check("大陆专线域名按 Mihon 固定 Region=0", src.region === "0", `region=${src.region}`);
  delete storedSettings.region;
  delete storedSettings.base_url;

  // 已存自定义域名补进下拉选项（设置页不误显示第一个选项）
  storedSettings.base_url = "api.custom-example.com";
  const custom = loadSource();
  check("自定义域名补进下拉选项",
    custom.settings.base_url.options[0].value === "api.custom-example.com"
    && custom.apiUrl === "https://api.custom-example.com");
  delete storedSettings.base_url;

  const comicItem = (i) => ({
    comic: {
      path_word: `comic${i}`, name: `漫画${i}`, cover: `https://img.example/${i}.jpg`,
      author: [{ name: "作者甲", path_word: "authorjia" }],
      theme: [{ name: "冒險" }], datetime_updated: "2026-12-20",
    },
  });

  mockHandler = (url, headers) => {
    if (url.includes("/h5/homeIndex")) {
      return { body: { results: {
        recComics: { list: [comicItem(1), comicItem(2)] },
        hotComics: [comicItem(3)],
        newComics: [], finishComics: { list: [] },
        rankDayComics: { list: [comicItem(4)] },
        rankWeekComics: { list: [] }, rankMonthComics: { list: [] },
      } } };
    }
    if (url.includes("/api/v3/ranks")) {
      if (!url.includes("audience_type=female") || !url.includes("date_type=week")) {
        return { status: 500, body: {} };
      }
      return { body: { results: { list: [comicItem(5)], total: 65 } } };
    }
    if (url.includes("/api/v3/comics?")) {
      // 热门/最近更新（无 theme/top）与主题分类分别校验参数
      if (url.includes("theme=")) {
        if (!url.includes("ordering=-popular") || !url.includes("theme=maoxian") || !url.includes("top=japan")) {
          return { status: 500, body: {} };
        }
      } else if (!url.includes("ordering=-popular") && !url.includes("ordering=-datetime_updated")) {
        return { status: 500, body: {} };
      }
      return { body: { results: { list: [comicItem(6)], total: 31 } } };
    }
    if (url.includes("/search/comic")) {
      return { body: { results: { list: [comicItem(7)], total: 1 } } };
    }
    if (url.includes("/comic2/comic1")) {
      return { body: { results: {
        comic: {
          name: "漫画1", cover: "https://img.example/1.jpg", brief: "简介",
          author: [{ name: "作者甲", path_word: "authorjia" }],
          theme: [{ name: "冒險" }], datetime_updated: "2026-12-20",
          status: { display: "連載中" }, uuid: "uuid-comic1",
        },
        groups: { default: { name: "默认", path_word: "default" } },
      } } };
    }
    if (url.includes("/group/default/chapters")) {
      const offset = Number(new URL(url).searchParams.get("offset"));
      const total = 150; // >100，验证分页
      const list = Array.from(
        { length: Math.min(100, total - offset) },
        (_, i) => ({ uuid: `ep${offset + i + 1}`, name: `第${offset + i + 1}话` }));
      return { body: { results: { list, total } } };
    }
    if (url.includes("/chapter2/ep1")) {
      // 实测行为：region=1 且 request_id 为空只给 support_app 占位图；
      // loadEp 必须走 region=0（或带真实 request_id）才拿到真图
      const rid = new URL(url).searchParams.get("request_id");
      if (headers.Region === "1" && !rid) {
        return { body: { results: { chapter: {
          contents: [{ url: "https://s3.example/static/common/support_app260821.png" }],
          words: [0],
        } } } };
      }
      return { body: { results: { chapter: {
        contents: [
          { url: "https://img.example/b.c800x.jpg" },
          { url: "https://img.example/a.c800x.png" },
          { url: "https://img.example/c.c800x.jpg" },
        ],
        words: [1, 0, 2], // 真实顺序 a,b,c
      } } } };
    }
    return { status: 404, body: {} };
  };

  const explore = await src.explore[0].load(null);
  check("发现页分组（hotComics 改名最近更新，不再叫热门）",
    explore["推荐"]?.length === 2 && explore["最近更新"]?.length === 1
    && explore["今日排行"]?.length === 1 && !("热门" in explore) && !("最新" in explore),
    Object.keys(explore).join("/"));

  // v1.0.2：分类页热门/最近更新入口与 Mihon 同款 ordering
  const catNames = src.category.parts[0].categories.join("/");
  const popular = await src.categoryComics.load("热门", "popular", [], 1);
  const latest = await src.categoryComics.load("最近更新", "latest", [], 2);
  check("热门/最近更新分类入口",
    catNames === "热门/最近更新/排行" && popular.comics.length === 1
    && latest.comics.length === 1
    && requestLog.some((u) => u.includes("ordering=-popular&_update=true"))
    && requestLog.some((u) => u.includes("ordering=-datetime_updated&_update=true") && u.includes("offset=30")),
    catNames);

  const rank = await src.categoryComics.load("排行", "ranking", ["female", "week"], 1);
  check("排行选项映射 + maxPage", rank.comics.length === 1 && rank.maxPage === 3,
    `maxPage=${rank.maxPage}`);

  const theme = await src.categoryComics.load("冒險", "maoxian", ["japan", "desc_popular"], 1);
  check("主题分类排序 token 映射", theme.comics.length === 1 && theme.maxPage === 2);

  const search = await src.search.load("漫画", [""], 1);
  check("搜索", search.comics.length === 1 && search.comics[0].id === "comic7");

  const detail = await src.comic.loadInfo("comic1");
  check("详情", detail.title === "漫画1" && detail.tags["作者"][0] === "作者甲");
  check("章节分页拉全（150 章，单分组直接给 Map）",
    detail.chapters instanceof Map && detail.chapters.size === 150,
    `size=${detail.chapters.size}`);

  // v1.0.1：详情缓存——第二次 loadInfo 同一本不发请求
  const reqBefore = requestLog.length;
  const detail2 = await src.comic.loadInfo("comic1");
  check("详情缓存命中不打接口",
    detail2.title === "漫画1" && requestLog.length === reqBefore,
    `请求数 ${reqBefore} -> ${requestLog.length}`);

  const ep = await src.comic.loadEp("comic1", "ep1");
  check("图片按 words 排序 + 质量改写",
    ep.images.join(",") ===
    "https://img.example/a.c1500x.webp,https://img.example/b.c1500x.webp,https://img.example/c.c1500x.webp",
    ep.images.join(","));

  // v1.0.2：占位图识别——首选域名返回 support_app 时自动换域名拿真图
  delete storedData._last_good_host;
  const ph = loadSource();
  const phHosts = [];
  mockHandler = (url) => {
    if (url.includes("marketing.aiacgn.com")) return { body: { results: {} } };
    phHosts.push(new URL(url).hostname);
    if (url.includes("api.copy5000.com")) {
      return { body: { results: { chapter: {
        contents: [{ url: "https://s3.example/static/common/support_app260821.png" }],
        words: [0],
      } } } };
    }
    return { body: { results: { chapter: {
      contents: [{ url: "https://img.example/p1.c800x.jpg" },
        { url: "https://img.example/p2.c800x.jpg" }],
      words: [0, 1],
    } } } };
  };
  const phEp = await ph.comic.loadEp("comic1", "ep1");
  check("占位图自动换域名拿真图",
    phEp.images.length === 2 && phHosts.join(",") === "api.copy5000.com,api.mangacopy.com",
    `${phHosts.join(" -> ")} ${phEp.images.length} 张`);

  // 全部域名都给占位且拿不到 request_id 时抛中文报错，不把占位当正文
  delete storedData._last_good_host;
  const phAll = loadSource();
  mockHandler = (url) => {
    if (url.includes("marketing.aiacgn.com")) return { body: { results: {} } };
    return { body: { results: { chapter: {
      contents: [{ url: "https://s3.example/static/common/support_app260821.png" }],
      words: [0],
    } } } };
  };
  let phMsg = "";
  try { await phAll.comic.loadEp("comic1", "ep1"); } catch (e) { phMsg = String(e); }
  check("全占位时中文报错", phMsg.includes("占位图"), phMsg.slice(0, 40));

  // 正常单页章节（1 张真图）不被占位识别误杀
  delete storedData._last_good_host;
  const single = loadSource();
  mockHandler = () => ({ body: { results: { chapter: {
    contents: [{ url: "https://img.example/only.c800x.jpg" }], words: [0],
  } } } });
  const singleEp = await single.comic.loadEp("comic1", "ep1");
  check("正常单页章节不误杀", singleEp.images.length === 1, singleEp.images[0]);
  delete storedData._last_good_host;

  // 报错映射
  for (const [status, keyword] of [[210, "限流"], [401, "登录"], [403, "地区"], [404, "下架"]]) {
    mockHandler = () => ({ status, body: { message: "x" } });
    let msg = "";
    try { await src.search.load("x", [""], 1); } catch (e) { msg = String(e); }
    check(`HTTP ${status} 中文报错`, msg.includes(keyword), msg);
  }
  mockHandler = () => ({ body: { results: null, message: "gone" } });
  let msg = "";
  try { await src.search.load("x", [""], 1); } catch (e) { msg = String(e); }
  check("空 results 中文报错", msg.includes("空数据") && msg.includes("gone"), msg);

  // v1.0.1：当前域名连接失败自动换下一个域名，并记住成功域名
  delete storedData._last_good_host;
  storedSettings.base_url = "api.copy5000.com";
  const fb = loadSource();
  const fbHosts = [];
  mockHandler = (url) => {
    fbHosts.push(new URL(url).hostname);
    if (url.includes("api.copy5000.com")) throw new Error("socket hang up");
    return { body: { results: { list: [comicItem(9)], total: 1 } } };
  };
  const fbSearch = await fb.search.load("漫画", [""], 1);
  check("域名失败自动切换并记住成功域名",
    fbSearch.comics.length === 1 && fb.apiHost === "api.mangacopy.com"
    && fbHosts.join(",") === "api.copy5000.com,api.mangacopy.com",
    fbHosts.join(" -> "));
  delete storedSettings.base_url;
  delete storedData._last_good_host;

  // v1.0.3：旧默认裸域名存值补同值 select 选项（value 与 option 对齐，
  // 显示已迁移的 copy5000），避免宿主下拉显示/点击异常
  storedSettings.base_url = "api.copy2000.online";
  storedSettings.region = "0";
  const legacySel = loadSource();
  check("旧默认存值 select 选项对齐",
    legacySel.settings.base_url.options[0].value === "api.copy2000.online"
    && legacySel.settings.base_url.options[0].text.includes("copy5000")
    && legacySel.apiUrl === "https://api.copy5000.com",
    legacySel.settings.base_url.options[0].text);
  delete storedSettings.base_url;
  delete storedSettings.region;

  // v1.0.4：详情对齐 Mihon + 竞速自愈。模拟真机证据链：
  // copy5000 挂住（旧版 region=1 空数据、切 r0 超时、copy4000
  // 超时，3 个名额耗在大陆线路），新版首选 copy5000/Region=0
  // 错峰竞速国际服 api.mangacopy.com 先返回有效详情，章节
  // 直接用胜出域名；同时校验 headers/URL 与 Mihon 一致
  delete storedData._last_good_host;
  storedSettings.base_url = "api.copy2000.online"; // 用户旧设置原样
  storedSettings.region = "1";
  const heal = loadSource();
  heal.raceStaggerMs = 50;
  const healReqs = [];
  let healHeaders = null;
  let healDetailUrl = "";
  mockHandler = (url, headers) => {
    healReqs.push(`${new URL(url).hostname}/r${headers.Region ?? "-"}`);
    if (url.includes("/comic2/")) {
      healHeaders = headers;
      healDetailUrl = url;
      if (url.includes("api.copy5000.com")) {
        return { delay: 600, body: { code: 200, message: "请求成功", results: null } };
      }
      if (url.includes("api.mangacopy.com")) {
        return { body: { results: {
          comic: { name: "自愈漫画", author: [], theme: [], uuid: "u-heal" },
          groups: { default: { name: "默认", path_word: "default" } },
        } } };
      }
      return { delay: 600, body: { results: null } };
    }
    if (url.includes("/group/default/chapters")) {
      return { body: { results: {
        list: [{ uuid: "ep1", name: "第1话" }], total: 1 } } };
    }
    return { status: 404, body: {} };
  };
  const healT0 = Date.now();
  const healDetail = await heal.comic.loadInfo("heal1");
  check("详情竞速国际服自愈（旧设置升级路径）",
    healDetail.title === "自愈漫画" && Date.now() - healT0 < 500
    && healReqs[0] === "api.copy5000.com/r0"
    && healReqs.includes("api.mangacopy.com/r0")
    && healReqs[healReqs.length - 1] === "api.mangacopy.com/r0",
    `${Date.now() - healT0}ms ${healReqs.join(" -> ")}`);
  check("详情请求对齐 Mihon（无 query、Region=0、网页式 headers）",
    !healDetailUrl.includes("?")
    && healHeaders.Region === "0" && healHeaders.platform === "1"
    && healHeaders.Origin === "https://2025copy.com"
    && healHeaders.Version === "2026.08.21" && healHeaders.Webp === "0"
    && /Firefox/.test(healHeaders["User-Agent"])
    && !("authorization" in healHeaders) && !("deviceinfo" in healHeaders)
    && !("x-auth-signature" in healHeaders) && !("device" in healHeaders),
    healDetailUrl);
  delete storedSettings.base_url;
  delete storedSettings.region;
  delete storedData._last_good_host;

  // v1.0.3：单请求超时竞速——首选域名挂住时不等宿主长重试，
  // 超时即换下一个域名
  storedSettings.base_url = "api.copy5000.com";
  const tmo = loadSource();
  tmo.requestTimeoutMs = 60;
  const tmoHosts = [];
  mockHandler = (url) => {
    tmoHosts.push(new URL(url).hostname);
    if (url.includes("api.copy5000.com")) {
      return { delay: 400, body: { results: { list: [], total: 0 } } };
    }
    return { body: { results: { list: [comicItem(11)], total: 1 } } };
  };
  const tmoT0 = Date.now();
  const tmoSearch = await tmo.search.load("漫画", [""], 1);
  check("单请求超时换域名",
    tmoSearch.comics.length === 1 && Date.now() - tmoT0 < 350
    && tmoHosts.join(",") === "api.copy5000.com,api.mangacopy.com",
    `${Date.now() - tmoT0}ms ${tmoHosts.join(" -> ")}`);
  delete storedSettings.base_url;
  delete storedData._last_good_host;

  // v1.0.1：详情截止——接口慢于截止时快速抛中文超时，且不再发章节请求
  const slow = loadSource();
  slow.infoTimeoutMs = 60;
  let slowChaptersRequested = false;
  mockHandler = (url) => {
    if (url.includes("/group/")) slowChaptersRequested = true;
    return { delay: 300, body: { results: {
      comic: { name: "慢漫画", author: [], theme: [], uuid: "u-slow" },
      groups: { default: { name: "默认", path_word: "default" } },
    } } };
  };
  const t0 = Date.now();
  let slowMsg = "";
  try { await slow.comic.loadInfo("slow1"); } catch (e) { slowMsg = String(e); }
  const elapsed = Date.now() - t0;
  check("详情超时快速中文报错", slowMsg.includes("超时") && elapsed < 250,
    `${elapsed}ms ${slowMsg.slice(0, 30)}`);
  await new Promise((r) => setTimeout(r, 350)); // 等在途请求回来
  check("超时后不再发章节请求", !slowChaptersRequested);
}

/* ---------- 真实接口实测 ---------- */

async function runLive() {
  const src = loadSource();
  console.log(`源：${src.name} key=${src.key} version=${src.version} apiUrl=${src.apiUrl}`);

  const explore = await src.explore[0].load(null);
  const parts = Object.entries(explore).map(([t, list]) => `${t}:${list.length}`);
  check("发现页", parts.length > 0, parts.join(" "));
  const first = Object.values(explore)[0][0];
  console.log(`  首本：《${first.title}》id=${first.id} 作者=${first.subTitle ?? "-"} 封面=${first.cover ? "有" : "无"}`);

  const keyword = first.title.slice(0, 4);
  const search = await src.search.load(keyword, [""], 1);
  check(`搜索「${keyword}」`, search.comics.length > 0,
    `${search.comics.length} 条，maxPage=${search.maxPage}`);

  const popular = await src.categoryComics.load("热门", "popular", [], 1);
  check("热门（全站热度排序）", popular.comics.length > 0,
    popular.comics.slice(0, 5).map((c) => c.title).join(" | "));
  const latest = await src.categoryComics.load("最近更新", "latest", [], 1);
  check("最近更新（全站更新时间排序）", latest.comics.length > 0,
    latest.comics.slice(0, 5).map((c) => c.title).join(" | "));

  const rank = await src.categoryComics.load("排行", "ranking", ["male", "day"], 1);
  check("排行（男频/上升最快）", rank.comics.length > 0, `${rank.comics.length} 条`);

  const theme = await src.categoryComics.load("冒險", "maoxian", ["", "desc_time"], 1);
  check("主题分类（冒險）", theme.comics.length > 0, `${theme.comics.length} 条`);

  const detail = await src.comic.loadInfo(first.id);
  const chapters = detail.chapters instanceof Map
    && [...detail.chapters.values()].every((v) => typeof v === "string")
    ? detail.chapters
    : [...detail.chapters.values()][0];
  check("详情", !!detail.title, `《${detail.title}》标签=${JSON.stringify(detail.tags)}`);
  check("章节列表", chapters.size > 0, `${chapters.size} 章`);
  const [epId, epTitle] = [...chapters.entries()][0];
  console.log(`  第一章：${epTitle}（${epId}）`);

  const ep = await src.comic.loadEp(first.id, epId);
  check("阅读页图片列表", ep.images.length > 0 && ep.images.every(Boolean),
    `${ep.images.length} 张，首图 ${ep.images[0]}`);

  // 首图可达性（图床是否需要请求头）
  try {
    const res = await fetch(ep.images[0], { headers: { Range: "bytes=0-1023" } });
    console.log(`  首图 HTTP ${res.status} content-type=${res.headers.get("content-type")}`);
    check("首图可直接加载（无需防盗链头）", res.status === 200 || res.status === 206);
  } catch (e) {
    check("首图可直接加载", false, String(e));
  }
  if (first.cover) {
    try {
      const res = await fetch(first.cover, { headers: { Range: "bytes=0-1023" } });
      console.log(`  封面 HTTP ${res.status} content-type=${res.headers.get("content-type")}`);
      check("封面可直接加载", res.status === 200 || res.status === 206);
    } catch (e) {
      check("封面可直接加载", false, String(e));
    }
  }
}

try {
  if (mockMode) await runMock();
  else await runLive();
} catch (e) {
  failures++;
  console.log("✗ 链路中断：", e instanceof Error ? e.message : String(e));
  console.log("  已发请求：", requestLog.join("\n    "));
}
console.log(failures ? `\n${failures} 项失败` : "\n全部通过");
process.exit(failures ? 1 : 0);
