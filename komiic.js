/**
 * Komiic 源（漫读自维护源库）
 *
 * 接口参考：handahao 合集收录的 Komiic 双域名版
 * komiic_dual.js v1.0.8（用户现装上游版）、Venera
 * 官方源库 venera-configs 的 komiic.js v1.0.3 与
 * keiyoushi Mihon 扩展 zh/komiic（GraphQL 接口、
 * 分类/排序/状态筛选、CHAPTER_FILTER 设置、镜像
 * 域名 komiic.com / komiic.cc）核对的站点协议，
 * 2026-12-21 本机真实接口复测；本文件为重新实现
 * 的版本，未整段照抄。
 *
 * 协议要点（实测）：
 * - 站点 komiic.cc（国内直连，上游默认）与
 *   komiic.com（原版）同为官方域名，接口
 *   POST /api/query（GraphQL）。本机出口下 .cc
 *   偶发连接提前关闭/响应慢、.com 较快，故双
 *   域名错峰竞速、胜出记住，默认不用手动切。
 * - 作品 id 与章节 key 均为数字字符串（如作品
 *   2033、章节 54723），与上游 v1.0.8 一致，
 *   换源保留书架/进度。章节 type 分 book（卷）
 *   与 chapter（话），服务器按序交错返回，本源
 *   保持服务器顺序（上游把卷全提前会打乱「下一
 *   章」），章节名沿用上游「卷{serial}」/
 *   「{serial}」。CHAPTER_FILTER 设置沿用 Mihon
 *   的键名与取值（all/chapter/book）。
 * - 正文图走图片票据协议 imageTicketsByChapterId：
 *   返回签名 URL + ticket + 过期时间（约 10 分钟），
 *   加载须带 X-Image-Ticket 头（不带实测 401）；
 *   img.komiic.com 与 img.komiic.cc 同票同路径
 *   互通（实测），竞速选快。票据图片 URL 沿用
 *   上游 komiic-ticket: 标记编码，onImageLoad
 *   解码加头。票据过期需重新打开章节刷新。
 *   旧 imagesByChapterId + /api/image/{kid} 仅作
 *   票据为空时的兜底（游客可能拿不到图）。
 * - 封面 public.komiic.com 与 public.komiic.cc
 *   同路径互通（实测），竞速选快并记住改写。
 * - 游客可读发现/分类/排行/搜索/详情/正文
 *   （2026-12-21 实测）；游客每日图片额度用尽
 *   或需登录时，源设置填邮箱密码登录（官方
 *   POST /api/login，无验证码，错密回 200 空体
 *   实测），token 存本机（沿用上游 saveData 的
 *   token/account 键名），失效自动重登；密码只
 *   发官方 HTTPS komiic.com / komiic.cc，自填
 *   镜像不发密码。
 *
 * 与上游源的主要差异：
 * - key 沿用上游的 "Komiic"：换源保留书架/进度/
 *   设置，不能与上游版同时装。base_url 设置与
 *   上游同名同值（默认 https://komiic.cc）。
 * - 发现页最近更新/月排行/綜合排行，不设推荐
 *   分区；分类含常用/主题（主题表按站点
 *   allCategory 实测 71 类更新，上游固定表已
 *   过时），带排序/状态选项；排行月/綜合两榜。
 * - 域名错峰竞速（选定域名→komiic.cc→
 *   komiic.com，失败自动重试），成功域名记住；
 *   业务拒绝（不存在/额度/需登录）不换域名、
 *   直接中文报错带服务器提示，不误报网络问题。
 * - 正文/封面返回前用首图 256KB 大 Range 同时
 *   竞速图床后缀验吞吐，403/401 自动换请求头
 *   组合，胜出图床+组合记住改写（旧书架封面
 *   也经注册改写）。
 * - 详情 5 分钟缓存 + 60 秒中文超时报错；详情
 *   带简介/状态/相关作品（相关加载失败不阻塞）。
 *
 * 未实现：收藏同步、评论（漫读宿主暂未使用；
 * 上游源有此二项，宿主启用后再补）。
 */
class Komiic extends ComicSource {
    name = "Komiic"

    key = "Komiic"

    version = "1.0.0"

    minAppVersion = "1.6.0"

    url = "https://cdn.jsdelivr.net/gh/aaa0820/manga-reader-sources@main/komiic.js"

    description = "Komiic（漫读自维护版）"

    // Mihon 标 MIXED（含成人分类），声明成人源
    isAdult = true

    static bases = ["https://komiic.cc", "https://komiic.com"]
    static officialHosts = ["komiic.cc", "komiic.com"]
    static ticketMarker = "komiic-ticket:"
    static desktopUA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) "
        + "AppleWebKit/537.36 (KHTML, like Gecko) "
        + "Chrome/131.0.0.0 Safari/537.36"
    static mobileUA = "Mozilla/5.0 (Linux; Android 14; Pixel 7) "
        + "AppleWebKit/537.36 (KHTML, like Gecko) "
        + "Chrome/131.0.0.0 Mobile Safari/537.36"
    static probeBytes = 262144
    static probeMaxFullMs = 18000
    static pageSize = 30

    // 主题分类：站点 allCategory 实测（2026-12-21，
    // 71 类），id 与上游固定表同体系
    static categoryMap = [
        ["全部", "0"], ["愛情", "1"], ["搞笑", "5"],
        ["劇情", "97"], ["戲劇", "58"], ["冒險", "8"],
        ["格鬥", "13"], ["動作", "64"], ["戰鬥", "54"],
        ["生存", "59"], ["武俠", "35"], ["魔幻", "11"],
        ["魔法", "12"], ["黑暗奇幻", "57"], ["科幻", "17"],
        ["機戰", "36"], ["賽博龐克", "277"], ["懸疑", "7"],
        ["推理", "23"], ["偵探", "25"], ["犯罪", "93"],
        ["恐怖", "9"], ["驚悚", "48"], ["策略", "60"],
        ["百合", "18"], ["耽美", "16"], ["友情", "92"],
        ["親情", "247"], ["性轉換", "70"], ["偽娘", "26"],
        ["校園", "4"], ["職場", "10"], ["生活", "6"],
        ["日常", "78"], ["家庭", "276"], ["異世界", "47"],
        ["轉生", "56"], ["穿越", "88"], ["後宮", "2"],
        ["社會", "31"], ["政治", "61"], ["歷史", "32"],
        ["宮廷", "255"], ["戰爭", "33"], ["美食", "27"],
        ["醫療", "85"], ["音樂", "37"], ["舞蹈", "34"],
        ["競技", "22"], ["體育", "40"], ["復仇", "55"],
        ["黑道", "42"], ["賭博", "114"], ["同人", "164"],
        ["青春", "81"], ["熱血", "21"], ["勵志", "15"],
        ["成長", "184"], ["治癒", "19"], ["溫馨", "129"],
        ["萌系", "20"], ["神鬼", "3"], ["心理", "87"],
        ["黑暗", "62"], ["致鬱", "86"], ["少女", "113"],
        ["青年", "246"], ["女性向", "123"], ["宅男", "14"],
        ["成人", "51"], ["四格", "28"], ["雜誌", "24"],
    ]

    static comicFields = "id title description status year imageUrl "
        + "authors { id name } categories { id name } "
        + "dateUpdated monthViews views favoriteCount warnings"

    init() {
        this._infoCache = new Map()
    }

    /* ---------- 设置与域名 ---------- */

    static normalizeBase(raw) {
        if (typeof raw !== "string") return ""
        const base = raw.trim().replace(/\/+$/, "")
        if (!/^https:\/\/[^/]+$/i.test(base)) return ""
        return base.toLowerCase()
    }

    get selectedBase() {
        return Komiic.normalizeBase(this.loadSetting("base_url"))
            || Komiic.bases[0]
    }

    get activeBase() {
        if (this._activeBase && this._activeFor === this.selectedBase) {
            return this._activeBase
        }
        try {
            const last = this.loadData("_last_good_base")
            const lastFor = this.loadData("_last_good_base_for")
            if (Komiic.normalizeBase(last)
                && lastFor === this.selectedBase) {
                return Komiic.normalizeBase(last)
            }
        } catch (e) { /* 读不到就用选定域名 */ }
        return this.selectedBase
    }

    candidateBases() {
        return [...new Set([this.activeBase, this.selectedBase,
            ...Komiic.bases])]
    }

    rememberBase(base) {
        this._activeBase = base
        this._activeFor = this.selectedBase
        try {
            this.saveData("_last_good_base", base)
            this.saveData("_last_good_base_for", this.selectedBase)
        } catch (e) { /* 记不住不影响本次使用 */ }
    }

    get token() {
        try {
            if (this.loadData("_logged_out")) return ""
            const t = this.loadData("token")
            return typeof t === "string" ? t : ""
        } catch (e) { return "" }
    }

    headersFor(base) {
        const headers = {
            "User-Agent": Komiic.desktopUA,
            "Accept": "application/json",
            "Accept-Language": "zh-TW,zh;q=0.9,zh-CN;q=0.8",
            "Content-Type": "application/json",
            "Referer": base + "/",
        }
        if (this.token) headers["Authorization"] = "Bearer " + this.token
        return headers
    }

    /* ---------- GraphQL 请求：多域名错峰竞速 ---------- */

    // 服务器提示提取（GraphQL errors / JSON message）
    errorTip(body) {
        try {
            const data = JSON.parse(body)
            if (Array.isArray(data.errors) && data.errors.length) {
                return String(data.errors[0].message || "")
            }
            return String(data.message || data.msg || "")
        } catch (e) { return "" }
    }

    classifyError(status, tip) {
        const text = tip || ""
        if (status === 402
            || /quota|image limit|daily.*limit|rate limit|額度|额度|次數已達|次数已达|上限/i
                .test(text)) {
            return {
                message: "Komiic 图片额度已用尽"
                    + (tip ? `（服务器提示：${tip}）` : "")
                    + "。游客有每日图片额度，请在源设置填邮箱密码"
                    + "登录后重试，或明天再来",
                fatal: true, quota: true,
            }
        }
        if (status === 401
            || /token|unauthorized|not logged|login required|請先登|请先登|未登入|未登录/i
                .test(text)) {
            return {
                message: "Komiic 登录已失效或需要登录"
                    + (tip ? `（服务器提示：${tip}）` : "")
                    + "。请在源设置填邮箱密码登录后重试",
                fatal: true, auth: true,
            }
        }
        return null
    }

    async _queryAttempt(base, payload, timeoutMs) {
        let res
        let timer
        try {
            res = await Promise.race([
                Network.post(base + "/api/query",
                    this.headersFor(base), JSON.stringify(payload)),
                new Promise((_, reject) => {
                    timer = setTimeout(() => reject(new Error(
                        `连接 ${base} 超时（${Math.round(timeoutMs / 1000)} 秒无响应）`)),
                        timeoutMs)
                }),
            ])
        } catch (e) {
            const msg = e instanceof Error ? e.message : String(e)
            throw {
                message: msg.includes(base) ? msg : `连接 ${base} 失败：${msg}`,
                fatal: false,
            }
        } finally {
            clearTimeout(timer)
        }
        const body = typeof res.body === "string" ? res.body : ""
        const tip = this.errorTip(body)
        const classified = this.classifyError(res.status, tip)
        if (classified) throw classified
        if (res.status === 403 || res.status === 429
            || res.status >= 500 || res.status === 404) {
            throw {
                message: `域名 ${base} 返回 HTTP ${res.status}`
                    + (tip ? `（服务器提示：${tip}）` : ""),
                fatal: false,
            }
        }
        if (res.status !== 200) {
            throw {
                message: `Komiic 返回 HTTP ${res.status}`
                    + (tip ? `（服务器提示：${tip}）` : ""),
                fatal: true,
            }
        }
        let json
        try { json = JSON.parse(body) } catch (e) {
            throw {
                message: `域名 ${base} 返回的内容无法解析，可能是拦截页或站点改版`,
                fatal: false,
            }
        }
        if (Array.isArray(json.errors) && json.errors.length) {
            const message = String(json.errors[0].message || "")
            const known = this.classifyError(200, message)
            if (known) throw known
            throw {
                message: `Komiic 请求失败（服务器提示：${message}）`,
                fatal: true,
            }
        }
        if (!json.data || typeof json.data !== "object") {
            throw {
                message: `域名 ${base} 返回了空数据，可能是拦截页或站点改版`,
                fatal: false,
            }
        }
        return json.data
    }

    async _queryRace(payload, opts) {
        const o = opts || {}
        // 站点偶发连接提前关闭（实测）：候选域名竞速外
        // 再给活跃域名留一次重试名额，错峰发出
        const queue = [...this.candidateBases(), this.activeBase]
        const deadline = Date.now() + (o.deadlineMs || 25000)
        const staggerMs = o.staggerMs || 2500
        const singleMs = o.timeoutMs || 12000
        let lastError = null
        let fatalError = null
        const attempt = async (base) => {
            const remain = deadline - Date.now()
            if (remain <= 0) throw { message: "请求超时", fatal: false }
            const data = await this._queryAttempt(
                base, payload, Math.min(singleMs, remain))
            this.rememberBase(base)
            return data
        }
        const pending = new Map()
        let started = 0
        let seq = 0
        const startNext = () => {
            if (started >= queue.length) return false
            const base = queue[started++]
            const id = seq++
            const p = attempt(base).then(
                (data) => ({ ok: true, data }),
                (e) => ({ ok: false, error: e }))
            pending.set(id, { base, p })
            return true
        }
        startNext()
        while (pending.size) {
            const racers = [...pending.entries()].map(([id, e]) =>
                e.p.then((r) => ({ id, base: e.base, ...r })))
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
            err.quota = !!fatalError.quota
            throw err
        }
        const detail = lastError && lastError.message
            ? `（${lastError.message}）` : ""
        throw `Komiic 加载失败${detail}：已自动尝试 `
            + `${Math.max(started, 1)} 次仍失败，`
            + "可能是当前网络地区被限制或站点临时故障，"
            + "可关 VPN/换地区节点后重试"
    }

    // 带登录自愈：token 失效有账号密码就重登重试，
    // 没账号就清掉坏 token 以游客重试（游客可读）
    async query(operationName, variables, query, opts) {
        const payload = { operationName, variables, query }
        try {
            return await this._queryRace(payload, opts)
        } catch (e) {
            if (!e || (!e.auth && !e.quota)) throw e
            const { account, password } = this.savedCredentials()
            let loggedOut = false
            try { loggedOut = !!this.loadData("_logged_out") } catch (err) { /* 忽略 */ }
            if (account && password && !loggedOut) {
                await this.login(account, password)
                return this._queryRace(payload, opts)
            }
            if (e.auth && this.token) {
                try { this.deleteData("token") } catch (err) { /* 忽略 */ }
                return this._queryRace(payload, opts)
            }
            throw e
        }
    }

    /* ---------- 账号登录（游客优先，无验证码） ---------- */

    savedCredentials() {
        try {
            const account = String(this.loadSetting("account") || "").trim()
            const password = String(this.loadSetting("password") || "")
            if (account && password) return { account, password }
        } catch (e) { /* 继续看上游存值 */ }
        try {
            // 上游 v1.0.8 登录后把 [邮箱, 密码] 存在
            // saveData("account")，同名兼容自动重登
            const saved = this.loadData("account")
            if (Array.isArray(saved) && saved.length >= 2) {
                return {
                    account: String(saved[0] || "").trim(),
                    password: String(saved[1] || ""),
                }
            }
        } catch (e) { /* 忽略 */ }
        return { account: "", password: "" }
    }

    async login(account, password) {
        const saved = this.savedCredentials()
        const user = String(account != null ? account : saved.account).trim()
        const pwd = password != null ? String(password) : saved.password
        if (!user || !pwd) {
            throw "请先在源设置里填写 Komiic 邮箱和密码"
        }
        if (this._loginBusy) throw "正在登录，请稍候"
        this._loginBusy = true
        try {
            // 密码只发官方 HTTPS（komiic.cc / komiic.com），
            // 自填镜像不参与登录；网络失败换官方域名重试，
            // 业务拒绝（错密回 200 空体，实测）不重试
            const bases = [...new Set([
                Komiic.officialHosts.includes(
                    this.selectedBase.replace("https://", ""))
                    ? this.selectedBase : Komiic.bases[0],
                ...Komiic.bases,
            ])]
            let lastError = null
            for (const base of bases) {
                let res
                let timer
                try {
                    res = await Promise.race([
                        Network.post(base + "/api/login",
                            this.headersFor(base),
                            JSON.stringify({ email: user, password: pwd })),
                        new Promise((_, reject) => {
                            timer = setTimeout(() => reject(new Error(
                                `连接 ${base} 超时（12 秒无响应）`)), 12000)
                        }),
                    ])
                } catch (e) {
                    lastError = e
                    continue
                } finally {
                    clearTimeout(timer)
                }
                const body = typeof res.body === "string" ? res.body : ""
                if (res.status === 403 || res.status === 429
                    || res.status >= 500) {
                    lastError = new Error(
                        `${base} 返回 HTTP ${res.status}`)
                    continue
                }
                let data = null
                try { data = JSON.parse(body) } catch (e) { /* 空体 */ }
                if (data && data.token) {
                    try {
                        this.saveData("token", data.token)
                        this.saveData("account", [user, pwd])
                        this.deleteData("_logged_out")
                    } catch (e) { /* 记不住不影响本次会话 */ }
                    return "ok"
                }
                const tip = data
                    ? String(data.message || data.msg || "") : ""
                throw "Komiic 登录失败"
                    + (tip ? `（服务器提示：${tip}）` : "")
                    + "，请核对邮箱密码（没账号先在 Komiic 官网注册）"
            }
            throw "Komiic 登录请求失败："
                + (lastError && lastError.message
                    ? lastError.message : lastError)
                + "，可换节点后重试"
        } finally {
            this._loginBusy = false
        }
    }

    logout() {
        try {
            this.deleteData("token")
            this.deleteData("account")
            this.saveData("_logged_out", "1")
        } catch (e) { /* 忽略 */ }
    }

    account = {
        login: async (account, password) => {
            await this.login(account, password)
            return "ok"
        },
        logout: () => this.logout(),
        get registerWebsite() {
            return "https://komiic.com/register"
        },
    }

    /* ---------- 工具与列表解析 ---------- */

    trim(v) { return String(v == null ? "" : v).trim() }

    comicIdFromHref(href) {
        const s = this.trim(href)
        const m = /^https?:\/\/(?:www\.)?komiic\.(?:com|cc)\/comic\/(\d+)(?:\/|$)/i
            .exec(s) || /^\/comic\/(\d+)(?:\/|$)/.exec(s)
            || /^(\d+)$/.exec(s)
        return m ? m[1] : ""
    }

    // 媒体域名后缀（com/cc）记住与改写
    rememberedSuffix(kind) {
        const field = kind === "cover" ? "_goodCoverSuffix" : "_goodImageSuffix"
        if (this[field]) return this[field]
        try {
            const v = this.loadData("_last_good_" + kind + "_suffix")
            if (v === "com" || v === "cc") return v
        } catch (e) { /* 忽略 */ }
        return ""
    }

    rememberSuffix(kind, suffix) {
        const field = kind === "cover" ? "_goodCoverSuffix" : "_goodImageSuffix"
        const atField = kind === "cover" ? "_goodCoverAt" : "_goodImageAt"
        this[field] = suffix
        this[atField] = Date.now()
        try {
            this.saveData("_last_good_" + kind + "_suffix", suffix)
        } catch (e) { /* 记不住不影响本次使用 */ }
    }

    rewriteMediaSuffix(url, kind) {
        const suffix = this.rememberedSuffix(kind)
        if (!suffix) return url
        return String(url || "").replace(
            /^(https:\/\/(?:public|img)\.komiic\.)(?:com|cc)(\/.*)$/i,
            "$1" + suffix + "$2")
    }

    parseComic(comic) {
        if (!comic || !comic.id || !this.trim(comic.title)) return null
        const authors = (comic.authors || [])
            .map((a) => this.trim(a && a.name)).filter(Boolean)
        const tags = (comic.categories || [])
            .map((c) => this.trim(c && c.name)).filter(Boolean)
        for (const w of comic.warnings || []) {
            if (this.trim(w) && !tags.includes(this.trim(w))) {
                tags.push(this.trim(w))
            }
        }
        const updated = comic.dateUpdated
            ? new Date(comic.dateUpdated) : null
        const updateTime = updated && !isNaN(updated)
            ? `${updated.getFullYear()}-`
                + `${String(updated.getMonth() + 1).padStart(2, "0")}-`
                + `${String(updated.getDate()).padStart(2, "0")}`
            : ""
        return new Comic({
            id: String(comic.id),
            title: this.trim(comic.title),
            cover: this.rewriteMediaSuffix(
                this.trim(comic.imageUrl), "cover"),
            subTitle: authors.join("、"),
            tags,
            description: this.trim(comic.description),
            updateTime,
        })
    }

    parseComicList(list, page, limit) {
        const comics = []
        const seen = new Set()
        for (const item of Array.isArray(list) ? list : []) {
            const comic = this.parseComic(item)
            if (comic && !seen.has(comic.id)) {
                seen.add(comic.id)
                comics.push(comic)
            }
        }
        const p = Math.max(1, page || 1)
        return {
            comics,
            maxPage: comics.length >= limit ? p + 1 : p,
        }
    }

    pagination(page, orderBy, status) {
        return {
            limit: Komiic.pageSize,
            offset: (Math.max(1, page || 1) - 1) * Komiic.pageSize,
            orderBy: orderBy || "DATE_UPDATED",
            status: status || "",
            asc: false,
        }
    }

    async loadOrdered(operation, orderBy, page, status) {
        const data = await this.query(operation,
            { pagination: this.pagination(page, orderBy, status) },
            `query ${operation}($pagination: Pagination!) { `
            + `${operation}(pagination: $pagination) `
            + `{ ${Komiic.comicFields} } }`)
        return this.parseComicList(
            data[operation], page, Komiic.pageSize)
    }

    /* ---------- 发现页（无推荐分区） ---------- */

    explore = [
        {
            title: "Komiic",
            type: "singlePageWithMultiPart",
            load: async () => {
                const sections = [
                    ["最近更新", "recentUpdate", "DATE_UPDATED"],
                    ["月排行", "hotComics", "MONTH_VIEWS"],
                    ["綜合排行", "hotComics", "VIEWS"],
                ]
                const results = await Promise.all(sections.map(
                    async ([title, operation, orderBy]) => {
                        try {
                            const r = await this.loadOrdered(
                                operation, orderBy, 1)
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
                        || "Komiic 首页没有返回任何内容，可关 VPN/换节点重试"
                }
                return out
            },
        },
    ]

    /* ---------- 分类与排行 ---------- */

    category = {
        title: "Komiic",
        enableRankingPage: true,
        parts: [
            {
                name: "常用",
                type: "fixed",
                categories: ["最近更新", "月排行", "綜合排行", "排行榜"],
                categoryParams: ["recent", "month", "views", "ranking"],
                itemType: "category",
            },
            {
                name: "主题",
                type: "fixed",
                categories: Komiic.categoryMap.map((e) => e[0]),
                categoryParams: Komiic.categoryMap.map((e) => e[1]),
                itemType: "category",
            },
        ],
    }

    categoryComics = {
        load: async (category, param, options, page) => {
            const s = this.trim(param)
            const p = Math.max(1, page || 1)
            if (s === "recent" || category === "最近更新") {
                return this.loadOrdered(
                    "recentUpdate", "DATE_UPDATED", p)
            }
            if (s === "month" || category === "月排行") {
                return this.loadOrdered(
                    "hotComics", "MONTH_VIEWS", p)
            }
            if (s === "views" || s === "ranking"
                || category === "綜合排行" || category === "排行榜") {
                return this.loadOrdered("hotComics", "VIEWS", p)
            }
            let categoryId = /^\d+$/.test(s) ? s : ""
            if (!categoryId) {
                const found = Komiic.categoryMap
                    .find((e) => e[0] === category)
                if (found) categoryId = found[1]
            }
            if (!categoryId) {
                throw "无法识别的分类，请从分类页重新进入"
            }
            const orderBy = ["DATE_UPDATED", "VIEWS", "FAVORITE_COUNT"]
                .includes(options && options[0])
                ? options[0] : "DATE_UPDATED"
            const status = ["ONGOING", "END"].includes(options && options[1])
                ? options[1] : ""
            const data = await this.query("comicByCategories",
                {
                    categoryId: categoryId === "0" ? [] : [categoryId],
                    pagination: this.pagination(p, orderBy, status),
                },
                "query comicByCategories($categoryId: [ID!]!, "
                + "$pagination: Pagination!) { "
                + "comicByCategories(categoryId: $categoryId, "
                + `pagination: $pagination) { ${Komiic.comicFields} } }`)
            return this.parseComicList(
                data.comicByCategories, p, Komiic.pageSize)
        },
        optionList: [
            {
                options: [
                    "DATE_UPDATED-更新",
                    "VIEWS-觀看數",
                    "FAVORITE_COUNT-喜愛數",
                ],
                notShowWhen: null,
                showWhen: null,
            },
            {
                options: [
                    "-全部",
                    "ONGOING-連載中",
                    "END-完結",
                ],
                notShowWhen: null,
                showWhen: null,
            },
        ],
        ranking: {
            options: [
                "MONTH_VIEWS-月排行",
                "VIEWS-綜合排行",
            ],
            load: async (option, page) => {
                const orderBy = option === "VIEWS"
                    ? "VIEWS" : "MONTH_VIEWS"
                return this.loadOrdered(
                    "hotComics", orderBy, Math.max(1, page || 1))
            },
        },
    }

    /* ---------- 搜索 ---------- */

    search = {
        load: async (keyword, options, page) => {
            const kw = this.trim(keyword)
            if (!kw) throw "请输入搜索关键词"
            const data = await this.query("searchComicAndAuthorQuery",
                { keyword: kw },
                "query searchComicAndAuthorQuery($keyword: String!) { "
                + "searchComicsAndAuthors(keyword: $keyword) { comics "
                + `{ ${Komiic.comicFields} } } }`)
            const list = data.searchComicsAndAuthors
                && data.searchComicsAndAuthors.comics
            const result = this.parseComicList(list, 1, Infinity)
            result.maxPage = 1
            return result
        },
        optionList: [],
    }

    /* ---------- 图片探测与请求头组合 ---------- */

    imageCombos(comicId, epId) {
        const referer = this.activeBase + "/comic/"
            + (this.comicIdFromHref(comicId) || "")
            + (epId ? "/chapter/" + this.trim(epId) + "/images/all" : "")
        return [
            {
                "User-Agent": Komiic.desktopUA,
                "Accept": "image/avif,image/webp,image/*,*/*;q=0.8",
                "Accept-Language": "zh-TW,zh;q=0.9,zh-CN;q=0.8",
                "Referer": referer,
            },
            {
                "User-Agent": Komiic.desktopUA,
                "Accept": "image/avif,image/webp,image/*,*/*;q=0.8",
                "Accept-Language": "zh-CN,zh;q=0.9",
                "Referer": this.activeBase + "/",
            },
            {
                "User-Agent": Komiic.mobileUA,
                "Accept": "image/avif,image/webp,image/*,*/*;q=0.8",
                "Accept-Language": "zh-TW,zh;q=0.9",
                "Referer": referer,
            },
            {
                "User-Agent": Komiic.desktopUA,
                "Accept": "*/*",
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

    comboOrder() {
        return [this.rememberedCombo, 0, 1, 2, 3]
            .filter((v, i, a) => a.indexOf(v) === i)
    }

    // 单图探测：首图大 Range（前 256KB）模拟整图下载，
    // 按吞吐估算整图耗时，太慢判不可用。正文图实测
    // 忽略 Range 回整图且 content-type 为
    // application/octet-stream，一并放行
    async _probeImage(url, headers, timeoutMs) {
        let res
        let timer
        const startedAt = Date.now()
        try {
            res = await Promise.race([
                Network.get(url, {
                    ...headers,
                    "Range": `bytes=0-${Komiic.probeBytes - 1}`,
                }),
                new Promise((_, reject) => {
                    timer = setTimeout(() => reject(new Error(
                        `下载校验量超时（${Math.round(timeoutMs / 1000)} 秒未下完 `
                        + `${Math.round(Komiic.probeBytes / 1024)}KB）`)),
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
        if (type && !/^image\//i.test(type)
            && !/^application\/octet-stream/i.test(type)) {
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
            if (estFullMs > Komiic.probeMaxFullMs) {
                throw `下载太慢（${Math.round(received / 1024)}KB 用了 `
                    + `${(elapsed / 1000).toFixed(1)} 秒，整图预计 `
                    + `${Math.round(estFullMs / 1000)} 秒）`
            }
        } else if (!total && received > 0
            && received < Komiic.probeBytes
            && received / elapsed < 16) {
            throw `下载太慢（吞吐约 ${Math.round(received / elapsed)}KB/s）`
        }
    }

    // 图床后缀（com/cc）同时竞速谁先下完校验量谁胜；
    // 整组失败换下一套请求头组合再竞速，胜出记住。
    // extraHeaders 为票据头等必带头
    async pickMediaSuffix(url, kind, comicId, epId, extraHeaders) {
        const m = /^https:\/\/(?:public|img)\.komiic\.(com|cc)(\/.*)$/i
            .exec(String(url || ""))
        if (!m) return ""
        const remembered = this.rememberedSuffix(kind)
        const atField = kind === "cover" ? "_goodCoverAt" : "_goodImageAt"
        if (remembered && this[atField]
            && Date.now() - this[atField] < 10 * 60 * 1000) {
            return remembered
        }
        const path = m[2]
        const hostPrefix = /^https:\/\/([^.]+)\./i.exec(url)[1]
        const suffixes = [...new Set(
            [remembered, "com", "cc"].filter(Boolean))]
        const combos = this.imageCombos(comicId, epId)
        const errors = []
        for (const comboIndex of this.comboOrder()) {
            const deadline = Date.now() + 10000
            const pending = new Map()
            for (const suffix of suffixes) {
                const remain = deadline - Date.now()
                const p = this._probeImage(
                    `https://${hostPrefix}.komiic.${suffix}${path}`,
                    { ...combos[comboIndex], ...(extraHeaders || {}) },
                    Math.max(1000, Math.min(8000, remain)))
                    .then(() => ({ ok: true }),
                        (e) => ({ ok: false, error: String(e) }))
                pending.set(suffix, p)
            }
            while (pending.size) {
                const racers = [...pending.entries()].map(
                    ([suffix, p]) => p.then((r) => ({ suffix, ...r })))
                const r = await Promise.race(racers)
                pending.delete(r.suffix)
                if (r.ok) {
                    this.rememberSuffix(kind, r.suffix)
                    this.rememberCombo(comboIndex)
                    return r.suffix
                }
                errors.push(
                    `${hostPrefix}.komiic.${r.suffix} 组合${comboIndex + 1} ${r.error}`)
            }
        }
        throw "Komiic 图片加载失败：已自动尝试 "
            + `${suffixes.length} 个图床 × ${combos.length} 套请求头组合均不可用`
            + (errors.length ? `（${errors.slice(0, 6).join("；")}）` : "")
            + "。多半是当前 VPN 出口拦截或拖慢了图床，"
            + "或图片票据已过期（重新打开章节可刷新），"
            + "可换地区节点或关 VPN 后重试"
    }

    /* ---------- 详情与章节 ---------- */

    async loadInfoFull(id) {
        const [infoData, chapterData] = await Promise.all([
            this.query("comicByIds", { comicIds: [id] },
                "query comicByIds($comicIds: [ID]!) { "
                + `comicByIds(comicIds: $comicIds) { ${Komiic.comicFields} } }`),
            this.query("chapterByComicId", { comicId: id },
                "query chapterByComicId($comicId: ID!) { "
                + "chaptersByComicId(comicId: $comicId) "
                + "{ id serial type dateCreated size } }"),
        ])
        const raw = Array.isArray(infoData.comicByIds)
            ? infoData.comicByIds[0] : null
        if (!raw) {
            throw "Komiic 作品不存在（服务器没有返回该作品），"
                + "可能已下架或链接失效"
        }
        const info = this.parseComic(raw)
        const filter = this.trim(this.loadSetting("CHAPTER_FILTER"))
        const chapters = new Map()
        for (const c of Array.isArray(chapterData.chaptersByComicId)
            ? chapterData.chaptersByComicId : []) {
            if (!c || !c.id) continue
            if (filter === "chapter" && c.type !== "chapter") continue
            if (filter === "book" && c.type !== "book") continue
            // 章节名沿用上游：卷为「卷{serial}」，话为「{serial}」
            const name = c.type === "book"
                ? "卷" + c.serial : String(c.serial)
            if (!chapters.has(String(c.id))) {
                chapters.set(String(c.id), name)
            }
        }
        if (!chapters.size) {
            throw "Komiic 详情没有返回章节，"
                + "可能已下架、版权清理或章节筛选设置过滤了全部章节"
        }
        // 相关作品：失败不阻塞详情
        let recommend = []
        try {
            const recData = await this.query("recommendComicById",
                { comicId: id },
                "query recommendComicById($comicId: ID!) { "
                + "recommendComicById(comicId: $comicId) }")
            const ids = (recData.recommendComicById || [])
                .map(String).filter((x) => x && x !== id)
            if (ids.length) {
                const recInfo = await this.query("comicByIds",
                    { comicIds: ids },
                    "query comicByIds($comicIds: [ID]!) { "
                    + `comicByIds(comicIds: $comicIds) { ${Komiic.comicFields} } }`)
                recommend = this.parseComicList(
                    recInfo.comicByIds, 1, Infinity).comics
            }
        } catch (e) { /* 相关作品拿不到不影响详情 */ }
        const tagGroups = {}
        if (info.subTitle) tagGroups["作者"] = info.subTitle.split("、")
        if (info.tags.length) tagGroups["标签"] = info.tags
        const status = raw.status === "END" ? "完結"
            : raw.status === "ONGOING" ? "連載中" : ""
        if (status) tagGroups["状态"] = [status]
        if (raw.year) tagGroups["年份"] = [String(raw.year)]
        return new ComicDetails({
            title: info.title,
            subTitle: info.subTitle,
            cover: info.cover,
            description: info.description,
            tags: tagGroups,
            updateTime: info.updateTime,
            chapters,
            recommend,
            thumbnails: info.cover ? [info.cover] : [],
            url: this.activeBase + "/comic/" + id,
        })
    }

    /* ---------- 正文图片票据 ---------- */

    encodeTicketImage(ticket) {
        return Komiic.ticketMarker + encodeURIComponent(JSON.stringify({
            u: ticket.url,
            t: ticket.ticket,
            k: ticket.kid,
            e: ticket.expiresAt,
        }))
    }

    decodeTicketImage(url) {
        const raw = String(url || "")
        if (!raw.startsWith(Komiic.ticketMarker)) return null
        try {
            const payload = JSON.parse(decodeURIComponent(
                raw.slice(Komiic.ticketMarker.length)))
            if (payload && payload.u && payload.t) return payload
        } catch (e) { /* 不是票据图片 */ }
        return null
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
                            "Komiic 详情加载超时（60 秒）：多半是站点"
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
            const chapterId = /^\d+$/.test(this.trim(epId))
                ? this.trim(epId) : ""
            if (!chapterId) {
                throw "无法解析章节编号，请从详情页重新打开这一话"
            }
            const data = await this.query("imageTicketsByChapterId",
                { chapterId },
                "query imageTicketsByChapterId($chapterId: ID!) { "
                + "imageTicketsByChapterId(chapterId: $chapterId) "
                + "{ url ticket kid width height expiresAt } }")
            const tickets = (Array.isArray(data.imageTicketsByChapterId)
                ? data.imageTicketsByChapterId : [])
                .filter((t) => t && t.url && t.ticket)
            if (tickets.length) {
                const images = tickets.map(
                    (t) => this.encodeTicketImage(t))
                // 首图大 Range 竞速图床后缀+请求头组合验吞吐
                await this.pickMediaSuffix(
                    tickets[0].url, "image", comicId, chapterId,
                    { "X-Image-Ticket": tickets[0].ticket })
                return { images }
            }
            // 票据为空退回旧接口（游客可能拿不到图）
            const oldData = await this.query("imagesByChapterId",
                { chapterId },
                "query imagesByChapterId($chapterId: ID!) { "
                + "imagesByChapterId(chapterId: $chapterId) "
                + "{ id kid width height } }")
            const oldImages = (Array.isArray(oldData.imagesByChapterId)
                ? oldData.imagesByChapterId : [])
                .filter((i) => i && i.kid)
                .map((i) => this.activeBase + "/api/image/" + i.kid)
            if (!oldImages.length) {
                throw "这一话没有返回图片，可能是章节不存在、已下架，"
                    + "或游客每日图片额度已用尽"
                    + "（在源设置填邮箱密码登录后重试）"
            }
            return { images: oldImages }
        },

        onImageLoad: async (url, comicId, epId) => {
            const combos = this.imageCombos(comicId, epId)
            const index = Math.min(
                this.rememberedCombo, combos.length - 1)
            const decoded = this.decodeTicketImage(url)
            if (decoded) {
                const imageUrl = this.rewriteMediaSuffix(
                    decoded.u, "image")
                const headers = {
                    ...combos[index],
                    "X-Image-Ticket": decoded.t,
                }
                return {
                    url: imageUrl,
                    headers,
                    onLoadFailed: () => ({ url: imageUrl, headers }),
                }
            }
            const headers = { ...combos[index] }
            if (this.token) {
                headers["Authorization"] = "Bearer " + this.token
            }
            return { url, headers }
        },

        onThumbnailLoad: async (url) => {
            let out = this.rewriteMediaSuffix(url, "cover")
            try {
                const suffix = await this.pickMediaSuffix(
                    out, "cover", "", "", null)
                if (suffix) {
                    out = this.rewriteMediaSuffix(out, "cover")
                }
            } catch (e) { /* 探测失败退回原地址 */ }
            const combos = this.imageCombos("", "")
            const index = Math.min(
                this.rememberedCombo, combos.length - 1)
            return { url: out, headers: combos[index] }
        },

        onClickTag: (namespace, tag) => {
            if (namespace === "标签") {
                const found = Komiic.categoryMap
                    .find((e) => e[0] === tag)
                if (found && found[1] !== "0") {
                    return {
                        action: "category",
                        keyword: tag,
                        param: found[1],
                    }
                }
            }
            return { action: "search", keyword: tag, param: null }
        },

        idMatch: "^https?://(?:www\\.)?komiic\\.(?:com|cc)"
            + "/comic/\\d+(?:/chapter/\\d+(?:/images/all)?)?/?$",

        link: {
            domains: ["komiic.com", "www.komiic.com",
                "komiic.cc", "www.komiic.cc"],
            linkToId: (url) => {
                const id = this.comicIdFromHref(url)
                return id || null
            },
        },
    }

    settings = {
        // 上游 v1.0.8 同名设置（默认国内直连 .cc，
        // 失败自动换 .com 竞速，一般不用改）
        base_url: {
            title: "API 域名",
            type: "select",
            default: "https://komiic.cc",
            options: [
                { value: "https://komiic.cc", text: "komiic.cc（国内直连，默认）" },
                { value: "https://komiic.com", text: "komiic.com（原版域名）" },
            ],
        },
        // Mihon 同名设置（键名/取值一致）
        CHAPTER_FILTER: {
            title: "章節列表顯示",
            type: "select",
            default: "all",
            options: [
                { value: "all", text: "同時顯示卷和章節" },
                { value: "chapter", text: "僅顯示章節" },
                { value: "book", text: "僅顯示卷" },
            ],
        },
        account: {
            title: "邮箱（游客可读，额度用尽/需登录才需要）",
            type: "input",
            default: "",
        },
        password: {
            title: "密码（只发官方 HTTPS 登录接口）",
            type: "input",
            default: "",
        },
        loginButton: {
            title: "登录 Komiic 账号",
            type: "callback",
            buttonText: "登录",
            callback: async () => {
                await this.login()
                UI.showMessage("Komiic 登录成功")
            },
        },
        logoutButton: {
            title: "退出 Komiic 登录",
            type: "callback",
            buttonText: "退出",
            callback: () => {
                this.logout()
                UI.showMessage("已退出 Komiic 登录")
            },
        },
    }
}
