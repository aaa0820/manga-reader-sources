// 审核测试源 mock harness：模拟漫读宿主注入的全局 API，
// 加载同目录 4 个测试源并跑完整链路断言。
//
//   node demo-harness.mjs           本地断言 + example.com 占位页实抓
//   node demo-harness.mjs --picsum  额外实抓 picsum 封面/正文图校验
//
// JS 源（demo-comic/demo-offline/demo-offline-novel）断言期间
// Network 一律抛错，证明数据全本地、离线源断网可用；
// Legado 源（demo-novel.json）按宿主 legado.ts 语义模拟：
// 先抓 searchUrl/exploreUrl/bookUrl/chapterUrl 页面（必须 200），
// 再执行 jsLib + @js 规则生成虚构数据。
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const here = dirname(fileURLToPath(import.meta.url));
const checkPicsum = process.argv.includes("--picsum");

let failures = 0;
function check(label, cond, extra = "") {
  console.log(`${cond ? "✓" : "✗"} ${label}${extra ? " — " + extra : ""}`);
  if (!cond) failures++;
}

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
class ComicSource {
  name = ""; key = ""; version = ""; minAppVersion = ""; url = "";
  loadSetting() { return null; }
  loadData() { return null; }
  saveData() {}
  deleteData() {}
}
const Network = {
  async get() { throw new Error("mock 断网：测试源不应发网络请求"); },
  async post() { throw new Error("mock 断网：测试源不应发网络请求"); },
};

function loadJsSource(file) {
  const code = readFileSync(join(here, file), "utf8");
  const m = code.match(/class\s+([A-Za-z_$][\w$]*)\s+extends\s+ComicSource/);
  if (!m) throw new Error(file + " 找不到 class X extends ComicSource");
  const host = {
    ComicSource, Comic, ComicDetails, Network,
    Convert: {},
    APP: { version: "1.6.0", locale: "zh_CN", platform: "android" },
    randomInt: (min, max) =>
      Math.floor(Math.random() * (max - min + 1)) + min,
    console,
  };
  const names = Object.keys(host);
  const Cls = new Function(...names,
    `"use strict";\n${code}\nreturn ${m[1]};`)(
    ...names.map((n) => host[n]));
  const inst = new Cls();
  inst.init?.();
  return inst;
}

/* ---------- 漫画源全链路（demo-comic / demo-offline 共用） ---------- */

async function runComic(file, expectKey, imageCheck) {
  const src = loadJsSource(file);
  check(`${file} 元信息`, src.key === expectKey
    && /测试|演示/.test(src.name) && !!src.version,
    `name=${src.name} key=${src.key} v${src.version}`);

  const explore = await src.explore[0].load(null);
  const parts = Object.entries(explore);
  check(`${file} 发现页分区`, parts.length === 3
    && parts.every(([, list]) => list.length > 0),
    parts.map(([t, l]) => `${t}:${l.length}`).join(" "));
  const first = parts[0][1][0];
  check(`${file} 发现首本封面`, imageCheck(first.cover), first.cover.slice(0, 80));

  const all = await src.categoryComics.load("全部测试漫画", "all", ["popular"], 1);
  check(`${file} 分类-全部 8 部`, all.comics.length === 8 && all.maxPage === 1,
    `${all.comics.length} 部`);
  const tag = await src.categoryComics.load("奇幻", "tag:奇幻", ["popular"], 1);
  check(`${file} 分类-题材过滤`, tag.comics.length > 0
    && tag.comics.every((c) => c.tags.includes("奇幻")),
    `${tag.comics.length} 部`);
  const fin = await src.categoryComics.load("已完结", "finished", ["latest"], 1);
  check(`${file} 分类-状态过滤`, fin.comics.length === 3, `${fin.comics.length} 部`);

  for (const opt of ["day", "week", "month", "total"]) {
    const rank = await src.categoryComics.ranking.load(opt, 1);
    if (rank.comics.length !== 8) {
      check(`${file} 排行 ${opt}`, false, `${rank.comics.length} 部`);
    }
  }
  check(`${file} 排行四榜均 8 部`, src.category.enableRankingPage === true);

  const search = await src.search.load("星尘", [], 1);
  check(`${file} 搜索命中`, search.comics.length === 1
    && search.comics[0].title.includes("星尘邮局"),
    search.comics.map((c) => c.title).join("/"));
  const searchAll = await src.search.load("测试", [], 1);
  check(`${file} 搜索「测试」返回全部`, searchAll.comics.length === 8);
  const searchNone = await src.search.load("不存在的词xyz", [], 1);
  check(`${file} 搜索无结果为空列表`, searchNone.comics.length === 0);

  // 详情 + 章节 + 正文：8 部逐部验 3 话 × 6 页
  let epTotal = 0, pageTotal = 0, imagesOk = true;
  for (const c of all.comics) {
    const detail = await src.comic.loadInfo(c.id);
    const group = [...detail.chapters.values()][0];
    if (!detail.title || group.size !== 3) imagesOk = false;
    for (const epId of group.keys()) {
      const ep = await src.comic.loadEp(c.id, epId);
      epTotal++;
      pageTotal += ep.images.length;
      if (ep.images.length !== 6
        || !ep.images.every((u) => imageCheck(u))) imagesOk = false;
      if (new Set(ep.images).size !== 6) imagesOk = false;
    }
  }
  check(`${file} 详情/章节/阅读 8部×3话×6页`,
    imagesOk && epTotal === 24 && pageTotal === 144,
    `${epTotal} 话 ${pageTotal} 页`);
  return src;
}

const demoComic = await runComic("demo-comic.js", "demo_comic",
  (u) => /^https:\/\/picsum\.photos\/seed\/demo-comic-[\w-]+\/600\/800$/.test(u));
const demoOffline = await runComic("demo-offline.js", "demo_offline",
  (u) => u.startsWith("data:image/svg+xml;charset=utf-8,"));

// 离线源 SVG 内容：每页不同色 + 话数/页码文字
{
  const ep = await demoOffline.comic.loadEp("star-post", "star-post-ep2");
  const svgs = ep.images.map((u) => decodeURIComponent(u.split(",")[1]));
  const hues = svgs.map((s) => /hsl\((\d+),65%/.exec(s)?.[1]);
  check("demo-offline 每页不同色+页码文字",
    new Set(hues).size === 6
    && svgs.every((s, i) => s.includes(`第2话 · 第${i + 1}页`)
      && s.includes("星尘邮局")),
    `hues=${hues.join("/")}`);
}

/* ---------- 离线小说 JS 源 ---------- */

{
  const src = loadJsSource("demo-offline-novel.js");
  check("demo-offline-novel 元信息", src.key === "demo_offline_novel"
    && src.type === "novel" && /测试|演示/.test(src.name),
    `name=${src.name} key=${src.key} type=${src.type}`);
  const explore = await src.explore[0].load(null);
  check("demo-offline-novel 发现", explore["测试精选"]?.length === 3
    && explore["测试精选"].every((c) =>
      c.cover.startsWith("data:image/svg+xml")));
  const cat = await src.categoryComics.load("奇幻", "奇幻", [], 1);
  check("demo-offline-novel 分类", cat.comics.length === 2,
    `${cat.comics.length} 部`);
  const search = await src.search.load("纸船", [], 1);
  check("demo-offline-novel 搜索", search.comics.length === 1
    && search.comics[0].title.includes("纸船远航记"));
  let chapters = 0, paragraphs = 0, ok = true;
  for (const c of explore["测试精选"]) {
    const detail = await src.comic.loadInfo(c.id);
    const group = [...detail.chapters.values()][0];
    if (group.size !== 3) ok = false;
    for (const epId of group.keys()) {
      const ch = await src.comic.loadChapter(c.id, epId);
      chapters++;
      paragraphs += ch.paragraphs.length;
      if (!ch.title || !ch.paragraphs.length
        || ch.paragraphs.some((p) => !p.trim())) ok = false;
    }
  }
  check("demo-offline-novel 详情/目录/正文 3部×3章非空",
    ok && chapters === 9, `${chapters} 章 ${paragraphs} 段`);
}

/* ---------- Legado 小说源（按宿主 legado.ts 语义模拟） ---------- */

{
  const src = JSON.parse(readFileSync(join(here, "demo-novel.json"), "utf8"));
  check("demo-novel 元信息", /测试|演示/.test(src.bookSourceName)
    && src.bookSourceType === 0 && src.enabledExplore === true,
    `name=${src.bookSourceName} url=${src.bookSourceUrl}`);

  // 宿主 runJs：jsLib 前置 + @js 代码，参数 result/baseUrl/key/page…
  const runJs = (rule, { baseUrl, key = "", page = 1 }) => {
    const code = rule.replace(/^@js:/i, "");
    const params = ["result", "baseUrl", "java", "key", "page", "book",
      "source", "chapter", "cookie", "cache", "title", "src",
      "nextChapterUrl", "Packages", "__dollar"];
    const fn = new Function(...params,
      `"use strict"; return (async () => { ${src.jsLib}\n${code} })();`);
    return fn("", baseUrl, {}, key, page, {}, {}, {}, {}, {}, "", "", "",
      {}, {});
  };
  const getString = async (rule, ctx, item) => {
    if (!rule) return "";
    if (item && /^[a-zA-Z_][\w]*$/.test(rule) && rule in item) {
      return String(item[rule] ?? "");
    }
    return String(await runJs(rule, ctx) ?? "");
  };
  // 宿主 fetchCtx：先抓页面，2xx/3xx 才跑规则
  const fetchOk = async (url) => {
    const res = await fetch(url, { redirect: "follow" });
    await res.text();
    return res.status;
  };

  const exploreUrls = src.exploreUrl.split("\n")
    .map((l) => l.split("::")[1]);
  check("demo-novel exploreUrl/searchUrl 均为 example.com 根路径占位页",
    [...exploreUrls, src.searchUrl].every((u) =>
      /^https:\/\/example\.com\/\?/.test(u)),
    [...exploreUrls, src.searchUrl].join(" "));

  let exploreCount = 0;
  for (const url of exploreUrls) {
    const status = await fetchOk(url);
    const items = await runJs(src.ruleExplore.bookList, { baseUrl: url });
    if (status !== 200 || !items.length) {
      check(`demo-novel 发现 ${url}`, false, `HTTP ${status} ${items.length} 部`);
    }
    exploreCount += items.length;
  }
  check("demo-novel 发现四分区占位页200+规则出书", exploreCount === 3 + 2 + 1 + 1,
    `共 ${exploreCount} 条次`);

  const searchStatus = await fetchOk(src.searchUrl);
  const found = await runJs(src.ruleSearch.bookList,
    { baseUrl: src.searchUrl, key: "月亮" });
  const foundAll = await runJs(src.ruleSearch.bookList,
    { baseUrl: src.searchUrl, key: "测试" });
  check("demo-novel 搜索", searchStatus === 200 && found.length === 1
    && found[0].name.includes("月亮邮差") && foundAll.length === 3,
    `HTTP ${searchStatus} 命中 ${found.length}/全部 ${foundAll.length}`);

  let chapters = 0, paragraphs = 0, ok = true;
  for (const item of foundAll) {
    const bookUrl = await getString(src.ruleSearch.bookUrl,
      { baseUrl: src.searchUrl }, item);
    if (!/^https:\/\/example\.com\/\?demo_novel_book=/.test(bookUrl)) ok = false;
    if (await fetchOk(bookUrl) !== 200) ok = false;
    const ctx = { baseUrl: bookUrl };
    const name = await getString(src.ruleBookInfo.name, ctx);
    const author = await getString(src.ruleBookInfo.author, ctx);
    const intro = await getString(src.ruleBookInfo.intro, ctx);
    const cover = await getString(src.ruleBookInfo.coverUrl, ctx);
    const tocUrl = await getString(src.ruleBookInfo.tocUrl, ctx);
    if (name !== item.name || !author || !intro
      || !cover.startsWith("https://picsum.photos/seed/")
      || tocUrl !== bookUrl) ok = false;
    const toc = await runJs(src.ruleToc.chapterList, ctx);
    if (toc.length !== 3) ok = false;
    for (const ch of toc) {
      const chapterUrl = await getString(src.ruleToc.chapterUrl, ctx, ch);
      const chapterName = await getString(src.ruleToc.chapterName, ctx, ch);
      if (!/^https:\/\/example\.com\/\?demo_novel_book=/.test(chapterUrl)
        || !chapterName) ok = false;
      if (await fetchOk(chapterUrl) !== 200) ok = false;
      const cctx = { baseUrl: chapterUrl };
      const title = await getString(src.ruleContent.title, cctx);
      const content = await getString(src.ruleContent.content, cctx);
      const paras = content.split(/\n+/).filter((p) => p.trim());
      chapters++;
      paragraphs += paras.length;
      if (title !== chapterName || !paras.length
        || content.trim().length < 80) ok = false;
    }
  }
  check("demo-novel 详情/目录/正文 3部×3章非空（占位页全200）",
    ok && chapters === 9, `${chapters} 章 ${paragraphs} 段`);
}

/* ---------- index.json 与源文件一致性 ---------- */

{
  const index = JSON.parse(readFileSync(join(here, "index.json"), "utf8"));
  const keys = index.map((e) => e.key);
  check("index.json 4 条且 key 独立不重复",
    index.length === 4 && new Set(keys).size === 4, keys.join(" "));
  check("index.json 小说条目标 type=novel",
    index.filter((e) => e.type === "novel").length === 2);
  const legado = JSON.parse(readFileSync(join(here, "demo-novel.json"), "utf8"));
  check("index.json Legado key 与宿主派生 key 一致",
    keys.includes(`legado:${legado.bookSourceUrl}`));
}

/* ---------- picsum 实抓（可选） ---------- */

if (checkPicsum) {
  const detail = await demoComic.comic.loadInfo("star-post");
  const ep = await demoComic.comic.loadEp("star-post", "star-post-ep1");
  for (const [label, url] of [["封面", detail.cover],
    ["正文首图", ep.images[0]], ["正文末图", ep.images[5]]]) {
    const res = await fetch(url, { headers: { Range: "bytes=0-4095" } });
    const type = res.headers.get("content-type") || "";
    await res.arrayBuffer();
    check(`picsum ${label} 实抓`, (res.status === 200 || res.status === 206)
      && /^image\//.test(type), `HTTP ${res.status} ${type} ${url}`);
  }
}

console.log(failures ? `\n${failures} 项失败` : "\n全部通过");
process.exit(failures ? 1 : 0);
