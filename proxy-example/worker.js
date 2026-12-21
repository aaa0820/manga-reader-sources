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
 * - 有界 Range 探测能过、整图 GET / 开放 Range
 *   bytes=0- 403（真机实测，2026-12-20）：源探测发
 *   bytes=0-262143 能过，阅读器无 Range 或 bytes=0-
 *   都被拦，差别只在 Range 是否有上界。本脚本因此
 *   一律按 256KB 有界分片向图床取图、顺序拼回整图
 *   再回客户端。客户端 start=0 的有界 Range（源探测
 *   与阅读器 v1.0.5 形态）同样回 200 整图，不透传
 *   分片；start>0 的有界 Range 原样透传 206。
 *   403/404 不进缓存，避免一次拦截被缓存成持续 403。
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

const CHUNK_BYTES = 262144; // 与源内探测的 256KB 一致
const MAX_IMAGE_BYTES = 32 * 1024 * 1024;

// 单次上游请求：range 必须是有界的 bytes=a-b（或探测
// 透传的有界 Range），绝不发无 Range / bytes=a-，
// 真机实测那两种形态会被图床 403。
async function fetchUpstream(url, combo, range, method) {
  const headers = new Headers(combo);
  headers.set("Accept",
    "image/avif,image/webp,image/apng,image/*,*/*;q=0.8");
  headers.set("Sec-Fetch-Dest", "image");
  headers.set("Sec-Fetch-Mode", "no-cors");
  headers.set("Sec-Fetch-Site", "cross-site");
  headers.set("Range", range);
  let upstream = await fetch(url.toString(), {
    method,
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
      method,
      headers,
      redirect: "manual",
      cf: CF_CACHE,
    });
  }
  return upstream;
}

// 取一个分片：403 时依次换请求头组合；返回胜出组合，
// 后续分片优先用它。抛错只在网络层全失败时。
async function fetchChunk(url, range, method, firstCombo) {
  const order = [firstCombo,
    ...HEADER_COMBOS.filter((c) => c !== firstCombo)];
  let upstream = null;
  let lastError = null;
  for (const combo of order) {
    try {
      upstream = await fetchUpstream(url, combo, range, method);
    } catch (e) {
      lastError = e;
      continue;
    }
    if (upstream.status !== 403) return { upstream, combo };
  }
  if (upstream) return { upstream, combo: order[order.length - 1] };
  throw lastError || new Error("upstream fetch failed");
}

function diagnostic(request, status) {
  const colo = (request.cf && request.cf.colo) || "?";
  const country = (request.cf && request.cf.country) || "?";
  return new Response(
    "upstream HTTP " + status
    + " (colo=" + colo + " country=" + country + ")",
    {
      status,
      headers: {
        "Content-Type": "text/plain; charset=utf-8",
        "Cache-Control": "no-store",
        "X-Imgproxy-Upstream-Status": String(status),
        "X-Imgproxy-Colo": colo,
      },
    });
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

    const clientRange = request.headers.get("Range") || "";
    const bounded = /^bytes=(\d+)-(\d+)$/.exec(clientRange.trim());
    const open = /^bytes=(\d+)-$/.exec(clientRange.trim());

    try {
      // 客户端有界 Range start>0 原样透传；start=0
      // （源探测/阅读器 v1.0.5）走下方分片拼整图回 200
      if (bounded && Number(bounded[1]) > 0) {
        const { upstream } = await fetchChunk(
          url, clientRange.trim(), request.method, HEADER_COMBOS[0]);
        if (upstream.status >= 400) {
          return diagnostic(request, upstream.status);
        }
        const out = new Headers();
        for (const name of ["content-type", "content-length",
          "content-range", "accept-ranges", "etag", "last-modified"]) {
          const value = upstream.headers.get(name);
          if (value) out.set(name, value);
        }
        out.set("Cache-Control", "public, max-age=86400");
        out.set("Access-Control-Allow-Origin", "*");
        return new Response(
          request.method === "HEAD" ? null : upstream.body,
          { status: upstream.status, headers: out });
      }

      // 无 Range / 开放 Range / start=0 有界 Range：
      // 按 256KB
      // 有界分片顺序取齐再拼回。顺序而非并发，避免
      // 并发请求触发图床风控。
      const startAt = open ? Number(open[1]) : 0; // bounded start=0 同样从 0 拼整图
      let combo = HEADER_COMBOS[0];
      let first = await fetchChunk(url,
        "bytes=" + startAt + "-" + (startAt + CHUNK_BYTES - 1),
        "GET", combo);
      combo = first.combo;
      let upstream = first.upstream;
      if (upstream.status >= 400) {
        return diagnostic(request, upstream.status);
      }
      const out = new Headers();
      for (const name of ["content-type", "etag", "last-modified"]) {
        const value = upstream.headers.get(name);
        if (value) out.set(name, value);
      }
      out.set("Cache-Control", "public, max-age=86400");
      out.set("Access-Control-Allow-Origin", "*");
      out.set("Accept-Ranges", "bytes");

      // 上游忽略 Range 直接回 200 整图：原样回
      if (upstream.status === 200) {
        const len = upstream.headers.get("content-length");
        if (len) out.set("content-length", len);
        return new Response(
          request.method === "HEAD" ? null : upstream.body,
          { status: 200, headers: out });
      }
      const cr = /^bytes (\d+)-(\d+)\/(\d+)$/.exec(
        (upstream.headers.get("content-range") || "").trim());
      if (!cr || Number(cr[1]) !== startAt) {
        // 分片形态异常，不冒充整图
        return diagnostic(request, 502);
      }
      const total = Number(cr[3]);
      if (total > MAX_IMAGE_BYTES || startAt >= total) {
        return diagnostic(request, 502);
      }
      const parts = [new Uint8Array(await upstream.arrayBuffer())];
      let received = startAt + parts[0].length;
      while (received < total) {
        const endAt = Math.min(received + CHUNK_BYTES, total) - 1;
        const next = await fetchChunk(url,
          "bytes=" + received + "-" + endAt, "GET", combo);
        combo = next.combo;
        upstream = next.upstream;
        if (upstream.status >= 400) {
          return diagnostic(request, upstream.status);
        }
        const ncr = /^bytes (\d+)-(\d+)\/(\d+)$/.exec(
          (upstream.headers.get("content-range") || "").trim());
        if (upstream.status !== 206 || !ncr
          || Number(ncr[1]) !== received
          || Number(ncr[3]) !== total) {
          return diagnostic(request, 502);
        }
        const buf = new Uint8Array(await upstream.arrayBuffer());
        if (!buf.length) return diagnostic(request, 502);
        parts.push(buf);
        received += buf.length;
      }
      const body = new Uint8Array(total - startAt);
      let offset = 0;
      for (const part of parts) {
        body.set(part.subarray(0, body.length - offset), offset);
        offset += Math.min(part.length, body.length - offset);
      }
      out.set("content-length", String(body.length));
      if (open) {
        out.set("content-range",
          "bytes " + startAt + "-" + (total - 1) + "/" + total);
        return new Response(
          request.method === "HEAD" ? null : body,
          { status: 206, headers: out });
      }
      return new Response(
        request.method === "HEAD" ? null : body,
        { status: 200, headers: out });
    } catch (e) {
      return new Response("upstream fetch failed"
        + (e ? ": " + String(e).slice(0, 80) : ""),
        { status: 502 });
    }
  },
};
