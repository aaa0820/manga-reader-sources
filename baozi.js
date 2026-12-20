/**
 * 包子漫画源（漫读自维护源库）
 *
 * 接口参考：Venera 官方源库 baozi.js v1.1.6、handahao666-boop/
 * venera_comic_source 收录 v1.2.2、keiyoushi Mihon 扩展
 * baozimanhua 核对的站点协议，2026-12-20 本机真实站点复测；
 * 本文件为重新实现的版本，未整段照抄。
 *
 * 协议要点（实测）：
 * - 站点 https://{cn|tw}.webmota.com（默认简体 cn），镜像
 *   kukuc.co / twmanga.com / dinnerku.com 同结构可用；
 *   www.baozimh.com 与简体下 baozimhcn.com / bzmgcn.com
 *   跳验证页回 403，不要作默认。完整桌面 UA 必需，简写
 *   UA 会拿到验证页（上游 v1.1.8 实测）。
 * - 首页分区 .index-recommend-items（热门漫画/推荐国漫/
 *   推荐韩漫/推荐日漫/热血漫画/最新上架/最近更新）；
 *   分类走 GET /api/bzmhq/amp_comic_list?type&region&
 *   state&filter=*&page&limit=36&language&__amp_source_origin；
 *   搜索 GET /search?q=；详情 GET /comic/{id}，章节在
 *   #chapter-items（前 24）+ #chapters_other_list（其余），
 *   href 带 section_slot/chapter_slot；阅读经
 *   /user/page_direct?comic_id&section_slot&chapter_slot
 *   跳转阅读页，长章有「下一页」分页（{s}_{c}_{p}.html）。
 * - 正文图在 s1/s2.bzcdn.net 等图床 /scomic/ 路径，路径前
 *   加 /w640 返回 webp 缩图（上游默认质量）；as.baozimh.com
 *   等多图床同路径互通（实测 206）。封面原在
 *   static-tw.baozimh.com/cover/（带 ?w=285&h=375&q=100
 *   尺寸参数，无防盗链），但该域名在用户 VPN 出口下不通
 *   （正文通、封面全空白）；实测 /cover/ 路径在正文图床
 *   as/s1|s2.bzcdn/s1|s2.baozicdn/as-rsa1-usla 上同路径
 *   互通 206（返回 webp），故封面改走正文图床。
 * - 登录 POST /api/bui/signin（multipart username/password，
 *   HTTPS），成功返回 token 写 TSID cookie；错账号回
 *   {"code":"ERR_MAIL","result":false}。游客可读实测章节
 *   （含最新章），登录只为需权限章节/书架类内容。
 *
 * 与上游源的主要差异：
 * - key 沿用官方/上游的 "baozi"：换源保留书架/进度/设置
 *   （language/domains/cdn_domains/image_quality 设置键
 *   与选项同名兼容），不能与官方/上游版同时装。
 * - 发现页过滤「推荐*」分区，只留热门漫画/热血漫画/
 *   最新上架/最近更新；广告卡（非 /comic/ 链接）过滤。
 * - 主域名错峰竞速自动切换（首选立即发、2.5 秒没回来
 *   发下一个、单请求 12 秒、总上限 25 秒），成功域名
 *   记住；403 验证页/拦截页判域名不可用自动换，404 与
 *   需登录/VIP 业务拒绝中文报错不空转域名。
 * - 分类含常用（热门/最近更新/最新上架/全部）/类型/
 *   地区/状态，分类页带地区+状态选项；排行热门漫画/
 *   最近更新/最新上架（站点无独立排行页，取首页分区与
 *   /list/new）。
 * - 详情 5 分钟缓存 + 60 秒中文超时报错；章节按
 *   section_slot/chapter_slot 解析（section=0 时章节 key
 *   与上游顺序号一致）。
 * - 阅读返回前图床大 Range（前 256KB）同时竞速探测选
 *   快（hipmh 1.0.2 教训：小请求通不代表整图下得动），
 *   按吞吐估算整图耗时、太慢判不可用，成功图床记住；
 *   手动选 CDN 也参与竞速，慢/失败自动换。带签名参数
 *   的图片地址不改写。
 * - 封面（1.0.1）：解析时先改写到正文图床（记住的成功
 *   图床优先，默认 as.baozimh.com，尺寸参数原样保留）；
 *   onThumbnailLoad 再做一次全封面共享的图床竞速探测
 *   （宿主逐张调用、Promise.all 等齐，共享同一探测避免
 *   逐张发请求），胜出图床记住 10 分钟并持久化，整页
 *   封面统一改写；全失败退回原地址。旧书架里存的
 *   static-tw 封面经 onThumbnailLoad 注册改写后也能救。
 * - 账号：源设置填包子账号邮箱+密码点「登录包子账号」
 *   （宿主无账号 UI），之后自动保持、cookie 失效自动
 *   重登；密码只存本机、只发登录接口。另声明 Venera
 *   account.login/logout 兼容。
 *
 * 未实现：收藏同步、评论（漫读宿主暂未使用）。
 */
class Baozi extends ComicSource {
    name = "包子漫画"

    key = "baozi"

    version = "1.0.1"

    minAppVersion = "1.6.0"

    url = "https://cdn.jsdelivr.net/gh/aaa0820/manga-reader-sources@main/baozi.js"

    description = "包子漫画（漫读自维护版）"

    static defaultDomain = "webmota.com"
    static domains = [
        "webmota.com", "baozimhcn.com", "kukuc.co",
        "twmanga.com", "dinnerku.com", "bzmgcn.com",
    ]
    // 自动切换候选顺序：实测可达的排前，验证页线路垫后
    static autoDomains = [
        "webmota.com", "kukuc.co", "twmanga.com",
        "dinnerku.com", "baozimhcn.com", "bzmgcn.com",
    ]
    static cdnHosts = [
        "as.baozimh.com", "s1.bzcdn.net", "s2.bzcdn.net",
        "s1.baozicdn.com", "s2.baozicdn.com",
        "as-rsa1-usla.baozicdn.com",
    ]
    // 封面原始图床（用户网络下不通，只作最后兜底候选）
    static coverOriginHost = "static-tw.baozimh.com"
    static userAgent = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) "
        + "AppleWebKit/537.36 (KHTML, like Gecko) "
        + "Chrome/119.0.0.0 Safari/537.36"
    static typeMap = [
        ["全部", "all"], ["恋爱", "lianai"], ["纯爱", "chunai"],
        ["古风", "gufeng"], ["异能", "yineng"], ["悬疑", "xuanyi"],
        ["剧情", "juqing"], ["科幻", "kehuan"], ["奇幻", "qihuan"],
        ["玄幻", "xuanhuan"], ["穿越", "chuanyue"], ["冒险", "mouxian"],
        ["推理", "tuili"], ["武侠", "wuxia"], ["格斗", "gedou"],
        ["战争", "zhanzheng"], ["热血", "rexie"], ["搞笑", "gaoxiao"],
        ["大女主", "danuzhu"], ["都市", "dushi"], ["总裁", "zongcai"],
        ["后宫", "hougong"], ["日常", "richang"], ["韩漫", "hanman"],
        ["少年", "shaonian"], ["其它", "qita"],
    ]
    static regionMap = [
        ["国漫", "cn"], ["日本", "jp"], ["韩国", "kr"], ["欧美", "en"],
    ]
    static stateMap = [["连载中", "serial"], ["已完结", "pub"]]

    init() {
        this._infoCache = new Map()
    }

    /* ---------- 设置与域名 ---------- */

    get lang() {
        return this.loadSetting("language") === "tw" ? "tw" : "cn"
    }

    // 上游规则：简体下这两条线路跳验证页，强制回默认
    normalizeDomain(raw) {
        const d = String(raw || "").trim().toLowerCase()
            .replace(/^https?:\/\//, "").replace(/\/.*$/, "")
        if (!Baozi.domains.includes(d)) return Baozi.defaultDomain
        if (this.lang === "cn"
            && (d === "baozimhcn.com" || d === "bzmgcn.com")) {
            return Baozi.defaultDomain
        }
        return d
    }

    get selectedDomain() {
        return this.normalizeDomain(this.loadSetting("domains"))
    }

    get activeDomain() {
        if (this._activeDomain
            && this._activeFor === this.selectedDomain) {
            return this._activeDomain
        }
        try {
            const last = this.loadData("_last_good_domain")
            const lastFor = this.loadData("_last_good_domain_for")
            if (Baozi.domains.includes(last)
                && lastFor === this.selectedDomain) {
                return this.normalizeDomain(last)
            }
        } catch (e) { /* 读不到就用选定域名 */ }
        return this.selectedDomain
    }

    candidateDomains() {
        return [...new Set([this.activeDomain, this.selectedDomain,
            ...Baozi.autoDomains.map((d) => this.normalizeDomain(d))])]
    }

    rememberDomain(domain) {
        this._activeDomain = domain
        this._activeFor = this.selectedDomain
        try {
            this.saveData("_last_good_domain", domain)
            this.saveData("_last_good_domain_for", this.selectedDomain)
        } catch (e) { /* 记不住不影响本次使用 */ }
    }

    baseUrlFor(domain) {
        return `https://${this.lang}.${domain}`
    }

    get baseUrl() {
        return this.baseUrlFor(this.activeDomain)
    }

    headers(referer) {
        return {
            "User-Agent": Baozi.userAgent,
            "Accept": "text/html,application/xhtml+xml,application/json,"
                + "*/*;q=0.8",
            "Accept-Language": this.lang === "tw"
                ? "zh-TW,zh;q=0.9" : "zh-CN,zh;q=0.9,zh-TW;q=0.8",
            "Referer": referer || this.baseUrl + "/",
        }
    }

    trim(v) { return String(v == null ? "" : v).trim() }

    /* ---------- 封面图床 ---------- */

    // 记住的封面图床（探测胜出/正文图床胜出时写入）
    rememberedCoverCdn() {
        if (this._goodCoverHost) return this._goodCoverHost
        try {
            const last = this.loadData("_last_good_cover_cdn")
            if (typeof last === "string" && last.includes(".")) {
                return last
            }
        } catch (e) { /* 读不到就用默认 */ }
        return ""
    }

    rememberCoverCdn(host) {
        this._goodCoverHost = host
        this._goodCoverAt = Date.now()
        try {
            this.saveData("_last_good_cover_cdn", host)
        } catch (e) { /* 记不住不影响本次使用 */ }
    }

    // 解析时封面先落到这个图床：探测/正文记住的优先，
    // 其次手动选的，最后默认 as（正文已通的同系图床）
    preferredCoverHost() {
        return this.rememberedCoverCdn() || this.rememberedCdn()
            || this.selectedCdn || Baozi.cdnHosts[0]
    }

    // 封面 URL -> {host, pathQuery}；非包子封面返回 null
    splitCover(url) {
        let u = this.trim(url).replace(/&amp;/g, "&")
        if (u.startsWith("//")) u = "https:" + u
        const m = /^https:\/\/([^/]+)(\/cover\/[^#]*)$/i.exec(u)
        if (!m) return null
        const host = m[1].toLowerCase()
        if (host !== Baozi.coverOriginHost
            && host !== "static.baozimh.com"
            && !Baozi.cdnHosts.includes(host)
            && host !== this.selectedCdn) {
            return null
        }
        return { host, pathQuery: m[2] }
    }

    // 封面改写到指定图床，路径与尺寸参数（?w=&h=&q=）原样保留
    rewriteCover(url, host) {
        const p = this.splitCover(url)
        if (!p) {
            let u = this.trim(url).replace(/&amp;/g, "&")
            if (u.startsWith("//")) u = "https:" + u
            return u
        }
        return `https://${host || this.preferredCoverHost()}${p.pathQuery}`
    }

    // 单图床封面探测：Range 前 256KB（封面通常整张下完）
    async _probeCoverHost(host, pathQuery, timeoutMs) {
        let res
        let timer
        try {
            res = await Promise.race([
                Network.get(`https://${host}${pathQuery}`, {
                    "Referer": this.baseUrl + "/",
                    "User-Agent": Baozi.userAgent,
                    "Accept": "image/avif,image/webp,image/*,*/*;q=0.8",
                    "Range": `bytes=0-${Baozi.probeBytes - 1}`,
                }),
                new Promise((_, reject) => {
                    timer = setTimeout(() => reject(new Error(
                        "封面探测超时")), timeoutMs)
                }),
            ])
        } catch (e) {
            throw e instanceof Error ? e.message : String(e)
        } finally {
            clearTimeout(timer)
        }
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
        const total = range ? Number(range[1])
            : Number(headers["content-length"]) || 0
        if (total > 0 && total <= 128
            && !pathQuery.includes("default_cover")) {
            throw "返回的是占位小图"
        }
        return host
    }

    // 选封面图床：全封面共享一次竞速探测（宿主逐张调
    // onThumbnailLoad 并等齐），胜出记住 10 分钟；全失败
    // 返回 "" 且 2 分钟内不再探，避免每页列表都等超时
    async pickCoverHost(pathQuery, originalHost) {
        if (this._goodCoverHost
            && Date.now() - (this._goodCoverAt || 0) < 10 * 60 * 1000) {
            return this._goodCoverHost
        }
        if (this._coverProbeFailedAt
            && Date.now() - this._coverProbeFailedAt < 2 * 60 * 1000) {
            return ""
        }
        if (!this._coverProbePromise) {
            const hosts = [...new Set([
                this.rememberedCoverCdn(),
                this.rememberedCdn(),
                this.selectedCdn,
                ...Baozi.cdnHosts,
                originalHost,
                Baozi.coverOriginHost,
            ].filter(Boolean))]
            this._coverProbePromise = (async () => {
                const deadline = Date.now() + 6000
                const pending = new Map()
                for (const host of hosts) {
                    const remain = deadline - Date.now()
                    const p = this._probeCoverHost(
                        host, pathQuery,
                        Math.max(1000, Math.min(5000, remain)))
                        .then(() => ({ ok: true }),
                            (e) => ({ ok: false, error: String(e) }))
                    pending.set(host, p)
                }
                while (pending.size) {
                    const racers = [...pending.entries()]
                        .map(([host, p]) => p.then((r) => ({ host, ...r })))
                    const remain = deadline - Date.now()
                    if (remain <= 0) break
                    racers.push(new Promise((resolve) =>
                        setTimeout(() => resolve({ timeout: true }),
                            remain)))
                    const r = await Promise.race(racers)
                    if (r.timeout) break
                    pending.delete(r.host)
                    if (r.ok) {
                        this.rememberCoverCdn(r.host)
                        return r.host
                    }
                }
                this._coverProbeFailedAt = Date.now()
                return ""
            })().finally(() => { this._coverProbePromise = null })
        }
        return this._coverProbePromise
    }

    /* ---------- 请求：主域名错峰竞速 ---------- */

    // 单域名尝试：validate(body, domain) 返回解析结果；
    // 抛 {message, fatal} 表示失败，fatal 不换域名。
    async _attempt(domain, path, validate, timeoutMs) {
        const url = this.baseUrlFor(domain) + path
        let res
        let timer
        try {
            res = await Promise.race([
                Network.get(url, this.headers(this.baseUrlFor(domain) + "/")),
                new Promise((_, reject) => {
                    timer = setTimeout(() => reject(new Error(
                        `连接 ${domain} 超时（${Math.round(timeoutMs / 1000)} 秒无响应）`)),
                        timeoutMs)
                }),
            ])
        } catch (e) {
            const msg = e instanceof Error ? e.message : String(e)
            throw {
                message: msg.includes(domain) ? msg
                    : `连接 ${domain} 失败：${msg}`,
                fatal: false,
            }
        } finally {
            clearTimeout(timer)
        }
        const body = typeof res.body === "string" ? res.body : ""
        if (res.status === 404) {
            throw {
                message: "内容不存在（站点返回 404），可能已下架",
                fatal: true,
            }
        }
        if (res.status === 401 || res.status === 403) {
            if (/登录|登入|VIP|付费|購買|购买|权限|權限/.test(body)
                && body.length > 2000) {
                throw {
                    message: "该内容需要登录或 VIP 权限（站点返回 "
                        + res.status + "），可在源设置里登录包子账号后重试",
                    fatal: true,
                }
            }
            throw {
                message: `域名 ${domain} 拒绝访问（HTTP ${res.status}，`
                    + "多为验证页或当前网络地区限制）",
                fatal: false,
            }
        }
        if (res.status === 429 || res.status >= 500) {
            throw {
                message: `域名 ${domain} 返回 HTTP ${res.status}`,
                fatal: false,
            }
        }
        if (res.status !== 200) {
            throw {
                message: `站点返回 HTTP ${res.status}`,
                fatal: res.status < 500,
            }
        }
        if (/Just a moment|Attention Required|人机验证|人機驗證|请完成验证|請完成驗證/
            .test(body.slice(0, 4000))) {
            throw {
                message: `域名 ${domain} 返回了验证页`,
                fatal: false,
            }
        }
        return validate(body, domain)
    }

    // 取页面/API：错峰竞速，先拿到有效数据者胜，成功记住域名
    async getPage(path, validate) {
        const domains = this.candidateDomains()
        const deadline = Date.now() + 25000
        let lastError = null
        let fatalError = null
        const attempt = async (domain) => {
            const remain = deadline - Date.now()
            if (remain <= 0) throw { message: "请求超时", fatal: false }
            const data = await this._attempt(
                domain, path, validate, Math.min(12000, remain))
            this.rememberDomain(domain)
            return data
        }
        const pending = new Map()
        let started = 0
        const startNext = () => {
            if (started >= domains.length) return false
            const domain = domains[started++]
            const p = attempt(domain).then(
                (data) => ({ ok: true, data }),
                (e) => ({ ok: false, error: e }))
            pending.set(domain, p)
            return true
        }
        startNext()
        while (pending.size) {
            const racers = [...pending.entries()].map(([domain, p]) =>
                p.then((r) => ({ domain, ...r })))
            if (started < domains.length) {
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
            pending.delete(r.domain)
            if (r.ok) return r.data
            if (r.error && r.error.fatal) { fatalError = r.error; break }
            lastError = r.error
            if (!pending.size) startNext()
        }
        if (fatalError) throw fatalError.message
        const tried = Math.max(started, 1)
        const detail = lastError && lastError.message
            ? `（${lastError.message}）` : ""
        throw `包子漫画加载失败${detail}：已自动尝试 ${tried} 个域名仍失败，`
            + "可能是当前网络地区被限制或站点临时故障，"
            + "可关 VPN/换地区节点后重试"
    }

    invalidPage(domain, what) {
        return {
            message: `域名 ${domain} 返回的${what}无法识别，`
                + "可能是拦截页或站点改版",
            fatal: false,
        }
    }

    /* ---------- 列表解析 ---------- */

    comicIdFromHref(href) {
        const m = /\/comic\/([a-z0-9_-]+)/i.exec(String(href || ""))
        return m ? m[1] : ""
    }

    parseCard(card) {
        if (!card) return null
        const link = card.querySelector("a")
        const id = this.comicIdFromHref(
            link && link.attributes && link.attributes.href)
        const titleEl = card.querySelector("h3")
        const title = this.trim(titleEl && titleEl.text)
        if (!id || !title || /广告|廣告/.test(title)) return null
        const img = card.querySelector("amp-img")
            || card.querySelector("img")
        const cover = this.rewriteCover(this.trim(img && img.attributes
            && (img.attributes.src || img.attributes["data-src"])))
        const tags = card.querySelectorAll("div.tabs > span")
            .map((e) => this.trim(e.text)).filter(Boolean)
        const small = card.querySelector("small")
        return new Comic({
            id,
            title,
            cover,
            tags,
            description: this.trim(small && small.text),
        })
    }

    parseCards(doc) {
        const out = []
        const seen = new Set()
        for (const card of doc.querySelectorAll("div.comics-card")) {
            const c = this.parseCard(card)
            if (c && !seen.has(c.id)) { seen.add(c.id); out.push(c) }
        }
        return out
    }

    // 首页分区：{标题: Comic[]}，过滤「推荐*」
    parseHomeSections(body, domain) {
        const doc = new HtmlDocument(body)
        try {
            const out = {}
            for (const part of doc.querySelectorAll(
                ".index-recommend-items")) {
                const titleEl = part.querySelector(".catalog-title")
                const title = this.trim(titleEl && titleEl.text)
                if (!title || title.includes("推荐")
                    || title.includes("推薦")) continue
                const comics = []
                const seen = new Set()
                for (const card of part.querySelectorAll(
                    "div.comics-card")) {
                    const c = this.parseCard(card)
                    if (c && !seen.has(c.id)) {
                        seen.add(c.id); comics.push(c)
                    }
                }
                if (comics.length) out[title] = comics
            }
            if (!Object.keys(out).length) {
                throw this.invalidPage(domain, "首页")
            }
            return out
        } finally {
            doc.dispose()
        }
    }

    async loadHomeSections() {
        return this.getPage("/", (body, domain) =>
            this.parseHomeSections(body, domain))
    }

    /* ---------- 发现页 ---------- */

    explore = [
        {
            title: "包子漫画",
            type: "singlePageWithMultiPart",
            load: async () => {
                const sections = await this.loadHomeSections()
                const out = {}
                for (const [title, comics] of Object.entries(sections)) {
                    out[title] = comics.slice(0, 12)
                }
                return out
            },
        },
    ]

    /* ---------- 分类与排行 ---------- */

    category = {
        title: "包子漫画",
        enableRankingPage: true,
        parts: [
            {
                name: "常用",
                type: "fixed",
                categories: ["热门漫画", "最近更新", "最新上架", "全部漫画"],
                categoryParams: [
                    "section:hot", "section:updated",
                    "section:new", "type:all",
                ],
                itemType: "category",
            },
            {
                name: "类型",
                type: "fixed",
                categories: Baozi.typeMap.map((e) => e[0]),
                categoryParams: Baozi.typeMap.map((e) => "type:" + e[1]),
                itemType: "category",
            },
            {
                name: "地区",
                type: "fixed",
                categories: Baozi.regionMap.map((e) => e[0]),
                categoryParams: Baozi.regionMap.map(
                    (e) => "region:" + e[1]),
                itemType: "category",
            },
            {
                name: "状态",
                type: "fixed",
                categories: Baozi.stateMap.map((e) => e[0]),
                categoryParams: Baozi.stateMap.map(
                    (e) => "state:" + e[1]),
                itemType: "category",
            },
        ],
    }

    parseJsonComic(e) {
        if (!e || !e.comic_id || !e.name) return null
        return new Comic({
            id: String(e.comic_id),
            title: this.trim(e.name),
            subTitle: this.trim(e.author),
            cover: e.topic_img
                ? `https://${this.preferredCoverHost()}`
                    + `/cover/${e.topic_img}?w=285&h=375&q=100`
                : "",
            tags: Array.isArray(e.type_names) ? e.type_names : [],
        })
    }

    async loadCategoryApi(type, region, state, page) {
        const p = Math.max(1, page || 1)
        return this.getPage(
            `/api/bzmhq/amp_comic_list?type=${encodeURIComponent(type)}`
            + `&region=${encodeURIComponent(region)}`
            + `&state=${encodeURIComponent(state)}`
            + `&filter=%2a&page=${p}&limit=36&language=${this.lang}`
            + `&__amp_source_origin=${encodeURIComponent(this.baseUrl)}`,
            (body, domain) => {
                let json
                try {
                    json = JSON.parse(body)
                } catch (e) {
                    throw this.invalidPage(domain, "分类接口")
                }
                if (!json || !Array.isArray(json.items)) {
                    const msg = json && (json.message || json.msg)
                    throw {
                        message: "分类接口返回异常"
                            + (msg ? `（${msg}）` : ""),
                        fatal: false,
                    }
                }
                const comics = json.items
                    .map((e) => this.parseJsonComic(e)).filter(Boolean)
                return {
                    comics,
                    maxPage: json.next ? p + 1 : p,
                }
            })
    }

    async loadSection(name, page) {
        const p = Math.max(1, page || 1)
        if (name === "new") {
            const comics = await this.getPage("/list/new",
                (body, domain) => {
                    const doc = new HtmlDocument(body)
                    try {
                        const list = this.parseCards(doc)
                        if (!list.length) {
                            throw this.invalidPage(domain, "最新上架页")
                        }
                        return list
                    } finally {
                        doc.dispose()
                    }
                })
            return { comics, maxPage: p }
        }
        const sections = await this.loadHomeSections()
        const wanted = name === "hot" ? "热门漫画" : "最近更新"
        const comics = sections[wanted]
            || sections[name === "hot" ? "熱門漫畫" : "最近更新"]
            || []
        if (!comics.length) {
            throw `首页没有「${wanted}」分区，站点可能已改版`
        }
        return { comics, maxPage: p }
    }

    categoryComics = {
        load: async (category, param, options, page) => {
            const p = Math.max(1, page || 1)
            const s = this.trim(param)
            const optRegion = (options && options[0]) || "all"
            const optState = (options && options[1]) || "all"
            let m
            if ((m = /^section:(hot|updated|new)$/.exec(s))) {
                return this.loadSection(m[1], p)
            }
            if ((m = /^type:([a-z]+)$/.exec(s))) {
                return this.loadCategoryApi(
                    m[1], optRegion, optState, p)
            }
            if ((m = /^region:(cn|jp|kr|en)$/.exec(s))) {
                return this.loadCategoryApi("all", m[1], optState, p)
            }
            if ((m = /^state:(serial|pub)$/.exec(s))) {
                return this.loadCategoryApi("all", optRegion, m[1], p)
            }
            // 上游旧参数（裸类型值）兼容
            if (/^[a-z]+$/.test(s)
                && Baozi.typeMap.some((e) => e[1] === s)) {
                return this.loadCategoryApi(s, optRegion, optState, p)
            }
            const byName = Baozi.typeMap.find((e) => e[0] === category)
            if (byName) {
                return this.loadCategoryApi(
                    byName[1], optRegion, optState, p)
            }
            throw `包子漫画不支持分类「${category}」`
        },
        optionList: [
            {
                options: [
                    "all-全部地区", "cn-国漫", "jp-日本",
                    "kr-韩国", "en-欧美",
                ],
            },
            {
                options: ["all-全部状态", "serial-连载中", "pub-已完结"],
            },
        ],
        ranking: {
            options: [
                "hot-热门漫画",
                "updated-最近更新",
                "new-最新上架",
            ],
            load: async (option, page) => {
                const name = ["hot", "updated", "new"].includes(option)
                    ? option : "hot"
                return this.loadSection(name, Math.max(1, page || 1))
            },
        },
    }

    /* ---------- 搜索 ---------- */

    search = {
        load: async (keyword, options, page) => {
            const kw = this.trim(keyword)
            if (!kw) throw "请输入搜索关键词"
            const comics = await this.getPage(
                `/search?q=${encodeURIComponent(kw)}`,
                (body, domain) => {
                    const doc = new HtmlDocument(body)
                    try {
                        const list = this.parseCards(doc)
                        // 无结果是合法空列表：页面得像搜索页，
                        // 否则按拦截页换域名
                        if (!list.length
                            && !/search|搜索|搜尋/.test(body.slice(0, 8000))) {
                            throw this.invalidPage(domain, "搜索页")
                        }
                        return list
                    } finally {
                        doc.dispose()
                    }
                })
            return { comics, maxPage: 1 }
        },
        optionList: [],
    }

    /* ---------- 详情与章节 ---------- */

    comic = {
        loadInfo: async (id) => {
            const key = this.comicIdFromHref("/comic/" + id) || this.trim(id)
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
                            "包子漫画详情加载超时（60 秒）：多半是站点"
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
            const m = /^(?:(\d+)[_:/-])?(\d+)$/.exec(this.trim(epId))
            if (!m || !/^[a-z0-9_-]+$/i.test(id)) {
                throw "无法解析章节编号，请从详情页重新打开这一话"
            }
            const section = Number(m[1] || 0)
            const chapter = Number(m[2])
            await this.ensureLogin()
            const path = "/user/page_direct?comic_id="
                + encodeURIComponent(id)
                + `&section_slot=${section}&chapter_slot=${chapter}`
            const images = []
            const seen = new Set()
            let nextPath = path
            let page = 1
            let total = null
            while (nextPath) {
                if (page > 200) {
                    throw "包子漫画章节分页异常（超过 200 页），"
                        + "未返回不完整章节，请刷新重试"
                }
                const parsed = await this.getPage(nextPath,
                    (body, domain) => this.parseChapterPage(body, domain))
                if (parsed.total != null) {
                    if (total != null && total !== parsed.total) {
                        throw "包子漫画章节分页总数变化，请重开这一话"
                    }
                    total = parsed.total
                }
                let added = 0
                for (const url of parsed.images) {
                    if (seen.has(url)) continue
                    seen.add(url)
                    images.push(url)
                    added++
                }
                if (!added) {
                    throw "包子漫画这一话分页为空或重复，"
                        + "未返回不完整章节，请刷新重试"
                }
                nextPath = parsed.nextPath
                page++
            }
            if (!images.length) {
                throw "这一话没有返回图片，可能是需要登录/VIP、"
                    + "已下架或站点改版"
            }
            return { images: await this.rewriteImages(images) }
        },

        // 封面改写到竞速胜出的正文图床（static-tw 在部分
        // 网络下不通）；探测全失败退回原地址
        onThumbnailLoad: async (url) => {
            const headers = {
                "Referer": this.baseUrl + "/",
                "User-Agent": Baozi.userAgent,
            }
            const p = this.splitCover(url)
            if (!p) return { url, headers }
            const host = await this.pickCoverHost(p.pathQuery, p.host)
            return {
                url: host
                    ? `https://${host}${p.pathQuery}`
                    : `https://${p.host}${p.pathQuery}`,
                headers,
            }
        },
        onImageLoad: async (url) => ({
            url,
            headers: {
                "Referer": this.baseUrl + "/",
                "User-Agent": Baozi.userAgent,
                "Accept": "image/avif,image/webp,image/*,*/*;q=0.8",
            },
        }),

        onClickTag: (namespace, tag) => {
            return { action: "search", keyword: tag, param: null }
        },
    }

    parseChapterPage(body, domain) {
        const doc = new HtmlDocument(body)
        try {
            const images = []
            const seen = new Set()
            for (const node of doc.querySelectorAll(
                ".comic-contain .comic-contain__item")) {
                let url = this.trim(node.attributes
                    && (node.attributes["data-src"]
                        || node.attributes.src))
                if (url.startsWith("//")) url = "https:" + url
                if (!/^https:\/\//i.test(url)) continue
                // 广告/占位图过滤
                if (/default_cover|div_top_ads|\/ads?\//i.test(url)) {
                    continue
                }
                if (seen.has(url)) continue
                seen.add(url)
                images.push(url)
            }
            if (!images.length) {
                if (/需要登录|需要登入|登录后|登入後|VIP|付费|付費|购买|購買|下載APP|下载APP|下载包子/
                    .test(body)) {
                    throw {
                        message: "这一话需要登录或 VIP 权限，"
                            + "可在源设置里登录包子账号后重试；"
                            + "已登录仍不行多半是付费章节",
                        fatal: true,
                    }
                }
                throw this.invalidPage(domain, "阅读页")
            }
            let nextPath = null
            for (const a of doc.querySelectorAll("a[href]")) {
                if (!/^(?:点击进入|點擊進入)?(?:下一页|下一頁|下页|下頁)$/
                    .test(this.trim(a.text))) continue
                const href = this.trim(a.attributes.href)
                const m = /^(?:https?:\/\/[^/]+)?(\/comic\/chapter\/[^?#]+)/
                    .exec(href)
                if (m) { nextPath = m[1]; break }
            }
            const titleEl = doc.querySelector("title")
            const counter = /[（(](\d+)\s*\/\s*(\d+)[)）]/
                .exec(titleEl ? titleEl.text : "")
            return {
                images,
                nextPath,
                total: counter ? Number(counter[2]) : null,
            }
        } finally {
            doc.dispose()
        }
    }

    async loadInfoUncached(id) {
        return this.getPage(`/comic/${encodeURIComponent(id)}`,
            (body, domain) => this.parseDetail(body, domain, id))
    }

    parseDetail(body, domain, id) {
        const doc = new HtmlDocument(body)
        try {
            const titleEl = doc.querySelector("h1.comics-detail__title")
            const title = this.trim(titleEl && titleEl.text)
            if (!title) throw this.invalidPage(domain, "详情页")
            let cover = ""
            for (const img of doc.querySelectorAll("amp-img")) {
                const src = this.trim(img.attributes
                    && (img.attributes.src || img.attributes["data-src"]))
                if (src.includes("/cover/")) { cover = src; break }
            }
            cover = this.rewriteCover(cover)
            const authorEl = doc.querySelector(".comics-detail__author")
            const author = this.trim(authorEl && authorEl.text)
            const tags = doc.querySelectorAll("div.tag-list > span")
                .map((e) => this.trim(e.text)).filter(Boolean)
            const descEl = doc.querySelector("p.comics-detail__desc")
            const description = this.trim(descEl && descEl.text)
            const updateEl = doc.querySelector(
                "div.supporting-text em")
            let updateTime = this.trim(updateEl && updateEl.text)
                .replace(/[()（）]/g, "")
                .replace(/年/g, "-").replace(/月/g, "-")
                .replace(/日/g, "")
            const chapters = new Map()
            const collect = (root) => {
                if (!root) return
                for (const a of root.querySelectorAll(
                    "div.comics-chapters > a")) {
                    const href = this.trim(
                        a.attributes && a.attributes.href)
                    const m = /section_slot=(\d+)&(?:amp;)?chapter_slot=(\d+)/
                        .exec(href.replace(/&amp;/g, "&"))
                    if (!m) continue
                    const section = Number(m[1])
                    const chapter = Number(m[2])
                    const epId = section === 0
                        ? String(chapter) : `${section}_${chapter}`
                    if (chapters.has(epId)) continue
                    const span = a.querySelector("span")
                    chapters.set(epId,
                        this.trim(span && span.text) || "章节")
                }
            }
            collect(doc.querySelector("#chapter-items"))
            collect(doc.querySelector("#chapters_other_list"))
            if (!chapters.size) collect(doc)
            if (!chapters.size) {
                throw {
                    message: "这部漫画暂无可读章节，"
                        + "可能是未上架、需登录或站点改版",
                    fatal: true,
                }
            }
            const tagMap = {}
            if (author) tagMap["作者"] = [author]
            if (tags.length) tagMap["标签"] = tags
            tagMap["章节"] = [`共 ${chapters.size} 话`]
            return new ComicDetails({
                title,
                cover,
                description,
                tags: tagMap,
                chapters,
                updateTime: updateTime || undefined,
                subId: id,
            })
        } finally {
            doc.dispose()
        }
    }

    /* ---------- 图片图床竞速 ---------- */

    get selectedCdn() {
        const v = this.trim(this.loadSetting("cdn_domains"))
        return v || ""
    }

    get imageQuality() {
        const v = this.loadSetting("image_quality")
        return v === "" || v === "/w640" ? v : "/w640"
    }

    // 图片 URL -> {host, path}；带签名参数的返回 null 不改写
    splitImage(url) {
        if (/[?#]/.test(url)) return null
        const m = /^https:\/\/([^/]+)(\/.*)$/i.exec(url)
        if (!m) return null
        const path = m[2].replace(/^\/w\d+(?=\/)/, "")
        if (!path.startsWith("/scomic/")) return null
        return { host: m[1].toLowerCase(), path }
    }

    rememberedCdn() {
        const key = this.selectedCdn + "|" + this.imageQuality
        if (this._goodCdn && this._goodCdnFor === key) {
            return this._goodCdn
        }
        try {
            const last = this.loadData("_last_good_cdn")
            const lastFor = this.loadData("_last_good_cdn_for")
            if (typeof last === "string" && last.includes(".")
                && lastFor === key) {
                return last
            }
        } catch (e) { /* 读不到就重新探测 */ }
        return ""
    }

    rememberCdn(host) {
        this._goodCdn = host
        this._goodCdnFor = this.selectedCdn + "|" + this.imageQuality
        this._goodCdnAt = Date.now()
        // 正文图床已实测可达，封面同路径互通，一并记住
        this.rememberCoverCdn(host)
        try {
            this.saveData("_last_good_cdn", host)
            this.saveData("_last_good_cdn_for", this._goodCdnFor)
        } catch (e) { /* 记不住不影响本次使用 */ }
    }

    candidateCdns(originalHost) {
        return [...new Set([
            this.selectedCdn,
            ...Baozi.cdnHosts,
            originalHost,
        ].filter(Boolean))]
    }

    // 单图床探测：首图大 Range（前 256KB）模拟整图下载，
    // 按吞吐估算整图耗时，超安全线判不可用（hipmh 教训）
    static probeBytes = 262144
    static probeMaxFullMs = 18000

    async _probeCdn(host, path, timeoutMs) {
        let res
        let timer
        const startedAt = Date.now()
        try {
            res = await Promise.race([
                Network.get(`https://${host}${this.imageQuality}${path}`, {
                    "Referer": this.baseUrl + "/",
                    "User-Agent": Baozi.userAgent,
                    "Accept": "image/avif,image/webp,image/*,*/*;q=0.8",
                    "Range": `bytes=0-${Baozi.probeBytes - 1}`,
                }),
                new Promise((_, reject) => {
                    timer = setTimeout(() => reject(new Error(
                        `下载校验量超时（${Math.round(timeoutMs / 1000)} 秒未下完 `
                        + `${Math.round(Baozi.probeBytes / 1024)}KB）`)),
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
            if (estFullMs > Baozi.probeMaxFullMs) {
                throw `下载太慢（${Math.round(received / 1024)}KB 用了 `
                    + `${(elapsed / 1000).toFixed(1)} 秒，整图预计 `
                    + `${Math.round(estFullMs / 1000)} 秒）`
            }
        } else if (!total && received > 0
            && received < Baozi.probeBytes
            && received / elapsed < 16) {
            throw `下载太慢（吞吐约 ${Math.round(received / elapsed)}KB/s）`
        }
        return host
    }

    async pickCdn(firstPath, originalHost) {
        const hosts = this.candidateCdns(originalHost)
        const remembered = this.rememberedCdn()
        if (remembered && this._goodCdn === remembered
            && Date.now() - (this._goodCdnAt || 0) < 10 * 60 * 1000) {
            return remembered
        }
        const deadline = Date.now() + 10000
        const errors = []
        const pending = new Map()
        for (const host of hosts) {
            const remain = deadline - Date.now()
            const p = this._probeCdn(
                host, firstPath, Math.max(1000, Math.min(8000, remain)))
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
                this.rememberCdn(r.host)
                return r.host
            }
            errors.push(`${r.host} ${r.error}`)
        }
        throw "包子漫画图片加载失败：已自动尝试 "
            + `${hosts.length} 个图床均不可用`
            + (errors.length ? `（${errors.join("；")}）` : "")
            + "。多半是当前 VPN 出口拦截或拖慢了图床，"
            + "可换地区节点或关 VPN 后重试"
    }

    async rewriteImages(images) {
        const parts = images.map((u) => this.splitImage(u))
        const first = parts.find(Boolean)
        if (!first) return images
        const host = await this.pickCdn(first.path, first.host)
        return images.map((url, i) => {
            const p = parts[i]
            if (!p) return url
            return `https://${host}${this.imageQuality}${p.path}`
        })
    }

    /* ---------- 账号登录 ---------- */

    async login(username, password) {
        const user = this.trim(username
            || this.loadSetting("accountUsername"))
        const pwd = password != null ? String(password)
            : String(this.loadSetting("accountPassword") || "")
        if (!user || !pwd) {
            throw "请先在源设置里填写包子账号邮箱和密码"
        }
        if (this._loginBusy) throw "正在登录，请稍候"
        this._loginBusy = true
        try {
            const boundary = "----WebKitFormBoundaryFUNUxpOwyUaDop8s"
            const body = `--${boundary}\r\n`
                + 'Content-Disposition: form-data; name="username"\r\n\r\n'
                + user + `\r\n--${boundary}\r\n`
                + 'Content-Disposition: form-data; name="password"\r\n\r\n'
                + pwd + `\r\n--${boundary}--\r\n`
            let lastError = null
            for (const domain of this.candidateDomains()) {
                const origin = this.baseUrlFor(domain)
                let res
                try {
                    res = await Network.post(
                        origin + "/api/bui/signin",
                        {
                            "User-Agent": Baozi.userAgent,
                            "Referer": origin + "/",
                            "content-type": "multipart/form-data; "
                                + `boundary=${boundary}`,
                        },
                        body)
                } catch (e) {
                    lastError = e
                    continue
                }
                if (res.status >= 500 || res.status === 403
                    || res.status === 429) {
                    lastError = new Error(
                        `域名 ${domain} 返回 HTTP ${res.status}`)
                    continue
                }
                let json = null
                try { json = JSON.parse(res.body) } catch (e) { /* 非 JSON */ }
                const token = json && typeof json.data === "string"
                    ? json.data : ""
                if (res.status === 200 && token) {
                    // 每个候选域名都种 cookie，自动切换后仍登录
                    for (const d of this.candidateDomains()) {
                        try {
                            Network.setCookies(this.baseUrlFor(d), [
                                new Cookie({
                                    name: "TSID",
                                    value: token,
                                    domain: d,
                                }),
                            ])
                        } catch (e) { /* 单域名种不上不影响登录 */ }
                    }
                    this.rememberDomain(domain)
                    try { this.deleteData("_logged_out") } catch (e) {}
                    return "ok"
                }
                const code = json && json.code ? String(json.code) : ""
                throw "包子登录失败"
                    + (code ? `（服务器提示：${code}）` : "")
                    + "：请确认账号邮箱和密码正确"
                    + "（没账号先在包子官网注册）"
            }
            throw "包子登录失败：已自动尝试多个域名仍连不上"
                + (lastError
                    ? `（${lastError.message || lastError}）` : "")
                + "，可换地区节点或关 VPN 后重试"
        } finally {
            this._loginBusy = false
        }
    }

    logout() {
        for (const d of this.candidateDomains()) {
            try {
                Network.deleteCookies(this.baseUrlFor(d))
            } catch (e) { /* 忽略 */ }
        }
        try { this.saveData("_logged_out", "1") } catch (e) {}
    }

    // 填了账号密码且没主动退出、cookie 又不在时自动登录；
    // 失败不拦游客阅读（需权限章节会再给中文报错）
    async ensureLogin() {
        const user = this.trim(this.loadSetting("accountUsername"))
        const pwd = String(this.loadSetting("accountPassword") || "")
        if (!user || !pwd) return
        try {
            if (this.loadData("_logged_out")) return
            const cookies = Network.getCookies(this.baseUrl)
            if (Array.isArray(cookies)
                && cookies.some((c) => c.name === "TSID" && c.value)) {
                return
            }
        } catch (e) { /* 查不到就尝试登录 */ }
        try {
            await this.login(user, pwd)
        } catch (e) { /* 游客先行 */ }
    }

    account = {
        login: async (account, password) => {
            await this.login(account, password)
            return "ok"
        },
        logout: () => this.logout(),
        get registerWebsite() {
            return "https://cn.webmota.com/user/signup"
        },
    }

    /* ---------- 链接识别与设置 ---------- */

    link = {
        domains: [
            "webmota.com", "kukuc.co", "twmanga.com",
            "dinnerku.com", "baozimh.com", "baozimhcn.com",
            "bzmgcn.com",
        ],
        linkToId: (url) => {
            const id = this.comicIdFromHref(url)
            return id || null
        },
    }

    settings = {
        language: {
            title: "简繁切换",
            type: "select",
            options: [
                { value: "cn", text: "简体" },
                { value: "tw", text: "繁體" },
            ],
            default: "cn",
        },
        domains: {
            title: "主域名（失败自动切换）",
            type: "select",
            options: [
                { value: "webmota.com", text: "webmota.com（默认）" },
                { value: "kukuc.co", text: "kukuc.co" },
                { value: "twmanga.com", text: "twmanga.com" },
                { value: "dinnerku.com", text: "dinnerku.com" },
                {
                    value: "baozimhcn.com",
                    text: "baozimhcn.com（繁体线路，简体自动用默认）",
                },
                {
                    value: "bzmgcn.com",
                    text: "bzmgcn.com（繁体线路，简体自动用默认）",
                },
            ],
            default: "webmota.com",
        },
        cdn_domains: {
            title: "图片图床（正文/封面，不可达自动换）",
            type: "select",
            options: [
                { value: "", text: "自动（竞速选快，推荐）" },
                { value: "as.baozimh.com", text: "as.baozimh.com 优先" },
                { value: "s1.bzcdn.net", text: "s1.bzcdn.net 优先" },
                { value: "s2.bzcdn.net", text: "s2.bzcdn.net 优先" },
                {
                    value: "as-rsa1-usla.baozicdn.com",
                    text: "as-rsa1-usla.baozicdn.com 优先",
                },
                {
                    value: "ascn-a3.bzcdn.net",
                    text: "ascn-a3.bzcdn.net 优先",
                },
                {
                    value: "asgb-a3.bzcdn.net",
                    text: "asgb-a3.bzcdn.net 优先",
                },
                { value: "s1.baozicdn.com", text: "s1.baozicdn.com 优先" },
            ],
            default: "",
        },
        image_quality: {
            title: "图片质量",
            type: "select",
            options: [
                { value: "/w640", text: "640p（默认，快）" },
                { value: "", text: "原图" },
            ],
            default: "/w640",
        },
        accountUsername: {
            title: "包子账号邮箱（选填）",
            type: "input",
            default: "",
            description: "游客可读大部分章节；需登录/VIP 章节填"
                + "官方账号邮箱和密码后点「登录包子账号」。",
        },
        accountPassword: {
            title: "包子账号密码（选填）",
            type: "input",
            default: "",
            description: "只存本机、只发包子 HTTPS 登录接口。",
        },
        loginAccount: {
            title: "登录包子账号",
            type: "callback",
            buttonText: "登录",
            callback: async () => {
                await this.login()
                UI.showMessage("包子漫画登录成功")
            },
        },
        logoutAccount: {
            title: "退出包子登录",
            type: "callback",
            buttonText: "退出",
            callback: () => {
                this.logout()
                UI.showMessage("已退出包子登录")
            },
        },
    }
}
