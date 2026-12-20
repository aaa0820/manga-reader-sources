/**
 * 哔咔漫画源（漫读自维护源库）
 *
 * 接口参考：Venera 官方源库 venera-configs 的 picacg.js
 * v1.0.6（key "picacg"）与 keiyoushi Mihon 扩展 Picacomic
 * （versionCode 15，baseUrl manhuabika.com）核对的 App API
 * 协议；handahao666-boop/venera_comic_source 未收录哔咔。
 * 2026-12-20 本机真实接口复测到登录墙（见下）；本文件为
 * 重新实现的版本，未整段照抄。官网 manhuabika.com 是
 * PicaWeb 网页版，内容走 App API。
 *
 * 协议要点：
 * - API https://picaapi.picacomic.com，无已知备用 API 域名；
 *   分流靠 app-channel 请求头（1/2/3，Mihon 默认 2 且把
 *   旧值 3 迁移到 2；其分流 2 还做 DNS 覆写，JS 源做不到，
 *   这里靠多分流竞速切换兜底）。base_url 设置保留上游
 *   同名兼容，用户自填镜像会参与竞速。
 * - 每请求签名：HMAC-SHA256(secret, lower(path+time+nonce
 *   +method+apiKey))，path 含 query 不带前导斜杠；固定头
 *   api-key/accept/app-version/app-uuid/image-quality/
 *   app-platform/app-build-version/Content-Type/user-agent
 *   与上游/Mihon 对齐（build-version 取 45，Mihon 为 44）。
 * - 游客无内容：2026-12-20 实测正确签名、无 token 请求
 *   comics/leaderboard/categories/advanced-search/详情
 *   一律 HTTP 401 {"code":401,"error":"1005","message":
 *   "unauthorized"}，必须账号登录。登录 POST /auth/sign-in
 *   JSON {email,password}（email 字段填哔咔账号/邮箱均可，
 *   无验证码），返回 data.token，之后 authorization 头带
 *   token。本机无账号，登录成功链路未真实验证（mock 覆盖）。
 * - 端点：最新 comics?page&s=dd；分类 comics?page&c={分类}
 *   &s={排序}（作者 a={作者}）；排行 comics/leaderboard
 *   ?tt=H24|D7|D30&ct=VC；随机 comics/random；搜索 POST
 *   comics/advanced-search?page {keyword,sort}；详情
 *   comics/{id}；章节 comics/{id}/eps?page；阅读
 *   comics/{id}/order/{order}/pages?page。排序 dd 新到旧/
 *   da 旧到新/ld 最多爱心/vd 最多绅士指名。响应外壳
 *   {code,message,data}，分页 {docs,total,limit,page,pages}。
 * - 图片 thumb/media 的 fileServer + "/static/" + path，
 *   常见图床 storage1.picacomic.com / s3.picacomic.com /
 *   storage-b.picacomic.com，同 /static/ 路径候选互通靠
 *   探测判定（无账号未真实验证整图，见未测项）。
 *
 * 与上游源的主要差异：
 * - key 沿用官方的 "picacg"，文件名 picacg.js：换源保留
 *   书架/进度（章节 key 用章节 order，与上游顺序号在
 *   order 连续时一致）与源设置（base_url/imageQuality/
 *   appChannel/favoriteSort 同名兼容，token 仍存 loadData
 *   "token"、旧 account 数据可作自动重登凭证）；不能与
 *   官方版同时装。isAdult=true。
 * - 发现页单页多分区：最新更新/日榜/周榜/月榜/随机，
 *   无「推荐」分区（分类里的「大濕推薦」也不收）；广告
 *   卡（无 id/标题/封面或标题含广告）过滤；可选屏蔽词
 *   设置按分类/标签过滤（对齐 Mihon BLOCK_GENRES）。
 * - 登录：源设置填哔咔账号/邮箱+密码点「登录哔咔账号」
 *   （宿主无账号 UI），token 本机保存、自动保持、401
 *   失效自动重登一次、退出后不自动登录。密码只发官方
 *   HTTPS 登录接口 picaapi.picacomic.com（自填镜像不发
 *   密码），不记录不回显。业务拒绝（账号密码错等）中文
 *   报错带服务器提示，不误报网络、不空转分流。
 * - API 基址×分流错峰竞速自动切换（首选立即发、2.5 秒
 *   没回来发下一个、单请求 12 秒、总上限 25 秒），成功
 *   基址/分流记住；403/429/5xx/非 JSON 判线路不可用
 *   自动换，400/404 业务拒绝直接报错。
 * - 详情 5 分钟缓存 + 60 秒中文超时报错；章节分页拉全。
 * - 阅读/封面图床大 Range（前 256KB）同时竞速选快+
 *   吞吐估算（hipmh 1.0.2/baozi 1.0.1 教训），成功图床
 *   记住；封面 onThumbnailLoad 全封面共享一次探测。
 *   带签名参数的图片地址不改写。
 *
 * 未实现：收藏同步、评论、点赞（漫读宿主暂未使用）。
 */
class Picacg extends ComicSource {
    name = "哔咔漫画"

    key = "picacg"

    version = "1.0.0"

    minAppVersion = "1.6.0"

    url = "https://cdn.jsdelivr.net/gh/aaa0820/manga-reader-sources@main/picacg.js"

    description = "哔咔漫画（漫读自维护版）"

    // 成人源标记：宿主 NSFW 安全模式据此模糊或隐藏
    isAdult = true

    static defaultApiUrl = "https://picaapi.picacomic.com"
    // App 协议常量（公开源同款，不是用户登录凭证）
    static apiKey = "C69BAF41DA5ABD1FFEDC6D2FEA56B"
    static signSecret = "~d}$Q7$eIni=V)9\\RK/P.RM4;9[7|@/CA}b~OW!3?EV`:<>M7pddUBL5n|0/*Cn"
    static channels = ["2", "1", "3"]
    static imageHosts = [
        "storage1.picacomic.com",
        "s3.picacomic.com",
        "storage-b.picacomic.com",
    ]
    static imageUserAgent = "okhttp/3.8.1"
    // 分类清单对齐 Mihon Filters（比官方 Venera 源新，含
    // 牛牛不哭）；「大濕推薦」按无推荐分区规则不收
    static categoryNames = [
        "大家都在看", "牛牛不哭", "那年今天", "官方都在看",
        "嗶咔漢化", "全彩", "長篇", "同人", "短篇", "圓神領域",
        "碧藍幻想", "CG雜圖", "純愛", "百合花園", "耽美花園",
        "偽娘哲學", "後宮閃光", "扶他樂園", "單行本", "姐姐系",
        "妹妹系", "SM", "性轉換", "足の恋", "人妻", "NTR",
        "強暴", "非人類", "艦隊收藏", "Love Live", "SAO 刀劍神域",
        "Fate", "東方", "WEBTOON", "禁書目錄", "歐美", "Cosplay",
        "重口地帶", "英語 ENG", "生肉",
    ]
    static sortOptions = [
        "dd-新到旧", "da-旧到新", "ld-最多爱心", "vd-最多绅士指名",
    ]

    init() {
        this._infoCache = new Map()
    }

    trim(v) { return String(v == null ? "" : v).trim() }

    /* ---------- 设置与线路 ---------- */

    // 只接受公开 HTTPS 基址（无路径），上游 base_url 兼容
    static normalizeBase(raw) {
        const s = String(raw || "").trim().replace(/\/+$/, "")
        return /^https:\/\/(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+[a-z]{2,63}$/i
            .test(s) ? s : ""
    }

    get selectedBase() {
        return Picacg.normalizeBase(this.loadSetting("base_url"))
            || Picacg.defaultApiUrl
    }

    get selectedChannel() {
        const v = this.trim(this.loadSetting("appChannel"))
        return Picacg.channels.includes(v) ? v : "2"
    }

    get imageQuality() {
        const v = this.trim(this.loadSetting("imageQuality"))
        return ["original", "medium", "low", "high"].includes(v)
            ? v : "original"
    }

    // 记住的成功线路按选定基址隔离：登录记下的官方基址
    // 不能盖掉用户自填的镜像基址
    rememberedRoute() {
        if (this._goodBase && this._goodChannel
            && this._goodFor === this.selectedBase) {
            return { base: this._goodBase, channel: this._goodChannel }
        }
        try {
            const base = Picacg.normalizeBase(this.loadData("_last_good_base"))
            const channel = this.trim(this.loadData("_last_good_channel"))
            const forBase = this.loadData("_last_good_route_for")
            if (base && Picacg.channels.includes(channel)
                && forBase === this.selectedBase) {
                return { base, channel }
            }
        } catch (e) { /* 读不到就用选定线路 */ }
        return null
    }

    rememberRoute(base, channel) {
        this._goodBase = base
        this._goodChannel = channel
        this._goodFor = this.selectedBase
        try {
            this.saveData("_last_good_base", base)
            this.saveData("_last_good_channel", channel)
            this.saveData("_last_good_route_for", this.selectedBase)
        } catch (e) { /* 记不住不影响本次使用 */ }
    }

    // 竞速候选：记住的成功线路、选定基址×各分流、默认基址
    candidateRoutes() {
        const routes = []
        const seen = new Set()
        const push = (base, channel) => {
            const k = base + "|" + channel
            if (!seen.has(k)) { seen.add(k); routes.push({ base, channel }) }
        }
        const remembered = this.rememberedRoute()
        if (remembered) push(remembered.base, remembered.channel)
        const channels = [...new Set(
            [this.selectedChannel, ...Picacg.channels])]
        for (const ch of channels) push(this.selectedBase, ch)
        for (const ch of channels) push(Picacg.defaultApiUrl, ch)
        return routes.slice(0, 6)
    }

    /* ---------- 签名与请求头 ---------- */

    static nonce() {
        if (typeof createUuid === "function") {
            return createUuid().replace(/-/g, "")
        }
        let s = ""
        for (let i = 0; i < 32; i++) {
            s += "0123456789abcdef"[Math.floor(Math.random() * 16)]
        }
        return s
    }

    buildHeaders(method, path, channel, token) {
        const nonce = Picacg.nonce()
        const time = String(Math.floor(Date.now() / 1000))
        const raw = (path + time + nonce + method.toUpperCase()
            + Picacg.apiKey).toLowerCase()
        const signature = Convert.hmacString(
            Convert.encodeUtf8(Picacg.signSecret),
            Convert.encodeUtf8(raw), "sha256")
        return {
            "api-key": Picacg.apiKey,
            "accept": "application/vnd.picacomic.com.v1+json",
            "app-channel": channel,
            "authorization": token || "",
            "time": time,
            "nonce": nonce,
            "app-version": "2.2.1.3.3.4",
            "app-uuid": "defaultUuid",
            "image-quality": this.imageQuality,
            "app-platform": "android",
            "app-build-version": "45",
            "Content-Type": "application/json; charset=UTF-8",
            "user-agent": Picacg.imageUserAgent,
            "version": "v1.5.4",
            "signature": signature,
            "http_client": "dart:io",
        }
    }

    /* ---------- 账号与 token ---------- */

    get token() {
        try {
            const t = this.loadData("token")
            return typeof t === "string" ? t : ""
        } catch (e) { return "" }
    }

    get isLogged() { return !!this.token }

    credentials() {
        let user = this.trim(this.loadSetting("accountUsername"))
        let pwd = String(this.loadSetting("accountPassword") || "")
        if (!user || !pwd) {
            // 上游 Venera 宿主存的 account=[账号,密码] 兼容
            try {
                const account = this.loadData("account")
                if (Array.isArray(account)) {
                    user = user || this.trim(account[0])
                    pwd = pwd || String(account[1] || "")
                }
            } catch (e) { /* 没有旧凭证就用设置里的 */ }
        }
        return { user, pwd }
    }

    hasCredentials() {
        const c = this.credentials()
        return !!(c.user && c.pwd)
    }

    get loggedOut() {
        try { return !!this.loadData("_logged_out") } catch (e) { return false }
    }

    // 登录：只发官方 HTTPS 接口，分流顺序尝试；业务拒绝
    // （4xx 带服务器提示）立即中文报错不空转，网络/403/
    // 429/5xx 才换分流。密码不记录、不回显
    async login(account, password) {
        if (this._loginBusy) throw "正在登录，请稍候"
        const saved = this.credentials()
        const user = account != null ? this.trim(account) : saved.user
        const pwd = password != null ? String(password) : saved.pwd
        if (!user || !pwd) {
            throw "请先在源设置里填写哔咔账号（或邮箱）和密码，再点登录"
        }
        this._loginBusy = true
        try {
            const remembered = this.rememberedRoute()
            const channels = [...new Set([
                remembered && remembered.channel,
                this.selectedChannel, ...Picacg.channels,
            ].filter(Boolean))]
            let lastError = ""
            for (const channel of channels) {
                let res
                try {
                    res = await Picacg.request(
                        "POST",
                        Picacg.defaultApiUrl + "/auth/sign-in",
                        this.buildHeaders("POST", "auth/sign-in", channel, ""),
                        JSON.stringify({ email: user, password: pwd }),
                        20000)
                } catch (e) {
                    lastError = e instanceof Error ? e.message : String(e)
                    continue
                }
                const json = Picacg.parseJson(res.body)
                const token = json && json.data
                    && typeof json.data.token === "string"
                    ? json.data.token : ""
                if (res.status === 200 && token
                    && (json.code == null || json.code === 200)) {
                    try {
                        this.saveData("token", token)
                        this.deleteData("_logged_out")
                    } catch (e) { /* 存不住本次仍可用 */ }
                    // 自填镜像时不记官方基址，免得盖掉镜像线路
                    if (this.selectedBase === Picacg.defaultApiUrl) {
                        this.rememberRoute(Picacg.defaultApiUrl, channel)
                    }
                    return token
                }
                const serverMsg = Picacg.serverMessage(json)
                if (res.status === 429) {
                    lastError = `分流 ${channel} 返回 HTTP 429`
                        + (serverMsg ? `（${serverMsg}）` : "")
                    continue
                }
                if (res.status >= 400 && res.status < 500
                    && res.status !== 403) {
                    throw "哔咔登录未成功"
                        + (serverMsg ? `（服务器提示：${serverMsg}）` : "")
                        + "，请核对账号和密码或账号状态"
                        + "（没账号先在哔咔官网注册）"
                }
                lastError = `分流 ${channel} 返回 HTTP ${res.status}`
                    + (serverMsg ? `（${serverMsg}）` : "")
            }
            throw "哔咔登录连接失败"
                + (lastError ? `（${lastError}）` : "")
                + "，已自动尝试各分流仍失败，可换地区节点或关 VPN 后重试"
        } finally {
            this._loginBusy = false
        }
    }

    logout() {
        try { this.deleteData("token") } catch (e) { /* 忽略 */ }
        try { this.saveData("_logged_out", "1") } catch (e) { /* 忽略 */ }
    }

    account = {
        login: async (account, password) => {
            await this.login(account, password)
            return "ok"
        },
        logout: () => this.logout(),
        registerWebsite: "https://manhuabika.com/pregister/?",
    }

    // 有凭证、无 token、没主动退出时先自动登录（单飞）
    async ensureToken() {
        if (this.token || this.loggedOut || !this.hasCredentials()) return
        if (!this._loginFlight) {
            this._loginFlight = this.login()
                .finally(() => { this._loginFlight = null })
        }
        await this._loginFlight
    }

    loginRequiredMessage(serverMsg) {
        return "哔咔漫画需要登录才能看（游客接口返回 401"
            + (serverMsg ? `，服务器提示：${serverMsg}` : "")
            + "）。请在源设置里填哔咔账号（或邮箱）和密码，"
            + "点「登录哔咔账号」后重试；没账号先在哔咔官网注册"
    }

    /* ---------- API 请求：基址×分流错峰竞速 ---------- */

    static parseJson(body) {
        try {
            const json = JSON.parse(body)
            return json && typeof json === "object" ? json : null
        } catch (e) { return null }
    }

    static serverMessage(json) {
        if (!json) return ""
        const parts = []
        if (typeof json.message === "string" && json.message) {
            parts.push(json.message.slice(0, 80))
        }
        if (json.error != null && String(json.error)) {
            parts.push("error " + String(json.error).slice(0, 20))
        }
        return parts.join("，")
    }

    static async request(method, url, headers, body, timeoutMs) {
        let timer
        try {
            const send = method === "POST"
                ? Network.post(url, headers, body)
                : Network.get(url, headers)
            return await Promise.race([
                send,
                new Promise((_, reject) => {
                    timer = setTimeout(() => reject(new Error(
                        `连接超时（${Math.round(timeoutMs / 1000)} 秒无响应）`)),
                        timeoutMs)
                }),
            ])
        } finally {
            clearTimeout(timer)
        }
    }

    // 单线路尝试：成功返回 data；抛 {message,fatal,auth}
    async _attemptApi(route, method, path, body, timeoutMs) {
        let res
        try {
            res = await Picacg.request(
                method, route.base + "/" + path,
                this.buildHeaders(method, path, route.channel, this.token),
                body, timeoutMs)
        } catch (e) {
            const msg = e instanceof Error ? e.message : String(e)
            throw {
                message: `连接 ${route.base} 分流 ${route.channel} 失败：${msg}`,
                fatal: false,
            }
        }
        if (!res || typeof res.status !== "number") {
            throw { message: `线路 ${route.base} 返回了无效响应`, fatal: false }
        }
        const json = Picacg.parseJson(res.body)
        const code = json && typeof json.code === "number"
            ? json.code : res.status
        const serverMsg = Picacg.serverMessage(json)
        if (res.status === 200 && code === 200 && json
            && json.data != null) {
            this.rememberRoute(route.base, route.channel)
            return json.data
        }
        if (code === 401 || res.status === 401) {
            throw { message: serverMsg, fatal: true, auth: true }
        }
        if (code === 404 || res.status === 404) {
            throw {
                message: "内容不存在（服务器返回 404"
                    + (serverMsg ? `，${serverMsg}` : "")
                    + "），可能已下架",
                fatal: true,
            }
        }
        if (res.status >= 400 && res.status < 500
            && res.status !== 403 && res.status !== 429 && json) {
            throw {
                message: "哔咔接口业务拒绝（HTTP " + res.status
                    + (serverMsg ? `，服务器提示：${serverMsg}` : "") + "）",
                fatal: true,
            }
        }
        throw {
            message: `线路 ${route.base} 分流 ${route.channel} 返回 HTTP `
                + res.status
                + (serverMsg ? `（${serverMsg}）` : "")
                + (json ? "" : "（非 JSON，可能是拦截页）"),
            fatal: false,
        }
    }

    async _apiRace(method, path, body) {
        const routes = this.candidateRoutes()
        const deadline = Date.now() + 25000
        let lastError = null
        let fatalError = null
        const pending = new Map()
        let started = 0
        const startNext = () => {
            if (started >= routes.length) return false
            const route = routes[started++]
            const remain = Math.max(1000, deadline - Date.now())
            const p = this._attemptApi(
                route, method, path, body, Math.min(12000, remain))
                .then((data) => ({ ok: true, data }),
                    (e) => ({ ok: false, error: e }))
            pending.set(route.base + "|" + route.channel, p)
            return true
        }
        startNext()
        while (pending.size) {
            const racers = [...pending.entries()].map(([k, p]) =>
                p.then((r) => ({ k, ...r })))
            if (started < routes.length) {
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
            pending.delete(r.k)
            if (r.ok) return r.data
            if (r.error && r.error.fatal) { fatalError = r.error; break }
            lastError = r.error
            if (!pending.size) startNext()
        }
        if (fatalError) throw fatalError
        const detail = lastError && lastError.message
            ? `（${lastError.message}）` : ""
        throw {
            message: `哔咔漫画加载失败${detail}：已自动尝试 `
                + `${Math.max(started, 1)} 条线路（基址/分流）仍失败，`
                + "可能是当前网络地区被限制或站点临时故障，"
                + "可关 VPN/换地区节点后重试",
            fatal: true,
        }
    }

    // 取 API data：无 token 有凭证先登录；401 且有凭证、
    // 没退出时自动重登一次再重试；仍 401 给登录提示
    async api(method, path, body) {
        await this.ensureToken()
        try {
            return await this._apiRace(method, path, body)
        } catch (e) {
            if (!e || !e.auth) throw e && e.message ? e.message : e
            if (!this.loggedOut && this.hasCredentials()) {
                try { this.deleteData("token") } catch (err) { /* 忽略 */ }
                await this.login()
                try {
                    return await this._apiRace(method, path, body)
                } catch (e2) {
                    if (e2 && e2.auth) {
                        throw "哔咔登录已失效，自动重登后仍被拒绝（401"
                            + (e2.message ? `，服务器提示：${e2.message}` : "")
                            + "），请核对账号状态或在源设置里重新登录"
                    }
                    throw e2 && e2.message ? e2.message : e2
                }
            }
            throw this.loginRequiredMessage(e.message)
        }
    }

    /* ---------- 列表解析 ---------- */

    blockWords() {
        return this.trim(this.loadSetting("blockGenres"))
            .split(/[,，]/).map((s) => s.trim()).filter(Boolean)
    }

    // 图片对象 -> URL；记住的可用图床优先改写 /static/ 路径
    imageUrl(media) {
        if (!media || typeof media !== "object") return ""
        const path = this.trim(media.path).replace(/^\/+/, "")
        if (!path) return ""
        const remembered = this.rememberedImageHost()
        if (remembered) return `https://${remembered}/static/${path}`
        const server = this.trim(media.fileServer).replace(/\/+$/, "")
        if (/^https:\/\//i.test(server)) return `${server}/static/${path}`
        return ""
    }

    parseComic(c) {
        if (!c || c._id == null) return null
        const title = this.trim(c.title)
        const cover = this.imageUrl(c.thumb)
        if (!title || !cover || /广告|廣告/.test(title)) return null
        const categories = Array.isArray(c.categories)
            ? c.categories.map((s) => this.trim(s)).filter(Boolean) : []
        const tags = Array.isArray(c.tags)
            ? c.tags.map((s) => this.trim(s)).filter(Boolean) : []
        const blocked = this.blockWords()
        if (blocked.length
            && [...categories, ...tags].some((t) => blocked.includes(t))) {
            return null
        }
        const likes = c.totalLikes != null ? c.totalLikes : c.likesCount
        return new Comic({
            id: String(c._id),
            title,
            subTitle: this.trim(c.author),
            cover,
            tags: [...new Set([...categories, ...tags])],
            description: likes != null ? `${likes} 爱心` : "",
        })
    }

    parseList(list) {
        const seen = new Set()
        const out = []
        for (const c of Array.isArray(list) ? list : []) {
            const comic = this.parseComic(c)
            if (comic && !seen.has(comic.id)) {
                seen.add(comic.id)
                out.push(comic)
            }
        }
        return out
    }

    // 分页列表 {docs,pages} -> {comics,maxPage}
    parsePaged(data, page) {
        const box = data && data.comics
        if (!box || !Array.isArray(box.docs)) {
            throw "哔咔接口返回的列表无法识别，可能是站点改版，"
                + "请稍后重试"
        }
        return {
            comics: this.parseList(box.docs),
            maxPage: Math.max(page, Number(box.pages) || page),
        }
    }

    parseFlat(data) {
        if (!data || !Array.isArray(data.comics)) {
            throw "哔咔接口返回的列表无法识别，可能是站点改版，"
                + "请稍后重试"
        }
        return { comics: this.parseList(data.comics), maxPage: 1 }
    }

    static sortOf(options) {
        const v = options && options[0]
        return ["dd", "da", "ld", "vd"].includes(v) ? v : "dd"
    }

    async loadLatest(page, sort) {
        const p = Math.max(1, page || 1)
        const data = await this.api(
            "GET", `comics?page=${p}&s=${sort || "dd"}`)
        return this.parsePaged(data, p)
    }

    async loadLeaderboard(tt) {
        const data = await this.api(
            "GET", `comics/leaderboard?tt=${tt}&ct=VC`)
        return this.parseFlat(data)
    }

    async loadRandom() {
        const data = await this.api("GET", "comics/random")
        return this.parseFlat(data)
    }

    /* ---------- 发现页 ---------- */

    explore = [
        {
            title: "哔咔漫画",
            type: "singlePageWithMultiPart",
            load: async () => {
                // 游客无内容：没 token 没凭证直接给登录提示，
                // 不发一串注定 401 的请求
                await this.ensureToken()
                if (!this.token) throw this.loginRequiredMessage("")
                const jobs = [
                    ["最新更新", this.loadLatest(1, "dd")],
                    ["日榜", this.loadLeaderboard("H24")],
                    ["周榜", this.loadLeaderboard("D7")],
                    ["月榜", this.loadLeaderboard("D30")],
                    ["随机", this.loadRandom()],
                ]
                const settled = await Promise.all(jobs.map(
                    async ([title, promise]) => {
                        try {
                            const r = await promise
                            return [title, r.comics.slice(0, 12), null]
                        } catch (e) {
                            return [title, [], e]
                        }
                    }))
                const out = {}
                let firstError = null
                for (const [title, comics, error] of settled) {
                    if (comics.length) out[title] = comics
                    else if (error && !firstError) firstError = error
                }
                if (!Object.keys(out).length) {
                    throw firstError
                        || "哔咔漫画发现页没有返回任何内容，请稍后重试"
                }
                return out
            },
        },
    ]

    /* ---------- 分类与排行 ---------- */

    category = {
        title: "哔咔漫画",
        enableRankingPage: true,
        parts: [
            {
                name: "常用",
                type: "fixed",
                categories: ["最新更新", "随机漫画", "日榜", "周榜", "月榜"],
                categoryParams: [
                    "latest", "random",
                    "rank:H24", "rank:D7", "rank:D30",
                ],
                itemType: "category",
            },
            {
                name: "主题",
                type: "fixed",
                categories: Picacg.categoryNames,
                categoryParams: Picacg.categoryNames.map((n) => "c:" + n),
                itemType: "category",
            },
        ],
    }

    categoryComics = {
        load: async (category, param, options, page) => {
            const p = Math.max(1, page || 1)
            const sort = Picacg.sortOf(options)
            const s = this.trim(param)
            if (s === "latest" || category === "最新更新") {
                return this.loadLatest(p, sort)
            }
            if (s === "random" || category === "随机漫画") {
                return this.loadRandom()
            }
            let m
            if ((m = /^rank:(H24|D7|D30)$/.exec(s))) {
                return this.loadLeaderboard(m[1])
            }
            // 主题分类；param "c"/"a" 为上游 onClickTag 旧格式
            let key = null
            let value = ""
            if (s.startsWith("c:")) { key = "c"; value = s.slice(2) }
            else if (s === "c" || s === "a") { key = s; value = category }
            else if (Picacg.categoryNames.includes(category)) {
                key = "c"; value = category
            }
            if (!key || !this.trim(value)) {
                throw `哔咔漫画不支持分类「${category}」`
            }
            const path = `comics?page=${p}&${key}=`
                + `${encodeURIComponent(value)}&s=${sort}`
            const data = await this.api("GET", path)
            return this.parsePaged(data, p)
        },
        optionList: [{ options: Picacg.sortOptions }],
        ranking: {
            options: ["H24-日榜", "D7-周榜", "D30-月榜"],
            load: async (option, page) => {
                const tt = ["H24", "D7", "D30"].includes(option)
                    ? option : "H24"
                return this.loadLeaderboard(tt)
            },
        },
    }

    /* ---------- 搜索 ---------- */

    search = {
        load: async (keyword, options, page) => {
            const kw = this.trim(keyword)
            if (!kw) throw "请输入搜索关键词"
            const p = Math.max(1, page || 1)
            const data = await this.api(
                "POST", `comics/advanced-search?page=${p}`,
                JSON.stringify({
                    keyword: kw,
                    sort: Picacg.sortOf(options),
                }))
            return this.parsePaged(data, p)
        },
        optionList: [{ options: Picacg.sortOptions, label: "排序" }],
    }

    /* ---------- 详情与章节 ---------- */

    comic = {
        loadInfo: async (id) => {
            const key = this.trim(id)
            if (!/^[a-z0-9_-]+$/i.test(key)) {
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
                            "哔咔漫画详情加载超时（60 秒）：多半是接口"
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
            const id = this.trim(comicId)
            const order = this.trim(epId)
            if (!/^[a-z0-9_-]+$/i.test(id) || !/^\d+$/.test(order)) {
                throw "无法解析章节编号，请从详情页重新打开这一话"
            }
            const first = await this.api(
                "GET", `comics/${id}/order/${order}/pages?page=1`)
            const box = first && first.pages
            if (!box || !Array.isArray(box.docs)) {
                throw "哔咔接口返回的章节图片无法识别，"
                    + "可能是站点改版，请稍后重试"
            }
            const pages = Math.max(1, Number(box.pages) || 1)
            if (pages > 100) {
                throw "哔咔漫画章节分页异常（超过 100 页），"
                    + "未返回不完整章节，请刷新重试"
            }
            const rest = []
            for (let p = 2; p <= pages; p++) {
                rest.push(this.api(
                    "GET", `comics/${id}/order/${order}/pages?page=${p}`)
                    .then((data) => {
                        if (!data || !data.pages
                            || !Array.isArray(data.pages.docs)) {
                            throw "哔咔接口返回的章节图片无法识别，"
                                + "未返回不完整章节，请刷新重试"
                        }
                        return data.pages.docs
                    }))
            }
            const docs = [box.docs, ...(await Promise.all(rest))].flat()
            const images = []
            const seen = new Set()
            for (const doc of docs) {
                const url = this.imageUrl(doc && doc.media)
                if (!url || seen.has(url)) continue
                seen.add(url)
                images.push(url)
            }
            if (!images.length) {
                throw "这一话没有返回图片，可能是需要登录、"
                    + "已下架或站点改版"
            }
            return { images: await this.rewriteImages(images) }
        },

        // 封面改写到竞速胜出的图床；探测全失败退回原地址
        onThumbnailLoad: async (url) => {
            const headers = Picacg.imageHeaders()
            const p = Picacg.splitStatic(url)
            if (!p) return { url, headers }
            const host = await this.pickImageHost(p.pathQuery, p.host, true)
            return {
                url: host
                    ? `https://${host}/static/${p.pathQuery}`
                    : url,
                headers,
            }
        },
        onImageLoad: async (url) => ({
            url,
            headers: Picacg.imageHeaders(),
        }),

        onClickTag: (namespace, tag) => {
            if (namespace === "作者") {
                return { action: "category", keyword: tag, param: "a" }
            }
            if (namespace === "分类") {
                return { action: "category", keyword: tag, param: "c" }
            }
            return { action: "search", keyword: tag, param: null }
        },
    }

    static imageHeaders() {
        return {
            "User-Agent": Picacg.imageUserAgent,
            "Accept": "image/avif,image/webp,image/*,*/*;q=0.8",
            "Referer": "https://manhuabika.com/",
        }
    }

    async loadInfoUncached(id) {
        const [infoData, eps] = await Promise.all([
            this.api("GET", `comics/${id}`),
            this.loadEps(id),
        ])
        const info = infoData && infoData.comic
        if (!info || !this.trim(info.title)) {
            throw "哔咔漫画详情没有返回内容，可能是作品已下架"
        }
        const tags = {}
        if (this.trim(info.author)) tags["作者"] = [this.trim(info.author)]
        if (this.trim(info.chineseTeam)) {
            tags["汉化组"] = [this.trim(info.chineseTeam)]
        }
        const categories = Array.isArray(info.categories)
            ? info.categories.map((s) => this.trim(s)).filter(Boolean) : []
        if (categories.length) tags["分类"] = categories
        const tagNames = Array.isArray(info.tags)
            ? info.tags.map((s) => this.trim(s)).filter(Boolean) : []
        if (tagNames.length) tags["标签"] = tagNames
        tags["状态"] = [info.finished ? "已完结" : "连载中"]
        tags["章节"] = [`共 ${eps.size} 话`]
        let updateTime
        const updated = new Date(info.updated_at || info.created_at || "")
        if (!Number.isNaN(updated.getTime())) {
            updateTime = `${updated.getFullYear()}-`
                + `${updated.getMonth() + 1}-${updated.getDate()}`
        }
        return new ComicDetails({
            title: this.trim(info.title),
            cover: this.imageUrl(info.thumb),
            description: this.trim(info.description),
            tags,
            chapters: eps,
            updateTime,
            subId: id,
        })
    }

    async loadEps(id) {
        const first = await this.api("GET", `comics/${id}/eps?page=1`)
        const box = first && first.eps
        if (!box || !Array.isArray(box.docs)) {
            throw "哔咔接口返回的章节目录无法识别，"
                + "可能是站点改版，请稍后重试"
        }
        const pages = Math.max(1, Number(box.pages) || 1)
        if (pages > 100) {
            throw "哔咔漫画章节目录分页异常（超过 100 页），"
                + "请刷新重试"
        }
        const rest = []
        for (let p = 2; p <= pages; p++) {
            rest.push(this.api("GET", `comics/${id}/eps?page=${p}`)
                .then((data) => {
                    if (!data || !data.eps
                        || !Array.isArray(data.eps.docs)) {
                        throw "哔咔接口返回的章节目录无法识别，"
                            + "请刷新重试"
                    }
                    return data.eps.docs
                }))
        }
        const docs = [box.docs, ...(await Promise.all(rest))].flat()
        docs.sort((a, b) => (Number(a.order) || 0) - (Number(b.order) || 0))
        const chapters = new Map()
        for (const ep of docs) {
            const order = Number(ep && ep.order)
            if (!Number.isFinite(order) || order <= 0) continue
            const key = String(order)
            if (!chapters.has(key)) {
                chapters.set(key, this.trim(ep.title) || `第${order}话`)
            }
        }
        if (!chapters.size) {
            throw "这部漫画暂无可读章节，可能是未上架或站点改版"
        }
        return chapters
    }

    /* ---------- 图片图床竞速 ---------- */

    // /static/ 图片 URL -> {host,pathQuery}；带签名参数的
    // 返回 null 不改写（pathQuery 含 query 时探测原样带）
    static splitStatic(url) {
        const m = /^https:\/\/([^/]+)\/static\/([^#]+)$/i
            .exec(String(url || "").trim())
        if (!m) return null
        if (/[?&](sign|signature|token|expires)=/i.test(m[2])) return null
        return { host: m[1].toLowerCase(), pathQuery: m[2] }
    }

    rememberedImageHost() {
        if (this._goodImageHost) return this._goodImageHost
        try {
            const last = this.loadData("_last_good_image_host")
            if (typeof last === "string" && last.includes(".")) return last
        } catch (e) { /* 读不到就重新探测 */ }
        return ""
    }

    rememberImageHost(host) {
        this._goodImageHost = host
        this._goodImageAt = Date.now()
        try {
            this.saveData("_last_good_image_host", host)
        } catch (e) { /* 记不住不影响本次使用 */ }
    }

    candidateImageHosts(originalHost) {
        const picked = this.trim(this.loadSetting("imageHost"))
        return [...new Set([
            this.rememberedImageHost(),
            picked && picked !== "auto" ? picked : "",
            ...Picacg.imageHosts,
            originalHost,
        ].filter(Boolean))]
    }

    // 单图床探测：大 Range（前 256KB）模拟整图下载，按
    // 吞吐估算整图耗时，超安全线判不可用（hipmh 教训）
    static probeBytes = 262144
    static probeMaxFullMs = 18000

    async _probeImageHost(host, pathQuery, timeoutMs) {
        let res
        let timer
        const startedAt = Date.now()
        try {
            res = await Promise.race([
                Network.get(`https://${host}/static/${pathQuery}`, {
                    ...Picacg.imageHeaders(),
                    "Range": `bytes=0-${Picacg.probeBytes - 1}`,
                }),
                new Promise((_, reject) => {
                    timer = setTimeout(() => reject(new Error(
                        `下载校验量超时（${Math.round(timeoutMs / 1000)} 秒未下完 `
                        + `${Math.round(Picacg.probeBytes / 1024)}KB）`)),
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
        if (total > received && received > 0) {
            const estFullMs = elapsed * total / received
            if (estFullMs > Picacg.probeMaxFullMs) {
                throw `下载太慢（${Math.round(received / 1024)}KB 用了 `
                    + `${(elapsed / 1000).toFixed(1)} 秒，整图预计 `
                    + `${Math.round(estFullMs / 1000)} 秒）`
            }
        } else if (!total && received > 0
            && received < Picacg.probeBytes
            && received / elapsed < 16) {
            throw `下载太慢（吞吐约 ${Math.round(received / elapsed)}KB/s）`
        }
        return host
    }

    // 选图床：候选同时竞速谁先下完校验量谁胜并记住。
    // cover=true 时全封面共享一次探测、全失败返回 ""
    // （退回原地址）且 2 分钟内不再探；正文全失败抛错
    async pickImageHost(pathQuery, originalHost, cover) {
        if (this._goodImageHost
            && Date.now() - (this._goodImageAt || 0) < 10 * 60 * 1000) {
            return this._goodImageHost
        }
        if (cover && this._coverProbeFailedAt
            && Date.now() - this._coverProbeFailedAt < 2 * 60 * 1000) {
            return ""
        }
        if (cover && this._coverProbePromise) {
            return this._coverProbePromise
        }
        const hosts = this.candidateImageHosts(originalHost)
        const run = async () => {
            const deadline = Date.now() + (cover ? 6000 : 10000)
            const errors = []
            const pending = new Map()
            for (const host of hosts) {
                const remain = deadline - Date.now()
                const p = this._probeImageHost(
                    host, pathQuery,
                    Math.max(1000, Math.min(cover ? 5000 : 8000, remain)))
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
                errors.push(`${r.host} ${r.error}`)
            }
            if (cover) {
                this._coverProbeFailedAt = Date.now()
                return ""
            }
            throw "哔咔漫画图片加载失败：已自动尝试 "
                + `${hosts.length} 个图床均不可用`
                + (errors.length ? `（${errors.join("；")}）` : "")
                + "。多半是当前 VPN 出口拦截或拖慢了图床，"
                + "可换地区节点或关 VPN 后重试"
        }
        if (!cover) return run()
        this._coverProbePromise = run()
            .finally(() => { this._coverProbePromise = null })
        return this._coverProbePromise
    }

    async rewriteImages(images) {
        const parts = images.map((u) => Picacg.splitStatic(u))
        const first = parts.find(Boolean)
        if (!first) return images
        const host = await this.pickImageHost(first.pathQuery, first.host, false)
        return images.map((url, i) => {
            const p = parts[i]
            if (!p) return url
            return `https://${host}/static/${p.pathQuery}`
        })
    }

    /* ---------- 链接识别与设置 ---------- */

    link = {
        domains: ["manhuabika.com", "picacomic.com"],
        linkToId: (url) => {
            const s = String(url == null ? "" : url)
            const reader = /\/comic\/reader\/([^/?#]+)/.exec(s)
            if (reader) return reader[1]
            const m = /\/comic\/([^/?#]+)/.exec(s)
            return m ? m[1] : null
        },
    }

    settings = {
        base_url: {
            title: "API地址（末尾不要加斜杠，失败自动切换分流）",
            type: "input",
            default: Picacg.defaultApiUrl,
            description: "默认官方 API；自填镜像只用于读接口，"
                + "登录密码始终只发官方接口。",
        },
        appChannel: {
            title: "分流（不可达自动换）",
            type: "select",
            options: [
                { value: "2", text: "分流2（默认）" },
                { value: "1", text: "分流1" },
                { value: "3", text: "分流3" },
            ],
            default: "2",
        },
        imageQuality: {
            title: "图片质量",
            type: "select",
            options: [
                { value: "original", text: "原图（默认）" },
                { value: "high", text: "高" },
                { value: "medium", text: "中" },
                { value: "low", text: "低" },
            ],
            default: "original",
        },
        imageHost: {
            title: "图片图床（正文/封面，不可达自动换）",
            type: "select",
            options: [
                { value: "auto", text: "自动（竞速选快，推荐）" },
                ...Picacg.imageHosts.map((h) => ({
                    value: h, text: h + " 优先",
                })),
            ],
            default: "auto",
        },
        blockGenres: {
            title: "屏蔽词（选填）",
            type: "input",
            default: "",
            description: "按分类/标签过滤漫画，多个词用逗号分隔。",
        },
        accountUsername: {
            title: "哔咔账号/邮箱（必填，游客看不了）",
            type: "input",
            default: "",
            description: "填官方账号和密码后点「登录哔咔账号」，"
                + "之后自动保持登录、过期自动重登。",
        },
        accountPassword: {
            title: "哔咔账号密码（必填）",
            type: "input",
            default: "",
            description: "只存本机、只发哔咔官方 HTTPS 登录接口。",
        },
        loginAccount: {
            title: "登录哔咔账号",
            type: "callback",
            buttonText: "登录",
            callback: async () => {
                await this.login()
                UI.showMessage("哔咔漫画登录成功")
            },
        },
        logoutAccount: {
            title: "退出哔咔登录",
            type: "callback",
            buttonText: "退出",
            callback: () => {
                this.logout()
                UI.showMessage("已退出哔咔登录")
            },
        },
        favoriteSort: {
            title: "收藏排序（上游设置兼容）",
            type: "select",
            options: [
                { value: "dd", text: "新到旧" },
                { value: "da", text: "旧到新" },
            ],
            default: "dd",
        },
    }
}
