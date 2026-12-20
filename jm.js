/**
 * 禁漫天堂源（漫读自维护源库）
 *
 * 接口参考：Venera 官方源库 venera-configs 的 jm.js v1.4.0
 * （App API：域名列表远端刷新、token 头、响应 AES-ECB 解密、
 * promote/categories/filter/search/album/chapter 接口、图片
 * scramble 条带数算法）与 Mihon 禁漫天堂扩展
 * （keiyoushi/extensions-source 的 jinmantiantang：镜像自动
 * 更新、ScrambledImageInterceptor 解扰、GIF 不解扰）；本文件
 * 为重新实现的版本，未整段照抄。
 *
 * 与官方 Venera 源的主要差异：
 * - key 沿用官方源的 "jm"：从官方源换到本源时，书架里已有
 *   的书、阅读进度和源设置按 key 匹配，不会丢；代价是两个源
 *   不能同时装（后装的会作为更新替换先装的）。旧官方源的
 *   apiDomain 存值（"1"~"4" 线路序号）与 imageStream 设置
 *   仍被认。
 * - 漫读宿主 Convert 不支持 decryptAesEcb，官方源在漫读里
 *   解不开 API 响应；本源内纯 JS 实现 AES-ECB 解密
 *   （key 为 md5(secret) 的 hex 字符串，AES-256），不依赖
 *   宿主补 API。
 * - 域名：内置 4 条分流域名（官方 fallbackServers）下拉可选，
 *   默认线路1；启动后后台拉远端加密域名列表（官方同款
 *   newsvr txt）更新候选并缓存。请求失败/超时/403/429/5xx/
 *   解密失败时多域名错峰竞速自动切换，成功域名记住后续
 *   直接用，用户不用手动切（宿主源设置下拉真机问题不影响）。
 *   官方源 init() 异步刷新域名且无内置初始列表，漫读宿主
 *   不 await init，首请求会拿到 undefined 域名；本源首请求
 *   直接用内置域名，远端列表只做后台更新。
 * - 发现页：热门（对齐 Mihon popular，总排行）+ 最近更新 + promote 分区（过滤
 *   推荐类分区与 library/novels），不设推荐分区。
 * - 每週必看：官方用 optionLoader 动态给时间/类型选项，
 *   漫读宿主不读 optionLoader；本源固定取最新一期日漫。
 * - 游客优先：promote/分类/搜索/详情/章节游客可看；接口回
 *   「請先登入會員」时给中文说明，不实现账号登录/收藏/评论
 *   （漫读宿主暂未使用这些接口）。
 *
 * 图片解扰（重要）：正文图有条带乱序（scramble），条带数按
 * 官方算法由章节 id 与图片名 md5 算出（见 scrambleNum）。
 * 本源在 onImageLoad 里按 Venera 格式声明 modifyImage 解扰
 * 脚本（条带逆序拼接，GIF 与未乱序图片不改），并额外带
 * descrambleNum 字段方便宿主直接实现。漫读宿主目前只取
 * onImageLoad 的 headers、忽略 modifyImage（venera.ts
 * pages() 有 warn），所以宿主补齐图片改写前，乱序章节的
 * 正文图在漫读里仍是乱序的——这是宿主缺能力，不是源没
 * 声明。封面不乱序，不受影响。
 */
class JMComic extends ComicSource {
    name = "禁漫天堂"

    key = "jm"

    version = "1.0.0"

    minAppVersion = "1.6.0"

    // 源更新地址
    url = "https://cdn.jsdelivr.net/gh/aaa0820/manga-reader-sources@main/jm.js"

    description = "禁漫天堂（漫读自维护版）"

    // 成人源标记：宿主 NSFW 安全模式据此模糊或隐藏
    isAdult = true

    static jmVersion = "2.0.16"

    static jmPkgName = "com.example.app"

    // 内置分流域名：Mihon 禁漫扩展 fallback 在前（2026-12-20
    // 本机实测 cdnhjk/cdnutc.cc 可用），Venera 官方
    // fallbackServers 在后（同日实测已 404/拦截页，仅作兜底
    // 候选，竞速会自动跳过）。远端列表刷新后候选还会更新
    static fallbackServers = [
        "www.cdnhjk.net",
        "www.cdnutc.cc",
        "www.cdngwc.net",
        "www.cdngwc.club",
        "www.cdntwice.org",
        "www.cdnsha.org",
        "www.cdnaspa.cc",
        "www.cdnntr.cc",
    ]

    // 旧官方源 apiDomain 存值 "1"~"4" 对应的线路顺序
    static legacyServers = [
        "www.cdntwice.org",
        "www.cdnsha.org",
        "www.cdnaspa.cc",
        "www.cdnntr.cc",
    ]

    static defaultImageHost = "https://cdn-msp.jmapinodeudzn.net"

    // 远端域名列表（官方同款，AES 加密的 Server 列表）
    static domainListUrl =
        "https://rup4a04-c02.tos-cn-hongkong.bytepluses.com/newsvr-2025.txt"

    static ua = "Mozilla/5.0 (Linux; Android 10; K; wv) "
        + "AppleWebKit/537.36 (KHTML, like Gecko) "
        + "Version/4.0 Chrome/130.0.0.0 Mobile Safari/537.36"

    init() {
        this._infoCache = new Map()
        this._refreshStarted = false
    }

    /* ---------- AES-ECB 解密（纯 JS，宿主 Convert 不支持） ---------- */

    // 生成 S-box / 逆 S-box（GF(2^8) 求逆 + 仿射变换），
    // 避免手抄 512 项表抄错
    static _aesTables() {
        if (JMComic._sbox) return
        const gfMul = (a, b) => {
            let r = 0
            while (b) {
                if (b & 1) r ^= a
                a = (a << 1) ^ (a & 0x80 ? 0x11b : 0)
                a &= 0xff
                b >>= 1
            }
            return r
        }
        const gfPow = (a, e) => {
            let r = 1
            while (e) {
                if (e & 1) r = gfMul(r, a)
                a = gfMul(a, a)
                e >>= 1
            }
            return r
        }
        const rotl = (v, n) => ((v << n) | (v >> (8 - n))) & 0xff
        const sbox = new Uint8Array(256)
        const invSbox = new Uint8Array(256)
        for (let i = 0; i < 256; i++) {
            const inv = i === 0 ? 0 : gfPow(i, 254)
            const s = inv ^ rotl(inv, 1) ^ rotl(inv, 2)
                ^ rotl(inv, 3) ^ rotl(inv, 4) ^ 0x63
            sbox[i] = s & 0xff
            invSbox[sbox[i]] = i
        }
        JMComic._sbox = sbox
        JMComic._invSbox = invSbox
        JMComic._gfMul = gfMul
    }

    // AES-ECB 解密：keyBytes 16/24/32 字节，data 为整块密文。
    // 不去 PKCS7 padding（官方 convertData 靠截取 JSON 括号
    // 容忍尾部垃圾字节，本源同样处理）
    static aesEcbDecrypt(data, keyBytes) {
        JMComic._aesTables()
        const sbox = JMComic._sbox
        const invSbox = JMComic._invSbox
        const gfMul = JMComic._gfMul
        const Nk = keyBytes.length / 4
        const Nr = Nk + 6
        // 密钥扩展
        const w = []
        for (let i = 0; i < Nk; i++) {
            w.push([keyBytes[i * 4], keyBytes[i * 4 + 1],
                keyBytes[i * 4 + 2], keyBytes[i * 4 + 3]])
        }
        let rcon = 1
        for (let i = Nk; i < 4 * (Nr + 1); i++) {
            let temp = [...w[i - 1]]
            if (i % Nk === 0) {
                temp = [sbox[temp[1]] ^ rcon, sbox[temp[2]],
                    sbox[temp[3]], sbox[temp[0]]]
                rcon = gfMul(rcon, 2)
            } else if (Nk > 6 && i % Nk === 4) {
                temp = temp.map((b) => sbox[b])
            }
            w.push(temp.map((b, j) => b ^ w[i - Nk][j]))
        }
        const addRoundKey = (state, round) => {
            for (let c = 0; c < 4; c++) {
                for (let r = 0; r < 4; r++) {
                    state[c * 4 + r] ^= w[round * 4 + c][r]
                }
            }
        }
        const invShiftRows = (state) => {
            const t = [...state]
            for (let r = 0; r < 4; r++) {
                for (let c = 0; c < 4; c++) {
                    state[c * 4 + r] = t[((c - r + 4) % 4) * 4 + r]
                }
            }
        }
        const invMixColumns = (state) => {
            for (let c = 0; c < 4; c++) {
                const a = state.slice(c * 4, c * 4 + 4)
                state[c * 4] = gfMul(a[0], 14) ^ gfMul(a[1], 11)
                    ^ gfMul(a[2], 13) ^ gfMul(a[3], 9)
                state[c * 4 + 1] = gfMul(a[0], 9) ^ gfMul(a[1], 14)
                    ^ gfMul(a[2], 11) ^ gfMul(a[3], 13)
                state[c * 4 + 2] = gfMul(a[0], 13) ^ gfMul(a[1], 9)
                    ^ gfMul(a[2], 14) ^ gfMul(a[3], 11)
                state[c * 4 + 3] = gfMul(a[0], 11) ^ gfMul(a[1], 13)
                    ^ gfMul(a[2], 9) ^ gfMul(a[3], 14)
            }
        }
        const out = new Uint8Array(data.length)
        for (let offset = 0; offset + 16 <= data.length; offset += 16) {
            const state = [...data.slice(offset, offset + 16)]
            addRoundKey(state, Nr)
            for (let round = Nr - 1; round >= 1; round--) {
                invShiftRows(state)
                for (let i = 0; i < 16; i++) state[i] = invSbox[state[i]]
                addRoundKey(state, round)
                invMixColumns(state)
            }
            invShiftRows(state)
            for (let i = 0; i < 16; i++) state[i] = invSbox[state[i]]
            addRoundKey(state, 0)
            out.set(state, offset)
        }
        return out
    }

    // 官方 convertData：key = md5(secret) 的 hex 字符串（32 字节
    // => AES-256），data 为 base64 密文，解密后截取 JSON 部分
    convertData(input, secret) {
        const keyHex = Convert.hexEncode(
            Convert.md5(Convert.encodeUtf8(secret)))
        const key = new Uint8Array(Convert.encodeUtf8(keyHex))
        const data = new Uint8Array(Convert.decodeBase64(input))
        const decrypted = JMComic.aesEcbDecrypt(data, key)
        const res = Convert.decodeUtf8(decrypted.buffer)
        let start = 0
        while (start < res.length && res[start] !== "{"
            && res[start] !== "[") {
            start++
        }
        let end = res.length - 1
        while (end > start && res[end] !== "}" && res[end] !== "]") {
            end--
        }
        if (start >= res.length || end <= start) {
            throw new Error("响应解密失败")
        }
        return res.substring(start, end + 1)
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
        return host
    }

    // 用户选定的域名。旧官方源存值是线路序号 "1"~"4"，
    // 映射到内置分流列表；本源存值是域名本身
    get selectedHost() {
        const raw = this.loadSetting("apiDomain")
        if (typeof raw === "string" && /^[1-4]$/.test(raw.trim())) {
            return JMComic.legacyServers[parseInt(raw, 10) - 1]
        }
        return JMComic.normalizeHost(raw) || JMComic.fallbackServers[0]
    }

    // 远端域名列表缓存（后台刷新写入，跨启动保留）
    get remoteHosts() {
        try {
            const list = this.loadData("_remote_domains")
            if (Array.isArray(list)) {
                return list.map((h) => JMComic.normalizeHost(h))
                    .filter(Boolean)
            }
        } catch (e) { /* 读不到就只用内置域名 */ }
        return []
    }

    // 当前实际生效域名：自动切换成功后记住（绑定选定域名）
    get activeHost() {
        if (this._activeHost && this._activeFor === this.selectedHost) {
            return this._activeHost
        }
        try {
            const last = this.loadData("_last_good_domain")
            const lastFor = this.loadData("_last_good_domain_for")
            if (typeof last === "string" && last.includes(".")
                && lastFor === this.selectedHost) {
                return last
            }
        } catch (e) { /* 读不到就用选定域名 */ }
        return this.selectedHost
    }

    candidateHosts() {
        const list = [this.activeHost, this.selectedHost,
            ...this.remoteHosts, ...JMComic.fallbackServers]
        return [...new Set(list)]
    }

    rememberHost(host) {
        this._activeHost = host
        this._activeFor = this.selectedHost
        try {
            this.saveData("_last_good_domain", host)
            this.saveData("_last_good_domain_for", this.selectedHost)
        } catch (e) { /* 记不住不影响本次使用 */ }
    }

    get imageStream() {
        const v = parseInt(this.loadSetting("imageStream"), 10)
        return v >= 1 && v <= 4 ? v : 1
    }

    // 图片域名：/setting 刷新结果缓存（绑定图片分流设置），
    // 没有就用官方默认图床
    get imageHost() {
        if (this._imgHost && this._imgHostFor === this.imageStream) {
            return this._imgHost
        }
        try {
            const cached = this.loadData("_img_host")
            const cachedFor = this.loadData("_img_host_for")
            if (typeof cached === "string" && /^https?:\/\//.test(cached)
                && cachedFor === this.imageStream) {
                return cached.replace(/\/$/, "")
            }
        } catch (e) { /* 读不到就用默认图床 */ }
        return JMComic.defaultImageHost
    }

    getCoverUrl(id) {
        return `${this.imageHost}/media/albums/${id}_3x4.jpg`
    }

    getImageUrl(epId, imageName) {
        return `${this.imageHost}/media/photos/${epId}/${imageName}`
    }

    /* ---------- 请求头与 API 请求（多域名错峰竞速） ---------- */

    get baseHeaders() {
        return {
            "Accept": "*/*",
            "Accept-Language": "zh-CN,zh;q=0.9,en-US;q=0.8,en;q=0.7",
            "Origin": "https://localhost",
            "Referer": "https://localhost/",
            "X-Requested-With": JMComic.jmPkgName,
        }
    }

    apiHeaders(time) {
        const token = Convert.hexEncode(Convert.md5(
            Convert.encodeUtf8(`${time}18comicAPPContent`)))
        return {
            ...this.baseHeaders,
            "Authorization": "Bearer",
            "token": token,
            "tokenparam": `${time},${JMComic.jmVersion}`,
            "User-Agent": JMComic.ua,
        }
    }

    get imgHeaders() {
        return {
            "Accept": "image/avif,image/webp,image/apng,image/svg+xml,"
                + "image/*,*/*;q=0.8",
            "Accept-Language": "zh-CN,zh;q=0.9,en-US;q=0.8,en;q=0.7",
            "Referer": "https://localhost/",
            "User-Agent": JMComic.ua,
            "X-Requested-With": JMComic.jmPkgName,
        }
    }

    // 单个域名尝试：成功返回解密后的 JSON 对象，失败抛
    // {message, fatal}。fatal=true 表示换域名也没用
    // （需登录/内容不存在），直接抛；其余换域名
    async _attempt(path, host, timeoutMs, validate) {
        const time = Math.floor(Date.now() / 1000)
        let res
        let timer
        try {
            res = await Promise.race([
                Network.get("https://" + host + path, this.apiHeaders(time)),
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
        if (res.status === 401) {
            let message = ""
            try { message = JSON.parse(body).errorMsg || "" } catch (e) { /* 非 JSON */ }
            if (message.includes("登入") || message.includes("登录")) {
                throw {
                    message: "该内容需要登录禁漫天堂会员，游客无法访问"
                        + "（本源暂不支持登录）",
                    fatal: true,
                }
            }
            throw { message: `域名 ${host} 返回 401${message ? "：" + message : ""}`, fatal: false }
        }
        if (res.status === 404) {
            // 失效域名对 API 路径也回 404，不能当内容不存在
            // 直接放弃，必须继续换域名；全部域名都 404 时
            // getApi 再报内容不存在
            throw {
                message: `域名 ${host} 返回 404`,
                fatal: false,
                status: 404,
            }
        }
        if (res.status !== 200) {
            throw {
                message: `域名 ${host} 返回 HTTP ${res.status}`
                    + (res.status === 403 || res.status === 429
                        ? "（多为拦截或当前网络地区限制）" : ""),
                fatal: false,
            }
        }
        let json
        try {
            json = JSON.parse(body)
        } catch (e) {
            throw { message: `域名 ${host} 返回了非 JSON 内容（可能是拦截页）`, fatal: false }
        }
        if (typeof json.data !== "string" || !json.data) {
            const message = json.errorMsg || json.msg || ""
            if (String(message).includes("登入")
                || String(message).includes("登录")) {
                throw {
                    message: "该内容需要登录禁漫天堂会员，游客无法访问"
                        + "（本源暂不支持登录）",
                    fatal: true,
                }
            }
            throw { message: `域名 ${host} 返回了空数据`, fatal: false }
        }
        let parsed
        try {
            parsed = JSON.parse(
                this.convertData(json.data, `${time}185Hcomic3PAPP7R`))
        } catch (e) {
            throw { message: `域名 ${host} 响应解密失败`, fatal: false }
        }
        if (validate) {
            const err = validate(parsed)
            if (err) throw { message: err, fatal: false }
        }
        return parsed
    }

    // 取 API 数据：多域名错峰竞速（首选立即发，staggerMs 没
    // 回来发下一个，先拿到有效数据者胜），成功域名记住
    async getApi(path, options) {
        const opts = options || {}
        const timeoutMs = opts.timeoutMs || 12000
        const staggerMs = opts.staggerMs != null ? opts.staggerMs : 2500
        const totalMs = opts.totalMs || 25000
        this._startBackgroundRefresh()
        const hosts = this.candidateHosts()
        const deadline = Date.now() + totalMs
        let lastError = null
        let fatalError = null
        const errors = []

        const attempt = async (host) => {
            const remain = deadline - Date.now()
            if (remain <= 0) throw { message: "请求超时", fatal: false }
            const data = await this._attempt(
                path, host, Math.min(timeoutMs, remain), opts.validate)
            this.rememberHost(host)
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
            if (r.ok) return r.data
            if (r.error && r.error.fatal) { fatalError = r.error; break }
            lastError = r.error
            errors.push(r.error)
            if (!pending.size) startNext()
        }
        if (fatalError) throw fatalError.message
        if (errors.length && started >= hosts.length
            && errors.every((e) => e && e.status === 404)) {
            throw "内容不存在或已下架（全部域名均返回 404）"
        }
        const tried = Math.max(started, 1)
        const detail = lastError && lastError.message
            ? `（${lastError.message}）` : ""
        throw `禁漫天堂加载失败${detail}：已自动尝试 ${tried} 个域名仍失败，`
            + "可能是当前网络地区被限制或站点临时故障，"
            + "可关 VPN/换地区节点后重试"
    }

    // 后台刷新远端域名列表与图片域名（不阻塞首请求，失败静默；
    // 域名列表 6 小时内不重复拉）
    _startBackgroundRefresh() {
        if (this._refreshStarted) return
        this._refreshStarted = true
        if (this.loadSetting("refreshDomainsOnStart") === false) return
        let lastAt = 0
        try { lastAt = Number(this.loadData("_remote_domains_at")) || 0 } catch (e) { /* 忽略 */ }
        if (Date.now() - lastAt > 6 * 60 * 60 * 1000) {
            this.refreshApiDomains().catch(() => {})
        }
        this.refreshImgHost().catch(() => {})
    }

    async refreshApiDomains() {
        const res = await Network.get(
            JMComic.domainListUrl, this.baseHeaders)
        if (res.status !== 200 || typeof res.body !== "string") return
        const json = JSON.parse(
            this.convertData(res.body, "diosfjckwpqpdfjkvnqQjsik"))
        const rawServers = [
            ...(Array.isArray(json.Server) ? json.Server : []),
            ...(Array.isArray(json.jm3_Server)
                ? json.jm3_Server.map((e) => Array.isArray(e) ? e[0] : e)
                : []),
        ]
        const servers = [...new Set(rawServers
            .map((h) => JMComic.normalizeHost(h)).filter(Boolean))]
            .slice(0, 8)
        if (!servers.length) return
        try {
            this.saveData("_remote_domains", servers)
            this.saveData("_remote_domains_at", Date.now())
        } catch (e) { /* 记不住不影响使用 */ }
    }

    async refreshImgHost() {
        const stream = this.imageStream
        const setting = await this.getApi(
            `/setting?app_img_shunt=${stream}&express=`,
            { timeoutMs: 8000, totalMs: 12000 })
        const imgHost = setting && setting.img_host
        if (typeof imgHost === "string" && /^https?:\/\//.test(imgHost)) {
            this._imgHost = imgHost.replace(/\/$/, "")
            this._imgHostFor = stream
            try {
                this.saveData("_img_host", this._imgHost)
                this.saveData("_img_host_for", stream)
            } catch (e) { /* 记不住不影响使用 */ }
        }
    }

    /* ---------- 列表解析 ---------- */

    parseComic(comic) {
        if (!comic || comic.id == null) return null
        const id = String(comic.id)
        const tags = []
        if (comic.category && comic.category.title) {
            tags.push(comic.category.title)
        }
        if (comic.category_sub && comic.category_sub.title) {
            tags.push(comic.category_sub.title)
        }
        const author = Array.isArray(comic.author)
            ? comic.author.join(" / ") : (comic.author || "")
        return new Comic({
            id,
            title: comic.name || "",
            subTitle: author,
            cover: this.getCoverUrl(id),
            tags,
            description: comic.description || "",
        })
    }

    // 类别屏蔽（对齐 Mihon「屏蔽词列表」）：空格分隔、// 后
    // 为注释、忽略大小写，按 category/category_sub 标题全等
    // 匹配整本剔除；标题与标签不在过滤范围
    get blockedGenres() {
        const raw = this.loadSetting("blockGenres")
        if (typeof raw !== "string" || !raw.trim()) return []
        return raw.split("//")[0].split(/\s+/)
            .map((w) => w.trim().toLowerCase()).filter(Boolean)
    }

    filterBlockedRaw(list) {
        const blocked = this.blockedGenres
        if (!blocked.length) return list
        return list.filter((comic) => {
            const genres = [
                comic && comic.category && comic.category.title,
                comic && comic.category_sub && comic.category_sub.title,
            ].filter(Boolean).map((t) => String(t).toLowerCase())
            return !genres.some((g) => blocked.includes(g))
        })
    }

    parseListData(data) {
        const content = this.filterBlockedRaw(
            Array.isArray(data && data.content) ? data.content : [])
        const comics = content.map((e) => this.parseComic(e))
            .filter(Boolean)
        const total = Number(data && data.total)
        const maxPage = Number.isFinite(total) && total > 0
            ? Math.max(1, Math.ceil(total / 80))
            : 1
        return { comics, maxPage }
    }

    async loadFilterList(order, category, page) {
        const p = Math.max(1, page || 1)
        const data = await this.getApi(
            `/categories/filter?o=${order}`
            + `&c=${encodeURIComponent(category)}&page=${p}`,
            {
                validate: (d) => Array.isArray(d && d.content)
                    ? "" : "列表数据为空",
            })
        return this.parseListData(data)
    }

    /* ---------- 发现页 ---------- */

    explore = [
        {
            title: "禁漫天堂",
            type: "singlePageWithMultiPart",
            load: async () => {
                const out = {}
                // 热门（日排行）与最近更新固定在前
                try {
                    const hot = await this.loadFilterList("mv", "0", 1)
                    if (hot.comics.length) {
                        out["热门"] = hot.comics.slice(0, 12)
                    }
                } catch (e) { /* 热门失败不拖垮发现页 */ }
                try {
                    const latest = await this.loadFilterList("mr", "0", 1)
                    if (latest.comics.length) {
                        out["最近更新"] = latest.comics.slice(0, 12)
                    }
                } catch (e) { /* 最近更新失败不拖垮发现页 */ }
                // promote 分区：过滤推荐类与 library/novels
                try {
                    const sections = await this.getApi("/promote?page=0", {
                        validate: (d) => Array.isArray(d)
                            ? "" : "发现页数据为空",
                    })
                    for (const section of sections) {
                        const title = String(section.title || "").trim()
                        if (!title || out[title]) continue
                        if (["library", "novels"].includes(section.type)) {
                            continue
                        }
                        if (/推薦|推荐/.test(title)) continue
                        const comics = this.filterBlockedRaw(
                            Array.isArray(section.content)
                                ? section.content : [])
                            .map((e) => this.parseComic(e)).filter(Boolean)
                            .slice(0, 12)
                        if (comics.length) out[title] = comics
                    }
                } catch (e) { /* promote 失败时保留热门/最近更新 */ }
                if (!Object.keys(out).length) {
                    throw "禁漫天堂发现页没有返回任何内容，"
                        + "可能是站点改版或当前网络地区被限制"
                }
                return out
            },
        },
    ]

    /* ---------- 分类与排行 ---------- */

    category = {
        title: "禁漫天堂",
        enableRankingPage: true,
        parts: [
            {
                name: "常用",
                type: "fixed",
                categories: ["热门", "最近更新", "每週必看"],
                categoryParams: ["popular", "latest", "weekly"],
                itemType: "category",
            },
            {
                name: "成人A漫",
                type: "fixed",
                categories: ["最新A漫", "同人", "單本", "短篇", "其他類",
                    "韓漫", "美漫", "Cosplay", "3D"],
                categoryParams: ["0", "doujin", "single", "short",
                    "another", "hanman", "meiman", "another_cosplay", "3D"],
                itemType: "category",
            },
            {
                name: "主題A漫",
                type: "fixed",
                categories: ["無修正", "劇情向", "青年漫", "校服", "純愛",
                    "人妻", "教師", "百合", "Yaoi", "性轉", "NTR", "女裝",
                    "癡女", "全彩", "女性向", "完結", "禁漫漢化組"],
                itemType: "search",
            },
            {
                name: "角色扮演",
                type: "fixed",
                categories: ["御姐", "熟女", "巨乳", "貧乳", "女性支配",
                    "女僕", "護士", "泳裝", "眼鏡", "連褲襪", "其他制服",
                    "兔女郎"],
                itemType: "search",
            },
            {
                name: "特殊PLAY",
                type: "fixed",
                categories: ["群交", "足交", "束縛", "肛交", "阿黑顏",
                    "藥物", "扶他", "調教", "野外露出", "催眠", "自慰",
                    "觸手", "獸交", "亞人", "怪物女孩", "皮物", "ryona",
                    "騎大車", "CG", "重口", "獵奇", "非H", "血腥暴力"],
                itemType: "search",
            },
        ],
    }

    categoryComics = {
        load: async (category, param, options, page) => {
            const p = Math.max(1, page || 1)
            if (param === "popular" || category === "热门") {
                // 热门对齐 Mihon popular：o=mv（mv_t 日排行只有十几本）
                return this.loadFilterList("mv", "0", p)
            }
            if (param === "latest" || category === "最近更新") {
                return this.loadFilterList("mr", "0", p)
            }
            if (param === "weekly" || category === "每週必看") {
                // 宿主不读 optionLoader，固定最新一期日漫
                const week = await this.getApi("/week", {
                    validate: (d) => Array.isArray(d && d.categories)
                        && d.categories.length ? "" : "每週必看数据为空",
                })
                const first = week.categories[0]
                const data = await this.getApi(
                    `/week/filter?id=${encodeURIComponent(first.id)}`
                    + "&type=manga&page=0",
                    {
                        validate: (d) => Array.isArray(d && d.list)
                            ? "" : "每週必看数据为空",
                    })
                return {
                    comics: this.filterBlockedRaw(data.list)
                        .map((e) => this.parseComic(e))
                        .filter(Boolean),
                    maxPage: 1,
                }
            }
            const orders = ["mr", "mv", "mv_m", "mv_w", "mv_t", "mp", "tf"]
            const order = options && orders.includes(options[0])
                ? options[0] : "mr"
            return this.loadFilterList(order, param ?? category, p)
        },
        optionList: [
            {
                type: "select",
                label: "排序",
                // 热门/最近更新/每週必看不吃排序选项
                notShowWhen: ["热门", "最近更新", "每週必看"],
                options: [
                    "*mr-最新",
                    "mv-總排行",
                    "mv_m-月排行",
                    "mv_w-周排行",
                    "mv_t-日排行",
                    "mp-最多圖片",
                    "tf-最多喜歡",
                ],
            },
        ],
        ranking: {
            options: [
                "mv-總排行",
                "mv_m-月排行",
                "mv_w-周排行",
                "mv_t-日排行",
            ],
            load: async (option, page) => {
                const orders = ["mv", "mv_m", "mv_w", "mv_t"]
                const order = orders.includes(option) ? option : "mv"
                return this.loadFilterList(
                    order, "0", Math.max(1, page || 1))
            },
        },
    }

    /* ---------- 搜索 ---------- */

    search = {
        load: async (keyword, options, page) => {
            const kw = String(keyword || "").trim()
            if (!kw) throw "请输入搜索关键词"
            const orders = ["mr", "mv", "mv_m", "mv_w", "mv_t", "mp", "tf"]
            const order = options && orders.includes(options[0])
                ? options[0] : "mr"
            const p = Math.max(1, page || 1)
            const query = encodeURIComponent(kw).replace(/%20/g, "+")
            let path = `/search?search_query=${query}&o=${order}`
            if (p > 1) path += `&page=${p}`
            const data = await this.getApi(path, {
                validate: (d) => Array.isArray(d && d.content)
                    ? "" : "搜索数据为空",
            })
            return this.parseListData(data)
        },
        optionList: [
            {
                type: "select",
                label: "排序",
                options: [
                    "*mr-最新",
                    "mv-總排行",
                    "mv_m-月排行",
                    "mv_w-周排行",
                    "mv_t-日排行",
                    "mp-最多圖片",
                    "tf-最多喜歡",
                ],
            },
        ],
    }

    /* ---------- 图片解扰 ---------- */

    // 条带数（官方算法）：章节 id < 220980 未乱序；
    // < 268850 固定 10 条；其后按 md5(epId+图片名) 末位
    // 字符码取模算 2~20 的偶数条。GIF 不乱序
    scrambleNum(url, epId) {
        const id = Number(epId)
        if (!Number.isFinite(id) || id < 220980) return 0
        if (String(url).toLowerCase().endsWith(".gif")) return 0
        if (id < 268850) return 10
        const fileName = String(url).split("/").pop() || ""
        const pictureName = fileName.replace(/\.[^.]+$/, "")
        const hashStr = Convert.hexEncode(Convert.md5(
            Convert.encodeUtf8(id.toString() + pictureName)))
        const charCode = hashStr.charCodeAt(hashStr.length - 1)
        const remainder = id >= 421926 ? charCode % 8 : charCode % 10
        return remainder * 2 + 2
    }

    // Venera modifyImage 脚本：把图片按 num 条横条切分后
    // 逆序拼接（最后一块含余数高度），与官方源一致
    static modifyImageScript(num) {
        return `
            let modifyImage = (image) => {
                const num = ${num}
                let blockSize = Math.floor(image.height / num)
                let remainder = image.height % num
                let blocks = []
                for (let i = 0; i < num; i++) {
                    let start = i * blockSize
                    let end = start + blockSize
                        + (i !== num - 1 ? 0 : remainder)
                    blocks.push({ start: start, end: end })
                }
                let res = Image.empty(image.width, image.height)
                let y = 0
                for (let i = blocks.length - 1; i >= 0; i--) {
                    let block = blocks[i]
                    let currentHeight = block.end - block.start
                    res.fillImageRangeAt(0, y, image, 0, block.start,
                        image.width, currentHeight)
                    y += currentHeight
                }
                return res
            }
        `
    }

    /* ---------- 详情与章节 ---------- */

    comic = {
        loadInfo: async (id) => {
            const albumId = String(id || "").replace(/^jm/i, "").trim()
            if (!this._infoCache) this._infoCache = new Map()
            let entry = this._infoCache.get(albumId)
            if (!entry || Date.now() - entry.at > 5 * 60 * 1000) {
                const promise = this.loadInfoUncached(albumId)
                entry = { at: Date.now(), promise }
                this._infoCache.set(albumId, entry)
                if (this._infoCache.size > 20) {
                    this._infoCache.delete(
                        this._infoCache.keys().next().value)
                }
                promise.catch(() => {
                    if (this._infoCache.get(albumId) === entry) {
                        this._infoCache.delete(albumId)
                    }
                })
            }
            let timer
            try {
                return await Promise.race([
                    entry.promise,
                    new Promise((_, reject) => {
                        timer = setTimeout(() => reject(
                            "禁漫天堂详情加载超时（60 秒）：多半是域名"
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
            const chapterId = String(epId || comicId || "")
                .replace(/^jm/i, "").trim()
            if (!chapterId) throw "缺少章节编号，无法加载阅读页"
            const data = await this.getApi(
                `/chapter?id=${encodeURIComponent(chapterId)}`,
                {
                    validate: (d) => Array.isArray(d && d.images)
                        && d.images.length
                        ? "" : "阅读页没有返回图片，可能是需要登录、已下架或站点改版",
                })
            const images = data.images
                .map((name) => this.getImageUrl(chapterId, name))
            if (!images.length) {
                throw "这一话没有返回图片，可能是需要登录、已下架或站点改版"
            }
            return { images }
        },

        // 正文图：防盗链头 + modifyImage 解扰声明。
        // 注意漫读宿主目前忽略 modifyImage（只取 headers），
        // 乱序章节需宿主补图片改写后才能正确显示；
        // descrambleNum 供宿主直接实现条带逆序
        onImageLoad: (url, comicId, epId) => {
            const num = this.scrambleNum(url, epId)
            const config = { url, headers: this.imgHeaders }
            if (num > 1) {
                config.modifyImage = JMComic.modifyImageScript(num)
                config.descrambleNum = num
            }
            return config
        },

        // 封面不乱序，只带防盗链头
        onThumbnailLoad: (url) => ({
            url,
            headers: this.imgHeaders,
        }),

        onClickTag: (namespace, tag) => {
            return { action: "search", keyword: tag, param: null }
        },

        idMatch: "^(\\d+|jm\\d+)$",
    }

    async loadInfoUncached(albumId) {
        if (!/^\d+$/.test(albumId)) {
            throw `禁漫天堂详情编号无效：${albumId}`
        }
        const data = await this.getApi(
            `/album?id=${encodeURIComponent(albumId)}`,
            {
                validate: (d) => d && d.name
                    ? "" : "详情数据为空，可能是需要登录或已下架",
            })
        const author = Array.isArray(data.author) ? data.author : []
        const works = Array.isArray(data.works) ? data.works : []
        const actors = Array.isArray(data.actors) ? data.actors : []
        const chapters = new Map()
        const series = (Array.isArray(data.series) ? data.series : [])
            .slice()
            .sort((a, b) => Number(a.sort) - Number(b.sort))
        for (const e of series) {
            let title = String(e.name || "").trim()
            if (!title) title = `第${e.sort}話`
            chapters.set(String(e.id), title)
        }
        if (!chapters.size) chapters.set(albumId, "第1話")
        const related = (Array.isArray(data.related_list)
            ? data.related_list : [])
            .map((e) => this.parseComic(e)).filter(Boolean)
        let updateTime
        const addtime = Number(data.addtime)
        if (Number.isFinite(addtime) && addtime > 0) {
            const date = new Date(addtime * 1000)
            updateTime = `${date.getFullYear()}-`
                + `${String(date.getMonth() + 1).padStart(2, "0")}-`
                + `${String(date.getDate()).padStart(2, "0")}`
        }
        const tags = new Map()
        if (author.length) tags.set("作者", author)
        if (Array.isArray(data.tags) && data.tags.length) {
            tags.set("標籤", data.tags)
        }
        if (works.length) tags.set("作品", works)
        if (actors.length) tags.set("角色", actors)
        if (data.total_views) tags.set("瀏覽量", [String(data.total_views)])
        if (updateTime) tags.set("更新", [updateTime])
        return new ComicDetails({
            id: albumId,
            title: data.name,
            subtitle: author.join(" / "),
            cover: this.getCoverUrl(albumId),
            description: data.description || "",
            chapters,
            tags,
            recommend: related,
            updateTime,
        })
    }

    /* ---------- 设置 ---------- */

    settings = {
        apiDomain: {
            title: "API 域名（分流）",
            type: "select",
            options: JMComic.fallbackServers.map((host, i) => ({
                value: host,
                text: `線路${i + 1} ${host}`,
            })),
            default: JMComic.fallbackServers[0],
        },
        imageStream: {
            title: "图片分流",
            type: "select",
            options: [1, 2, 3, 4].map((n) => ({
                value: String(n),
                text: `分流${n}`,
            })),
            default: "1",
        },
        blockGenres: {
            title: "屏蔽词列表（按类别，空格分隔）",
            type: "input",
            default: "",
        },
        refreshDomainsOnStart: {
            title: "启动时刷新域名列表",
            type: "switch",
            default: true,
        },
        refreshDomains: {
            title: "刷新域名列表",
            type: "callback",
            buttonText: "刷新",
            callback: async () => {
                await this.refreshApiDomains()
                await this.refreshImgHost()
            },
        },
    }
}
