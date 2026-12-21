/**
 * 漫蛙2Plus源（漫读自维护源库）
 *
 * 接口参考：LittleSurvival Mihon 扩展仓
 * zh/manwayuplus（漫蛙2Plus，manwari.cc 六线路、
 * POST /api/cate、GET /api/search、/api/comic/{id}、
 * /api/comic/{id}/chapters、/api/comic/image/{id}、
 * 图片 AES-256-CBC 解密与图床线路）与 NONO
 * Venera 源 manwame.js v2.0.0（同后端漫蛙漫画，
 * mwmw.cc 域名页、onResponse 解密）核对的站点
 * 协议，2026-12-21 本机真实接口复测；本文件为
 * 重新实现的版本，未整段照抄。handahao 合集与
 * Venera 官方源库无同站源，key 用 Mihon 扩展名
 * "manwayuplus"，作品/章节数字 id 与上游一致。
 *
 * 协议要点（实测）：
 * - 域名轮换频繁：manwari.cc 等六线路当前 301
 *   跳转到新域名（2026-12-21 实测链路
 *   manwari→manwauu→www.manwacx.cc），另有
 *   manwamm/manwawz/manwarr/manwayy/manwahh 等
 *   直连域名。POST 请求跟随 301 会被降级为 GET
 *   而失败，故多域名错峰竞速、以接口 JSON
 *   code=200 为胜出标准，成功域名记住；后台
 *   从官方域名页 mwmw.cc 刷新候选列表（base64
 *   编码，6 小时缓存）。默认线路不用手动切。
 * - 游客可读发现/分类/排行/搜索/详情/章节/
 *   免费正文；VIP/金币章节接口拒绝时中文报错。
 *   登录 POST /api/user/login {username,password}
 *   无验证码（站点 login.js 实测），token 以
 *   authToken cookie + Bearer 头发送，失效自动
 *   重登；密码只发官方漫蛙 HTTPS 域名（已知
 *   线路与 mwmw.cc 下发列表），自填镜像不发。
 * - 封面与正文图均为 AES-256-CBC 加密图
 *   （/en_images/ 路径，16 字节 IV 前置，密钥
 *   为站点 base.js 下发的 AES_KEY，实测解密
 *   成功）。本源在 onImageLoad/onThumbnailLoad
 *   按 Venera 格式声明 onResponse 解密（优先
 *   Convert.decryptAesCbc，宿主不支持时源内
 *   纯 JS AES-256-CBC 兜底）。注意漫读宿主
 *   目前忽略 onResponse（venera.ts 只取
 *   headers/url/modifyImage），宿主补齐
 *   onResponse 前，漫读内封面/正文图仍是密文
 *   无法显示；接口与解密逻辑已按协议实现并
 *   离线验证。
 * - 图床 tu.mwzu.cc / fm.mwtt.cc / tu.mhttu.cc
 *   同路径互通（实测），svip.mwtt.cc 本机连接
 *   被掐、mg.mwre.cc 超时，作后位候选。返回前
 *   首图 256KB 大 Range 同时竞速图床验吞吐，
 *   403 自动换请求头组合，胜出图床+组合记住
 *   改写（旧书架封面也经注册改写，IP:端口
 *   封面源站改写到胜出图床）。
 *
 * 与上游的主要差异：
 * - 发现页热门/最近更新/新作/已完结，不设推荐
 *   分区；分类含常用/类型/主题/地区（带排序/
 *   状态/等级选项）；排行热门/更新/新作三榜。
 * - 业务拒绝（不存在/VIP/需登录）不换域名、
 *   直接中文报错带服务器提示，不误报网络。
 * - 详情 5 分钟缓存 + 60 秒中文超时报错；
 *   章节按 sortId 升序（服务器已升序，仍排序
 *   兜底），VIP 章节名带「VIP」标记。
 *
 * 未实现：收藏同步、评论（漫读宿主暂未使用）。
 */
class ManwaYuPlus extends ComicSource {
    name = "漫蛙2Plus"

    key = "manwayuplus"

    version = "1.0.0"

    minAppVersion = "1.6.0"

    url = "https://cdn.jsdelivr.net/gh/aaa0820/manga-reader-sources@main/manwayuplus.js"

    description = "漫蛙2Plus（漫读自维护版）"

    // Mihon 扩展标 isNsfw，声明成人源
    isAdult = true

    // 六线路（Mihon manwayuplus）+ 实测直连域名
    static lineBases = [
        "https://manwari.cc", "https://manwaan.cc",
        "https://manwaye.cc", "https://manware.cc",
        "https://manwaqi.cc", "https://manwana.cc",
    ]
    static directBases = [
        "https://www.manwacx.cc", "https://manwamm.cc",
        "https://manwawz.cc", "https://manwarr.cc",
        "https://manwayy.cc", "https://manwahh.cc",
        "https://manwauu.cc",
    ]
    static domainPage = "https://mwmw.cc/"
    static imageHosts = [
        "tu.mwzu.cc", "fm.mwtt.cc", "tu.mhttu.cc",
        "svip.mwtt.cc", "mg.mwre.cc",
    ]
    static defaultAesKey = "0B6666A0-BB59-1381-B746-a0E4C9AC"
    static desktopUA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) "
        + "AppleWebKit/537.36 (KHTML, like Gecko) "
        + "Chrome/131.0.0.0 Safari/537.36"
    static mobileUA = "Mozilla/5.0 (Linux; Android 14; Pixel 7) "
        + "AppleWebKit/537.36 (KHTML, like Gecko) "
        + "Chrome/131.0.0.0 Mobile Safari/537.36"
    static probeBytes = 262144
    static probeMaxFullMs = 18000
    static pageSize = 36
    static searchPageSize = 20

    static typeMap = [
        ["全部", "0"], ["一般向", "1"], ["BL向", "2"],
        ["TL向", "3"], ["禁漫", "4"], ["GL向", "5"],
    ]
    static themeMap = [
        ["全部", ""], ["热血", "hotblooded"], ["玄幻", "xuanhuan"],
        ["恋爱", "romance"], ["冒险", "adventure"],
        ["古风", "historical"], ["都市", "urban"],
        ["穿越", "transmigration"], ["奇幻", "fantasy"],
        ["搞笑", "comedy"], ["少男", "shounen"],
        ["战斗", "action"], ["重生", "rebirth"],
        ["逆袭", "counterattack"], ["爆笑", "hilarious"],
        ["少年", "youth"], ["后宫", "harem"],
        ["系统", "system"], ["BL", "bl"], ["韩漫", "manhwa"],
        ["完整版", "fullversion"], ["19r", "19plus"],
        ["台版", "taiwanver"],
    ]
    static areaMap = [
        ["全部", "0"], ["韩国", "2"], ["日漫", "3"],
        ["国漫", "4"], ["台漫", "5"], ["其他", "6"],
        ["未分类", "1"],
    ]

    init() {
        this._infoCache = new Map()
        this.refreshDomainList()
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

    get selectedBase() {
        return ManwaYuPlus.normalizeBase(this.loadSetting("api_host"))
            || ManwaYuPlus.lineBases[0]
    }

    get activeBase() {
        if (this._activeBase && this._activeFor === this.selectedBase) {
            return this._activeBase
        }
        try {
            const last = ManwaYuPlus.normalizeBase(
                this.loadData("_last_good_base"))
            const lastFor = this.loadData("_last_good_base_for")
            if (last && lastFor === this.selectedBase) return last
        } catch (e) { /* 读不到就用选定域名 */ }
        return ""
    }

    refreshedBases() {
        try {
            const list = this.loadData("_domain_list")
            if (Array.isArray(list)) {
                return list.map((x) => ManwaYuPlus.normalizeBase(x))
                    .filter(Boolean)
            }
        } catch (e) { /* 忽略 */ }
        return []
    }

    candidateBases() {
        // 记住的成功域名与实测直连域名优先竞速，
        // 六线路与域名页下发列表随后兜底
        return [...new Set([
            this.activeBase,
            ...ManwaYuPlus.directBases,
            this.selectedBase,
            ...ManwaYuPlus.lineBases,
            ...this.refreshedBases(),
        ].filter(Boolean))]
    }

    rememberBase(base) {
        this._activeBase = base
        this._activeFor = this.selectedBase
        try {
            this.saveData("_last_good_base", base)
            this.saveData("_last_good_base_for", this.selectedBase)
        } catch (e) { /* 记不住不影响本次使用 */ }
    }

    // 后台从官方域名页 mwmw.cc 刷新候选（base64
    // 编码的域名列表），6 小时缓存，失败不阻塞
    refreshDomainList() {
        try {
            const at = Number(this.loadData("_domain_list_at")) || 0
            if (Date.now() - at < 6 * 60 * 60 * 1000) return
        } catch (e) { /* 继续刷新 */ }
        Network.get(ManwaYuPlus.domainPage, {
            "User-Agent": ManwaYuPlus.desktopUA,
            "Accept": "text/html,*/*;q=0.8",
        }).then((res) => {
            if (res.status !== 200) return
            const bases = []
            for (const m of String(res.body || "")
                .matchAll(/"([A-Za-z0-9+/=]{16,})"/g)) {
                try {
                    const decoded = ManwaYuPlus.base64DecodeText(m[1])
                    const base = ManwaYuPlus.normalizeBase(decoded)
                    if (base && ManwaYuPlus.isOfficialHost(base)) {
                        bases.push(base)
                    }
                } catch (e) { /* 不是域名编码 */ }
            }
            if (bases.length) {
                this.saveData("_domain_list",
                    [...new Set(bases)])
                this.saveData("_domain_list_at", Date.now())
            }
        }).catch(() => { /* 刷新失败用内置候选 */ })
    }

    static base64DecodeText(text) {
        const chars = "ABCDEFGHIJKLMNOPQRSTUVWXYZ"
            + "abcdefghijklmnopqrstuvwxyz0123456789+/"
        let out = ""
        let buffer = 0
        let bits = 0
        for (const ch of text) {
            if (ch === "=") break
            const v = chars.indexOf(ch)
            if (v < 0) throw new Error("bad base64")
            buffer = (buffer << 6) | v
            bits += 6
            if (bits >= 8) {
                bits -= 8
                out += String.fromCharCode((buffer >> bits) & 0xff)
            }
        }
        return out
    }

    static isOfficialHost(base) {
        const host = String(base || "")
            .replace(/^https:\/\//, "").replace(/\/.*$/, "")
        return /^(?:www\.)?(?:manwa|mwmw)[a-z]{2}\.cc$/i.test(host)
            || ManwaYuPlus.lineBases.some(
                (b) => b === "https://" + host)
    }

    get token() {
        try {
            if (this.loadData("_logged_out")) return ""
            const t = this.loadData("token")
            return typeof t === "string" ? t : ""
        } catch (e) { return "" }
    }

    headersFor(base, typeId) {
        const headers = {
            "User-Agent": ManwaYuPlus.desktopUA,
            "Accept": "application/json, text/plain, */*",
            "Accept-Language": "zh-CN,zh;q=0.9",
            "Origin": base,
            "Referer": base + "/cate/",
            "Cookie": `route_idx=0; typeId=${typeId || 0}`,
        }
        if (this.token) {
            headers["Authorization"] = "Bearer " + this.token
            headers["Cookie"] += "; authToken=" + this.token
        }
        return headers
    }

    /* ---------- API 请求：多域名错峰竞速 ---------- */

    errorTip(body) {
        try {
            const data = JSON.parse(body)
            return String(data.msg || data.message || "")
        } catch (e) { return "" }
    }

    classifyError(status, tip) {
        const text = tip || ""
        if (/vip|金币|金幣|付费|付費|解锁|解鎖|权限|權限/i
            .test(text)) {
            return {
                message: "漫蛙2Plus该内容需要 VIP/金币解锁"
                    + (tip ? `（服务器提示：${tip}）` : "")
                    + "。游客只能看免费章节，本源不绕过付费限制；"
                    + "已开通 VIP 的账号可在源设置填账号密码登录后重试",
                fatal: true, vip: true,
            }
        }
        if (status === 401 || /未登录|未登錄|请先登录|請先登錄|登录已过期|登錄已過期/i
            .test(text)) {
            return {
                message: "漫蛙2Plus登录已失效或需要登录"
                    + (tip ? `（服务器提示：${tip}）` : "")
                    + "。请在源设置填账号密码登录后重试",
                fatal: true, auth: true,
            }
        }
        return null
    }

    async _apiAttempt(base, path, opts, timeoutMs) {
        const headers = this.headersFor(base, opts.typeId)
        if (opts.body) {
            headers["Content-Type"] = "application/json"
            headers["X-Requested-With"] = "XMLHttpRequest"
            headers["Referer"] = base + "/cate?page=1"
        }
        let res
        let timer
        try {
            const request = opts.body
                ? Network.post(base + path, headers,
                    JSON.stringify(opts.body))
                : Network.get(base + path, headers)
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
            || res.status >= 500 || res.status === 404
            || (res.status >= 300 && res.status < 400)) {
            throw {
                message: `域名 ${base} 返回 HTTP ${res.status}`
                    + (tip ? `（服务器提示：${tip}）` : ""),
                fatal: false,
            }
        }
        if (res.status !== 200) {
            throw {
                message: `漫蛙2Plus返回 HTTP ${res.status}`
                    + (tip ? `（服务器提示：${tip}）` : ""),
                fatal: true,
            }
        }
        let json
        try { json = JSON.parse(body) } catch (e) {
            // 域名 301 跳转后 POST 被降级为 GET，
            // 返回 HTML 页面，按域名失效处理换下一个
            throw {
                message: `域名 ${base} 返回的内容无法解析，可能是域名已轮换或拦截页`,
                fatal: false,
            }
        }
        if (json.code != null && json.code !== 200) {
            const known = this.classifyError(json.code, tip)
            if (known) throw known
            throw {
                message: "漫蛙2Plus请求被拒绝"
                    + (tip ? `（服务器提示：${tip}）`
                        : `（code ${json.code}）`),
                fatal: true,
            }
        }
        if (json.data == null && !opts.allowEmpty) {
            throw {
                message: `域名 ${base} 返回了空数据，可能是域名已轮换或拦截页`,
                fatal: false,
            }
        }
        return json.data
    }

    async _apiRace(path, opts) {
        const o = opts || {}
        const queue = o.bases || this.candidateBases()
        const deadline = Date.now() + (o.deadlineMs || 30000)
        const staggerMs = o.staggerMs || 2500
        const singleMs = o.timeoutMs || 15000
        let lastError = null
        let fatalError = null
        const attempt = async (base) => {
            const remain = deadline - Date.now()
            if (remain <= 0) throw { message: "请求超时", fatal: false }
            const data = await this._apiAttempt(
                base, path, o, Math.min(singleMs, remain))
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
            if (r.ok) return r.data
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
            err.vip = !!fatalError.vip
            throw err
        }
        const detail = lastError && lastError.message
            ? `（${lastError.message}）` : ""
        throw `漫蛙2Plus加载失败${detail}：已自动尝试 `
            + `${Math.max(started, 1)} 个域名仍失败，`
            + "可能是域名刚轮换或当前网络地区被限制，"
            + "可关 VPN/换地区节点后重试"
    }

    // 带登录自愈：401 时有账号密码就重登重试一次
    async api(path, opts) {
        const o = opts || {}
        try {
            return await this._apiRace(path, o)
        } catch (e) {
            if (!e || !e.auth || o.noAuthRetry) throw e
            const { account, password } = this.savedCredentials()
            let loggedOut = false
            try {
                loggedOut = !!this.loadData("_logged_out")
            } catch (err) { /* 忽略 */ }
            if (account && password && !loggedOut) {
                await this.login(account, password)
                return this._apiRace(path, o)
            }
            throw e
        }
    }

    /* ---------- 账号登录（游客优先，无验证码） ---------- */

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
            throw "请先在源设置里填写漫蛙2Plus账号和密码"
        }
        if (this._loginBusy) throw "正在登录，请稍候"
        this._loginBusy = true
        try {
            // 密码只发官方漫蛙 HTTPS 域名（已知线路
            // 与域名页下发列表），自填镜像不参与登录；
            // 网络失败换域名重试，业务拒绝不重试
            const bases = this.candidateBases()
                .filter((b) => ManwaYuPlus.isOfficialHost(b))
                .slice(0, 6)
            let lastError = null
            for (const base of bases) {
                let res
                let timer
                try {
                    res = await Promise.race([
                        Network.post(base + "/api/user/login", {
                            "User-Agent": ManwaYuPlus.desktopUA,
                            "Accept": "application/json",
                            "Accept-Language": "zh-CN,zh;q=0.9",
                            "Content-Type": "application/json",
                            "Origin": base,
                            "Referer": base + "/user/login",
                        }, JSON.stringify(
                            { username: user, password: pwd })),
                        new Promise((_, reject) => {
                            timer = setTimeout(() => reject(new Error(
                                `连接 ${base} 超时（12 秒无响应）`)),
                                12000)
                        }),
                    ])
                } catch (e) {
                    lastError = e
                    continue
                } finally {
                    clearTimeout(timer)
                }
                const text = typeof res.body === "string"
                    ? res.body : ""
                let data = null
                try { data = JSON.parse(text) } catch (e) { /* 跳转页 */ }
                if (!data) {
                    lastError = new Error(
                        `${base} 返回的内容无法解析`)
                    continue
                }
                if (data.code === 200 && data.data
                    && data.data.token) {
                    try {
                        this.saveData("token", data.data.token)
                        this.saveData("account", [user, pwd])
                        this.deleteData("_logged_out")
                    } catch (e) { /* 记不住不影响本次会话 */ }
                    this.rememberBase(base)
                    return "ok"
                }
                if (res.status === 403 || res.status === 429
                    || res.status >= 500) {
                    lastError = new Error(
                        `${base} 返回 HTTP ${res.status}`)
                    continue
                }
                const tip = String(data.msg || data.message || "")
                throw "漫蛙2Plus登录失败"
                    + (tip ? `（服务器提示：${tip}）` : "")
                    + "，请核对账号密码（没账号先在漫蛙官网注册）"
            }
            throw "漫蛙2Plus登录请求失败："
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
            return "https://manwari.cc/user/register"
        },
    }

    /* ---------- 工具与列表解析 ---------- */

    trim(v) { return String(v == null ? "" : v).trim() }

    comicIdFromHref(href) {
        const s = this.trim(href)
        const m = /^https?:\/\/[^/]+\/comic\/(\d+)(?:\/|$)/i.exec(s)
            || /^\/comic\/(\d+)(?:\/|$)/.exec(s)
            || /^(\d+)$/.exec(s)
        return m ? m[1] : ""
    }

    // 图床域名记住与改写（封面 IP:端口源站一并改写）
    rememberedImageHost() {
        if (this._goodImageHost) return this._goodImageHost
        try {
            const v = this.loadData("_last_good_image_host")
            if (ManwaYuPlus.imageHosts.includes(v)) return v
        } catch (e) { /* 忽略 */ }
        return ""
    }

    rememberImageHost(host) {
        this._goodImageHost = host
        this._goodImageAt = Date.now()
        try {
            this.saveData("_last_good_image_host", host)
        } catch (e) { /* 记不住不影响本次使用 */ }
    }

    rewriteImageHost(url) {
        const host = this.rememberedImageHost()
            || ManwaYuPlus.imageHosts[0]
        return String(url || "").replace(
            /^https?:\/\/[^/]+(\/en_images\/.*)$/i,
            "https://" + host + "$1")
    }

    parseComic(item) {
        if (!item || !this.trim(item.title)) return null
        const id = item.id != null ? String(item.id)
            : this.comicIdFromHref(item.url)
        if (!id) return null
        const tags = this.trim(item.tags)
            .split(/[,，]/).map((t) => t.trim()).filter(Boolean)
        return new Comic({
            id,
            title: this.trim(item.title),
            cover: this.rewriteImageHost(
                this.trim(item.pic || item.cover)),
            subTitle: this.trim(item.author),
            tags,
            description: this.trim(item.intro || item.description),
            updateTime: "",
        })
    }

    parseComicList(list, page, total, limit) {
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
        const maxPage = total > 0
            ? Math.max(p, Math.ceil(total / limit))
            : (comics.length >= limit ? p + 1 : p)
        return { comics, maxPage }
    }

    async loadCategory(page, sort, themeSlug, comic) {
        const payload = {
            page: {
                page: Math.max(1, page || 1),
                pageSize: ManwaYuPlus.pageSize,
            },
            category: "comic",
            sort,
            comic: {
                status: -1, day: 0, tag: "", level: 0,
                areaId: 0, typeId: 0, ...(comic || {}),
            },
            video: {
                year: 0, typeId: 0, typeId1: 0, area: "",
                lang: "", status: -1, day: 0, level: 0,
            },
            novel: { status: -1, day: 0, sortId: 0, level: 0 },
        }
        const data = await this.api(
            "/api/cate" + (themeSlug ? "/" + themeSlug : ""),
            { body: payload, typeId: payload.comic.typeId })
        return this.parseComicList(data && data.list, page,
            data && data.total, ManwaYuPlus.pageSize)
    }

    /* ---------- 发现页（无推荐分区） ---------- */

    explore = [
        {
            title: "漫蛙2Plus",
            type: "singlePageWithMultiPart",
            load: async () => {
                const sections = [
                    ["热门漫画", () => this.loadCategory(1, 3)],
                    ["最近更新", () => this.loadCategory(1, 0)],
                    ["新作上架", () => this.loadCategory(1, 1)],
                    ["已完结", () => this.loadCategory(
                        1, 3, "", { status: 1 })],
                ]
                // 站点接口慢且并发易断连（实测），串行加载
                const results = []
                for (const [title, fn] of sections) {
                    try {
                        const r = await fn()
                        results.push([title, r.comics.slice(0, 12)])
                    } catch (e) {
                        results.push([title, null, e])
                    }
                }
                const out = {}
                let firstError = null
                for (const [title, comics, err] of results) {
                    if (comics && comics.length) out[title] = comics
                    else if (!firstError && err) firstError = err
                }
                if (!Object.keys(out).length) {
                    throw firstError
                        || "漫蛙2Plus首页没有返回任何内容，可关 VPN/换节点重试"
                }
                return out
            },
        },
    ]

    /* ---------- 分类与排行 ---------- */

    category = {
        title: "漫蛙2Plus",
        enableRankingPage: true,
        parts: [
            {
                name: "常用",
                type: "fixed",
                categories: ["热门漫画", "最近更新",
                    "新作上架", "排行榜"],
                categoryParams: ["hot", "update", "new", "ranking"],
                itemType: "category",
            },
            {
                name: "类型",
                type: "fixed",
                categories: ManwaYuPlus.typeMap.map((e) => e[0]),
                categoryParams: ManwaYuPlus.typeMap
                    .map((e) => "type:" + e[1]),
                itemType: "category",
            },
            {
                name: "主题",
                type: "fixed",
                categories: ManwaYuPlus.themeMap.map((e) => e[0]),
                categoryParams: ManwaYuPlus.themeMap
                    .map((e) => "theme:" + e[1]),
                itemType: "category",
            },
            {
                name: "地区",
                type: "fixed",
                categories: ManwaYuPlus.areaMap.map((e) => e[0]),
                categoryParams: ManwaYuPlus.areaMap
                    .map((e) => "area:" + e[1]),
                itemType: "category",
            },
        ],
    }

    categoryComics = {
        load: async (category, param, options, page) => {
            const s = this.trim(param)
            const p = Math.max(1, page || 1)
            const sort = [0, 1, 3].includes(Number(options
                && options[0])) && options && options[0] !== ""
                ? Number(options[0]) : 3
            const status = [-1, 0, 1].includes(Number(options
                && options[1])) && options && options[1] !== ""
                ? Number(options[1]) : -1
            const level = [0, 1, 2].includes(Number(options
                && options[2])) && options && options[2] !== ""
                ? Number(options[2]) : 0
            const comic = { status, level }
            if (s === "hot" || s === "ranking"
                || category === "热门漫画" || category === "排行榜") {
                return this.loadCategory(p, 3, "", comic)
            }
            if (s === "update" || category === "最近更新") {
                return this.loadCategory(p, 0, "", comic)
            }
            if (s === "new" || category === "新作上架") {
                return this.loadCategory(p, 1, "", comic)
            }
            const m = /^(type|theme|area):(.*)$/.exec(s)
            if (m) {
                if (m[1] === "theme") {
                    return this.loadCategory(p, sort, m[2], comic)
                }
                if (m[1] === "type") comic.typeId = Number(m[2]) || 0
                if (m[1] === "area") comic.areaId = Number(m[2]) || 0
                return this.loadCategory(p, sort, "", comic)
            }
            throw "无法识别的分类，请从分类页重新进入"
        },
        optionList: [
            {
                options: [
                    "3-热门",
                    "0-更新",
                    "1-新作",
                ],
                notShowWhen: null,
                showWhen: null,
            },
            {
                options: [
                    "-1-全部状态",
                    "0-连载中",
                    "1-已完结",
                ],
                notShowWhen: null,
                showWhen: null,
            },
            {
                options: [
                    "0-全部等级",
                    "1-普通",
                    "2-VIP无码",
                ],
                notShowWhen: null,
                showWhen: null,
            },
        ],
        ranking: {
            options: [
                "3-热门排行",
                "0-更新排行",
                "1-新作排行",
            ],
            load: async (option, page) => {
                const sort = [0, 1, 3].includes(Number(option))
                    ? Number(option) : 3
                return this.loadCategory(
                    Math.max(1, page || 1), sort)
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
                "/api/search?type=mh&page=" + p
                + "&pageSize=" + ManwaYuPlus.searchPageSize
                + "&keyword=" + encodeURIComponent(kw))
            return this.parseComicList(data && data.list, p,
                data && data.total, ManwaYuPlus.searchPageSize)
        },
        optionList: [],
    }

    /* ---------- 图片 AES 解密（onResponse 声明） ---------- */

    // 纯 JS AES-256-CBC 解密（宿主 Convert 不支持
    // decryptAesCbc 时的兜底；S 盒由 GF(2^8) 求逆
    // + 仿射变换生成，避免手写大表出错）
    static aesTables() {
        if (ManwaYuPlus._aesTables) return ManwaYuPlus._aesTables
        const mul = (a, b) => {
            let result = 0
            let aa = a
            let bb = b
            while (bb) {
                if (bb & 1) result ^= aa
                aa = ((aa << 1) ^ (aa & 0x80 ? 0x1b : 0)) & 0xff
                bb >>= 1
            }
            return result
        }
        const sbox = new Array(256)
        const invSbox = new Array(256)
        for (let i = 0; i < 256; i++) {
            let inv = 0
            if (i !== 0) {
                for (let j = 1; j < 256; j++) {
                    if (mul(i, j) === 1) { inv = j; break }
                }
            }
            let s = inv
            for (let r = 1; r <= 4; r++) {
                s ^= ((inv << r) | (inv >> (8 - r))) & 0xff
            }
            s = (s ^ 0x63) & 0xff
            sbox[i] = s
            invSbox[s] = i
        }
        ManwaYuPlus._aesTables = { mul, sbox, invSbox }
        return ManwaYuPlus._aesTables
    }

    static aes256DecryptBlock(block, roundKeys) {
        const { mul, invSbox } = ManwaYuPlus.aesTables()
        const state = Array.from(block)
        const addRoundKey = (round) => {
            for (let i = 0; i < 16; i++) {
                state[i] ^= roundKeys[round * 16 + i]
            }
        }
        const invShiftRows = () => {
            const copy = state.slice()
            for (let r = 0; r < 4; r++) {
                for (let c = 0; c < 4; c++) {
                    state[c * 4 + r] = copy[((c - r + 4) % 4) * 4 + r]
                }
            }
        }
        const invSubBytes = () => {
            for (let i = 0; i < 16; i++) {
                state[i] = invSbox[state[i]]
            }
        }
        const invMixColumns = () => {
            for (let c = 0; c < 4; c++) {
                const a = state.slice(c * 4, c * 4 + 4)
                state[c * 4] = mul(a[0], 14) ^ mul(a[1], 11)
                    ^ mul(a[2], 13) ^ mul(a[3], 9)
                state[c * 4 + 1] = mul(a[0], 9) ^ mul(a[1], 14)
                    ^ mul(a[2], 11) ^ mul(a[3], 13)
                state[c * 4 + 2] = mul(a[0], 13) ^ mul(a[1], 9)
                    ^ mul(a[2], 14) ^ mul(a[3], 11)
                state[c * 4 + 3] = mul(a[0], 11) ^ mul(a[1], 13)
                    ^ mul(a[2], 9) ^ mul(a[3], 14)
            }
        }
        addRoundKey(14)
        for (let round = 13; round >= 1; round--) {
            invShiftRows()
            invSubBytes()
            addRoundKey(round)
            invMixColumns()
        }
        invShiftRows()
        invSubBytes()
        addRoundKey(0)
        return state
    }

    static aes256RoundKeys(keyBytes) {
        const { sbox } = ManwaYuPlus.aesTables()
        const words = []
        for (let i = 0; i < 8; i++) {
            words.push(keyBytes.slice(i * 4, i * 4 + 4))
        }
        let rcon = 1
        for (let i = 8; i < 60; i++) {
            let temp = words[i - 1].slice()
            if (i % 8 === 0) {
                temp = [
                    sbox[temp[1]] ^ rcon, sbox[temp[2]],
                    sbox[temp[3]], sbox[temp[0]],
                ]
                rcon = ((rcon << 1)
                    ^ (rcon & 0x80 ? 0x1b : 0)) & 0xff
            } else if (i % 8 === 4) {
                temp = temp.map((b) => sbox[b])
            }
            words.push(words[i - 8].map((b, j) => b ^ temp[j]))
        }
        const roundKeys = []
        for (const word of words) roundKeys.push(...word)
        return roundKeys
    }

    // data 为 ArrayBuffer/Uint8Array：16 字节 IV +
    // AES-256-CBC 密文（PKCS7）。已是明文图片则原样返回
    decryptImageBytes(data) {
        const bytes = data instanceof Uint8Array
            ? data : new Uint8Array(data)
        if (bytes.length <= 16) return data
        const isImage = (b) => b.length >= 4 && (
            (b[0] === 0xff && b[1] === 0xd8)
            || (b[0] === 0x89 && b[1] === 0x50)
            || (b[0] === 0x47 && b[1] === 0x49)
            || (b[0] === 0x52 && b[1] === 0x49))
        if (isImage(bytes)) return data
        const keyText = this.trim(
            this.loadSetting("aes_key"))
            || ManwaYuPlus.defaultAesKey
        const keyBytes = []
        for (let i = 0; i < 32; i++) {
            keyBytes.push(i < keyText.length
                ? keyText.charCodeAt(i) & 0xff : 0)
        }
        // 优先宿主 Convert，失败走纯 JS
        try {
            if (typeof Convert !== "undefined"
                && Convert.decryptAesCbc) {
                const iv = bytes.slice(0, 16).buffer
                const ct = bytes.slice(16).buffer
                const key = typeof Convert.encodeUtf8 === "function"
                    ? Convert.encodeUtf8(keyText)
                    : new Uint8Array(keyBytes).buffer
                const out = Convert.decryptAesCbc(ct, key, iv)
                const outBytes = out instanceof Uint8Array
                    ? out : new Uint8Array(out)
                if (isImage(outBytes)) return out
            }
        } catch (e) { /* 宿主不支持，走纯 JS */ }
        const roundKeys = ManwaYuPlus.aes256RoundKeys(keyBytes)
        const iv = Array.from(bytes.slice(0, 16))
        const cipher = bytes.slice(16)
        const plain = new Uint8Array(cipher.length)
        let prev = iv
        for (let offset = 0; offset + 16 <= cipher.length;
            offset += 16) {
            const block = Array.from(
                cipher.slice(offset, offset + 16))
            const decrypted = ManwaYuPlus.aes256DecryptBlock(
                block, roundKeys)
            for (let i = 0; i < 16; i++) {
                plain[offset + i] = decrypted[i] ^ prev[i]
            }
            prev = block
        }
        const pad = plain[plain.length - 1]
        const length = pad >= 1 && pad <= 16
            ? plain.length - pad : plain.length
        return plain.slice(0, length).buffer
    }

    imageConfig(url, comicId, epId) {
        const out = this.rewriteImageHost(url)
        const combos = this.imageCombos(comicId, epId)
        const index = Math.min(
            this.rememberedCombo, combos.length - 1)
        const config = { url: out, headers: combos[index] }
        if (out.includes("/en_images/")) {
            config.onResponse = (data) => this.decryptImageBytes(data)
        }
        return config
    }

    /* ---------- 图片探测与请求头组合 ---------- */

    imageCombos(comicId, epId) {
        const base = this.activeBase || ManwaYuPlus.directBases[0]
        const referer = base + "/comic/"
            + (this.comicIdFromHref(comicId) || "")
            + (epId ? "/" + this.trim(epId) : "")
        return [
            {
                "User-Agent": ManwaYuPlus.desktopUA,
                "Accept": "image/avif,image/webp,image/*,*/*;q=0.8",
                "Accept-Language": "zh-CN,zh;q=0.9",
                "Referer": referer,
            },
            {
                "User-Agent": ManwaYuPlus.desktopUA,
                "Accept": "image/avif,image/webp,image/*,*/*;q=0.8",
                "Accept-Language": "zh-CN,zh;q=0.9",
                "Referer": base + "/",
            },
            {
                "User-Agent": ManwaYuPlus.mobileUA,
                "Accept": "image/avif,image/webp,image/*,*/*;q=0.8",
                "Accept-Language": "zh-CN,zh;q=0.9",
                "Referer": referer,
            },
            {
                "User-Agent": ManwaYuPlus.desktopUA,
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

    async _probeImage(url, headers, timeoutMs) {
        let res
        let timer
        const startedAt = Date.now()
        try {
            res = await Promise.race([
                Network.get(url, {
                    ...headers,
                    "Range": `bytes=0-${ManwaYuPlus.probeBytes - 1}`,
                }),
                new Promise((_, reject) => {
                    timer = setTimeout(() => reject(new Error(
                        `下载校验量超时（${Math.round(timeoutMs / 1000)} 秒未下完 `
                        + `${Math.round(ManwaYuPlus.probeBytes / 1024)}KB）`)),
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
            if (estFullMs > ManwaYuPlus.probeMaxFullMs) {
                throw `下载太慢（${Math.round(received / 1024)}KB 用了 `
                    + `${(elapsed / 1000).toFixed(1)} 秒，整图预计 `
                    + `${Math.round(estFullMs / 1000)} 秒）`
            }
        } else if (!total && received > 0
            && received < ManwaYuPlus.probeBytes
            && received / elapsed < 16) {
            throw `下载太慢（吞吐约 ${Math.round(received / elapsed)}KB/s）`
        }
    }

    // 图床同时竞速谁先下完校验量谁胜；整组失败换
    // 下一套请求头组合再竞速，胜出图床+组合记住
    async pickImageHost(url, comicId, epId) {
        const m = /^https?:\/\/[^/]+(\/en_images\/.*)$/i
            .exec(String(url || ""))
        if (!m) return ""
        const remembered = this.rememberedImageHost()
        if (remembered && this._goodImageAt
            && Date.now() - this._goodImageAt < 10 * 60 * 1000) {
            return remembered
        }
        if (this._pickPromise) return this._pickPromise
        const path = m[1]
        const hosts = [...new Set(
            [remembered, ...ManwaYuPlus.imageHosts].filter(Boolean))]
        const combos = this.imageCombos(comicId, epId)
        this._pickPromise = (async () => {
            const errors = []
            for (const comboIndex of this.comboOrder()) {
                const pending = new Map()
                for (const host of hosts) {
                    const p = this._probeImage(
                        "https://" + host + path,
                        combos[comboIndex], 8000)
                        .then(() => ({ ok: true }),
                            (e) => ({ ok: false, error: String(e) }))
                    pending.set(host, p)
                }
                while (pending.size) {
                    const racers = [...pending.entries()].map(
                        ([host, p]) => p.then(
                            (r) => ({ host, ...r })))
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
            throw "漫蛙2Plus图片加载失败：已自动尝试 "
                + `${hosts.length} 个图床 × ${combos.length} 套请求头组合均不可用`
                + (errors.length
                    ? `（${errors.slice(0, 6).join("；")}）` : "")
                + "。多半是当前 VPN 出口拦截或拖慢了图床，"
                + "可换地区节点或关 VPN 后重试"
        })()
        try {
            return await this._pickPromise
        } finally {
            this._pickPromise = null
        }
    }

    /* ---------- 详情与章节 ---------- */

    async loadInfoFull(id) {
        const [detail, chaptersData] = await Promise.all([
            this.api(`/api/comic/${id}/`),
            this.api(`/api/comic/${id}/chapters`),
        ])
        if (!detail || !detail.id) {
            throw "漫蛙2Plus作品不存在（服务器没有返回该作品），"
                + "可能已下架或链接失效"
        }
        const info = this.parseComic(detail)
        const list = (Array.isArray(chaptersData
            && chaptersData.list) ? chaptersData.list : [])
            .filter((ch) => ch && ch.id)
            .slice()
            .sort((a, b) => (Number(a.sortId) || 0)
                - (Number(b.sortId) || 0))
        const chapters = new Map()
        for (const ch of list) {
            const key = String(ch.id)
            if (!chapters.has(key)) {
                chapters.set(key, this.trim(ch.title)
                    + (ch.isVip ? "（VIP）" : ""))
            }
        }
        if (!chapters.size) {
            throw "漫蛙2Plus详情没有返回章节，"
                + "可能已下架、版权清理或需登录后查看"
        }
        const tagGroups = {}
        if (info.subTitle) tagGroups["作者"] = [info.subTitle]
        if (info.tags.length) tagGroups["标签"] = info.tags
        tagGroups["状态"] = [
            detail.status === 1 ? "已完结" : "连载中"]
        const base = this.activeBase || ManwaYuPlus.directBases[0]
        return new ComicDetails({
            title: info.title,
            subTitle: info.subTitle,
            cover: info.cover,
            description: info.description,
            tags: tagGroups,
            updateTime: detail.editTime
                ? new Date(detail.editTime * 1000)
                    .toISOString().slice(0, 10) : "",
            chapters,
            thumbnails: info.cover ? [info.cover] : [],
            url: base + "/comic/" + id,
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
                            "漫蛙2Plus详情加载超时（60 秒）：多半是站点"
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
            const chapterId = this.trim(epId)
            if (!/^\d+$/.test(chapterId)) {
                throw "无法解析章节编号，请从详情页重新打开这一话"
            }
            const images = []
            let page = 1
            let totalPages = 1
            while (page <= totalPages && page <= 20) {
                const data = await this.api(
                    `/api/comic/image/${chapterId}`
                    + `?page=${page}&page_size=9999`)
                const list = Array.isArray(data && data.images)
                    ? data.images : []
                for (const img of list) {
                    if (img && img.url && img.width !== -1) {
                        images.push(img.url)
                    }
                }
                totalPages = (data && data.pagination
                    && data.pagination.total_pages) || 1
                page++
            }
            if (!images.length) {
                throw "这一话没有返回图片，可能是章节不存在、"
                    + "已下架，或该话需要 VIP/金币解锁"
                    + "（游客只能看免费章节，本源不绕过付费限制；"
                    + "已开通 VIP 的账号可在源设置登录后重试）"
            }
            await this.pickImageHost(images[0], comicId, epId)
            return {
                images: images.map((u) => this.rewriteImageHost(u)),
            }
        },

        onImageLoad: async (url, comicId, epId) => {
            return this.imageConfig(url, comicId, epId)
        },

        onThumbnailLoad: async (url) => {
            try {
                await this.pickImageHost(url, "", "")
            } catch (e) { /* 探测失败退回原地址 */ }
            return this.imageConfig(url, "", "")
        },

        onClickTag: (namespace, tag) => {
            const found = ManwaYuPlus.themeMap
                .find((e) => e[0] === tag)
            if (found && found[1]) {
                return {
                    action: "category",
                    keyword: tag,
                    param: "theme:" + found[1],
                }
            }
            return { action: "search", keyword: tag, param: null }
        },

        idMatch: "^https?://(?:www\\.)?(?:manwa|mwmw)[a-z]{2}\\.cc"
            + "/comic/\\d+(?:/\\d+)?/?$",

        link: {
            domains: [
                "manwari.cc", "manwaan.cc", "manwaye.cc",
                "manware.cc", "manwaqi.cc", "manwana.cc",
                "www.manwacx.cc", "manwamm.cc", "manwawz.cc",
                "manwarr.cc", "manwayy.cc", "manwahh.cc",
            ],
            linkToId: (url) => {
                const s = String(url || "")
                const m = /\/comic\/(\d+)(?:\/(\d+))?/.exec(s)
                if (!m) return null
                return m[2] ? `${m[1]}|${m[2]}` : m[1]
            },
        },
    }

    settings = {
        api_host: {
            title: "网站线路（默认自动竞速，失败自动切换，一般不用改）",
            type: "select",
            default: "https://manwari.cc",
            options: [
                { value: "https://manwari.cc", text: "线路一 manwari.cc（默认）" },
                { value: "https://manwaan.cc", text: "线路二 manwaan.cc" },
                { value: "https://manwaye.cc", text: "线路三 manwaye.cc" },
                { value: "https://manware.cc", text: "线路四 manware.cc" },
                { value: "https://manwaqi.cc", text: "线路五 manwaqi.cc" },
                { value: "https://manwana.cc", text: "线路六 manwana.cc" },
            ],
        },
        aes_key: {
            title: "图片解密 AES Key（站点轮换时改，默认已内置）",
            type: "input",
            default: ManwaYuPlus.defaultAesKey,
        },
        account: {
            title: "账号（游客可读免费章节，VIP 章节才需要）",
            type: "input",
            default: "",
        },
        password: {
            title: "密码（只发官方漫蛙 HTTPS 登录接口）",
            type: "input",
            default: "",
        },
        loginButton: {
            title: "登录漫蛙2Plus账号",
            type: "callback",
            buttonText: "登录",
            callback: async () => {
                await this.login()
                UI.showMessage("漫蛙2Plus登录成功")
            },
        },
        logoutButton: {
            title: "退出漫蛙2Plus登录",
            type: "callback",
            buttonText: "退出",
            callback: () => {
                this.logout()
                UI.showMessage("已退出漫蛙2Plus登录")
            },
        },
    }
}
