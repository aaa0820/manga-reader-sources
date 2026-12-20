/**
 * 嬉皮漫画源（漫读自维护源库）
 *
 * 接口参考：上游 Venera 源 hipmh.js（handahao666-boop/
 * venera_comic_source 收录 v1.0.1、NONO-ChisaKotegawa
 * venera-sources v1.1.0，均源自 keiyoushi xipimanhua 扩展）
 * 核对的站点协议，2026-12-20 本机真实接口复测；本文件为
 * 重新实现的版本，未整段照抄。
 *
 * 协议要点（实测）：
 * - 站点 https://m.hipmh.com（www 跳 apex，apex 是另一站，
 *   不要用）；数据走 API https://hipapi1.s3file.top
 *   （hipapi.s3file.top 同接口可用作备用）。
 * - 列表 GET /v1/mangas?category|genre|tag|status&sort=
 *   popular|updated|latest&page&per_page；搜索 GET
 *   /v1/search?q&page&page_size；详情 GET /v1/manga?mid=
 *   {短mid}；章节 GET /v1/manga/chapters?mid&page&
 *   per_page=50&order=asc；图片 GET /v2/chapter?hid=
 *   {apiHid}，data.images 为编码串需解码，另混入 1 张
 *   噪声占位图按官方算法定位剔除。
 * - 作品 id 用短 mid（base64url "m:{数字}"，与 NONO 上游
 *   一致）；列表/搜索返回的是「短mid- slug」拼串，源内
 *   逐段试切校验明文形态取短 mid。章节 key 用站点 hid。
 * - 封面在 cover.s3imgs.top，正文图按 data.line 选图床
 *   （1=hip-tx-1、2=hip-cf-1、9=hip-tx-s1，均为
 *   s3imgs.top 子域）；实测无防盗链，仍带 Referer+UA。
 *
 * 与上游源的主要差异：
 * - key 沿用上游的 "hipmh"：换源保留书架/进度/设置，
 *   不能与上游版同时装。
 * - 发现页走 API 分区（人气榜/最近更新/最新上架/高分
 *   韩漫/已完结），不设「推荐」分区，也不解析首页 HTML
 *   （避开广告卡与成人占位封面问题）。
 * - API 双域名错峰竞速（首选立即发、2.5 秒没回来发
 *   备用、单请求 12 秒、总上限 25 秒），成功域名记住；
 *   站点域名/API 域名/图片线路可在源设置里选，默认
 *   必须能用、不用手动切。
 * - 分类含常用（人气榜/最近更新/最新上架/随机漫画）、
 *   分区（国漫/韩漫/日漫）、状态、标签与常用题材；
 *   排行页人气/最近更新/最新上架三种排序。
 * - 详情 5 分钟缓存 + 60 秒中文超时报错；章节分页拉全，
 *   任一页失败重试后仍失败则中文报错，不静默截断。
 * - 游客可读全部实测内容；章节接口 401/403（需登录/
 *   VIP）与 404 给中文说明，不静默空白。
 * - v1.0.1：真机反馈 hip-tx-1 图床在用户 VPN 出口全章
 *   超时。loadEp 返回前用首图 Range 探测候选图床，
 *   选可达的改写整章域名并记住；手动选线路探测失败
 *   也自动换。实测 tx-1/cf-1 同路径互通，s1 两图床对
 *   tx 路径回 404，探测自动跳过。
 * - v1.0.2：1.0.1 探测没拦住——Range 1 字节小请求在
 *   用户网络能快速响应、错峰竞速 tx-1 先回就被选中，
 *   整图下载仍超时（宿主图片管线与源探测同为 Rust
 *   reqwest、总超时 30 秒，差别只在下载量）。改大
 *   Range（前 256KB）模拟整图下载并按吞吐估算整图
 *   耗时、太慢判不可用；候选图床同时竞速谁先下完
 *   校验量谁胜，hip-cf-1 排在 hip-tx-1 前；记住图床
 *   的 saveData key 版本化，旧 tx-1 记录失效重探。
 *
 * 未实现：账号登录、收藏同步、评论（漫读宿主暂未使用）。
 */
class Hipmh extends ComicSource {
    name = "嬉皮漫画"

    key = "hipmh"

    version = "1.0.2"

    minAppVersion = "1.6.0"

    url = "https://cdn.jsdelivr.net/gh/aaa0820/manga-reader-sources@main/hipmh.js"

    description = "嬉皮漫画（漫读自维护版）"

    static defaultSiteHost = "m.hipmh.com"
    static siteHosts = ["m.hipmh.com", "www.hipmh.com", "hipmh.com"]
    static defaultApiHost = "hipapi1.s3file.top"
    static apiHosts = ["hipapi1.s3file.top", "hipapi.s3file.top"]
    static coverHost = "https://cover.s3imgs.top"
    static imageHosts = {
        1: "https://hip-tx-1.s3imgs.top",
        2: "https://hip-cf-1.s3imgs.top",
        9: "https://hip-tx-s1.s3imgs.top",
        "2s": "https://hip-cf-s1.s3imgs.top",
    }
    static userAgent = "Mozilla/5.0 (Linux; Android 13; SM-S9080) "
        + "AppleWebKit/537.36 (KHTML, like Gecko) "
        + "Chrome/131.0.0.0 Mobile Safari/537.36"
    static pageSize = 30
    static chapterPageSize = 50
    static chapterPageLimit = 60

    // 分区 id：/category/{cn,ko,jp} 页面 data-category-id 实测
    static zoneMap = [["国漫", 2], ["韩漫", 1], ["日漫", 3]]
    static statusMap = [["连载中", "ongoing"], ["已完结", "completed"]]
    // 标签 id：/tag/{slug} 页面 data-tag-id 实测（完结榜新上榜
    // 页面未带 id，不做假入口）
    static tagMap = [["高分国漫", 45], ["高分韩漫", 69], ["人气榜新上榜", 108]]
    // 常用题材 id（探索页热门题材 + 截图分类，id 经上游
    // genreMap 与 /genre/{slug} 页面抽查核对）
    static genreMap = [
        ["系统", 67], ["玄幻", 27], ["穿越", 20], ["大女主", 30],
        ["逆袭", 32], ["武侠", 39], ["重生", 46], ["动作", 40],
        ["冒险", 38], ["复仇", 31], ["剧情", 3], ["恋爱", 6],
        ["搞笑", 4], ["悬疑", 2], ["都市", 23], ["古风", 19],
        ["奇幻", 8], ["热血", 33], ["校园", 132], ["战斗", 63],
        ["异能", 51], ["总裁", 41], ["宫斗", 44], ["修仙", 208],
        ["末日", 198], ["日常", 5], ["治愈", 7], ["科幻", 34],
    ]

    init() {
        this._infoCache = new Map()
    }

    /* ---------- 设置与域名 ---------- */

    static normalizeHost(raw) {
        if (typeof raw !== "string") return ""
        const host = raw.trim().replace(/^https?:\/\//i, "").replace(/\/.*$/, "")
        if (!host || host === "null" || host === "undefined" || !host.includes(".")) {
            return ""
        }
        return host
    }

    get siteHost() {
        return Hipmh.normalizeHost(this.loadSetting("siteHost"))
            || Hipmh.defaultSiteHost
    }

    get baseUrl() {
        return "https://" + this.siteHost
    }

    get selectedApiHost() {
        return Hipmh.normalizeHost(this.loadSetting("apiHost"))
            || Hipmh.defaultApiHost
    }

    get activeApiHost() {
        if (this._activeApiHost && this._activeFor === this.selectedApiHost) {
            return this._activeApiHost
        }
        try {
            const last = this.loadData("_last_good_api_host")
            const lastFor = this.loadData("_last_good_api_host_for")
            if (typeof last === "string" && last.includes(".")
                && lastFor === this.selectedApiHost) {
                return last
            }
        } catch (e) { /* 读不到就用选定域名 */ }
        return this.selectedApiHost
    }

    candidateApiHosts() {
        return [...new Set([this.activeApiHost, this.selectedApiHost,
            ...Hipmh.apiHosts])]
    }

    rememberApiHost(host) {
        this._activeApiHost = host
        this._activeFor = this.selectedApiHost
        try {
            this.saveData("_last_good_api_host", host)
            this.saveData("_last_good_api_host_for", this.selectedApiHost)
        } catch (e) { /* 记不住不影响本次使用 */ }
    }

    apiHeaders() {
        return {
            "User-Agent": Hipmh.userAgent,
            "Accept": "application/json, text/plain, */*",
            "Accept-Language": "zh-CN,zh;q=0.9,zh-TW;q=0.8",
            "Origin": this.baseUrl,
            "Referer": this.baseUrl + "/",
        }
    }

    /* ---------- API 请求：双域名错峰竞速 ---------- */

    // 单域名尝试：成功返回 data，失败抛 {message, fatal}。
    // fatal=true 表示换域名也没用（不存在/需登录/参数错）
    async _apiAttempt(path, host, timeoutMs) {
        let res
        let timer
        try {
            res = await Promise.race([
                Network.get("https://" + host + path, this.apiHeaders()),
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
        if (res.status === 401 || res.status === 403) {
            // API 业务 403 与 CDN 拦截区分：带 JSON code 的是业务拒绝
            let code = null
            try { code = JSON.parse(body).code } catch (e) { /* 非 JSON */ }
            if (code != null) {
                throw {
                    message: "该内容需要登录或 VIP 权限（接口返回 "
                        + res.status + "），本源暂不支持登录",
                    fatal: true,
                }
            }
            throw {
                message: `接口域名 ${host} 被拦截（HTTP ${res.status}，`
                    + "多为当前网络地区限制）",
                fatal: false,
            }
        }
        if (res.status === 404) {
            throw { message: "内容不存在（接口返回 404），可能已下架", fatal: true }
        }
        if (res.status === 429 || res.status >= 500) {
            throw { message: `接口域名 ${host} 返回 HTTP ${res.status}`, fatal: false }
        }
        if (res.status !== 200) {
            throw { message: `接口返回 HTTP ${res.status}`, fatal: true }
        }
        let json
        try {
            json = JSON.parse(body)
        } catch (e) {
            throw { message: `接口域名 ${host} 返回了非 JSON 内容，可能是拦截页`, fatal: false }
        }
        if (json && json.code != null && json.code !== 200) {
            const msg = json.message ? String(json.message) : ""
            if (json.code === 401 || json.code === 403) {
                throw {
                    message: "该内容需要登录或 VIP 权限"
                        + (msg ? `（${msg}）` : "") + "，本源暂不支持登录",
                    fatal: true,
                }
            }
            if (json.code === 404) {
                throw { message: "内容不存在，可能已下架", fatal: true }
            }
            throw {
                message: `接口返回异常（code ${json.code}${msg ? "：" + msg : ""}）`,
                fatal: json.code < 500,
            }
        }
        return json ? json.data : null
    }

    // 取 API data：错峰竞速（首选立即发，2.5 秒没回来发备用，
    // 先拿到有效数据者胜），单请求 12 秒，总上限 25 秒
    async getApi(path) {
        const hosts = this.candidateApiHosts()
        const deadline = Date.now() + 25000
        let lastError = null
        let fatalError = null
        const attempt = async (host) => {
            const remain = deadline - Date.now()
            if (remain <= 0) throw { message: "请求超时", fatal: false }
            const data = await this._apiAttempt(
                path, host, Math.min(12000, remain))
            this.rememberApiHost(host)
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
        if (fatalError) throw fatalError.message
        const tried = Math.max(started, 1)
        const detail = lastError && lastError.message
            ? `（${lastError.message}）` : ""
        throw `嬉皮漫画加载失败${detail}：已自动尝试 ${tried} 个接口域名仍失败，`
            + "可能是当前网络地区被限制或站点临时故障，"
            + "可关 VPN/换地区节点后重试"
    }

    /* ---------- 工具 ---------- */

    trim(v) { return String(v == null ? "" : v).trim() }

    coverUrl(u) {
        const s = this.trim(u)
        if (!s) return ""
        if (s.startsWith("//")) return "https:" + s
        if (/^https?:\/\//i.test(s)) return s
        return Hipmh.coverHost + (s.startsWith("/") ? s : "/" + s)
    }

    // 列表 mid 是「短mid-slug」拼串，短 mid 本身是 base64url
    // （可能含 -），逐位置试切、校验明文为 m:{数字} 才认
    shortMid(raw) {
        const s = this.trim(raw)
        if (!s) return ""
        if (/^m:\d+$/.test(this.b64urlDecode(s) || "")) return s
        for (let k = 1; k < s.length; k++) {
            if (s.charAt(k) !== "-") continue
            const head = s.substring(0, k)
            if (/^m:\d+$/.test(this.b64urlDecode(head) || "")) return head
        }
        return s
    }

    comicFromApi(item) {
        if (!item) return null
        const id = this.shortMid(item.mid || item.id)
        const title = this.trim(item.title)
        if (!id || !title) return null
        const authors = []
        for (const n of item.author_names || []) {
            const s = this.trim(n)
            if (s && !authors.includes(s)) authors.push(s)
        }
        if (!authors.length && Array.isArray(item.authors)) {
            for (const a of item.authors) {
                const s = this.trim(a && a.name)
                if (s && !authors.includes(s)) authors.push(s)
            }
        }
        return new Comic({
            id,
            title,
            cover: this.coverUrl(item.vertical_image_url || item.cover_image_url),
            subTitle: authors.join(" / "),
            description: this.trim(item.description),
        })
    }

    parseListData(data, page) {
        const d = data || {}
        const items = Array.isArray(d.items) ? d.items
            : (Array.isArray(d.data) ? d.data : [])
        const comics = []
        const seen = new Set()
        for (const it of items) {
            const c = this.comicFromApi(it)
            if (c && !seen.has(c.id)) { seen.add(c.id); comics.push(c) }
        }
        let maxPage = Number(d.total_pages)
        if (!Number.isFinite(maxPage) || maxPage < 1) {
            const total = Number(d.total)
            maxPage = Number.isFinite(total) && total > 0
                ? Math.ceil(total / Hipmh.pageSize) : page
        }
        return { comics, maxPage: Math.max(page, Math.floor(maxPage)) }
    }

    async loadMangas(query, page) {
        const p = Math.max(1, page || 1)
        const data = await this.getApi(
            `/v1/mangas?${query}&page=${p}&per_page=${Hipmh.pageSize}`)
        return this.parseListData(data, p)
    }

    /* ---------- 发现页 ---------- */

    explore = [
        {
            title: "嬉皮漫画",
            type: "singlePageWithMultiPart",
            load: async () => {
                // API 分区（无「推荐」）；单分区失败不拖垮整页
                const sections = [
                    ["人气榜", "sort=popular"],
                    ["最近更新", "sort=updated"],
                    ["最新上架", "sort=latest"],
                    ["高分韩漫", "tag=69&sort=popular"],
                    ["已完结", "status=completed&sort=popular"],
                ]
                const out = {}
                const results = await Promise.all(sections.map(
                    async ([title, query]) => {
                        try {
                            const r = await this.loadMangas(query, 1)
                            return [title, r.comics.slice(0, 12)]
                        } catch (e) {
                            return [title, []]
                        }
                    }))
                for (const [title, comics] of results) {
                    if (comics.length) out[title] = comics
                }
                if (!Object.keys(out).length) {
                    throw "嬉皮漫画首页没有返回任何内容，可能是接口域名"
                        + "失效或当前网络地区被限制，可关 VPN/换节点重试"
                }
                return out
            },
        },
    ]

    /* ---------- 分类与排行 ---------- */

    category = {
        title: "嬉皮漫画",
        enableRankingPage: true,
        parts: [
            {
                name: "常用",
                type: "fixed",
                categories: ["人气榜", "最近更新", "最新上架", "随机漫画"],
                categoryParams: ["popular", "updated", "latest", "random"],
                itemType: "category",
            },
            {
                name: "分区",
                type: "fixed",
                categories: Hipmh.zoneMap.map((e) => e[0]),
                categoryParams: Hipmh.zoneMap.map((e) => "category:" + e[1]),
                itemType: "category",
            },
            {
                name: "状态",
                type: "fixed",
                categories: Hipmh.statusMap.map((e) => e[0]),
                categoryParams: Hipmh.statusMap.map((e) => "status:" + e[1]),
                itemType: "category",
            },
            {
                name: "标签",
                type: "fixed",
                categories: Hipmh.tagMap.map((e) => e[0]),
                categoryParams: Hipmh.tagMap.map((e) => "tag:" + e[1]),
                itemType: "category",
            },
            {
                name: "题材",
                type: "fixed",
                categories: Hipmh.genreMap.map((e) => e[0]),
                categoryParams: Hipmh.genreMap.map((e) => "genre:" + e[1]),
                itemType: "category",
            },
        ],
    }

    // 分类参数 -> /v1/mangas 查询串；无参数时按分类名兜底
    resolveCategoryQuery(param, category) {
        const s = this.trim(param)
        if (s === "popular" || s === "updated" || s === "latest") {
            return "sort=" + s
        }
        if (s === "random") return "random"
        const m = /^(category|genre|tag):(\d+)$/.exec(s)
        if (m) return `${m[1]}=${m[2]}&sort=updated`
        const st = /^status:(ongoing|completed)$/.exec(s)
        if (st) return `status=${st[1]}&sort=popular`
        const name = this.trim(category)
        if (name === "人气榜") return "sort=popular"
        if (name === "最近更新") return "sort=updated"
        if (name === "最新上架") return "sort=latest"
        if (name === "随机漫画") return "random"
        for (const e of Hipmh.zoneMap) if (e[0] === name) return `category=${e[1]}&sort=updated`
        for (const e of Hipmh.statusMap) if (e[0] === name) return `status=${e[1]}&sort=popular`
        for (const e of Hipmh.tagMap) if (e[0] === name) return `tag=${e[1]}&sort=updated`
        for (const e of Hipmh.genreMap) if (e[0] === name) return `genre=${e[1]}&sort=updated`
        return ""
    }

    categoryComics = {
        load: async (category, param, options, page) => {
            const p = Math.max(1, page || 1)
            const query = this.resolveCategoryQuery(param, category)
            if (!query) throw `嬉皮漫画不支持分类「${category}」`
            if (query === "random") {
                // 站点 /random 是随机跳一本；列表形态取随机页
                // 并打乱，每次刷新都不同，不做分页
                const randomPage = 1 + Math.floor(Math.random() * 40)
                const r = await this.loadMangas("sort=updated", randomPage)
                const comics = r.comics.slice()
                for (let i = comics.length - 1; i > 0; i--) {
                    const j = Math.floor(Math.random() * (i + 1))
                    const t = comics[i]; comics[i] = comics[j]; comics[j] = t
                }
                return { comics, maxPage: p }
            }
            return this.loadMangas(query, p)
        },
        ranking: {
            options: [
                "popular-人气榜",
                "updated-最近更新",
                "latest-最新上架",
            ],
            load: async (option, page) => {
                const sort = ["popular", "updated", "latest"].includes(option)
                    ? option : "popular"
                return this.loadMangas("sort=" + sort, Math.max(1, page || 1))
            },
        },
    }

    /* ---------- 搜索 ---------- */

    search = {
        load: async (keyword, options, page) => {
            const kw = this.trim(keyword)
            if (!kw) throw "请输入搜索关键词"
            const p = Math.max(1, page || 1)
            const data = await this.getApi(
                `/v1/search?q=${encodeURIComponent(kw)}&page=${p}&page_size=20`)
            return this.parseListData(data, p)
        },
    }

    /* ---------- 详情与章节 ---------- */

    comic = {
        loadInfo: async (id) => {
            const key = this.shortMid(id)
            if (!key) throw "无法解析漫画编号，请从发现、搜索或分类页重新打开"
            if (!this._infoCache) this._infoCache = new Map()
            let entry = this._infoCache.get(key)
            if (!entry || Date.now() - entry.at > 5 * 60 * 1000) {
                const promise = this.loadInfoUncached(key)
                entry = { at: Date.now(), promise }
                this._infoCache.set(key, entry)
                if (this._infoCache.size > 20) {
                    this._infoCache.delete(this._infoCache.keys().next().value)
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
                            "嬉皮漫画详情加载超时（60 秒）：多半是接口"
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
            const apiHid = this.toApiHid(epId)
            if (!apiHid) {
                throw "无法解析章节编号，请从详情页重新打开这一话"
            }
            const data = await this.getApi(
                `/v2/chapter?hid=${encodeURIComponent(apiHid)}`)
            if (!data || data.images == null) {
                throw "这一话没有返回图片，可能是需要登录/VIP、"
                    + "已下架或站点改版"
            }
            let list
            try {
                list = typeof data.images === "string"
                    ? this.decodeChapterImages(data.images)
                    : data.images
            } catch (e) {
                throw "本章图片数据解码失败，站点可能已改版："
                    + (e && e.message ? e.message : e)
            }
            if (!Array.isArray(list)) {
                throw "这一话图片数据异常，站点可能已改版"
            }
            list = list.filter((x) => typeof x === "string" && x.length > 0)
            // 每话混入 1 张噪声占位图，按官方算法定位剔除
            const noise = this.noiseIndex(data.order_id, data.sid, list.length)
            if (noise >= 0) list.splice(noise, 1)
            const paths = []
            const seen = new Set()
            for (const p of list) {
                const path = this.imagePath(p)
                if (!path || seen.has(path)) continue
                seen.add(path)
                paths.push(path)
            }
            if (!paths.length) {
                throw "这一话没有返回图片，可能是需要登录/VIP、"
                    + "已下架或站点改版"
            }
            // 返回前探测图床：首选图床在当前网络不可达时
            // 自动换可达图床改写整章域名（宿主图片加载失败
            // 不会回调源换线，必须在源内选好）
            const host = await this.pickImageHost(paths[0], data.line)
            return { images: paths.map((p) => host + p) }
        },

        // 封面/正文图带 Referer 与移动 UA（实测无防盗链，带上更稳）
        onThumbnailLoad: async (url) => ({
            url,
            headers: {
                "Referer": this.baseUrl + "/",
                "User-Agent": Hipmh.userAgent,
            },
        }),
        onImageLoad: async (url) => ({
            url,
            headers: {
                "Referer": this.baseUrl + "/",
                "User-Agent": Hipmh.userAgent,
            },
        }),

        onClickTag: (namespace, tag) => {
            return { action: "search", keyword: tag, param: null }
        },
    }

    async loadInfoUncached(mid) {
        const data = await this.getApi(
            `/v1/manga?mid=${encodeURIComponent(mid)}`)
        if (!data || !this.trim(data.title)) {
            throw "详情接口没有返回作品信息，可能是已下架或站点改版"
        }
        const names = (arr) => (Array.isArray(arr) ? arr : [])
            .map((x) => this.trim(x && x.name)).filter(Boolean)
        const tags = {}
        const authors = names(data.authors)
        if (authors.length) tags["作者"] = authors
        const categories = names(data.categories)
        if (categories.length) tags["分区"] = categories
        const genres = names(data.genres)
        if (genres.length) tags["题材"] = genres
        const statusText = data.status === "completed" ? "已完结"
            : data.status === "ongoing" ? "连载中" : ""
        if (statusText) tags["状态"] = [statusText]
        const total = Number(data.total_chapters)
        if (Number.isFinite(total) && total > 0) {
            tags["章节"] = [`共 ${total} 话`]
        }
        const chapters = await this.fetchChapters(mid)
        return new ComicDetails({
            title: this.trim(data.title),
            cover: this.coverUrl(data.vertical_image_url || data.cover_image_url),
            description: this.trim(data.description),
            tags,
            chapters,
            subId: mid,
        })
    }

    // 章节分页拉全（per_page 上限 50）；任一页失败重试一次，
    // 仍失败则报错，不返回截断的目录
    async fetchChapters(mid) {
        const map = new Map()
        const pathFor = (p) => `/v1/manga/chapters?mid=${encodeURIComponent(mid)}`
            + `&page=${p}&per_page=${Hipmh.chapterPageSize}&order=asc`
        const first = await this.getApi(pathFor(1))
        this.appendChapters(map, first && first.items)
        let pages = Number(first && first.total_pages)
        if (!Number.isFinite(pages) || pages < 1) {
            const total = Number(first && first.total)
            pages = Number.isFinite(total) && total > 0
                ? Math.ceil(total / Hipmh.chapterPageSize) : 1
        }
        pages = Math.min(Math.floor(pages), Hipmh.chapterPageLimit)
        let page = 2
        while (page <= pages) {
            const batch = []
            for (let k = 0; k < 3 && page <= pages; k++) batch.push(page++)
            const results = await Promise.all(batch.map(async (p) => {
                try {
                    return await this.getApi(pathFor(p))
                } catch (e) {
                    return this.getApi(pathFor(p))
                }
            }))
            for (const d of results) this.appendChapters(map, d && d.items)
        }
        return map
    }

    appendChapters(map, items) {
        if (!Array.isArray(items)) return
        for (const it of items) {
            if (!it) continue
            const hid = this.trim(it.hid)
            if (!hid) continue
            const num = it.chapter_number
            let t = this.trim(it.title)
            if (num !== undefined && num !== null && num !== "") {
                if (!t) t = "第" + num + "话"
                else if (!t.startsWith(String(num))) t = "第" + num + "话 " + t
            }
            map.set(hid, t || "章节")
        }
    }

    // 图片条目 -> 路径（含 query），图床域名单独选
    imagePath(u) {
        const s = this.trim(u)
        if (!s) return ""
        const m = /^(?:https?:)?\/\/[^/]+(\/.*)$/i.exec(s)
        if (m) return m[1]
        return s.startsWith("/") ? s : "/" + s
    }

    get selectedImageLine() {
        const picked = this.loadSetting("imageLine")
        return (picked === "1" || picked === "2") ? picked : "auto"
    }

    // 记住的成功图床（v2 key：1.0.1 用 1 字节探测记下的
    // tx-1 记录不可信，版本化后旧记录自动失效重探）
    rememberedImageHost() {
        const line = this.selectedImageLine
        if (this._goodImageHost && this._goodImageFor === line) {
            return this._goodImageHost
        }
        try {
            const last = this.loadData("_last_good_image_host_v2")
            const lastFor = this.loadData("_last_good_image_host_v2_for")
            if (typeof last === "string"
                && Object.values(Hipmh.imageHosts).includes(last)
                && lastFor === line) {
                return last
            }
        } catch (e) { /* 读不到就重新探测 */ }
        return ""
    }

    rememberImageHost(host) {
        this._goodImageHost = host
        this._goodImageFor = this.selectedImageLine
        this._goodImageAt = Date.now()
        try {
            this.saveData("_last_good_image_host_v2", host)
            this.saveData("_last_good_image_host_v2_for", this.selectedImageLine)
        } catch (e) { /* 记不住不影响本次使用 */ }
    }

    // 候选图床：CF 图床排在 TX 前（对 VPN 出口更友好，
    // 实测同路径互通 206），TX 作备用，s1 两图床垫后
    // （对 tx 路径回 404，探测自动跳过）。手动选线路
    // 也参与同一竞速，慢的自然落败、失败自动换。
    candidateImageHosts(line) {
        const preferred = Hipmh.imageHosts[Number(line)]
        return [...new Set([
            Hipmh.imageHosts[2],
            Hipmh.imageHosts[1],
            preferred,
            Hipmh.imageHosts["2s"],
            Hipmh.imageHosts[9],
        ].filter(Boolean))]
    }

    // 单图床探测：首图大 Range（前 256KB）模拟宿主整图
    // 下载。1 字节探测会被「小请求通、整图超时」的图床
    // 骗过（真机 tx-1 即如此）；这里要求校验量下完，并
    // 按实测吞吐估算整图耗时，估算超过宿主图片管线
    // 30 秒总超时的安全线（18 秒）判不可用。
    static probeBytes = 262144
    static probeMaxFullMs = 18000

    async _probeImageHost(host, path, timeoutMs) {
        let res
        let timer
        const startedAt = Date.now()
        try {
            res = await Promise.race([
                Network.get(host + path, {
                    "Referer": this.baseUrl + "/",
                    "User-Agent": Hipmh.userAgent,
                    "Range": `bytes=0-${Hipmh.probeBytes - 1}`,
                }),
                new Promise((_, reject) => {
                    timer = setTimeout(() => reject(new Error(
                        `下载校验量超时（${Math.round(timeoutMs / 1000)} 秒未下完 `
                        + `${Math.round(Hipmh.probeBytes / 1024)}KB）`)),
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
        const headers = {}
        for (const [k, v] of Object.entries(res.headers || {})) {
            headers[k.toLowerCase()] = String(v)
        }
        const type = headers["content-type"] || ""
        if (type && !/^image\//i.test(type)) {
            throw `返回的不是图片（${type}）`
        }
        const range = /\/(\d+)\s*$/.exec(headers["content-range"] || "")
        const total = range ? Number(range[1]) : 0
        const received = Number(headers["content-length"])
            || (typeof res.body === "string" ? res.body.length : 0)
        if (total > 0 && total <= 128) throw "返回的是占位小图"
        if (!total && received > 0 && received <= 128) {
            throw "返回的是占位小图"
        }
        // 吞吐估算：已下完整个校验量（或整图）才有资格胜出；
        // 按当前速度整图预计超过安全线，整章大概率逐页超时
        if (total > received && received > 0) {
            const estFullMs = elapsed * total / received
            if (estFullMs > Hipmh.probeMaxFullMs) {
                throw `下载太慢（${Math.round(received / 1024)}KB 用了 `
                    + `${(elapsed / 1000).toFixed(1)} 秒，整图预计 `
                    + `${Math.round(estFullMs / 1000)} 秒）`
            }
        } else if (!total && received > 0
            && received < Hipmh.probeBytes
            && received / elapsed < 16) {
            // 无总长信息且吞吐低于 16KB/s：整图必超时
            throw `下载太慢（吞吐约 ${Math.round(received / elapsed)}KB/s）`
        }
        return host
    }

    // 选图床：本实例刚验证过的图床 10 分钟内直接用；
    // 否则候选同时竞速大 Range 探测（单图床 8 秒、总
    // 上限 10 秒），谁先下完校验量谁胜并记住。不错峰：
    // 错峰会让慢图床靠小请求先回抢先被选中。
    async pickImageHost(firstPath, line) {
        const hosts = this.candidateImageHosts(line)
        const remembered = this.rememberedImageHost()
        if (remembered && this._goodImageHost === remembered
            && Date.now() - (this._goodImageAt || 0) < 10 * 60 * 1000) {
            return remembered
        }
        const deadline = Date.now() + 10000
        const errors = []
        const pending = new Map()
        for (const host of hosts) {
            const remain = deadline - Date.now()
            const p = this._probeImageHost(
                host, firstPath, Math.max(1000, Math.min(8000, remain)))
                .then(() => ({ ok: true }),
                    (e) => ({ ok: false, error: String(e) }))
            pending.set(host, p)
        }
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
                return r.host
            }
            errors.push(`${r.host.replace("https://", "")} ${r.error}`)
        }
        throw "嬉皮漫画图片加载失败：已自动尝试 "
            + `${hosts.length} 个图床均不可用`
            + (errors.length ? `（${errors.join("；")}）` : "")
            + "。多半是当前 VPN 出口拦截或拖慢了图床，"
            + "可换地区节点或关 VPN 后重试"
    }

    /* ---------- 章节 hid 与图片载荷解码（协议复现） ---------- */

    // 前端 hid: b64u("m:{mangaId}-c:{chapterId}") + "-" + b64u("{mangaId}:{num}.00")
    // 图片 API: b64u("c:{chapterId}") + "-" + 同尾段
    // '-' 既是分隔符也是编码字符，逐位置试切校验明文形态
    toApiHid(epId) {
        let s = this.trim(epId)
        if (!s) return ""
        const hit = /\/chapter\/([^/?#]+)/.exec(s)
        if (hit) s = hit[1]
        if (!/^[A-Za-z0-9_-]+$/.test(s)) return ""
        let apiOnly = ""
        for (let k = 1; k < s.length - 1; k++) {
            if (s.charAt(k) !== "-") continue
            const head = this.b64urlDecode(s.substring(0, k))
            if (!head) continue
            const tail = this.b64urlDecode(s.substring(k + 1))
            if (!tail || !/^\d+:\d+(\.\d+)?$/.test(tail)) continue
            const m = /^m:(\d+)-c:(\d+)$/.exec(head)
            if (m) return this.b64urlEncode("c:" + m[2]) + "-" + s.substring(k + 1)
            if (/^c:\d+$/.test(head)) apiOnly = s
        }
        return apiOnly
    }

    static alphaOrig = "_-9876543210abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ"
    static alphaStd = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_"
    static b64Std = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/"
    static noiseK1 = 2654435761
    static noiseK2 = 2246822507

    decodeChapterImages(payload) {
        const text = this.b64ToUtf8(
            this.unmapAlphabet(this.unreverseBlocks(this.unshufflePayload(payload))))
        const parsed = JSON.parse(text)
        if (!Array.isArray(parsed)) throw new Error("载荷不是数组")
        return parsed
    }

    // 去 3 字符前缀、2 字符后缀，按 a/b/c 三段重排还原
    unshufflePayload(payload) {
        if (typeof payload !== "string") throw new Error("载荷类型错误")
        if (!payload.startsWith("qM9") || !payload.endsWith("Z7")) {
            throw new Error("载荷头尾不匹配")
        }
        const body = payload.substring(3, payload.length - 2)
        const n = body.length - 2 - 3
        if (n <= 0) throw new Error("载荷过短")
        const a = Math.floor(n / 3)
        const b = Math.floor((n - a) / 2)
        const c = n - a - b
        const p1 = body.substring(0, b)
        const sep = body.substring(b, b + 2)
        const p2 = body.substring(b + 2, b + 2 + c)
        const suf = body.substring(b + 2 + c, b + 2 + c + 3)
        const p4 = body.substring(b + 2 + c + 3)
        if (sep !== "Vx" || suf !== "pL0" || p4.length !== a) {
            throw new Error("载荷分段校验失败")
        }
        return p4 + p1 + p2
    }

    // 以 7 字符为块，奇数块逐块反转
    unreverseBlocks(s) {
        let out = ""
        for (let i = 0, k = 0; i < s.length; i += 7, k++) {
            const chunk = s.substring(i, i + 7)
            out += (k % 2) ? chunk.split("").reverse().join("") : chunk
        }
        return out
    }

    unmapAlphabet(s) {
        let out = ""
        for (let i = 0; i < s.length; i++) {
            const idx = Hipmh.alphaOrig.indexOf(s.charAt(i))
            if (idx < 0) throw new Error("载荷含未知字符")
            out += Hipmh.alphaStd.charAt(idx)
        }
        return out
    }

    b64ToUtf8(s) {
        const bytes = this.base64ToBytes(s)
        if (!bytes) throw new Error("base64 解码失败")
        let out = ""
        let i = 0
        while (i < bytes.length) {
            const b1 = bytes[i]
            if (b1 < 0x80) { out += String.fromCharCode(b1); i += 1 }
            else if (b1 >= 0xc0 && b1 < 0xe0) {
                out += String.fromCharCode(((b1 & 0x1f) << 6) | (bytes[i + 1] & 0x3f)); i += 2
            } else if (b1 >= 0xe0 && b1 < 0xf0) {
                out += String.fromCharCode(((b1 & 0x0f) << 12)
                    | ((bytes[i + 1] & 0x3f) << 6) | (bytes[i + 2] & 0x3f)); i += 3
            } else {
                const cp = ((b1 & 0x07) << 18) | ((bytes[i + 1] & 0x3f) << 12)
                    | ((bytes[i + 2] & 0x3f) << 6) | (bytes[i + 3] & 0x3f)
                const v = cp - 0x10000
                out += String.fromCharCode(0xd800 + (v >> 10))
                    + String.fromCharCode(0xdc00 + (v & 0x3ff))
                i += 4
            }
        }
        return out
    }

    base64ToBytes(str) {
        const s = String(str == null ? "" : str).replace(/-/g, "+").replace(/_/g, "/")
        const out = []
        for (let i = 0; i < s.length; i += 4) {
            const c1 = Hipmh.b64Std.indexOf(s.charAt(i))
            const c2 = (i + 1 < s.length) ? Hipmh.b64Std.indexOf(s.charAt(i + 1)) : -1
            if (c1 < 0 || c2 < 0) return null
            const c3 = (i + 2 < s.length) ? Hipmh.b64Std.indexOf(s.charAt(i + 2)) : -1
            const c4 = (i + 3 < s.length) ? Hipmh.b64Std.indexOf(s.charAt(i + 3)) : -1
            out.push(((c1 << 2) | (c2 >> 4)) & 0xff)
            if (c3 >= 0) out.push((((c2 & 15) << 4) | (c3 >> 2)) & 0xff)
            if (c4 >= 0) out.push((((c3 & 3) << 6) | c4) & 0xff)
        }
        return out
    }

    b64urlEncode(str) {
        const s = String(str == null ? "" : str)
        let out = ""
        for (let i = 0; i < s.length; i += 3) {
            const b1 = s.charCodeAt(i) & 0xff
            const has2 = i + 1 < s.length
            const has3 = i + 2 < s.length
            const b2 = has2 ? (s.charCodeAt(i + 1) & 0xff) : 0
            const b3 = has3 ? (s.charCodeAt(i + 2) & 0xff) : 0
            out += Hipmh.b64Std.charAt(b1 >> 2)
            out += Hipmh.b64Std.charAt(((b1 & 3) << 4) | (b2 >> 4))
            if (has2) out += Hipmh.b64Std.charAt(((b2 & 15) << 2) | (b3 >> 6))
            if (has3) out += Hipmh.b64Std.charAt(b3 & 63)
        }
        return out.replace(/\+/g, "-").replace(/\//g, "_")
    }

    // 只接受纯 ASCII 明文的 base64url（本站明文均为 ASCII）
    b64urlDecode(str) {
        const bytes = this.base64ToBytes(str)
        if (!bytes) return null
        let out = ""
        for (let i = 0; i < bytes.length; i++) {
            if (bytes[i] > 127) return null
            out += String.fromCharCode(bytes[i])
        }
        return out
    }

    // 噪声图定位（官方算法等价实现，16 位分肢模拟 64 位乘法）
    noiseIndex(orderId, sid, count) {
        if (!count || count <= 0) return -1
        const m = this.toU32(orderId)
        const g = this.toU32(sid)
        if (m === null || g === null) return -1
        const L = this.mulU32toU64(g, Hipmh.noiseK1)
        const V = this.mulU32toU64(count >>> 0, Hipmh.noiseK2)
        const xHi = (L[0] ^ V[0]) >>> 0
        const xLo = (L[1] ^ V[1]) >>> 0
        const two32 = 4294967296 % count
        const b = (((xHi % count) * two32) % count + (xLo % count)) % count
        const h = (m ^ b) >>> 0
        return h >= count ? -1 : h
    }

    toU32(v) {
        if (v === null || v === undefined || v === "") return null
        const n = Number(v)
        if (!Number.isFinite(n) || n < 0 || n > 4294967295) return null
        return Math.floor(n) >>> 0
    }

    mulU32toU64(a, b) {
        const aLo = a % 65536
        const aHi = Math.floor(a / 65536)
        const bLo = b % 65536
        const bHi = Math.floor(b / 65536)
        const ll = aLo * bLo
        const lh = aLo * bHi + aHi * bLo
        const hh = aHi * bHi
        let low = ll + (lh % 65536) * 65536
        const carry = Math.floor(low / 4294967296)
        low = low % 4294967296
        const high = (hh + Math.floor(lh / 65536) + carry) % 4294967296
        return [high, low]
    }

    /* ---------- 链接识别与设置 ---------- */

    link = {
        domains: ["m.hipmh.com", "hipmh.com", "www.hipmh.com"],
        linkToId: (url) => {
            const s = String(url == null ? "" : url)
            const m = /\/works\/([^/?#]+)/.exec(s)
            if (m) return this.shortMid(m[1])
            const c = /\/chapter\/([^/?#]+)/.exec(s)
            return c ? c[1] : null
        },
    }

    settings = {
        siteHost: {
            title: "站点域名",
            type: "select",
            options: Hipmh.siteHosts.map((host) => ({ value: host, text: host })),
            default: Hipmh.defaultSiteHost,
        },
        apiHost: {
            title: "接口域名（失败自动切换）",
            type: "select",
            options: Hipmh.apiHosts.map((host) => ({ value: host, text: host })),
            default: Hipmh.defaultApiHost,
        },
        imageLine: {
            title: "图片线路（不可达自动换图床）",
            type: "select",
            options: [
                { value: "auto", text: "自动（CF 图床优先探测）" },
                { value: "1", text: "线路1优先" },
                { value: "2", text: "线路2优先" },
            ],
            default: "auto",
        },
    }
}
