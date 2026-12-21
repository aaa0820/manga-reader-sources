/**
 * 如漫画源（漫读自维护源库）
 *
 * 接口参考：handahao 合集收录的如漫画源
 * rumanhua_fixed_v16.js v1.2.8（用户现装上游版）
 * 与 keiyoushi Mihon 扩展 zh/rumanhua（MMLook
 * 主题，baseUrl m.rumanhua2.com）核对的站点协议，
 * 2026-12-21 本机真实站点复测；本文件为重新实现
 * 的版本，未整段照抄。Venera 官方源库
 * venera-configs 无如漫画（2026-12-21 查）。
 * keiyoushi 另有 rumanhuaunoriginal 是借名站
 * （自有目录），与本站无关，未采用。
 *
 * 协议要点（实测）：
 * - 站点 www.rumanhua2.com，HTTPS 直连被掐
 *   （Mihon 亦绕 http 并放宽主机名校验），实际
 *   走 HTTP；www.rumanhua.com 跳回
 *   www.rumanhua2.com，同站作候选。m 子域是
 *   另一套移动模板，不用。首页精选漫画/今日
 *   推荐/最近更新；排行 /rank/{1..6}（精品/
 *   人气/推荐/黑马/最近更新/新漫画）、分类
 *   /sort/{1..16}，均为 likedata 卡、单页
 *   约 99 本无分页；搜索 POST /s（k=关键词，
 *   站点限 12 字）。
 * - 作品 id 为 7 位字母（如 OjQucQi），章节
 *   key 为 /{id}/{章节id}.html，与上游
 *   v1.2.8 一致。详情静态目录只有最新约
 *   28 话，全量靠 POST /morechapter
 *   （id={作品id}，code "200"）；站点目录
 *   倒序，本源检测到主序列倒序时按季/卷+
 *   话号升序重排、番外公告留尾（对齐上游
 *   v1.2.8 行为，章节 key 不变）。
 * - 正文图在章节页 eval 打包脚本里：解包取
 *   __c0rst96，base64 解码后按
 *   .readerContainer 的 data-id 选 XOR 密钥
 *   （10 把轮换），再 base64 解出图片 JSON。
 *   不执行网页脚本，只做字符串解包。正文图
 *   为签名 URL（p3/p6-zhuxiaobang-sign.
 *   shimolife.com，换 host 实测 403），不
 *   改写图床；封面 p6.ecombdimg.com 与
 *   p9.ecombdimg.com 同路径互通（p1/p3
 *   连接被掐实测）。
 * - 站点无登录/会员体系（无登录入口、详情
 *   与章节无付费提示，游客可读全部实测
 *   内容），本源不实现账号登录；若站点
 *   日后加付费墙，章节页出现需登录/付费
 *   提示时中文报错。
 *
 * 与上游源的主要差异：
 * - key 沿用上游的 "rumanhua_fixed_v15"：换源
 *   保留书架/进度/设置，不能与上游版同时装。
 *   上游设置 image_quality 同名兼容（只有
 *   「默认」一档，本源保留该设置项）。
 * - 发现页人气榜/最近更新/新漫画，不设
 *   「精选/推荐」分区（首页精选漫画/今日
 *   推荐与推荐榜不收）；分类含常用/题材，
 *   排行页精品/人气/黑马/最近更新/新漫画
 *   五榜。广告/外链卡过滤。
 * - 域名错峰竞速（选定域名→www.rumanhua2.com
 *   →www.rumanhua.com，失败同域名自动重试，
 *   站点首请求偶发慢/连接提前关闭实测），
 *   成功域名记住；默认可用不用手动切，可
 *   自填镜像。404 等业务拒绝不换域名、直接
 *   中文报错带服务器提示，不误报网络问题。
 * - 正文返回前用首图 256KB 大 Range 探测
 *   请求头组合验吞吐，403 自动换组合，胜出
 *   记住；封面 p6/p9 图床同时竞速选快并
 *   记住改写（旧书架封面也经注册改写）。
 * - 详情 5 分钟缓存 + 60 秒中文超时报错；
 *   morechapter 失败不静默返回半截目录。
 *
 * 未实现：账号登录（站点无登录体系）、收藏
 * 同步、评论（漫读宿主暂未使用）。
 */
class Rumanhua extends ComicSource {
    name = "如漫画"

    key = "rumanhua_fixed_v15"

    version = "1.0.0"

    minAppVersion = "1.6.0"

    url = "https://cdn.jsdelivr.net/gh/aaa0820/manga-reader-sources@main/rumanhua.js"

    description = "如漫画（漫读自维护版）"

    static defaultHost = "www.rumanhua2.com"
    static hosts = [
        "www.rumanhua2.com",
        "www.rumanhua.com",
    ]
    // 封面图床：p6/p9 同路径互通（实测），p1/p3 被掐
    static coverHosts = [
        "p6.ecombdimg.com",
        "p9.ecombdimg.com",
    ]
    static desktopUA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) "
        + "AppleWebKit/537.36 (KHTML, like Gecko) "
        + "Chrome/131.0.0.0 Safari/537.36"
    static mobileUA = "Mozilla/5.0 (Linux; Android 14; Pixel 7) "
        + "AppleWebKit/537.36 (KHTML, like Gecko) "
        + "Chrome/131.0.0.0 Mobile Safari/537.36"
    static probeBytes = 262144
    static probeMaxFullMs = 18000

    // 题材 sort id：对齐上游 v1.2.8 与 Mihon
    // MMLook CategoryFilter，2026-12-21 站点复核
    static categoryMap = [
        ["冒险", "sort/1"], ["热血", "sort/2"],
        ["都市", "sort/3"], ["玄幻", "sort/4"],
        ["悬疑", "sort/5"], ["耽美", "sort/6"],
        ["恋爱", "sort/7"], ["生活", "sort/8"],
        ["搞笑", "sort/9"], ["穿越", "sort/10"],
        ["修真", "sort/11"], ["后宫", "sort/12"],
        ["女主", "sort/13"], ["古风", "sort/14"],
        ["连载", "sort/15"], ["完结", "sort/16"],
    ]
    // 排行 rank id（3=推荐榜，按规范不收）
    static rankMap = [
        ["精品榜", "rank/1"], ["人气榜", "rank/2"],
        ["黑马榜", "rank/4"], ["最近更新", "rank/5"],
        ["新漫画", "rank/6"],
    ]
    // 正文图 XOR 密钥表（data-id 为下标，协议常量）
    static imageKeys = [
        "smkhy258", "smkd95fv", "md496952", "cdcsdwq",
        "vbfsa256", "cawf151c", "cd56cvda", "8kihnt9",
        "dso15tlo", "5ko6plhy",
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
        return Rumanhua.normalizeHost(this.loadSetting("domain"))
            || Rumanhua.defaultHost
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
            ...Rumanhua.hosts])]
    }

    rememberHost(host) {
        this._activeHost = host
        this._activeFor = this.selectedHost
        try {
            this.saveData("_last_good_host", host)
            this.saveData("_last_good_host_for", this.selectedHost)
        } catch (e) { /* 记不住不影响本次使用 */ }
    }

    pageHeaders(host, extra) {
        return {
            "User-Agent": Rumanhua.desktopUA,
            "Accept": "text/html,application/xhtml+xml,"
                + "application/xml;q=0.9,image/avif,image/webp,*/*;q=0.8",
            "Accept-Language": "zh-CN,zh;q=0.9,zh-TW;q=0.8",
            "Referer": "http://" + host + "/",
            ...(extra || {}),
        }
    }

    /* ---------- 页面请求：多域名错峰竞速 ---------- */

    // 从错误页提取服务器提示，没有则空
    serverTip(body) {
        const m = new RegExp("(当前内容不存在|内容不存在|漫画不存在|"
            + "章节不存在|页面不存在|不存在或已被删除|已下架|"
            + "需要登录|请先登录|登录后阅读|付费章节|会员专享|"
            + "金币不足|获取失败|参数错误)").exec(body || "")
        return m ? m[1] : ""
    }

    // parse(body, host) 返回结果；返回 null 表示该域名
    // 内容不可用（拦截页/结构不符）换下一个；抛
    // {message, fatal:true} 表示业务拒绝，不换域名。
    // 站点 HTTPS 直连被掐（Mihon 同绕 http），页面走 HTTP。
    async _pageAttempt(path, host, timeoutMs, parse, opts) {
        let res
        let timer
        const method = (opts && opts.method) || "GET"
        try {
            const request = method === "POST"
                ? Network.post("http://" + host + path,
                    this.pageHeaders(host, opts && opts.headers),
                    (opts && opts.body) || "")
                : Network.get("http://" + host + path,
                    this.pageHeaders(host, opts && opts.headers))
            res = await Promise.race([
                request,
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
                message: `如漫画返回 HTTP ${res.status}`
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

    async fetchPage(path, parse, opts) {
        const o = opts || {}
        // 站点首请求偶发慢/连接提前关闭（实测）：候选
        // 域名竞速外再给默认域名留两次重试名额，错峰发出
        const queue = [...this.candidateHosts(),
            Rumanhua.defaultHost, Rumanhua.defaultHost]
        const deadline = Date.now() + (o.deadlineMs || 25000)
        const staggerMs = o.staggerMs || 2500
        const singleMs = o.timeoutMs || 12000
        let lastError = null
        let fatalError = null
        const attempt = async (host) => {
            const remain = deadline - Date.now()
            if (remain <= 0) throw { message: "请求超时", fatal: false }
            const data = await this._pageAttempt(
                path, host, Math.min(singleMs, remain), parse, o)
            this.rememberHost(host)
            return data
        }
        const pending = new Map()
        let started = 0
        let seq = 0
        const startNext = () => {
            if (started >= queue.length) return false
            const host = queue[started++]
            const id = seq++
            const p = attempt(host).then(
                (data) => ({ ok: true, data }),
                (e) => ({ ok: false, error: e }))
            pending.set(id, { host, p })
            return true
        }
        startNext()
        while (pending.size) {
            const racers = [...pending.entries()].map(([id, e]) =>
                e.p.then((r) => ({ id, host: e.host, ...r })))
            if (started < queue.length) {
                racers.push(new Promise((resolve) =>
                    setTimeout(() => resolve({ stagger: true }), staggerMs)))
            }
            const remain = deadline - Date.now()
            if (remain <= 0) break
            racers.push(new Promise((resolve) =>
                setTimeout(() => resolve({ timeout: true }), remain)))
            const r = await Promise.race(racers)
            if (r.timeout) break
            if (r.stagger) { startNext(); continue }
            pending.delete(r.id)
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
        throw `如漫画加载失败${detail}：已自动尝试 `
            + `${Math.max(started, 1)} 次仍失败，`
            + "可能是当前网络地区被限制或站点临时故障，"
            + "可关 VPN/换地区节点后重试"
    }

    /* ---------- 工具 ---------- */

    trim(v) { return String(v == null ? "" : v).trim() }

    cleanText(v) { return this.trim(v).replace(/\s+/g, " ") }

    // 作品 id 为 7 位字母（上游同格式）；兼容完整链接
    comicIdFromHref(href) {
        const s = String(href || "")
        const m = /^https?:\/\/[^/]+\/([A-Za-z]{7})(?:\/|$)/.exec(s)
            || /^\/([A-Za-z]{7})(?:\/|$)/.exec(s)
            || /^([A-Za-z]{7})$/.exec(this.trim(s))
        return m ? m[1] : ""
    }

    absoluteUrl(url, host) {
        const u = this.trim(url).replace(/&amp;/g, "&")
        if (!u || u.startsWith("data:")) return ""
        if (/^https?:\/\//i.test(u)) return u
        if (u.startsWith("//")) return "https:" + u
        if (u.startsWith("/")) return "http://" + host + u
        return "http://" + host + "/" + u
    }

    // 广告/外链卡过滤：只认真封面图（占位图/图标不算）
    isRealCover(url) {
        const u = String(url || "")
        if (!/^https?:\/\//i.test(u)) return false
        if (/loading|placeholder|favicon|logo|icon|load\.gif/i.test(u)) {
            return false
        }
        return /\.(?:webp|jpg|jpeg|png)(?:\?|~|$)/i.test(u)
    }

    coverFromImg(img, host) {
        if (!img) return ""
        for (const name of ["data-src", "data-original", "src"]) {
            const url = this.absoluteUrl(img.attributes[name], host)
            if (this.isRealCover(url)) return url
        }
        return ""
    }

    /* ---------- 列表解析 ---------- */

    // rank/sort 页 .likedata 卡
    parseLikeCard(el, host) {
        const link = el.querySelector(".likeimg a")
            || el.querySelector("a")
        const id = link ? this.comicIdFromHref(link.attributes.href) : ""
        if (!id) return null
        const titleEl = el.querySelector(".le-t")
        const img = el.querySelector("img")
        const title = titleEl ? this.cleanText(titleEl.text)
            : this.cleanText(img && img.attributes.title)
        if (!title) return null
        let subTitle = ""
        for (const p of el.querySelectorAll(".likeinfo p")) {
            const text = this.cleanText(p.text)
            if (/^最新[：:]/.test(text)) {
                subTitle = text.replace(/^最新[：:]\s*/, "")
            } else if (/^作者[：:]/.test(text) && !subTitle) {
                subTitle = text.replace(/^作者[：:]\s*/, "")
            }
        }
        return new Comic({
            id,
            title,
            cover: this.rewriteCoverHost(this.coverFromImg(img, host)),
            subTitle,
        })
    }

    // 首页/搜索 .col-auto 卡
    parseColCard(el, host) {
        const link = el.querySelector("a")
        const id = link ? this.comicIdFromHref(link.attributes.href) : ""
        if (!id) return null
        const titleEl = el.querySelector(".e-title")
        const img = el.querySelector("img")
        const title = titleEl ? this.cleanText(titleEl.text)
            : this.cleanText(img && img.attributes.title)
        if (!title) return null
        const tip = el.querySelector(".tip")
        return new Comic({
            id,
            title,
            cover: this.rewriteCoverHost(this.coverFromImg(img, host)),
            subTitle: tip ? this.cleanText(tip.text) : "",
        })
    }

    parseCards(root, host) {
        const comics = []
        const seen = new Set()
        const push = (comic) => {
            if (comic && !seen.has(comic.id)) {
                seen.add(comic.id)
                comics.push(comic)
            }
        }
        for (const el of root.querySelectorAll(".likedata")) {
            push(this.parseLikeCard(el, host))
        }
        if (!comics.length) {
            for (const el of root.querySelectorAll(".col-auto")) {
                push(this.parseColCard(el, host))
            }
        }
        return comics
    }

    // rank/sort 单页约 99 本、无分页（实测 page 参数无效）
    async loadList(path, opts) {
        return this.fetchPage(path, (body, host) => {
            const doc = new HtmlDocument(body)
            const comics = this.parseCards(doc, host)
            if (!comics.length) {
                // 空结果文案数字被 <font> 包着，先剥标签再判
                if (/相关\s*0\s*条结果|未找到|暂无|没有找到/
                    .test(body.replace(/<[^>]+>/g, ""))) {
                    return { comics: [], maxPage: 1 }
                }
                return null
            }
            return { comics, maxPage: 1 }
        }, opts)
    }

    /* ---------- 发现页（无精选/推荐分区） ---------- */

    explore = [
        {
            title: "如漫画",
            type: "singlePageWithMultiPart",
            load: async () => {
                // 首页精选漫画/今日推荐为推荐分区，不解析；
                // 走排行页人气/最近更新/新漫画
                const sections = [
                    ["人气榜", "/rank/2"],
                    ["最近更新", "/rank/5"],
                    ["新漫画", "/rank/6"],
                ]
                const results = await Promise.all(sections.map(
                    async ([title, path]) => {
                        try {
                            const r = await this.loadList(path)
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
                        || "如漫画首页没有返回任何内容，可关 VPN/换节点重试"
                }
                return out
            },
        },
    ]

    /* ---------- 分类与排行 ---------- */

    category = {
        title: "如漫画",
        enableRankingPage: true,
        parts: [
            {
                name: "常用",
                type: "fixed",
                categories: ["人气榜", "最近更新", "新漫画",
                    "精品榜", "黑马榜", "排行榜"],
                categoryParams: ["rank/2", "rank/5", "rank/6",
                    "rank/1", "rank/4", "ranking"],
                itemType: "category",
            },
            {
                name: "题材",
                type: "fixed",
                categories: Rumanhua.categoryMap.map((e) => e[0]),
                categoryParams: Rumanhua.categoryMap.map((e) => e[1]),
                itemType: "category",
            },
        ],
    }

    categoryComics = {
        load: async (category, param, options, page) => {
            const s = this.trim(param)
            if (s === "ranking" || category === "排行榜") {
                return this.loadList("/rank/2")
            }
            if (/^(?:rank|sort)\/\d+$/.test(s)) {
                return this.loadList("/" + s)
            }
            const maps = [Rumanhua.categoryMap, Rumanhua.rankMap]
            for (const map of maps) {
                const found = map.find((e) => e[0] === category)
                if (found) return this.loadList("/" + found[1])
            }
            throw "无法识别的分类，请从分类页重新进入"
        },
        ranking: {
            options: Rumanhua.rankMap.map((e) => `${e[1]}-${e[0]}`),
            load: async (option, page) => {
                const key = Rumanhua.rankMap.some((e) => e[1] === option)
                    ? option : "rank/2"
                return this.loadList("/" + key)
            },
        },
    }

    /* ---------- 搜索 ---------- */

    search = {
        load: async (keyword, options, page) => {
            // 站点搜索框限 12 字（Mihon 同截断）
            const kw = this.trim(keyword).slice(0, 12)
            if (!kw) throw "请输入搜索关键词"
            return this.loadList("/s", {
                method: "POST",
                headers: {
                    "Content-Type": "application/x-www-form-urlencoded",
                },
                body: "k=" + encodeURIComponent(kw),
            })
        },
    }

    /* ---------- 图片探测与请求头组合 ---------- */

    // 封面 URL -> {host, path}；带签名参数的不改写
    splitCover(url) {
        if (/[?#]/.test(String(url || ""))) return null
        const m = /^https:\/\/([^/]+)(\/.*)$/i.exec(String(url || ""))
        if (!m) return null
        return { host: m[1].toLowerCase(), path: m[2] }
    }

    get customImageHost() {
        return Rumanhua.normalizeHost(
            this.loadSetting("customImageHost"))
    }

    candidateCoverHosts(originalHost) {
        return [...new Set([
            this.customImageHost,
            ...Rumanhua.coverHosts,
            originalHost,
        ].filter(Boolean))]
    }

    rememberedCoverHost() {
        if (this._goodCoverHost
            && this._goodCoverFor === this.customImageHost) {
            return this._goodCoverHost
        }
        try {
            const last = this.loadData("_last_good_cover_host")
            const lastFor = this.loadData("_last_good_cover_host_for")
            if (typeof last === "string" && last.includes(".")
                && lastFor === this.customImageHost) {
                return last
            }
        } catch (e) { /* 读不到就重新探测 */ }
        return ""
    }

    rememberCoverHost(host) {
        this._goodCoverHost = host
        this._goodCoverFor = this.customImageHost
        this._goodCoverAt = Date.now()
        try {
            this.saveData("_last_good_cover_host", host)
            this.saveData("_last_good_cover_host_for",
                this.customImageHost)
        } catch (e) { /* 记不住不影响本次使用 */ }
    }

    rewriteCoverHost(url) {
        const host = this.rememberedCoverHost()
        if (!host) return url
        const parts = this.splitCover(url)
        if (!parts || !Rumanhua.coverHosts.includes(parts.host)) {
            return url
        }
        return "https://" + host + parts.path
    }

    // epId 形如 /OjQucQi/vsUsUaF.html（上游章节 key）
    imageCombos(epId) {
        const path = /^\/[A-Za-z]{7}\/[\w-]+\.html$/
            .test(this.trim(epId))
            ? this.trim(epId) : "/"
        const referer = "http://" + this.activeHost + path
        return [
            {
                "User-Agent": Rumanhua.desktopUA,
                "Accept": "image/avif,image/webp,image/*,*/*;q=0.8",
                "Accept-Language": "zh-CN,zh;q=0.9",
                "Referer": referer,
            },
            {
                "User-Agent": Rumanhua.desktopUA,
                "Accept": "image/avif,image/webp,image/*,*/*;q=0.8",
                "Accept-Language": "zh-TW,zh;q=0.9,zh-CN;q=0.8",
                "Referer": "http://www.rumanhua2.com/",
            },
            {
                "User-Agent": Rumanhua.mobileUA,
                "Accept": "image/avif,image/webp,image/*,*/*;q=0.8",
                "Accept-Language": "zh-CN,zh;q=0.9",
                "Referer": referer,
            },
            {
                "User-Agent": Rumanhua.desktopUA,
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

    // 单图探测：首图大 Range（前 256KB）模拟整图下载，
    // 按吞吐估算整图耗时，太慢判不可用（小请求能过不
    // 代表整图能下）
    async _probeImage(url, headers, timeoutMs) {
        let res
        let timer
        const startedAt = Date.now()
        try {
            res = await Promise.race([
                Network.get(url, {
                    ...headers,
                    "Range": `bytes=0-${Rumanhua.probeBytes - 1}`,
                }),
                new Promise((_, reject) => {
                    timer = setTimeout(() => reject(new Error(
                        `下载校验量超时（${Math.round(timeoutMs / 1000)} 秒未下完 `
                        + `${Math.round(Rumanhua.probeBytes / 1024)}KB）`)),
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
            if (estFullMs > Rumanhua.probeMaxFullMs) {
                throw `下载太慢（${Math.round(received / 1024)}KB 用了 `
                    + `${(elapsed / 1000).toFixed(1)} 秒，整图预计 `
                    + `${Math.round(estFullMs / 1000)} 秒）`
            }
        } else if (!total && received > 0
            && received < Rumanhua.probeBytes
            && received / elapsed < 16) {
            throw `下载太慢（吞吐约 ${Math.round(received / elapsed)}KB/s）`
        }
    }

    comboOrder() {
        return [this.rememberedCombo, 0, 1, 2, 3]
            .filter((v, i, a) => a.indexOf(v) === i)
    }

    // 正文图为签名 URL、换图床 403（实测），只竞速
    // 请求头组合：首图大 Range 探测，403/失败换下一套，
    // 胜出组合记住
    async probeChapterImages(images, epId) {
        const first = images.find((u) => /^https?:\/\//i.test(u))
        if (!first) return
        const combos = this.imageCombos(epId)
        const errors = []
        for (const comboIndex of this.comboOrder()) {
            try {
                await this._probeImage(
                    first, combos[comboIndex], 8000)
                this.rememberCombo(comboIndex)
                return
            } catch (e) {
                errors.push(`组合${comboIndex + 1} ${String(e)}`)
            }
        }
        throw "如漫画图片加载失败：已自动尝试 "
            + `${combos.length} 套请求头组合均不可用`
            + (errors.length ? `（${errors.join("；")}）` : "")
            + "。多半是当前 VPN 出口拦截或拖慢了图床，"
            + "可换地区节点或关 VPN 后重试"
    }

    // 封面图床同时竞速谁先下完校验量谁胜；整组失败
    // 换下一套请求头组合再竞速，胜出图床+组合记住
    async pickCoverHost(coverUrl) {
        const parts = this.splitCover(coverUrl)
        if (!parts) return ""
        const remembered = this.rememberedCoverHost()
        if (remembered && this._goodCoverHost === remembered
            && Date.now() - (this._goodCoverAt || 0) < 10 * 60 * 1000) {
            return remembered
        }
        const hosts = this.candidateCoverHosts(parts.host)
        const combos = this.imageCombos("")
        const errors = []
        for (const comboIndex of this.comboOrder()) {
            const deadline = Date.now() + 10000
            const pending = new Map()
            for (const host of hosts) {
                const remain = deadline - Date.now()
                const p = this._probeImage(
                    "https://" + host + parts.path,
                    combos[comboIndex],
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
                    this.rememberCoverHost(r.host)
                    this.rememberCombo(comboIndex)
                    return r.host
                }
                errors.push(
                    `${r.host} 组合${comboIndex + 1} ${r.error}`)
            }
        }
        throw "如漫画封面加载失败：已自动尝试 "
            + `${hosts.length} 个图床 × ${combos.length} 套请求头组合均不可用`
            + (errors.length ? `（${errors.slice(0, 6).join("；")}）` : "")
            + "。多半是当前 VPN 出口拦截或拖慢了图床，"
            + "可换地区节点或关 VPN 后重试"
    }

    /* ---------- 详情与章节 ---------- */

    // 章节标题解析（季/卷号 + 话号）；本站写法混乱：
    // 第131回 / 386回 / 130 下 / 番外02 等（上游实测）
    parseChapterKey(title) {
        const text = String(title == null ? "" : title)
        const chapter = /(?:第\s*)?(\d+(?:\.\d+)?)\s*(?:话|話|回|集|章|節|节)/
            .exec(text)
        const volume = /第\s*(\d+(?:\.\d+)?)\s*(?:季|卷|冊|册)/
            .exec(text)
        if (chapter) {
            return {
                series: "chapter",
                volume: volume ? parseFloat(volume[1]) : 0,
                number: parseFloat(chapter[1]),
            }
        }
        // 纯数字开头（数字后须空格/括号/结尾，避免把
        // 「3月15日延更公告」当章节）
        const bare = /^\s*(\d+(?:\.\d+)?)(?=[\s（(]|$)/.exec(text)
        if (bare) {
            return { series: "chapter", volume: 0,
                number: parseFloat(bare[1]) }
        }
        if (volume) {
            return { series: "volume", volume: 0,
                number: parseFloat(volume[1]) }
        }
        return null
    }

    // 站点目录倒序（最新在前）：检测到主序列确实倒序
    // 才重排升序，番外/公告保持原相对顺序接尾；
    // 正序原样返回（对齐上游 v1.2.8，章节 key 不变）
    normalizeChapterOrder(chapters) {
        const items = [...chapters.entries()].map(
            ([href, title], position) => ({
                href, title, position,
                key: this.parseChapterKey(title),
            }))
        const groups = {}
        for (const item of items) {
            if (!item.key) continue
            if (!groups[item.key.series]) groups[item.key.series] = []
            groups[item.key.series].push(item)
        }
        let mainSeries = null
        for (const name of Object.keys(groups)) {
            if (!mainSeries
                || groups[name].length > groups[mainSeries].length) {
                mainSeries = name
            }
        }
        if (!mainSeries || groups[mainSeries].length < 3) {
            return chapters
        }
        const main = groups[mainSeries]
        const first = main[0].key
        const last = main[main.length - 1].key
        const descending = first.volume > last.volume
            || (first.volume === last.volume
                && first.number > last.number)
        if (!descending) return chapters
        const sorted = main.slice().sort((a, b) =>
            a.key.volume - b.key.volume
            || a.key.number - b.key.number
            || a.position - b.position)
        const ordered = new Map()
        for (const item of sorted) ordered.set(item.href, item.title)
        for (const item of items) {
            if (item.key && item.key.series === mainSeries) continue
            ordered.set(item.href, item.title)
        }
        return ordered
    }

    parseInfo(body, host, id) {
        const doc = new HtmlDocument(body)
        const info = doc.querySelector(".comicInfo")
        const titleEl = doc.querySelector(".detinfo h1")
            || doc.querySelector("h1")
        const title = titleEl ? this.cleanText(titleEl.text) : ""
        if (!title || !info) {
            const tip = this.serverTip(body)
            if (tip) {
                throw {
                    message: `如漫画详情加载失败（服务器提示：${tip}），`
                        + "可能已下架或链接失效",
                    fatal: true,
                }
            }
            return null
        }
        let cover = this.coverFromImg(info.querySelector("img"), host)
        if (!cover) {
            const og = doc.querySelector('meta[property="og:image"]')
            const url = og
                ? this.absoluteUrl(og.attributes.content, host) : ""
            if (this.isRealCover(url)) cover = url
        }
        let author = ""
        let updateTime = ""
        let status = ""
        const tags = []
        const det = doc.querySelector(".detinfo") || info
        for (const span of det.querySelectorAll("span")) {
            const text = this.cleanText(span.text)
            const m = /^(作\s*者|更新时间|标\s*签|状\s*态)[：:]\s*(.*)$/
                .exec(text)
            if (!m) continue
            const value = m[2].trim()
            if (m[1].startsWith("作")) author = value
            else if (m[1].startsWith("更新")) updateTime = value
            else if (m[1].startsWith("状")) status = value
            else {
                for (const t of value.split(/\s+/)) {
                    if (t && !tags.includes(t)) tags.push(t)
                }
            }
        }
        const descEl = det.querySelector(".content")
        const description = descEl ? this.cleanText(descEl.text) : ""
        // 静态目录最新约 28 话，<a> 包 <li>，章节 key
        // 为 /{id}/{章节id}.html（上游同格式）
        const chapters = new Map()
        const chapterEls = doc.querySelectorAll(".chapterlistload ul a")
        const els = chapterEls.length ? chapterEls
            : doc.querySelectorAll(".chapterlistload a")
        for (const el of els) {
            const href = this.trim(el.attributes.href)
            const name = this.cleanText(el.text)
            if (new RegExp(`^/${id}/[\\w-]+\\.html$`).test(href)
                && name && !chapters.has(href)) {
                chapters.set(href, name)
            }
        }
        const hasMore = !!doc.querySelector(".chaplist-more")
        return {
            title, cover, author, updateTime, status, tags,
            description, chapters, hasMore,
        }
    }

    async loadInfoFull(id) {
        const head = await this.fetchPage(
            "/" + id + "/",
            (body, host) => this.parseInfo(body, host, id))
        const chapters = head.chapters
        if (head.hasMore) {
            // 全量历史目录；失败不静默返回半截目录
            const more = await this.fetchPage("/morechapter",
                (body) => {
                    let data
                    try { data = JSON.parse(body) } catch (e) {
                        return null
                    }
                    if (!data || String(data.code) !== "200"
                        || !Array.isArray(data.data)) {
                        const tip = data
                            && this.cleanText(data.msg || data.message)
                        throw {
                            message: "如漫画完整目录加载失败"
                                + (tip ? `（服务器提示：${tip}）` : "")
                                + "，请稍后重试",
                            fatal: true,
                        }
                    }
                    const list = data.data
                        .filter((item) => item
                            && /^[\w-]+$/.test(String(item.chapterid))
                            && this.cleanText(item.chaptername))
                        .map((item) => [
                            `/${id}/${item.chapterid}.html`,
                            this.cleanText(item.chaptername),
                        ])
                    if (!list.length) return null
                    return list
                }, {
                    method: "POST",
                    body: "id=" + encodeURIComponent(id),
                    headers: {
                        "Content-Type":
                            "application/x-www-form-urlencoded",
                        "X-Requested-With": "XMLHttpRequest",
                        "Referer": "http://" + this.activeHost
                            + "/" + id + "/",
                    },
                })
            for (const [href, name] of more) {
                if (!chapters.has(href)) chapters.set(href, name)
            }
        }
        if (!chapters.size) {
            throw "如漫画详情没有返回章节，"
                + "可能已下架、版权清理或站点改版"
        }
        const tagGroups = {}
        if (head.author) tagGroups["作者"] = [head.author]
        if (head.status) tagGroups["状态"] = [head.status]
        if (head.tags.length) tagGroups["标签"] = head.tags
        const cover = this.rewriteCoverHost(head.cover)
        return new ComicDetails({
            title: head.title,
            subTitle: head.author,
            cover,
            description: head.description,
            tags: tagGroups,
            updateTime: head.updateTime,
            chapters: this.normalizeChapterOrder(chapters),
            thumbnails: cover ? [cover] : [],
            url: "http://" + this.activeHost + "/" + id + "/",
        })
    }

    /* ---------- 正文图解密 ---------- */

    // eval 打包脚本字符串解包（不执行网页脚本）
    unpackPacked(packed) {
        const m = /\}\('([\s\S]+?)',\s*(\d+),\s*(\d+),\s*'([\s\S]+?)'\.split\('\|'\)/
            .exec(packed)
        if (!m) return ""
        let payload = m[1]
        const radix = parseInt(m[2], 10)
        let count = parseInt(m[3], 10)
        const words = m[4].split("|")
        const dict = {}
        const encode = (n) => (n < radix ? ""
            : encode(parseInt(n / radix, 10)))
            + ((n %= radix) > 35
                ? String.fromCharCode(n + 29) : n.toString(36))
        while (count--) {
            const key = encode(count)
            dict[key] = words[count] || key
        }
        payload = payload.replace(/\\'/g, "'").replace(/\\\\/g, "\\")
        return payload.replace(/\b\w+\b/g, (w) => dict[w] || w)
    }

    base64ToBytes(text) {
        const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ"
            + "abcdefghijklmnopqrstuvwxyz0123456789+/"
        const clean = String(text || "").replace(/[^A-Za-z0-9+/=]/g, "")
        const bytes = []
        for (let i = 0; i < clean.length; i += 4) {
            const a = alphabet.indexOf(clean[i])
            const b = alphabet.indexOf(clean[i + 1])
            const c = clean[i + 2] === "="
                ? -1 : alphabet.indexOf(clean[i + 2])
            const d = clean[i + 3] === "="
                ? -1 : alphabet.indexOf(clean[i + 3])
            if (a < 0 || b < 0) break
            bytes.push(((a << 2) | (b >> 4)) & 0xff)
            if (c >= 0) {
                bytes.push((((b & 0xf) << 4) | (c >> 2)) & 0xff)
                if (d >= 0) {
                    bytes.push((((c & 0x3) << 6) | d) & 0xff)
                }
            }
        }
        return bytes
    }

    utf8Decode(bytes) {
        let out = ""
        let i = 0
        while (i < bytes.length) {
            const b = bytes[i]
            if (b < 0x80) {
                out += String.fromCharCode(b)
                i++
            } else if (b >= 0xc2 && b < 0xe0 && i + 1 < bytes.length) {
                out += String.fromCharCode(
                    ((b & 0x1f) << 6) | (bytes[i + 1] & 0x3f))
                i += 2
            } else if (b >= 0xe0 && b < 0xf0 && i + 2 < bytes.length) {
                out += String.fromCharCode(
                    ((b & 0x0f) << 12)
                    | ((bytes[i + 1] & 0x3f) << 6)
                    | (bytes[i + 2] & 0x3f))
                i += 3
            } else if (b >= 0xf0 && i + 3 < bytes.length) {
                const cp = ((b & 0x07) << 18)
                    | ((bytes[i + 1] & 0x3f) << 12)
                    | ((bytes[i + 2] & 0x3f) << 6)
                    | (bytes[i + 3] & 0x3f)
                out += String.fromCodePoint(cp)
                i += 4
            } else {
                out += "�"
                i++
            }
        }
        return out
    }

    // __c0rst96：base64 -> XOR 密钥 -> base64 -> 图片 JSON
    decodeChapterImages(encoded, keyIndex) {
        const data = this.base64ToBytes(encoded)
        if (!data.length) return null
        const order = []
        if (Number.isInteger(keyIndex)
            && keyIndex >= 0 && keyIndex < Rumanhua.imageKeys.length) {
            order.push(keyIndex)
        }
        for (let i = 0; i < Rumanhua.imageKeys.length; i++) {
            if (!order.includes(i)) order.push(i)
        }
        for (const idx of order) {
            const key = Rumanhua.imageKeys[idx]
            let xored = ""
            for (let i = 0; i < data.length; i++) {
                xored += String.fromCharCode(
                    data[i] ^ key.charCodeAt(i % key.length))
            }
            try {
                const json = this.utf8Decode(
                    this.base64ToBytes(xored))
                const images = JSON.parse(json)
                if (Array.isArray(images) && images.length
                    && images.every((u) =>
                        typeof u === "string"
                        && /^https?:\/\//i.test(u))) {
                    return [...new Set(images)]
                }
            } catch (e) { /* 换下一把密钥 */ }
        }
        return null
    }

    parseChapter(body, host) {
        let encoded = ""
        const packedList = body.match(
            /eval\(function\(p,a,c,k,e,d\)[\s\S]+?\}\(([\s\S]+?)\)\)/g)
        if (packedList) {
            for (const packed of packedList) {
                const unpacked = this.unpackPacked(packed)
                const m = /__c0rst96\s*=\s*\\?["']([^"']+)\\?["']/
                    .exec(unpacked)
                if (m && m[1].length > 500) {
                    encoded = m[1].replace(/\\/g, "")
                    break
                }
            }
        }
        if (!encoded) {
            const m = /__c0rst96\s*=\s*["']([^"']+)["']/.exec(body)
            if (m && m[1].length > 500) encoded = m[1]
        }
        if (encoded) {
            const idMatch = /data-id\s*=\s*["'](\d+)["']/.exec(body)
            const images = this.decodeChapterImages(
                encoded, idMatch ? parseInt(idMatch[1], 10) : -1)
            if (images && images.length) return images
        }
        const doc = new HtmlDocument(body)
        const images = []
        for (const img of doc.querySelectorAll(".chapter-img-box img")) {
            const url = this.coverFromImg(img, host)
            if (url && !images.includes(url)) images.push(url)
        }
        if (images.length) return images
        const tip = this.serverTip(body)
        if (/请先登录|需要登录|登录后|付费|会员专享|金币不足|解锁/
            .test(body)) {
            throw {
                message: "这一话需要登录/付费后阅读"
                    + (tip ? `（服务器提示：${tip}）` : "")
                    + "。如漫画站点目前无登录体系，"
                    + "本源无法解锁该章，请去官网确认",
                fatal: true,
                auth: true,
            }
        }
        return null
    }

    // 章节 key 归一化：兼容完整链接、裸文件名（上游同）
    normalizeEpPath(comicId, epId) {
        let raw = this.trim(epId).replace(/&amp;/g, "&")
        const absolute = /^https?:\/\/[^/]+(\/.*)$/i.exec(raw)
        if (absolute) raw = absolute[1]
        try { raw = decodeURIComponent(raw) } catch (e) { /* 保留原样 */ }
        raw = raw.split("#")[0].split("?")[0]
        if (/^\/?[A-Za-z]{7}\/[\w-]+\.html$/.test(raw)) {
            return raw.startsWith("/") ? raw : "/" + raw
        }
        const id = this.comicIdFromHref(comicId)
        const file = /([\w-]+\.html)$/.exec(raw)
        if (id && file) return `/${id}/${file[1]}`
        return ""
    }

    comic = {
        loadInfo: async (id) => {
            const key = this.comicIdFromHref(id)
            if (!key) {
                throw "无法解析漫画编号，请从发现、搜索或分类页重新打开"
            }
            if (!this._infoCache) this._infoCache = new Map()
            let entry = this._infoCache.get(key)
            if (!entry || Date.now() - entry.at > 5 * 60 * 1000) {
                const promise = this.loadInfoFull(key)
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
                            "如漫画详情加载超时（60 秒）：多半是站点"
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
            const path = this.normalizeEpPath(comicId, epId)
            if (!path) {
                throw "无法解析章节编号，请从详情页重新打开这一话"
            }
            const images = await this.fetchPage(
                path, (body, host) => this.parseChapter(body, host))
            if (!images.length) {
                throw "这一话没有返回图片，可能是已下架或站点改版"
            }
            await this.probeChapterImages(images, path)
            return { images }
        },

        onImageLoad: async (url, comicId, epId) => {
            const path = this.normalizeEpPath(comicId, epId)
            const combos = this.imageCombos(path)
            const index = Math.min(
                this.rememberedCombo, combos.length - 1)
            // 正文图为签名 URL，不改写图床
            return { url, headers: combos[index] }
        },

        onThumbnailLoad: async (url) => {
            let out = this.rewriteCoverHost(url)
            try {
                const parts = this.splitCover(out)
                if (parts
                    && Rumanhua.coverHosts.includes(parts.host)) {
                    const winner = await this.pickCoverHost(out)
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
                const found = Rumanhua.categoryMap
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

        idMatch: "^https?://(?:www\\.|m\\.)?rumanhua2?\\.com"
            + "/[A-Za-z]{7}(?:/[\\w-]+\\.html)?/?$",

        link: {
            domains: ["www.rumanhua2.com", "rumanhua2.com",
                "m.rumanhua2.com", "www.rumanhua.com",
                "rumanhua.com"],
            linkToId: (url) => {
                const id = this.comicIdFromHref(url)
                return id || null
            },
        },
    }

    settings = {
        // 上游 v1.2.8 同名设置（只有「默认」一档）
        image_quality: {
            title: "图片质量",
            type: "select",
            options: [
                { value: "default", text: "默认" },
            ],
            default: "default",
        },
        domain: {
            title: "主域名（失败自动切换）",
            type: "input",
            default: Rumanhua.defaultHost,
            description: "默认 www.rumanhua2.com（站点走 HTTP，"
                + "HTTPS 直连被掐），失败时自动换 "
                + "www.rumanhua.com，一般不用改。有镜像时填"
                + "镜像域名，优先竞速、失败自动回默认。",
        },
        customImageHost: {
            title: "镜像封面图床（选填）",
            type: "input",
            default: "",
            description: "默认封面图床 p6.ecombdimg.com 与 "
                + "p9.ecombdimg.com 自动竞速选快；正文图为"
                + "签名地址不改写。有镜像图床时填域名，"
                + "优先竞速、失败自动回默认。",
        },
    }
}
