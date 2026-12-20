// 栗子漫画源本地测试 harness：模拟漫读宿主
// （src/sources/venera.ts）注入的全局 API，加载 ../lizimh.js
// 并跑完整链路。
//
//   node tests/lizimh-harness.mjs          真实接口实测（发现→
//                                           分类→排行→搜索→详情→
//                                           章节探测→首图；新版
//                                           章节游客报错）
//   node tests/lizimh-harness.mjs --mock   离线 mock 测试（签名、
//                                           API 入口竞速/TXT 恢复、
//                                           配置刷新、游客探测、
//                                           官方清单、账号登录/
//                                           过期重登、报错映射）
//
// 注意：宿主 Convert.decryptAesEcb 在漫读里是 unsupported
// 占位，这里同样模拟成抛错，验证源内纯 JS AES 解密不依赖宿主。
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { createCipheriv, createHash } from "node:crypto";

const here = dirname(fileURLToPath(import.meta.url));
const code = readFileSync(join(here, "..", "lizimh.js"), "utf8");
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
  decryptAesEcb: () => { throw new Error("unsupported: Convert.decryptAesEcb"); },
};
let storedSettings = {};
let storedData = {};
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
    return Network.sendRequest("GET", url, headers);
  },
  async post(url, headers, data) {
    return Network.sendRequest("POST", url, headers, data);
  },
  async sendRequest(method, url, headers, data) {
    requestLog.push({ method, url, headers, data });
    if (mockMode) {
      const r = mockHandler(url, headers, method, data);
      if (r.delay) await new Promise((res) => setTimeout(res, r.delay));
      if (r.throw) throw new Error(r.throw);
      return {
        status: r.status ?? 200,
        headers: r.headers ?? {},
        body: r.body ?? "",
      };
    }
    const res = await fetch(url, { method, headers, body: data });
    return {
      status: res.status,
      headers: Object.fromEntries(res.headers),
      body: await res.text(),
    };
  },
};

const UI = { showMessage: () => {}, showDialog: () => {} };

function loadSource(preset = {}) {
  storedSettings = preset.settings || {};
  storedData = preset.data || {};
  if (!("_cfg_at" in storedData)) {
    // 默认跳过后台配置刷新，单独用例再打开
    storedData._cfg_at = String(Date.now());
  }
  requestLog.length = 0;
  const m = code.match(/class\s+([A-Za-z_$][\w$]*)\s+extends\s+ComicSource/);
  if (!m) throw new Error("找不到 class X extends ComicSource");
  const host = {
    ComicSource, Comic, ComicDetails, Network, Convert, UI,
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
async function expectThrow(label, fn, includes) {
  try {
    await fn();
    check(label, false, "未抛错");
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    check(label, msg.includes(includes), msg.slice(0, 120));
  }
}

/* ---------- mock 数据 ---------- */

const item = (id, name) => ({
  id, name, author: "作者甲", tags: "热血,玄幻", content: "简介",
  picY: `/picY/${id}.jpg`, picX: "", nums: 10, isend: 1, score: 8.5,
});
const ok = (data) => ({
  body: JSON.stringify({ code: 201, msg: "Success", data }),
});
const configData = {
  cfg_general: {
    category_tabs: ["热血", "恋爱"],
    img_generator: {
      code: Buffer.from(
        'var MEDIA_DOMAIN = "https://plain.example.net";\n'
        + 'var R2_PUBLIC = "https://jp.example.net";\n'
        + 'var CF_DOMAIN = "https://cf.example.net";\n',
        "utf8").toString("base64"),
      generators: [],
    },
  },
  cfg_comic_class: [
    { id: 1, name: "国漫" }, { id: 2, name: "日漫" },
    { id: 5, name: "精选推荐" },
  ],
};
const detailData = {
  id: 100, name: "测试漫画", author: "作者甲,作者乙", tags: "热血,玄幻",
  content: "详情简介", picY: "/picY/100.jpg", picX: "", score: 9.1,
  nums: 3, isend: 1,
  chapters: [
    { id: 9003, name: "第3话", order: 3, cover: "$jp$/3/100/333/3-AbC12.webp", created_at: "2026-12-19 10:00:00" },
    { id: 9001, name: "第1话", order: 1, cover: "/2/100/111/25.jpg", created_at: "2026-12-01 10:00:00" },
    { id: 9002, name: "第2话", order: 2, cover: "/2/100/222/9.jpg", created_at: "2026-12-10 10:00:00" },
  ],
};

// 图片探测 mock：pages 集合决定存在性
function imageMock(url, existsPages) {
  const m = /\/(\d+)\.([A-Za-z0-9]+)$/.exec(url);
  const page = m ? Number(m[1]) : 0;
  if (existsPages.has(page)) {
    return {
      status: 206,
      headers: {
        "content-type": "image/jpeg",
        "content-range": "bytes 0-0/200000",
      },
      body: "x",
    };
  }
  return { status: 404, headers: { "content-type": "application/json" }, body: "{}" };
}
const pageSet = (first, last) => {
  const s = new Set();
  for (let n = first; n <= last; n++) s.add(n);
  return s;
};

function defaultMock(url, headers) {
  if (url.includes("/app/api/configv2")) return ok(configData);
  if (url.includes("/app/api/home/data")) {
    return ok({
      home_content_list: [
        { title: "热播日漫", comic_list: [item(11, "日漫甲")] },
        { title: "精选国漫", comic_list: [item(12, "国漫甲")] },
        { title: "为你推荐", comic_list: [item(13, "推荐甲")] },
      ],
    });
  }
  if (url.includes("/app/api/rank/list")) {
    return ok({
      rank_list: [
        { name: "日漫", comic_list: [item(21, "排行日")] },
        { name: "国漫", comic_list: [item(22, "排行国"), item(21, "排行日")] },
        { name: "韩漫", comic_list: [item(23, "排行韩")] },
      ],
    });
  }
  if (url.includes("/app/api/category/list")) {
    const list = Array.from({ length: 15 }, (_, i) => item(1000 + i, "分类" + i));
    return ok({ category_list: list });
  }
  if (url.includes("/app/api/search/full")) {
    return ok({ search_full: [item(31, "搜索甲"), item(32, "搜索乙")] });
  }
  if (url.includes("/app/api/v2/detail/100")) return ok(detailData);
  if (url.includes("/app/api/user/login")) {
    let body = {};
    try { body = JSON.parse(arguments[3] || "{}"); } catch (e) { }
    if (body.email === "user@example.com" && body.pwd === "secret-pwd") {
      return ok({ token: "login-token" });
    }
    return {
      status: 400,
      body: JSON.stringify({ code: 400, msg: "用户不存在", data: {} }),
    };
  }
  if (url.includes("/app/api/chapter/v3/9003")) {
    if (headers && (headers.authorization === "good-token"
      || headers.authorization === "login-token")) {
      return ok({
        pics: [
          "$jp$/3/100/333/1-AaAa1.webp",
          "$jp$/3/100/333/2-BbBb2.webp",
          "/2/100/333/3.jpg",
        ],
      });
    }
    return { status: 401, body: JSON.stringify({ code: 401, msg: "无权限" }) };
  }
  if (url.includes("media.imgo.buzz/2/100/111/")) {
    return imageMock(url, pageSet(1, 30));
  }
  if (url.includes("media.imgo.buzz/2/100/222/")) {
    return imageMock(url, pageSet(5, 20));
  }
  return { status: 404, body: "{}" };
}

async function runMock() {
  // 1) 发现/分类/排行/搜索/详情/游客探测
  mockHandler = defaultMock;
  let src = loadSource();
  check("key/version", src.key === "lizimh" && src.version === "1.0.2");
  const explore = await src.explore[0].load();
  const titles = Object.keys(explore);
  check("发现分区顺序与无推荐",
    titles[0] === "热门排行" && titles[1] === "最近更新"
    && titles.includes("热播日漫") && !titles.some((t) => t.includes("推荐")),
    titles.join("/"));
  check("热门去重", explore["热门排行"].length === 3);
  check("封面走普通图床",
    explore["最近更新"][0].cover.startsWith("https://media.imgo.buzz/picY/"));
  const homeReq = requestLog.find((r) => r.url.includes("/app/api/home/data"));
  check("签名参数", !!homeReq && homeReq.url.includes("lzsign=")
    && homeReq.url.includes("packname=com.jy.zyds")
    && /[?&]t=\d{10}/.test(homeReq.url));

  const latest = await src.categoryComics.load("最近更新", "latest", null, 1);
  check("最近更新满页可翻", latest.comics.length === 15 && latest.maxPage === 2);
  const tag = await src.categoryComics.load("热血", "tag:热血", null, 2);
  check("题材分类参数",
    requestLog.some((r) => r.url.includes("tag=%E7%83%AD%E8%A1%80&page=2"))
    && tag.comics.length === 15);
  const rankAll = await src.categoryComics.ranking.load("all", 1);
  const rankGuo = await src.categoryComics.ranking.load("国漫", 1);
  check("排行全部/国漫", rankAll.comics.length === 3
    && rankGuo.comics.length === 2);
  const search = await src.search.load("测试", null, 1);
  check("搜索", search.comics.length === 2 && search.maxPage === 1);
  await expectThrow("空搜索报错", () => src.search.load("  ", null, 1),
    "请输入搜索关键词");

  const info = await src.comic.loadInfo("100");
  check("详情章节序號 key 与排序",
    [...info.chapters.keys()].join(",") === "1,2,3"
    && info.chapters.get("3") === "第3话");
  check("详情标签/状态", info.tags.get("作者").length === 2
    && info.tags.get("状态")[0] === "连载中");
  const ep1 = await src.comic.loadEp("100", "1");
  check("游客探测整章 30 页", ep1.images.length === 30
    && ep1.images[0].endsWith("/1.jpg") && ep1.images[29].endsWith("/30.jpg"),
    ep1.images.length + " 页");
  const ep2 = await src.comic.loadEp("100", "2");
  check("起始页偏移探测", ep2.images.length === 16
    && ep2.images[0].endsWith("/5.jpg") && ep2.images[15].endsWith("/20.jpg"));
  await expectThrow("新版章节游客中文报错",
    () => src.comic.loadEp("100", "3"), "邮箱和密码");
  const thumb = await src.comic.onThumbnailLoad("https://media.imgo.buzz/picY/1.jpg");
  check("封面防盗链头", !!thumb.headers.Referer && !!thumb.headers["User-Agent"]);

  // 2) 官方清单（填凭证）
  src = loadSource({ settings: { authToken: "Bearer good-token" } });
  await src.comic.loadInfo("100");
  const ep3 = await src.comic.loadEp("100", "3");
  check("官方清单 $jp$ 走新版图床", ep3.images.length === 3
    && ep3.images[0].startsWith("https://t2.yuhao.asia/3/100/333/")
    && ep3.images[2].startsWith("https://media.imgo.buzz/"),
    ep3.images[0]);
  check("凭证只发 API 入口",
    requestLog.filter((r) => r.headers && r.headers.authorization)
      .every((r) => r.url.startsWith("https://mh.lizimh.net/")));

  // 2b) 账号登录：填邮箱密码自动登录读新章、失败报错、退出
  mockHandler = defaultMock;
  src = loadSource({
    settings: {
      accountEmail: "user@example.com", accountPassword: "secret-pwd",
    },
  });
  await src.comic.loadInfo("100");
  const epLogin = await src.comic.loadEp("100", "3");
  check("存账号密码自动登录读新章", epLogin.images.length === 3
    && storedData.officialSession_v1
    && storedData.officialSession_v1.token === "login-token");
  const loginReq = requestLog.find((r) => r.url.includes("/app/api/user/login"));
  check("登录走 HTTPS 签名 POST",
    !!loginReq && loginReq.method === "POST"
    && loginReq.url.startsWith("https://mh.lizimh.net/")
    && loginReq.url.includes("lzsign="));
  check("密码只发登录接口",
    requestLog.filter((r) => String(r.data || "").includes("secret-pwd"))
      .every((r) => r.url.includes("/app/api/user/login")));

  src = loadSource({
    settings: {
      accountEmail: "nobody@example.com", accountPassword: "wrong",
    },
  });
  await expectThrow("错误账号中文报错", () => src.login(), "用户不存在");
  await expectThrow("邮箱格式校验",
    () => src.login("not-an-email", "x"), "完整邮箱");

  // token 过期（chapter 401）→ 自动重登换新 token 再读
  mockHandler = (url, headers, method, data) => {
    if (url.includes("/app/api/chapter/v3/9003")
      && headers && headers.authorization === "stale-token") {
      return { status: 401, body: JSON.stringify({ code: 401, msg: "无权限" }) };
    }
    return defaultMock(url, headers, method, data);
  };
  src = loadSource({
    settings: {
      accountEmail: "user@example.com", accountPassword: "secret-pwd",
    },
    data: {
      officialSession_v1: { token: "stale-token", createdAt: 1 },
    },
  });
  await src.comic.loadInfo("100");
  const epRelogin = await src.comic.loadEp("100", "3");
  check("token 过期自动重登", epRelogin.images.length === 3
    && storedData.officialSession_v1.token === "login-token");

  // 已登录但今日未完成广告任务解锁：chapter 恒 401，
  // 自动重登后仍 401，应提示去官方 App 做广告任务，
  // 不能误报成没填凭证
  mockHandler = (url, headers, method, data) => {
    if (url.includes("/app/api/chapter/v3/9003")) {
      return { status: 401, body: JSON.stringify({ code: 401, msg: "无权限" }) };
    }
    return defaultMock(url, headers, method, data);
  };
  src = loadSource({
    settings: {
      accountEmail: "user@example.com", accountPassword: "secret-pwd",
    },
    data: {
      officialSession_v1: { token: "login-token", createdAt: 1 },
    },
  });
  await src.comic.loadInfo("100");
  await expectThrow("已登录未解锁提示广告任务",
    () => src.comic.loadEp("100", "3"), "今日未解锁");
  await expectThrow("未解锁提示含官方App任务中心",
    () => src.comic.loadEp("100", "3"), "任务中心完成广告任务");

  // 已登录未解锁的真机形态：token 过鉴权后 chapter 回
  // HTTP 400 业务拒绝（带 msg）。应提示广告任务、带服务器
  // msg、不误导关 VPN、不重登、不刷入口/TXT 恢复
  let chapterCalls = 0;
  let loginCalls = 0;
  let dohCalls = 0;
  mockHandler = (url, headers, method, data) => {
    if (url.includes("dns.google") || url.includes("dns.alidns.com")) {
      dohCalls++;
    }
    if (url.includes("/app/api/user/login")) loginCalls++;
    if (url.includes("/app/api/chapter/v3/9003")) {
      chapterCalls++;
      return {
        status: 400,
        body: JSON.stringify({ code: 400, msg: "请先完成广告任务", data: null }),
      };
    }
    return defaultMock(url, headers, method, data);
  };
  src = loadSource({
    settings: {
      accountEmail: "user@example.com", accountPassword: "secret-pwd",
    },
    data: {
      officialSession_v1: { token: "login-token", createdAt: 1 },
    },
  });
  await src.comic.loadInfo("100");
  let err400 = "";
  try { await src.comic.loadEp("100", "3"); } catch (e) { err400 = String(e); }
  check("400未解锁提示广告任务+服务器msg",
    err400.includes("今日未解锁") && err400.includes("任务中心完成广告任务")
    && err400.includes("服务器提示：请先完成广告任务"),
    err400.slice(0, 120));
  check("400不误导关VPN/不说游客",
    !err400.includes("关 VPN") && !err400.includes("游客拿不到"));
  check("400不重登不刷入口不走TXT",
    chapterCalls === 1 && loginCalls === 0 && dohCalls === 0,
    `chapter ${chapterCalls} login ${loginCalls} doh ${dohCalls}`);

  // 退出登录后会话清除，手填凭证也不再自动启用
  src = loadSource({ settings: { authToken: "good-token" } });
  check("手填凭证兜底", src.authToken() === "good-token");
  src.logout();
  check("退出后凭证停用", src.authToken() === "");

  // 3) API 入口竞速：记住的坏入口 403，默认入口成功并改记
  mockHandler = (url, headers) => {
    if (url.startsWith("https://bad.example.com")) {
      return { status: 403, body: "forbidden" };
    }
    return defaultMock(url, headers);
  };
  src = loadSource({ data: { _api_base: "https://bad.example.com" } });
  const recovered = await src.search.load("测试", null, 1);
  check("坏入口自动切换", recovered.comics.length === 2
    && storedData._api_base === "https://mh.lizimh.net");

  // 4) TXT 域名恢复：默认入口全挂，DoH 下发新入口
  const txtCipher = createCipheriv(
    "aes-256-ecb",
    Buffer.from("f8d992c74b29491d8a3e3fd5f07389d8", "utf8"), null);
  const txtValue = Buffer.concat([
    txtCipher.update(Buffer.from("https://newapi.example.com/", "utf8")),
    txtCipher.final(),
  ]).toString("base64");
  mockHandler = (url, headers) => {
    if (url.includes("dns.google") || url.includes("dns.alidns.com")) {
      if (url.includes("adnet.lizimh.com")) {
        return {
          body: JSON.stringify({
            Status: 0,
            Answer: [{ type: 16, data: `"${txtValue}"` }],
          }),
        };
      }
      return { body: JSON.stringify({ Status: 0, Answer: [] }) };
    }
    if (url.startsWith("https://newapi.example.com")) {
      return defaultMock(url, headers);
    }
    return { status: 503, body: "down" };
  };
  src = loadSource();
  const viaTxt = await src.search.load("测试", null, 1);
  check("TXT 恢复新入口", viaTxt.comics.length === 2
    && storedData._api_base === "https://newapi.example.com");

  // 5) 业务拒绝 fatal：不换入口、不走 TXT
  let apiCalls = 0;
  mockHandler = (url) => {
    if (url.includes("/app/api/")) {
      apiCalls++;
      return { body: JSON.stringify({ code: 500, msg: "服务维护" }) };
    }
    return { status: 404, body: "{}" };
  };
  src = loadSource();
  await expectThrow("业务拒绝中文报错",
    () => src.search.load("测试", null, 1), "code 500");
  check("业务拒绝不刷入口", apiCalls === 1, apiCalls + " 次");

  // 6) 图片线路 fallback：普通图床 403，备用线探测成功
  mockHandler = (url, headers) => {
    if (url.includes("media.imgo.buzz/2/100/111/")) {
      return { status: 403, body: "forbidden" };
    }
    if (url.includes("fmimg.lizimh.net/jp/2/100/111/")) {
      return imageMock(url, pageSet(1, 12));
    }
    return defaultMock(url, headers);
  };
  src = loadSource();
  await src.comic.loadInfo("100");
  const epFallback = await src.comic.loadEp("100", "1");
  check("图床 fallback 探测", epFallback.images.length === 12
    && epFallback.images[0].startsWith("https://fmimg.lizimh.net/jp/"));

  // 7) 配置刷新：图床与分类以服务端为准（去掉精选推荐）
  mockHandler = defaultMock;
  src = loadSource({ data: { _cfg_at: "0" } });
  await new Promise((res) => setTimeout(res, 50));
  check("配置刷新图片线路",
    src.absImage("/picY/1.jpg").startsWith("https://plain.example.net/")
    && src.absImage("$jp$/3/1/2/3.webp").startsWith("https://jp.example.net/"));
  const classPart = src.category.parts.find((p) => p.name === "地区");
  check("配置刷新分类去推荐",
    classPart.categories.join(",") === "国漫,日漫");
}

/* ---------- 真实接口 ---------- */

async function rangeCheck(url) {
  const res = await fetch(url, {
    headers: {
      "User-Agent": "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15",
      "Referer": "https://www.lizimh.com/",
      "Range": "bytes=0-0",
    },
  });
  await res.arrayBuffer();
  return res.status;
}

async function runReal() {
  const src = loadSource({ data: { _cfg_at: "0" } });
  const explore = await src.explore[0].load();
  const titles = Object.keys(explore);
  console.log("发现分区:", titles.map(
    (t) => `${t}:${explore[t].length}`).join(" / "));
  check("发现有热门与最近更新",
    !!explore["热门排行"]?.length && !!explore["最近更新"]?.length);
  check("发现无推荐分区", !titles.some((t) => t.includes("推荐")));

  const latest = await src.categoryComics.load("最近更新", "latest", null, 1);
  console.log("最近更新:", latest.comics.length, "maxPage", latest.maxPage);
  check("最近更新有数据", latest.comics.length > 0);
  const tag = await src.categoryComics.load("热血", "tag:热血", null, 1);
  check("题材分类有数据", tag.comics.length > 0, tag.comics.length + " 本");
  const cls = await src.categoryComics.load("国漫", "class:1", null, 1);
  check("地区分类有数据", cls.comics.length > 0, cls.comics.length + " 本");
  const rank = await src.categoryComics.ranking.load("all", 1);
  check("排行有数据", rank.comics.length > 0, rank.comics.length + " 本");
  const search = await src.search.load("斗破苍穹", null, 1);
  check("搜索有数据", search.comics.length > 0, search.comics.length + " 本");

  // 详情 + 游客探测一章旧格式 + 新版章节报错
  let probed = null;
  let jpError = "";
  for (const comic of latest.comics.slice(0, 6)) {
    const info = await src.comic.loadInfo(comic.id);
    const keys = [...(info.chapters?.keys() || [])];
    console.log(`详情 ${comic.id}: 章节 ${keys.length}`);
    if (!keys.length) continue;
    if (!probed) {
      try {
        const ep = await src.comic.loadEp(comic.id, keys[0]);
        if (ep.images.length) {
          probed = { comic, info, ep };
          console.log(`首章探测: ${ep.images.length} 页, 首图 ${ep.images[0]}`);
        }
      } catch (e) {
        console.log("首章探测失败:", String(e).slice(0, 100));
      }
    }
    if (!jpError && keys.length > 1) {
      try {
        const ep = await src.comic.loadEp(comic.id, keys[keys.length - 1]);
        console.log(`末章可读: ${ep.images.length} 页`);
        jpError = "(末章游客可读)";
      } catch (e) {
        jpError = e instanceof Error ? e.message : String(e);
        console.log("末章游客报错:", jpError.slice(0, 100));
      }
    }
    if (probed && jpError) break;
  }
  check("详情+首章探测成功", !!probed,
    probed ? `${probed.ep.images.length} 页` : "未找到可探测样本");
  if (probed) {
    const coverStatus = await rangeCheck(probed.info.cover);
    const firstStatus = await rangeCheck(probed.ep.images[0]);
    const lastStatus = await rangeCheck(
      probed.ep.images[probed.ep.images.length - 1]);
    console.log(`封面 ${coverStatus} / 首图 ${firstStatus} / 末图 ${lastStatus}`);
    check("封面与首末图可加载",
      [coverStatus, firstStatus, lastStatus]
        .every((s) => s === 200 || s === 206));
  }
  check("末章游客路径明确（可读或中文报错）",
    jpError === "(末章游客可读)" || jpError.includes("邮箱和密码"),
    jpError.slice(0, 80));
  // 真实登录接口只测错误账号报错路径（不注册、不用真实凭证）
  await expectThrow("真实登录错误账号报错",
    () => src.login("probe-nonexistent-20261220@example.invalid", "wrong-password"),
    "登录未成功");
}

(mockMode ? runMock() : runReal()).then(() => {
  console.log(failures ? `\n${failures} 项失败` : "\n全部通过");
  process.exit(failures ? 1 : 0);
}).catch((e) => {
  console.error("harness 异常:", e);
  process.exit(1);
});
