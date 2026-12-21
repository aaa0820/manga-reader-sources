// 热辣漫画源本地测试 harness：模拟漫读宿主注入的全局 API，
// 加载 ../hotmanga.js 并跑完整链路。
//
//   node tests/hotmanga-harness.mjs          真实接口实测
//   node tests/hotmanga-harness.mjs --mock   离线 mock 测试
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const here = dirname(fileURLToPath(import.meta.url));
const code = readFileSync(join(here, "..", "hotmanga.js"), "utf8");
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

const Convert = {
  encodeUtf8: (s) => new TextEncoder().encode(s),
  encodeBase64: (bytes) => Buffer.from(bytes).toString("base64"),
};

let mockHandler = null;
const Network = {
  async get(url, headers) {
    if (mockMode) {
      const r = mockHandler(url, headers);
      if (r.delay) await new Promise((res) => setTimeout(res, r.delay));
      if (r.throw) throw new Error(r.throw);
      return { status: r.status ?? 200, headers: r.headers ?? {}, body: r.body ?? "" };
    }
    const res = await fetch(url, { headers });
    return { status: res.status, headers: Object.fromEntries(res.headers), body: await res.text() };
  },
  async post(url, headers, body) {
    if (mockMode) {
      const r = mockHandler(url, headers, body);
      return { status: r.status ?? 200, headers: r.headers ?? {}, body: r.body ?? "" };
    }
    const res = await fetch(url, { method: "POST", headers, body });
    return { status: res.status, headers: Object.fromEntries(res.headers), body: await res.text() };
  },
};

function loadSource() {
  const m = code.match(/class\s+([A-Za-z_$][\w$]*)\s+extends\s+ComicSource/);
  if (!m) throw new Error("找不到 class X extends ComicSource");
  const host = {
    ComicSource, Comic, ComicDetails, Network, HtmlDocument, Convert,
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

/* ---------- mock ---------- */

const comic = (pw, name) => ({
  path_word: pw, name, cover: "https://sp.mangafunb.fun/p/x/cover/1.jpeg",
  author: [{ name: "作者甲", path_word: "zuozhejia" }],
  theme: [{ name: "热血" }], datetime_updated: "2026-12-21",
});
const ok = (results) => ({ body: JSON.stringify({ code: 200, message: "请求成功", results }) });
const sec = (list) => ({ list: list.map((c) => ({ comic: c })) });

function baseMock(url, headers, body) {
  if (url.includes("mangafunb.fun")) {
    return { status: 206, body: "x".repeat(262144) };
  }
  if (url.includes("/api/v3/login")) {
    const params = new URLSearchParams(body || "");
    const salt = params.get("salt");
    const expect = Buffer.from(`secret-${salt}`).toString("base64");
    if (params.get("username") === "tester"
      && params.get("password") === expect) {
      return ok({ token: "tok123" });
    }
    return { body: JSON.stringify({ code: 400, message: "密码错误", results: null }) };
  }
  if (url.includes("h5/homeIndex/comics")) {
    return ok({ list: [comic("ding", "丁漫画")], total: 45 });
  }
  if (url.includes("h5/homeIndex")) {
    return ok({
      recComics: sec([comic("rec", "推荐本")]),
      updateWeeklyFreeComics: sec([comic("jia", "甲漫画"), comic("yi", "乙漫画")]),
      rankWeeklyFreeComics: sec([comic("bing", "丙漫画")]),
      updateWeeklyChargeComics: sec([comic("ding", "丁漫画")]),
      rankWeeklyChargeComics: sec([comic("wu", "戊漫画")]),
    });
  }
  if (url.includes("/ranks")) {
    return ok({ list: [{ comic: comic("bing", "丙漫画"), sort: 1, popular: 123456 }], total: 200 });
  }
  if (url.includes("search/comic")) {
    return ok({ list: [comic("haizei", "海贼王")], total: 1 });
  }
  if (url.includes("/comics?")) {
    return ok({ list: [comic("rexueben", "热血本")], total: 61 });
  }
  if (url.includes("/comic2/")) {
    return ok({
      comic: { ...comic("jia", "甲漫画"), uuid: "uuid-jia", brief: "简介",
        status: { display: "连载中" } },
      groups: { default: { name: "默认", path_word: "default" } },
    });
  }
  if (url.includes("/group/default/chapters")) {
    return ok({ total: 2, list: [
      { uuid: "ep1", name: "第1话" }, { uuid: "ep2", name: "第2话" },
    ] });
  }
  if (url.includes("/chapter/")) {
    return ok({ chapter: { contents: [
      { url: "https://sp.mangafunb.fun/p/jia/1.png.h800x.webp" },
      { url: "https://sp.mangafunb.fun/p/jia/2.jpg.h800x.webp" },
    ] } });
  }
  return { status: 404, body: JSON.stringify({ code: 404, message: "not found", results: null }) };
}

async function runMock() {
  mockHandler = baseMock;
  const src = loadSource();
  check("元信息（key 沿用官方 hot_manga）",
    src.key === "hot_manga" && src.version === "1.0.0" && src.name === "热辣漫画");
  check("设置默认（接口 api.2024manga.com、质量 1500）",
    src.settings.base_url.default === "api.2024manga.com"
    && src.settings.image_quality.default === "1500");

  const explore = await src.explore[0].load();
  check("发现四分区无推荐",
    Object.keys(explore).join() === "免费漫画更新,免费周排行,付费漫画更新,付费周排行"
    && explore["免费漫画更新"].length === 2
    && explore["免费漫画更新"][0].id === "jia");

  const theme = await src.categoryComics.load("热血", "theme:rexue", ["-datetime_updated"], 1);
  check("主题分类", theme.comics[0].id === "rexueben" && theme.maxPage === 3);
  const home = await src.categoryComics.load("全彩", "home:color", ["-datetime_updated"], 1);
  check("主页分区分类", home.comics[0].id === "ding" && home.maxPage === 3);
  const rank = await src.categoryComics.ranking.load("week", 1);
  check("排行", rank.comics.length === 1 && rank.maxPage === 7
    && rank.comics[0].description.includes("第1名"));
  const search = await src.search.load("海贼王", [], 1);
  check("搜索", search.comics[0].id === "haizei");

  const info = await src.comic.loadInfo("jia");
  const chs = [...info.chapters.get("默认").entries()];
  check("详情章节", chs[0][0] === "ep1" && chs.length === 2
    && info.tags["作者"][0] === "作者甲");

  const ep = await src.comic.loadEp("jia", "ep1");
  check("正文图片+质量改写", ep.images.length === 2
    && ep.images.every((u) => u.includes("h1500x")));
  const img = await src.comic.onImageLoad(ep.images[0]);
  check("onImageLoad 头组合", !!img.headers["User-Agent"]
    && img.headers["Accept-Language"].includes("zh"));

  // 403 换组合
  const src2 = loadSource();
  mockHandler = (url, headers, body) => {
    if (url.includes("mangafunb.fun")
      && headers.Referer === "https://www.manga2026.com/") {
      return { status: 403, body: "forbidden" };
    }
    return baseMock(url, headers, body);
  };
  const ep2 = await src2.comic.loadEp("jia", "ep1");
  check("图片 403 自动换组合", ep2.images.length === 2
    && src2.rememberedCombo === 1);

  // API 域名故障切换
  const src3 = loadSource();
  mockHandler = (url, headers, body) => {
    if (url.includes("api.2024manga.com")) return { status: 500, body: "{}" };
    return baseMock(url, headers, body);
  };
  const r3 = await src3.loadRank("", "week", 1);
  check("API 域名自动切换", r3.comics.length === 1
    && src3.activeApiHost === "api.manga2024.com");

  // 登录
  mockHandler = baseMock;
  const src4 = loadSource();
  await src4.login("tester", "secret");
  check("登录保存 token", storedData.token === "tok123");
  let loginErr = "";
  try { await src4.login("tester", "wrong"); } catch (e) { loginErr = String(e); }
  check("登录失败带服务器提示", loginErr.includes("密码错误"));

  // 业务拒绝带 message
  mockHandler = () => ({ body: JSON.stringify({ code: 404, message: "漫画不存在", results: { x: 1 } }) });
  let bizErr = "";
  try { await loadSource().loadRank("", "week", 1); } catch (e) { bizErr = String(e); }
  check("业务拒绝中文报错", bizErr.includes("漫画不存在") && !bizErr.includes("VPN"));
}

/* ---------- 真实接口 ---------- */

async function runReal() {
  const src = loadSource();
  check("元信息", src.key === "hot_manga" && src.version === "1.0.0");
  const explore = await src.explore[0].load();
  for (const [k, v] of Object.entries(explore)) {
    check(`发现「${k}」`, v.length > 0, `${v.length} 本，首本 ${v[0]?.title}`);
  }
  const theme = await src.categoryComics.load("热血", "theme:rexue", ["-datetime_updated"], 1);
  check("主题分类热血", theme.comics.length > 0, `${theme.comics.length} 本 maxPage=${theme.maxPage}`);
  const rank = await src.categoryComics.ranking.load("week", 1);
  check("周排行", rank.comics.length > 0, `${rank.comics.length} 本`);
  const search = await src.search.load("海贼王", [], 1);
  check("搜索海贼王", search.comics.length > 0, `${search.comics.length} 本，首本 ${search.comics[0]?.title}`);

  const first = explore["免费漫画更新"][0];
  const info = await src.comic.loadInfo(first.id);
  const groups = [...info.chapters.entries()];
  const firstGroup = groups[0][1];
  const epId = [...firstGroup.keys()][0];
  check("详情", !!info.title && firstGroup.size > 0,
    `${info.title}，${groups.map(([g, m]) => g + m.size + "章").join("/")}`);
  const ep = await src.comic.loadEp(first.id, epId);
  check("正文图片", ep.images.length > 0, `${ep.images.length} 页`);
  const imgRes = await fetch(ep.images[0], {
    headers: { ...(await src.comic.onImageLoad(ep.images[0])).headers,
      Range: "bytes=0-262143" },
  });
  check("正文图可达", imgRes.status === 200 || imgRes.status === 206,
    `HTTP ${imgRes.status} ${imgRes.headers.get("content-type")}`);
  const coverRes = await fetch(first.cover, {
    headers: { ...(await src.comic.onThumbnailLoad(first.cover)).headers,
      Range: "bytes=0-262143" },
  });
  check("封面可达", coverRes.status === 200 || coverRes.status === 206,
    `HTTP ${coverRes.status} ${coverRes.headers.get("content-type")}`);
}

try {
  if (mockMode) await runMock(); else await runReal();
} catch (e) {
  console.error("✗ harness 异常:", e);
  failures++;
}
console.log(failures ? `\n${failures} 项失败` : "\n全部通过");
process.exit(failures ? 1 : 0);
