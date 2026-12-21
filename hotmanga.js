/**
 * 热辣漫画源（漫读自维护源库）
 *
 * 接口参考：Venera 官方源 hot_manga.js v1.0.0
 * （venera-app/venera-configs）核对的站点协议，
 * 2026-12-21 本机真实接口复测；本文件为重新实现
 * 的版本，未整段照抄。Mihon/keiyoushi 无热辣漫画
 * 扩展（仅有源请求）。
 *
 * 协议要点（实测）：
 * - API https://api.2024manga.com/api/v3/，与拷贝
 *   漫画同后端；api.manga2024/2025/2026.com 同接口
 *   可用作备用（api.2025/2026manga.com 连接被断）。
 * - 首页 h5/homeIndex；排行 ranks；主题 comics?
 *   theme=；主页分区 h5/homeIndex/comics?top=；
 *   搜索 search/comic；详情 comic2/{path_word}；
 *   章节 comic/{id}/group/{group}/chapters 分页；
 *   正文 comic/{id}/chapter/{uuid}，contents[].url
 *   为 mangafunb.fun 图床 webp，无互通备用图床
 *   （子域换字母 404），实测无防盗链。
 * - 游客可读发现/分类/排行/搜索/详情/正文（实测）；
 *   登录 POST /api/v3/login（username + base64(密码
 *   -salt) + salt），token 存 saveData "token" 与
 *   官方源兼容，请求带 Authorization: Token。
 *
 * 与官方源的主要差异：
 * - key 沿用官方的 "hot_manga"：换源保留书架/进度/
 *   设置/token，不能与官方版同时装。作品 id 为
 *   path_word、章节 key 为 uuid，与官方一致。
 * - 发现页免费更新/免费周排行/付费更新/付费周排行，
 *   不设「推荐」分区；分类含排行/主题/主页分区。
 * - API 四域名错峰竞速（首选立即发、2.5 秒没回来发
 *   备用、单请求 12 秒、总上限 25 秒），成功域名记住；
 *   base_url 设置与官方兼容（输入框），默认可用不用切。
 * - 正文返回前用首图 256KB 大 Range 探测请求头组合
 *   并按吞吐判可用，403 自动换组合，胜出记住，
 *   正文/封面共用；图片质量设置与官方兼容。
 * - 详情 5 分钟缓存 + 60 秒中文超时报错；210 限流/
 *   业务拒绝带服务器 message 中文报错，不误报网络。
 * - 账号密码在源设置填（只发官方 HTTPS 登录接口），
 *   登录失效自动重登一次。
 *
 * 未实现：收藏同步、评论（漫读宿主暂未使用）。
 */
class HotManga extends ComicSource {
    name = "热辣漫画"

    key = "hot_manga"

    version = "1.0.0"

    minAppVersion = "1.6.0"

    url = "https://cdn.jsdelivr.net/gh/aaa0820/manga-reader-sources@main/hotmanga.js"

    description = "热辣漫画（漫读自维护版）"

    isAdult = true

    static defaultApiHost = "api.2024manga.com"
    static apiHosts = [
        "api.2024manga.com",
        "api.manga2024.com",
        "api.manga2025.com",
        "api.manga2026.com",
    ]
    static userAgent = "Mozilla/5.0 (Linux; Android 14; Pixel 7) "
        + "AppleWebKit/537.36 (KHTML, like Gecko) "
        + "Chrome/131.0.0.0 Mobile Safari/537.36"
    static desktopUA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) "
        + "AppleWebKit/537.36 (KHTML, like Gecko) "
        + "Chrome/131.0.0.0 Safari/537.36"
    static probeBytes = 262144

    // 主题 path_word：官方源 category_param_dict 实测沿用
    static themeMap = [
        ["全部", ""], ["爱情", "aiqing"], ["欢乐向", "huanlexiang"],
        ["冒险", "maoxian"], ["奇幻", "qihuan"], ["百合", "baihe"],
        ["校园", "xiaoyuan"], ["科幻", "kehuan"], ["东方", "dongfang"],
        ["耽美", "danmei"], ["生活", "shenghuo"], ["格斗", "gedou"],
        ["轻小说", "qingxiaoshuo"], ["其他", "qita"], ["悬疑", "xuanyi"],
        ["TL", "teenslove"], ["萌系", "mengxi"], ["神鬼", "shengui"],
        ["职场", "zhichang"], ["治愈", "zhiyu"], ["节操", "jiecao"],
        ["四格", "sige"], ["长条", "changtiao"], ["舰娘", "jianniang"],
        ["搞笑", "gaoxiao"], ["竞技", "jingji"], ["伪娘", "weiniang"],
        ["魔幻", "mohuan"], ["热血", "rexue"], ["性转换", "xingzhuanhuan"],
        ["美食", "meishi"], ["励志", "lizhi"], ["彩色", "COLOR"],
        ["后宫", "hougong"], ["侦探", "zhentan"], ["惊悚", "jingsong"],
        ["AA", "aa"], ["音乐舞蹈", "yinyuewudao"], ["异世界", "yishijie"],
        ["战争", "zhanzheng"], ["历史", "lishi"], ["机战", "jizhan"],
        ["都市", "dushi"], ["穿越", "chuanyue"], ["恐怖", "kongbu"],
        ["生存", "shengcun"], ["武侠", "wuxia"], ["宅系", "zhaixi"],
        ["转生", "zhuansheng"], ["无修正", "Uncensored"],
        ["仙侠", "xianxia"], ["LoveLive", "loveLive"],
        ["玄幻", "xuanhuan"], ["异能", "yineng"], ["游戏", "youxi"],
        ["真人", "zhenren"], ["FATE", "fate"],
    ]
    static homeMap = [
        ["全彩", "color"], ["韩漫", "korea"], ["单行本", "volume"],
        ["已完结", "finish"], ["同志", "yaoi"],
    ]

    init() {
        this._infoCache = new Map()
        this._authorPath = {}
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

    get selectedApiHost() {
        return HotManga.normalizeHost(this.loadSetting("base_url"))
            || HotManga.defaultApiHost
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
            ...HotManga.apiHosts])]
    }

    rememberApiHost(host) {
        this._activeApiHost = host
        this._activeFor = this.selectedApiHost
        try {
            this.saveData("_last_good_api_host", host)
            this.saveData("_last_good_api_host_for", this.selectedApiHost)
        } catch (e) { /* 记不住不影响本次使用 */ }
    }

    get token() {
        try { return this.loadData("token") || "" } catch (e) { return "" }
    }

    apiHeaders() {
        const h = {
            "User-Agent": HotManga.userAgent,
            "Accept": "application/json",
            "Accept-Language": "zh-CN,zh;q=0.9,zh-TW;q=0.8",
            "webp": "1",
            "platform": "3",
            "version": "2024.04.28",
            "X-Requested-With": "com.manga2020.app",
        }
        if (this.token) h["Authorization"] = "Token " + this.token
        return h
    }

    /* ---------- 登录 ---------- */

    savedCredentials() {
        try {
            return {
                account: String(this.loadSetting("account") || "").trim(),
                password: String(this.loadSetting("password") || "").trim(),
            }
        } catch (e) { return { account: "", password: "" } }
    }

    async login(account, password) {
        const saved = this.savedCredentials()
        const user = String(account != null ? account : saved.account).trim()
        const pwd = String(password != null ? password : saved.password).trim()
        if (!user || !pwd) {
            throw "请先在源设置里填写热辣漫画账号和密码"
        }
        const salt = 1000 + Math.floor(Math.random() * 9000)
        const encoded = Convert.encodeBase64(
            Convert.encodeUtf8(`${pwd}-${salt}`))
        let res
        try {
            res = await Network.post(
                `https://${this.activeApiHost}/api/v3/login`,
                { ...this.apiHeaders(),
                  "Content-Type": "application/x-www-form-urlencoded;charset=utf-8" },
                "username=" + encodeURIComponent(user)
                    + "&password=" + encodeURIComponent(encoded)
                    + "&salt=" + salt
                    + "&source=Official&version=2.2.0&platform=3")
        } catch (e) {
            throw "热辣漫画登录请求失败："
                + (e && e.message ? e.message : e)
                + "，可换节点后重试"
        }
        let data = null
        try { data = JSON.parse(res.body) } catch (e) { /* 非 JSON */ }
        const token = data && data.results && data.results.token
        if (res.status !== 200 || !token) {
            throw "热辣漫画登录失败"
                + (data && data.message ? `（服务器提示：${data.message}）`
                    : `（HTTP ${res.status}）`)
                + "，请核对账号密码"
        }
        this.saveData("token", token)
        this._autoLoginDisabled = false
        return true
    }

    account = {
        login: async (account, password) => {
            await this.login(account, password)
            return true
        },
        logout: () => {
            try { this.deleteData("token") } catch (e) { /* 忽略 */ }
            this._autoLoginDisabled = true
        },
    }

    /* ---------- API 请求：四域名错峰竞速 ---------- */

    async _apiAttempt(path, host, timeoutMs) {
        let res
        let timer
        try {
            res = await Promise.race([
                Network.get("https://" + host + "/api/v3/" + path,
                    this.apiHeaders()),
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
        let json = null
        try { json = JSON.parse(body) } catch (e) { /* 非 JSON */ }
        const serverMsg = json && (json.message || json.msg)
            ? String(json.message || json.msg) : ""
        if (res.status === 401) {
            throw { message: serverMsg || "登录已失效", fatal: true, auth: true }
        }
        if (res.status === 210) {
            throw {
                message: "站点限流（210），请稍等一会儿再试"
                    + (serverMsg ? `（服务器提示：${serverMsg}）` : ""),
                fatal: true,
            }
        }
        if (res.status === 403 || res.status === 429 || res.status >= 500) {
            throw {
                message: `接口域名 ${host} 返回 HTTP ${res.status}`
                    + (serverMsg ? `（${serverMsg}）` : ""),
                fatal: false,
            }
        }
        if (res.status === 404) {
            throw { message: "内容不存在（接口返回 404），可能已下架", fatal: true }
        }
        if (res.status !== 200) {
            throw {
                message: `接口返回 HTTP ${res.status}`
                    + (serverMsg ? `（服务器提示：${serverMsg}）` : ""),
                fatal: true,
            }
        }
        if (!json || json.results == null) {
            throw { message: `接口域名 ${host} 返回了空数据，可能是拦截页或地区限制`, fatal: false }
        }
        if (json.code != null && json.code !== 200) {
            if (/登录|登錄|token|未登录/i.test(serverMsg)) {
                throw { message: serverMsg || "需要登录", fatal: true, auth: true }
            }
            throw {
                message: `热辣漫画接口拒绝（code ${json.code}`
                    + (serverMsg ? `，服务器提示：${serverMsg}` : "") + "）",
                fatal: true,
            }
        }
        return json.results
    }

    async _getApiOnce(path) {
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
        if (fatalError) throw fatalError
        const detail = lastError && lastError.message
            ? `（${lastError.message}）` : ""
        throw {
            message: `热辣漫画加载失败${detail}：已自动尝试 `
                + `${Math.max(started, 1)} 个接口域名仍失败，`
                + "可能是当前网络地区被限制或站点临时故障，"
                + "可关 VPN/换地区节点后重试",
            fatal: true,
        }
    }

    async getApi(path) {
        try {
            return await this._getApiOnce(path)
        } catch (e) {
            if (e && e.auth) {
                const c = this.savedCredentials()
                if (c.account && c.password && !this._autoLoginDisabled) {
                    await this.login()
                    try {
                        return await this._getApiOnce(path)
                    } catch (e2) {
                        throw (e2 && e2.message) || String(e2)
                    }
                }
                throw "该内容需要登录热辣漫画账号：请在源设置里填写"
                    + "账号密码后重试（服务器提示：" + e.message + "）"
            }
            throw (e && e.message) || String(e)
        }
    }

    /* ---------- 工具 ---------- */

    trim(v) { return String(v == null ? "" : v).trim() }

    comicFromApi(item) {
        if (!item) return null
        const c = item.comic && typeof item.comic === "object" ? item.comic : item
        const id = this.trim(c.path_word)
        const title = this.trim(c.name)
        if (!id || !title) return null
        const authors = (Array.isArray(c.author) ? c.author : [])
            .map((a) => this.trim(a && a.name)).filter(Boolean)
        const tags = (Array.isArray(c.theme) ? c.theme : [])
            .map((t) => this.trim(t && t.name)).filter(Boolean)
        let description = this.trim(c.datetime_updated)
        if (item.sort != null) {
            description = `第${item.sort}名`
                + (item.popular ? ` · 人气 ${(item.popular / 10000).toFixed(1)}W` : "")
        }
        return new Comic({
            id,
            title,
            cover: this.trim(c.cover),
            subTitle: authors.join(" / "),
            description,
            tags,
        })
    }

    parseList(results, page, limit) {
        const list = (results && results.list) || []
        const comics = []
        const seen = new Set()
        for (const it of list) {
            const c = this.comicFromApi(it)
            if (c && !seen.has(c.id)) { seen.add(c.id); comics.push(c) }
        }
        const total = Number(results && results.total)
        let maxPage
        if (Number.isFinite(total) && total > 0) {
            maxPage = Math.ceil(total / limit)
        } else {
            maxPage = list.length >= limit ? page + 1 : page
        }
        return { comics, maxPage: Math.max(page, maxPage) }
    }

    async loadRank(region, dateType, page) {
        const r = await this.getApi(
            `ranks?free_type=1&limit=30&offset=${(page - 1) * 30}`
            + `&_update=true&type=1&region=${region}&date_type=${dateType}`)
        return this.parseList(r, page, 30)
    }

    async loadTheme(theme, ordering, page) {
        const r = await this.getApi(
            `comics?free_type=1&limit=30&offset=${(page - 1) * 30}`
            + `&ordering=${ordering}&theme=${encodeURIComponent(theme)}`)
        return this.parseList(r, page, 30)
    }

    async loadHome(top, ordering, page) {
        const r = await this.getApi(
            `h5/homeIndex/comics?limit=20&offset=${(page - 1) * 20}`
            + `&top=${top}&ordering=${ordering}`)
        return this.parseList(r, page, 20)
    }

    /* ---------- 发现页（无推荐分区） ---------- */

    explore = [
        {
            title: "热辣漫画",
            type: "singlePageWithMultiPart",
            load: async () => {
                const r = await this.getApi("h5/homeIndex")
                const sections = [
                    ["免费漫画更新", r.updateWeeklyFreeComics],
                    ["免费周排行", r.rankWeeklyFreeComics],
                    ["付费漫画更新", r.updateWeeklyChargeComics],
                    ["付费周排行", r.rankWeeklyChargeComics],
                ]
                const out = {}
                for (const [title, sec] of sections) {
                    const comics = this.parseList(sec, 1, 20).comics.slice(0, 12)
                    if (comics.length) out[title] = comics
                }
                if (!Object.keys(out).length) {
                    throw "热辣漫画首页没有返回任何内容，可能是接口域名"
                        + "失效或当前网络地区被限制，可关 VPN/换节点重试"
                }
                return out
            },
        },
    ]

    /* ---------- 分类与排行 ---------- */

    category = {
        title: "热辣漫画",
        enableRankingPage: true,
        parts: [
            {
                name: "常用",
                type: "fixed",
                categories: ["排行"],
                categoryParams: ["ranking"],
                itemType: "category",
            },
            {
                name: "主题",
                type: "fixed",
                categories: HotManga.themeMap.map((e) => e[0]),
                categoryParams: HotManga.themeMap.map((e) => "theme:" + e[1]),
                itemType: "category",
            },
            {
                name: "主页",
                type: "fixed",
                categories: HotManga.homeMap.map((e) => e[0]),
                categoryParams: HotManga.homeMap.map((e) => "home:" + e[1]),
                itemType: "category",
            },
        ],
    }

    categoryComics = {
        load: async (category, param, options, page) => {
            const p = Math.max(1, page || 1)
            const s = this.trim(param)
            const o = options || []
            if (s === "ranking" || category === "排行") {
                return this.loadRank(o[0] || "", o[1] || "week", p)
            }
            const ordering = (o[0] || "-datetime_updated").replace("*", "-")
            const home = /^home:(\w+)$/.exec(s)
            if (home) return this.loadHome(home[1], ordering, p)
            const homeFound = HotManga.homeMap.find((e) => e[0] === category)
            if (homeFound) return this.loadHome(homeFound[1], ordering, p)
            const theme = /^theme:(.*)$/.exec(s)
            if (theme) return this.loadTheme(theme[1], ordering, p)
            const found = HotManga.themeMap.find((e) => e[0] === category)
            if (found) return this.loadTheme(found[1], ordering, p)
            throw `热辣漫画不支持分类「${category}」`
        },
        optionList: [
            {
                options: ["-全部", "1-韩漫"],
                showWhen: ["排行"],
            },
            {
                options: [
                    "day-上升最快", "week-最近7天",
                    "month-最近30天", "total-总榜单",
                ],
                showWhen: ["排行"],
            },
            {
                options: [
                    "-datetime_updated-时间倒序", "datetime_updated-时间正序",
                    "-popular-热度倒序", "popular-热度正序",
                ],
                showWhen: [...HotManga.themeMap.map((e) => e[0]),
                    ...HotManga.homeMap.map((e) => e[0])],
            },
        ],
        ranking: {
            options: [
                "day-上升最快", "week-最近7天",
                "month-最近30天", "total-总榜单",
            ],
            load: async (option, page) => {
                const dateType = ["day", "week", "month", "total"]
                    .includes(option) ? option : "week"
                return this.loadRank("", dateType, Math.max(1, page || 1))
            },
        },
    }

    /* ---------- 搜索 ---------- */

    search = {
        load: async (keyword, options, page) => {
            const kw = this.trim(keyword)
            if (!kw) throw "请输入搜索关键词"
            const p = Math.max(1, page || 1)
            if (kw.startsWith("作者:")) {
                const author = kw.substring(3).trim()
                const pathWord = this._authorPath && this._authorPath[author]
                if (pathWord) {
                    const r = await this.getApi(
                        `comics?limit=30&offset=${(p - 1) * 30}`
                        + `&ordering=-datetime_updated&author=${encodeURIComponent(pathWord)}`)
                    return this.parseList(r, p, 30)
                }
            }
            const r = await this.getApi(
                `search/comic?platform=3&q=${encodeURIComponent(kw)}`
                + `&limit=20&offset=${(p - 1) * 20}&free_type=1&_update=true`)
            return this.parseList(r, p, 20)
        },
    }

    /* ---------- 图片请求头组合探测 ---------- */

    imageCombos() {
        return [
            {
                "User-Agent": HotManga.userAgent,
                "Accept-Language": "zh-CN,zh;q=0.9",
                "Referer": "https://www.manga2026.com/",
                "Accept": "image/avif,image/webp,image/*,*/*;q=0.8",
            },
            {
                "User-Agent": HotManga.desktopUA,
                "Accept-Language": "zh-TW,zh;q=0.9",
                "Referer": "https://www.2024manga.com/",
                "Accept": "image/avif,image/webp,image/*,*/*;q=0.8",
            },
            {
                "User-Agent": HotManga.userAgent,
                "Accept-Language": "zh",
                "Accept": "image/*,*/*;q=0.8",
            },
            {
                "User-Agent": HotManga.desktopUA,
                "Accept-Language": "zh-Hans-CN,zh;q=0.9",
                "Accept": "*/*",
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

    imageHeaders() {
        return this.imageCombos()[this.rememberedCombo]
    }

    async _probeImage(url, combo) {
        const started = Date.now()
        let timer
        let res
        try {
            res = await Promise.race([
                Network.get(url, {
                    ...combo,
                    "Range": `bytes=0-${HotManga.probeBytes - 1}`,
                }),
                new Promise((_, reject) => {
                    timer = setTimeout(() => reject(new Error("探测超时")), 8000)
                }),
            ])
        } finally {
            clearTimeout(timer)
        }
        if (res.status !== 200 && res.status !== 206) {
            throw new Error("HTTP " + res.status)
        }
        const received = typeof res.body === "string" ? res.body.length : 0
        const seconds = Math.max(0.1, (Date.now() - started) / 1000)
        if (received > 0 && received < HotManga.probeBytes
            && received / seconds < 16 * 1024) {
            throw new Error("图床太慢（约 "
                + Math.round(received / seconds / 1024) + "KB/s）")
        }
        return true
    }

    async pickImageCombo(firstUrl) {
        const combos = this.imageCombos()
        const order = [this.rememberedCombo,
            ...combos.keys()].filter((v, i, a) => a.indexOf(v) === i)
        const reasons = []
        for (const i of order) {
            try {
                await this._probeImage(firstUrl, combos[i])
                this.rememberCombo(i)
                return combos[i]
            } catch (e) {
                reasons.push(`组合${i + 1}：${e && e.message ? e.message : e}`)
            }
        }
        throw "热辣漫画图片加载失败（" + reasons.join("；")
            + "）：图床可能拦截了当前网络出口，"
            + "可关 VPN/换地区节点后重试"
    }

    /* ---------- 详情与章节 ---------- */

    comic = {
        loadInfo: async (id) => {
            const key = this.trim(id)
            if (!/^[A-Za-z0-9_-]+$/.test(key)) {
                throw "无法解析漫画编号，请从发现、搜索或分类页重新打开"
            }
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
                            "热辣漫画详情加载超时（60 秒）：多半是站点"
                            + "限流或当前 VPN 出口太慢。请等一会儿再"
                            + "重试，或换个地区节点、关 VPN 后再打开"),
                            60000)
                    }),
                ])
            } finally {
                clearTimeout(timer)
            }
        },

        loadEp: async (comicId, epId) => {
            const cid = this.trim(comicId)
            const eid = this.trim(epId)
            if (!cid || !eid) {
                throw "无法解析章节编号，请从详情页重新打开这一话"
            }
            const r = await this.getApi(
                `comic/${encodeURIComponent(cid)}/chapter/${encodeURIComponent(eid)}`
                + "?platform=3&_update=true")
            const chapter = r && r.chapter
            const contents = (chapter && chapter.contents) || []
            const quality = this.trim(this.loadSetting("image_quality")) || "1500"
            const images = []
            const seen = new Set()
            for (const e of contents) {
                let u = this.trim(e && e.url)
                if (!/^https:\/\//i.test(u)) continue
                u = u.replace(/\.(?:jpg|png)\.h\d+x\.webp$/i,
                    (m) => m.replace(/h\d+x/, "h" + quality + "x"))
                if (seen.has(u) || /\/ads?\//i.test(u)) continue
                seen.add(u)
                images.push(u)
            }
            if (!images.length) {
                throw "这一话没有返回图片，可能是需要登录/付费、"
                    + "已下架或站点改版"
            }
            await this.pickImageCombo(images[0])
            return { images }
        },

        onImageLoad: async (url) => ({
            url,
            headers: this.imageHeaders(),
        }),

        onThumbnailLoad: async (url) => ({
            url,
            headers: this.imageHeaders(),
        }),

        onClickTag: (namespace, tag) => {
            if (namespace === "标签") {
                return { action: "category", keyword: tag, param: null }
            }
            if (namespace === "作者") {
                return { action: "search", keyword: `作者:${tag}`, param: null }
            }
            return { action: "search", keyword: tag, param: null }
        },
    }

    async loadInfoUncached(id) {
        const r = await this.getApi(
            `comic2/${encodeURIComponent(id)}?platform=3`)
        const c = r && r.comic
        if (!c || !c.name) {
            throw "热辣漫画详情没有返回内容，可能已下架或站点改版"
        }
        if (!this._authorPath) this._authorPath = {}
        if (Object.keys(this._authorPath).length > 100) this._authorPath = {}
        const authors = []
        for (const a of c.author || []) {
            const name = this.trim(a && a.name)
            if (!name) continue
            authors.push(name)
            if (a.path_word) this._authorPath[name] = a.path_word
        }
        const tags = (Array.isArray(c.theme) ? c.theme : [])
            .map((t) => this.trim(t && t.name)).filter(Boolean)
        const chapters = new Map()
        const groups = r.groups || {}
        for (const groupKey of Object.keys(groups)) {
            const group = groups[groupKey] || {}
            const groupPath = this.trim(group.path_word) || groupKey
            const map = new Map()
            let offset = 0
            let total = Infinity
            while (offset < total) {
                const cr = await this.getApi(
                    `comic/${encodeURIComponent(id)}/group/`
                    + `${encodeURIComponent(groupPath)}/chapters`
                    + `?limit=100&offset=${offset}`)
                const list = (cr && cr.list) || []
                total = Number(cr && cr.total) || list.length
                for (const e of list) {
                    const uuid = this.trim(e && e.uuid)
                    if (uuid) map.set(uuid, this.trim(e.name) || uuid)
                }
                if (!list.length) break
                offset += list.length
            }
            if (map.size) {
                chapters.set(this.trim(group.name) || groupKey, map)
            }
        }
        if (!chapters.size) {
            throw "热辣漫画详情没有返回章节，可能已下架或需要登录"
        }
        return new ComicDetails({
            title: this.trim(c.name),
            cover: this.trim(c.cover),
            description: this.trim(c.brief),
            tags: {
                "作者": authors,
                "状态": [this.trim(c.status && c.status.display),
                    this.trim(c.datetime_updated)].filter(Boolean),
                "标签": tags,
            },
            updateTime: this.trim(c.datetime_updated),
            chapters,
            subId: this.trim(c.uuid) || id,
        })
    }

    settings = {
        base_url: {
            title: "接口域名（失败自动切换）",
            type: "input",
            default: HotManga.defaultApiHost,
        },
        image_quality: {
            title: "图片质量",
            type: "select",
            options: [
                { value: "800", text: "低 (800)" },
                { value: "1200", text: "中 (1200)" },
                { value: "1500", text: "高 (1500)" },
            ],
            default: "1500",
        },
        account: {
            title: "账号（游客可读，付费/收藏才需要）",
            type: "input",
            default: "",
        },
        password: {
            title: "密码（只发官方 HTTPS 登录接口）",
            type: "input",
            default: "",
        },
        favorites_ordering: {
            title: "收藏排序方式（与官方源兼容）",
            type: "select",
            options: [
                { value: "-datetime_updated", text: "更新时间" },
                { value: "-datetime_modifier", text: "收藏时间" },
                { value: "-datetime_browse", text: "阅读时间" },
            ],
            default: "-datetime_updated",
        },
    }
}
