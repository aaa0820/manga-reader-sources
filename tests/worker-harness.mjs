// 哔哩图片代理 Worker 离线 mock：模拟图床只放行有界
// Range（无 Range / bytes=a- 全 403，真机实测形态），
// 验证 Worker 分片拼回整图。运行：node tests/worker-harness.mjs
import worker from "../proxy-example/worker.js";

const TOTAL = 600000;
const IMG = new Uint8Array(TOTAL);
for (let i = 0; i < TOTAL; i++) IMG[i] = i % 251;

let upstreamRanges = [];
let failFirstCombo = false;

globalThis.fetch = async (url, init = {}) => {
  const range = init.headers.get("Range") || "";
  upstreamRanges.push(range);
  const bounded = /^bytes=(\d+)-(\d+)$/.exec(range);
  if (!bounded) {
    return new Response("forbidden", { status: 403 });
  }
  if (failFirstCombo
    && (init.headers.get("Accept-Language") || "").includes("zh-TW")) {
    return new Response("forbidden", { status: 403 });
  }
  const start = Number(bounded[1]);
  const end = Math.min(Number(bounded[2]), TOTAL - 1);
  return new Response(IMG.subarray(start, end + 1), {
    status: 206,
    headers: {
      "content-type": "image/avif",
      "content-length": String(end - start + 1),
      "content-range": `bytes ${start}-${end}/${TOTAL}`,
    },
  });
};

let passed = 0;
function check(name, cond) {
  if (!cond) throw new Error("FAIL: " + name);
  passed++;
  console.log("ok -", name);
}
const target = encodeURIComponent("https://i.motiezw.com/img/x.avif");
const base = `https://imgproxy.example/?url=${target}`;

// 1. 无 Range 整图：分片拼回 200 全长，内容逐字节一致
upstreamRanges = [];
let res = await worker.fetch(new Request(base));
check("no-range status 200", res.status === 200);
let body = new Uint8Array(await res.arrayBuffer());
check("no-range full length", body.length === TOTAL);
check("no-range bytes match",
  body.every((b, i) => b === IMG[i]));
check("upstream only bounded ranges",
  upstreamRanges.length === 3
  && upstreamRanges.every((r) => /^bytes=\d+-\d+$/.test(r)));
check("chunk ranges sequential",
  upstreamRanges.join(",")
  === "bytes=0-262143,bytes=262144-524287,bytes=524288-599999");

// 2. 开放 Range bytes=0-（阅读器 v1.0.4 形态）：206 整图
upstreamRanges = [];
res = await worker.fetch(new Request(base, {
  headers: { Range: "bytes=0-" },
}));
check("open-range status 206", res.status === 206);
check("open-range content-range",
  res.headers.get("content-range") === `bytes 0-${TOTAL - 1}/${TOTAL}`);
body = new Uint8Array(await res.arrayBuffer());
check("open-range full bytes",
  body.length === TOTAL && body.every((b, i) => b === IMG[i]));

// 3. 有界 Range start=0（探测/阅读器 v1.0.5）：拼整图回 200
upstreamRanges = [];
res = await worker.fetch(new Request(base, {
  headers: { Range: "bytes=0-262143" },
}));
check("bounded start0 status 200", res.status === 200);
check("bounded start0 content-length",
  res.headers.get("content-length") === String(TOTAL));
check("bounded start0 no content-range",
  !res.headers.get("content-range"));
body = new Uint8Array(await res.arrayBuffer());
check("bounded start0 full bytes",
  body.length === TOTAL && body.every((b, i) => b === IMG[i]));
check("bounded start0 chunked upstream",
  upstreamRanges.join(",")
  === "bytes=0-262143,bytes=262144-524287,bytes=524288-599999");

// 3b. 有界 Range start>0 原样透传 206，只发一次
upstreamRanges = [];
res = await worker.fetch(new Request(base, {
  headers: { Range: "bytes=262144-524287" },
}));
check("bounded start>0 status 206", res.status === 206);
check("bounded start>0 single upstream",
  upstreamRanges.join(",") === "bytes=262144-524287");
check("bounded start>0 content-range",
  res.headers.get("content-range")
  === `bytes 262144-524287/${TOTAL}`);
body = new Uint8Array(await res.arrayBuffer());
check("bounded start>0 length", body.length === 262144);

// 4. 第一套头组合 403 时换组合重试并拼回
failFirstCombo = true;
res = await worker.fetch(new Request(base));
check("combo retry still 200", res.status === 200);
body = new Uint8Array(await res.arrayBuffer());
check("combo retry full bytes", body.length === TOTAL);
failFirstCombo = false;

// 5. 白名单外拒绝
res = await worker.fetch(new Request(
  "https://imgproxy.example/?url="
  + encodeURIComponent("https://evil.example/x.avif")));
check("whitelist rejects", res.status === 403);

// 6. 上游全组合 403 回诊断体
const realFetch = globalThis.fetch;
globalThis.fetch = async () => new Response("no", { status: 403 });
res = await worker.fetch(new Request(base));
check("all-403 diagnostic status", res.status === 403);
check("all-403 diagnostic body",
  (await res.text()).includes("upstream HTTP 403"));
globalThis.fetch = realFetch;

console.log(`worker mock ${passed} passed`);
