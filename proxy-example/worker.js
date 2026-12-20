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
    if (url.protocol !== "https:"
      || url.username || url.password
      || (url.port && url.port !== "443")
      || !ALLOWED_HOSTS.has(url.hostname.toLowerCase())) {
      return new Response("host not allowed", { status: 403 });
    }

    const headers = new Headers();
    // 图床 Accept-Language 不含 zh 必 403，必须带中文
    headers.set("Accept-Language", "zh-TW,zh;q=0.9,en;q=0.8");
    headers.set("Referer", "https://www.bilimanga.net/");
    headers.set("User-Agent",
      "Mozilla/5.0 (Linux; Android 14; Pixel 7) "
      + "AppleWebKit/537.36 (KHTML, like Gecko) "
      + "Chrome/131.0.0.0 Mobile Safari/537.36");
    headers.set("Accept",
      "image/avif,image/webp,image/apng,image/*,*/*;q=0.8");
    const range = request.headers.get("Range");
    if (range) headers.set("Range", range);

    let upstream;
    try {
      upstream = await fetch(url.toString(), {
        method: request.method,
        headers,
        redirect: "manual",
      });
    } catch {
      return new Response("upstream fetch failed", { status: 502 });
    }
    // 不跟随跳转到白名单外域名
    if (upstream.status >= 300 && upstream.status < 400) {
      const location = upstream.headers.get("Location") || "";
      let next = null;
      try { next = new URL(location, url); } catch { /* 忽略 */ }
      if (!next || next.protocol !== "https:"
        || !ALLOWED_HOSTS.has(next.hostname.toLowerCase())) {
        return new Response("redirect host not allowed",
          { status: 403 });
      }
      upstream = await fetch(next.toString(), {
        method: request.method,
        headers,
        redirect: "manual",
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
    return new Response(upstream.body, {
      status: upstream.status,
      headers: out,
    });
  },
};
