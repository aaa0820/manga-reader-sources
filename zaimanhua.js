/**
 * 再漫画源（漫读自维护源库）
 *
 * 接口参考：Venera 官方源 zaimanhua.js v1.0.2
 * （venera-app/venera-configs，handahao 合集同版）与
 * keiyoushi Mihon zaimanhua 扩展核对的站点协议，
 * 2026-12-21 本机真实接口复测；本文件为重新实现的
 * 版本，未整段照抄。
 *
 * 协议要点（实测）：
 * - API https://v4api.zaimanhua.com/app/v1/（v3api、
 *   manhua 同路径同接口可用作备用，api 子域 404）。
 * - 更新 comic/update/list/0/{page}；排行 comic/rank/
 *   list?page&rank_type(0人气1吐槽2订阅)&by_time
 *   (0日1周2月3总)；分类 comic/filter/list?status&
 *   theme&zone&cate&sortType(1更新2人气)&page&size；
 *   搜索 search/index?keyword&page&sort=0&size；
 *   详情 comic/detail/{id}?channel=android，章节分组
 *   倒序需反转；正文 comic/chapter/{id}/{epId}，
 *   page_url_hd 优先，图片为 images.zaimanhua.com
 *   签名 URL（sign+t），无互通备用图床，实测无防盗链。
 * - 游客可读发现/分类/排行/搜索/详情/正文（实测）；
 *   登录 POST account-api.zaimanhua.com/v1/login/passwd
 *   （username + md5(password)），token 存 saveData
 *   "token" 与官方源兼容，请求带 authorization Bearer。
 *
 * 与官方源的主要差异：
 * - key 沿用官方的 "zaimanhua"：换源保留书架/进度/
 *   设置/token，不能与官方版同时装。作品 id 为数字
 *   comic_id、章节 key 为 chapter_id，与官方一致。
 * - 发现页最近更新/周排行/总排行/热血，不设「推荐」
 *   分区；分类含排行榜与全部题材，筛选选项同官方。
 * - API 三域名错峰竞速（首选立即发、2.5 秒没回来发
 *   备用、单请求 12 秒、总上限 25 秒），成功域名记住；
 *   API 域名可在源设置选，默认可用不用手动切。
 * - 正文返回前用首图 256KB 大 Range 探测请求头组合
 *   并按吞吐判可用（小请求能过不代表整图能下），
 *   403 自动换组合，胜出组合记住，正文/封面共用。
 * - 详情 5 分钟缓存 + 60 秒中文超时报错；业务拒绝
 *   带服务器 errmsg 中文报错，不误报网络问题。
 * - 账号密码在源设置填（密码只发官方 HTTPS 登录
 *   接口、md5 后传输），登录失效自动重登一次；
 *   每日签到开关与官方设置兼容（signTask）。
 *
 * 未实现：收藏同步、评论（漫读宿主暂未使用）。
 */
class Zaimanhua extends ComicSource {
    name = "再漫画"

    key = "zaimanhua"

    version = "1.0.0"

    minAppVersion = "1.6.0"

    url = "https://cdn.jsdelivr.net/gh/aaa0820/manga-reader-sources@main/zaimanhua.js"

    description = "再漫画（漫读自维护版）"

    static defaultApiHost = "v4api.zaimanhua.com"
    static apiHosts = [
        "v4api.zaimanhua.com",
        "v3api.zaimanhua.com",
        "manhua.zaimanhua.com",
    ]
    static userAgent = "Mozilla/5.0 (Linux; Android 14; Pixel 7) "
        + "AppleWebKit/537.36 (KHTML, like Gecko) "
        + "Chrome/131.0.0.0 Mobile Safari/537.36"
    static desktopUA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) "
        + "AppleWebKit/537.36 (KHTML, like Gecko) "
        + "Chrome/131.0.0.0 Safari/537.36"
    static pageSize = 20
    static probeBytes = 262144

    // 题材 id：官方源 categoryParamMap 实测沿用
    static themeMap = [
        ["全部", "0"], ["冒险", "4"], ["欢乐向", "5"], ["格斗", "6"],
        ["科幻", "7"], ["爱情", "8"], ["侦探", "9"], ["竞技", "10"],
        ["魔法", "11"], ["神鬼", "12"], ["校园", "13"], ["惊悚", "14"],
        ["其他", "16"], ["四格", "17"], ["亲情", "3242"], ["百合", "3243"],
        ["秀吉", "3244"], ["悬疑", "3245"], ["纯爱", "3246"], ["热血", "3248"],
        ["泛爱", "3249"], ["历史", "3250"], ["战争", "3251"], ["萌系", "3252"],
        ["宅系", "3253"], ["治愈", "3254"], ["励志", "3255"], ["武侠", "3324"],
        ["机战", "3325"], ["音乐舞蹈", "3326"], ["美食", "3327"],
        ["职场", "3328"], ["西方魔幻", "3365"], ["高清单行", "4459"],
        ["TS", "4518"], ["东方", "5077"], ["魔幻", "5806"], ["奇幻", "5848"],
        ["节操", "6219"], ["轻小说", "6316"], ["颜艺", "6437"],
        ["搞笑", "7568"], ["仙侠", "23388"], ["舰娘", "7900"],
        ["动画", "13627"], ["AA", "17192"], ["福瑞", "18522"],
        ["生存", "23323"], ["日常", "23388"], ["画集", "30788"],
        ["C100", "31137"],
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

    get selectedApiHost() {
        return Zaimanhua.normalizeHost(this.loadSetting("apiHost"))
            || Zaimanhua.defaultApiHost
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
            ...Zaimanhua.apiHosts])]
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
            "User-Agent": Zaimanhua.userAgent,
            "Accept": "application/json, text/plain, */*",
            "Accept-Language": "zh-CN,zh;q=0.9,zh-TW;q=0.8",
            "Referer": "https://manhua.zaimanhua.com/",
        }
        if (this.token) h["authorization"] = "Bearer " + this.token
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
            throw "请先在源设置里填写再漫画账号和密码"
        }
        const encrypted = Convert.hexEncode(
            Convert.md5(Convert.encodeUtf8(pwd)))
        let res
        try {
            res = await Network.post(
                "https://account-api.zaimanhua.com/v1/login/passwd",
                { "Content-Type": "application/x-www-form-urlencoded;charset=utf-8",
                  "User-Agent": Zaimanhua.userAgent },
                "username=" + encodeURIComponent(user)
                    + "&passwd=" + encrypted)
        } catch (e) {
            throw "再漫画登录请求失败："
                + (e && e.message ? e.message : e)
                + "，可换节点后重试"
        }
        let data = null
        try { data = JSON.parse(res.body) } catch (e) { /* 非 JSON */ }
        if (!data || data.errno !== 0 || !data.data
            || !data.data.user || !data.data.user.token) {
            throw "再漫画登录失败"
                + (data && data.errmsg ? `（服务器提示：${data.errmsg}）`
                    : `（HTTP ${res.status}）`)
                + "，请核对账号密码"
        }
        this.saveData("token", data.data.user.token)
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

    async signTask() {
        try {
            if (!this.token || !this.loadSetting("signTask")) return
            const today = new Date().toISOString().split("T")[0]
            if (this.loadData("lastSign") === today) return
            const res = await Network.post(
                "https://i.zaimanhua.com/lpi/v1/task/sign_in",
                this.apiHeaders())
            if (res.status === 200) this.saveData("lastSign", today)
        } catch (e) { /* 签到失败不影响阅读 */ }
    }

    /* ---------- API 请求：三域名错峰竞速 ---------- */

    // 单域名尝试：成功返回 data，失败抛 {message, fatal, auth}
    async _apiAttempt(path, host, timeoutMs) {
        let res
        let timer
        try {
            res = await Promise.race([
                Network.get("https://" + host + "/app/v1/" + path,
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
        if (res.status === 401) {
            throw { message: "登录已失效", fatal: true, auth: true }
        }
        if (res.status === 403 || res.status === 429 || res.status >= 500) {
            throw {
                message: `接口域名 ${host} 返回 HTTP ${res.status}`
                    + (json && json.errmsg ? `（${json.errmsg}）` : ""),
                fatal: false,
            }
        }
        if (res.status === 404) {
            throw { message: "内容不存在（接口返回 404），可能已下架", fatal: true }
        }
        if (res.status !== 200) {
            throw {
                message: `接口返回 HTTP ${res.status}`
                    + (json && json.errmsg ? `（服务器提示：${json.errmsg}）` : ""),
                fatal: true,
            }
        }
        if (!json) {
            throw { message: `接口域名 ${host} 返回了非 JSON 内容，可能是拦截页`, fatal: false }
        }
        if (json.errno != null && json.errno !== 0) {
            const msg = json.errmsg ? String(json.errmsg) : ""
            if (/登录|登錄|token|未登录/i.test(msg)) {
                throw { message: msg || "需要登录", fatal: true, auth: true }
            }
            throw {
                message: `再漫画接口拒绝（errno ${json.errno}`
                    + (msg ? `，服务器提示：${msg}` : "") + "）",
                fatal: true,
            }
        }
        return json.data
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
            message: `再漫画加载失败${detail}：已自动尝试 `
                + `${Math.max(started, 1)} 个接口域名仍失败，`
                + "可能是当前网络地区被限制或站点临时故障，"
                + "可关 VPN/换地区节点后重试",
            fatal: true,
        }
    }

    async getApi(path) {
        this.signTask()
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
                throw "该内容需要登录再漫画账号：请在源设置里填写"
                    + "账号密码后重试（服务器提示：" + e.message + "）"
            }
            throw (e && e.message) || String(e)
        }
    }

    /* ---------- 工具 ---------- */

    trim(v) { return String(v == null ? "" : v).trim() }

    comicFromApi(item) {
        if (!item) return null
        const id = [item.comic_id, item.id]
            .find((x) => x && String(x) !== "0")
        const title = this.trim(item.title || item.name)
        if (!id || !title) return null
        const tags = [this.trim(item.status),
            ...this.trim(item.types).split(/[/,]/).map((s) => s.trim())]
            .filter(Boolean)
        return new Comic({
            id: String(id),
            title,
            cover: this.trim(item.cover),
            subTitle: this.trim(item.authors),
            description: this.trim(item.last_update_chapter_name
                || item.last_name || item.description),
            tags,
        })
    }

    parseList(items, page, total) {
        const comics = []
        const seen = new Set()
        for (const it of items || []) {
            const c = this.comicFromApi(it)
            if (c && !seen.has(c.id)) { seen.add(c.id); comics.push(c) }
        }
        let maxPage
        if (Number.isFinite(total) && total > 0) {
            maxPage = Math.ceil(total / Zaimanhua.pageSize)
        } else {
            maxPage = comics.length >= Zaimanhua.pageSize ? page + 1 : page
        }
        return { comics, maxPage: Math.max(page, maxPage) }
    }

    async loadUpdate(page) {
        const data = await this.getApi(`comic/update/list/0/${page}`)
        return this.parseList(Array.isArray(data) ? data : [], page)
    }

    async loadRank(byTime, rankType, page) {
        const data = await this.getApi(
            `comic/rank/list?page=${page}&rank_type=${rankType}&by_time=${byTime}`)
        const r = this.parseList(Array.isArray(data) ? data : [], page)
        r.maxPage = Math.max(page, 10)
        return r
    }

    async loadFilter(theme, options, page) {
        const o = options || []
        const sortType = o[0] || "1"
        const cate = o[1] || "0"
        const status = o[2] || "0"
        const zone = o[3] || "0"
        const data = await this.getApi(
            `comic/filter/list?status=${status}&theme=${theme}`
            + `&zone=${zone}&cate=${cate}&sortType=${sortType}`
            + `&page=${page}&size=${Zaimanhua.pageSize}`)
        const d = data || {}
        return this.parseList(d.comicList || [], page, Number(d.totalNum))
    }

    /* ---------- 发现页（无推荐分区） ---------- */

    explore = [
        {
            title: "再漫画",
            type: "singlePageWithMultiPart",
            load: async () => {
                const sections = [
                    ["最近更新", () => this.loadUpdate(1)],
                    ["周排行", () => this.loadRank(1, 0, 1)],
                    ["总排行", () => this.loadRank(3, 0, 1)],
                    ["热血", () => this.loadFilter("3248", ["2"], 1)],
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
                    throw "再漫画首页没有返回任何内容，可能是接口域名"
                        + "失效或当前网络地区被限制，可关 VPN/换节点重试"
                }
                return out
            },
        },
    ]

    /* ---------- 分类与排行 ---------- */

    category = {
        title: "再漫画",
        enableRankingPage: true,
        parts: [
            {
                name: "常用",
                type: "fixed",
                categories: ["最近更新"],
                categoryParams: ["update"],
                itemType: "category",
            },
            {
                name: "排行榜",
                type: "fixed",
                categories: ["日排行", "周排行", "月排行", "总排行"],
                categoryParams: ["rank:0", "rank:1", "rank:2", "rank:3"],
                itemType: "category",
            },
            {
                name: "题材",
                type: "fixed",
                categories: Zaimanhua.themeMap.map((e) => e[0]),
                categoryParams: Zaimanhua.themeMap.map((e) => "theme:" + e[1]),
                itemType: "category",
            },
        ],
    }

    categoryComics = {
        load: async (category, param, options, page) => {
            const p = Math.max(1, page || 1)
            const s = this.trim(param)
            if (s === "update" || category === "最近更新") {
                return this.loadUpdate(p)
            }
            const rank = /^rank:([0-3])$/.exec(s)
                || (category === "日排行" ? [null, "0"]
                    : category === "周排行" ? [null, "1"]
                    : category === "月排行" ? [null, "2"]
                    : category === "总排行" ? [null, "3"] : null)
            if (rank) {
                // 排行排序选项在 optionList 最后一项
                const o = options || []
                const rankType = o[o.length - 1] || "0"
                return this.loadRank(rank[1], rankType, p)
            }
            const theme = /^theme:(\d+)$/.exec(s)
            if (theme) return this.loadFilter(theme[1], options, p)
            const found = Zaimanhua.themeMap.find((e) => e[0] === category)
            if (found) return this.loadFilter(found[1], options, p)
            throw `再漫画不支持分类「${category}」`
        },
        optionList: [
            {
                options: ["1-更新", "2-人气"],
                showWhen: Zaimanhua.themeMap.map((e) => e[0]),
            },
            {
                options: [
                    "0-全部", "3262-少年漫画", "3263-少女漫画",
                    "3264-青年漫画", "13626-女青漫画",
                ],
                showWhen: Zaimanhua.themeMap.map((e) => e[0]),
            },
            {
                options: ["0-全部", "2309-连载中", "2310-已完结", "29205-短篇"],
                showWhen: Zaimanhua.themeMap.map((e) => e[0]),
            },
            {
                options: [
                    "0-全部", "2304-日本", "2305-韩国", "2306-欧美",
                    "2307-港台", "2308-内地", "8435-其他",
                ],
                showWhen: Zaimanhua.themeMap.map((e) => e[0]),
            },
            {
                options: ["0-人气", "1-吐槽", "2-订阅"],
                showWhen: ["日排行", "周排行", "月排行", "总排行"],
            },
        ],
        ranking: {
            options: ["0-日排行", "1-周排行", "2-月排行", "3-总排行"],
            load: async (option, page) => {
                const byTime = ["0", "1", "2", "3"].includes(option)
                    ? option : "3"
                return this.loadRank(byTime, 0, Math.max(1, page || 1))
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
                `search/index?keyword=${encodeURIComponent(kw)}`
                + `&page=${p}&sort=0&size=${Zaimanhua.pageSize}`)
            const d = data || {}
            return this.parseList(d.list || [], p, Number(d.total))
        },
    }

    /* ---------- 图片请求头组合探测 ---------- */

    imageCombos() {
        return [
            {
                "User-Agent": Zaimanhua.userAgent,
                "Accept-Language": "zh-CN,zh;q=0.9",
                "Referer": "https://manhua.zaimanhua.com/",
                "Accept": "image/avif,image/webp,image/*,*/*;q=0.8",
            },
            {
                "User-Agent": Zaimanhua.desktopUA,
                "Accept-Language": "zh-TW,zh;q=0.9",
                "Referer": "https://www.zaimanhua.com/",
                "Accept": "image/avif,image/webp,image/*,*/*;q=0.8",
            },
            {
                "User-Agent": Zaimanhua.userAgent,
                "Accept-Language": "zh",
                "Accept": "image/*,*/*;q=0.8",
            },
            {
                "User-Agent": Zaimanhua.desktopUA,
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

    // 大 Range 探测：下前 256KB 并按吞吐估算，太慢判不可用
    async _probeImage(url, combo) {
        const started = Date.now()
        let timer
        let res
        try {
            res = await Promise.race([
                Network.get(url, {
                    ...combo,
                    "Range": `bytes=0-${Zaimanhua.probeBytes - 1}`,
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
        if (received > 0 && received < Zaimanhua.probeBytes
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
        throw "再漫画图片加载失败（" + reasons.join("；")
            + "）：图床可能拦截了当前网络出口，"
            + "可关 VPN/换地区节点后重试"
    }

    /* ---------- 详情与章节 ---------- */

    comic = {
        loadInfo: async (id) => {
            const key = this.trim(id)
            if (!/^\d+$/.test(key)) {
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
                            "再漫画详情加载超时（60 秒）：多半是接口"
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
            const cid = this.trim(comicId)
            const eid = this.trim(epId)
            if (!/^\d+$/.test(cid) || !/^\d+$/.test(eid)) {
                throw "无法解析章节编号，请从详情页重新打开这一话"
            }
            const data = await this.getApi(`comic/chapter/${cid}/${eid}`)
            const d = (data && data.data) || data || {}
            if (d.canRead === false) {
                throw "这一话需要登录或付费权限：可在源设置里填写"
                    + "再漫画账号登录后重试，已登录仍不行多半是付费章节"
            }
            const list = (Array.isArray(d.page_url_hd) && d.page_url_hd.length)
                ? d.page_url_hd : d.page_url
            const images = []
            const seen = new Set()
            for (const u of list || []) {
                const s = this.trim(u)
                if (!/^https:\/\//i.test(s) || seen.has(s)) continue
                if (/\/ads?\//i.test(s)) continue
                seen.add(s)
                images.push(s)
            }
            if (!images.length) {
                throw "这一话没有返回图片，可能是需要登录/付费、"
                    + "已下架或站点改版"
            }
            // 返回前探测首图请求头组合（403/太慢自动换）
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
            return { action: "search", keyword: tag, param: null }
        },
    }

    async loadInfoUncached(id) {
        const data = await this.getApi(`comic/detail/${id}?channel=android`)
        const d = (data && data.data) || data
        if (!d || !d.title) {
            throw "再漫画详情没有返回内容，可能已下架或站点改版"
        }
        const tagNames = (arr) => (Array.isArray(arr) ? arr : [])
            .map((t) => this.trim(t && (t.tag_name || t.name || t)))
            .filter(Boolean)
        const chapters = new Map()
        for (const group of d.chapters || []) {
            const title = this.trim(group.title) || "默认"
            const map = new Map()
            const list = (group.data || []).slice().reverse()
            for (const ch of list) {
                const cid = this.trim(ch.chapter_id)
                if (!cid || cid === "0") continue
                let name = this.trim(ch.chapter_name || ch.chapter_title)
                name = name.replace(
                    /^(?:连载版?)?(\d+\.?\d*)([话卷])?$/,
                    (_, n, t) => `第${n}${t || "话"}`)
                if (ch.is_fee) name += "（付费）"
                map.set(cid, name || cid)
            }
            if (map.size) chapters.set(title, map)
        }
        if (!chapters.size) {
            throw "再漫画详情没有返回章节，可能已下架或需要登录"
        }
        const ts = Number(d.last_updatetime)
        return new ComicDetails({
            title: this.trim(d.title),
            cover: this.trim(d.cover),
            description: this.trim(d.description),
            tags: {
                "作者": tagNames(d.authors),
                "状态": [...tagNames(d.status),
                    this.trim(d.last_update_chapter_name)].filter(Boolean),
                "标签": tagNames(d.types),
            },
            updateTime: ts > 0
                ? new Date(ts * 1000).toISOString().split("T")[0] : "",
            chapters,
            subId: id,
        })
    }

    settings = {
        apiHost: {
            title: "接口域名（失败自动切换）",
            type: "select",
            options: [
                { value: "v4api.zaimanhua.com", text: "v4api.zaimanhua.com（默认）" },
                { value: "v3api.zaimanhua.com", text: "v3api.zaimanhua.com" },
                { value: "manhua.zaimanhua.com", text: "manhua.zaimanhua.com" },
            ],
            default: "v4api.zaimanhua.com",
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
        signTask: {
            title: "每日签到（需登录）",
            type: "switch",
            default: false,
        },
    }
}
