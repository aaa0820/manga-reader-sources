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
 * - v1.0.1：详情（loadInfo）结果内存缓存 5 分钟，重复打开/重试同一本
 *   不再重复打接口；详情加载设 60 秒截止，超时抛中文报错而不是无限
 *   转圈（宿主 210 单请求最长可等待重试约 300 秒且占串行队列，详情页
 *   转圈又没有文字提示）。截止后源不再发后续章节请求；已在途的请求
 *   若最终成功，结果仍进缓存，再次打开可直接命中。
 * - v1.0.1 域名选择：API 域名改为 Mihon 式下拉（国际服/大陆专线/
 *   热辣漫画等多条线路，默认 api.copy5000.com 大陆专线）。实测大陆
 *   专线域名必须配 region=1 才通（region=0 会超时），
 *   api.copy2000.online 相反必须 region=0，所以线路按域名自动配对，
 *   CDN 线路设置只对其它/自定义域名生效。旧版默认域名
 *   api.copy2000.online 的已存设置自动迁移到新默认（下拉里显式选它
 *   存的是带 https:// 的值，不会被迁移）。当前域名连接失败/210/
 *   403/5xx/返回非 JSON 时自动换下一个域名重试（最多试 3 个），
 *   成功域名记下来后续请求直接用。
 * - v1.0.2 热门/最近更新对齐 Mihon：分类页新增「热门」
 *   （/api/v3/comics ordering=-popular 全站热度排序）与「最近更新」
 *   （ordering=-datetime_updated 全站更新时间排序），分页 30。
 *   发现页 homeIndex 的 hotComics 实测其实是最近更新前 12、
 *   newComics 是最新入库前 12（与 Mihon 热门不是一回事），
 *   分组改名为「最近更新」「最新入库」，不再叫热门/最新以免混淆。
 * - v1.0.2 阅读页占位图修复：实测 chapter2 在 region=1 且
 *   request_id 为空时只返回 1 张 support_app 占位图（request_id
 *   获取失败被缓存为空时就会中招，列表/详情不受影响）；region=0
 *   不带 request_id 或 region=1 带真实 request_id 都返回真图。
 *   阅读页改为固定 region=0 请求（不依赖 marketing 的
 *   request_id），识别到占位/空图片自动换域名重试，全失败再
 *   强制刷新 request_id 走原线路兜底。
 * - key 沿用官方源的 "copy_manga"：从官方源换到本源时，书架里已有的书、
 *   阅读进度和源设置按 key 匹配，不会丢；代价是两个源不能同时装（后装的
 *   会作为更新替换先装的）。
 *
 * - v1.0.3 详情空数据自愈：真机（VPN 出口）反馈详情接口返回
 *   HTTP 200、message=请求成功但 results 为空，旧版把空数据当
 *   业务错误直接抛、不触发换域名。现空数据/校验失败与连接失败
 *   一样自动重试：大陆线路（region=1）先同域名切 region=0，
 *   再换下一个域名。单请求加超时竞速（默认 15 秒、详情 10 秒），
 *   某域名挂住时及时换域名，不等宿主 Rust 层 5 次×30 秒重试
 *   把详情拖死。详情/章节不再先取 marketing 的 request_id
 *   （实测空 request_id 详情/章节正常，取它最长白等 4 秒）。
 *   旧默认裸域名存值在设置下拉里补一个同值选项（显示为已迁移
 *   的 copy5000），保证 select 的 value 与 option 对得上。
 *
 * 未实现：账号登录、收藏同步、评论（漫读宿主暂未使用这些接口）。
 */
class CopyManga extends ComicSource {
    name = "拷贝漫画"

    key = "copy_manga"

    version = "1.0.3"

    minAppVersion = "1.6.0"

    // 源更新地址
    url = "https://cdn.jsdelivr.net/gh/aaa0820/manga-reader-sources@main/copymanga.js"

    description = "拷贝漫画（漫读自维护版）"

    static defaultApiHost = "api.copy5000.com"

    // 旧版默认域名：已存设置里裸域名形式视为旧默认，自动迁移到新默认；
    // 下拉里显式选它时存 "https://api.copy2000.online"，与旧存值区分
    static legacyDefaultApiHost = "api.copy2000.online"

    // API 域名选项（与 Mihon 拷贝插件同款线路，域名为公开线路信息）；
    // mainLand=true 的域名必须配 region=1，legacy 域名必须配 region=0，
    // 其余域名按用户 CDN 线路设置
    static apiHosts = [
        { value: "api.mangacopy.com", text: "api.mangacopy.com（国际服）" },
        { value: "mapi.copy20.com", text: "mapi.copy20.com（大陆专线1）", mainland: true },
        { value: "mapi.copy2000.site", text: "mapi.copy2000.site（大陆专线2）", mainland: true },
        { value: "api.2026copy.com", text: "api.2026copy.com（大陆专线3）", mainland: true },
        { value: "api.copy3000.com", text: "api.copy3000.com（大陆专线 拷贝新站）", mainland: true },
        { value: "api.copy4000.com", text: "api.copy4000.com（大陆专线 拷贝新站2）", mainland: true },
        { value: "api.copy5000.com", text: "api.copy5000.com（大陆专线 拷贝新站3）", mainland: true },
        { value: "mapi.hotmangasd.com", text: "mapi.hotmangasd.com（热辣漫画）" },
        { value: "api.manga2025.com", text: "api.manga2025.com（热辣漫画 线路2）" },
        { value: "mapi.hotmangasf.com", text: "mapi.hotmangasf.com（热辣漫画 线路3）" },
        { value: "mapi.hotmangasg.com", text: "mapi.hotmangasg.com（热辣漫画 线路4）" },
        { value: "mapi.elfgjfghkk.club", text: "mapi.elfgjfghkk.club（热辣漫画 线路5）" },
        { value: "mapi.fgjfghkk.club", text: "mapi.fgjfghkk.club（热辣漫画 线路6）" },
        { value: "https://api.copy2000.online", text: "api.copy2000.online（原默认/海外）" },
    ]

    // 自动切换的候选顺序（当前域名失败时依次试，总共最多试 3 个）：
    // 大陆专线优先，国际服与热辣线路2 兜底
    static fallbackHosts = [
        "api.copy5000.com", "api.copy4000.com", "api.copy3000.com",
        "api.2026copy.com", "mapi.copy20.com",
        "api.mangacopy.com", "api.manga2025.com",
    ]

    static defaultRegion = "1"

    static defaultImageQuality = "1500"

    static infoTimeoutMessage = "拷贝漫画详情加载超时（60 秒）：多半是站点限流（210）"
        + "在排队等待，或当前 VPN 出口太慢/被限制。请等一两分钟再重试，"
        + "或换个地区节点、关 VPN 后再打开；期间别反复点开同一本"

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

    // 详情加载截止（毫秒）：正常详情 2~10 个串行请求，60 秒足够；
    // 超过基本是 210 限流长等待或 VPN 出口太慢，快速报错比无限转圈好
    infoTimeoutMs = 60000

    // 单请求超时竞速：宿主 Rust 层对网络失败重试 5 次×30 秒，
    // 某域名挂住时单次 Network.get 最长约 155 秒才返回，源若
    // 干等就没机会换域名。超时先放弃该域名（后台请求不取消，
    // 结果忽略），换下一个候选
    requestTimeoutMs = 15000

    init() {
        // 作者名 -> path_word，详情页点作者标签搜索时用
        this.authorPathWords = {}
        this._reqIdCache = { value: "", at: 0 }
        // 详情缓存：id -> {at, promise}，5 分钟内重复打开同一本不打接口
        this._infoCache = new Map()
        // 已存的自定义域名不在下拉选项里时补一个选项，避免设置页
        // 下拉显示成第一个选项、与实际生效域名对不上（宿主 select
        // 值不在 options 里不会崩，但会误显示）。旧默认裸域名会迁移
        // 到新默认，不用补。
        try {
            const raw = this.loadSetting("base_url")
            const host = typeof raw === "string"
                ? raw.trim().replace(/^https?:\/\//i, "").replace(/\/.*$/, "")
                : ""
            const known = CopyManga.apiHosts.some((o) =>
                o.value.replace(/^https?:\/\//i, "") === host)
            if (host === CopyManga.legacyDefaultApiHost) {
                // 旧默认裸值会被迁移到 copy5000，但宿主 select 的
                // value 仍是裸域名、与所有 option 都对不上（下拉
                // 显示/点击可能异常）。补一个同值选项，显示迁移后
                // 实际生效的域名，让 value 与 option 对齐
                this.settings.base_url.options = [
                    { value: host,
                      text: "api.copy5000.com（大陆专线 拷贝新站3·已自动迁移）" },
                    ...this.settings.base_url.options,
                ]
            } else if (host && host.includes(".") && !known) {
                this.settings.base_url.options = [
                    { value: host, text: host + "（当前自定义）" },
                    ...this.settings.base_url.options,
                ]
            }
        } catch (e) { /* 补选项失败不影响源使用 */ }
    }

    /* ---------- 设置与域名 ---------- */

    // 用户选定的域名（归一化后）。旧版默认域名裸值自动迁移到新默认；
    // 下拉里显式选原默认存的是带 https:// 的值，不迁移。
    // 空值、被旧版写坏的 "null"/"undefined" 回退默认，绝不拼 https://null/
    get selectedHost() {
        let raw = this.loadSetting("base_url")
        if (typeof raw !== "string") raw = ""
        raw = raw.trim()
        if (raw === CopyManga.legacyDefaultApiHost) return CopyManga.defaultApiHost
        const host = raw.replace(/^https?:\/\//i, "").replace(/\/.*$/, "")
        if (!host || host === "null" || host === "undefined" || !host.includes(".")) {
            return CopyManga.defaultApiHost
        }
        return host
    }

    // 当前实际生效域名：自动切换成功后记在 _activeHost（与选定域名绑定，
    // 用户改了设置就重新从选定域名开始）
    get apiHost() {
        return this._activeHost && this._activeFor === this.selectedHost
            ? this._activeHost : this.selectedHost
    }

    get apiUrl() {
        return "https://" + this.apiHost
    }

    // 线路按域名自动配对（实测）：大陆专线域名 region=0 会超时、
    // 必须 region=1；api.copy2000.online region=1 被掐连接、必须
    // region=0；其余/自定义域名按用户 CDN 线路设置
    regionFor(host) {
        if (host === CopyManga.legacyDefaultApiHost) return "0"
        const known = CopyManga.apiHosts.find((o) =>
            o.value.replace(/^https?:\/\//i, "") === host)
        if (known && known.mainland) return "1"
        const v = this.loadSetting("region")
        return v === "1" || v === "0" ? v : CopyManga.defaultRegion
    }

    get region() {
        return this.regionFor(this.apiHost)
    }

    // 本次请求的域名候选：当前生效域名、上次成功的域名、兜底线路，
    // 去重后最多试 3 个，避免失败时逐个刷十几个域名加重限流
    candidateHosts() {
        const list = [this.apiHost]
        try {
            const last = this.loadData("_last_good_host")
            if (typeof last === "string" && last.includes(".")) list.push(last)
        } catch (e) { /* 读不到就跳过 */ }
        list.push(this.selectedHost, ...CopyManga.fallbackHosts)
        // 原默认域名不在自动候选里（除非用户显式选了它）：宿主对
        // 它有串行队列+210 长等待重试（单请求最长约 300 秒），
        // 自动切换绕回去会把详情拖死
        const filtered = [...new Set(list)].filter((h) =>
            h !== CopyManga.legacyDefaultApiHost
            || this.selectedHost === CopyManga.legacyDefaultApiHost)
        return filtered.slice(0, 3)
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

    headersFor(host, regionOverride) {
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
            "region": regionOverride != null ? String(regionOverride) : this.regionFor(host),
            "authorization": "Token",
            "umstring": "b4c89ca4104ea9a97750314d791520ac",
            "x-auth-timestamp": ts,
            "x-auth-signature": signature,
        }
    }

    get headers() {
        return this.headersFor(this.apiHost)
    }

    // 大陆线路（region=1）时接口要求带 request_id；海外线路不需要。
    // 60 秒内复用同一个，避免每个请求都多打一次。
    async requestId(force) {
        if (!force && this.region === "0") return ""
        const cache = this._reqIdCache || (this._reqIdCache = { value: "", at: 0 })
        if (!force && cache.value && Date.now() - cache.at < 60000) return cache.value
        // 失败也缓存 60 秒，且最多等 4 秒：这个 marketing 接口挂住时
        // 不能拖住详情页（实测无 request_id 详情也能正常返回）。
        // force 时绕过失败缓存重新拿（阅读页兜底用，见 loadEp）
        if (!force && cache.failedAt && Date.now() - cache.failedAt < 60000) return ""
        try {
            const res = await Promise.race([
                Network.get(
                    "https://marketing.aiacgn.com/api/v2/adopr/query3/?format=json&ident=200100001",
                    this.headers
                ),
                new Promise((_, reject) =>
                    setTimeout(() => reject(new Error("request_id timeout")), 4000)),
            ])
            if (res.status === 200) {
                const id = JSON.parse(res.body)?.results?.request_id
                if (id) {
                    cache.value = id
                    cache.at = Date.now()
                    return id
                }
            }
        } catch (e) { /* 拿不到就空着发，接口报错时会走中文提示 */ }
        cache.failedAt = Date.now()
        return ""
    }

    /* ---------- 通用请求与报错 ---------- */

    // deadline 为可选截止时间戳（详情加载用）：已过截止就不再发请求，
    // 避免用户已看到超时报错、源还在后台继续刷章节页加重限流。
    // options.region 强制本次请求的 region 头（阅读页用，见 loadEp）；
    // options.validate(results) 返回错误字符串时视为该域名失败、
    // 换下一个域名重试（阅读页占位图识别用），返回空表示接受
    async getJson(path, deadline, options) {
        const opts = options || {}
        // 当前域名连接失败/超时/210/403/5xx/非 JSON/空数据/校验
        // 失败时自动重试：大陆线路（region=1）返回空数据多半是
        // 线路与出口地区不匹配（真机 VPN 出口实测：HTTP 200、
        // message=请求成功但 results 为空），先同域名切 region=0
        // 再换下一个域名（最多试 3 个域名）。注意宿主的串行队列
        // +210 长等待重试只对 api.copy2000.online 生效，候选里
        // 默认不含它（见 candidateHosts）。401/404 是内容问题，
        // 换域名没用，直接抛。
        const hosts = this.candidateHosts()
        const attemptTimeoutMs = opts.attemptTimeoutMs ?? this.requestTimeoutMs
        let lastError = ""
        for (const host of hosts) {
            // 同域名此前靠切 region 才成功（如大陆线路空数据切
            // 海外），后续请求直接用切后的 region，不再每页先撞
            // 一次空数据
            const primaryRegion = opts.region != null
                ? String(opts.region)
                : (this._flippedRegionHost === host ? "0" : this.regionFor(host))
            const regions = [primaryRegion]
            for (let ri = 0; ri < regions.length; ri++) {
                const region = regions[ri]
                if (deadline && Date.now() > deadline) {
                    throw CopyManga.infoTimeoutMessage
                }
                let res
                let timer
                try {
                    const budget = deadline
                        ? Math.min(attemptTimeoutMs, Math.max(1000, deadline - Date.now()))
                        : attemptTimeoutMs
                    res = await Promise.race([
                        Network.get("https://" + host + path,
                            this.headersFor(host, region)),
                        new Promise((_, reject) => {
                            timer = setTimeout(() => reject(new Error(
                                `连接 ${host} 超时（${Math.round(budget / 1000)} 秒无响应）`)),
                                budget)
                        }),
                    ])
                } catch (e) {
                    // 连接被掐/超时，或宿主 210 等待重试后仍限流抛的中文错误
                    lastError = e instanceof Error ? e.message : String(e)
                    continue
                } finally {
                    clearTimeout(timer)
                }
                if (res.status === 401) {
                    throw "拷贝漫画要求登录（401）：该内容可能需要账号，或登录状态已失效"
                }
                if (res.status === 404) {
                    throw "拷贝漫画找不到该内容（404）：可能已下架或链接失效"
                }
                if (res.status === 210) {
                    lastError = "拷贝漫画限流（210）：请求太频繁，请等一两分钟再重试，期间别反复刷新"
                    continue
                }
                if (res.status === 403) {
                    lastError = "拷贝漫画拒绝访问（403）：多为站点按 IP 地区封锁，可关 VPN/换网络地区，"
                        + "或在源设置里切换 API 域名后重试"
                    continue
                }
                if (res.status !== 200) {
                    lastError = `拷贝漫画接口异常（HTTP ${res.status}），可稍后重试或在源设置里换 API 域名`
                    continue
                }
                let data
                try {
                    data = JSON.parse(res.body)
                } catch (e) {
                    lastError = "拷贝漫画返回了无法解析的数据，可能是站点改版或当前网络被拦截"
                    continue
                }
                // 空数据不直接抛：大陆线路+境外出口等组合下服务端
                // 会静默回空（message 仍是请求成功），换 region/
                // 域名往往就好了（v1.0.3 真机详情空数据真因）
                let invalid = ""
                if (!data || data.results == null) {
                    const msg = data && typeof data.message === "string" ? data.message : ""
                    invalid = "拷贝漫画返回了空数据" + (msg ? `（站点提示：${msg}）` : "")
                        + "。可能是内容已下架、需要登录，或当前网络地区被限制"
                } else if (opts.validate) {
                    invalid = opts.validate(data.results) || ""
                }
                if (invalid) {
                    lastError = invalid
                    // 大陆线路空数据先同域名切海外线路重试一次
                    if (opts.region == null && region === "1"
                        && !regions.includes("0")) {
                        regions.push("0")
                    }
                    continue
                }
                // 成功：记下生效域名，后续请求（章节分页等）直接用它，
                // 并持久化为下次的优先候选
                if (host !== this.apiHost) {
                    this._activeHost = host
                    this._activeFor = this.selectedHost
                }
                if (region !== primaryRegion) this._flippedRegionHost = host
                try { this.saveData("_last_good_host", host) } catch (e) { /* 存不下不影响使用 */ }
                return data.results
            }
        }
        throw lastError
            + (hosts.length > 1
                ? `（已自动尝试 ${hosts.length} 个 API 域名仍失败，可在源设置里手动切换 API 域名）`
                : "")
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
                    ["最近更新", r.hotComics],
                    ["最新入库", r.newComics],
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
                categories: ["热门", "最近更新", "排行"],
                categoryParams: ["popular", "latest", "ranking"],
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
            if (category === "热门" || param === "popular") {
                // 与 Mihon 截图「热门」一致：全站热度排序（非首页推荐位）
                path = `/api/v3/comics?limit=30&offset=${offset}&ordering=-popular&_update=true`
            } else if (category === "最近更新" || param === "latest") {
                // 与 Mihon「最近更新」一致：全站按更新时间倒序
                path = `/api/v3/comics?limit=30&offset=${offset}&ordering=-datetime_updated&_update=true`
            } else if (category === "排行" || param === "ranking") {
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
            if (!this._infoCache) this._infoCache = new Map()
            let entry = this._infoCache.get(id)
            if (!entry || Date.now() - entry.at > 5 * 60 * 1000) {
                const deadline = Date.now() + this.infoTimeoutMs
                const promise = this.loadInfoUncached(id, deadline)
                entry = { at: Date.now(), promise }
                this._infoCache.set(id, entry)
                if (this._infoCache.size > 20) {
                    this._infoCache.delete(this._infoCache.keys().next().value)
                }
                // 失败不缓存，下次打开重新请求；成功（含超时后迟到成功）
                // 保留在缓存里，再次打开直接命中
                promise.catch(() => {
                    if (this._infoCache.get(id) === entry) this._infoCache.delete(id)
                })
            }
            // 与截止时间竞速：宿主 210 等待重试在单个 Network.get 内进行，
            // 源无法取消它，但 UI 不必陪着无限转圈；截止后 loadInfoUncached
            // 的后续 getJson 会因 deadline 检查直接停发
            let timer
            try {
                return await Promise.race([
                    entry.promise,
                    new Promise((_, reject) => {
                        timer = setTimeout(
                            () => reject(CopyManga.infoTimeoutMessage),
                            this.infoTimeoutMs)
                    }),
                ])
            } finally {
                clearTimeout(timer)
            }
        },


        loadEp: async (comicId, epId) => {
            // 实测：chapter2 在 region=1 且 request_id 为空时只返回
            // 1 张 support_app 占位图（request_id 获取失败被缓存为
            // 空时中招）；region=0 不带 request_id、或 region=1 带
            // 真实 request_id 都返回真图。阅读页固定 region=0，
            // 不依赖 marketing 的 request_id；返回占位/空图片时
            // getJson 自动换域名重试，全失败再强制刷新 request_id
            // 走原线路（域名配对 region）兜底一次
            const basePath = `/api/v3/comic/${encodeURIComponent(comicId)}`
                + `/chapter2/${encodeURIComponent(epId)}?in_mainland=true`
            const validate = (results) => {
                const contents = results && results.chapter
                    && Array.isArray(results.chapter.contents)
                    ? results.chapter.contents : []
                const urls = contents.map((item) => item && item.url).filter(Boolean)
                if (!urls.length) {
                    return "这一章没有返回图片，可能是付费/需要登录、已下架，或站点改版"
                }
                // 占位图特征：全部图片都是 support_app（正常单页
                // 章节是真图 URL，不会被误杀）
                if (urls.every((u) => /support_app/i.test(u))) {
                    return "拷贝漫画只返回了占位图（support_app），"
                        + "多为当前线路/地区限制，已自动换域名重试"
                }
                return ""
            }
            let r
            try {
                r = await this.getJson(basePath + "&request_id=", null,
                    { region: "0", validate })
            } catch (firstError) {
                const reqId = await this.requestId(true)
                if (!reqId) throw firstError
                r = await this.getJson(
                    basePath + `&request_id=${encodeURIComponent(reqId)}`,
                    null, { validate })
            }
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

    // loadInfo 的实际请求：1 次详情 + 每组章节分页顺序拉全
    async loadInfoUncached(id, deadline) {
        // 不先取 marketing 的 request_id：实测空 request_id 详情
        // 正常，取它最长白等 4 秒；空数据时 getJson 会自动切
        // region/域名重试。validate 保证 results 里真有 comic，
        // 否则按空数据换线路，而不是误报已下架
        const r = await this.getJson(
            `/api/v3/comic2/${encodeURIComponent(id)}?in_mainland=true`
            + `&request_id=&platform=3`,
            deadline,
            { attemptTimeoutMs: 10000,
              validate: (results) => results && results.comic
                  ? "" : "拷贝漫画返回了空数据（详情为空），已自动换线路重试" }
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
        const chapters = await this.loadChapterGroups(id, r.groups || {}, deadline)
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
    }

    // 章节按分组返回；每组分页拉全（每页 100）。分组顺序请求，
    // 避免并行请求互相触发 210 限流。
    async loadChapterGroups(comicId, groups, deadline) {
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
                const r = await this.getJson(
                    `/api/v3/comic/${encodeURIComponent(comicId)}/group/${encodeURIComponent(pathWord)}`
                    + `/chapters?limit=100&offset=${offset}&in_mainland=true`
                    + `&request_id=`,
                    deadline,
                    { attemptTimeoutMs: 10000,
                      validate: (results) => results && Array.isArray(results.list)
                          ? "" : "拷贝漫画返回了空数据（章节为空），已自动换线路重试" }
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
            type: "select",
            options: CopyManga.apiHosts.map((o) => ({ value: o.value, text: o.text })),
            default: CopyManga.defaultApiHost,
        },
        region: {
            title: "CDN 线路（大陆专线/原默认域名自动配对）",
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
