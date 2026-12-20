/**
 * 拷贝漫画源（漫读自维护源库）
 *
 * 接口参考：Venera 官方源库 venera-configs 的 copy_manga.js（v1.4.3，
 * https://cdn.jsdelivr.net/gh/venera-app/venera-configs@main/index.json），
 * 核对了域名、请求头签名与各接口路径；本文件为重新实现的版本，未整段照抄。
 *
 * 与官方源的主要差异：
 * - init() 不发网络请求、不改写 settings.base_url，域名默认值不会被覆盖成
 *   空值拼出 https://null/（历史 bug）；apiUrl 对空/"null"/带协议头的设置
 *   做归一化并回退默认域名。
 * - 详情与章节分组顺序请求（官方用 Promise.all 并行，容易互相触发 210 限流）。
 * - 限流（210）/地区封锁（403）/未登录（401）/已下架（404）等响应统一抛
 *   中文可读报错，不静默空白。210 的等待重试由漫读宿主层处理，源里不做
 *   复杂的节流工程。
 * - key 沿用官方源的 "copy_manga"：从官方源换到本源时，书架里已有的书、
 *   阅读进度和源设置按 key 匹配，不会丢；代价是两个源不能同时装（后装的
 *   会作为更新替换先装的）。
 *
 * 未实现：账号登录、收藏同步、评论（漫读宿主暂未使用这些接口）。
 */
class CopyManga extends ComicSource {
    name = "拷贝漫画"

    key = "copy_manga"

    version = "1.0.0"

    minAppVersion = "1.6.0"

    // 源更新地址
    url = "https://cdn.jsdelivr.net/gh/aaa0820/manga-reader-sources@main/copymanga.js"

    description = "拷贝漫画（漫读自维护版）"

    static defaultApiHost = "api.copy2000.online"

    static defaultRegion = "0"

    static defaultImageQuality = "1500"

    // 主题分类名 -> 接口 theme 参数（接口数据，参考官方源核对）
    static themeParams = {
        "全部": "", "愛情": "aiqing", "歡樂向": "huanlexiang", "冒險": "maoxian",
        "奇幻": "qihuan", "百合": "baihe", "校园": "xiaoyuan", "科幻": "kehuan",
        "東方": "dongfang", "耽美": "danmei", "生活": "shenghuo", "格鬥": "gedou",
        "轻小说": "qingxiaoshuo", "悬疑": "xuanyi", "其他": "qita", "神鬼": "shengui",
        "职场": "zhichang", "TL": "teenslove", "萌系": "mengxi", "治愈": "zhiyu",
        "長條": "changtiao", "四格": "sige", "节操": "jiecao", "舰娘": "jianniang",
        "竞技": "jingji", "搞笑": "gaoxiao", "伪娘": "weiniang", "热血": "rexue",
        "励志": "lizhi", "性转换": "xingzhuanhuan", "彩色": "COLOR", "後宮": "hougong",
        "美食": "meishi", "侦探": "zhentan", "AA": "aa", "音乐舞蹈": "yinyuewudao",
        "魔幻": "mohuan", "战争": "zhanzheng", "历史": "lishi", "异世界": "yishijie",
        "惊悚": "jingsong", "机战": "jizhan", "都市": "dushi", "穿越": "chuanyue",
        "恐怖": "kongbu", "C100": "comiket100", "重生": "chongsheng", "C99": "comiket99",
        "C101": "comiket101", "C97": "comiket97", "C96": "comiket96", "生存": "shengcun",
        "宅系": "zhaixi", "武侠": "wuxia", "C98": "C98", "C95": "comiket95",
        "FATE": "fate", "转生": "zhuansheng", "無修正": "Uncensored", "仙侠": "xianxia",
        "LoveLive": "loveLive"
    }

    init() {
        // 作者名 -> path_word，详情页点作者标签搜索时用
        this.authorPathWords = {}
        this._reqIdCache = { value: "", at: 0 }
    }

    /* ---------- 设置与域名 ---------- */

    get apiUrl() {
        let host = this.loadSetting("base_url")
        if (typeof host !== "string") host = ""
        host = host.trim()
            .replace(/^https?:\/\//i, "")
            .replace(/\/.*$/, "")
        // 空值、被旧版写坏的 "null"/"undefined" 一律回退默认域名，
        // 绝不拼出 https://null/
        if (!host || host === "null" || host === "undefined" || !host.includes(".")) {
            host = CopyManga.defaultApiHost
        }
        return "https://" + host
    }

    get region() {
        const v = this.loadSetting("region")
        return v === "1" || v === "0" ? v : CopyManga.defaultRegion
    }

    get imageQuality() {
        const v = this.loadSetting("image_quality")
        return ["800", "1200", "1500"].includes(v) ? v : CopyManga.defaultImageQuality
    }

    /* ---------- 请求头与签名 ---------- */

    // 设备标识：首次生成后存源数据里，之后复用（与官方源同思路）
    _persisted(key, generate) {
        let v = this.loadData(key)
        if (!v) {
            v = generate()
            this.saveData(key, v)
        }
        return v
    }

    get headers() {
        const now = new Date()
        const pad = (n) => String(n).padStart(2, "0")
        const ts = String(Math.floor(now.getTime() / 1000))
        // 拷贝 App 的公开签名密钥（官方源中同样公开），对时间戳做 HMAC-SHA256
        const secret = "M2FmMDg1OTAzMTEwMzJlZmUwNjYwNTUwYTA1NjNhNTM="
        const signature = Convert.hmacString(
            Convert.decodeBase64(secret),
            Convert.encodeUtf8(ts),
            "sha256"
        )
        const rand = (n) => {
            const chars = "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789"
            let s = ""
            for (let i = 0; i < n; i++) s += chars.charAt(randomInt(0, chars.length - 1))
            return s
        }
        return {
            "User-Agent": "COPY/3.0.6",
            "source": "copyApp",
            "deviceinfo": this._persisted("_deviceinfo",
                () => `${randomInt(1000000, 9999999)}V-${randomInt(1000, 9999)}`),
            "dt": `${now.getFullYear()}.${pad(now.getMonth() + 1)}.${pad(now.getDate())}`,
            "platform": "3",
            "referer": "com.copymanga.app-3.0.6",
            "version": "3.0.6",
            "device": this._persisted("_device", () => {
                const letter = () => String.fromCharCode(65 + randomInt(0, 25))
                const digit = () => String(randomInt(0, 9))
                return letter() + letter() + digit() + letter() + "."
                    + digit() + digit() + digit() + digit() + digit() + digit() + "."
                    + digit() + digit() + digit()
            }),
            "pseudoid": this._persisted("_pseudoid", () => rand(16)),
            "Accept": "application/json",
            "region": this.region,
            "authorization": "Token",
            "umstring": "b4c89ca4104ea9a97750314d791520ac",
            "x-auth-timestamp": ts,
            "x-auth-signature": signature,
        }
    }

    // 大陆线路（region=1）时接口要求带 request_id；海外线路不需要。
    // 60 秒内复用同一个，避免每个请求都多打一次。
    async requestId() {
        if (this.region === "0") return ""
        const cache = this._reqIdCache || (this._reqIdCache = { value: "", at: 0 })
        if (cache.value && Date.now() - cache.at < 60000) return cache.value
        try {
            const res = await Network.get(
                "https://marketing.aiacgn.com/api/v2/adopr/query3/?format=json&ident=200100001",
                this.headers
            )
            if (res.status === 200) {
                const id = JSON.parse(res.body)?.results?.request_id
                if (id) {
                    cache.value = id
                    cache.at = Date.now()
                    return id
                }
            }
        } catch (e) { /* 拿不到就空着发，接口报错时会走中文提示 */ }
        return ""
    }

    /* ---------- 通用请求与报错 ---------- */

    async getJson(path) {
        let res
        try {
            res = await Network.get(this.apiUrl + path, this.headers)
        } catch (e) {
            // 宿主层对 210 等待重试后仍限流会抛中文错误，原样透传
            throw e instanceof Error ? e.message : String(e)
        }
        if (res.status === 210) {
            throw "拷贝漫画限流（210）：请求太频繁，请等一两分钟再重试，期间别反复刷新"
        }
        if (res.status === 401) {
            throw "拷贝漫画要求登录（401）：该内容可能需要账号，或登录状态已失效"
        }
        if (res.status === 403) {
            throw "拷贝漫画拒绝访问（403）：多为站点按 IP 地区封锁，可关 VPN/换网络地区，"
                + "或在源设置里切换 CDN 线路/换 API 域名后重试"
        }
        if (res.status === 404) {
            throw "拷贝漫画找不到该内容（404）：可能已下架或链接失效"
        }
        if (res.status !== 200) {
            throw `拷贝漫画接口异常（HTTP ${res.status}），可稍后重试或在源设置里换 API 域名`
        }
        let data
        try {
            data = JSON.parse(res.body)
        } catch (e) {
            throw "拷贝漫画返回了无法解析的数据，可能是站点改版或当前网络被拦截"
        }
        if (!data || data.results == null) {
            const msg = data && typeof data.message === "string" ? data.message : ""
            throw "拷贝漫画返回了空数据" + (msg ? `（站点提示：${msg}）` : "")
                + "。可能是内容已下架、需要登录，或当前网络地区被限制"
        }
        return data.results
    }

    // 接口里漫画对象有时包一层 {comic: {...}}，有时直接是本体
    parseComic(item) {
        const c = item && item.comic ? item.comic : item
        if (!c || !c.path_word) return null
        const authors = Array.isArray(c.author) ? c.author.map((a) => a && a.name).filter(Boolean) : []
        return new Comic({
            id: c.path_word,
            title: c.name || "",
            subTitle: authors.join(" / ") || undefined,
            cover: c.cover || undefined,
            tags: Array.isArray(c.theme) ? c.theme.map((t) => t && t.name).filter(Boolean) : [],
            description: c.datetime_updated || undefined,
        })
    }

    parseList(results, pageSize) {
        const list = Array.isArray(results.list) ? results.list : []
        const comics = list.map((item) => this.parseComic(item)).filter(Boolean)
        const total = typeof results.total === "number" ? results.total : comics.length
        return {
            comics,
            maxPage: Math.max(1, Math.ceil(total / pageSize)),
        }
    }

    /* ---------- 发现页 ---------- */

    explore = [
        {
            title: "拷贝漫画",
            type: "singlePageWithMultiPart",
            load: async () => {
                const r = await this.getJson("/api/v3/h5/homeIndex")
                const sections = [
                    ["推荐", r.recComics && r.recComics.list],
                    ["热门", r.hotComics],
                    ["最新", r.newComics],
                    ["完结", r.finishComics && r.finishComics.list],
                    ["今日排行", r.rankDayComics && r.rankDayComics.list],
                    ["本周排行", r.rankWeekComics && r.rankWeekComics.list],
                    ["本月排行", r.rankMonthComics && r.rankMonthComics.list],
                ]
                const out = {}
                for (const [title, list] of sections) {
                    if (!Array.isArray(list)) continue
                    const comics = list.map((item) => this.parseComic(item)).filter(Boolean)
                    if (comics.length) out[title] = comics
                }
                if (!Object.keys(out).length) {
                    throw "拷贝漫画首页没有返回任何内容，可能是站点改版或当前网络地区被限制"
                }
                return out
            },
        },
    ]

    /* ---------- 分类与排行 ---------- */

    category = {
        title: "拷贝漫画",
        enableRankingPage: false,
        parts: [
            {
                name: "拷贝漫画",
                type: "fixed",
                categories: ["排行"],
                categoryParams: ["ranking"],
                itemType: "category",
            },
            {
                name: "主题",
                type: "fixed",
                categories: Object.keys(CopyManga.themeParams),
                categoryParams: Object.values(CopyManga.themeParams),
                itemType: "category",
            },
        ],
    }

    categoryComics = {
        load: async (category, param, options, page) => {
            const offset = (Math.max(1, page) - 1) * 30
            const opts = Array.isArray(options) ? options : []
            let path
            if (category === "排行" || param === "ranking") {
                const audience = opts[0] === "female" ? "female" : "male"
                const dateType = ["day", "week", "month", "total"].includes(opts[1]) ? opts[1] : "day"
                path = `/api/v3/ranks?limit=30&offset=${offset}&_update=true&type=1`
                    + `&audience_type=${audience}&date_type=${dateType}`
            } else {
                const theme = param != null && param !== ""
                    ? param
                    : (CopyManga.themeParams[category] || "")
                // 排序选项用无连字符的 token（宿主按 "-" 切选项值，
                // "-datetime_updated" 这类值会被切坏），这里再映射回接口参数
                const orderingMap = {
                    desc_time: "-datetime_updated",
                    asc_time: "datetime_updated",
                    desc_popular: "-popular",
                    asc_popular: "popular",
                }
                const ordering = orderingMap[String(opts[1] || "").replace(/^\*/, "")]
                    || "-datetime_updated"
                const top = ["japan", "korea", "west", "finish"].includes(opts[0]) ? opts[0] : ""
                path = `/api/v3/comics?limit=30&offset=${offset}&ordering=${ordering}`
                    + `&theme=${encodeURIComponent(theme)}&top=${top}`
            }
            return this.parseList(await this.getJson(path), 30)
        },
        optionList: [
            {
                options: ["-全部", "japan-日漫", "korea-韩漫", "west-美漫", "finish-已完结"],
                showWhen: Object.keys(CopyManga.themeParams),
            },
            {
                options: [
                    "*desc_time-时间倒序",
                    "asc_time-时间正序",
                    "*desc_popular-热度倒序",
                    "asc_popular-热度正序",
                ],
                showWhen: Object.keys(CopyManga.themeParams),
            },
            {
                options: ["male-男频", "female-女频"],
                showWhen: ["排行"],
            },
            {
                options: ["day-上升最快", "week-最近7天", "month-最近30天", "total-总榜单"],
                showWhen: ["排行"],
            },
        ],
    }

    /* ---------- 搜索 ---------- */

    search = {
        load: async (keyword, options, page) => {
            const offset = (Math.max(1, page) - 1) * 30
            const kw = String(keyword || "").trim()
            // 详情页点作者标签会传 "作者:名字"，且本源记过该作者的 path_word
            if (kw.startsWith("作者:")) {
                const author = kw.slice("作者:".length).trim()
                const pathWord = this.authorPathWords && this.authorPathWords[author]
                if (pathWord) {
                    const path = `/api/v3/comics?limit=30&offset=${offset}`
                        + `&ordering=-datetime_updated&author=${encodeURIComponent(pathWord)}`
                    return this.parseList(await this.getJson(path), 30)
                }
            }
            const qType = options && ["name", "author", "local"].includes(options[0])
                ? options[0] : ""
            // "webAPI" 是官方源的旧设置值，迁移过来的设置也认
            const searchApi = this.loadSetting("search_api")
            const base = searchApi === "web" || searchApi === "webAPI"
                ? "/api/kb/web/searchb/comics"
                : "/api/v3/search/comic"
            const path = `${base}?limit=30&offset=${offset}`
                + `&q=${encodeURIComponent(kw)}&q_type=${qType}`
            return this.parseList(await this.getJson(path), 30)
        },
        optionList: [
            {
                type: "select",
                options: ["-全部", "name-名称", "author-作者", "local-汉化组"],
                label: "搜索选项",
            },
        ],
    }

    /* ---------- 详情与章节 ---------- */

    comic = {
        loadInfo: async (id) => {
            const reqId = await this.requestId()
            const r = await this.getJson(
                `/api/v3/comic2/${encodeURIComponent(id)}?in_mainland=true`
                + `&request_id=${encodeURIComponent(reqId)}&platform=3`
            )
            const c = r.comic
            if (!c) {
                throw "拷贝漫画没有返回这本漫画的详情，可能已下架"
            }
            const authors = Array.isArray(c.author) ? c.author : []
            if (!this.authorPathWords) this.authorPathWords = {}
            if (Object.keys(this.authorPathWords).length > 100) this.authorPathWords = {}
            for (const a of authors) {
                if (a && a.name && a.path_word) this.authorPathWords[a.name] = a.path_word
            }
            const chapters = await this.loadChapterGroups(id, r.groups || {})
            return new ComicDetails({
                title: c.name || "",
                cover: c.cover || undefined,
                description: c.brief || undefined,
                tags: {
                    "作者": authors.map((a) => a && a.name).filter(Boolean),
                    "更新": c.datetime_updated ? [c.datetime_updated] : [],
                    "标签": Array.isArray(c.theme)
                        ? c.theme.map((t) => t && t.name).filter(Boolean) : [],
                    "状态": c.status && c.status.display ? [c.status.display] : [],
                },
                chapters,
                subId: c.uuid,
            })
        },

        loadEp: async (comicId, epId) => {
            const reqId = await this.requestId()
            const r = await this.getJson(
                `/api/v3/comic/${encodeURIComponent(comicId)}/chapter2/${encodeURIComponent(epId)}`
                + `?in_mainland=true&request_id=${encodeURIComponent(reqId)}`
            )
            const chapter = r.chapter || {}
            const contents = Array.isArray(chapter.contents) ? chapter.contents : []
            let urls = contents.map((item) => item && item.url).filter(Boolean)
            if (!urls.length) {
                throw "这一章没有返回图片，可能是付费/需要登录、已下架，或站点改版"
            }
            // 按设置的图片质量改写图床 URL（...c1500x.webp 形式）
            urls = urls.map((u) =>
                u.replace(/([./])c\d+x\.[a-zA-Z]+$/, `$1c${this.imageQuality}x.webp`))
            // contents 顺序被打乱过，words[i] 是第 i 张图的真实位置
            const words = Array.isArray(chapter.words) ? chapter.words : null
            if (words && words.length === urls.length
                && words.every((w) => Number.isInteger(w) && w >= 0 && w < urls.length)) {
                const ordered = new Array(urls.length)
                urls.forEach((u, i) => { ordered[words[i]] = u })
                if (ordered.every(Boolean)) urls = ordered
            }
            return { images: urls }
        },

        // 拷贝图床不需要防盗链请求头，封面和正文图直接加载即可
        onThumbnailLoad: async (url) => ({ url }),
        onImageLoad: async (url) => ({ url }),

        onClickTag: (namespace, tag) => {
            if (namespace === "标签") {
                return { action: "category", keyword: tag, param: null }
            }
            if (namespace === "作者") {
                return { action: "search", keyword: `作者:${tag}`, param: null }
            }
            throw "不支持按这类标签检索"
        },
    }

    // 章节按分组返回；每组分页拉全（每页 100）。分组顺序请求，
    // 避免并行请求互相触发 210 限流。
    async loadChapterGroups(comicId, groups) {
        const keys = Object.keys(groups)
        if (!keys.length) {
            throw "拷贝漫画没有返回章节列表，可能已下架或需要登录"
        }
        const byGroup = new Map()
        for (const key of keys) {
            const group = groups[key] || {}
            const pathWord = group.path_word || key
            const eps = new Map()
            let offset = 0
            let total = Infinity
            while (offset < total) {
                const reqId = await this.requestId()
                const r = await this.getJson(
                    `/api/v3/comic/${encodeURIComponent(comicId)}/group/${encodeURIComponent(pathWord)}`
                    + `/chapters?limit=100&offset=${offset}&in_mainland=true`
                    + `&request_id=${encodeURIComponent(reqId)}`
                )
                const list = Array.isArray(r.list) ? r.list : []
                for (const e of list) {
                    if (e && e.uuid) eps.set(e.uuid, e.name || "")
                }
                total = typeof r.total === "number" ? r.total : eps.size
                if (!list.length) break
                offset += list.length
            }
            byGroup.set(group.name || key, eps)
        }
        // 只有一个分组时直接给章节 Map，宿主不用再拼分组名前缀
        if (byGroup.size === 1) return byGroup.values().next().value
        return byGroup
    }

    /* ---------- 源设置 ---------- */

    settings = {
        base_url: {
            title: "API 域名",
            type: "input",
            validator: "^[a-zA-Z0-9.-]+\\.[a-zA-Z]{2,}$",
            default: CopyManga.defaultApiHost,
        },
        region: {
            title: "CDN 线路",
            type: "select",
            options: [
                { value: "0", text: "海外线路" },
                { value: "1", text: "大陆线路" },
            ],
            default: CopyManga.defaultRegion,
        },
        image_quality: {
            title: "图片质量",
            type: "select",
            options: [
                { value: "800", text: "低 (800)" },
                { value: "1200", text: "中 (1200)" },
                { value: "1500", text: "高 (1500)" },
            ],
            default: CopyManga.defaultImageQuality,
        },
        search_api: {
            title: "搜索方式",
            type: "select",
            options: [
                { value: "base", text: "基础 API" },
                { value: "web", text: "网页端 API" },
            ],
            default: "base",
        },
        clear_device_info: {
            title: "清除设备信息",
            type: "callback",
            buttonText: "点击清除",
            callback: () => {
                this.deleteData("_deviceinfo")
                this.deleteData("_device")
                this.deleteData("_pseudoid")
            },
        },
    }
}
