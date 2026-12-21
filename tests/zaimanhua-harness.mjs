// 再漫画源本地测试 harness：模拟漫读宿主注入的全局 API，
// 加载 ../zaimanhua.js 并跑完整链路。
//
//   node tests/zaimanhua-harness.mjs          真实接口实测
//   node tests/zaimanhua-harness.mjs --mock   离线 mock 测试
import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const here = dirname(fileURLToPath(import.meta.url));
const code = readFileSync(join(here, "..", "zaimanhua.js"), "utf8");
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
  md5: (bytes) => createHash("md5").update(bytes).digest(),
  hexEncode: (bytes) => Buffer.from(bytes).toString("hex"),
};

let mockHandler = null;
const requestLog = [];
const Network = {
  async get(url, headers) {
    requestLog.push(url);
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
    requestLog.push(url);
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

const item = (id, title) => ({
  id: 0, comic_id: id, title, authors: "作者甲", status: "连载中",
  types: "热血/冒险", cover: "https://images.zaimanhua.com/img/webpic/1/x.jpg",
  last_update_chapter_name: "第2话",
});
const ok = (data) => ({ body: JSON.stringify({ errno: 0, errmsg: "", data }) });

function baseMock(url, headers, body) {
  if (url.includes("images.zaimanhua.com")) {
    return { status: 206, body: "x".repeat(262144) };
  }
  if (url.includes("account-api.zaimanhua.com")) {
    if (body && body.includes("username=tester")
      && body.includes("passwd=" + createHash("md5").update("secret").digest("hex"))) {
      return ok({ user: { token: "tok123" } });
    }
    return { body: JSON.stringify({ errno: 1, errmsg: "密码错误" }) };
  }
  if (url.includes("comic/update/list")) return ok([item(1, "甲漫画"), item(2, "乙漫画")]);
  if (url.includes("comic/rank/list")) return ok([item(3, "丙漫画")]);
  if (url.includes("comic/filter/list")) {
    return ok({ comicList: [{ ...item(4, "丁漫画"), id: 4, comic_id: 0, name: "丁漫画" }], totalNum: 45 });
  }
  if (url.includes("search/index")) {
    return ok({ list: [{ ...item(5, "海贼"), id: 5, comic_id: 0 }], total: 1 });
  }
  if (url.includes("comic/detail/")) {
    return ok({ data: {
      title: "甲漫画", cover: "https://images.zaimanhua.com/c.jpg",
      description: "简介", last_updatetime: 1700000000,
      last_update_chapter_name: "第2话",
      authors: [{ tag_name: "作者甲" }], status: [{ tag_name: "连载中" }],
      types: [{ tag_name: "热血" }],
      chapters: [{ title: "连载", data: [
        { chapter_id: 102, chapter_title: "2话", chapter_name: "2 标题", is_fee: false },
        { chapter_id: 101, chapter_title: "1话", chapter_name: "1", is_fee: true },
      ] }],
    } });
  }
  if (url.includes("comic/chapter/")) {
    return ok({ data: { canRead: true, page_url_hd: [
      "https://images.zaimanhua.com/img/a.jpg?sign=s&t=1",
      "https://images.zaimanhua.com/img/b.jpg?sign=s&t=1",
    ] } });
  }
  return { status: 404, body: JSON.stringify({ errno: 404, errmsg: "not found" }) };
}

async function runMock() {
  mockHandler = baseMock;
  const src = loadSource();
  check("元信息（key 沿用官方 zaimanhua）",
    src.key === "zaimanhua" && src.version === "1.0.0" && src.name === "再漫画");
  check("设置默认（接口 v4api）",
    src.settings.apiHost.default === "v4api.zaimanhua.com"
    && src.settings.apiHost.options.length === 3);

  const explore = await src.explore[0].load();
  check("发现四分区无推荐",
    Object.keys(explore).join() === "最近更新,周排行,总排行,热血"
    && explore["最近更新"].length === 2
    && explore["最近更新"][0].id === "1");

  const cat = await src.categoryComics.load("热血", "theme:3248", ["2", "0", "0", "0"], 1);
  check("题材分类（filter id 兜底 + maxPage）",
    cat.comics[0].id === "4" && cat.maxPage === 3);
  const rank = await src.categoryComics.ranking.load("3", 1);
  check("排行", rank.comics.length === 1 && rank.maxPage === 10);
  const search = await src.search.load("海贼", [], 1);
  check("搜索", search.comics[0].id === "5");

  const info = await src.comic.loadInfo("1");
  const chs = [...info.chapters.get("连载").entries()];
  check("详情章节反转+付费标记",
    chs[0][0] === "101" && chs[0][1].includes("付费")
    && chs[1][0] === "102" && info.tags["作者"][0] === "作者甲");

  const ep = await src.comic.loadEp("1", "101");
  check("正文图片", ep.images.length === 2);
  const img = await src.comic.onImageLoad(ep.images[0]);
  check("onImageLoad 头组合", !!img.headers["User-Agent"]
    && img.headers["Accept-Language"].includes("zh"));
  const thumb = await src.comic.onThumbnailLoad("https://images.zaimanhua.com/c.jpg");
  check("onThumbnailLoad 头组合", !!thumb.headers["User-Agent"]);

  // 403 换组合：组合1（zh-CN+manhua Referer）403，组合2 过
  const src2 = loadSource();
  mockHandler = (url, headers, body) => {
    if (url.includes("images.zaimanhua.com")
      && headers.Referer === "https://manhua.zaimanhua.com/") {
      return { status: 403, body: "forbidden" };
    }
    return baseMock(url, headers, body);
  };
  const ep2 = await src2.comic.loadEp("1", "101");
  check("图片 403 自动换组合", ep2.images.length === 2
    && src2.rememberedCombo === 1);

  // API 域名故障切换：v4api 500，v3api 过
  const src3 = loadSource();
  mockHandler = (url, headers, body) => {
    if (url.includes("v4api.zaimanhua.com")) return { status: 500, body: "{}" };
    return baseMock(url, headers, body);
  };
  const upd = await src3.loadUpdate(1);
  check("API 域名自动切换", upd.comics.length === 2
    && src3.activeApiHost === "v3api.zaimanhua.com");

  // 登录：md5 密码、token 保存；错误带服务器提示
  mockHandler = baseMock;
  const src4 = loadSource();
  await src4.login("tester", "secret");
  check("登录保存 token", storedData.token === "tok123");
  let loginErr = "";
  try { await src4.login("tester", "wrong"); } catch (e) { loginErr = String(e); }
  check("登录失败带服务器提示", loginErr.includes("密码错误"));

  // 业务拒绝带 errmsg，不误报网络
  mockHandler = () => ({ body: JSON.stringify({ errno: 9, errmsg: "漫画不存在" }) });
  let bizErr = "";
  try { await loadSource().loadUpdate(1); } catch (e) { bizErr = String(e); }
  check("业务拒绝中文报错", bizErr.includes("漫画不存在") && !bizErr.includes("VPN"));
}

/* ---------- 真实接口 ---------- */

async function runReal() {
  const src = loadSource();
  check("元信息", src.key === "zaimanhua" && src.version === "1.0.0");
  const explore = await src.explore[0].load();
  for (const [k, v] of Object.entries(explore)) {
    check(`发现「${k}」`, v.length > 0, `${v.length} 本，首本 ${v[0]?.title}`);
  }
  const cat = await src.categoryComics.load("热血", "theme:3248", ["2", "0", "0", "0"], 1);
  check("题材分类热血", cat.comics.length > 0, `${cat.comics.length} 本 maxPage=${cat.maxPage}`);
  const rank = await src.categoryComics.ranking.load("1", 1);
  check("周排行", rank.comics.length > 0, `${rank.comics.length} 本`);
  const search = await src.search.load("海贼王", [], 1);
  check("搜索海贼王", search.comics.length > 0, `${search.comics.length} 本，首本 ${search.comics[0]?.title}`);

  const first = explore["最近更新"][0];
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
