/**
 * 瓜子漫画源（漫读自维护源库）
 *
 * 接口参考：handahao 合集收录的瓜子漫画源
 * guazi_manhua_v1.1.0.js v1.0.4（用户现装上游版）、
 * keiyoushi Mihon guazimanhua 扩展（Guazimanhua.kt /
 * Filters.kt，contentWarning=SAFE）与 NONO-ChisaKotegawa
 * venera-sources 的 guazimanhua.js v1.0.0 核对的站点
 * 协议，2026-12-21 本机真实站点复测；本文件为重新
 * 实现的版本，未整段照抄。Venera 官方源库无瓜子源。
 *
 * 协议要点（实测）：
 * - 站点只有 www.guazimanhua.com（apex 跳 www，
 *   m 子域与其它后缀无站），PHP 服务端渲染。
 *   列表 /category.php?cid/city/audience/is_end/
 *   sort(daily 今日热门/hits 人气/update 最近更新/
 *   score 评分)/keyword/page，每页 36 本，分页
 *   nav.pager；排行 /top.php?period=today/week/
 *   month（无 period 为总榜，各 30 本内）；
 *   详情 /comic.php?id=，章节 /chapter.php?id=。
 * - 作品 id 为纯数字、章节 key 为纯数字章节 id，
 *   与上游 v1.0.4 一致；详情章节网格倒序
 *   （最新在前），反转成正序保证「下一章」方向，
 *   JSON-LD ItemList 为正序兜底。
 * - 正文图在 section[data-reader-images] 的
 *   img.reading-image 里（桌面 UA 必需：Mihon 注
 *   移动 UA 最新章可能只给下载 App 页）；图床
 *   img.guazicdn.com 与 cdn.guazicdn.com 同路径
 *   互通（封面/正文实测），无防盗链实测仍带
 *   Referer/UA。首页 hero/精品分区/近期值得重读
 *   与成人站/小说站外链为推荐与广告，不解析。
 * - 游客可读发现/分类/排行/搜索/详情/正文含
 *   最新章（实测）；登录 POST /login.php
 *   （account/password/remember，表单无验证码
 *   实测），错误账号回登录页 .form-alert.error
 *   带服务器提示。收藏需登录。
 *
 * 与上游源的主要差异：
 * - key 沿用上游的 "guazimanhua"：换源保留书架/
 *   进度/设置，不能与上游版同时装。上游无源
 *   设置项，本源新增的域名/账号设置不冲突。
 * - 发现页今日热门/最近更新/人气排行/已完结，
 *   不设「推荐」分区、不解析首页推荐与广告卡；
 *   分类含常用/题材/地区/受众/状态（参数对齐
 *   Mihon Filters），排行页今日/本周/本月/总榜。
 * - 域名错峰竞速（选定域名→www→apex，2.5 秒
 *   错峰、单请求 12 秒、总上限 25 秒），成功
 *   域名记住；默认可用不用手动切，可自填镜像。
 *   404/付费等业务拒绝不换域名、直接中文报错
 *   带服务器提示，不误报网络问题。
 * - 正文/封面返回前用首图 256KB 大 Range 同时
 *   竞速图床（img/cdn/自填镜像）并按吞吐判
 *   可用，403 自动换请求头组合，胜出记住改写。
 * - 详情 5 分钟缓存 + 60 秒中文超时报错。
 * - 账号密码在源设置填（密码只发官方 HTTPS
 *   www.guazimanhua.com 登录接口，自填镜像不发
 *   密码），游客优先、需权限章节才自动登录，
 *   登录失效自动重登一次，退出后不自动。
 *
 * 未实现：收藏同步、评论（漫读宿主暂未使用）。
 */
class Guazimanhua extends ComicSource {
    name = "瓜子漫画"

    key = "guazimanhua"

    version = "1.0.0"

    minAppVersion = "1.6.0"

    url = "https://cdn.jsdelivr.net/gh/aaa0820/manga-reader-sources@main/guazimanhua.js"

    description = "瓜子漫画（漫读自维护版）"

    static defaultHost = "www.guazimanhua.com"
    static hosts = [
        "www.guazimanhua.com",
        "guazimanhua.com",
    ]
    static imageHosts = [
        "img.guazicdn.com",
        "cdn.guazicdn.com",
    ]
    static desktopUA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) "
        + "AppleWebKit/537.36 (KHTML, like Gecko) "
        + "Chrome/131.0.0.0 Safari/537.36"
    static mobileUA = "Mozilla/5.0 (Linux; Android 14; Pixel 7) "
        + "AppleWebKit/537.36 (KHTML, like Gecko) "
        + "Chrome/131.0.0.0 Mobile Safari/537.36"
    static probeBytes = 262144
    static probeMaxFullMs = 18000

    // 题材 cid / 地区 city / 受众 audience / 状态 is_end：
    // 对齐 Mihon Filters.kt 并经站点分类页链接复核
    static genreMap = [
        ["耽美", "cid=41"], ["恋爱", "cid=9"], ["校园", "cid=29"],
        ["霸总", "cid=5"], ["都市", "cid=42"], ["穿越", "cid=8"],
        ["古风", "cid=23"], ["玄幻", "cid=25"], ["奇幻", "cid=31"],
        ["科幻", "cid=22"], ["灵异", "cid=21"], ["动作", "cid=54"],
        ["悬疑", "cid=11"], ["冒险", "cid=30"], ["搞笑", "cid=15"],
        ["热血", "cid=13"], ["恐怖", "cid=14"], ["系统", "cid=148"],
        ["逆袭", "cid=97"], ["脑洞", "cid=55"], ["复仇", "cid=61"],
        ["真人", "cid=17"], ["其它", "cid=27"],
    ]
    static regionMap = [
        ["大陆", "city=42"], ["欧美", "city=43"], ["港台", "city=77"],
        ["日韩", "city=78"], ["国漫", "city=338"],
    ]
    static audienceMap = [["男频", "audience=1"], ["女频", "audience=2"]]
    static statusMap = [["连载中", "is_end=2"], ["已完结", "is_end=1"]]
    static rankMap = [
        ["今日榜", "today"], ["本周榜", "week"],
        ["本月榜", "month"], ["总榜", "all"],
    ]

    init() {
        this._infoCache = new Map()
    }

    /* ---------- 设置与域名 ---------- */

    static normalizeHost(raw) {
        if (typeof raw !== "string") return ""
        const host = raw.trim().replace(/^https?:\/\//i, "")
            .replace(/\/.*$/, "")
        if (!host || host === "null" || host === "undefined"
            || !host.includes(".")) {
            return ""
        }
        return host.toLowerCase()
    }

    get selectedHost() {
        return Guazimanhua.normalizeHost(this.loadSetting("domain"))
            || Guazimanhua.defaultHost
    }

    get activeHost() {
        if (this._activeHost && this._activeFor === this.selectedHost) {
            return this._activeHost
        }
        try {
            const last = this.loadData("_last_good_host")
            const lastFor = this.loadData("_last_good_host_for")
            if (typeof last === "string" && last.includes(".")
                && lastFor === this.selectedHost) {
                return last
            }
        } catch (e) { /* 读不到就用选定域名 */ }
        return this.selectedHost
    }

    candidateHosts() {
        return [...new Set([this.activeHost, this.selectedHost,
            ...Guazimanhua.hosts])]
    }

    rememberHost(host) {
        this._activeHost = host
        this._activeFor = this.selectedHost
        try {
            this.saveData("_last_good_host", host)
            this.saveData("_last_good_host_for", this.selectedHost)
        } catch (e) { /* 记不住不影响本次使用 */ }
    }

    pageHeaders(host) {
        return {
            "User-Agent": Guazimanhua.desktopUA,
            "Accept": "text/html,application/xhtml+xml,"
                + "application/xml;q=0.9,image/avif,image/webp,*/*;q=0.8",
            "Accept-Language": "zh-CN,zh;q=0.9,zh-TW;q=0.8",
            "Referer": "https://" + host + "/",
        }
    }

    /* ---------- 页面请求：多域名错峰竞速 ---------- */

    // 从错误页提取服务器提示（标题/提示文案），没有则空
    serverTip(body) {
        const doc = new HtmlDocument(body || "")
        const alert = doc.querySelector(".form-alert")
            || doc.querySelector(".mobile-auth-alert")
        if (alert && this.cleanText(alert.text)) {
            return this.cleanText(alert.text).slice(0, 80)
        }
        const m = new RegExp("(漫画不存在|章节不存在|页面不存在|"
            + "内容不存在|不存在或已被删除|已下架|需要登录|请先登录|"
            + "付费章节|会员专享|金币不足)").exec(body || "")
        return m ? m[1] : ""
    }

    // parse(body, host) 返回结果；返回 null 表示该域名
    // 内容不可用（拦截页/结构不符）换下一个；抛
    // {message, fatal:true} 表示业务拒绝，不换域名。
    async _pageAttempt(path, host, timeoutMs, parse) {
        let res
        let timer
        try {
            res = await Promise.race([
                Network.get("https://" + host + path,
                    this.pageHeaders(host)),
                new Promise((_, reject) => {
                    timer = setTimeout(() => reject(new Error(
                        `连接 ${host} 超时（${Math.round(timeoutMs / 1000)} 秒无响应）`)),
                        timeoutMs)
                }),
            ])
        } catch (e) {
            const msg = e instanceof Error ? e.message : String(e)
            throw {
                message: msg.includes(host) ? msg : `连接 ${host} 失败：${msg}`,
                fatal: false,
            }
        } finally {
            clearTimeout(timer)
        }
        const body = typeof res.body === "string" ? res.body : ""
        if (res.status === 404) {
            const tip = this.serverTip(body)
            throw {
                message: "内容不存在（站点返回 404"
                    + (tip ? `，服务器提示：${tip}` : "")
                    + "），可能已下架或链接失效",
                fatal: true,
            }
        }
        if (res.status === 403 || res.status === 429 || res.status >= 500) {
            throw {
                message: `域名 ${host} 返回 HTTP ${res.status}`,
                fatal: false,
            }
        }
        if (res.status !== 200) {
            const tip = this.serverTip(body)
            throw {
                message: `瓜子漫画返回 HTTP ${res.status}`
                    + (tip ? `（服务器提示：${tip}）` : ""),
                fatal: true,
            }
        }
        const parsed = parse(body, host)
        if (parsed == null) {
            throw {
                message: `域名 ${host} 返回的内容无法解析，可能是拦截页或站点改版`,
                fatal: false,
            }
        }
        return parsed
    }

    async fetchPage(path, parse) {
        const hosts = this.candidateHosts()
        const deadline = Date.now() + 25000
        let lastError = null
        let fatalError = null
        const attempt = async (host) => {
            const remain = deadline - Date.now()
            if (remain <= 0) throw { message: "请求超时", fatal: false }
            const data = await this._pageAttempt(
                path, host, Math.min(12000, remain), parse)
            this.rememberHost(host)
            return data
        }
        const pending = new Map()
        let started = 0
        const startNext = () => {
            if (started >= hosts.length) return false
            const host = hosts[started++]
            const p = attempt(host).then(
                (data) => ({ ok: true, data }),
                (e) => ({ ok: false, error: e }))
            pending.set(host, p)
            return true
        }
        startNext()
        while (pending.size) {
            const racers = [...pending.entries()].map(([host, p]) =>
                p.then((r) => ({ host, ...r })))
            if (started < hosts.length) {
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
            pending.delete(r.host)
            if (r.ok) return r.data
            if (r.error && r.error.fatal) { fatalError = r.error; break }
            lastError = r.error
            if (!pending.size) startNext()
        }
        if (fatalError) {
            const err = new Error(fatalError.message)
            err.auth = !!fatalError.auth
            throw err
        }
        const detail = lastError && lastError.message
            ? `（${lastError.message}）` : ""
        throw `瓜子漫画加载失败${detail}：已自动尝试 `
            + `${Math.max(started, 1)} 个域名仍失败，`
            + "可能是当前网络地区被限制或站点临时故障，"
            + "可关 VPN/换地区节点后重试"
    }

    /* ---------- 工具 ---------- */

    trim(v) { return String(v == null ? "" : v).trim() }

    cleanText(v) { return this.trim(v).replace(/\s+/g, " ") }

    // 作品/章节 id 均为纯数字（上游同格式）；兼容完整链接
    idFromHref(href, page) {
        const s = String(href || "")
        const m = new RegExp(page + "\\.php\\?id=(\\d+)", "i").exec(s)
            || (/^\d+$/.test(this.trim(s)) ? [null, this.trim(s)] : null)
        return m ? m[1] : ""
    }

    absoluteUrl(url, host) {
        const u = this.trim(url).replace(/&amp;/g, "&")
        if (!u || u.startsWith("data:")) return ""
        if (/^https?:\/\//i.test(u)) return u
        if (u.startsWith("//")) return "https:" + u
        if (u.startsWith("/")) return "https://" + host + u
        return "https://" + host + "/" + u
    }

    imageFromEl(img, host) {
        if (!img) return ""
        for (const name of ["data-original", "data-src",
            "data-lazy-src", "src"]) {
            const url = this.absoluteUrl(img.attributes[name], host)
            if (url) return url
        }
        return ""
    }

    // 广告/外链卡过滤：只认站内漫画链接 + 真封面图
    isRealCover(url) {
        const u = String(url || "")
        if (!/^https?:\/\//i.test(u)) return false
        if (/guazidsj|guaziapp|hailangxiaoshuo/i.test(u)) return false
        if (/logo|icon|placeholder|loading|qr\.png|app-qr/i.test(u)) {
            return false
        }
        return /\.(?:webp|jpg|jpeg|png)(?:\?|$)/i.test(u)
    }

    jsonLdNodes(body) {
        const nodes = []
        const doc = new HtmlDocument(body || "")
        for (const el of doc.querySelectorAll(
            'script[type="application/ld+json"]')) {
            try {
                const data = JSON.parse(this.trim(el.text))
                const graph = Array.isArray(data["@graph"])
                    ? data["@graph"] : [data]
                for (const node of graph) {
                    if (node && typeof node === "object") nodes.push(node)
                }
            } catch (e) { /* 单块坏 JSON 不影响其它 */ }
        }
        return nodes
    }

    /* ---------- 列表解析 ---------- */

    parseCards(body, host) {
        const doc = new HtmlDocument(body)
        const comics = []
        const seen = new Set()
        for (const card of doc.querySelectorAll("article.card")) {
            const link = card.querySelector("a.cover-wrap")
            const id = link
                ? this.idFromHref(link.attributes.href, "comic") : ""
            if (!id || seen.has(id)) continue
            const titleEl = card.querySelector("h3 a")
            const title = titleEl ? this.cleanText(titleEl.text) : ""
            if (!title) continue
            const cover = this.imageFromEl(
                card.querySelector("img.cover"), host)
            if (!this.isRealCover(cover)) continue
            const metaEl = card.querySelector(".meta")
            const scoreEl = card.querySelector(".score")
            const score = scoreEl ? this.cleanText(scoreEl.text) : ""
            seen.add(id)
            comics.push(new Comic({
                id,
                title,
                cover: this.rewriteImageHost(cover),
                subTitle: metaEl ? this.cleanText(metaEl.text) : "",
                description: /^\d+(?:\.\d+)?$/.test(score)
                    && Number(score) > 0 ? `评分 ${score}` : "",
            }))
        }
        return comics
    }

    maxPageOf(body, page, count) {
        const doc = new HtmlDocument(body)
        let maxPage = page
        const pager = doc.querySelector("nav.pager")
        if (pager) {
            for (const a of pager.querySelectorAll("a")) {
                const href = String(a.attributes.href || "")
                const m = /[?&]page=(\d+)/.exec(href)
                const n = m ? Number(m[1])
                    : parseInt(this.cleanText(a.text), 10)
                if (Number.isFinite(n) && n > maxPage && n < 10000) {
                    maxPage = n
                }
            }
            return maxPage
        }
        return count >= 36 ? page + 1 : page
    }

    async loadList(query, page) {
        const path = "/category.php?" + query
            + (query ? "&" : "") + "page=" + page
        return this.fetchPage(path, (body, host) => {
            const comics = this.parseCards(body, host)
            if (!comics.length) {
                if (/暂无|没有找到|无结果/.test(body)) {
                    return { comics: [], maxPage: page }
                }
                return null
            }
            return {
                comics,
                maxPage: this.maxPageOf(body, page, comics.length),
            }
        })
    }

    /* ---------- 发现页（无推荐分区） ---------- */

    explore = [
        {
            title: "瓜子漫画",
            type: "singlePageWithMultiPart",
            load: async () => {
                const sections = [
                    ["今日热门", "sort=daily"],
                    ["最近更新", "sort=update"],
                    ["人气排行", "sort=hits"],
                    ["已完结", "is_end=1&sort=hits"],
                ]
                const results = await Promise.all(sections.map(
                    async ([title, query]) => {
                        try {
                            const r = await this.loadList(query, 1)
                            return [title, r.comics.slice(0, 12)]
                        } catch (e) {
                            return [title, null, e]
                        }
                    }))
                const out = {}
                let firstError = null
                for (const [title, comics, err] of results) {
                    if (comics && comics.length) out[title] = comics
                    else if (!firstError && err) firstError = err
                }
                if (!Object.keys(out).length) {
                    throw firstError
                        || "瓜子漫画首页没有返回任何内容，可关 VPN/换节点重试"
                }
                return out
            },
        },
    ]

    /* ---------- 分类与排行 ---------- */

    category = {
        title: "瓜子漫画",
        enableRankingPage: true,
        parts: [
            {
                name: "常用",
                type: "fixed",
                categories: ["今日热门", "人气排行", "最近更新",
                    "评分排行", "排行榜"],
                categoryParams: ["sort=daily", "sort=hits",
                    "sort=update", "sort=score", "ranking"],
                itemType: "category",
            },
            {
                name: "题材",
                type: "fixed",
                categories: ["全部",
                    ...Guazimanhua.genreMap.map((e) => e[0])],
                categoryParams: ["",
                    ...Guazimanhua.genreMap.map((e) => e[1])],
                itemType: "category",
            },
            {
                name: "地区",
                type: "fixed",
                categories: ["全部",
                    ...Guazimanhua.regionMap.map((e) => e[0])],
                categoryParams: ["",
                    ...Guazimanhua.regionMap.map((e) => e[1])],
                itemType: "category",
            },
            {
                name: "受众",
                type: "fixed",
                categories: ["全部",
                    ...Guazimanhua.audienceMap.map((e) => e[0])],
                categoryParams: ["",
                    ...Guazimanhua.audienceMap.map((e) => e[1])],
                itemType: "category",
            },
            {
                name: "状态",
                type: "fixed",
                categories: ["全部",
                    ...Guazimanhua.statusMap.map((e) => e[0])],
                categoryParams: ["",
                    ...Guazimanhua.statusMap.map((e) => e[1])],
                itemType: "category",
            },
        ],
    }

    async loadRank(period, page) {
        if (page > 1) return { comics: [], maxPage: 1 }
        const path = period && period !== "all"
            ? "/top.php?period=" + period : "/top.php"
        return this.fetchPage(path, (body, host) => {
            const doc = new HtmlDocument(body)
            const comics = []
            const seen = new Set()
            for (const card of doc.querySelectorAll(
                "article.mobile-rank-card")) {
                const link = card.querySelector("a.mobile-rank-cover")
                const id = link
                    ? this.idFromHref(link.attributes.href, "comic") : ""
                if (!id || seen.has(id)) continue
                const titleEl = card.querySelector("h2 a")
                const title = titleEl ? this.cleanText(titleEl.text) : ""
                if (!title) continue
                const cover = this.imageFromEl(
                    card.querySelector("img"), host)
                if (!this.isRealCover(cover)) continue
                const subEl = card.querySelector("p")
                const metaEl = card.querySelector(".mobile-rank-meta")
                seen.add(id)
                comics.push(new Comic({
                    id,
                    title,
                    cover: this.rewriteImageHost(cover),
                    subTitle: subEl ? this.cleanText(subEl.text) : "",
                    description: metaEl
                        ? this.cleanText(metaEl.text) : "",
                }))
            }
            if (!comics.length) return null
            return { comics, maxPage: 1 }
        })
    }

    categoryComics = {
        load: async (category, param, options, page) => {
            const p = Math.max(1, page || 1)
            const s = this.trim(param)
            if (s === "ranking" || category === "排行榜") {
                return this.loadRank("all", p)
            }
            const o = options || []
            const optValue = (i) => {
                const v = this.trim(o[i]).split("-")[0].trim()
                return v === "x" ? "" : v
            }
            let base = s
            if (!base && category && category !== "全部") {
                const maps = [Guazimanhua.genreMap,
                    Guazimanhua.regionMap, Guazimanhua.audienceMap,
                    Guazimanhua.statusMap]
                for (const map of maps) {
                    const found = map.find((e) => e[0] === category)
                    if (found) { base = found[1]; break }
                }
            }
            const parts = []
            if (base) parts.push(base)
            // 常用入口已带 sort，不再叠加选项
            if (!/^sort=/.test(base)) {
                const sort = optValue(0) || "sort=hits"
                parts.push(sort)
                const status = optValue(1)
                if (status && !/^is_end=/.test(base)) parts.push(status)
            }
            return this.loadList(parts.join("&"), p)
        },
        optionList: [
            {
                options: ["sort=hits-人气", "sort=daily-今日热门",
                    "sort=update-最近更新", "sort=score-评分"],
                showWhen: ["全部",
                    ...Guazimanhua.genreMap.map((e) => e[0]),
                    ...Guazimanhua.regionMap.map((e) => e[0]),
                    ...Guazimanhua.audienceMap.map((e) => e[0]),
                    ...Guazimanhua.statusMap.map((e) => e[0])],
            },
            {
                options: ["x-全部状态", "is_end=2-连载中",
                    "is_end=1-已完结"],
                showWhen: ["全部",
                    ...Guazimanhua.genreMap.map((e) => e[0]),
                    ...Guazimanhua.regionMap.map((e) => e[0]),
                    ...Guazimanhua.audienceMap.map((e) => e[0])],
            },
        ],
        ranking: {
            options: Guazimanhua.rankMap.map((e) => `${e[1]}-${e[0]}`),
            load: async (option, page) => {
                const period = Guazimanhua.rankMap.some(
                    (e) => e[1] === option) ? option : "all"
                return this.loadRank(period, Math.max(1, page || 1))
            },
        },
    }

    /* ---------- 搜索 ---------- */

    search = {
        load: async (keyword, options, page) => {
            const kw = this.trim(keyword)
            if (!kw) throw "请输入搜索关键词"
            const p = Math.max(1, page || 1)
            const sort = this.trim((options || [])[0]).split("-")[0]
            const query = "keyword=" + encodeURIComponent(kw)
                + (/^sort=\w+$/.test(sort) ? "&" + sort : "")
            return this.loadList(query, p)
        },
        optionList: [
            {
                options: ["sort=hits-人气", "sort=update-最近更新",
                    "sort=daily-今日热门", "sort=score-评分"],
            },
        ],
    }

    /* ---------- 账号登录（无验证码，游客优先） ---------- */

    savedCredentials() {
        try {
            return {
                account: String(this.loadSetting("account") || "").trim(),
                password: String(this.loadSetting("password") || ""),
            }
        } catch (e) { return { account: "", password: "" } }
    }

    async login(account, password) {
        const saved = this.savedCredentials()
        const user = String(account != null ? account : saved.account).trim()
        const pwd = password != null ? String(password) : saved.password
        if (!user || !pwd) {
            throw "请先在源设置里填写瓜子漫画账号和密码"
        }
        if (this._loginBusy) throw "正在登录，请稍候"
        this._loginBusy = true
        try {
            // 密码只发官方 HTTPS，自填镜像域名不参与登录。
            // 登录响应慢（实测 5~17 秒）且偶发 socket 提前
            // 关闭，网络失败自动重试（最多 3 次），业务
            // 拒绝不重试。
            let res
            let lastError = null
            for (let attempt = 0; attempt < 3 && !res; attempt++) {
                try {
                    res = await Network.post(
                        "https://" + Guazimanhua.defaultHost
                            + "/login.php",
                        {
                            "User-Agent": Guazimanhua.desktopUA,
                            "Accept-Language": "zh-CN,zh;q=0.9",
                            "Referer": "https://"
                                + Guazimanhua.defaultHost
                                + "/login.php",
                            "Content-Type":
                                "application/x-www-form-urlencoded",
                        },
                        "account=" + encodeURIComponent(user)
                            + "&password=" + encodeURIComponent(pwd)
                            + "&remember=on")
                } catch (e) {
                    lastError = e
                }
            }
            if (!res) {
                throw "瓜子漫画登录请求失败："
                    + (lastError && lastError.message
                        ? lastError.message : lastError)
                    + "（已自动重试 3 次），可换节点后重试"
            }
            const body = typeof res.body === "string" ? res.body : ""
            if (res.status === 403 || res.status === 429
                || res.status >= 500) {
                throw `瓜子漫画登录失败（官方站点返回 HTTP ${res.status}），`
                    + "可换节点后重试"
            }
            const tip = this.serverTip(body)
            const stillLoginPage = /id="account"/.test(body)
                || /账号登录/.test(body)
            if (tip && stillLoginPage) {
                throw `瓜子漫画登录失败（服务器提示：${tip}），`
                    + "请核对账号密码（没账号先在瓜子官网注册）"
            }
            if (stillLoginPage
                && !/退出登录|个人中心|我的书架|会员中心/.test(body)) {
                throw "瓜子漫画登录失败：服务器未确认登录成功，"
                    + "请核对账号密码后重试"
            }
            try {
                this.saveData("_guazi_logged_in", "1")
                this.deleteData("_logged_out")
            } catch (e) { /* 记不住不影响本次会话 cookie */ }
            return "ok"
        } finally {
            this._loginBusy = false
        }
    }

    logout() {
        for (const host of this.candidateHosts()) {
            try { Network.deleteCookies("https://" + host) } catch (e) { /* 忽略 */ }
        }
        try {
            this.deleteData("_guazi_logged_in")
            this.saveData("_logged_out", "1")
        } catch (e) { /* 忽略 */ }
    }

    // 游客优先：只在读需权限章节前、且填了账号密码、
    // 没主动退出、又没登录标记时自动登录；失败不拦游客
    async ensureLogin() {
        const { account, password } = this.savedCredentials()
        if (!account || !password) return false
        try {
            if (this.loadData("_logged_out")) return false
            if (this.loadData("_guazi_logged_in")) return true
        } catch (e) { /* 查不到就尝试登录 */ }
        try {
            await this.login(account, password)
            return true
        } catch (e) {
            return false
        }
    }

    account = {
        login: async (account, password) => {
            await this.login(account, password)
            return "ok"
        },
        logout: () => this.logout(),
        get registerWebsite() {
            return "https://www.guazimanhua.com/register.php"
        },
    }

    /* ---------- 图片图床竞速与请求头组合 ---------- */

    // 图片 URL -> {host, path}；带签名参数的不改写图床
    splitImage(url) {
        if (/[?#]/.test(String(url || ""))) return null
        const m = /^https:\/\/([^/]+)(\/.*)$/i.exec(String(url || ""))
        if (!m) return null
        return { host: m[1].toLowerCase(), path: m[2] }
    }

    get customImageHost() {
        return Guazimanhua.normalizeHost(
            this.loadSetting("customImageHost"))
    }

    candidateImageHosts(originalHost) {
        return [...new Set([
            this.customImageHost,
            ...Guazimanhua.imageHosts,
            originalHost,
        ].filter(Boolean))]
    }

    rememberedImageHost() {
        if (this._goodImageHost
            && this._goodImageFor === this.customImageHost) {
            return this._goodImageHost
        }
        try {
            const last = this.loadData("_last_good_image_host")
            const lastFor = this.loadData("_last_good_image_host_for")
            if (typeof last === "string" && last.includes(".")
                && lastFor === this.customImageHost) {
                return last
            }
        } catch (e) { /* 读不到就重新探测 */ }
        return ""
    }

    rememberImageHost(host) {
        this._goodImageHost = host
        this._goodImageFor = this.customImageHost
        this._goodImageAt = Date.now()
        try {
            this.saveData("_last_good_image_host", host)
            this.saveData("_last_good_image_host_for", this.customImageHost)
        } catch (e) { /* 记不住不影响本次使用 */ }
    }

    rewriteImageHost(url) {
        const host = this.rememberedImageHost()
        if (!host) return url
        const parts = this.splitImage(url)
        if (!parts || !Guazimanhua.imageHosts.includes(parts.host)) {
            return url
        }
        return "https://" + host + parts.path
    }

    imageCombos(epId) {
        const referer = /^\d+$/.test(this.trim(epId))
            ? "https://" + this.activeHost + "/chapter.php?id="
                + this.trim(epId)
            : "https://" + this.activeHost + "/"
        return [
            {
                "User-Agent": Guazimanhua.desktopUA,
                "Accept": "image/avif,image/webp,image/*,*/*;q=0.8",
                "Accept-Language": "zh-CN,zh;q=0.9",
                "Referer": referer,
            },
            {
                "User-Agent": Guazimanhua.desktopUA,
                "Accept": "image/avif,image/webp,image/*,*/*;q=0.8",
                "Accept-Language": "zh-TW,zh;q=0.9,zh-CN;q=0.8",
                "Referer": "https://www.guazimanhua.com/",
            },
            {
                "User-Agent": Guazimanhua.mobileUA,
                "Accept": "image/avif,image/webp,image/*,*/*;q=0.8",
                "Accept-Language": "zh-CN,zh;q=0.9",
                "Referer": referer,
            },
            {
                "User-Agent": Guazimanhua.desktopUA,
                "Accept": "image/*,*/*;q=0.8",
                "Accept-Language": "en-US,en;q=0.9",
            },
        ]
    }

    get rememberedCombo() {
        if (this._comboIndex != null) return this._comboIndex
        try {
            const v = Number(this.loadData("_last_good_image_combo"))
            if (Number.isInteger(v) && v >= 0 && v < 4) return v
        } catch (e) { /* 忽略 */ }
        return 0
    }

    rememberCombo(i) {
        this._comboIndex = i
        try { this.saveData("_last_good_image_combo", i) } catch (e) { /* 忽略 */ }
    }

    // 单图床探测：首图大 Range（前 256KB）模拟整图下载，
    // 按吞吐估算整图耗时，太慢判不可用（小请求能过不
    // 代表整图能下）
    async _probeImageHost(host, path, headers, timeoutMs) {
        let res
        let timer
        const startedAt = Date.now()
        try {
            res = await Promise.race([
                Network.get("https://" + host + path, {
                    ...headers,
                    "Range": `bytes=0-${Guazimanhua.probeBytes - 1}`,
                }),
                new Promise((_, reject) => {
                    timer = setTimeout(() => reject(new Error(
                        `下载校验量超时（${Math.round(timeoutMs / 1000)} 秒未下完 `
                        + `${Math.round(Guazimanhua.probeBytes / 1024)}KB）`)),
                        timeoutMs)
                }),
            ])
        } catch (e) {
            throw e instanceof Error ? e.message : String(e)
        } finally {
            clearTimeout(timer)
        }
        const elapsed = Math.max(1, Date.now() - startedAt)
        if (res.status !== 200 && res.status !== 206) {
            throw `返回 HTTP ${res.status}`
        }
        const resHeaders = {}
        for (const [k, v] of Object.entries(res.headers || {})) {
            resHeaders[k.toLowerCase()] = String(v)
        }
        const type = resHeaders["content-type"] || ""
        if (type && !/^image\//i.test(type)) {
            throw `返回的不是图片（${type}）`
        }
        const range = /\/(\d+)\s*$/.exec(
            resHeaders["content-range"] || "")
        const total = range ? Number(range[1]) : 0
        const received = Number(resHeaders["content-length"])
            || (typeof res.body === "string" ? res.body.length : 0)
        if (total > 0 && total <= 128) throw "返回的是占位小图"
        if (!total && received > 0 && received <= 128) {
            throw "返回的是占位小图"
        }
        if (total > received && received > 0) {
            const estFullMs = elapsed * total / received
            if (estFullMs > Guazimanhua.probeMaxFullMs) {
                throw `下载太慢（${Math.round(received / 1024)}KB 用了 `
                    + `${(elapsed / 1000).toFixed(1)} 秒，整图预计 `
                    + `${Math.round(estFullMs / 1000)} 秒）`
            }
        } else if (!total && received > 0
            && received < Guazimanhua.probeBytes
            && received / elapsed < 16) {
            throw `下载太慢（吞吐约 ${Math.round(received / elapsed)}KB/s）`
        }
        return host
    }

    // 图床同时竞速谁先下完校验量谁胜；整组 403/失败时
    // 换下一套请求头组合再竞速，胜出图床+组合记住
    async pickImageHost(firstUrl, epId) {
        const parts = this.splitImage(firstUrl)
        if (!parts) return ""
        const remembered = this.rememberedImageHost()
        if (remembered && this._goodImageHost === remembered
            && Date.now() - (this._goodImageAt || 0) < 10 * 60 * 1000) {
            return remembered
        }
        const hosts = this.candidateImageHosts(parts.host)
        const combos = this.imageCombos(epId)
        const order = [this.rememberedCombo, ...combos.keys()]
            .filter((v, i, a) => a.indexOf(v) === i && v < combos.length)
        const errors = []
        for (const comboIndex of order) {
            const deadline = Date.now() + 10000
            const pending = new Map()
            for (const host of hosts) {
                const remain = deadline - Date.now()
                const p = this._probeImageHost(
                    host, parts.path, combos[comboIndex],
                    Math.max(1000, Math.min(8000, remain)))
                    .then(() => ({ ok: true }),
                        (e) => ({ ok: false, error: String(e) }))
                pending.set(host, p)
            }
            while (pending.size) {
                const racers = [...pending.entries()].map(
                    ([host, p]) => p.then((r) => ({ host, ...r })))
                const r = await Promise.race(racers)
                pending.delete(r.host)
                if (r.ok) {
                    this.rememberImageHost(r.host)
                    this.rememberCombo(comboIndex)
                    return r.host
                }
                errors.push(
                    `${r.host} 组合${comboIndex + 1} ${r.error}`)
            }
        }
        throw "瓜子漫画图片加载失败：已自动尝试 "
            + `${hosts.length} 个图床 × ${order.length} 套请求头组合均不可用`
            + (errors.length ? `（${errors.slice(0, 6).join("；")}）` : "")
            + "。多半是当前 VPN 出口拦截或拖慢了图床，"
            + "可换地区节点或关 VPN 后重试"
    }

    async rewriteImages(images, epId) {
        const first = images.map((u) => this.splitImage(u)).find(Boolean)
        if (!first) return images
        const host = await this.pickImageHost(
            "https://" + first.host + first.path, epId)
        if (!host) return images
        return images.map((url) => {
            const p = this.splitImage(url)
            if (!p || !Guazimanhua.imageHosts.includes(p.host)) {
                return url
            }
            return "https://" + host + p.path
        })
    }

    /* ---------- 详情与章节 ---------- */

    parseInfo(body, host, id) {
        const doc = new HtmlDocument(body)
        const story = this.jsonLdNodes(body)
            .find((n) => n["@type"] === "ComicStory") || {}
        const titleEl = doc.querySelector(".mobile-comic-title")
            || doc.querySelector("h1")
        const title = (titleEl ? this.cleanText(titleEl.text) : "")
            || this.cleanText(story.name)
        if (!title) {
            const tip = this.serverTip(body)
            if (tip) {
                throw {
                    message: `瓜子漫画详情加载失败（服务器提示：${tip}），`
                        + "可能已下架或链接失效",
                    fatal: true,
                }
            }
            return null
        }
        let cover = this.imageFromEl(
            doc.querySelector("img.mobile-comic-cover"), host)
            || this.absoluteUrl(story.image, host)
        if (!this.isRealCover(cover)) cover = ""
        const descEl = doc.querySelector("p.mobile-comic-desc")
        const description = (descEl ? this.cleanText(descEl.text) : "")
            || this.cleanText(story.description)
        const metaEl = doc.querySelector("p.mobile-comic-meta")
        const meta = metaEl ? this.cleanText(metaEl.text) : ""
        const status = /完结/.test(meta) ? "已完结"
            : /连载/.test(meta) ? "连载中" : ""
        let author = this.cleanText(
            story.author && story.author.name)
        if (!author) {
            const authorEl = doc.querySelector(
                "p[data-mobile-comic-author] a")
            if (authorEl) author = this.cleanText(authorEl.text)
        }
        let tags = Array.isArray(story.genre)
            ? story.genre.map((t) => this.cleanText(t)).filter(Boolean)
            : []
        if (!tags.length) {
            const tagsEl = doc.querySelector("p.mobile-comic-tags")
            if (tagsEl) {
                tags = this.cleanText(tagsEl.text).split("/")
                    .map((t) => t.trim()).filter(Boolean)
            }
        }
        const updateTime = this.cleanText(
            story.dateModified || story.datePublished)

        // 章节网格倒序（最新在前），反转成正序；桌面版
        // 链接内含 span 标题 + em「阅读」，清理后缀
        const chapters = new Map()
        const grids = [
            doc.querySelector(".all-chapter-grid"),
            doc.querySelector(".mobile-chapter-grid"),
        ].filter(Boolean)
        for (const grid of grids) {
            const links = grid.querySelectorAll("a")
            const seen = new Set()
            const entries = []
            for (const a of links) {
                const cid = this.idFromHref(a.attributes.href, "chapter")
                if (!cid || seen.has(cid)) continue
                let name = this.cleanText(a.text)
                    .replace(/\s*阅读\s*$/, "").trim()
                if (!name || /开始阅读|继续阅读/.test(name)) continue
                seen.add(cid)
                entries.push([cid, name])
            }
            if (entries.length) {
                for (const [cid, name] of entries.reverse()) {
                    chapters.set(cid, name)
                }
                break
            }
        }
        if (!chapters.size) {
            // JSON-LD ItemList 章节目录为正序兜底
            for (const node of this.jsonLdNodes(body)) {
                if (node["@type"] !== "ItemList"
                    || !Array.isArray(node.itemListElement)) {
                    continue
                }
                for (const item of node.itemListElement) {
                    const cid = this.idFromHref(item.url, "chapter")
                    const name = this.cleanText(item.name)
                    if (cid && name && !chapters.has(cid)) {
                        chapters.set(cid, name)
                    }
                }
                if (chapters.size) break
            }
        }
        if (!chapters.size) {
            const tip = this.serverTip(body)
            throw {
                message: "瓜子漫画详情没有返回章节"
                    + (tip ? `（服务器提示：${tip}）` : "")
                    + "，可能已下架、版权清理或站点改版",
                fatal: true,
            }
        }
        const tagGroups = {}
        if (author) tagGroups["作者"] = [author]
        const statusTags = [status, updateTime].filter(Boolean)
        if (statusTags.length) tagGroups["状态"] = statusTags
        if (tags.length) tagGroups["标签"] = tags
        return new ComicDetails({
            title,
            cover: this.rewriteImageHost(cover),
            description,
            tags: tagGroups,
            updateTime,
            chapters,
            subId: id,
            thumbnails: cover ? [this.rewriteImageHost(cover)] : [],
            url: "https://" + host + "/comic.php?id=" + id,
        })
    }

    parseChapter(body, host) {
        const doc = new HtmlDocument(body)
        const images = []
        const seen = new Set()
        const push = (url) => {
            const u = this.absoluteUrl(url, host)
            if (!u || seen.has(u)) return
            if (!/\.(?:webp|jpg|jpeg|png|gif)(?:\?|$)/i.test(u)) return
            if (/guazidsj|guaziapp|hailangxiaoshuo/i.test(u)) return
            if (/logo|icon|placeholder|loading|app-qr|\/cover\//i.test(u)) {
                return
            }
            seen.add(u)
            images.push(u)
        }
        const reader = doc.querySelector("section[data-reader-images]")
        if (reader) {
            const imgs = reader.querySelectorAll("img.reading-image")
            const ordered = imgs.length
                ? imgs : reader.querySelectorAll("img")
            const withPage = ordered.map((img, i) => ({
                img,
                page: Number(img.attributes["data-page"]) || i + 1,
            })).sort((a, b) => a.page - b.page)
            for (const { img } of withPage) {
                push(this.imageFromEl(img, host))
            }
        }
        if (!images.length) {
            for (const node of this.jsonLdNodes(body)) {
                if (node["@type"] !== "ItemList"
                    || !Array.isArray(node.itemListElement)) {
                    continue
                }
                for (const item of node.itemListElement) {
                    const url = (item.item && item.item.url) || item.url
                    if (url && /\/chapters\//.test(url)) push(url)
                }
                if (images.length) break
            }
        }
        if (!images.length) {
            const tip = this.serverTip(body)
            if (/登录|付费|会员|金币|解锁|VIP/i.test(body)
                && /请先登录|需要登录|登录后|付费|会员专享|金币不足|解锁/.test(body)) {
                throw {
                    message: "这一话需要登录/付费后阅读"
                        + (tip ? `（服务器提示：${tip}）` : "")
                        + "。在源设置填瓜子账号密码后会自动登录重试；"
                        + "已登录仍不行多半是账号没有该章权限",
                    fatal: true,
                    auth: true,
                }
            }
            if (/下载.*APP|APP下载|打开APP|客户端阅读/i.test(body)
                && !reader) {
                throw {
                    message: "瓜子漫画这一话只返回了下载 App 页、没有图片，"
                        + "可能是最新章被站点限制网页阅读，"
                        + "可稍后再试或换一话看",
                    fatal: true,
                }
            }
            return null
        }
        // 页面声明总页数但图片不全时按 _N 规律补齐
        const totalMatch = /本章共\s*(\d+)\s*张/.exec(body)
        const total = totalMatch ? Number(totalMatch[1]) : 0
        if (total > images.length && total <= 500) {
            const m = /^(.+?)_(\d+)\.(webp|jpg|jpeg|png|gif)$/i
                .exec(images[0])
            if (m) {
                for (let i = 1; i <= total; i++) {
                    push(`${m[1]}_${i}.${m[3]}`)
                }
            }
        }
        images.sort((a, b) => {
            const am = /_(\d+)\./.exec(a)
            const bm = /_(\d+)\./.exec(b)
            return am && bm ? Number(am[1]) - Number(bm[1]) : 0
        })
        return images
    }

    comic = {
        loadInfo: async (id) => {
            const key = this.idFromHref(id, "comic")
            if (!key) {
                throw "无法解析漫画编号，请从发现、搜索或分类页重新打开"
            }
            if (!this._infoCache) this._infoCache = new Map()
            let entry = this._infoCache.get(key)
            if (!entry || Date.now() - entry.at > 5 * 60 * 1000) {
                const promise = this.fetchPage("/comic.php?id=" + key,
                    (body, host) => this.parseInfo(body, host, key))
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
                            "瓜子漫画详情加载超时（60 秒）：多半是站点"
                            + "响应慢或当前 VPN 出口太慢。请等一会儿再"
                            + "重试，或换个地区节点、关 VPN 后再打开"),
                            60000)
                    }),
                ])
            } finally {
                clearTimeout(timer)
            }
        },

        loadEp: async (comicId, epId) => {
            const eid = this.idFromHref(epId, "chapter")
            if (!eid) {
                throw "无法解析章节编号，请从详情页重新打开这一话"
            }
            const load = () => this.fetchPage("/chapter.php?id=" + eid,
                (body, host) => this.parseChapter(body, host))
            let images
            try {
                images = await load()
            } catch (e) {
                // 需登录/付费：填了账号密码就登录（失效重登）
                // 后重试一次；游客无账号直接把中文报错抛回
                if (!e || !e.auth) throw e
                const { account, password } = this.savedCredentials()
                let loggedOut = false
                try { loggedOut = !!this.loadData("_logged_out") } catch (err) { /* 忽略 */ }
                if (!account || !password || loggedOut) throw e
                try {
                    this.deleteData("_guazi_logged_in")
                } catch (err) { /* 忽略 */ }
                await this.login(account, password)
                images = await load()
            }
            if (!images.length) {
                throw "这一话没有返回图片，可能是需要登录/付费、"
                    + "已下架或站点改版"
            }
            return { images: await this.rewriteImages(images, eid) }
        },

        onImageLoad: async (url, comicId, epId) => {
            const combos = this.imageCombos(epId)
            const index = Math.min(
                this.rememberedCombo, combos.length - 1)
            return {
                url: this.rewriteImageHost(url),
                headers: combos[index],
            }
        },

        onThumbnailLoad: async (url) => {
            let out = this.rewriteImageHost(url)
            try {
                const parts = this.splitImage(out)
                if (parts
                    && Guazimanhua.imageHosts.includes(parts.host)) {
                    const winner = await this.pickImageHost(out, "")
                    if (winner) {
                        out = "https://" + winner + parts.path
                    }
                }
            } catch (e) { /* 探测失败退回原地址 */ }
            const combos = this.imageCombos("")
            const index = Math.min(
                this.rememberedCombo, combos.length - 1)
            return { url: out, headers: combos[index] }
        },

        onClickTag: (namespace, tag) => {
            if (namespace === "标签") {
                const found = Guazimanhua.genreMap
                    .find((e) => e[0] === tag)
                if (found) {
                    return {
                        action: "category",
                        keyword: tag,
                        param: found[1],
                    }
                }
            }
            return { action: "search", keyword: tag, param: null }
        },

        idMatch: "^https?://(?:www\\.)?guazimanhua\\.com/comic\\.php\\?id=\\d+$",

        link: {
            domains: ["www.guazimanhua.com", "guazimanhua.com"],
            linkToId: (url) => {
                const id = this.idFromHref(url, "comic")
                return id || null
            },
        },
    }

    settings = {
        domain: {
            title: "主域名（失败自动切换）",
            type: "input",
            default: Guazimanhua.defaultHost,
            description: "默认 www.guazimanhua.com；失败时自动换 "
                + "guazimanhua.com，一般不用改。有镜像时填镜像域名，"
                + "优先竞速、失败自动回默认。",
        },
        customImageHost: {
            title: "镜像图床（选填）",
            type: "input",
            default: "",
            description: "默认图床 img.guazicdn.com 与 "
                + "cdn.guazicdn.com 自动竞速选快。有镜像图床时填域名，"
                + "优先竞速、失败自动回默认。",
        },
        account: {
            title: "账号（游客可读，需权限章节才需要）",
            type: "input",
            default: "",
        },
        password: {
            title: "密码（只发官方 HTTPS 登录接口）",
            type: "input",
            default: "",
        },
        loginButton: {
            title: "登录瓜子账号",
            type: "callback",
            buttonText: "登录",
            callback: async () => {
                await this.login()
                UI.showMessage("瓜子漫画登录成功")
            },
        },
        logoutButton: {
            title: "退出瓜子登录",
            type: "callback",
            buttonText: "退出",
            callback: () => {
                this.logout()
                UI.showMessage("已退出瓜子登录")
            },
        },
    }
}
