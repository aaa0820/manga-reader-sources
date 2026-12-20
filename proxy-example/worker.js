/**
 * 哔哩漫画图片代理（Cloudflare Worker 示例）
 *
 * 用途：i.motiezw.com 图床按 IP 拦截某些 VPN 出口
 * （直连全 403）时，经自己部署的 Worker 转发图片。
 *
 * 部署：
 * 1. Cloudflare 控制台 -> Workers & Pages -> 创建 Worker，
 *    把本文件内容粘贴进去部署（或用 wrangler deploy）。
 * 2. 给 Worker 绑自己的域名（如 img.你的域名），或直接
 *    用 workers.dev 地址。
 * 3. 漫读 -> 源管理 -> 哔哩漫画设置 ->「图片代理地址」
 *    填：https://你的域名/?url={url}
 *
 * 403 诊断（v1.0.3）：
 * - 返回 "host not allowed"：目标域名不在白名单。
 * - 返回 "upstream HTTP 403 (colo=XXX)"：Worker 出口
 *   也被图床拦。Worker 随客户端就近运行（PoP 跟着
 *   VPN 出口走），换地区节点后重试；已自动换 4 套
 *   请求头组合重试过，仍 403 多半是 PoP/IP 段被拦。
 * - 自定义域名 403 而 workers.dev 地址正常：自己
 *   zone 的 Bot Fight/WAF 拦了当前出口，改填
 *   workers.dev 地址或关该子域名的 Bot 规则。
 * - Range 探测能过、整图 GET 403（真机实测）：客户
 *   端无 Range 时本脚本向图床合成 Range: bytes=0-
 *   取整图，再把上游 206 转回 200 给客户端；403/404
 *   不进缓存，避免一次拦截被缓存成持续 403。
 *
 * 安全：只转发下面白名单域名（哔哩图床 + 站点封面
 * 域名）的 https 图片请求，其它一律 403，防 SSRF 与
 * 被当成开放代理滥用。不要把白名单改成任意域名。
 */

const ALLOWED_HOSTS = new Set([
  "i.motiezw.com", // 正文图床
  "www.bilimanga.net", // 封面 /files/cartoon/image/...
  "bilimanga.net",
  "www.bilicomic.net",
  "bilicomic.net",
]);

const MOBILE_UA = "Mozilla/5.0 (Linux; Android 14; Pixel 7) "
  + "AppleWebKit/537.36 (KHTML, like Gecko) "
  + "Chrome/131.0.0.0 Mobile Safari/537.36";
const DESKTOP_UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) "
  + "AppleWebKit/537.36 (KHTML, like Gecko) "
  + "Chrome/131.0.0.0 Safari/537.36";

// 图床 Accept-Language 不含 zh 必 403（本机矩阵实测），
// 4 套组合语言/UA/Referer/Cookie 形态各异，上游 403
// 时依次换组合重试（与源内直连组合对齐）。
const HEADER_COMBOS = [
  {
    "Accept-Language": "zh-TW,zh;q=0.9,en;q=0.8",
    "Referer": "https://www.bilimanga.net/",
    "User-Agent": MOBILE_UA,
    "Cookie": "night=1",
  },
  {
    "Accept-Language": "zh-CN,zh;q=0.9,en;q=0.8",
    "Referer": "https://www.bilimanga.net/",
    "User-Agent": DESKTOP_UA,
    "Cookie": "night=1",
  },
  {
    "Accept-Language": "zh-Hans-CN,zh;q=0.9",
    "Referer": "https://www.bilicomic.net/",
    "User-Agent": MOBILE_UA,
    "Cookie": "night=0",
  },
  {
    "Accept-Language": "zh",
    "Referer": "https://www.bilimanga.net/",
    "User-Agent": MOBILE_UA,
  },
];

function allowed(url) {
  return url.protocol === "https:"
    && !url.username && !url.password
    && (!url.port || url.port === "443")
    && ALLOWED_HOSTS.has(url.hostname.toLowerCase());
}

// 403/404 不缓存：一次出口拦截若被缓存，之后同一张图
// 会持续回缓存的 403，换节点/放行后也恢复不了。
const CF_CACHE = {
  cacheEverything: true,
  cacheTtlByStatus: {
    "200-206": 86400,
    "403": 0,
    "404": 0,
    "500-599": 0,
  },
};

async function fetchUpstream(request, url, combo) {
  const headers = new Headers(combo);
  headers.set("Accept",
    "image/avif,image/webp,image/apng,image/*,*/*;q=0.8");
  headers.set("Sec-Fetch-Dest", "image");
  headers.set("Sec-Fetch-Mode", "no-cors");
  headers.set("Sec-Fetch-Site", "cross-site");
  // 真机实测：Range 探测经代理能过、整图 GET 被 403。
  // 客户端无 Range 时合成 bytes=0- 向图床取整图，
  // 回客户端时再把 206 转 200（见下方响应处理）；
  // 客户端自带 Range 时原样透传。
  const range = request.headers.get("Range");
  headers.set("Range", range || "bytes=0-");
  let upstream = await fetch(url.toString(), {
    method: request.method,
    headers,
    redirect: "manual",
    cf: CF_CACHE,
  });
  // 不跟随跳转到白名单外域名
  if (upstream.status >= 300 && upstream.status < 400) {
    const location = upstream.headers.get("Location") || "";
    let next = null;
    try { next = new URL(location, url); } catch { /* 忽略 */ }
    if (!next || !allowed(next)) {
      return new Response("redirect host not allowed",
        { status: 403 });
    }
    upstream = await fetch(next.toString(), {
      method: request.method,
      headers,
      redirect: "manual",
      cf: CF_CACHE,
    });
  }
  return upstream;
}

export default {
  async fetch(request) {
    if (request.method !== "GET" && request.method !== "HEAD") {
      return new Response("method not allowed", { status: 405 });
    }
    const target = new URL(request.url).searchParams.get("url");
    if (!target) {
      return new Response("missing url parameter", { status: 400 });
    }
    let url;
    try {
      url = new URL(target);
    } catch {
      return new Response("invalid url", { status: 400 });
    }
    if (!allowed(url)) {
      return new Response("host not allowed", { status: 403 });
    }

    let upstream = null;
    let lastError = null;
    for (const combo of HEADER_COMBOS) {
      try {
        upstream = await fetchUpstream(request, url, combo);
      } catch (e) {
        lastError = e;
        continue;
      }
      // 只有 403 换组合有意义，其它状态直接透传
      if (upstream.status !== 403) break;
    }
    if (!upstream) {
      return new Response("upstream fetch failed"
        + (lastError ? ": " + String(lastError).slice(0, 80) : ""),
        { status: 502 });
    }
    if (upstream.status >= 400) {
      // 回诊断摘要而不是上游整页，源报错能直接区分
      // 是 Worker 出口被拦还是白名单/参数问题
      const colo = (request.cf && request.cf.colo) || "?";
      const country = (request.cf && request.cf.country) || "?";
      return new Response(
        "upstream HTTP " + upstream.status
        + " (colo=" + colo + " country=" + country + ")",
        {
          status: upstream.status,
          headers: {
            "Content-Type": "text/plain; charset=utf-8",
            "Cache-Control": "no-store",
            "X-Imgproxy-Upstream-Status": String(upstream.status),
            "X-Imgproxy-Colo": colo,
          },
        });
    }

    const out = new Headers();
    for (const name of ["content-type", "content-length",
      "content-range", "accept-ranges", "etag", "last-modified"]) {
      const value = upstream.headers.get(name);
      if (value) out.set(name, value);
    }
    out.set("Cache-Control", "public, max-age=86400");
    out.set("Access-Control-Allow-Origin", "*");

    // 合成 Range 取回的整图：上游 206 且 content-range
    // 覆盖全长时转回 200，content-length 用总长，去掉
    // content-range/accept-ranges，免得客户端按分片
    // 响应处理整图。客户端自带 Range 的 206 原样透传；
    // 上游没给全长（分片被截断）时也原样透传不冒充整图。
    let status = upstream.status;
    if (!request.headers.get("Range") && status === 206) {
      const match = /^bytes 0-(\d+)\/(\d+)$/.exec(
        (upstream.headers.get("content-range") || "").trim());
      if (match && Number(match[1]) === Number(match[2]) - 1) {
        status = 200;
        out.set("content-length", match[2]);
        out.delete("content-range");
        out.delete("accept-ranges");
      }
    }
    return new Response(upstream.body, {
      status,
      headers: out,
    });
  },
};
