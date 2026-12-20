/**
 * 绅士漫画源（漫读自维护源库）
 *
 * 接口参考：Mihon 绅士漫画扩展（keiyoushi/extensions-source 的
 * WNACG.kt / Filters.kt / Preferences.kt）与 Venera 官方源库
 * wnacg.js v1.0.6，核对了镜像列表、热门/最近更新/排行/分类/
 * 搜索路径、详情与章节选择器、阅读页图片正则；本文件为重新
 * 实现的版本，未整段照抄。
 *
 * 与官方 Venera 源的主要差异：
 * - key 沿用官方源的 "wnacg"：从官方源换到本源时，书架里已有
 *   的书、阅读进度和源设置按 key 匹配，不会丢；代价是两个源
 *   不能同时装（后装的会作为更新替换先装的）。
 * - 镜像站点改为 Mihon 截图同款 6 个镜像下拉，默认
 *   www.wnacghub.shop。当前镜像连接失败/超时/403/429/5xx/
 *   返回拦截页时自动换镜像重试（错峰竞速，先拿到有效页面者
 *   胜），成功镜像记下来后续请求直接用。宿主源设置下拉真机
 *   点了没反应（宿主 bug），所以默认必须能用、自动切换必须
 *   可靠，用户不用手动切。旧官方源的 domain0 自定义域名设置
 *   若填过非默认域名也会被认。
 * - 标题屏蔽关键词（对齐 Mihon）：英文逗号或换行分隔、忽略
 *   大小写，始终作用于热门和最近更新；搜索/分类结果是否
 *   屏蔽由开关控制（默认开）。整页被屏蔽时自动向后扫描
 *   若干页找未被屏蔽的内容（页数可设置，默认 5）。
 * - 发现页：热门（本周收藏排行）+ 站点首页分区（最近更新/
 *   同人誌/單行本/雜誌短篇/Cosplay寫真），不设推荐分区。
 * - 桌面 Chrome UA：移动 UA 返回移动版页面、桌面选择器匹配
 *   不到（Mihon 扩展与历史实测一致）。封面/正文图带 Referer
 *   与桌面 UA 防盗链头（本机实测不带也能加载，带上更稳）。
 * - 游客限制：部分分类（如韩漫）与个别本子游客访问返回
 *   404，站点要求登录；本源不实现登录，遇到时给中文说明，
 *   不静默空白。分类列表按 Mihon 游客可见范围，不含韩漫。
 * - 单话本子详情不返回章节（宿主显示「全一话」），合集返回
 *   章节列表（多页目录顺序拉全）。阅读页图片按站点 imglist
 *   顺序返回，不重排。
 *
 * 未实现：账号登录、收藏同步、评论（漫读宿主暂未使用这些
 * 接口）。
 */
class Wnacg extends ComicSource {
    name = "绅士漫画"

    key = "wnacg"

    version = "1.0.0"

    minAppVersion = "1.6.0"

    // 源更新地址
    url = "https://cdn.jsdelivr.net/gh/aaa0820/manga-reader-sources@main/wnacg.js"

    description = "绅士漫画（漫读自维护版）"

    // 成人源标记：宿主 NSFW 安全模式据此模糊或隐藏
    isAdult = true

    static defaultMirror = "www.wnacghub.shop"

    // 镜像站点（与用户 Mihon 截图同款顺序）
    static mirrors = [
        "www.wnacghub.shop",
        "www.wnadult.shop",
        "www.westnote.shop",
        "www.wnacgfan.shop",
        "www.wn01.cfd",
        "www.wnacg.com",
    ]

    // 桌面 UA：移动 UA 返回移动版页面，选择器匹配不到
    static userAgent = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) "
        + "AppleWebKit/537.36 (KHTML, like Gecko) "
        + "Chrome/126.0.0.0 Safari/537.36"

    init() {
        this._infoCache = new Map()
        // 屏蔽词扫描的分页偏移：listKey -> {offset, generation}
        this._pagingState = new Map()
    }

    /* ---------- 设置与镜像 ---------- */

    // 归一化域名设置：去协议头/路径，空值或被写坏的 "null" 返回 ""
    static normalizeHost(raw) {
        if (typeof raw !== "string") return ""
        const host = raw.trim().replace(/^https?:\/\//i, "").replace(/\/.*$/, "")
        if (!host || host === "null" || host === "undefined" || !host.includes(".")) {
            return ""
        }
        return host
    }

    // 用户选定的镜像。没选过时认旧官方源的 domain0 自定义域名
    // （填过非默认域名才认，官方默认 wnacg.com 不抢默认镜像）
    get selectedHost() {
        const picked = Wnacg.normalizeHost(this.loadSetting("mirror"))
        // loadSetting 分不清「没选过」与「选了默认镜像」，两者都
        // 返回默认镜像；此时旧官方源填过的自定义域名优先（从
        // 官方源换过来时设置按 key 保留）。选了非默认镜像则
        // 以新设置为准
        if (!picked || picked === Wnacg.defaultMirror) {
            try {
                const legacy = Wnacg.normalizeHost(this.loadSetting("domain0"))
                if (legacy && legacy !== "www.wnacg.com" && legacy !== "wnacg.com") {
                    return legacy
                }
            } catch (e) { /* 读不到旧设置就用默认镜像 */ }
        }
        return picked || Wnacg.defaultMirror
    }

    // 当前实际生效镜像：自动切换成功后记住（与选定镜像绑定，
    // 用户改了设置就重新从选定镜像开始）；跨启动读上次成功的
    get activeHost() {
        if (this._activeHost && this._activeFor === this.selectedHost) {
            return this._activeHost
        }
        try {
            const last = this.loadData("_last_good_mirror")
            const lastFor = this.loadData("_last_good_mirror_for")
            if (typeof last === "string" && last.includes(".")
                && lastFor === this.selectedHost) {
                return last
            }
        } catch (e) { /* 读不到就用选定镜像 */ }
        return this.selectedHost
    }

    get baseUrl() {
        return "https://" + this.activeHost
    }

    // 本次请求的镜像候选：当前生效、选定、其余镜像按列表顺序
    candidateHosts() {
        const list = [this.activeHost, this.selectedHost, ...Wnacg.mirrors]
        return [...new Set(list)]
    }

    rememberHost(host) {
        this._activeHost = host
        this._activeFor = this.selectedHost
        try {
            this.saveData("_last_good_mirror", host)
            this.saveData("_last_good_mirror_for", this.selectedHost)
        } catch (e) { /* 记不住不影响本次使用 */ }
    }

    headersFor(host) {
        return {
            "User-Agent": Wnacg.userAgent,
            "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
            "Accept-Language": "zh-TW,zh;q=0.9,en;q=0.8",
            "Referer": "https://" + host + "/",
        }
    }

    /* ---------- 通用请求：镜像错峰竞速 ---------- */

    // 单个镜像尝试：成功返回 body，失败抛 {message, fatal}。
    // fatal=true 表示换镜像也没用（内容不存在/需登录），直接抛；
    // 其余失败（连接/超时/403/429/5xx/拦截页/校验不过）换镜像
    async _attempt(path, host, timeoutMs, validate) {
        let res
        let timer
        try {
            res = await Promise.race([
                Network.get("https://" + host + path, this.headersFor(host)),
                new Promise((_, reject) => {
                    timer = setTimeout(() => reject(new Error(
                        `连接 ${host} 超时（${Math.round(timeoutMs / 1000)} 秒无响应）`)),
                        timeoutMs)
                }),
            ])
        } catch (e) {
            const msg = e instanceof Error ? e.message : String(e)
            throw { message: msg.includes(host) ? msg : `连接 ${host} 失败：${msg}`, fatal: false }
        } finally {
            clearTimeout(timer)
        }
        const body = typeof res.body === "string" ? res.body : ""
        if (res.status === 404) {
            // 站点自己的 404 页（带站名）说明内容不存在或需登录，
            // 换镜像结果一样；镜像本身挂掉的 404 不带站名，换镜像
            if (body.includes("紳士漫畫") || body.includes("绅士漫画")) {
                throw {
                    message: "内容不存在或需要登录：绅士漫画部分分类与本子"
                        + "游客无法访问（站点返回 404），本源暂不支持登录",
                    fatal: true,
                }
            }
            throw { message: `镜像 ${host} 返回 404`, fatal: false }
        }
        if (res.status === 403 || res.status === 429) {
            throw {
                message: `镜像 ${host} 被拦截（HTTP ${res.status}，`
                    + "多为 Cloudflare 限流或当前网络地区限制）",
                fatal: false,
            }
        }
        if (res.status !== 200) {
            throw { message: `镜像 ${host} 返回 HTTP ${res.status}`, fatal: false }
        }
        if (!body || /Just a moment|cf-chl|challenge-platform/i.test(body)) {
            throw { message: `镜像 ${host} 返回了拦截页`, fatal: false }
        }
        if (validate) {
            const err = validate(body)
            if (err) throw { message: err, fatal: false }
        }
        return body
    }

    // 取页面 HTML：镜像错峰竞速（首选立即发，staggerMs 没回来
    // 发下一个，先拿到有效页面者胜），单镜像超时 timeoutMs，
    // 总上限 totalMs。成功镜像记住，后续请求直接用
    async getHtml(path, options) {
        const opts = options || {}
        const timeoutMs = opts.timeoutMs || 12000
        const staggerMs = opts.staggerMs != null ? opts.staggerMs : 2500
        const totalMs = opts.totalMs || 25000
        const hosts = this.candidateHosts()
        const deadline = Date.now() + totalMs
        let lastError = null
        let fatalError = null

        const attempt = async (host) => {
            const remain = deadline - Date.now()
            if (remain <= 0) throw { message: "请求超时", fatal: false }
            const body = await this._attempt(
                path, host, Math.min(timeoutMs, remain), opts.validate)
            this.rememberHost(host)
            return body
        }

        // 错峰启动：每个候选要么等 staggerMs、要么等前一个失败
        const pending = new Map()
        let started = 0
        const startNext = () => {
            if (started >= hosts.length) return false
            const host = hosts[started++]
            const p = attempt(host).then(
                (body) => ({ ok: true, body }),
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
                    setTimeout(() => resolve({ stagger: true }), staggerMs)))
            }
            const remain = deadline - Date.now()
            if (remain <= 0) break
            racers.push(new Promise((resolve) =>
                setTimeout(() => resolve({ timeout: true }), remain)))
            const r = await Promise.race(racers)
            if (r.timeout) break
            if (r.stagger) { startNext(); continue }
            pending.delete(r.host)
            if (r.ok) return r.body
            if (r.error && r.error.fatal) { fatalError = r.error; break }
            lastError = r.error
            // 已发的都失败了就立刻发下一个，不等错峰
            if (!pending.size) startNext()
        }
        if (fatalError) throw fatalError.message
        const tried = Math.max(started, 1)
        const detail = lastError && lastError.message
            ? `（${lastError.message}）` : ""
        throw `绅士漫画加载失败${detail}：已自动尝试 ${tried} 个镜像仍失败，`
            + "可能是当前网络地区被限制或站点临时故障，"
            + "可关 VPN/换地区节点后重试"
    }

    /* ---------- 标题屏蔽（对齐 Mihon） ---------- */

    get titleBlacklist() {
        const raw = this.loadSetting("titleBlacklist")
        if (typeof raw !== "string" || !raw.trim()) return []
        return raw.split(/[,\n\r]/).map((s) => s.trim()).filter(Boolean)
    }

    get filterSearchResults() {
        return this.loadSetting("filterSearchResults") !== false
    }

    get blacklistMaxScanPages() {
        const v = parseInt(this.loadSetting("blacklistMaxScanPages"), 10)
        if (!Number.isFinite(v) || v < 1) return 5
        return Math.min(v, 10)
    }

    filterBlocked(comics) {
        const blacklist = this.titleBlacklist
        if (!blacklist.length) return comics
        const lowered = blacklist.map((k) => k.toLowerCase())
        return comics.filter((c) => {
            const title = String(c.title || "").toLowerCase()
            return !lowered.some((k) => title.includes(k))
        })
    }

    /* ---------- 列表解析 ---------- */

    // 图片 URL 归一化：协议相对（//、////）补 https:
    static imageUrl(raw) {
        if (!raw) return ""
        const u = String(raw).trim()
        if (/^https?:\/\//i.test(u)) return u
        return "https://" + u.replace(/^\/+/, "")
    }

    parseComic(el) {
        try {
            const link = el.querySelector(".title a")
            const href = link && link.attributes ? link.attributes["href"] : ""
            const m = /-aid-(\d+)/.exec(href || "")
            if (!m) return null
            const img = el.querySelector("img")
            const info = el.querySelector(".info_col")
            return new Comic({
                id: m[1],
                title: (link.text || "").trim(),
                cover: Wnacg.imageUrl(img && img.attributes ? img.attributes["src"] : ""),
                description: info ? info.text.replace(/\s+/g, " ").trim() : "",
            })
        } catch (e) {
            return null
        }
    }

    parseList(html) {
        const doc = new HtmlDocument(html)
        try {
            const comics = doc.querySelectorAll(".gallary_item")
                .map((el) => this.parseComic(el)).filter(Boolean)
            let maxPage = 1
            let hasNext = false
            for (const a of doc.querySelectorAll(".paginator a")) {
                const n = parseInt((a.text || "").trim(), 10)
                if (Number.isFinite(n)) maxPage = Math.max(maxPage, n)
            }
            const thisPage = doc.querySelector(".paginator .thispage")
            const current = thisPage ? parseInt((thisPage.text || "").trim(), 10) : NaN
            if (Number.isFinite(current)) {
                maxPage = Math.max(maxPage, current)
                hasNext = current < maxPage
                    || doc.querySelector(".paginator .next a") != null
            }
            return { comics, maxPage, hasNext }
        } finally {
            doc.dispose()
        }
    }

    // 列表页加载（含屏蔽词扫描）：整页被屏蔽时向后扫描找
    // 未被屏蔽的内容，偏移记住避免翻页重复（对齐 Mihon）
    async loadListPage(listKey, page, pathForPage, applyFilter) {
        const blacklist = this.titleBlacklist
        const validate = (body) => body.includes("gallary_item")
            || body.includes("paginator")
            ? "" : "页面没有列表内容，可能是镜像返回了异常页面"
        const fetchPage = async (p) => {
            const html = await this.getHtml(pathForPage(p), { validate })
            return this.parseList(html)
        }
        if (!applyFilter || !blacklist.length) {
            const r = await fetchPage(page)
            return { comics: r.comics, maxPage: r.maxPage }
        }
        if (!this._pagingState) this._pagingState = new Map()
        const key = `${listKey}|${blacklist.join("\u0000")}`
        let state = this._pagingState.get(key)
        if (page <= 1 || !state) {
            state = { offset: 0 }
            this._pagingState.set(key, state)
        }
        let sourcePage = page + state.offset
        const maxScan = this.blacklistMaxScanPages
        for (let i = 0; i < maxScan; i++) {
            const r = await fetchPage(sourcePage)
            const filtered = this.filterBlocked(r.comics)
            if (filtered.length) {
                state.offset = sourcePage - page
                return { comics: filtered, maxPage: r.maxPage }
            }
            if (!r.hasNext && sourcePage >= r.maxPage) {
                return { comics: [], maxPage: r.maxPage }
            }
            sourcePage++
        }
        throw `连续 ${maxScan} 页均无可显示结果（标题屏蔽关键词过滤），`
            + "请调整屏蔽词或扫描页数后刷新"
    }

    /* ---------- 发现页 ---------- */

    explore = [
        {
            title: "绅士漫画",
            type: "singlePageWithMultiPart",
            load: async () => {
                const out = {}
                // 热门：本周收藏排行（对齐 Mihon popular）
                try {
                    const hotHtml = await this.getHtml(
                        "/albums-favorite_ranking-page-1-type-week.html",
                        { validate: (b) => b.includes("gallary_item") ? "" : "热门列表为空" })
                    const hot = this.filterBlocked(
                        this.parseList(hotHtml).comics).slice(0, 12)
                    if (hot.length) out["热门"] = hot
                } catch (e) { /* 热门失败不拖垮首页分区 */ }
                // 首页分区：最近更新/同人誌/單行本/雜誌短篇/Cosplay寫真
                const html = await this.getHtml("/", {
                    validate: (b) => b.includes("gallary_item")
                        ? "" : "首页没有返回内容，可能是镜像返回了异常页面",
                })
                const doc = new HtmlDocument(html)
                try {
                    const titles = doc.querySelectorAll(".title_sort")
                    const blocks = doc.querySelectorAll(".bodywrap")
                    const rename = {
                        "最新更新": "最近更新",
                        "同人誌CG畫集": "同人誌",
                        "單行漫畫": "單行本",
                    }
                    const n = Math.min(titles.length, blocks.length)
                    for (let i = 0; i < n; i++) {
                        const h2 = titles[i].querySelector(".title_h2")
                        let title = h2 ? h2.text.replace(/\s+/g, "") : ""
                        if (!title) continue
                        title = rename[title] || title
                        if (out[title]) continue
                        const comics = this.filterBlocked(
                            blocks[i].querySelectorAll(".gallary_item")
                                .map((el) => this.parseComic(el)).filter(Boolean))
                        if (comics.length) out[title] = comics
                    }
                } finally {
                    doc.dispose()
                }
                if (!Object.keys(out).length) {
                    throw "绅士漫画首页没有返回任何内容，可能是站点改版"
                        + "或当前网络地区被限制"
                }
                return out
            },
        },
    ]

    /* ---------- 分类与排行 ---------- */

    category = {
        title: "绅士漫画",
        enableRankingPage: true,
        parts: [
            {
                name: "常用",
                type: "fixed",
                categories: ["热门", "最近更新"],
                categoryParams: ["popular", "latest"],
                itemType: "category",
            },
            {
                name: "同人誌",
                type: "fixed",
                categories: ["同人誌", "同人誌-漢化", "同人誌-日語",
                    "同人誌-English", "CG畫集", "寫真Cosplay"],
                categoryParams: [5, 1, 12, 16, 2, 3]
                    .map((id) => `/albums-index-page-{page}-cate-${id}.html`),
                itemType: "category",
            },
            {
                name: "單行本",
                type: "fixed",
                categories: ["單行本", "單行本-漢化", "單行本-日語", "單行本-English"],
                categoryParams: [6, 9, 13, 17]
                    .map((id) => `/albums-index-page-{page}-cate-${id}.html`),
                itemType: "category",
            },
            {
                name: "雜誌短篇",
                type: "fixed",
                categories: ["雜誌短篇", "雜誌短篇-漢化", "雜誌短篇-日語", "雜誌短篇-English"],
                categoryParams: [7, 10, 14, 18]
                    .map((id) => `/albums-index-page-{page}-cate-${id}.html`),
                itemType: "category",
            },
            {
                name: "其他",
                type: "fixed",
                categories: ["3D漫畫", "3D漫畫-漢化", "3D漫畫-其他", "AI圖集", "未分類"],
                categoryParams: [22, 23, 24, 37, 0]
                    .map((id) => `/albums-index-page-{page}-cate-${id}.html`),
                itemType: "category",
            },
        ],
    }

    categoryComics = {
        load: async (category, param, options, page) => {
            const p = Math.max(1, page || 1)
            if (param === "popular" || category === "热门") {
                return this.loadListPage("popular", p,
                    (n) => `/albums-favorite_ranking-page-${n}-type-week.html`, true)
            }
            if (param === "latest" || category === "最近更新") {
                return this.loadListPage("latest", p,
                    (n) => `/albums-index-page-${n}.html`, true)
            }
            const template = typeof param === "string" && param.includes("{page}")
                ? param : null
            if (!template) throw `绅士漫画不支持分类「${category}」`
            return this.loadListPage(`cate:${template}`, p,
                (n) => template.replace("{page}", String(n)),
                this.filterSearchResults)
        },
        ranking: {
            options: [
                "day-今日",
                "week-本周",
                "month-本月",
                "year-今年",
            ],
            load: async (option, page) => {
                const period = ["day", "week", "month", "year"].includes(option)
                    ? option : "week"
                return this.loadListPage(`ranking:${period}`,
                    Math.max(1, page || 1),
                    (n) => `/albums-favorite_ranking-page-${n}-type-${period}.html`,
                    true)
            },
        },
    }

    /* ---------- 搜索 ---------- */

    search = {
        load: async (keyword, options, page) => {
            const kw = String(keyword || "").trim()
            if (!kw) throw "请输入搜索关键词"
            const sorts = ["create_time_DESC", "heat_day_DESC",
                "heat_week_DESC", "heat_month_DESC", "heat_year_DESC"]
            const sort = options && sorts.includes(options[0])
                ? options[0] : "create_time_DESC"
            const pathForPage = (n) => "/search/index.php"
                + `?s=${sort}&q=${encodeURIComponent(kw)}&p=${n}`
            const r = await this.loadListPage(`search:${sort}:${kw}`,
                Math.max(1, page || 1), pathForPage, this.filterSearchResults)
            // 搜索页 paginator 只显示窗口页码，maxPage 可能偏小；
            // 有结果且未到尾页时至少允许继续翻下一页
            if (r.comics.length && r.maxPage <= Math.max(1, page || 1)) {
                r.maxPage = Math.max(1, page || 1) + 1
            }
            return r
        },
        optionList: [
            {
                type: "select",
                options: [
                    "*create_time_DESC-最新",
                    "heat_day_DESC-今日热门",
                    "heat_week_DESC-本周热门",
                    "heat_month_DESC-本月热门",
                    "heat_year_DESC-今年热门",
                ],
                label: "排序",
            },
        ],
    }

    /* ---------- 详情与章节 ---------- */

    comic = {
        loadInfo: async (id) => {
            if (!this._infoCache) this._infoCache = new Map()
            let entry = this._infoCache.get(id)
            if (!entry || Date.now() - entry.at > 5 * 60 * 1000) {
                const promise = this.loadInfoUncached(id)
                entry = { at: Date.now(), promise }
                this._infoCache.set(id, entry)
                if (this._infoCache.size > 20) {
                    this._infoCache.delete(this._infoCache.keys().next().value)
                }
                promise.catch(() => {
                    if (this._infoCache.get(id) === entry) {
                        this._infoCache.delete(id)
                    }
                })
            }
            let timer
            try {
                return await Promise.race([
                    entry.promise,
                    new Promise((_, reject) => {
                        timer = setTimeout(() => reject(
                            "绅士漫画详情加载超时（60 秒）：多半是镜像"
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
            const aid = epId || comicId
            if (!aid) throw "缺少章节编号，无法加载阅读页"
            const validate = (body) => this.extractImages(body).length
                ? "" : "阅读页没有返回图片，可能是需要登录、已下架或站点改版"
            const html = await this.getHtml(
                `/photos-gallery-aid-${encodeURIComponent(aid)}.html`,
                { validate })
            const images = this.extractImages(html)
            if (!images.length) {
                throw "这一话没有返回图片，可能是需要登录、已下架或站点改版"
            }
            return { images }
        },

        // 封面/正文图带 Referer 与桌面 UA（防盗链）
        onThumbnailLoad: async (url) => ({
            url,
            headers: {
                "Referer": this.baseUrl + "/",
                "User-Agent": Wnacg.userAgent,
            },
        }),
        onImageLoad: async (url) => ({
            url,
            headers: {
                "Referer": this.baseUrl + "/",
                "User-Agent": Wnacg.userAgent,
            },
        }),

        onClickTag: (namespace, tag) => {
            return { action: "search", keyword: tag, param: null }
        },
    }

    // 阅读页图片：站点 imglist 顺序即阅读顺序，不重排
    extractImages(html) {
        const re = /\/\/[^\s"'\\]+\.(?:jpeg|jpg|png|webp|gif)(?:\?[^\s"'\\]*)?/gi
        const seen = new Set()
        const out = []
        for (const m of String(html || "").matchAll(re)) {
            const url = Wnacg.imageUrl(m[0])
            if (seen.has(url)) continue
            seen.add(url)
            out.push(url)
        }
        return out
    }

    async loadInfoUncached(id) {
        const aid = String(id || "").trim()
        if (!/^\d+$/.test(aid)) throw `绅士漫画详情编号无效：${id}`
        const validate = (body) => body.includes("uwconn")
            ? "" : "详情页没有返回内容，可能是需要登录或镜像返回了异常页面"
        const html = await this.getHtml(`/photos-index-aid-${aid}.html`, { validate })
        let doc = new HtmlDocument(html)
        try {
            const h2 = doc.querySelector("h2")
            const title = h2 ? h2.text.trim() : ""
            if (!title) {
                throw "内容不存在或需要登录：绅士漫画部分本子游客无法访问"
            }
            const coverImg = doc.querySelector(".uwthumb img")
            const cover = Wnacg.imageUrl(
                coverImg && coverImg.attributes ? coverImg.attributes["src"] : "")
            const labels = doc.querySelectorAll(".uwconn label")
                .map((e) => e.text.replace(/\s+/g, " ").trim())
            const labelValue = (name) => {
                const hit = labels.find((t) => t.startsWith(name))
                return hit ? hit.slice(name.length).replace(/^：/, "").trim() : ""
            }
            const tags = new Map()
            const category = labelValue("分類")
            if (category) tags.set("分類", category.split("／").filter(Boolean))
            const pages = labelValue("頁數")
            const chapterCount = labelValue("章節")
            if (chapterCount) tags.set("章節", [chapterCount])
            else if (pages) tags.set("頁數", [pages])
            const status = labelValue("狀態")
            if (status) tags.set("狀態", [status])
            const tagNames = doc.querySelectorAll(".addtags a.tagshow")
                .map((e) => e.text.trim()).filter(Boolean)
            if (tagNames.length) tags.set("標籤", [...new Set(tagNames)])
            let description = ""
            for (const p of doc.querySelectorAll(".uwconn p")) {
                const t = p.text.trim()
                if (t.startsWith("簡介")) {
                    description = t.replace(/^簡介：?/, "").trim()
                    break
                }
            }
            const uploaderEl = doc.querySelector(".uwuinfo p")
            const uploader = uploaderEl ? uploaderEl.text.trim() : ""

            // 合集章节：a[data-chid]，目录多页时顺序拉全
            const chapters = new Map()
            const collect = (d) => {
                for (const a of d.querySelectorAll("a[data-chid]")) {
                    const chid = a.attributes ? a.attributes["data-chid"] : ""
                    if (chid && !chapters.has(chid)) {
                        chapters.set(chid, a.text.replace(/\s+/g, " ").trim())
                    }
                }
            }
            collect(doc)
            if (chapters.size) {
                let maxPage = 1
                for (const a of doc.querySelectorAll(".paginator a")) {
                    const href = a.attributes ? a.attributes["href"] || "" : ""
                    const m = /-page-(\d+)-aid-\d+/.exec(href)
                        || /-aid-\d+-page-(\d+)/.exec(href)
                    if (m) maxPage = Math.max(maxPage, parseInt(m[1], 10))
                }
                doc.dispose()
                doc = null
                for (let page = 2; page <= Math.min(maxPage, 30); page++) {
                    const pageHtml = await this.getHtml(
                        `/photos-index-aid-${aid}-page-${page}.html`, { validate })
                    const pageDoc = new HtmlDocument(pageHtml)
                    try { collect(pageDoc) } finally { pageDoc.dispose() }
                }
            }
            return new ComicDetails({
                id: aid,
                title,
                cover,
                chapters: chapters.size ? chapters : undefined,
                tags,
                description,
                uploader,
            })
        } finally {
            if (doc) doc.dispose()
        }
    }

    /* ---------- 设置 ---------- */

    settings = {
        mirror: {
            title: "镜像站点",
            type: "select",
            options: Wnacg.mirrors.map((host) => ({ value: host, text: host })),
            default: Wnacg.defaultMirror,
        },
        titleBlacklist: {
            title: "标题屏蔽关键词",
            type: "input",
            default: "",
        },
        filterSearchResults: {
            title: "在搜索结果中使用标题屏蔽",
            type: "switch",
            default: true,
        },
        blacklistMaxScanPages: {
            title: "黑名单过滤最大扫描页数",
            type: "input",
            validator: "^[0-9]+$",
            default: "5",
        },
    }
}
