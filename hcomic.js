/**
 * H-Comic 源（漫读自维护源库）
 *
 * 站点 h-comic.com（免費成人漫畫，中文 h 漫聚合）。
 * 接口参考：Venera 官方源库 venera-app/venera-configs
 * 的 hcomic.js v1.0.0（key=hcomic；handahao666-boop
 * 收录库无此源，Mihon/keiyoushi 无 H-Comic 扩展），
 * 2026-12-20 本机真实站点复测；本文件为重新实现，
 * 未整段照抄。成人站，声明 isAdult。
 *
 * 协议要点（实测）：
 * - SvelteKit SSR：列表 GET /?page=N&q=关键词&tag=标签
 *   （10 本/页，数据在页面内嵌 `data: [null, {...}]`
 *   JS 字面量里，含 comics 与 pages{pages,total,limit}；
 *   q/tag 可组合，空结果 pages=0 不是错误），随机
 *   GET /random（无分页信息），详情 GET /comics/{id}/1
 *   （路径里是数字 id；上游旧写法 /comics/{标题}/1?id=
 *   实测 id 参数被忽略、返回别的本子，已弃用）。
 *   内嵌数据解析失败时回退同路径 __data.json
 *   （SvelteKit devalue 扁平格式，纯 JSON 解包）。
 *   绝不 eval 网页脚本：JS 字面量用递归下降解析器。
 * - 站点无排序/排行参数（sort/order 实测被忽略，
 *   uses.search_params 只有 page/q/tag），只有最新
 *   更新、随机、标签、关键词四种入口，不做假排行。
 * - 作品 id 沿用上游格式「{id}|{标题}」，章节 key
 *   沿用「{comic_source}|{media_id}|{num_pages}」
 *   （单话图集，显示全一话），换源保书架/进度，
 *   不能与官方版同时装。comic_source 实测均为 nh。
 * - 图片在 h-comic.link：封面 /api/{source}/{media_id}，
 *   正文 /api/{source}/{media_id}/pages/{n}（webp，
 *   实测无防盗链、无 UA/英文语言头也 200）；无同路径
 *   互通备选图床（api.h-comic.com 同路径回首页 HTML，
 *   www.h-comic.link 连接失败）。主域名也只有
 *   h-comic.com（www 连接失败）。故域名/图床设置
 *   提供自填镜像参与竞速，失败自动回默认。
 * - 游客可读全部实测内容（发现/分类/搜索/详情/
 *   阅读）；登录是 Auth0 托管页（PUBLIC_AUTH0_*），
 *   只解锁「只显示已追蹤作者」等站内功能，源内不
 *   实现登录。收藏/评论未实现。
 *
 * 与上游源的主要差异：
 * - 发现页最新更新/随机漫画/全彩分区（无「推荐」），
 *   分类常用+热门标签（站点首页人气標籤），搜索带
 *   标签过滤选项；详情标签按作者/团体/原作/角色/
 *   标签/语言分组，点标签进标签分类。
 * - 详情 5 分钟缓存 + 60 秒中文超时；详情 id 与
 *   请求不一致（站点对坏 slug 回别的本子）判不存在，
 *   不把错书当结果。404/不存在中文报错带原因，
 *   403/429/5xx/拦截页自动换域名（自填镜像优先），
 *   成功记住；业务空结果不误报网络问题。
 * - 阅读返回前首图大 Range（前 256KB）同时竞速探测
 *   图床（自填图床+h-comic.link）选快并按吞吐估算
 *   整图耗时，遇 403 自动换请求头组合重试，胜出
 *   图床/组合记住并改写整章；封面全页共享一次竞速
 *   探测、全失败退回原地址（hipmh/baozi/bilimanga
 *   教训：小请求通不代表整图下得动、封面图床不通
 *   会全空白）。
 */
class HComic extends ComicSource {
    name = "H-Comic"

    key = "hcomic"

    version = "1.0.0"

    minAppVersion = "1.6.0"

    isAdult = true

    url = "https://cdn.jsdelivr.net/gh/aaa0820/manga-reader-sources@main/hcomic.js"

    description = "H-Comic（漫读自维护版）"

    static defaultDomain = "h-comic.com"
    static defaultImageHost = "h-comic.link"
    static userAgent = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) "
        + "AppleWebKit/537.36 (KHTML, like Gecko) "
        + "Chrome/131.0.0.0 Safari/537.36"
    // 站点首页人气標籤（2026-12-20 实测）+ 上游常用标签
    static hotTags = [
        "全彩", "無修正", "巨乳", "黑絲 / 白襪", "NTR",
        "足交 / 腳交", "女學生", "制服", "蘿莉", "口交",
        "亂倫", "熟女 / 人妻", "同志 BL", "黑肉", "泳裝",
        "手淫", "肌肉", "捆綁", "調教", "催眠", "露出",
        "群交", "肛交", "獸交", "眼鏡控", "正太控",
        "姐姐 / 妹妹", "年上",
    ]
    static tagTypeNames = {
        artist: "作者", group: "团体", parody: "原作",
        character: "角色", tag: "标签", language: "语言",
        category: "类型",
    }

    init() {
        this._infoCache = new Map()
    }

    trim(v) { return String(v == null ? "" : v).trim() }

    /* ---------- 设置与域名/图床 ---------- */

    normalizeHost(raw) {
        const h = this.trim(raw).toLowerCase()
            .replace(/^https?:\/\//, "").replace(/\/.*$/, "")
        return /^[a-z0-9.-]+\.[a-z]{2,}$/.test(h) ? h : ""
    }

    get customDomain() {
        return this.normalizeHost(this.loadSetting("customDomain"))
    }

    get customImageHost() {
        return this.normalizeHost(this.loadSetting("customImageHost"))
    }

    // 候选域名：记住的成功域名 > 自填镜像 > 默认
    candidateDomains() {
        let remembered = ""
        try {
            remembered = this.normalizeHost(
                this.loadData("_last_good_domain"))
        } catch (e) { /* 读不到就用自填/默认 */ }
        return [...new Set([
            this._activeDomain || remembered,
            this.customDomain,
            HComic.defaultDomain,
        ].filter(Boolean))]
    }

    get activeDomain() {
        return this.candidateDomains()[0] || HComic.defaultDomain
    }

    rememberDomain(domain) {
        this._activeDomain = domain
        try {
            this.saveData("_last_good_domain", domain)
        } catch (e) { /* 记不住不影响本次使用 */ }
    }

    baseUrlFor(domain) { return "https://" + domain }

    get baseUrl() { return this.baseUrlFor(this.activeDomain) }

    pageHeaders(referer) {
        return {
            "User-Agent": HComic.userAgent,
            "Accept": "text/html,application/xhtml+xml,"
                + "application/xml;q=0.9,image/avif,image/webp,*/*;q=0.8",
            "Accept-Language": "zh-TW,zh;q=0.9,en;q=0.8",
            "sec-ch-ua": "\"Chromium\";v=\"131\", \"Not_A Brand\";v=\"24\"",
            "sec-ch-ua-mobile": "?0",
            "sec-ch-ua-platform": "\"Windows\"",
            "Referer": referer || this.baseUrl + "/",
        }
    }

    // 图片 headers 组合：图床实测无防盗链，但用户 VPN
    // 出口可能被图床规则拦（bilimanga 教训），探测遇
    // 403 自动换组合重试，胜出组合记住。
    imageHeaderCombos(referer) {
        const ref = referer || this.baseUrl + "/"
        const common = {
            "Accept": "image/avif,image/webp,image/apng,"
                + "image/svg+xml,image/*,*/*;q=0.8",
            "Sec-Fetch-Dest": "image",
            "Sec-Fetch-Mode": "no-cors",
            "Sec-Fetch-Site": "cross-site",
        }
        return [
            { // 0：桌面 UA + zh-TW + Referer
                ...common,
                "User-Agent": HComic.userAgent,
                "Accept-Language": "zh-TW,zh;q=0.9,en;q=0.8",
                "sec-ch-ua": "\"Chromium\";v=\"131\", \"Not_A Brand\";v=\"24\"",
                "sec-ch-ua-mobile": "?0",
                "sec-ch-ua-platform": "\"Windows\"",
                "Referer": ref,
            },
            { // 1：移动 UA + zh-CN + 站点根 Referer
                ...common,
                "User-Agent": "Mozilla/5.0 (Linux; Android 14; Pixel 7) "
                    + "AppleWebKit/537.36 (KHTML, like Gecko) "
                    + "Chrome/131.0.0.0 Mobile Safari/537.36",
                "Accept-Language": "zh-CN,zh;q=0.9,en;q=0.8",
                "sec-ch-ua": "\"Chromium\";v=\"131\", \"Not_A Brand\";v=\"24\"",
                "sec-ch-ua-mobile": "?1",
                "sec-ch-ua-platform": "\"Android\"",
                "Referer": this.baseUrl + "/",
            },
            { // 2：极简头 + zh
                "User-Agent": HComic.userAgent,
                "Accept": "*/*",
                "Accept-Language": "zh",
                "Referer": this.baseUrl + "/",
            },
        ]
    }

    rememberedImageCombo() {
        if (Number.isInteger(this._goodImageCombo)) {
            return this._goodImageCombo
        }
        try {
            const last = Number(this.loadData("_last_good_image_combo"))
            if (Number.isInteger(last) && last >= 0 && last < 3) {
                return last
            }
        } catch (e) { /* 读不到就用默认组合 */ }
        return 0
    }

    rememberImageCombo(combo) {
        this._goodImageCombo = combo
        try {
            this.saveData("_last_good_image_combo", combo)
        } catch (e) { /* 记不住不影响本次使用 */ }
    }

    imageHeaders(referer, combo) {
        const combos = this.imageHeaderCombos(referer)
        const idx = Number.isInteger(combo)
            ? combo : this.rememberedImageCombo()
        return combos[idx] || combos[0]
    }

    /* ---------- SvelteKit 内嵌数据解析（不 eval） ---------- */

    // JS 字面量递归下降解析：对象（裸键/引号键）、数组、
    // 字符串（单/双引号+转义）、数字、true/false/null/
    // undefined。深度与长度设上限，解析失败抛错。
    parseJsLiteral(text, start) {
        let i = start
        const n = text.length
        const fail = () => { throw new Error("数据解析失败 @" + i) }
        const skipWs = () => {
            while (i < n && /\s/.test(text[i])) i++
        }
        const parseString = () => {
            const quote = text[i++]
            let out = ""
            while (i < n) {
                const ch = text[i++]
                if (ch === quote) return out
                if (ch === "\\") {
                    if (i >= n) fail()
                    const esc = text[i++]
                    if (esc === "u") {
                        if (text[i] === "{") {
                            const end = text.indexOf("}", i)
                            if (end < 0) fail()
                            out += String.fromCodePoint(
                                parseInt(text.slice(i + 1, end), 16))
                            i = end + 1
                        } else {
                            out += String.fromCharCode(
                                parseInt(text.slice(i, i + 4), 16))
                            i += 4
                        }
                    } else if (esc === "x") {
                        out += String.fromCharCode(
                            parseInt(text.slice(i, i + 2), 16))
                        i += 2
                    } else if (esc === "n") out += "\n"
                    else if (esc === "r") out += "\r"
                    else if (esc === "t") out += "\t"
                    else if (esc === "b") out += "\b"
                    else if (esc === "f") out += "\f"
                    else if (esc === "v") out += "\v"
                    else if (esc === "0") out += "\0"
                    else if (esc === "\n" || esc === "\r") {
                        if (esc === "\r" && text[i] === "\n") i++
                    } else out += esc
                } else {
                    out += ch
                }
            }
            fail()
        }
        const parseValue = (depth) => {
            if (depth > 64) fail()
            skipWs()
            if (i >= n) fail()
            const ch = text[i]
            if (ch === "{") {
                i++
                const obj = {}
                skipWs()
                if (text[i] === "}") { i++; return obj }
                while (true) {
                    skipWs()
                    let key
                    if (text[i] === "\"" || text[i] === "'") {
                        key = parseString()
                    } else {
                        const m = /^[A-Za-z_$][\w$]*/.exec(
                            text.slice(i, i + 128))
                        if (!m) fail()
                        key = m[0]
                        i += key.length
                    }
                    skipWs()
                    if (text[i] !== ":") fail()
                    i++
                    obj[key] = parseValue(depth + 1)
                    skipWs()
                    if (text[i] === ",") { i++; continue }
                    if (text[i] === "}") { i++; return obj }
                    fail()
                }
            }
            if (ch === "[") {
                i++
                const arr = []
                skipWs()
                if (text[i] === "]") { i++; return arr }
                while (true) {
                    arr.push(parseValue(depth + 1))
                    skipWs()
                    if (text[i] === ",") { i++; continue }
                    if (text[i] === "]") { i++; return arr }
                    fail()
                }
            }
            if (ch === "\"" || ch === "'") return parseString()
            const rest = text.slice(i, i + 64)
            let m
            if ((m = /^-?(?:0x[0-9a-fA-F]+|\d+\.?\d*(?:[eE][+-]?\d+)?|\.\d+(?:[eE][+-]?\d+)?)/.exec(rest))) {
                i += m[0].length
                return Number(m[0])
            }
            if ((m = /^(true|false|null|undefined|NaN|Infinity)\b/.exec(rest))) {
                i += m[0].length
                return { true: true, false: false, null: null,
                    undefined: undefined, NaN: NaN,
                    Infinity: Infinity }[m[0]]
            }
            fail()
        }
        const value = parseValue(0)
        return value
    }

    // 页面 HTML -> 内嵌 data 对象（{comics,...} 或 {comic,...}）
    extractEmbeddedData(html) {
        if (typeof html !== "string" || html.length > 4 * 1024 * 1024) {
            return null
        }
        const marker = html.indexOf("data: [null,")
        if (marker < 0) return null
        const brace = html.indexOf("{", marker)
        if (brace < 0) return null
        try {
            const node = this.parseJsLiteral(html, brace)
            if (node && node.type === "data" && node.data
                && typeof node.data === "object") {
                return node.data
            }
        } catch (e) { /* 解析失败走 __data.json 回退 */ }
        return null
    }

    // __data.json devalue 扁平格式解包（纯 JSON，不 eval）
    unflattenDevalue(flat) {
        if (!Array.isArray(flat) || !flat.length) return null
        const memo = new Map()
        const resolve = (idx, depth) => {
            if (depth > 64) throw new Error("数据嵌套过深")
            if (typeof idx !== "number" || !Number.isInteger(idx)) {
                return idx
            }
            if (idx < 0) {
                return { "-1": undefined, "-2": NaN,
                    "-3": Infinity, "-4": -Infinity,
                    "-5": -0 }[String(idx)]
            }
            if (memo.has(idx)) return memo.get(idx)
            const value = flat[idx]
            if (Array.isArray(value)) {
                if (typeof value[0] === "string"
                    && ["Date", "RegExp", "BigInt", "Set", "Map",
                        "ArrayBuffer"].includes(value[0])) {
                    memo.set(idx, value[1])
                    return value[1]
                }
                const arr = []
                memo.set(idx, arr)
                for (const el of value) arr.push(resolve(el, depth + 1))
                return arr
            }
            if (value && typeof value === "object") {
                const obj = {}
                memo.set(idx, obj)
                for (const [k, v] of Object.entries(value)) {
                    obj[k] = resolve(v, depth + 1)
                }
                return obj
            }
            memo.set(idx, value)
            return value
        }
        return resolve(0, 0)
    }

    extractDataJson(body) {
        try {
            const json = JSON.parse(body)
            const nodes = json && json.nodes
            if (!Array.isArray(nodes)) return null
            for (const node of nodes) {
                if (node && node.type === "data" && node.data) {
                    const data = this.unflattenDevalue(node.data)
                    if (data && typeof data === "object") return data
                }
            }
        } catch (e) { /* 不是合法 __data.json */ }
        return null
    }

    dataJsonPath(path) {
        const q = path.indexOf("?")
        const pathname = q >= 0 ? path.slice(0, q) : path
        const query = q >= 0 ? path.slice(q) : ""
        const base = pathname === "/" ? "" : pathname.replace(/\/$/, "")
        return base + "/__data.json" + query
    }

    /* ---------- 请求：域名错峰竞速 ---------- */

    invalidPage(domain, what) {
        return {
            message: "域名 " + domain + " 返回的" + what
                + "无法识别，可能是拦截页或站点改版",
            fatal: false,
        }
    }

    async _fetch(domain, path, timeoutMs) {
        const url = this.baseUrlFor(domain) + path
        let timer
        try {
            return await Promise.race([
                Network.get(url,
                    this.pageHeaders(this.baseUrlFor(domain) + "/")),
                new Promise((_, reject) => {
                    timer = setTimeout(() => reject(new Error(
                        "连接 " + domain + " 超时（"
                        + Math.round(timeoutMs / 1000) + " 秒无响应）")),
                        timeoutMs)
                }),
            ])
        } catch (e) {
            const msg = e instanceof Error ? e.message : String(e)
            throw {
                message: msg.includes(domain) ? msg
                    : "连接 " + domain + " 失败：" + msg,
                fatal: false,
            }
        } finally {
            clearTimeout(timer)
        }
    }

    // 单域名尝试：取页面内嵌数据，解析不到回退
    // __data.json；validate(data, domain) 返回结果，
    // 抛 {message, fatal} 表示失败，fatal 不换域名。
    async _attempt(domain, path, validate, timeoutMs) {
        const res = await this._fetch(domain, path, timeoutMs)
        const body = typeof res.body === "string" ? res.body : ""
        if (res.status === 404) {
            throw {
                message: "内容不存在（站点返回 404），可能已下架",
                fatal: true,
            }
        }
        if (res.status === 401 || res.status === 403
            || res.status === 429 || res.status >= 500) {
            throw {
                message: "域名 " + domain + " 返回 HTTP " + res.status
                    + (res.status === 403
                        ? "（多为 Cloudflare 验证页或当前网络地区限制）"
                        : ""),
                fatal: false,
            }
        }
        if (res.status !== 200) {
            throw {
                message: "站点返回 HTTP " + res.status,
                fatal: res.status < 500,
            }
        }
        if (/<title[^>]*>\s*(?:Just a moment|Attention Required)/i
            .test(body.slice(0, 4000))) {
            throw {
                message: "域名 " + domain + " 返回了 Cloudflare 验证页",
                fatal: false,
            }
        }
        let data = this.extractEmbeddedData(body)
        if (!data) {
            try {
                const res2 = await this._fetch(
                    domain, this.dataJsonPath(path),
                    Math.max(3000, timeoutMs))
                if (res2.status === 200) {
                    data = this.extractDataJson(
                        typeof res2.body === "string" ? res2.body : "")
                }
            } catch (e) { /* 回退也失败就报无法识别 */ }
        }
        if (!data) throw this.invalidPage(domain, "页面数据")
        return validate(data, domain)
    }

    // 取数据：错峰竞速，先拿到有效数据者胜，成功记住域名
    async getData(path, validate) {
        const domains = this.candidateDomains()
        const deadline = Date.now() + 25000
        let lastError = null
        let fatalError = null
        const attempt = async (domain) => {
            const remain = deadline - Date.now()
            if (remain <= 0) throw { message: "请求超时", fatal: false }
            const data = await this._attempt(
                domain, path, validate, Math.min(12000, remain))
            this.rememberDomain(domain)
            return data
        }
        const pending = new Map()
        let started = 0
        const startNext = () => {
            if (started >= domains.length) return false
            const domain = domains[started++]
            const p = attempt(domain).then(
                (data) => ({ ok: true, data }),
                (e) => ({ ok: false, error: e }))
            pending.set(domain, p)
            return true
        }
        startNext()
        while (pending.size) {
            const racers = [...pending.entries()].map(([domain, p]) =>
                p.then((r) => ({ domain, ...r })))
            if (started < domains.length) {
                racers.push(new Promise((resolve) =>
                    setTimeout(() => resolve({ stagger: true }), 2500)))
            }
            const remain = deadline - Date.now()
            if (remain <= 0) break
            racers.push(new Promise((resolve) =>
                setTimeout(() => resolve({ timeout: true }), remain)))
            const r = await Promise.race(racers)
            if (r.timeout) break
            if (r.stagger) { startNext(); continue }
            pending.delete(r.domain)
            if (r.ok) return r.data
            if (r.error && r.error.fatal) { fatalError = r.error; break }
            lastError = r.error
            if (!pending.size) startNext()
        }
        if (fatalError) throw fatalError.message
        const tried = Math.max(started, 1)
        const detail = lastError && lastError.message
            ? "（" + lastError.message + "）" : ""
        throw "H-Comic 加载失败" + detail + "：已自动尝试 " + tried
            + " 个域名仍失败，可能是当前网络地区被限制或站点"
            + "临时故障，可关 VPN/换地区节点后重试，"
            + "或在源设置里填镜像域名"
    }

    /* ---------- 图片图床竞速 ---------- */

    static probeBytes = 262144
    static probeMaxFullMs = 18000

    candidateImageHosts() {
        let remembered = ""
        try {
            remembered = this.normalizeHost(
                this.loadData("_last_good_image_host"))
        } catch (e) { /* 读不到就用自填/默认 */ }
        return [...new Set([
            this._goodImageHost || remembered,
            this.customImageHost,
            HComic.defaultImageHost,
        ].filter(Boolean))]
    }

    preferredImageHost() {
        return this.candidateImageHosts()[0] || HComic.defaultImageHost
    }

    rememberImageHost(host) {
        this._goodImageHost = host
        this._goodImageAt = Date.now()
        try {
            this.saveData("_last_good_image_host", host)
        } catch (e) { /* 记不住不影响本次使用 */ }
    }

    coverUrl(source, mediaId) {
        return "https://" + this.preferredImageHost()
            + "/api/" + source + "/" + mediaId
    }

    // 图片 URL -> {host, pathQuery}（只认 /api/ 图片路径）
    splitImage(url) {
        const m = /^https:\/\/([^/]+)(\/api\/[^#]*)$/i.exec(
            this.trim(url))
        if (!m) return null
        return { host: m[1].toLowerCase(), pathQuery: m[2] }
    }

    rewriteImageHost(url) {
        const p = this.splitImage(url)
        if (!p) return this.trim(url)
        return "https://" + this.preferredImageHost() + p.pathQuery
    }

    // 单图床大 Range 探测：下完前 256KB 并按吞吐估算
    // 整图耗时，太慢判不可用
    async _probeImage(url, referer, timeoutMs, combo) {
        let res
        let timer
        const startedAt = Date.now()
        try {
            res = await Promise.race([
                Network.get(url, {
                    ...this.imageHeaders(referer, combo),
                    "Range": "bytes=0-" + (HComic.probeBytes - 1),
                }),
                new Promise((_, reject) => {
                    timer = setTimeout(() => reject(new Error(
                        "下载校验量超时（"
                        + Math.round(timeoutMs / 1000) + " 秒未下完 "
                        + Math.round(HComic.probeBytes / 1024)
                        + "KB）")), timeoutMs)
                }),
            ])
        } catch (e) {
            throw e instanceof Error ? e.message : String(e)
        } finally {
            clearTimeout(timer)
        }
        const elapsed = Math.max(1, Date.now() - startedAt)
        if (res.status !== 200 && res.status !== 206) {
            throw "返回 HTTP " + res.status
        }
        const headers = {}
        for (const [k, v] of Object.entries(res.headers || {})) {
            headers[k.toLowerCase()] = String(v)
        }
        const type = headers["content-type"] || ""
        if (type && !/^image\//i.test(type)) {
            throw "返回的不是图片（" + type + "）"
        }
        const range = /\/(\d+)\s*$/.exec(headers["content-range"] || "")
        const total = range ? Number(range[1]) : 0
        const received = Number(headers["content-length"])
            || (typeof res.body === "string" ? res.body.length : 0)
        if (total > 0 && total <= 128) throw "返回的是占位小图"
        if (!total && received > 0 && received <= 128) {
            throw "返回的是占位小图"
        }
        if (total > received && received > 0) {
            const estFullMs = elapsed * total / received
            if (estFullMs > HComic.probeMaxFullMs) {
                throw "下载太慢（" + Math.round(received / 1024)
                    + "KB 用了 " + (elapsed / 1000).toFixed(1)
                    + " 秒，整图预计 " + Math.round(estFullMs / 1000)
                    + " 秒）"
            }
        } else if (!total && received > 0
            && received < HComic.probeBytes
            && received / elapsed < 16) {
            throw "下载太慢（吞吐约 "
                + Math.round(received / elapsed) + "KB/s）"
        }
        return true
    }

    // 选封面图床：全封面共享一次同时竞速探测，胜出
    // 记住 10 分钟；全失败返回 "" 且 2 分钟内不再探
    async pickCoverHost(pathQuery, originalHost) {
        if (this._goodImageHost
            && Date.now() - (this._goodImageAt || 0) < 10 * 60 * 1000) {
            return this._goodImageHost
        }
        if (this._coverProbeFailedAt
            && Date.now() - this._coverProbeFailedAt < 2 * 60 * 1000) {
            return ""
        }
        if (!this._coverProbePromise) {
            const hosts = [...new Set([
                ...this.candidateImageHosts(), originalHost,
            ].filter(Boolean))]
            this._coverProbePromise = (async () => {
                const deadline = Date.now() + 6000
                const pending = new Map()
                for (const host of hosts) {
                    const remain = deadline - Date.now()
                    const p = this._probeImage(
                        "https://" + host + pathQuery,
                        this.baseUrl + "/",
                        Math.max(1000, Math.min(5000, remain)))
                        .then(() => ({ ok: true }),
                            (e) => ({ ok: false, error: String(e) }))
                    pending.set(host, p)
                }
                while (pending.size) {
                    const racers = [...pending.entries()]
                        .map(([host, p]) =>
                            p.then((r) => ({ host, ...r })))
                    const remain = deadline - Date.now()
                    if (remain <= 0) break
                    racers.push(new Promise((resolve) =>
                        setTimeout(() => resolve({ timeout: true }),
                            remain)))
                    const r = await Promise.race(racers)
                    if (r.timeout) break
                    pending.delete(r.host)
                    if (r.ok) {
                        this.rememberImageHost(r.host)
                        return r.host
                    }
                }
                this._coverProbeFailedAt = Date.now()
                return ""
            })().finally(() => { this._coverProbePromise = null })
        }
        return this._coverProbePromise
    }

    /* ---------- 列表解析 ---------- */

    comicTitle(c) {
        const t = (c && c.title) || {}
        return this.trim(t.display || t.pretty || t.english
            || t.japanese)
    }

    tagLabel(tag) {
        return this.trim(tag && (tag.name_zh || tag.name))
    }

    parseComic(c) {
        if (!c || !c.id) return null
        const title = this.comicTitle(c)
        if (!title) return null
        const tags = []
        for (const tag of c.tags || []) {
            if (tag.type !== "tag") continue
            const label = this.tagLabel(tag)
            if (label && !tags.includes(label)) tags.push(label)
            if (tags.length >= 12) break
        }
        let cover = this.trim(c.thumbnail)
        if (cover) {
            cover = this.rewriteImageHost(cover)
        } else if (c.comic_source && c.media_id) {
            cover = this.coverUrl(c.comic_source, c.media_id)
        }
        const english = this.trim(c.title && c.title.english)
        let updateTime
        const ts = Number(c.upload_date)
        if (ts > 0) {
            const d = new Date(ts * 1000)
            if (!Number.isNaN(d.getTime())) {
                updateTime = d.toISOString().slice(0, 10)
            }
        }
        return new Comic({
            // id 格式沿用上游「{id}|{标题}」保书架/进度
            id: c.id + "|" + title,
            title,
            cover,
            subTitle: english && english !== title ? english : "",
            description: c.num_pages ? c.num_pages + " 页" : "",
            tags,
            updateTime,
        })
    }

    parseListData(data, domain, page) {
        if (!Array.isArray(data.comics)) {
            throw this.invalidPage(domain, "列表页")
        }
        const comics = []
        const seen = new Set()
        for (const c of data.comics) {
            const comic = this.parseComic(c)
            if (comic && !seen.has(comic.id)) {
                seen.add(comic.id)
                comics.push(comic)
            }
        }
        const pages = data.pages && Number(data.pages.pages)
        return {
            comics,
            maxPage: pages > 0 ? pages : Math.max(1, page || 1),
        }
    }

    async loadList({ q = "", tag = "", page = 1 } = {}) {
        const p = Math.max(1, page || 1)
        const path = "/?page=" + p
            + "&q=" + encodeURIComponent(q)
            + "&tag=" + encodeURIComponent(tag)
        return this.getData(path,
            (data, domain) => this.parseListData(data, domain, p))
    }

    async loadRandom() {
        return this.getData("/random", (data, domain) => {
            const result = this.parseListData(data, domain, 1)
            return { comics: result.comics, maxPage: 1 }
        })
    }

    /* ---------- 发现页（无「推荐」分区） ---------- */

    explore = [
        {
            title: "H-Comic",
            type: "singlePageWithMultiPart",
            load: async () => {
                const sections = [
                    ["最新更新", () => this.loadList({ page: 1 })],
                    ["随机漫画", () => this.loadRandom()],
                    ["全彩", () => this.loadList(
                        { tag: "全彩", page: 1 })],
                ]
                const out = {}
                const results = await Promise.all(sections.map(
                    async ([title, fn]) => {
                        try {
                            const r = await fn()
                            return [title, r.comics.slice(0, 12)]
                        } catch (e) {
                            return [title, []]
                        }
                    }))
                for (const [title, comics] of results) {
                    if (comics.length) out[title] = comics
                }
                if (!Object.keys(out).length) {
                    throw "H-Comic 首页没有返回任何内容，可能是域名"
                        + "失效或当前网络地区被限制，可关 VPN/换节点重试"
                }
                return out
            },
        },
    ]

    /* ---------- 分类（站点无排行，不做假排行） ---------- */

    category = {
        title: "H-Comic",
        enableRankingPage: false,
        parts: [
            {
                name: "常用",
                type: "fixed",
                categories: ["最新更新", "随机漫画"],
                categoryParams: ["latest", "random"],
                itemType: "category",
            },
            {
                name: "热门标签",
                type: "fixed",
                categories: HComic.hotTags.slice(),
                categoryParams: HComic.hotTags.map(
                    (t) => "tag:" + t),
                itemType: "category",
            },
        ],
    }

    categoryComics = {
        load: async (category, param, options, page) => {
            const p = Math.max(1, page || 1)
            const s = this.trim(param)
            const sort = (options && options[0]) || "latest"
            if (s === "random" || sort === "random") {
                return this.loadRandom()
            }
            if (s === "latest" || s === "") {
                return this.loadList({ page: p })
            }
            if (s.startsWith("tag:")) {
                return this.loadList({ tag: s.slice(4), page: p })
            }
            // 上游旧参数：裸标签名
            if (HComic.hotTags.includes(s)) {
                return this.loadList({ tag: s, page: p })
            }
            if (HComic.hotTags.includes(category)) {
                return this.loadList({ tag: category, page: p })
            }
            if (category === "最新更新") return this.loadList({ page: p })
            if (category === "随机漫画") return this.loadRandom()
            // 点标签进来时 category 即标签名
            if (category) return this.loadList({ tag: category, page: p })
            throw "H-Comic 不支持分类「" + category + "」"
        },
        optionList: [
            {
                options: ["latest-最新更新", "random-随机刷新"],
            },
        ],
        ranking: {
            options: [],
            load: async () => ({ comics: [], maxPage: 0 }),
        },
    }

    /* ---------- 搜索 ---------- */

    search = {
        load: async (keyword, options, page) => {
            const kw = this.trim(keyword)
            if (!kw) throw "请输入搜索关键词"
            const tag = (options && options[0]) || ""
            return this.loadList({
                q: kw,
                tag: tag === "all" ? "" : tag,
                page: Math.max(1, page || 1),
            })
        },
        optionList: [
            {
                options: [
                    "all-全部标签",
                    "全彩-只看全彩",
                    "無修正-只看無修正",
                ],
            },
        ],
    }

    /* ---------- 详情与章节 ---------- */

    realId(id) {
        const s = this.trim(id)
        const head = s.split("|")[0]
        return /^\d+$/.test(head) ? head : ""
    }

    comic = {
        loadInfo: async (id) => {
            const key = this.realId(id)
            if (!key) {
                throw "无法解析漫画编号，请从发现、搜索或分类页重新打开"
            }
            if (!this._infoCache) this._infoCache = new Map()
            let entry = this._infoCache.get(key)
            if (!entry || Date.now() - entry.at > 5 * 60 * 1000) {
                const promise = this.loadInfoUncached(key)
                entry = { at: Date.now(), promise }
                this._infoCache.set(key, entry)
                if (this._infoCache.size > 20) {
                    this._infoCache.delete(
                        this._infoCache.keys().next().value)
                }
                promise.catch(() => {
                    if (this._infoCache.get(key) === entry) {
                        this._infoCache.delete(key)
                    }
                })
            }
            let timer
            try {
                return await Promise.race([
                    entry.promise,
                    new Promise((_, reject) => {
                        timer = setTimeout(() => reject(
                            "H-Comic 详情加载超时（60 秒）：多半是站点"
                            + "被拦截或当前 VPN 出口太慢。请等一会儿再"
                            + "重试，或换个地区节点、关 VPN 后再打开"),
                            60000)
                    }),
                ])
            } finally {
                clearTimeout(timer)
            }
        },

        loadEp: async (comicId, epId) => {
            let parts = this.trim(epId).split("|")
            if (parts.length !== 3 || !parts[0] || !parts[1]
                || !/^\d+$/.test(parts[2])) {
                // 旧进度/异常章节 key：回详情重建
                const key = this.realId(comicId)
                if (!key) {
                    throw "无法解析章节编号，请从详情页重新打开"
                }
                const info = await this.loadInfoUncached(key)
                const group = info.chapters.get("章节")
                const rebuilt = group && [...group.keys()][0]
                if (!rebuilt) throw "这一话没有可读图片"
                parts = rebuilt.split("|")
            }
            const [source, mediaId, numPagesText] = parts
            const numPages = Number(numPagesText)
            if (!numPages || numPages > 5000) {
                throw "这一话页数异常（" + numPagesText
                    + "），请刷新详情后重试"
            }
            const images = []
            for (let i = 1; i <= numPages; i++) {
                images.push("https://" + HComic.defaultImageHost
                    + "/api/" + source + "/" + mediaId
                    + "/pages/" + i)
            }
            return { images: await this.probeAndRewriteImages(images) }
        },

        // 封面改写到竞速胜出的图床；全失败退回原地址
        onThumbnailLoad: async (url) => {
            const headers = this.imageHeaders(this.baseUrl + "/")
            const p = this.splitImage(url)
            if (!p) return { url, headers }
            const host = await this.pickCoverHost(p.pathQuery, p.host)
            return {
                url: "https://" + (host || p.host) + p.pathQuery,
                headers,
            }
        },
        onImageLoad: async (url) => ({
            url: this.rewriteImageHost(url),
            headers: this.imageHeaders(this.baseUrl + "/"),
        }),

        onClickTag: (namespace, tag) => {
            if (namespace === "作者" || namespace === "团体") {
                return { action: "search", keyword: tag, param: null }
            }
            return {
                action: "category",
                keyword: tag,
                param: "tag:" + tag,
            }
        },
    }

    async loadInfoUncached(id) {
        return this.getData("/comics/" + id + "/1", (data, domain) => {
            const c = data.comic
            if (!c || typeof c !== "object") {
                throw this.invalidPage(domain, "详情页")
            }
            // 站点对坏 slug 回别的本子：id 对不上判不存在，
            // 不把错书当结果（业务拒绝，不换域名空转）
            if (String(c.id) !== String(id)) {
                throw {
                    message: "这部漫画不存在或已下架（站点返回了"
                        + "其它作品），请从发现、搜索或分类页重新打开",
                    fatal: true,
                }
            }
            const title = this.comicTitle(c)
            if (!title || !c.comic_source || !c.media_id
                || !c.num_pages) {
                throw this.invalidPage(domain, "详情页")
            }
            const tagMap = {}
            for (const tag of c.tags || []) {
                const group = HComic.tagTypeNames[tag.type]
                const label = this.tagLabel(tag)
                if (!group || !label) continue
                if (!tagMap[group]) tagMap[group] = []
                if (!tagMap[group].includes(label)) {
                    tagMap[group].push(label)
                }
            }
            let updateTime
            const ts = Number(c.upload_date)
            if (ts > 0) {
                const d = new Date(ts * 1000)
                if (!Number.isNaN(d.getTime())) {
                    updateTime = d.toISOString().slice(0, 10)
                    tagMap["日期"] = [updateTime]
                }
            }
            tagMap["页数"] = [c.num_pages + " 页"]
            // 章节 key 沿用上游「source|media|num_pages」
            const chapterId = c.comic_source + "|" + c.media_id
                + "|" + c.num_pages
            const group = new Map()
            group.set(chapterId, "全一话")
            const chapters = new Map()
            chapters.set("章节", group)
            const english = this.trim(c.title && c.title.english)
            const japanese = this.trim(c.title && c.title.japanese)
            return new ComicDetails({
                title,
                subTitle: english && english !== title ? english : "",
                cover: this.coverUrl(c.comic_source, c.media_id),
                description: japanese && japanese !== title
                    ? japanese : "",
                tags: tagMap,
                chapters,
                updateTime,
                subId: String(c.id),
            })
        })
    }

    /* ---------- 正文图床探测 ---------- */

    // 返回前大 Range 同时竞速探测候选图床（自填 +
    // h-comic.link），谁先下完校验量谁胜并记住、改写
    // 整章域名。遇 403 自动换 headers 组合重试；全失败
    // 中文报错带原因，不返回下不动的图。
    async probeAndRewriteImages(images) {
        const parts = images.map((u) => this.splitImage(u))
        const first = parts.find(Boolean)
        if (!first) return images
        const hosts = [...new Set([
            ...this.candidateImageHosts(), first.host,
        ].filter(Boolean))]
        const remembered = this._goodImageHost
        if (remembered && hosts.includes(remembered)
            && Date.now() - (this._goodImageAt || 0) < 10 * 60 * 1000) {
            return images.map((url, i) => parts[i]
                ? "https://" + remembered + parts[i].pathQuery : url)
        }
        const comboOrder = [...new Set([
            this.rememberedImageCombo(), 0, 1, 2])]
        const errors = []
        let combosTried = 0
        for (const combo of comboOrder) {
            combosTried++
            const deadline = Date.now() + 10000
            const pending = new Map()
            for (const host of hosts) {
                const remain = deadline - Date.now()
                const p = this._probeImage(
                    "https://" + host + first.pathQuery,
                    this.baseUrl + "/",
                    Math.max(1000, Math.min(8000, remain)), combo)
                    .then(() => ({ ok: true }),
                        (e) => ({ ok: false, error: String(e) }))
                pending.set(host, p)
            }
            let saw403 = false
            while (pending.size) {
                const racers = [...pending.entries()].map(([host, p]) =>
                    p.then((r) => ({ host, ...r })))
                const remain = deadline - Date.now()
                if (remain <= 0) break
                racers.push(new Promise((resolve) =>
                    setTimeout(() => resolve({ timeout: true }), remain)))
                const r = await Promise.race(racers)
                if (r.timeout) break
                pending.delete(r.host)
                if (r.ok) {
                    this.rememberImageHost(r.host)
                    this.rememberImageCombo(combo)
                    return images.map((url, i) => parts[i]
                        ? "https://" + r.host + parts[i].pathQuery : url)
                }
                if (/HTTP 403/.test(r.error)) saw403 = true
                errors.push(r.host + " 组合" + combo + " " + r.error)
            }
            if (!saw403) break
        }
        throw "H-Comic 图片加载失败：已自动尝试 " + hosts.length
            + " 个图床、" + combosTried + " 套请求头组合均不可用"
            + (errors.length ? "（" + errors.join("；") + "）" : "")
            + "。多半是当前 VPN 出口被图床拦截，可换地区节点"
            + "或关 VPN 后重试，或在源设置里填镜像图床"
    }

    /* ---------- 链接识别与设置 ---------- */

    link = {
        domains: [HComic.defaultDomain],
        linkToId: (url) => {
            const s = String(url || "")
            let m = /\/comics\/(\d+)(?:\/|$|\?)/.exec(s)
            if (m) return m[1]
            m = /[?&]id=(\d+)/.exec(s)
            if (m) {
                const slug = /\/comics\/([^/?#]+)/.exec(s)
                const title = slug
                    ? decodeURIComponent(slug[1]) : "view"
                return m[1] + "|" + title
            }
            return null
        },
    }

    settings = {
        customDomain: {
            title: "镜像域名（选填）",
            type: "input",
            default: "",
            description: "默认 h-comic.com（站点只有这一个域名）。"
                + "有镜像时填域名即可（如 example.com），"
                + "优先竞速、失败自动回默认。",
        },
        customImageHost: {
            title: "镜像图床（选填）",
            type: "input",
            default: "",
            description: "默认 h-comic.link。图片打不开且有镜像"
                + "图床时填域名，优先竞速、失败自动回默认。",
        },
    }
}
