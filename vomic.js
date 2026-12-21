/**
 * vomic漫源（漫读自维护源库）
 *
 * 接口参考：keiyoushi Mihon 扩展 zh/vomic（App API
 * api.vomicmh.com/pics_new/pics、SignInterceptor 签名、
 * getCartoonList/getUpdateBook/getCatList/
 * getCartoonInfoV1/getChapterInfo、邮箱密码登录后
 * Bearer token 读章节）与上游 Venera 源
 * LX7kM9/venera-configs 的 vomic.js v1.2.2（key
 * "vomic"、作品数字 id、章节 key "ep_{id}"、原图
 * 剥离 imageMogr2 参数）核对的站点协议，
 * 2026-12-21 本机真实接口复测；本文件为重新实现
 * 的版本，未整段照抄。
 *
 * 协议要点（实测）：
 * - 游客可读发现/分类/排行/搜索/详情/章节目录；
 *   正文接口 getChapterInfo 游客回 HTTP 401
 *   "Unauthenticated."，必须登录（官方
 *   POST /pics_new/pics/login，{identity,password}，
 *   无验证码；错账号回 code 400 带中文提示，
 *   实测）。token 存本机，401 时自动重登一次；
 *   密码只发官方 HTTPS api.vomicmh.com，自填镜像
 *   不发密码。
 * - 每个 API 请求带签名头 t/s：参数排序拼接后
 *   base64(payload+时间戳+盐) 再走站点自定义
 *   哈希（盐与算法为协议常量，照 Mihon
 *   SignInterceptor 复算，源内纯 JS 实现）。
 * - 封面/正文图为签名 URL（cdm.vomicer.com，
 *   sign+t 参数，剥离 &imageMogr2 压缩参数可得
 *   原图，实测）；cdn.vomicer.com 同路径实测
 *   HTTP 514，不作图床候选。签名图不改写域名，
 *   返回前 256KB 大 Range 探测请求头组合验吞吐，
 *   403/514 自动换组合。
 * - 章节按 group_name 分组（正篇/特典等），组内
 *   按 sort 数值升序（服务器倒序返回，实测），
 *   保证「下一章」方向；章节 key 沿用上游
 *   "ep_{id}"，换源保留书架/进度。
 *
 * 与上游源的主要差异：
 * - key 沿用上游的 "vomic"：换源保留书架/进度/
 *   设置，不能与上游版同时装。originalImage
 *   设置与上游同名（默认开=原图）。
 * - 发现页热门/最近更新/最新上架/已完结，不设
 *   推荐分区；分类含常用/题材/地区/来源/类型，
 *   带排序/状态选项；排行热门/最新两榜。
 * - API 域名错峰竞速（自填镜像→官方→官方重试，
 *   官方只有 api.vomicmh.com 一个已知域名），
 *   成功域名记住；业务拒绝（不存在/账号未注册/
 *   密码错/需登录）不换域名、直接中文报错带
 *   服务器提示，不误报网络问题。
 * - 详情 5 分钟缓存 + 60 秒中文超时报错；详情
 *   带简介/状态/相关作品（相关加载失败不阻塞）。
 *
 * 未实现：收藏同步、评论、签到（漫读宿主暂未
 * 使用这些接口）。
 */
class Vomic extends ComicSource {
    name = "vomic漫"

    key = "vomic"

    version = "1.0.0"

    minAppVersion = "1.6.0"

    url = "https://cdn.jsdelivr.net/gh/aaa0820/manga-reader-sources@main/vomic.js"

    description = "vomic漫（漫读自维护版）"

    // Mihon 标 SAFE；站点含成人向作品但需登录后
    // 按账号设置显示，本源不绕过任何限制
    isAdult = false

    static officialBase = "https://api.vomicmh.com"
    static officialHost = "api.vomicmh.com"
    static siteBase = "https://www.vomicmh.com"
    static appUA = "Dart/3.13 (dart:io)"
    static desktopUA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) "
        + "AppleWebKit/537.36 (KHTML, like Gecko) "
        + "Chrome/131.0.0.0 Safari/537.36"
    static mobileUA = "Mozilla/5.0 (Linux; Android 14; Pixel 7) "
        + "AppleWebKit/537.36 (KHTML, like Gecko) "
        + "Chrome/131.0.0.0 Mobile Safari/537.36"
    static probeBytes = 262144
    static probeMaxFullMs = 18000
    static pageSize = 20

    // 题材分类：站点 getCatList 实测（2026-12-21）
    static categoryMap = [
        ["全部", "0"], ["冒险", "4"], ["搞笑", "5"],
        ["动作", "6"], ["科幻", "7"], ["爱情", "8"],
        ["侦探", "9"], ["竞技", "10"], ["魔法", "11"],
        ["校园", "12"], ["百合", "13"], ["耽美", "14"],
        ["历史", "15"], ["战争", "16"], ["宅系", "17"],
        ["治愈", "18"], ["武侠", "20"], ["职场", "21"],
        ["神鬼", "22"], ["奇幻", "23"], ["生活", "24"],
        ["其他", "25"], ["热血", "26"], ["古风", "27"],
        ["悬疑", "28"], ["都市", "29"], ["架空", "30"],
        ["青春", "31"], ["剧情", "32"], ["犯罪", "34"],
        ["致郁", "35"], ["纯爱", "36"], ["恋爱", "37"],
        ["体育", "38"], ["末世", "39"], ["少女", "40"],
        ["重生", "41"], ["美食", "43"],
    ]
    static regionMap = [
        ["全部", ""], ["大陆", "大陆"], ["日本", "日本"],
        ["韩国", "韩国"], ["港台", "港台"], ["欧美", "欧美"],
        ["其他", "其他"],
    ]
    static creativityMap = [
        ["全部", ""], ["原创", "原创"], ["汉化", "汉化"],
        ["转载", "转载"],
    ]
    static displayMap = [
        ["全部", ""], ["条漫", "条漫"], ["页漫", "页漫"],
        ["其他", "其他"],
    ]

    init() {
        this._infoCache = new Map()
    }

    /* ---------- 设置与域名 ---------- */

    static normalizeBase(raw) {
        if (typeof raw !== "string") return ""
        let base = raw.trim().replace(/\/+$/, "")
        if (!base) return ""
        if (!/^https?:\/\//i.test(base)) base = "https://" + base
        if (!/^https:\/\/[^/]+$/i.test(base)) return ""
        return base.toLowerCase()
    }

    get customBase() {
        return Vomic.normalizeBase(this.loadSetting("api_host"))
    }

    get selectedBase() {
        return this.customBase || Vomic.officialBase
    }

    get activeBase() {
        if (this._activeBase && this._activeFor === this.selectedBase) {
            return this._activeBase
        }
        try {
            const last = Vomic.normalizeBase(
                this.loadData("_last_good_base"))
            const lastFor = this.loadData("_last_good_base_for")
            if (last && lastFor === this.selectedBase) return last
        } catch (e) { /* 读不到就用选定域名 */ }
        return this.selectedBase
    }

    candidateBases() {
        // 官方只有一个已知 API 域名；自填镜像优先，
        // 失败回官方，末尾给活跃域名留一次重试名额
        // （站点偶发连接提前关闭，实测）
        return [...new Set([this.activeBase, this.selectedBase,
            Vomic.officialBase]), this.activeBase]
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

    /* ---------- 签名（照 Mihon SignInterceptor 复算） ---------- */

    static utf8Bytes(text) {
        const bytes = []
        for (let i = 0; i < text.length; i++) {
            let code = text.charCodeAt(i)
            if (code < 0x80) {
                bytes.push(code)
            } else if (code < 0x800) {
                bytes.push(0xc0 | (code >> 6), 0x80 | (code & 0x3f))
            } else if (code >= 0xd800 && code <= 0xdbff
                && i + 1 < text.length) {
                const next = text.charCodeAt(++i)
                code = 0x10000 + ((code - 0xd800) << 10)
                    + (next - 0xdc00)
                bytes.push(0xf0 | (code >> 18),
                    0x80 | ((code >> 12) & 0x3f),
                    0x80 | ((code >> 6) & 0x3f),
                    0x80 | (code & 0x3f))
            } else {
                bytes.push(0xe0 | (code >> 12),
                    0x80 | ((code >> 6) & 0x3f),
                    0x80 | (code & 0x3f))
            }
        }
        return bytes
    }

    static base64Encode(bytes) {
        const chars = "ABCDEFGHIJKLMNOPQRSTUVWXYZ"
            + "abcdefghijklmnopqrstuvwxyz0123456789+/"
        let out = ""
        for (let i = 0; i < bytes.length; i += 3) {
            const a = bytes[i]
            const b = i + 1 < bytes.length ? bytes[i + 1] : 0
            const c = i + 2 < bytes.length ? bytes[i + 2] : 0
            out += chars[a >> 2]
                + chars[((a & 3) << 4) | (b >> 4)]
                + (i + 1 < bytes.length
                    ? chars[((b & 15) << 2) | (c >> 6)] : "=")
                + (i + 2 < bytes.length ? chars[c & 63] : "=")
        }
        return out
    }

    // params 为请求参数对象（query 或 JSON body 字段），
    // 返回 {t, s} 签名头
    static signHeaders(params) {
        const salt = "hhhasda"
        const timestamp = String(Math.floor(Date.now() / 1000))
        const payload = Object.keys(params || {})
            .filter((k) => String(params[k]) !== "")
            .sort()
            .map((k) => `${k}=${params[k]}`)
            .join("&")
        const encoded = Vomic.base64Encode(
            Vomic.utf8Bytes(`${payload}${timestamp}${salt}`))
        const data = `${encoded}${timestamp}${salt}`
        const key = Vomic.utf8Bytes(salt)
        const rotl = (x, n) => ((x << n) | (x >>> (32 - n))) | 0
        let hash = -1640531527
        for (const b of key) hash = rotl(hash ^ (b & 0xff), 7)
        const bytes = Vomic.utf8Bytes(data)
        for (let i = 0; i < bytes.length; i++) {
            const k = key[i % key.length] & 0xff
            const mix = i % 2 === 0 ? k * 8 : k >> 1
            hash = rotl(hash ^ (bytes[i] & 0xff), 5) ^ mix
        }
        for (const b of key) {
            hash = rotl(hash ^ ((b & 0xff) * 16), 9)
        }
        return {
            t: timestamp,
            s: (hash >>> 0).toString(16).padStart(8, "0"),
        }
    }

    headersFor(params, withAuth) {
        const headers = {
            "User-Agent": Vomic.appUA,
            "Accept": "application/json",
            "Accept-Language": "zh-CN,zh;q=0.9",
            "platform": "android",
            "hide-content": "0",
            "name": "pics",
            "version": "1.2.1",
            ...Vomic.signHeaders(params),
        }
        if (withAuth && this.token) {
            headers["Authorization"] = "Bearer " + this.token
        }
        return headers
    }

    /* ---------- API 请求：多域名错峰竞速 ---------- */

    errorTip(body) {
        try {
            const data = JSON.parse(body)
            return String(data.message || data.msg || "")
        } catch (e) { return "" }
    }

    classifyError(status, tip) {
        const text = tip || ""
        if (status === 401 || /unauthenticated|未登录|請先登|请先登/i
            .test(text)) {
            return {
                message: "vomic漫阅读需要登录"
                    + (tip ? `（服务器提示：${tip}）` : "")
                    + "。请在源设置填邮箱密码登录后重试"
                    + "（没账号先在 vomic漫官网/App 注册）",
                fatal: true, auth: true,
            }
        }
        if (/vip|付费|付費|金币|金幣|解锁|解鎖/i.test(text)) {
            return {
                message: "vomic漫该内容需要 VIP/付费解锁"
                    + (tip ? `（服务器提示：${tip}）` : "")
                    + "，本源不绕过付费限制，请在官方 App 内处理后重试",
                fatal: true,
            }
        }
        return null
    }

    async _apiAttempt(base, path, params, opts, timeoutMs) {
        const query = Object.keys(params || {})
            .filter((k) => String(params[k]) !== "")
            .map((k) => `${encodeURIComponent(k)}=`
                + encodeURIComponent(String(params[k])))
            .join("&")
        const url = base + "/pics_new/pics/" + path
            + (query ? "?" + query : "")
        const headers = this.headersFor(params, opts.withAuth)
        if (opts.body) headers["Content-Type"] = "application/json"
        let res
        let timer
        try {
            const request = opts.body
                ? Network.post(url, headers, JSON.stringify(opts.body))
                : Network.get(url, headers)
            res = await Promise.race([
                request,
                new Promise((_, reject) => {
                    timer = setTimeout(() => reject(new Error(
                        `连接 ${base} 超时（${Math.round(timeoutMs / 1000)} 秒无响应）`)),
                        timeoutMs)
                }),
            ])
        } catch (e) {
            const msg = e instanceof Error ? e.message : String(e)
            throw {
                message: msg.includes(base) ? msg
                    : `连接 ${base} 失败：${msg}`,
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
                message: `vomic漫返回 HTTP ${res.status}`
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
        if (json.code != null && json.code !== 200) {
            const known = this.classifyError(json.code, tip)
            if (known) throw known
            // 业务拒绝（账号未注册/密码错/不存在等）：
            // 带服务器提示直接报错，不换域名空转
            throw {
                message: "vomic漫请求被拒绝"
                    + (tip ? `（服务器提示：${tip}）` : `（code ${json.code}）`),
                fatal: true,
            }
        }
        if (json.data == null && !opts.allowEmpty) {
            throw {
                message: `域名 ${base} 返回了空数据，可能是拦截页或站点改版`,
                fatal: false,
            }
        }
        return json
    }

    async _apiRace(path, params, opts) {
        const o = opts || {}
        const queue = o.bases || this.candidateBases()
        const deadline = Date.now() + (o.deadlineMs || 25000)
        const staggerMs = o.staggerMs || 2500
        const singleMs = o.timeoutMs || 12000
        let lastError = null
        let fatalError = null
        const attempt = async (base) => {
            const remain = deadline - Date.now()
            if (remain <= 0) throw { message: "请求超时", fatal: false }
            const json = await this._apiAttempt(
                base, path, params, o, Math.min(singleMs, remain))
            this.rememberBase(base)
            return json
        }
        const pending = new Map()
        let started = 0
        let seq = 0
        const startNext = () => {
            if (started >= queue.length) return false
            const base = queue[started++]
            const id = seq++
            const p = attempt(base).then(
                (json) => ({ ok: true, json }),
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
                    setTimeout(() => resolve({ stagger: true }),
                        staggerMs)))
            }
            const remain = deadline - Date.now()
            if (remain <= 0) break
            racers.push(new Promise((resolve) =>
                setTimeout(() => resolve({ timeout: true }), remain)))
            const r = await Promise.race(racers)
            if (r.timeout) break
            if (r.stagger) { startNext(); continue }
            pending.delete(r.id)
            if (r.ok) return r.json
            if (r.error && r.error.fatal) {
                fatalError = r.error
                break
            }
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
        throw `vomic漫加载失败${detail}：已自动尝试 `
            + `${Math.max(started, 1)} 次仍失败，`
            + "可能是当前网络地区被限制或站点临时故障，"
            + "可关 VPN/换地区节点后重试"
    }

    // 带登录自愈：401 时有账号密码就重登重试一次
    async api(path, params, opts) {
        const o = opts || {}
        try {
            const json = await this._apiRace(path, params, o)
            return json.data
        } catch (e) {
            if (!e || !e.auth || o.noAuthRetry) throw e
            const { account, password } = this.savedCredentials()
            let loggedOut = false
            try {
                loggedOut = !!this.loadData("_logged_out")
            } catch (err) { /* 忽略 */ }
            if (account && password && !loggedOut) {
                await this.login(account, password)
                const json = await this._apiRace(path, params,
                    { ...o, withAuth: true })
                return json.data
            }
            throw e
        }
    }

    /* ---------- 账号登录（阅读必需，无验证码） ---------- */

    savedCredentials() {
        try {
            const account = String(
                this.loadSetting("account") || "").trim()
            const password = String(
                this.loadSetting("password") || "")
            if (account && password) return { account, password }
        } catch (e) { /* 继续看存值 */ }
        try {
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
        const user = String(
            account != null ? account : saved.account).trim()
        const pwd = password != null
            ? String(password) : saved.password
        if (!user || !pwd) {
            throw "请先在源设置里填写 vomic漫邮箱和密码"
                + "（没账号先在 vomic漫官网/App 注册）"
        }
        if (this._loginBusy) throw "正在登录，请稍候"
        this._loginBusy = true
        try {
            // 密码只发官方 HTTPS api.vomicmh.com，
            // 自填镜像不参与登录；业务拒绝（账号未
            // 注册/密码错）带服务器提示直接报错
            const body = { identity: user, password: pwd }
            let res = null
            let lastError = null
            // 站点偶发连接提前关闭（实测），网络失败重试一次；
            // 业务拒绝不重试
            for (let attempt = 0; attempt < 2 && !res; attempt++) {
                let timer
                try {
                    res = await Promise.race([
                        Network.post(
                            Vomic.officialBase + "/pics_new/pics/login",
                            {
                                ...this.headersFor(body, false),
                                "Content-Type": "application/json",
                            },
                            JSON.stringify(body)),
                        new Promise((_, reject) => {
                            timer = setTimeout(() => reject(new Error(
                                "连接 api.vomicmh.com 超时（12 秒无响应）")),
                                12000)
                        }),
                    ])
                } catch (e) {
                    lastError = e
                } finally {
                    clearTimeout(timer)
                }
            }
            if (!res) {
                throw "vomic漫登录请求失败："
                    + (lastError instanceof Error
                        ? lastError.message : lastError)
                    + "，可换节点后重试"
            }
            const text = typeof res.body === "string" ? res.body : ""
            let data = null
            try { data = JSON.parse(text) } catch (e) { /* 非 JSON */ }
            const token = data
                && (data.token || (data.data && data.data.token))
            if (res.status === 200 && token) {
                try {
                    this.saveData("token", token)
                    this.saveData("account", [user, pwd])
                    this.deleteData("_logged_out")
                } catch (e) { /* 记不住不影响本次会话 */ }
                return "ok"
            }
            const tip = data
                ? String(data.message || data.msg || "") : ""
            if (res.status === 403 || res.status === 429
                || res.status >= 500) {
                throw `vomic漫登录失败：服务器返回 HTTP ${res.status}`
                    + (tip ? `（服务器提示：${tip}）` : "")
                    + "，可换节点后重试"
            }
            throw "vomic漫登录失败"
                + (tip ? `（服务器提示：${tip}）` : "")
                + "，请核对邮箱密码（没账号先在 vomic漫官网/App 注册）"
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
            return Vomic.siteBase + "/register"
        },
    }

    /* ---------- 工具与列表解析 ---------- */

    trim(v) { return String(v == null ? "" : v).trim() }

    comicIdFromHref(href) {
        const s = this.trim(href)
        const m = /^https?:\/\/(?:www\.)?vomicmh\.com\/(?:detail|chapter)\/(\d+)(?:\/|$)/i
            .exec(s) || /^\/detail\/(\d+)(?:\/|$)/.exec(s)
            || /^(\d+)$/.exec(s)
        return m ? m[1] : ""
    }

    // 原图：剥离 &imageMogr2 压缩参数（签名只覆盖
    // sign+t，实测可行）；设置关闭时用站点压缩图
    imageUrl(url) {
        const u = this.trim(url)
        if (!u) return ""
        if (this.loadSetting("originalImage") === false) return u
        const idx = u.indexOf("&imageMogr2")
        return idx >= 0 ? u.slice(0, idx) : u
    }

    parseComic(item) {
        if (!item || !item.id || !this.trim(item.name)) return null
        const tags = []
        for (const c of item.cat || []) {
            if (this.trim(c && c.name)) tags.push(this.trim(c.name))
        }
        for (const t of item.tag || []) {
            if (this.trim(t && t.name)
                && !tags.includes(this.trim(t.name))) {
                tags.push(this.trim(t.name))
            }
        }
        for (const t of this.trim(item.tags).split(/\s+/)) {
            if (t && !tags.includes(t)) tags.push(t)
        }
        const updated = this.trim(item.process_at || item.updated_at)
        return new Comic({
            id: String(item.id),
            title: this.trim(item.name),
            cover: this.imageUrl(item.cover),
            subTitle: this.trim(item.author),
            tags,
            description: this.trim(item.intro),
            updateTime: updated ? updated.slice(0, 10) : "",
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

    async loadList(params, page, limit) {
        const data = await this.api("c/getCartoonList", {
            page: String(Math.max(1, page || 1)),
            limit: String(limit || Vomic.pageSize),
            ...params,
        })
        return this.parseComicList(
            data, page, limit || Vomic.pageSize)
    }

    async loadUpdate(page) {
        const data = await this.api("c/getUpdateBook", {
            page: String(Math.max(1, page || 1)),
            limit: "15",
        })
        return this.parseComicList(data, page, 15)
    }

    /* ---------- 发现页（无推荐分区） ---------- */

    explore = [
        {
            title: "vomic漫",
            type: "singlePageWithMultiPart",
            load: async () => {
                const sections = [
                    ["热门漫画", () => this.loadList(
                        { sort: "hot_value" }, 1)],
                    ["最近更新", () => this.loadUpdate(1)],
                    ["最新上架", () => this.loadList(
                        { sort: "process_at" }, 1)],
                    ["已完结", () => this.loadList(
                        { sort: "hot_value", process: "已完结" }, 1)],
                ]
                const results = await Promise.all(sections.map(
                    async ([title, fn]) => {
                        try {
                            const r = await fn()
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
                        || "vomic漫首页没有返回任何内容，可关 VPN/换节点重试"
                }
                return out
            },
        },
    ]

    /* ---------- 分类与排行 ---------- */

    category = {
        title: "vomic漫",
        enableRankingPage: true,
        parts: [
            {
                name: "常用",
                type: "fixed",
                categories: ["热门漫画", "最近更新",
                    "最新上架", "排行榜"],
                categoryParams: ["hot", "update", "new", "ranking"],
                itemType: "category",
            },
            {
                name: "题材",
                type: "fixed",
                categories: Vomic.categoryMap.map((e) => e[0]),
                categoryParams: Vomic.categoryMap
                    .map((e) => "cat:" + e[1]),
                itemType: "category",
            },
            {
                name: "地区",
                type: "fixed",
                categories: Vomic.regionMap.map((e) => e[0]),
                categoryParams: Vomic.regionMap
                    .map((e) => "region:" + e[1]),
                itemType: "category",
            },
            {
                name: "来源",
                type: "fixed",
                categories: Vomic.creativityMap.map((e) => e[0]),
                categoryParams: Vomic.creativityMap
                    .map((e) => "creativity:" + e[1]),
                itemType: "category",
            },
            {
                name: "类型",
                type: "fixed",
                categories: Vomic.displayMap.map((e) => e[0]),
                categoryParams: Vomic.displayMap
                    .map((e) => "dis:" + e[1]),
                itemType: "category",
            },
        ],
    }

    categoryComics = {
        load: async (category, param, options, page) => {
            const s = this.trim(param)
            const p = Math.max(1, page || 1)
            if (s === "update" || category === "最近更新") {
                return this.loadUpdate(p)
            }
            const sort = ["hot_value", "process_at", ""]
                .includes(options && options[0])
                ? options[0] : "hot_value"
            const process = ["连载中", "已完结"]
                .includes(options && options[1])
                ? options[1] : ""
            const params = { sort }
            if (process) params.process = process
            if (s === "hot" || s === "ranking"
                || category === "热门漫画" || category === "排行榜") {
                params.sort = "hot_value"
                return this.loadList(params, p)
            }
            if (s === "new" || category === "最新上架") {
                params.sort = "process_at"
                return this.loadList(params, p)
            }
            const m = /^(cat|region|creativity|dis):(.*)$/.exec(s)
            if (m) {
                if (m[1] === "cat") {
                    if (m[2] && m[2] !== "0") params.cat_id = m[2]
                } else if (m[1] === "region") {
                    if (m[2]) params.region = m[2]
                } else if (m[1] === "creativity") {
                    if (m[2]) params.creativity = m[2]
                } else if (m[2]) {
                    params.dis_type = m[2]
                }
                return this.loadList(params, p)
            }
            // 无 param 时按分类名兜底匹配题材
            const found = Vomic.categoryMap
                .find((e) => e[0] === category)
            if (found) {
                if (found[1] !== "0") params.cat_id = found[1]
                return this.loadList(params, p)
            }
            throw "无法识别的分类，请从分类页重新进入"
        },
        optionList: [
            {
                options: [
                    "hot_value-最热",
                    "process_at-最新",
                    "-默认",
                ],
                notShowWhen: null,
                showWhen: null,
            },
            {
                options: [
                    "-全部状态",
                    "连载中-连载中",
                    "已完结-已完结",
                ],
                notShowWhen: null,
                showWhen: null,
            },
        ],
        ranking: {
            options: [
                "hot_value-热门排行",
                "process_at-最新排行",
            ],
            load: async (option, page) => {
                return this.loadList(
                    { sort: option === "process_at"
                        ? "process_at" : "hot_value" },
                    Math.max(1, page || 1))
            },
        },
    }

    /* ---------- 搜索 ---------- */

    search = {
        load: async (keyword, options, page) => {
            const kw = this.trim(keyword)
            if (!kw) throw "请输入搜索关键词"
            return this.loadList({ keyword: kw },
                Math.max(1, page || 1), 20)
        },
        optionList: [],
    }

    /* ---------- 图片探测与请求头组合 ---------- */

    imageCombos(comicId, epId) {
        const referer = Vomic.siteBase + "/detail/"
            + (this.comicIdFromHref(comicId) || "")
        return [
            {
                "User-Agent": Vomic.desktopUA,
                "Accept": "image/avif,image/webp,image/*,*/*;q=0.8",
                "Accept-Language": "zh-CN,zh;q=0.9",
                "Referer": referer,
            },
            {
                "User-Agent": Vomic.mobileUA,
                "Accept": "image/avif,image/webp,image/*,*/*;q=0.8",
                "Accept-Language": "zh-CN,zh;q=0.9",
                "Referer": Vomic.siteBase + "/",
            },
            {
                "User-Agent": Vomic.appUA,
                "Accept": "image/*,*/*;q=0.8",
                "Accept-Language": "zh-CN,zh;q=0.9",
            },
            {
                "User-Agent": Vomic.desktopUA,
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
        try {
            this.saveData("_last_good_image_combo", i)
        } catch (e) { /* 忽略 */ }
    }

    comboOrder() {
        return [this.rememberedCombo, 0, 1, 2, 3]
            .filter((v, i, a) => a.indexOf(v) === i)
    }

    // 单图探测：首图大 Range（前 256KB）模拟整图下载，
    // 按吞吐估算整图耗时，太慢判不可用
    async _probeImage(url, headers, timeoutMs) {
        let res
        let timer
        const startedAt = Date.now()
        try {
            res = await Promise.race([
                Network.get(url, {
                    ...headers,
                    "Range": `bytes=0-${Vomic.probeBytes - 1}`,
                }),
                new Promise((_, reject) => {
                    timer = setTimeout(() => reject(new Error(
                        `下载校验量超时（${Math.round(timeoutMs / 1000)} 秒未下完 `
                        + `${Math.round(Vomic.probeBytes / 1024)}KB）`)),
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
            if (estFullMs > Vomic.probeMaxFullMs) {
                throw `下载太慢（${Math.round(received / 1024)}KB 用了 `
                    + `${(elapsed / 1000).toFixed(1)} 秒，整图预计 `
                    + `${Math.round(estFullMs / 1000)} 秒）`
            }
        } else if (!total && received > 0
            && received < Vomic.probeBytes
            && received / elapsed < 16) {
            throw `下载太慢（吞吐约 ${Math.round(received / elapsed)}KB/s）`
        }
    }

    // 签名图不改写域名；逐套请求头组合探测首图，
    // 403/514 自动换组合，胜出记住。10 分钟内
    // 已验证组合直接用，避免每章重复探测
    async probeImageCombos(url, comicId, epId) {
        if (this._comboVerifiedAt
            && Date.now() - this._comboVerifiedAt < 10 * 60 * 1000) {
            return this.rememberedCombo
        }
        const combos = this.imageCombos(comicId, epId)
        const errors = []
        for (const comboIndex of this.comboOrder()) {
            try {
                await this._probeImage(
                    url, combos[comboIndex], 8000)
                this.rememberCombo(comboIndex)
                this._comboVerifiedAt = Date.now()
                return comboIndex
            } catch (e) {
                errors.push(`组合${comboIndex + 1} ${e}`)
            }
        }
        throw "vomic漫图片加载失败：已自动尝试 "
            + `${combos.length} 套请求头组合均不可用`
            + (errors.length ? `（${errors.join("；")}）` : "")
            + "。多半是当前 VPN 出口拦截或拖慢了图床，"
            + "或图片签名已过期（重新打开章节可刷新），"
            + "可换地区节点或关 VPN 后重试"
    }

    /* ---------- 详情与章节 ---------- */

    async loadInfoFull(id) {
        const raw = await this.api("c/getCartoonInfoV1",
            { car_id: id })
        if (!raw || !raw.id) {
            throw "vomic漫作品不存在（服务器没有返回该作品），"
                + "可能已下架或链接失效"
        }
        const info = this.parseComic(raw)
        // 章节按 group_name 分组，组内按 sort 升序
        // （服务器倒序返回）；key 沿用上游 ep_{id}
        const groupOrder = []
        const groups = new Map()
        for (const group of raw.chapter_list || []) {
            const values = Array.isArray(group && group.values)
                ? group.values : []
            for (const ch of values) {
                if (!ch || !ch.id) continue
                const name = this.trim(ch.group_name) || "正篇"
                if (!groups.has(name)) {
                    groups.set(name, [])
                    groupOrder.push(name)
                }
                groups.get(name).push(ch)
            }
        }
        let total = 0
        const groupMaps = []
        for (const name of groupOrder) {
            const list = groups.get(name).slice().sort((a, b) =>
                (parseFloat(a.sort) || 0) - (parseFloat(b.sort) || 0))
            const map = new Map()
            for (const ch of list) {
                const key = "ep_" + ch.id
                if (!map.has(key)) {
                    map.set(key,
                        this.trim(ch.name) || `第${map.size + 1}话`)
                    total++
                }
            }
            if (map.size) groupMaps.push([name, map])
        }
        if (!total) {
            throw "vomic漫详情没有返回章节，"
                + "可能已下架、版权清理或需登录后查看"
        }
        const chapters = groupMaps.length === 1
            ? groupMaps[0][1] : new Map(groupMaps)
        // 相关作品：失败不阻塞详情
        let recommend = []
        try {
            const rec = await this.api(
                "c/getDetailRecommendList", {})
            recommend = this.parseComicList(rec, 1, Infinity)
                .comics.filter((c) => c.id !== id).slice(0, 12)
        } catch (e) { /* 相关作品拿不到不影响详情 */ }
        const tagGroups = {}
        if (info.subTitle) tagGroups["作者"] = [info.subTitle]
        if (info.tags.length) tagGroups["标签"] = info.tags
        const status = this.trim(raw.process)
        if (status) tagGroups["状态"] = [status]
        const meta = []
        if (this.trim(raw.region)) meta.push(this.trim(raw.region))
        if (this.trim(raw.creativity)) {
            meta.push(this.trim(raw.creativity))
        }
        if (this.trim(raw.dis_type)) meta.push(this.trim(raw.dis_type))
        if (meta.length) tagGroups["分类"] = meta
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
            url: Vomic.siteBase + "/detail/" + id,
        })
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
                            "vomic漫详情加载超时（60 秒）：多半是站点"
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
            const chapterId = this.trim(epId).replace(/^ep_/, "")
            if (!/^\d+$/.test(chapterId)) {
                throw "无法解析章节编号，请从详情页重新打开这一话"
            }
            if (!this.token) {
                const { account, password } = this.savedCredentials()
                let loggedOut = false
                try {
                    loggedOut = !!this.loadData("_logged_out")
                } catch (e) { /* 忽略 */ }
                if (account && password && !loggedOut) {
                    await this.login(account, password)
                } else {
                    throw "vomic漫阅读需要登录：游客只能浏览"
                        + "发现/搜索/详情，正文需账号。请在源设置"
                        + "填邮箱密码登录后重试"
                        + "（没账号先在 vomic漫官网/App 注册）"
                }
            }
            const data = await this.api("c/getChapterInfo",
                { c_id: chapterId }, { withAuth: true })
            const images = (Array.isArray(data && data.img_list)
                ? data.img_list : [])
                .map((img) => this.imageUrl(
                    typeof img === "string" ? img : img && img.url))
                .filter(Boolean)
            if (!images.length) {
                throw "这一话没有返回图片，可能是章节不存在、"
                    + "已下架，或该话需要 VIP/付费解锁"
                    + "（本源不绕过付费限制）"
            }
            await this.probeImageCombos(images[0], comicId, epId)
            return { images }
        },

        onImageLoad: async (url, comicId, epId) => {
            const combos = this.imageCombos(comicId, epId)
            const index = Math.min(
                this.rememberedCombo, combos.length - 1)
            return { url, headers: combos[index] }
        },

        onThumbnailLoad: async (url) => {
            // 封面全页共享一次探测（10 分钟内记住组合），
            // 探测失败退回原地址
            try {
                await this.probeImageCombos(url, "", "")
            } catch (e) { /* 退回原地址 */ }
            const combos = this.imageCombos("", "")
            const index = Math.min(
                this.rememberedCombo, combos.length - 1)
            return { url, headers: combos[index] }
        },

        onClickTag: (namespace, tag) => {
            const found = Vomic.categoryMap
                .find((e) => e[0] === tag)
            if (found && found[1] !== "0") {
                return {
                    action: "category",
                    keyword: tag,
                    param: "cat:" + found[1],
                }
            }
            return { action: "search", keyword: tag, param: null }
        },

        idMatch: "^https?://(?:www\\.)?vomicmh\\.com"
            + "/(?:detail|chapter)/\\d+(?:/\\d+)?/?$",

        link: {
            domains: ["vomicmh.com", "www.vomicmh.com"],
            linkToId: (url) => {
                const s = String(url || "")
                const m = /\/chapter\/(\d+)\/(\d+)/.exec(s)
                if (m) return `${m[1]}|ep_${m[2]}`
                const id = this.comicIdFromHref(s)
                return id || null
            },
        },
    }

    settings = {
        // 上游 v1.2.2 同名设置（默认原图）
        originalImage: {
            title: "加载原图（关闭则使用站点压缩图，省流量）",
            type: "switch",
            default: true,
        },
        api_host: {
            title: "API 镜像域名（选填，默认官方 api.vomicmh.com，失败自动切换）",
            type: "input",
            default: "",
        },
        account: {
            title: "邮箱（游客可浏览，阅读正文必须登录）",
            type: "input",
            default: "",
        },
        password: {
            title: "密码（只发官方 HTTPS 登录接口）",
            type: "input",
            default: "",
        },
        loginButton: {
            title: "登录 vomic漫账号",
            type: "callback",
            buttonText: "登录",
            callback: async () => {
                await this.login()
                UI.showMessage("vomic漫登录成功")
            },
        },
        logoutButton: {
            title: "退出 vomic漫登录",
            type: "callback",
            buttonText: "退出",
            callback: () => {
                this.logout()
                UI.showMessage("已退出 vomic漫登录")
            },
        },
    }
}
