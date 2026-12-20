/**
 * 栗子漫画源（漫读自维护源库）
 *
 * 接口参考：公开 Venera 栗子漫画源（原作者 Walter498，
 * handahao666-boop/venera_comic_source 收录的 lizimh.js
 * v1.2.4）核对的 App API 协议：签名路径（lzsign/t）、
 * configv2/home/data/rank/list/category/list/search/full/
 * v2/detail/chapter/v3 端点、官方 TXT 域名恢复、图片
 * generator 线路规则；本文件为重新实现的版本，未整段照抄，
 * 不含上游的评论聚合等附加功能。官网 sh.lizimh.com 只有
 * App 下载，内容走 App API。
 *
 * 与上游源的主要差异：
 * - key 沿用上游的 "lizimh"：换源时书架、阅读进度（章节
 *   key 同为章节序號）和源设置（imageLine/maxPages/
 *   authToken 同名）按 key 匹配保留；不能与上游版同时装。
 * - 发现页：热门排行 + 最近更新 + 首页实际分区（热播日漫/
 *   精选国漫/精选韩漫），不设推荐分区；分类含热门/最近
 *   更新、地区（国漫/日漫/韩漫/美漫，不含「精选推荐」）、
 *   题材标签。状态筛选接口实测不生效（isend 参数被忽略），
 *   不做假入口。
 * - API 入口默认 https://mh.lizimh.net（官方 TXT 当前下发
 *   值）；失败/超时/403/429/5xx 时多入口错峰竞速，并走
 *   官方 TXT（adnet.lizimh.com / adnet.lizi.lat，DoH 查询
 *   + AES-ECB 解密，宿主 Convert 不支持故源内纯 JS 解）
 *   恢复新入口，校验 configv2 通过才用并记住。宿主源设置
 *   下拉真机曾点了没反应，所以默认必须能用、自动恢复可靠。
 * - 图片线路按 configv2 的 img_generator 规则：无 $jp$
 *   前缀走普通图床（内置 media.imgo.buzz），$jp$ 前缀走
 *   新版图床（内置 t2.yuhao.asia）；后台刷新配置更新图床
 *   并缓存，首请求用内置值不等 init。封面/正文图带
 *   iPhone UA 与 Referer。宿主不支持 onLoadFailed 换线，
 *   所以阅读探测时就选定可用图床（普通图床挂了自动换
 *   fmimg.lizimh.net/jp 备用线重探）。
 * - 阅读：旧格式章节（封面为数字文件名）游客可读，按目录
 *   序号探测页数（Range 请求判存在，避开占位图）；新版
 *   章节（$jp$ 哈希文件名）无法从封面推整章清单，官方
 *   chapter/v3 清单游客返回 401，需要登录才读得到。
 * - 登录（v1.0.1）：源设置填栗子官方邮箱+密码点「登录」，
 *   走官方 POST /app/api/user/login（JSON email/pwd，
 *   签名路径同其他接口）换 token 存本机 saveData，
 *   chapter/v3 自动带；token 过期/401 且存了账号密码时
 *   自动重登一次。登录不等于解锁：官方账号另有每日广告
 *   任务解锁（前2次各30分钟、第3次当天全天），未解锁时
 *   chapter/v3 仍拒绝（实测无/假 token 一律 401，真机
 *   已登录未解锁回 HTTP 400 业务拒绝；上游源亦注明仍受
 *   服务器账号权限限制）；400 带服务器 msg 直接报业务
 *   拒绝，不换入口、不走 TXT 恢复、不误导关 VPN。本源
 *   不伪造广告完成，只给准确中文提示。密码只存本机源设置、只发给 HTTPS API
 *   入口（上游源用的 HTTP 登录入口不用，避免明文传密码；
 *   HTTPS 入口实测错误账号返回 code 400「用户不存在」）。
 *   手填 authToken 保留兜底（jwt:/Bearer 前缀兼容）。
 *
 * 未实现：收藏同步、评论（漫读宿主暂未使用这些接口）。
 */
class Lizimh extends ComicSource {
    name = "栗子漫画"

    key = "lizimh"

    version = "1.0.2"

    minAppVersion = "1.6.0"

    // 源更新地址
    url = "https://cdn.jsdelivr.net/gh/aaa0820/manga-reader-sources@main/lizimh.js"

    description = "栗子漫画（漫读自维护版）"

    // 内置 API 入口（官方 TXT 当前下发值，实测可用）
    static defaultApi = "https://mh.lizimh.net"

    // App 协议常量（公开源同款，不是用户登录凭证）
    static signPrefix = "q2sIObYXCp2uBZgCNBlY93J3z67hK0wS"
    static txtKey = "f8d992c74b29491d8a3e3fd5f07389d8"
    static txtNames = ["adnet.lizimh.com", "adnet.lizi.lat"]
    static dohProviders = [
        "https://dns.google/resolve",
        "https://dns.alidns.com/resolve",
    ]

    // 内置图片线路（configv2 img_generator 当前规则的实测值；
    // 后台刷新配置后以服务端下发为准）
    static defaultPlainHost = "https://media.imgo.buzz"
    static defaultJpHost = "https://t2.yuhao.asia"
    static defaultCfHost = "https://pic.lizimh.net"
    // 普通图备用线：普通图与 $jp$ 图都能取（忽略 Range 回整图）
    static fallbackImgHost = "https://fmimg.lizimh.net/jp"

    static imageUserAgent = "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 "
        + "like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) "
        + "Mobile/15E148"

    // 题材/地区内置清单（configv2 拉到后以后台刷新值为准）
    static fallbackTags = ["热血", "格斗", "武侠", "魔幻", "魔法", "冒险",
        "爱情", "搞笑", "校园", "科幻", "后宫", "励志", "职场", "美食",
        "社会", "黑道", "战争", "历史", "悬疑", "竞技", "体育", "恐怖",
        "推理", "生活", "伪娘", "治愈", "神鬼", "四格", "百合", "耽美",
        "舞蹈", "侦探", "宅男", "音乐", "萌系", "古风", "恋爱", "都市",
        "穿越", "游戏", "其他", "日常", "腹黑", "仙侠", "修仙", "纯爱",
        "唯美", "青春", "彩虹", "权谋", "宅斗", "装逼", "浪漫", "偶像",
        "大女主", "复仇", "虐心", "灵异", "逆袭", "妖怪", "架空", "动作",
        "宫斗", "脑洞", "战斗", "怪物", "系统", "智斗", "机甲", "高甜",
        "异能", "末日", "奇幻", "正能量", "宫廷", "亲情", "剧情", "轻小说",
        "暗黑", "长条", "玄幻", "霸总", "其它", "节操", "欧风", "女神",
        "转生", "异形", "反套路", "重生", "性转"]
    static fallbackClasses = [["国漫", 1], ["日漫", 2], ["韩漫", 3], ["美漫", 4]]

    init() {
        this._infoCache = new Map()
        this._epMap = {}
        this._coverById = {}
        this._officialCache = {}
        this._probeCache = null
        // 读上次记住的 API 入口与图片线路（同步，首请求就能用）
        try {
            const savedApi = this.loadData("_api_base")
            if (Lizimh.isValidApiBase(savedApi)) this._apiBase = savedApi
            const hosts = JSON.parse(this.loadData("_img_hosts") || "null")
            if (hosts && typeof hosts === "object") this._imgHosts = hosts
        } catch (e) { /* 读不到就用内置值 */ }
        // 后台刷新 configv2（图片线路/题材/地区），不阻塞首请求
        this._refreshConfig()
    }

    /* ---------- 签名与请求头 ---------- */

    static signedPath(target) {
        const parts = String(target).split("?")
        const path = parts[0]
        const query = (parts.slice(1).join("?") || "").split("&")
            .filter((entry) => {
                if (!entry) return false
                const k = entry.split("=")[0]
                return k !== "lzsign" && k !== "t"
            })
        const addDefault = (k, v) => {
            if (!query.some((e) => e.split("=")[0] === k)) {
                query.push(k + "=" + encodeURIComponent(v))
            }
        }
        if (path === "/app/api/home/data" || path === "/app/api/configv2") {
            addDefault("packname", "com.jy.zyds")
            addDefault("appsign256", "")
        }
        if (path === "/app/api/configv2") addDefault("platform", "ios")
        const t = String(Math.floor(Date.now() / 1000))
        const signature = Convert.hexEncode(Convert.md5(
            Convert.encodeUtf8(Lizimh.signPrefix + path + t))).toLowerCase()
        query.push("lzsign=" + signature, "t=" + t)
        return path + "?" + query.join("&")
    }

    static apiHeaders(extra) {
        return Object.assign({
            "Accept": "application/json",
            "User-Agent": "Dart/3.5 (dart:io)",
        }, extra || {})
    }

    /* ---------- AES-ECB 解密（纯 JS，宿主 Convert 不支持） ---------- */

    static _aesTables() {
        if (Lizimh._sbox) return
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
        Lizimh._sbox = sbox
        Lizimh._invSbox = invSbox
        Lizimh._gfMul = gfMul
    }

    // AES-ECB 解密：keyBytes 16/24/32 字节，data 为整块密文，
    // 不去 PKCS7 padding（调用方自行校验）
    static aesEcbDecrypt(data, keyBytes) {
        Lizimh._aesTables()
        const sbox = Lizimh._sbox
        const invSbox = Lizimh._invSbox
        const gfMul = Lizimh._gfMul
        const Nk = keyBytes.length / 4
        const Nr = Nk + 6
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

    /* ---------- API 入口：候选、竞速、TXT 恢复 ---------- */

    // 只接受公开 HTTPS 主机名（无路径/IP/本地地址），
    // TXT 恢复与记住的入口都过这道校验
    static isValidApiBase(value) {
        return typeof value === "string"
            && /^https:\/\/(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+[a-z]{2,63}$/i
                .test(value)
    }

    get selectedApi() {
        const picked = this.loadSetting("apiBase")
        return Lizimh.isValidApiBase(picked) ? picked : null
    }

    // 本次请求候选：记住的成功入口、用户选定、内置默认
    candidateApis() {
        const list = [this._apiBase, this.selectedApi, Lizimh.defaultApi]
            .filter((v) => Lizimh.isValidApiBase(v))
        return [...new Set(list)]
    }

    rememberApi(base) {
        this._apiBase = base
        try { this.saveData("_api_base", base) } catch (e) { /* 记不住不影响本次 */ }
    }

    // 带超时的单请求；超时只放弃等待（宿主无取消）
    static async request(url, headers, timeoutMs) {
        let timer
        try {
            return await Promise.race([
                Network.get(url, headers),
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

    // 单入口尝试：成功返回 data；业务拒绝（code 非 201、
    // 401）抛 fatal，换入口也没用；其余失败换入口竞速
    async _attemptApi(base, path, extraHeaders, timeoutMs) {
        let res
        try {
            res = await Lizimh.request(
                base + Lizimh.signedPath(path),
                Lizimh.apiHeaders(extraHeaders), timeoutMs)
        } catch (e) {
            const msg = e instanceof Error ? e.message : String(e)
            throw { message: `连接 ${base} 失败：${msg}`, fatal: false }
        }
        if (!res || typeof res.status !== "number") {
            throw { message: `入口 ${base} 返回了无效响应`, fatal: false }
        }
        if (res.status === 401) {
            let serverMsg = ""
            try {
                const j = JSON.parse(res.body)
                if (j && j.msg) serverMsg = `（服务器提示：${j.msg}）`
            } catch (e) { /* 非 JSON 就不带提示 */ }
            throw {
                message: "栗子接口返回 401（无权限）" + serverMsg
                    + "：未登录、登录凭证失效，或账号今日未完成"
                    + "广告任务解锁，都会被拒绝",
                fatal: true,
            }
        }
        if (res.status !== 200) {
            // 带服务器 msg：业务拒绝的 msg 是定位关键，不能丢。
            // HTTP 400 是业务拒绝（实测：无 token/假 token/坏签名/
            // 坏章节 id 一律先回 401，400 只在 token 通过鉴权后
            // 出现，如账号今日未完成广告任务解锁），换入口、走
            // TXT 恢复都没用，直接 fatal，不要误导关 VPN。
            let serverMsg = ""
            let serverCode = null
            try {
                const j = JSON.parse(res.body)
                if (j && j.msg) serverMsg = String(j.msg).slice(0, 80)
                if (j && j.code != null) serverCode = j.code
            } catch (e) { /* 非 JSON 就不带提示 */ }
            if (res.status === 400) {
                throw {
                    message: "栗子接口业务拒绝（HTTP 400"
                        + (serverCode != null ? `，code ${serverCode}` : "")
                        + (serverMsg ? `，服务器提示：${serverMsg}` : "")
                        + "）",
                    fatal: true,
                }
            }
            throw {
                message: `入口 ${base} 返回 HTTP ${res.status}`
                    + (serverMsg ? `（服务器提示：${serverMsg}）` : "")
                    + (res.status === 403 || res.status === 429
                        ? "（多为限流或当前网络地区限制）" : ""),
                fatal: false,
            }
        }
        let json
        try {
            json = JSON.parse(res.body)
        } catch (e) {
            throw { message: `入口 ${base} 返回了非 JSON 内容`, fatal: false }
        }
        if (!json || json.code !== 201) {
            const code = json && json.code != null ? json.code : "?"
            const msg = json && json.msg ? `（${json.msg}）` : ""
            throw {
                message: `栗子接口拒绝请求（code ${code}）${msg}，`
                    + "请在官方 App 核对服务或账号状态",
                fatal: true,
            }
        }
        if (json.data == null) {
            throw { message: `入口 ${base} 返回空数据`, fatal: false }
        }
        this.rememberApi(base)
        return json.data
    }

    // 取 API JSON：多入口错峰竞速（首选立即发，2.5 秒没回来
    // 发下一个，先拿到有效数据者胜），全失败后走官方 TXT
    // 恢复新入口再试一次
    async getJson(path, extraHeaders, recovered) {
        const bases = this.candidateApis()
        const timeoutMs = 12000
        const staggerMs = 2500
        const deadline = Date.now() + 25000
        let lastError = null
        let fatalError = null
        const pending = new Map()
        let started = 0
        const startNext = () => {
            if (started >= bases.length) return false
            const base = bases[started++]
            const remain = Math.max(1000, deadline - Date.now())
            const p = this._attemptApi(
                base, path, extraHeaders, Math.min(timeoutMs, remain))
                .then((data) => ({ ok: true, data }),
                    (e) => ({ ok: false, error: e }))
            pending.set(base, p)
            return true
        }
        startNext()
        while (pending.size) {
            const racers = [...pending.entries()].map(([base, p]) =>
                p.then((r) => ({ base, ...r })))
            if (started < bases.length) {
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
            pending.delete(r.base)
            if (r.ok) return r.data
            if (r.error && r.error.fatal) { fatalError = r.error; break }
            lastError = r.error
            if (!pending.size) startNext()
        }
        if (fatalError) throw fatalError.message
        if (!recovered) {
            const discovered = await this.discoverApi()
            if (discovered) return this.getJson(path, extraHeaders, true)
        }
        const detail = lastError && lastError.message
            ? `（${lastError.message}）` : ""
        throw `栗子漫画加载失败${detail}：已自动尝试 ${Math.max(started, 1)} 个`
            + " API 入口并走官方域名恢复仍失败，可能是当前网络地区"
            + "被限制或站点临时故障，可关 VPN/换地区节点后重试"
    }

    // 官方 TXT 域名恢复：DoH 查 TXT → AES-ECB 解密 → 校验
    // configv2 通过才采用。30 秒内不重复恢复（防刷）
    async discoverApi() {
        if (this._discoveryFlight) return this._discoveryFlight
        if (Date.now() < (this._discoveryRetryAt || 0)) return null
        this._discoveryRetryAt = Date.now() + 30000
        const flight = (async () => {
            for (const name of Lizimh.txtNames) {
                const replies = await Promise.all(
                    Lizimh.dohProviders.map(async (provider) => {
                        try {
                            const res = await Lizimh.request(
                                provider + "?name=" + name + "&type=TXT",
                                { "Accept": "application/dns-json" }, 5000)
                            if (res.status !== 200) return []
                            const dns = JSON.parse(res.body)
                            return dns.Status === 0 && Array.isArray(dns.Answer)
                                ? dns.Answer : []
                        } catch (e) { return [] }
                    }))
                const checked = new Set()
                for (const answers of replies) {
                    for (const answer of answers) {
                        if (answer.type !== 16) continue
                        try {
                            const base = Lizimh.decodeApiTxt(answer.data)
                            if (!base || checked.has(base)) continue
                            checked.add(base)
                            // 公开校验，不带任何用户凭证
                            const res = await Lizimh.request(
                                base + Lizimh.signedPath("/app/api/configv2"),
                                Lizimh.apiHeaders(), 5000)
                            const json = JSON.parse(res.body)
                            if (res.status !== 200 || json.code !== 201
                                || !json.data || !json.data.cfg_general
                                || !Array.isArray(json.data.cfg_comic_class)) {
                                continue
                            }
                            this.rememberApi(base)
                            return base
                        } catch (e) { /* 候选无效就看下一个 */ }
                    }
                }
            }
            return null
        })()
        this._discoveryFlight = flight
        try { return await flight } finally {
            if (this._discoveryFlight === flight) this._discoveryFlight = null
        }
    }

    static decodeApiTxt(value) {
        const encoded = String(value || "").replace(/["'\s]/g, "")
        if (!/^[A-Za-z0-9+/]+={0,2}$/.test(encoded) || encoded.length > 4096) {
            return null
        }
        const input = new Uint8Array(Convert.decodeBase64(encoded))
        if (!input.length || input.length % 16) return null
        const key = new Uint8Array(Convert.encodeUtf8(Lizimh.txtKey))
        const bytes = Lizimh.aesEcbDecrypt(input, key)
        const padding = bytes[bytes.length - 1]
        if (padding < 1 || padding > 16
            || !bytes.slice(-padding).every((x) => x === padding)) {
            return null
        }
        const base = Convert.decodeUtf8(
            bytes.slice(0, -padding).buffer).trim().replace(/\/+$/, "")
        return Lizimh.isValidApiBase(base) ? base : null
    }

    /* ---------- 配置刷新（图片线路/题材/地区，后台） ---------- */

    get imgHosts() {
        const saved = this._imgHosts || {}
        return {
            plain: Lizimh.isValidApiBase(saved.plain)
                ? saved.plain : Lizimh.defaultPlainHost,
            jp: Lizimh.isValidApiBase(saved.jp)
                ? saved.jp : Lizimh.defaultJpHost,
            cf: Lizimh.isValidApiBase(saved.cf)
                ? saved.cf : Lizimh.defaultCfHost,
        }
    }

    async _refreshConfig() {
        try {
            const lastAt = Number(this.loadData("_cfg_at") || 0)
            if (Date.now() - lastAt < 6 * 60 * 60 * 1000) return
        } catch (e) { /* 读不到就刷新 */ }
        try {
            const data = await this.getJson("/app/api/configv2")
            const general = data.cfg_general || {}
            // 图片线路：解析服务端下发的 generator JS 里的域名变量
            const code = (() => {
                try {
                    return Convert.decodeUtf8(Convert.decodeBase64(
                        (general.img_generator || {}).code || ""))
                } catch (e) { return "" }
            })()
            const pick = (name) => {
                const m = new RegExp(
                    "var\\s+" + name + "\\s*=\\s*\"(https://[^\"]+)\"").exec(code)
                return m && Lizimh.isValidApiBase(m[1].replace(/\/+$/, ""))
                    ? m[1].replace(/\/+$/, "") : null
            }
            const hosts = {
                plain: pick("MEDIA_DOMAIN") || this.imgHosts.plain,
                jp: pick("R2_PUBLIC") || this.imgHosts.jp,
                cf: pick("CF_DOMAIN") || this.imgHosts.cf,
            }
            this._imgHosts = hosts
            try {
                this.saveData("_img_hosts", JSON.stringify(hosts))
                this.saveData("_cfg_at", String(Date.now()))
            } catch (e) { /* 记不住不影响本次 */ }
            // 题材/地区以服务端为准重建分类（去掉「精选推荐」类）
            const tags = Array.isArray(general.category_tabs)
                && general.category_tabs.length
                ? general.category_tabs.filter((t) => typeof t === "string" && t)
                : Lizimh.fallbackTags
            const classes = (Array.isArray(data.cfg_comic_class)
                ? data.cfg_comic_class : [])
                .filter((c) => c && c.name && !String(c.name).includes("推荐"))
                .map((c) => [String(c.name), c.id])
            this.category = Lizimh.buildCategory(
                tags, classes.length ? classes : Lizimh.fallbackClasses)
        } catch (e) { /* 配置拉不到就用内置清单，不拖垮阅读 */ }
    }

    /* ---------- 图片 URL ---------- */

    // 路径归一化：去掉 $jp$/$jp$cf 标记，返回 {path, jp, cf}
    static imagePathInfo(value) {
        let text = String(value || "").trim()
        let jp = false
        let cf = false
        const marker = /^\$jp\$(cf)?/.exec(text)
        if (marker) {
            jp = true
            cf = !!marker[1]
            text = text.slice(marker[0].length)
        }
        if (/^https?:\/\//i.test(text)) return { url: text, jp, cf }
        if (text && !text.startsWith("/")) text = "/" + text
        return { path: text, jp, cf }
    }

    // 相对图片路径 → 绝对 URL（按 $jp$ 标记选图床；
    // imageLine=1 时 $jp$ 图走 CF 线，其余走默认线）
    absImage(value) {
        if (!value) return ""
        const info = Lizimh.imagePathInfo(value)
        if (info.url) return info.url
        if (!info.path) return ""
        const hosts = this.imgHosts
        let host = hosts.plain
        if (info.jp) {
            host = String(this.loadSetting("imageLine") || "auto") === "1"
                ? hosts.cf : hosts.jp
        }
        return host + info.path
    }

    parseComic(c) {
        if (!c || c.id == null) return null
        const nums = Number(c.nums)
        return new Comic({
            id: String(c.id),
            title: c.name || "",
            subTitle: c.author || (nums > 0 ? `共 ${nums} 话` : ""),
            cover: this.absImage(c.picY || c.picX || c.cover),
            tags: String(c.tags || "").split(",").map((t) => t.trim())
                .filter(Boolean),
            description: c.content || "",
        })
    }

    parseList(list) {
        const seen = new Set()
        const out = []
        for (const c of list || []) {
            const comic = this.parseComic(c)
            if (!comic || seen.has(comic.id)) continue
            seen.add(comic.id)
            out.push(comic)
        }
        return out
    }

    /* ---------- 发现页 ---------- */

    explore = [
        {
            title: "栗子漫画",
            type: "singlePageWithMultiPart",
            load: async () => {
                const out = {}
                const jobs = []
                // 热门：排行各组去重合并
                jobs.push(this.getJson("/app/api/rank/list").then((data) => {
                    const pool = []
                    for (const g of data.rank_list || []) {
                        pool.push(...(g.comic_list || []))
                    }
                    const comics = this.parseList(pool).slice(0, 12)
                    if (comics.length) out["热门排行"] = comics
                }).catch(() => { /* 单分区失败不拖垮发现页 */ }))
                // 最近更新：分类总列表按更新时间倒序（实测）
                jobs.push(this.getJson("/app/api/category/list?page=1")
                    .then((data) => {
                        const comics = this.parseList(
                            data.category_list).slice(0, 12)
                        if (comics.length) out["最近更新"] = comics
                    }).catch(() => { }))
                // 首页实际分区（热播日漫/精选国漫/精选韩漫等）
                jobs.push(this.getJson("/app/api/home/data").then((data) => {
                    for (const g of data.home_content_list || []) {
                        const title = String(g.title || "").trim()
                        if (!title || title.includes("推荐") || out[title]) {
                            continue
                        }
                        const comics = this.parseList(g.comic_list)
                        if (comics.length) out[title] = comics
                    }
                }).catch(() => { }))
                await Promise.all(jobs)
                // 固定顺序：热门、最近更新在前，其余按首页顺序
                const ordered = {}
                for (const key of ["热门排行", "最近更新"]) {
                    if (out[key]) ordered[key] = out[key]
                }
                for (const key of Object.keys(out)) {
                    if (!ordered[key]) ordered[key] = out[key]
                }
                if (!Object.keys(ordered).length) {
                    throw "栗子漫画发现页没有返回任何内容，可能是接口"
                        + "故障或当前网络地区被限制，可关 VPN/换节点重试"
                }
                return ordered
            },
        },
    ]

    /* ---------- 分类与排行 ---------- */

    static buildCategory(tags, classes) {
        return {
            title: "栗子漫画",
            enableRankingPage: true,
            parts: [
                {
                    name: "常用",
                    type: "fixed",
                    categories: ["热门排行", "最近更新"],
                    categoryParams: ["rank", "latest"],
                    itemType: "category",
                },
                {
                    name: "地区",
                    type: "fixed",
                    categories: classes.map((c) => c[0]),
                    categoryParams: classes.map((c) => "class:" + c[1]),
                    itemType: "category",
                },
                {
                    name: "题材",
                    type: "fixed",
                    categories: tags,
                    categoryParams: tags.map((t) => "tag:" + t),
                    itemType: "category",
                },
            ],
        }
    }

    category = Lizimh.buildCategory(
        Lizimh.fallbackTags, Lizimh.fallbackClasses)

    // 排行：全部/国漫/日漫/韩漫（rank/list 分组）
    async loadRank(groupName) {
        const data = await this.getJson("/app/api/rank/list")
        const pool = []
        for (const g of data.rank_list || []) {
            if (groupName && g.name !== groupName) continue
            pool.push(...(g.comic_list || []))
        }
        const comics = this.parseList(pool)
        return { comics, maxPage: 1 }
    }

    categoryComics = {
        load: async (category, param, options, page) => {
            const p = Math.max(1, page || 1)
            if (param === "rank" || category === "热门排行") {
                return this.loadRank(null)
            }
            let qs = "page=" + p
            const paramText = String(param || "")
            if (paramText.startsWith("tag:")) {
                qs = "tag=" + encodeURIComponent(paramText.slice(4))
                    + "&page=" + p
            } else if (paramText.startsWith("class:")) {
                qs = "class=" + encodeURIComponent(paramText.slice(6))
                    + "&page=" + p
            } else if (param !== "latest" && category !== "最近更新") {
                throw `栗子漫画不支持分类「${category}」`
            }
            const data = await this.getJson("/app/api/category/list?" + qs)
            const comics = this.parseList(data.category_list)
            // 接口每页 15 本（实测），满页才允许继续翻
            return {
                comics,
                maxPage: comics.length >= 15 ? p + 1 : p,
            }
        },
        ranking: {
            options: [
                "all-全部",
                "国漫-国漫",
                "日漫-日漫",
                "韩漫-韩漫",
            ],
            load: async (option, page) => {
                const group = ["国漫", "日漫", "韩漫"].includes(option)
                    ? option : null
                return this.loadRank(group)
            },
        },
    }

    /* ---------- 搜索 ---------- */

    search = {
        load: async (keyword, options, page) => {
            const kw = String(keyword || "").trim()
            if (!kw) throw "请输入搜索关键词"
            // search/full 一次返回全部结果（实测上限约 100），无分页
            const data = await this.getJson(
                "/app/api/search/full?q=" + encodeURIComponent(kw))
            return { comics: this.parseList(data.search_full), maxPage: 1 }
        },
    }

    /* ---------- 详情与章节 ---------- */

    comic = {
        loadInfo: async (id) => {
            const key = String(id)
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
                            "栗子漫画详情加载超时（60 秒）：多半是接口"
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
            const id = String(comicId)
            if (!this._epMap || !this._epMap[id]) {
                await this.comic.loadInfo(id)
            }
            const chapterId = this.resolveEp(id, epId)
            const cover = (this._coverById[id] || {})[chapterId] || ""
            if (!cover && !/^\d+$/.test(String(chapterId))) {
                throw "该作品暂无可读章节（接口返回的目录为空），"
                    + "可能是尚未上架或已下架"
            }
            const info = Lizimh.imagePathInfo(cover)
            const match = info.path
                && /^(\/[^?#]*)\/(\d+)\.([A-Za-z0-9]+)$/.exec(info.path)
            const needsLogin = !match || info.jp
            // 有凭证：优先官方图片清单（顺序最准，新版哈希
            // 文件名章节只有这条路）；没凭证但存了账号密码且
            // 本章必须登录时，先自动登录再取清单
            let officialError = ""
            let token = this.authToken()
            const hadToken = !!token
            if (!token && needsLogin && this.hasCredentials()) {
                try { token = await this.login() } catch (e) {
                    officialError = e instanceof Error ? e.message : String(e)
                }
            }
            if (token) {
                try {
                    const images = await this.officialPics(chapterId, token)
                    if (images.length) return { images }
                } catch (e) {
                    officialError = e instanceof Error ? e.message : String(e)
                    // token 过期/失效且存了账号密码：自动重登一次
                    if (Lizimh.isAuthError(officialError)
                        && this.hasCredentials()) {
                        try {
                            const fresh = await this.login()
                            const images = await this.officialPics(
                                chapterId, fresh)
                            if (images.length) return { images }
                        } catch (e2) {
                            officialError = e2 instanceof Error
                                ? e2.message : String(e2)
                        }
                    }
                }
            }
            // 游客路径：旧格式章节按封面目录序号探测
            if (needsLogin) {
                if ((hadToken || token)
                    && /HTTP 400|业务拒绝/.test(officialError)) {
                    // 已登录且 token 已通过鉴权（无/假 token 实测
                    // 一律 401），400 是业务拒绝：多半账号今日未
                    // 完成广告任务解锁，或该章需 VIP/付费。不是
                    // 网络问题，别误导关 VPN/换节点
                    throw "栗子账号今日未解锁：已登录，官方接口业务"
                        + "拒绝这一章。登录不等于解锁，请先在官方"
                        + " App 任务中心完成广告任务（前2次各解锁"
                        + "30分钟，第3次解锁当天全天），等奖励到账"
                        + "后回漫读重读这一章；若已解锁仍被拒绝，"
                        + "可能是该章需 VIP/付费，或把下面服务器"
                        + "提示截图反馈。旧章节游客可直接读"
                        + (officialError
                            ? `。失败原因：${officialError}` : "")
                }
                if ((hadToken || token)
                    && Lizimh.isAuthError(officialError)) {
                    // 已登录（且存了账号密码时已自动重登过）仍
                    // 401：多半不是凭证问题，而是账号今日未
                    // 解锁，别再误导用户重填凭证
                    throw "栗子账号今日未解锁：已登录仍被官方接口"
                        + "拒绝（401）。登录不等于解锁，请先在官方"
                        + " App 任务中心完成广告任务（前2次各解锁"
                        + "30分钟，第3次解锁当天全天），等奖励到账"
                        + "后回漫读重读这一章；旧章节游客可直接读"
                        + (officialError
                            ? `。失败原因：${officialError}` : "")
                }
                throw "这一章是新版图片格式，游客拿不到整章图片清单"
                    + "（官方接口返回 401）。请在源设置里填栗子官方"
                    + "邮箱和密码并点「登录」（或手填 authToken 凭证）；"
                    + "注意登录后还要在官方 App 完成当日广告任务解锁"
                    + "才能读新章，或先读旧章节"
                    + (officialError ? `。失败原因：${officialError}` : "")
            }
            const images = await this.probePages(match[1], match[3])
            if (!images.length) {
                throw "这一章图片探测失败，可能是图床故障或章节已下架，"
                    + "请稍后重试"
            }
            return { images }
        },

        // 封面/正文图带 iPhone UA 与 Referer（防盗链）
        onThumbnailLoad: async (url) => ({
            url,
            headers: {
                "User-Agent": Lizimh.imageUserAgent,
                "Referer": "https://www.lizimh.com/",
            },
        }),
        onImageLoad: async (url) => ({
            url,
            headers: {
                "User-Agent": Lizimh.imageUserAgent,
                "Referer": "https://www.lizimh.com/",
            },
        }),

        onClickTag: (namespace, tag) => {
            return { action: "search", keyword: tag, param: null }
        },
    }

    static normalizeToken(value) {
        return String(value || "")
            .replace(/^jwt:\s*/i, "").replace(/^Bearer\s+/i, "").trim()
    }

    static isAuthError(message) {
        // 只认 401 鉴权失败才自动重登；400 业务拒绝（未解锁等）
        // 服务器 msg 可能带「无权限」字样，重登也没用，不能误触发
        return /401|凭证已失效|登录已过期/.test(
            String(message || ""))
    }

    manualToken() {
        try {
            return Lizimh.normalizeToken(this.loadSetting("authToken"))
        } catch (e) { return "" }
    }

    // 当前可用凭证：登录换的 token 优先，手填 authToken 兜底；
    // 点过退出登录后，退出前那份手填凭证不再自动启用
    // （换一份新的或重新登录即可）
    authToken() {
        try {
            let session = this.loadData("officialSession_v1")
            if (typeof session === "string") session = JSON.parse(session)
            if (session && typeof session.token === "string"
                && session.token) {
                return Lizimh.normalizeToken(session.token)
            }
        } catch (e) { /* 会话读不到就看手填 */ }
        const manual = this.manualToken()
        if (!manual) return ""
        try {
            const blocked = this.loadData("_logout_manual_hash")
            if (blocked && blocked === Lizimh.tokenHash(manual)) return ""
        } catch (e) { /* 读不到退出标记就用手填 */ }
        return manual
    }

    static tokenHash(token) {
        return Convert.hexEncode(Convert.md5(
            Convert.encodeUtf8(token))).toLowerCase()
    }

    credentials() {
        try {
            return {
                email: String(this.loadSetting("accountEmail") || "").trim(),
                password: String(
                    this.loadSetting("accountPassword") || "").trim(),
            }
        } catch (e) { return { email: "", password: "" } }
    }

    hasCredentials() {
        const c = this.credentials()
        return !!(c.email && c.password)
    }

    // 官方邮箱密码登录换 token。只走 HTTPS API 入口，
    // 密码不进日志、不回显；业务拒绝（账号不存在/密码错）
    // 直接中文报错不换入口重试，网络失败才换入口/TXT 恢复
    async login(account, password) {
        if (this._loginBusy) throw "正在登录，请稍候"
        const saved = this.credentials()
        const email = String(account ?? saved.email).trim()
        const pwd = String(password ?? saved.password).trim()
        if (!email || !pwd) {
            throw "请先在源设置里填栗子官方邮箱和密码，再点登录"
        }
        if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
            throw "栗子官方登录使用邮箱，请填写完整邮箱地址"
        }
        this._loginBusy = true
        try {
            let lastError = ""
            let bases = this.candidateApis()
            for (let round = 0; round < 2; round++) {
                for (const base of bases) {
                    let res
                    try {
                        res = await Lizimh.postJson(
                            base + Lizimh.signedPath("/app/api/user/login"),
                            { email, pwd })
                    } catch (e) {
                        lastError = e instanceof Error ? e.message : String(e)
                        continue
                    }
                    let json = null
                    try { json = JSON.parse(res.body) } catch (e) { }
                    const token = json && json.data
                        && typeof json.data.token === "string"
                        ? Lizimh.normalizeToken(json.data.token) : ""
                    if (token && res.status >= 200 && res.status < 300
                        && !(typeof json.code === "number"
                            && (json.code < 200 || json.code >= 300))) {
                        this._officialCache = {}
                        try {
                            this.saveData("officialSession_v1", {
                                token, legacy: false, createdAt: Date.now(),
                            })
                            this.deleteData("_logout_manual_hash")
                        } catch (e) { /* 存不住本次仍可用 */ }
                        return token
                    }
                    if (res.status === 429) {
                        throw "登录请求过于频繁，请稍后再试"
                    }
                    if (res.status >= 400 && res.status < 500) {
                        const msg = json && typeof json.msg === "string"
                            ? json.msg.slice(0, 60) : ""
                        throw "登录未成功"
                            + (msg ? `（${msg}）` : "")
                            + "，请核对栗子邮箱和密码或账号状态"
                    }
                    lastError = `入口 ${base} 返回 HTTP ${res.status}`
                }
                if (round === 0) {
                    const discovered = await this.discoverApi()
                    if (!discovered) break
                    bases = [discovered]
                }
            }
            throw "登录连接失败"
                + (lastError ? `（${lastError}）` : "")
                + "，请检查网络后重试"
        } finally {
            this._loginBusy = false
        }
    }

    static async postJson(url, data) {
        const headers = Lizimh.apiHeaders(
            { "Content-Type": "application/json" })
        const body = JSON.stringify(data)
        const send = typeof Network.sendRequest === "function"
            ? Network.sendRequest("POST", url, headers, body)
            : Network.post(url, headers, body)
        let timer
        try {
            return await Promise.race([
                send,
                new Promise((_, reject) => {
                    timer = setTimeout(() => reject(new Error(
                        "连接超时（20 秒无响应）")), 20000)
                }),
            ])
        } finally {
            clearTimeout(timer)
        }
    }

    logout() {
        this._officialCache = {}
        try { this.deleteData("officialSession_v1") } catch (e) { }
        try {
            const manual = this.manualToken()
            if (manual) {
                this.saveData("_logout_manual_hash",
                    Lizimh.tokenHash(manual))
            }
        } catch (e) { /* 标记存不住不影响退出会话 */ }
    }

    // Venera 账号接口兼容（漫读宿主暂无账号界面，
    // 主要靠源设置的邮箱/密码输入框 + 登录按钮）
    account = {
        login: async (account, password) => {
            await this.login(account, password)
            return true
        },
        logout: () => this.logout(),
        registerWebsite: null,
    }

    // 章节序號 key → 真正章节 id（旧进度存的章节 id 原样返回）
    resolveEp(comicId, epId) {
        const map = (this._epMap || {})[String(comicId)] || {}
        const key = String(epId)
        return map[key] || key
    }

    async loadInfoUncached(id) {
        if (!/^\d+$/.test(id)) throw `栗子漫画详情编号无效：${id}`
        const data = await this.getJson("/app/api/v2/detail/" + id)
        if (!data || typeof data !== "object") {
            throw "栗子漫画详情没有返回内容，可能是作品已下架"
        }
        // 章节 key 用序號（与上游源一致，保阅读进度；整数 id
        // 当 key 会被 JS 对象按数值重排，补传章节会乱序）
        const numOf = (ch) => {
            const order = parseInt(ch && ch.order, 10)
            if (Number.isFinite(order) && order > 0) return order
            const m = /第\s*(\d+)\s*[话話]/.exec(String((ch && ch.name) || ""))
            return m ? parseInt(m[1], 10) : 0
        }
        const raw = (Array.isArray(data.chapters) ? data.chapters : []).slice()
        raw.sort((a, b) => (numOf(a) || 1e9) - (numOf(b) || 1e9))
        const chapters = new Map()
        const chapterCovers = {}
        const epMap = {}
        const coverById = {}
        let prevOrder = 0
        let lastDate = ""
        for (const ch of raw) {
            if (!ch || ch.id == null) continue
            let order = numOf(ch)
            if (!order || order <= prevOrder) order = prevOrder + 1
            prevOrder = order
            const key = String(order)
            const chapterId = String(ch.id)
            epMap[key] = chapterId
            coverById[chapterId] = typeof ch.cover === "string" ? ch.cover : ""
            chapters.set(key, String(ch.name || `第${order}话`))
            if (ch.cover) chapterCovers[key] = this.absImage(ch.cover)
            if (typeof ch.created_at === "string" && ch.created_at.length >= 10) {
                lastDate = ch.created_at
            }
        }
        if (!this._epMap) this._epMap = {}
        if (!this._coverById) this._coverById = {}
        this._epMap[id] = epMap
        this._coverById[id] = coverById
        const tags = new Map()
        const authors = String(data.author || "").split(",")
            .map((t) => t.trim()).filter(Boolean)
        if (authors.length) tags.set("作者", authors)
        const tagNames = String(data.tags || "").split(",")
            .map((t) => t.trim()).filter(Boolean)
        if (tagNames.length) tags.set("标签", [...new Set(tagNames)])
        // isend 字段实测恒为 1 不可信，状态按最后更新时间推断；
        // 日期无效（"0"）就不显示状态，不编造
        const lastTime = lastDate ? Date.parse(lastDate) : NaN
        if (Number.isFinite(lastTime)) {
            const days = (Date.now() - lastTime) / 86400000
            tags.set("状态", [days > 365 ? "完结" : days > 45 ? "暂时完结" : "连载中"])
        }
        if (Number(data.score) > 0) tags.set("评分", [String(data.score)])
        return new ComicDetails({
            id,
            title: data.name || "",
            cover: this.absImage(data.picY || data.picX),
            description: data.content || "",
            tags,
            chapters: chapters.size ? chapters : undefined,
            chapterCovers,
            updateTime: lastDate ? lastDate.slice(0, 10) : undefined,
        })
    }

    // 官方图片清单（需本人登录凭证）：顺序即阅读顺序
    async officialPics(chapterId, token) {
        if (!this._officialCache) this._officialCache = {}
        const cached = this._officialCache[chapterId]
        if (cached && Date.now() - cached.at < 5 * 60 * 1000) {
            return cached.images
        }
        const data = await this.getJson(
            "/app/api/chapter/v3/" + encodeURIComponent(chapterId),
            { "authorization": token })
        const pics = data && Array.isArray(data.pics) ? data.pics : []
        const images = pics.map((p) => this.absImage(p)).filter(Boolean)
        if (!images.length) {
            throw "官方接口没有返回图片清单，可能是账号无权阅读"
                + "该章（VIP/付费）或凭证已失效"
        }
        this._officialCache[chapterId] = { at: Date.now(), images }
        return images
    }

    /* ---------- 游客探测：旧格式章节按序号找页数 ---------- */

    get maxPages() {
        const v = parseInt(this.loadSetting("maxPages"), 10)
        return [150, 300, 600].includes(v) ? v : 300
    }

    // 单页存在性：Range 请求判状态与总长。206 看
    // content-range 总长，200 看 content-length（占位图
    // 只有几十字节）；404/410 不存在；403/429/5xx 是线路
    // 问题，抛错换图床，不能当章节末尾
    async imageExists(url) {
        let res
        try {
            res = await Lizimh.request(url, {
                "User-Agent": Lizimh.imageUserAgent,
                "Referer": "https://www.lizimh.com/",
                "Range": "bytes=0-0",
            }, 10000)
        } catch (e) {
            const msg = e instanceof Error ? e.message : String(e)
            throw { lineError: true, message: `图片线路连接失败：${msg}` }
        }
        const headers = {}
        for (const [k, v] of Object.entries(res.headers || {})) {
            headers[k.toLowerCase()] = String(v)
        }
        if (res.status === 404 || res.status === 410) return false
        if (res.status === 403 || res.status === 429 || res.status >= 500) {
            throw {
                lineError: true,
                message: `图片线路返回 HTTP ${res.status}`,
            }
        }
        if (res.status !== 200 && res.status !== 206) {
            throw {
                lineError: true,
                message: `图片线路返回 HTTP ${res.status}`,
            }
        }
        const type = headers["content-type"] || ""
        if (type && !/^image\//i.test(type)) return false
        const range = /\/(\d+)\s*$/.exec(headers["content-range"] || "")
        const size = range ? Number(range[1])
            : Number(headers["content-length"])
                || (typeof res.body === "string" ? res.body.length : 0)
        return size > 128
    }

    // 并发上限 6 的批量探测
    async probeBatch(urls) {
        const out = new Array(urls.length)
        let index = 0
        const worker = async () => {
            while (index < urls.length) {
                const i = index++
                out[i] = await this.imageExists(urls[i])
            }
        }
        await Promise.all(
            Array.from({ length: Math.min(6, urls.length) }, worker))
        return out
    }

    // 在一条图床上探测整章：网格步长 25 定位末页区间，
    // 区间内逐页确认，末尾连续两页不存在才算到底；
    // 起始页可能不是 1（实测有章节从第 5 页开始）
    async probeOnHost(host, dir, ext) {
        const maxPages = this.maxPages
        const url = (n, e) => host + dir + "/" + n + "." + (e || ext)
        const grid = []
        for (let n = 1; n <= maxPages; n += 25) grid.push(n)
        if (grid[grid.length - 1] !== maxPages) grid.push(maxPages)
        const gridRes = await this.probeBatch(grid.map((n) => url(n)))
        let lastOk = 0
        for (let i = 0; i < grid.length; i++) {
            if (gridRes[i]) lastOk = grid[i]
            else if (lastOk > 0) break
        }
        if (!lastOk) {
            // 网格全空：可能是起始页偏移或扩展名不对，
            // 逐页扫前 10 页、换常见扩展名再确认
            const head = []
            for (let n = 1; n <= 10; n++) head.push(n)
            for (const e of [...new Set([ext, "jpg", "webp", "png", "jpeg"])]) {
                const res = await this.probeBatch(head.map((n) => url(n, e)))
                const found = head.find((n, i) => res[i])
                if (found) return this.probeOnHostExt(host, dir, e, found)
            }
            return null
        }
        return this.probeOnHostExt(host, dir, ext, lastOk)
    }

    async probeOnHostExt(host, dir, ext, gridLastOk) {
        const maxPages = this.maxPages
        const url = (n) => host + dir + "/" + n + "." + ext
        // 区间 (gridLastOk, gridLastOk+25) 逐页确认末页
        let last = gridLastOk
        const inner = []
        for (let n = gridLastOk + 1;
            n < Math.min(gridLastOk + 25, maxPages + 1); n++) {
            inner.push(n)
        }
        if (inner.length) {
            const res = await this.probeBatch(inner.map(url))
            inner.forEach((n, i) => { if (res[i]) last = n })
        }
        // 末尾确认：连续两页不存在才到底；还有就继续往后探
        for (let guard = 0; guard < 40; guard++) {
            if (last >= maxPages) break
            const [next, beyond] = await this.probeBatch(
                [url(last + 1), url(last + 2)])
            if (next) { last++; continue }
            if (!beyond) break
            last += 2
        }
        if (last >= maxPages) {
            const more = await this.imageExists(url(maxPages + 1))
            if (more) {
                throw `这一章超过 ${maxPages} 页，请在源设置里提高`
                    + "单章最大页数后重试（未返回半章）"
            }
        }
        // 起始页：前 10 页找第一张存在的
        let first = 1
        const headMax = Math.min(10, last)
        const head = []
        for (let n = 1; n <= headMax; n++) head.push(n)
        const headRes = await this.probeBatch(head.map(url))
        const foundFirst = head.find((n, i) => headRes[i])
        if (!foundFirst) return null
        first = foundFirst
        const images = []
        for (let n = first; n <= last; n++) images.push(url(n))
        return { images, first, last, ext, host }
    }

    async probePages(dir, ext) {
        // 探测缓存：章节页数不变，7 天内校验首尾后直接用
        const cache = this.loadProbeCache()
        const hit = cache[dir]
        if (hit && Date.now() - hit.at < 7 * 24 * 60 * 60 * 1000) {
            try {
                const [firstOk, lastOk, nextGone] = await this.probeBatch([
                    hit.host + dir + "/" + hit.first + "." + hit.ext,
                    hit.host + dir + "/" + hit.last + "." + hit.ext,
                    hit.host + dir + "/" + (hit.last + 1) + "." + hit.ext,
                ])
                if (firstOk && lastOk && !nextGone) {
                    const images = []
                    for (let n = hit.first; n <= hit.last; n++) {
                        images.push(hit.host + dir + "/" + n + "." + hit.ext)
                    }
                    return images
                }
            } catch (e) { /* 缓存校验失败就重探 */ }
            delete cache[dir]
        }
        const hosts = [...new Set([
            this.imgHosts.plain, Lizimh.fallbackImgHost])]
        let lastLineError = null
        for (const host of hosts) {
            try {
                const result = await this.probeOnHost(host, dir, ext)
                if (result && result.images.length) {
                    cache[dir] = {
                        first: result.first, last: result.last,
                        ext: result.ext, host: result.host, at: Date.now(),
                    }
                    this.saveProbeCache(cache)
                    return result.images
                }
            } catch (e) {
                if (e && e.lineError) { lastLineError = e; continue }
                throw e instanceof Error ? e.message : e
            }
        }
        if (lastLineError) {
            throw `栗子漫画图片加载失败（${lastLineError.message}）：`
                + "已自动尝试备用图床仍失败，可能是当前网络地区"
                + "被限制，可关 VPN/换地区节点后重试"
        }
        return []
    }

    loadProbeCache() {
        if (this._probeCache) return this._probeCache
        try {
            const parsed = JSON.parse(this.loadData("_probe_cache") || "{}")
            this._probeCache = parsed && typeof parsed === "object"
                ? parsed : {}
        } catch (e) { this._probeCache = {} }
        return this._probeCache
    }

    saveProbeCache(cache) {
        const keys = Object.keys(cache)
        if (keys.length > 60) {
            keys.sort((a, b) => cache[a].at - cache[b].at)
            for (const k of keys.slice(0, keys.length - 60)) delete cache[k]
        }
        this._probeCache = cache
        try {
            this.saveData("_probe_cache", JSON.stringify(cache))
        } catch (e) { /* 记不住不影响本次阅读 */ }
    }

    /* ---------- 设置 ---------- */

    settings = {
        apiBase: {
            title: "API 入口",
            type: "select",
            options: [
                { value: "auto", text: "自动（官方域名恢复，推荐）" },
                { value: Lizimh.defaultApi, text: "mh.lizimh.net" },
            ],
            default: "auto",
        },
        imageLine: {
            title: "图片线路",
            type: "select",
            options: [
                { value: "auto", text: "自动（推荐）" },
                { value: "0", text: "线路1" },
                { value: "1", text: "线路2（新版图走 CF）" },
                { value: "2", text: "线路3" },
                { value: "3", text: "线路4" },
            ],
            default: "auto",
        },
        maxPages: {
            title: "单章最大页数（探测上限）",
            type: "select",
            options: [
                { value: "150", text: "150 页" },
                { value: "300", text: "300 页（默认）" },
                { value: "600", text: "600 页" },
            ],
            default: "300",
        },
        accountEmail: {
            title: "栗子官方邮箱（选填）",
            type: "input",
            default: "",
            description: "新版章节需登录：填官方邮箱和密码后点"
                + "「登录栗子账号」，之后自动保持登录、过期自动重登。"
                + "登录不等于解锁，还需在官方 App 完成当日广告任务。",
        },
        accountPassword: {
            title: "栗子官方密码（选填）",
            type: "input",
            default: "",
            description: "只存本机、只发给栗子 HTTPS API 入口。",
        },
        loginAccount: {
            title: "登录栗子账号",
            type: "callback",
            buttonText: "登录",
            callback: async () => {
                await this.login()
                UI.showMessage("栗子漫画登录成功，新版章节可读了")
            },
        },
        logoutAccount: {
            title: "退出栗子登录",
            type: "callback",
            buttonText: "退出",
            callback: () => {
                this.logout()
                UI.showMessage("已退出栗子登录")
            },
        },
        authToken: {
            title: "官方凭证（手填兜底，选填）",
            type: "input",
            default: "",
            description: "不想填账号密码时，也可手填本人官方 App 的"
                + " authorization 值；只发给栗子 API 入口，"
                + "仍受账号阅读权限限制。",
        },
        clearCache: {
            title: "清理阅读缓存",
            type: "callback",
            buttonText: "清理",
            callback: () => {
                this._infoCache = new Map()
                this._officialCache = {}
                this._probeCache = {}
                try {
                    this.saveData("_probe_cache", "{}")
                    this.saveData("_cfg_at", "0")
                } catch (e) { /* 清理失败不报错 */ }
                UI.showMessage("栗子漫画缓存已清理，请重新打开作品")
            },
        },
    }
}
