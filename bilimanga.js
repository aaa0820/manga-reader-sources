/**
 * 哔哩漫画源（漫读自维护源库）
 *
 * 站点 www.bilimanga.net（与官方哔哩哔哩漫画无关）。
 * 接口参考：上游 Venera 收录源 bilimanga.js v1.3.1
 * （handahao666-boop/venera_comic_source，key=bilimanga；
 * Venera 官方源库 venera-app/venera-configs 无此源）、
 * keiyoushi Mihon 扩展 zh/bilimanga（versionCode 18，
 * ContentWarning.MIXED）核对的站点协议，2026-12-20
 * 本机真实站点复测；本文件为重新实现的版本，未整段照抄。
 * 站点含成人向题材（keiyoushi 标 MIXED、Aidoku 标
 * 17+/NSFW），故声明 isAdult。
 *
 * 协议要点（实测）：
 * - 域名 www.bilimanga.net（默认）/ bilimanga.net /
 *   www.bilicomic.net / bilicomic.net，后三者 302 回
 *   www.bilimanga.net，同站可作自动切换候选。站点在
 *   Cloudflare 后，完整移动端 UA + Client Hints 必需；
 *   阅读页还必须带 night cookie（任意值）+ Accept 头，
 *   否则只回「章节不支持桌面电脑端」占位页、无图；
 *   桌面 UA + Accept-Language 含 zh-CN/zh-Hans（或缺
 *   AL）同样回桌面页，移动 UA 则不受语言影响（本地
 *   矩阵实测）。非 www 域名 302 回 www 时宿主可能丢
 *   Cookie 头，故阅读页不接受无图桌面页为成功：多
 *   组合顺序重试（显式 night cookie/cache-time:no/
 *   桌面 UA+zh-TW/换域名），解析出图片才算成功。
 * - 排行 GET /top/{weekvisit|monthvisit|lastupdate|
 *   postdate|goodnum|newhot|weekflower|monthflower|
 *   weekegg|monthegg}/1.html（50 本/页）；分类 GET
 *   /filter/{sort}_{theme}_{status}_{anime}_{region}_
 *   {type}_{time}_{novel}_{page}_0_0_0.html（30 本/页，
 *   theme 1..69，参数序与 keiyoushi Filters 一致）。
 * - 详情 GET /detail/{id}.html，目录 GET
 *   /read/{id}/catalog（li.chapter-li，含 javascript:
 *   cid(1) 隐藏章链接，真实章 id 只能从相邻章阅读页
 *   ReadParams 的 url_next/url_previous 取），阅读
 *   GET /read/{id}/{chapterId}.html，#acontentz 下
 *   img.imagecontent 的 data-src 为正文图，页序被站点
 *   脚本（json2.js 之后的 /themes/mobile/js/*.js，
 *   JIEQI_READER_RULES 标记段）打乱，须按规则还原；
 *   本源只解析脚本里的整数参数做等价洗牌，绝不执行
 *   网页脚本。ReadParams.chapterisvip 标记 VIP 章。
 * - 正文图在 i.motiezw.com（/img/{hash}.avif 为主，
 *   只有 AVIF 一种格式，设备解不了 AVIF 时源内无解），
 *   无其它同路径互通图床（img/pic/cdn.motiezw.com
 *   实测断连，站点域名 /img/ 路径 404）；图片请求
 *   Accept-Language 不含 zh 必 403（Cloudflare 拦截页，
 *   2026-12-20 矩阵实测），真机带 zh 仍 403 时探测
 *   自动换 4 套 headers 组合重试并记住胜出组合。封面在
 *   站点域名 /files/cartoon/image/...（各域名同路径
 *   互通 206）或 i.motiezw.com/cover/...。
 * - 搜索：POST /search.html + searchkey，提交前走
 *   search_guard 三步换票（壳页→css→js→redeem）；
 *   2026-12-20 本机实测 guard 不再下发 cookie、搜索
 *   直接回图片验证码页（通过后 30 分钟免验证）。
 *   漫读宿主 UI.showInputDialog 未实现，源内无法弹
 *   验证码输入，触发时给中文说明，不静默空结果；
 *   用户网络未触发验证码时搜索可正常用。唯一命中时
 *   站点 302 到详情页，源内还原成一条结果。分页
 *   GET /search/{关键词}_{page}.html。
 * - 登录 POST /login.php?do=submit（username/password/
 *   act=login/usecookie，HTTPS，表单无验证码实测），
 *   错账号回 .aui-ver-form 错误页带服务器提示；
 *   游客可读实测章节（含隐藏章），登录只为 VIP 章。
 *
 * 与上游源的主要差异：
 * - key 沿用上游的 "bilimanga"：换源保留书架/进度，
 *   不能与上游版同时装。名称用简体「哔哩漫画」。
 * - 发现页走排行分区（周点击榜/最近更新/最新入库/
 *   收藏榜/新书榜），无「推荐」分区（月/周推荐榜
 *   不收），广告卡（非 /detail/ 链接）过滤。
 * - 主域名错峰竞速自动切换（首选立即发、2.5 秒没
 *   回来发下一个、单请求 12 秒、总上限 25 秒），
 *   成功域名记住；403 验证页/拦截页判域名不可用
 *   自动换，404/不存在/VIP/登录等业务拒绝中文报错
 *   带服务器提示，不空转域名。
 * - 分类含常用（排序榜）/主题（69）/类型/地区/状态，
 *   分类页带排序选项；排行页 10 种榜单。
 * - 详情 5 分钟缓存 + 60 秒中文超时报错；目录隐藏章
 *   编码为「相邻章id~next/prev」，读时经相邻章
 *   ReadParams 解析真实章 id（上游直接漏掉隐藏章）。
 * - 阅读返回前正文图床大 Range（前 256KB）探测校验
 *   可达与吞吐（hipmh 1.0.2/baozi 1.0.1 教训），
 *   太慢/不可达中文报错，成功图床记住；封面走站点
 *   域名大 Range 同时竞速选快并记住，整页封面统一
 *   改写到胜出域名，全失败退回原地址。
 * - 账号：源设置填哔哩漫画账号+密码点「登录哔哩
 *   漫画账号」（宿主无账号 UI），之后自动保持、
 *   cookie 失效自动重登、退出后不自动；密码只存
 *   本机、只发站点 HTTPS 登录接口。另声明 Venera
 *   account.login/logout 兼容（上游的 WebView 登录
 *   漫读宿主不支持，未声明）。
 * - 图片代理（v1.0.2）：真机 4 套 headers 组合全
 *   403，坐实用户 VPN 出口被 i.motiezw.com 按 IP
 *   拦、源侧换头救不了。源设置「图片代理地址」填
 *   自建代理（默认空=直连，支持 {url} 占位符与
 *   前缀拼接两种写法），正文/封面优先探测代理、
 *   失败回退直连组合，胜出路径记住；代理请求仍带
 *   中文语言头。仓库 proxy-example/worker.js 附
 *   Cloudflare Worker 示例（只转发哔哩图床/站点
 *   域名，防 SSRF/滥用），源内不硬编码任何个人
 *   域名。
 *
 * 未实现：收藏同步、评论、搜索验证码输入（宿主不支持）。
 */
class BiliManga extends ComicSource {
    name = "哔哩漫画"

    key = "bilimanga"

    version = "1.0.5"

    minAppVersion = "1.6.0"

    isAdult = true

    url = "https://cdn.jsdelivr.net/gh/aaa0820/manga-reader-sources@main/bilimanga.js"

    description = "哔哩漫画（漫读自维护版）"

    static defaultDomain = "www.bilimanga.net"
    static domains = [
        "www.bilimanga.net", "bilimanga.net",
        "www.bilicomic.net", "bilicomic.net",
    ]
    static imageHost = "i.motiezw.com"
    static userAgent = "Mozilla/5.0 (Linux; Android 14; Pixel 7) "
        + "AppleWebKit/537.36 (KHTML, like Gecko) "
        + "Chrome/131.0.0.0 Mobile Safari/537.36"
    static sortMap = [
        ["最近更新", "lastupdate"], ["月点击", "monthvisit"],
        ["周点击", "weekvisit"], ["月鲜花", "monthflower"],
        ["周鲜花", "weekflower"], ["收藏数", "goodnum"],
        ["最新入库", "postdate"], ["字数", "words"],
    ]
    static rankMap = [
        ["周点击榜", "weekvisit"], ["月点击榜", "monthvisit"],
        ["最近更新", "lastupdate"], ["最新入库", "postdate"],
        ["收藏榜", "goodnum"], ["新书榜", "newhot"],
        ["周鲜花榜", "weekflower"], ["月鲜花榜", "monthflower"],
        ["周鸡蛋榜", "weekegg"], ["月鸡蛋榜", "monthegg"],
    ]
    // 主题 id 1..69（keiyoushi ThemeFilter，名称转简体）
    static themeNames = [
        "奇幻", "冒险", "异世界", "龙傲天", "魔法", "仙侠",
        "战争", "热血", "战斗", "竞技", "悬疑", "惊悚",
        "猎奇", "神鬼", "侦探", "校园", "日常", "JK",
        "JC", "青梅竹马", "妹妹", "大小姐", "女儿", "爱情",
        "耽美", "百合", "NTR", "后宫", "职场", "经营",
        "犯罪", "旅行", "群像", "女性视角", "历史", "武侠",
        "东方", "励志", "宅系", "科幻", "机战", "游戏",
        "异能", "脑洞", "病娇", "人外", "复仇", "斗智",
        "恶役", "间谍", "治愈", "欢乐", "萌系", "末日",
        "大逃杀", "音乐", "美食", "性转", "伪娘", "穿越",
        "童话", "转生", "黑暗", "温馨", "超自然", "青春",
    ]
    static typeNames = [
        "奇幻冒险", "战斗热血", "悬疑惊悚", "校园青春",
        "爱情浪漫", "职场都市", "历史文化", "科幻未来",
        "奇异幻想", "治愈温馨", "末日生存", "其他分类",
    ]
    static regionNames = ["日本", "韩国", "港台", "欧美", "大陆"]
    static statusMap = [["连载中", 1], ["已完结", 2]]

    init() {
        this._infoCache = new Map()
        this._searchQueue = Promise.resolve()
        this.ensureNightCookie(this.activeDomain)
    }

    trim(v) { return String(v == null ? "" : v).trim() }

    /* ---------- 设置与域名 ---------- */

    normalizeDomain(raw) {
        const d = this.trim(raw).toLowerCase()
            .replace(/^https?:\/\//, "").replace(/\/.*$/, "")
        return BiliManga.domains.includes(d)
            ? d : BiliManga.defaultDomain
    }

    get selectedDomain() {
        return this.normalizeDomain(this.loadSetting("domain"))
    }

    get activeDomain() {
        if (this._activeDomain
            && this._activeFor === this.selectedDomain) {
            return this._activeDomain
        }
        try {
            const last = this.loadData("_last_good_domain")
            const lastFor = this.loadData("_last_good_domain_for")
            if (BiliManga.domains.includes(last)
                && lastFor === this.selectedDomain) {
                return last
            }
        } catch (e) { /* 读不到就用选定域名 */ }
        return this.selectedDomain
    }

    candidateDomains() {
        return [...new Set([this.activeDomain, this.selectedDomain,
            ...BiliManga.domains])]
    }

    rememberDomain(domain) {
        this._activeDomain = domain
        this._activeFor = this.selectedDomain
        try {
            this.saveData("_last_good_domain", domain)
            this.saveData("_last_good_domain_for", this.selectedDomain)
        } catch (e) { /* 记不住不影响本次使用 */ }
    }

    baseUrlFor(domain) { return "https://" + domain }

    get baseUrl() { return this.baseUrlFor(this.activeDomain) }

    pageHeaders(referer) {
        return {
            "User-Agent": BiliManga.userAgent,
            "Accept": "text/html,application/xhtml+xml,"
                + "application/xml;q=0.9,image/avif,image/webp,*/*;q=0.8",
            "Accept-Language": "zh-TW,zh;q=0.9,en;q=0.8",
            "sec-ch-ua": "\"Chromium\";v=\"131\", \"Not_A Brand\";v=\"24\"",
            "sec-ch-ua-mobile": "?1",
            "sec-ch-ua-platform": "\"Android\"",
            "Referer": referer || this.baseUrl + "/",
        }
    }

    // 图片 headers 组合：图床 i.motiezw.com 在 Cloudflare 后，
    // Accept-Language 不含 zh 必 403（2026-12-20 本机矩阵实测：
    // 无 AL / en / ja / * 均 403，zh/zh-TW/zh-CN/zh-Hans 等均
    // 206；Referer/UA/sec-ch-ua/Accept/Range/Cookie 缺失均不
    // 影响）。真机带 zh-TW 仍 403，多半是 VPN 出口 IP 被图床
    // 规则拦（主站页面正常），故探测遇 403 自动换组合重试
    // （语言/UA/Referer/Cookie/sec-fetch 形态各异），胜出组合
    // 记住并用于正文/封面实际加载，不直接报错让用户换节点。
    imageHeaderCombos(referer) {
        const ref = referer || this.baseUrl + "/"
        const chapterPath = (() => {
            try { return new URL(ref).pathname } catch (e) { return "/" }
        })()
        const common = {
            "Accept": "image/avif,image/webp,image/apng,"
                + "image/svg+xml,image/*,*/*;q=0.8",
            "Sec-Fetch-Dest": "image",
            "Sec-Fetch-Mode": "no-cors",
            "Sec-Fetch-Site": "cross-site",
        }
        return [
            { // 0：移动 UA + zh-TW + 章节 Referer + night cookie
                ...common,
                "User-Agent": BiliManga.userAgent,
                "Accept-Language": "zh-TW,zh;q=0.9,en;q=0.8",
                "sec-ch-ua": "\"Chromium\";v=\"131\", \"Not_A Brand\";v=\"24\"",
                "sec-ch-ua-mobile": "?1",
                "sec-ch-ua-platform": "\"Android\"",
                "Referer": ref,
                "Cookie": "night=1",
            },
            { // 1：桌面 UA + zh-CN + 站点根 Referer
                ...common,
                "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) "
                    + "AppleWebKit/537.36 (KHTML, like Gecko) "
                    + "Chrome/131.0.0.0 Safari/537.36",
                "Accept-Language": "zh-CN,zh;q=0.9,en;q=0.8",
                "sec-ch-ua": "\"Chromium\";v=\"131\", \"Not_A Brand\";v=\"24\"",
                "sec-ch-ua-mobile": "?0",
                "sec-ch-ua-platform": "\"Windows\"",
                "Referer": this.baseUrl + "/",
                "Cookie": "night=1",
            },
            { // 2：移动 UA + zh-Hans-CN + bilicomic 章节 Referer
                ...common,
                "User-Agent": BiliManga.userAgent,
                "Accept-Language": "zh-Hans-CN,zh;q=0.9",
                "Referer": "https://www.bilicomic.net" + chapterPath,
                "Cookie": "night=0",
            },
            { // 3：极简头 + zh（排除 sec-* 形态触发规则）
                "User-Agent": BiliManga.userAgent,
                "Accept": "*/*",
                "Accept-Language": "zh",
                "Referer": this.baseUrl + "/",
            },
        ]
    }

    rememberedImageCombo() {
        if (Number.isInteger(this._goodImageCombo)) {
            return this._goodImageCombo
        }
        try {
            const last = Number(this.loadData("_last_good_image_combo"))
            if (Number.isInteger(last) && last >= 0 && last < 4) {
                return last
            }
        } catch (e) { /* 读不到就用默认组合 */ }
        return 0
    }

    rememberImageCombo(combo) {
        this._goodImageCombo = combo
        try {
            this.saveData("_last_good_image_combo", combo)
        } catch (e) { /* 记不住不影响本次使用 */ }
    }

    imageHeaders(referer, combo) {
        const combos = this.imageHeaderCombos(referer)
        const idx = Number.isInteger(combo)
            ? combo : this.rememberedImageCombo()
        return combos[idx] || combos[0]
    }

    /* ---------- 图片代理（自建，默认空=直连） ---------- */

    // 设置值两种写法：占位符 https://你的域名/?url={url}
    // （原 URL 自动 encodeURIComponent），或简单前缀
    // https://你的域名/?url= / https://你的域名/proxy/
    // （直接拼接原 URL）。非 http(s) 开头视为未填。
    get imageProxy() {
        const raw = this.trim(this.loadSetting("imageProxy"))
        return /^https?:\/\//i.test(raw) ? raw : ""
    }

    applyImageProxy(url) {
        const proxy = this.imageProxy
        const target = this.trim(url)
        if (!proxy || !target) return target
        if (this.isProxiedUrl(target)) return target
        if (proxy.includes("{url}")) {
            return proxy.split("{url}")
                .join(encodeURIComponent(target))
        }
        return proxy + target
    }

    isProxiedUrl(url) {
        const proxy = this.imageProxy
        if (!proxy) return false
        const prefix = proxy.split("{url}")[0]
        return !!prefix && this.trim(url).startsWith(prefix)
    }

    // 经代理的图片请求带有界 Range（v1.0.5）：真机
    // 实测客户端->imgproxy 段只放行有界 Range
    // bytes=0-262143（源探测形态），无 Range 与开放
    // Range bytes=0- 都 403，请求根本到不了 Worker，
    // Worker 分片救不了。阅读器/封面改发与探测完全
    // 一致的有界 Range，Worker 对 start=0 的有界
    // Range 分片取齐整图回 200 全长。直连 URL 不加，
    // 避免图床 206 兼容问题。
    proxiedHeaders(headers) {
        return { ...headers,
            "Range": "bytes=0-" + (BiliManga.probeBytes - 1) }
    }

    // 胜出路径（proxy/direct）记住并绑定代理设置值：
    // 换了代理地址就重新探测，不拿旧结论套新代理。
    rememberedImagePath() {
        if (this._goodImagePath
            && this._goodImagePathFor === this.imageProxy) {
            return this._goodImagePath
        }
        try {
            const path = this.loadData("_last_good_image_path")
            const pathFor = this.loadData("_last_good_image_path_for")
            if ((path === "proxy" || path === "direct")
                && pathFor === this.imageProxy) {
                return path
            }
        } catch (e) { /* 读不到就重新探测 */ }
        return ""
    }

    rememberImagePath(path) {
        this._goodImagePath = path
        this._goodImagePathFor = this.imageProxy
        this._goodImagePathAt = Date.now()
        try {
            this.saveData("_last_good_image_path", path)
            this.saveData("_last_good_image_path_for", this.imageProxy)
        } catch (e) { /* 记不住不影响本次使用 */ }
    }

    /* ---------- cookie（合并写，避免宿主整罐替换） ---------- */

    // 宿主 Network.setCookies 是整罐替换：写单个 cookie
    // 前先读现有合并，否则会清掉登录/搜索验证 cookie。
    mergeCookies(domain, updates) {
        try {
            const url = this.baseUrlFor(domain)
            const existing = Network.getCookies(url) || []
            const byName = new Map()
            for (const c of existing) {
                if (c && c.name) byName.set(c.name, c.value)
            }
            for (const [name, value] of Object.entries(updates)) {
                byName.set(name, value)
            }
            Network.setCookies(url, [...byName.entries()].map(
                ([name, value]) => new Cookie({ name, value, domain })))
        } catch (e) { /* cookie 写不上不拦请求 */ }
    }

    // 阅读页必须带 night cookie 才返回图片（实测）
    ensureNightCookie(domain) {
        try {
            const cookies = Network.getCookies(
                this.baseUrlFor(domain)) || []
            if (cookies.some((c) => c.name === "night" && c.value)) {
                return
            }
        } catch (e) { /* 查不到就补写 */ }
        this.mergeCookies(domain, { night: "0" })
    }

    hasLoginCookie() {
        try {
            const cookies = Network.getCookies(this.baseUrl) || []
            return cookies.some((c) => c.value
                && /^jieqiUser(Info|Id|Name)/.test(c.name))
        } catch (e) {
            return false
        }
    }

    /* ---------- 请求：主域名错峰竞速 ---------- */

    // 站点业务错误页（200 + .aui-ver-form）提取服务器提示
    businessError(body) {
        const m = /class="aui-ver-form">([\s\S]{0,600}?)<\/div>/
            .exec(body || "")
        if (!m) return ""
        return this.trim(m[1].replace(/<[^>]+>/g, " ")
            .replace(/\s+/g, " ").replace(/\s*請\s*返\s*回.*$/, "")
            .replace(/\s*請$/, ""))
    }

    // 单域名尝试：validate(body, domain) 返回解析结果；
    // 抛 {message, fatal} 表示失败，fatal 不换域名。
    async _attempt(domain, path, validate, timeoutMs, extraHeaders) {
        this.ensureNightCookie(domain)
        const url = this.baseUrlFor(domain) + path
        let res
        let timer
        try {
            res = await Promise.race([
                Network.get(url, {
                    ...this.pageHeaders(this.baseUrlFor(domain) + "/"),
                    ...(extraHeaders || {}),
                }),
                new Promise((_, reject) => {
                    timer = setTimeout(() => reject(new Error(
                        "连接 " + domain + " 超时（"
                        + Math.round(timeoutMs / 1000) + " 秒无响应）")),
                        timeoutMs)
                }),
            ])
        } catch (e) {
            const msg = e instanceof Error ? e.message : String(e)
            throw {
                message: msg.includes(domain) ? msg
                    : "连接 " + domain + " 失败：" + msg,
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
            const biz = this.businessError(body)
            if (biz || (/登录|登錄|VIP|付费|付費|权限|權限/.test(body)
                && body.length > 2000
                && !/Just a moment|Attention Required/.test(body))) {
                throw {
                    message: "该内容需要登录或 VIP 权限（站点返回 "
                        + res.status + (biz ? "：" + biz : "")
                        + "），可在源设置里登录哔哩漫画账号后重试",
                    fatal: true,
                }
            }
            throw {
                message: "域名 " + domain + " 拒绝访问（HTTP "
                    + res.status + "，多为 Cloudflare 验证页或"
                    + "当前网络地区限制）",
                fatal: false,
            }
        }
        if (res.status === 429 || res.status >= 500) {
            throw {
                message: "域名 " + domain + " 返回 HTTP " + res.status,
                fatal: false,
            }
        }
        if (res.status !== 200) {
            throw {
                message: "站点返回 HTTP " + res.status,
                fatal: res.status < 500,
            }
        }
        if (/<title[^>]*>\s*(?:Just a moment|Attention Required)/i
            .test(body.slice(0, 4000))) {
            throw {
                message: "域名 " + domain + " 返回了 Cloudflare 验证页",
                fatal: false,
            }
        }
        const biz = this.businessError(body)
        if (biz && /<title[^>]*>\s*(?:錯誤|错误)/.test(body)) {
            throw {
                message: "站点提示：" + biz,
                fatal: true,
            }
        }
        return validate(body, domain)
    }

    // 取页面：错峰竞速，先拿到有效数据者胜，成功记住域名
    async getPage(path, validate, extraHeaders) {
        const domains = this.candidateDomains()
        const deadline = Date.now() + 25000
        let lastError = null
        let fatalError = null
        const attempt = async (domain) => {
            const remain = deadline - Date.now()
            if (remain <= 0) throw { message: "请求超时", fatal: false }
            const data = await this._attempt(
                domain, path, validate,
                Math.min(12000, remain), extraHeaders)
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
            ? "（" + lastError.message + "）" : ""
        throw "哔哩漫画加载失败" + detail + "：已自动尝试 " + tried
            + " 个域名仍失败，可能是当前网络地区被限制或站点"
            + "临时故障，可关 VPN/换地区节点后重试"
    }

    invalidPage(domain, what) {
        return {
            message: "域名 " + domain + " 返回的" + what
                + "无法识别，可能是拦截页或站点改版",
            fatal: false,
        }
    }

    /* ---------- 封面域名竞速 ---------- */

    // 封面 URL -> {host, pathQuery}；非站点 /files/ 封面返回 null
    splitCover(url) {
        let u = this.trim(url).replace(/&amp;/g, "&")
        if (u.startsWith("//")) u = "https:" + u
        u = u.replace(/([?&])venera_bl=[^&]*(&|$)/,
            (m, p1, p2) => (p2 ? p1 : "")).replace(/[?&]$/, "")
        const m = /^https:\/\/([^/]+)(\/files\/[^#]*)$/i.exec(u)
        if (!m) return null
        const host = m[1].toLowerCase()
        if (!BiliManga.domains.includes(host)) return null
        return { host, pathQuery: m[2] }
    }

    rememberedCoverHost() {
        if (this._goodCoverHost) return this._goodCoverHost
        try {
            const last = this.loadData("_last_good_cover_host")
            if (BiliManga.domains.includes(last)) return last
        } catch (e) { /* 读不到就用活跃域名 */ }
        return ""
    }

    rememberCoverHost(host) {
        this._goodCoverHost = host
        this._goodCoverAt = Date.now()
        try {
            this.saveData("_last_good_cover_host", host)
        } catch (e) { /* 记不住不影响本次使用 */ }
    }

    preferredCoverHost() {
        return this.rememberedCoverHost() || this.activeDomain
    }

    // 解析时封面先落到记住/活跃域名（同路径互通实测）
    rewriteCover(url) {
        const p = this.splitCover(url)
        if (!p) {
            let u = this.trim(url).replace(/&amp;/g, "&")
            if (u.startsWith("//")) u = "https:" + u
            if (u.startsWith("/")) u = this.baseUrl + u
            if (/book-cover-no\.svg/.test(u)) return ""
            return u
        }
        return "https://" + this.preferredCoverHost() + p.pathQuery
    }

    static probeBytes = 262144
    static probeMaxFullMs = 18000

    // 单域名/图床大 Range 探测：下完前 256KB 并按吞吐
    // 估算整图耗时，太慢判不可用（小请求通不代表整图
    // 下得动，hipmh 1.0.2 教训）
    async _probeImage(url, referer, timeoutMs, combo) {
        let res
        let timer
        const startedAt = Date.now()
        try {
            res = await Promise.race([
                Network.get(url, {
                    ...this.imageHeaders(referer, combo),
                    "Range": "bytes=0-" + (BiliManga.probeBytes - 1),
                }),
                new Promise((_, reject) => {
                    timer = setTimeout(() => reject(new Error(
                        "下载校验量超时（"
                        + Math.round(timeoutMs / 1000) + " 秒未下完 "
                        + Math.round(BiliManga.probeBytes / 1024)
                        + "KB）")), timeoutMs)
                }),
            ])
        } catch (e) {
            throw e instanceof Error ? e.message : String(e)
        } finally {
            clearTimeout(timer)
        }
        const elapsed = Math.max(1, Date.now() - startedAt)
        if (res.status !== 200 && res.status !== 206) {
            // 带响应体摘要区分：代理白名单拒绝（host not
            // allowed）、Worker 出口被上游拦（upstream HTTP
            // 403）、代理域名被 CF 验证页拦（Just a moment）
            const snippet = String(res.body || "")
                .replace(/<[^>]*>/g, " ")
                .replace(/\s+/g, " ").trim().slice(0, 100)
            throw "返回 HTTP " + res.status
                + (snippet ? "（" + snippet + "）" : "")
        }
        const headers = {}
        for (const [k, v] of Object.entries(res.headers || {})) {
            headers[k.toLowerCase()] = String(v)
        }
        const type = headers["content-type"] || ""
        if (type && !/^image\//i.test(type)) {
            throw "返回的不是图片（" + type + "）"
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
            if (estFullMs > BiliManga.probeMaxFullMs) {
                throw "下载太慢（" + Math.round(received / 1024)
                    + "KB 用了 " + (elapsed / 1000).toFixed(1)
                    + " 秒，整图预计 " + Math.round(estFullMs / 1000)
                    + " 秒）"
            }
        } else if (!total && received > 0
            && received < BiliManga.probeBytes
            && received / elapsed < 16) {
            throw "下载太慢（吞吐约 "
                + Math.round(received / elapsed) + "KB/s）"
        }
        return true
    }

    // 选封面域名：全封面共享一次同时竞速探测（宿主逐张
    // 调 onThumbnailLoad 并等齐），胜出记住 10 分钟；
    // 全失败返回 "" 且 2 分钟内不再探。填了图片代理时
    // 先探代理（返回 "proxy"），失败再直连竞速。
    async pickCoverHost(pathQuery, originalHost) {
        if (this.imageProxy
            && this.rememberedImagePath() === "proxy"
            && Date.now() - (this._goodImagePathAt || 0)
                < 10 * 60 * 1000) {
            return "proxy"
        }
        if (!this.imageProxy && this._goodCoverHost
            && Date.now() - (this._goodCoverAt || 0) < 10 * 60 * 1000) {
            return this._goodCoverHost
        }
        if (this._coverProbeFailedAt
            && this._coverProbeFailedFor === this.imageProxy
            && Date.now() - this._coverProbeFailedAt < 2 * 60 * 1000) {
            return ""
        }
        if (!this._coverProbePromise) {
            const hosts = [...new Set([
                this.rememberedCoverHost(),
                this.activeDomain,
                ...BiliManga.domains,
                originalHost,
            ].filter(Boolean))]
            this._coverProbePromise = (async () => {
                if (this.imageProxy) {
                    try {
                        await this._probeImage(
                            this.applyImageProxy("https://"
                                + (originalHost || this.activeDomain)
                                + pathQuery),
                            this.baseUrl + "/", 6000)
                        this.rememberImagePath("proxy")
                        return "proxy"
                    } catch (e) { /* 代理不通回退直连竞速 */ }
                }
                const deadline = Date.now() + 6000
                const pending = new Map()
                for (const host of hosts) {
                    const remain = deadline - Date.now()
                    const p = this._probeImage(
                        "https://" + host + pathQuery,
                        this.baseUrl + "/",
                        Math.max(1000, Math.min(5000, remain)))
                        .then(() => ({ ok: true }),
                            (e) => ({ ok: false, error: String(e) }))
                    pending.set(host, p)
                }
                while (pending.size) {
                    const racers = [...pending.entries()]
                        .map(([host, p]) =>
                            p.then((r) => ({ host, ...r })))
                    const remain = deadline - Date.now()
                    if (remain <= 0) break
                    racers.push(new Promise((resolve) =>
                        setTimeout(() => resolve({ timeout: true }),
                            remain)))
                    const r = await Promise.race(racers)
                    if (r.timeout) break
                    pending.delete(r.host)
                    if (r.ok) {
                        this.rememberCoverHost(r.host)
                        if (this.imageProxy) {
                            this.rememberImagePath("direct")
                        }
                        return r.host
                    }
                }
                this._coverProbeFailedAt = Date.now()
                this._coverProbeFailedFor = this.imageProxy
                return ""
            })().finally(() => { this._coverProbePromise = null })
        }
        return this._coverProbePromise
    }

    /* ---------- 列表解析 ---------- */

    comicIdFromHref(href) {
        const m = /\/detail\/(\d+)\.html/.exec(String(href || ""))
        return m ? m[1] : ""
    }

    parseCard(card) {
        if (!card) return null
        const link = card.querySelector("a.book-layout")
            || card.querySelector("a")
        const id = this.comicIdFromHref(
            link && link.attributes && link.attributes.href)
        if (!id) return null
        const img = card.querySelector("img")
        let title = ""
        const titleEl = card.querySelector(".book-title")
        if (titleEl) title = this.trim(titleEl.text)
        if (!title && img) {
            title = this.trim(img.attributes.alt)
                .replace(/\?\d+$/, "")
        }
        if (!title || /广告|廣告/.test(title)) return null
        let cover = ""
        if (img) {
            cover = this.trim(img.attributes["data-src"]
                || img.attributes.src)
            if (/book-cover-no\.svg/.test(cover)) {
                cover = this.trim(img.attributes["data-src"])
            }
        }
        const authorEl = card.querySelector(".book-author")
        const author = this.trim(authorEl && authorEl.text)
            .replace(/^作者[:：]?\s*/, "")
        const descEl = card.querySelector(".book-desc")
        const tags = []
        for (const e of card.querySelectorAll(".tag-small")) {
            for (const t of this.trim(e.text).split(/\s+/)) {
                if (t && !tags.includes(t)) tags.push(t)
            }
        }
        return new Comic({
            id,
            title,
            cover: this.rewriteCover(cover),
            subTitle: author,
            description: this.trim(descEl && descEl.text),
            tags,
        })
    }

    // 列表页 -> Comic[]；空列表且像合法空结果页时返回 []
    parseBookList(body, domain, what) {
        const doc = new HtmlDocument(body)
        try {
            const out = []
            const seen = new Set()
            for (const card of doc.querySelectorAll(".book-li")) {
                const c = this.parseCard(card)
                if (c && !seen.has(c.id)) { seen.add(c.id); out.push(c) }
            }
            if (!out.length
                && !/(?:没有|沒有|未找到|查无|查無|暂无|暫無)/
                    .test(body)) {
                throw this.invalidPage(domain, what)
            }
            return out
        } finally {
            doc.dispose()
        }
    }

    // 分页总数：filter 页 #pagelink 数字链接 / 搜索「第x/y页」
    extractMaxPage(body, page, count, pageSize) {
        const pager = /第\s*\d+\s*\/\s*(\d+)\s*[页頁]/.exec(body || "")
        if (pager) return Math.max(page, Number(pager[1]))
        let max = page
        const linkRe = /href="\/filter\/[^"]*"[^>]*>(\d+)</g
        let m
        while ((m = linkRe.exec(body || ""))) {
            max = Math.max(max, Number(m[1]))
        }
        if (max > page) return max
        return count >= pageSize ? page + 1 : page
    }

    async loadTop(key, page) {
        const p = Math.max(1, page || 1)
        return this.getPage("/top/" + key + "/" + p + ".html",
            (body, domain) => {
                const comics = this.parseBookList(body, domain, "排行页")
                return {
                    comics,
                    maxPage: this.extractMaxPage(
                        body, p, comics.length, 50),
                }
            })
    }

    // filter 参数序：sort_theme_status_anime_region_type_
    // time_novel_page_0_year_award（keiyoushi 一致）
    async loadFilter(fields, page) {
        const p = Math.max(1, page || 1)
        const f = {
            sort: "lastupdate", theme: 0, status: 0, anime: 0,
            region: 0, type: 0, time: 0, novel: 0,
            ...(fields || {}),
        }
        const path = "/filter/" + [f.sort, f.theme, f.status,
            f.anime, f.region, f.type, f.time, f.novel, p,
            0, 0, 0].join("_") + ".html"
        return this.getPage(path, (body, domain) => {
            const comics = this.parseBookList(body, domain, "分类页")
            return {
                comics,
                maxPage: this.extractMaxPage(body, p, comics.length, 30),
            }
        })
    }

    /* ---------- 发现页（无「推荐」分区） ---------- */

    explore = [
        {
            title: "哔哩漫画",
            type: "singlePageWithMultiPart",
            load: async () => {
                const sections = [
                    ["周点击榜", "weekvisit"],
                    ["最近更新", "lastupdate"],
                    ["最新入库", "postdate"],
                    ["收藏榜", "goodnum"],
                    ["新书榜", "newhot"],
                ]
                const out = {}
                const results = await Promise.all(sections.map(
                    async ([title, key]) => {
                        try {
                            const r = await this.loadTop(key, 1)
                            return [title, r.comics.slice(0, 12)]
                        } catch (e) {
                            return [title, []]
                        }
                    }))
                for (const [title, comics] of results) {
                    if (comics.length) out[title] = comics
                }
                if (!Object.keys(out).length) {
                    throw "哔哩漫画首页没有返回任何内容，可能是域名"
                        + "失效或当前网络地区被限制，可关 VPN/换节点重试"
                }
                return out
            },
        },
    ]

    /* ---------- 分类与排行 ---------- */

    category = {
        title: "哔哩漫画",
        enableRankingPage: true,
        parts: [
            {
                name: "常用",
                type: "fixed",
                categories: BiliManga.rankMap.map((e) => e[0]),
                categoryParams: BiliManga.rankMap.map(
                    (e) => "top:" + e[1]),
                itemType: "category",
            },
            {
                name: "主题",
                type: "fixed",
                categories: BiliManga.themeNames.slice(),
                categoryParams: BiliManga.themeNames.map(
                    (_, i) => "theme:" + (i + 1)),
                itemType: "category",
            },
            {
                name: "类型",
                type: "fixed",
                categories: BiliManga.typeNames.slice(),
                categoryParams: BiliManga.typeNames.map(
                    (_, i) => "type:" + (i + 1)),
                itemType: "category",
            },
            {
                name: "地区",
                type: "fixed",
                categories: BiliManga.regionNames.slice(),
                categoryParams: BiliManga.regionNames.map(
                    (_, i) => "region:" + (i + 1)),
                itemType: "category",
            },
            {
                name: "状态",
                type: "fixed",
                categories: BiliManga.statusMap.map((e) => e[0]),
                categoryParams: BiliManga.statusMap.map(
                    (e) => "status:" + e[1]),
                itemType: "category",
            },
        ],
    }

    categoryComics = {
        load: async (category, param, options, page) => {
            const p = Math.max(1, page || 1)
            const s = this.trim(param)
            const sortOpt = (options && options[0]) || "lastupdate"
            const sort = BiliManga.sortMap.some((e) => e[1] === sortOpt)
                ? sortOpt : "lastupdate"
            let m
            if ((m = /^top:([a-z]+)$/.exec(s))
                && BiliManga.rankMap.some((e) => e[1] === m[1])) {
                return this.loadTop(m[1], p)
            }
            if ((m = /^theme:(\d+)$/.exec(s))) {
                return this.loadFilter({ sort, theme: Number(m[1]) }, p)
            }
            if ((m = /^type:(\d+)$/.exec(s))) {
                return this.loadFilter({ sort, type: Number(m[1]) }, p)
            }
            if ((m = /^region:(\d+)$/.exec(s))) {
                return this.loadFilter({ sort, region: Number(m[1]) }, p)
            }
            if ((m = /^status:(\d+)$/.exec(s))) {
                return this.loadFilter({ sort, status: Number(m[1]) }, p)
            }
            // 上游旧参数（裸 theme id）兼容
            if (/^\d+$/.test(s)) {
                return this.loadFilter({ sort, theme: Number(s) }, p)
            }
            const themeIdx = BiliManga.themeNames.indexOf(category)
            if (themeIdx >= 0) {
                return this.loadFilter({ sort, theme: themeIdx + 1 }, p)
            }
            const rank = BiliManga.rankMap.find((e) => e[0] === category)
            if (rank) return this.loadTop(rank[1], p)
            throw "哔哩漫画不支持分类「" + category + "」"
        },
        optionList: [
            {
                options: BiliManga.sortMap.map(
                    (e) => e[1] + "-" + e[0]),
            },
        ],
        ranking: {
            options: BiliManga.rankMap.map((e) => e[1] + "-" + e[0]),
            load: async (option, page) => {
                const key = BiliManga.rankMap.some((e) => e[1] === option)
                    ? option : "weekvisit"
                return this.loadTop(key, Math.max(1, page || 1))
            },
        },
    }

    /* ---------- 搜索（guard 换票 + POST，验证码中文报错） ---------- */

    isSearchCaptcha(body) {
        return /<title[^>]*>\s*(?:搜尋|搜索|搜寻)\s*(?:驗證|验证)\s*<\/title>/
            .test(body || "")
            || /name="search_code"/.test(body || "")
    }

    searchCaptchaError() {
        return "哔哩漫画搜索触发了站点图片验证码，漫读暂不支持"
            + "在源内输入验证码。请稍后重试或换个网络再搜，"
            + "也可以先用分类/排行浏览找书"
    }

    // 唯一命中时站点跳详情页：从详情页还原一条结果
    parseSingleDetail(body) {
        if (!/<img[^>]*class="book-cover"/.test(body || "")) return null
        let id = ""
        const cat = /\/read\/(\d+)\/catalog/.exec(body)
        if (cat) id = cat[1]
        if (!id) id = this.comicIdFromHref(body)
        if (!id) return null
        const doc = new HtmlDocument(body)
        try {
            const titleEl = doc.querySelector(".book-title")
            const coverImg = doc.querySelector("img.book-cover")
            return new Comic({
                id,
                title: this.trim(titleEl && titleEl.text) || id,
                cover: this.rewriteCover(this.trim(coverImg
                    && (coverImg.attributes.src
                        || coverImg.attributes["data-src"]))),
            })
        } finally {
            doc.dispose()
        }
    }

    parseSearchBody(body, domain, page) {
        if (this.isSearchCaptcha(body)) {
            throw { message: this.searchCaptchaError(), fatal: true }
        }
        const single = this.parseSingleDetail(body)
        if (single && !/class="book-li"/.test(body)) {
            return { comics: [single], maxPage: 1 }
        }
        const comics = this.parseBookList(body, domain, "搜索页")
        return {
            comics,
            maxPage: this.extractMaxPage(body, page, comics.length, 30),
        }
    }

    async _searchRequest(domain, method, path, data) {
        this.ensureNightCookie(domain)
        const url = this.baseUrlFor(domain) + path
        const headers = {
            ...this.pageHeaders(this.baseUrlFor(domain) + "/search.html"),
        }
        if (method === "POST") {
            headers["Content-Type"] =
                "application/x-www-form-urlencoded;charset=utf-8"
        }
        let res
        let timer
        try {
            res = await Promise.race([
                method === "POST"
                    ? Network.post(url, headers, data)
                    : Network.get(url, headers),
                new Promise((_, reject) => {
                    timer = setTimeout(() => reject(new Error(
                        "连接 " + domain + " 超时（12 秒无响应）")),
                        12000)
                }),
            ])
        } catch (e) {
            const msg = e instanceof Error ? e.message : String(e)
            throw {
                message: msg.includes(domain) ? msg
                    : "连接 " + domain + " 失败：" + msg,
                fatal: false,
            }
        } finally {
            clearTimeout(timer)
        }
        const body = typeof res.body === "string" ? res.body : ""
        if (res.status === 403 || res.status === 429
            || res.status >= 500) {
            throw {
                message: "域名 " + domain + " 返回 HTTP " + res.status
                    + "（多为 Cloudflare 拦截或搜索过于频繁）",
                fatal: false,
            }
        }
        if (res.status !== 200) {
            throw {
                message: "搜索返回 HTTP " + res.status,
                fatal: res.status < 500,
            }
        }
        if (/<title[^>]*>\s*(?:Just a moment|Attention Required)/i
            .test(body.slice(0, 4000))) {
            throw {
                message: "域名 " + domain + " 返回了 Cloudflare 验证页",
                fatal: false,
            }
        }
        return body
    }

    // 单域名完整搜索：清旧票→壳页→css→js→redeem→POST。
    // 票据一次性且 cookie 会话绑定，不能跨域名竞速。
    async _searchOnDomain(domain, keyword, page) {
        if (page > 1) {
            const body = await this._searchRequest(domain, "GET",
                "/search/" + encodeURIComponent(keyword)
                + "_" + page + ".html")
            return this.parseSearchBody(body, domain, page)
        }
        this.mergeCookies(domain, {
            jieqiSearchCss: "",
            jieqiSearchJs: "",
            jieqiSearchTicket: "",
        })
        await this._searchRequest(domain, "GET", "/search.html")
        await this._searchRequest(domain, "GET",
            "/search.html?search_guard=css")
        const jsBody = await this._searchRequest(domain, "GET",
            "/search.html?search_guard=js")
        const ticket = /jieqiSearchJs=([^";]+)/.exec(jsBody)
        if (ticket) {
            this.mergeCookies(domain, { jieqiSearchJs: ticket[1] })
        }
        await this._searchRequest(domain, "GET",
            "/search.html?search_guard=redeem&r=" + Date.now())
        const body = await this._searchRequest(domain, "POST",
            "/search.html",
            "searchkey=" + encodeURIComponent(keyword))
        return this.parseSearchBody(body, domain, page)
    }

    async runSearch(keyword, page) {
        let lastError = null
        for (const domain of this.candidateDomains()) {
            try {
                const result = await this._searchOnDomain(
                    domain, keyword, page)
                this.rememberDomain(domain)
                return result
            } catch (e) {
                if (e && e.fatal) throw e.message
                lastError = e
            }
        }
        const detail = lastError && lastError.message
            ? "（" + lastError.message + "）" : ""
        throw "哔哩漫画搜索失败" + detail
            + "：已自动尝试多个域名仍失败，可关 VPN/换地区节点后重试"
    }

    search = {
        load: async (keyword, options, page) => {
            const kw = this.trim(keyword)
            if (!kw) throw "请输入搜索关键词"
            const p = Math.max(1, page || 1)
            // 搜索会话 cookie 共用，串行执行避免互相清票
            if (!this._searchQueue) this._searchQueue = Promise.resolve()
            const task = this._searchQueue.then(
                () => this.runSearch(kw, p))
            this._searchQueue = task.catch(() => {})
            return task
        },
        optionList: [],
    }

    /* ---------- 详情与章节 ---------- */

    comic = {
        loadInfo: async (id) => {
            const key = this.comicIdFromHref("/detail/" + id + ".html")
                || this.trim(id)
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
                            "哔哩漫画详情加载超时（60 秒）：多半是站点"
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
            if (!/^\d+$/.test(id)) {
                throw "无法解析漫画编号，请从详情页重新打开这一话"
            }
            await this.ensureLogin()
            const chapterId = await this.resolveChapterId(id, epId)
            const parsed = await this.fetchChapterPage(id, chapterId)
            if (!parsed.images.length) {
                if (parsed.isVip) {
                    throw "这一话是 VIP 章节，游客无法阅读；"
                        + "可在源设置里登录哔哩漫画账号后重试，"
                        + "已登录仍不行多半是付费章节"
                }
                if (parsed.desktopOnly) {
                    throw "站点只返回了桌面端提示、没有图片"
                        + "（已自动尝试 "
                        + (parsed.attempts || []).length
                        + " 套域名/cookie/UA 组合均无图："
                        + (parsed.attempts || []).join("；")
                        + "），多为当前网络出口被站点风控，"
                        + "请重试或换个网络"
                }
                throw "这一话没有返回图片，可能是需要登录/VIP、"
                    + "已下架或站点改版"
            }
            const ordered = await this.restoreOrder(
                parsed.images, chapterId, parsed.scriptPath)
            const images = await this.probeAndRewriteImages(
                ordered, id, chapterId)
            return { images }
        },

        // 封面改写到竞速胜出的站点域名（填了代理且代理
        // 胜出时走代理）；全失败退回原地址
        onThumbnailLoad: async (url) => {
            const headers = this.imageHeaders(this.baseUrl + "/")
            if (this.isProxiedUrl(url)) {
                return { url, headers: this.proxiedHeaders(headers) }
            }
            const p = this.splitCover(url)
            if (!p) {
                // i.motiezw.com/cover/... 形态：代理胜出时改写
                if (this.imageProxy
                    && this.rememberedImagePath() === "proxy"
                    && /^https:\/\/i\.motiezw\.com\//i.test(url)) {
                    return {
                        url: this.applyImageProxy(url),
                        headers: this.proxiedHeaders(headers),
                    }
                }
                return { url, headers }
            }
            const host = await this.pickCoverHost(p.pathQuery, p.host)
            if (host === "proxy") {
                return {
                    url: this.applyImageProxy(
                        "https://" + p.host + p.pathQuery),
                    headers: this.proxiedHeaders(headers),
                }
            }
            return {
                url: "https://" + (host || p.host) + p.pathQuery,
                headers,
            }
        },
        onImageLoad: async (url, comicId, epId) => {
            const referer = /^\d+$/.test(this.trim(comicId))
                && /^\d+$/.test(this.trim(epId))
                ? this.baseUrl + "/read/" + comicId + "/" + epId + ".html"
                : this.baseUrl + "/"
            // loadEp 已改写成代理 URL 的不重复代理；直连
            // URL 在代理路径胜出时补改写（下载/旧缓存等）
            const finalUrl = this.imageProxy
                && this.rememberedImagePath() === "proxy"
                ? this.applyImageProxy(url) : url
            const headers = this.imageHeaders(referer)
            return {
                url: finalUrl,
                headers: this.isProxiedUrl(finalUrl)
                    ? this.proxiedHeaders(headers) : headers,
            }
        },

        onClickTag: (namespace, tag) => {
            return { action: "search", keyword: tag, param: null }
        },
    }

    async loadInfoUncached(id) {
        const [detail, chapters] = await Promise.all([
            this.getPage("/detail/" + id + ".html",
                (body, domain) => this.parseDetail(body, domain, id)),
            this.getPage("/read/" + id + "/catalog",
                (body, domain) => this.parseCatalog(body, domain, id)),
        ])
        if (!chapters.size) {
            throw "这部漫画暂无可读章节，可能是未上架、需登录或站点改版"
        }
        detail.chapters = chapters
        detail.tags["章节"] = ["共 " + chapters.size + " 话"]
        return detail
    }

    parseDetail(body, domain, id) {
        const doc = new HtmlDocument(body)
        try {
            const titleEl = doc.querySelector(".book-title")
            const title = this.trim(titleEl && titleEl.text)
            if (!title) throw this.invalidPage(domain, "详情页")
            const coverImg = doc.querySelector("img.book-cover")
            const cover = this.rewriteCover(this.trim(coverImg
                && (coverImg.attributes.src
                    || coverImg.attributes["data-src"])))
            const names = (sel) => {
                const out = []
                for (const a of doc.querySelectorAll(sel)) {
                    const t = this.trim(a.text)
                    if (t && !out.includes(t)) out.push(t)
                }
                return out
            }
            const authors = names(".authorname a")
            const artists = names(".illname a")
            const tags = names(".tag-small-group.origin-left a.tag-small")
            const summary = doc.querySelector("#bookSummary content")
                || doc.querySelector("#bookSummary")
            const description = this.trim(summary && summary.text)
            let status = ""
            for (const e of doc.querySelectorAll(".book-meta em")) {
                const t = this.trim(e.text)
                if (t === "連載中" || t === "连载中") status = "连载中"
                if (t === "已完結" || t === "已完结") status = "已完结"
            }
            let updateTime = ""
            const metaL = doc.querySelector(".book-meta-l")
            const dateM = /(\d{4}-\d{1,2}-\d{1,2})/
                .exec(metaL ? metaL.text : "")
            if (dateM) updateTime = dateM[1]
            const tagMap = {}
            if (authors.length) tagMap["作者"] = authors
            if (artists.length
                && artists.join() !== authors.join()) {
                tagMap["原作"] = artists
            }
            if (tags.length) tagMap["标签"] = tags
            if (status) tagMap["状态"] = [status]
            return new ComicDetails({
                title,
                cover,
                description,
                tags: tagMap,
                chapters: new Map(),
                updateTime: updateTime || undefined,
                subId: id,
            })
        } finally {
            doc.dispose()
        }
    }

    // 目录：保留站点顺序；隐藏章（javascript:cid(1)）编码
    // 为「相邻章id~next/prev」，读时解析真实章 id。
    // 重名章节加卷名缀区分。
    parseCatalog(body, domain, id) {
        const doc = new HtmlDocument(body)
        try {
            const rows = []
            const collect = (root, volume) => {
                for (const li of root.querySelectorAll("li.chapter-li")) {
                    const a = li.querySelector("a")
                    if (!a) continue
                    const href = this.trim(a.attributes.href)
                    const title = this.trim(a.text)
                    if (!title) continue
                    const m = new RegExp("/read/" + id
                        + "/(\\d+)\\.html").exec(href)
                    if (m) {
                        rows.push({ epId: m[1], title, volume })
                    } else if (/^javascript:cid\(/.test(href)) {
                        rows.push({ epId: "", title, volume })
                    }
                }
            }
            const volumes = doc.querySelectorAll(".catalog-volume")
            if (volumes.length) {
                for (const vol of volumes) {
                    const bar = vol.querySelector(".chapter-bar h3")
                        || vol.querySelector(".chapter-bar")
                    let volume = this.trim(bar && bar.text)
                    const tail = /(\d+)\s*$/.exec(volume)
                    if (tail && volume.length > tail[1].length) {
                        volume = "第" + tail[1] + "卷"
                    }
                    collect(vol, volume)
                }
            }
            if (!rows.length) collect(doc, "")
            if (!rows.length) throw this.invalidPage(domain, "目录页")
            // 隐藏章借相邻章定位
            for (let i = 0; i < rows.length; i++) {
                if (rows[i].epId) continue
                const prev = rows[i - 1]
                const next = rows[i + 1]
                if (prev && /^\d+$/.test(prev.epId)) {
                    rows[i].epId = prev.epId + "~next"
                } else if (next && /^\d+$/.test(next.epId)) {
                    rows[i].epId = next.epId + "~prev"
                }
            }
            const titleCounts = new Map()
            for (const r of rows) {
                titleCounts.set(r.title,
                    (titleCounts.get(r.title) || 0) + 1)
            }
            const chapters = new Map()
            for (const r of rows) {
                if (!r.epId || chapters.has(r.epId)) continue
                const title = titleCounts.get(r.title) > 1 && r.volume
                    ? r.volume + " · " + r.title : r.title
                chapters.set(r.epId, title)
            }
            return chapters
        } finally {
            doc.dispose()
        }
    }

    // epId：纯数字直接用；「相邻章id~next/prev」经相邻章
    // 阅读页 ReadParams 解析隐藏章真实 id
    async resolveChapterId(comicId, epId) {
        const s = this.trim(epId)
        if (/^\d+$/.test(s)) return s
        const m = /^(\d+)~(next|prev)$/.exec(s)
        if (!m) {
            throw "无法解析章节编号，请从详情页重新打开这一话"
        }
        const neighbour = await this.fetchChapterPage(comicId, m[1], true)
        const target = m[2] === "next"
            ? neighbour.urlNext : neighbour.urlPrevious
        const hit = new RegExp("/read/" + comicId + "/(\\d+)\\.html")
            .exec(target || "")
        if (!hit) {
            throw "隐藏章节定位失败（相邻章没有给出链接），"
                + "请刷新目录后重试"
        }
        return hit[1]
    }

    // 显式 Cookie 头（保留登录 cookie、强制 night 值）：
    // 宿主 cookie 罐在跨域名 302 时可能丢 Cookie，且罐
    // 里旧 night 值不可控，阅读页重试时显式带上。
    chapterCookieHeader(domain, night) {
        const byName = new Map()
        try {
            for (const c of Network.getCookies(
                this.baseUrlFor(domain)) || []) {
                if (c && c.name) byName.set(c.name, c.value)
            }
        } catch (e) { /* 读不到就只带 night */ }
        byName.set("night", night)
        return [...byName.entries()]
            .map(([n, v]) => n + "=" + v).join("; ")
    }

    // 阅读页多组合顺序重试：无图桌面页不算成功（旧版
    // getPage 竞速先到先得，非 www 域名 302 丢 cookie
    // 回的桌面页会赢过 www 的正常页，真机实测）。
    // 组合：活跃域名罐 cookie -> www 显式 night=1 ->
    // www 显式 night=0+防缓存 -> www 桌面 UA+zh-TW ->
    // bilicomic 显式 night=1。解析出图片（或 VIP 标记，
    // 或相邻章定位只需 ReadParams）才返回；业务拒绝
    // （404/登录）立即抛，不空转。全无图返回最后一页
    // 并带各组合结果摘要，由 loadEp 报错。
    async fetchChapterPage(comicId, chapterId, allowNoImages) {
        const path = "/read/" + comicId + "/" + chapterId + ".html"
        const www = BiliManga.defaultDomain
        const desktopUA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) "
            + "AppleWebKit/537.36 (KHTML, like Gecko) "
            + "Chrome/131.0.0.0 Safari/537.36"
        const attempts = [
            { label: this.activeDomain + " 罐cookie",
                domain: this.activeDomain, headers: {} },
            { label: www + " night=1", domain: www,
                headers: { Cookie: this.chapterCookieHeader(www, "1") } },
            { label: www + " night=0 防缓存", domain: www,
                suffix: "?cache-time=no",
                headers: { Cookie: this.chapterCookieHeader(www, "0") } },
            { label: www + " 桌面UA night=1", domain: www,
                headers: {
                    Cookie: this.chapterCookieHeader(www, "1"),
                    "User-Agent": desktopUA,
                    "sec-ch-ua-mobile": "?0",
                    "sec-ch-ua-platform": "\"Windows\"",
                } },
            { label: "www.bilicomic.net night=1",
                domain: "www.bilicomic.net",
                headers: { Cookie: this.chapterCookieHeader(
                    "www.bilicomic.net", "1") } },
        ]
        const seen = new Set()
        const summaries = []
        let lastParsed = null
        for (const a of attempts) {
            const key = a.domain + "|" + a.label
            if (seen.has(key)) continue
            seen.add(key)
            try {
                const parsed = await this._attempt(
                    a.domain, path + (a.suffix || ""),
                    (body, domain) => this.parseChapterPage(
                        body, domain, comicId, chapterId),
                    10000,
                    { "Accept-Encoding": "gzip",
                        "cache-time": "no", ...a.headers })
                if (parsed.images.length || parsed.isVip
                    || (allowNoImages
                        && (parsed.urlNext || parsed.urlPrevious))) {
                    if (parsed.images.length) {
                        this.rememberDomain(a.domain)
                    }
                    parsed.attempts = summaries
                    return parsed
                }
                lastParsed = parsed
                summaries.push(a.label + "："
                    + (parsed.desktopOnly ? "桌面端提示无图" : "无图"))
            } catch (e) {
                if (e && e.fatal) throw e.message
                summaries.push(a.label + "："
                    + ((e && e.message) || String(e)))
            }
        }
        if (lastParsed) {
            lastParsed.attempts = summaries
            return lastParsed
        }
        throw "哔哩漫画阅读页加载失败（已自动尝试 "
            + summaries.length + " 套组合：" + summaries.join("；")
            + "），多为当前网络出口被站点风控，请重试或换个网络"
    }

    parseChapterPage(body, domain, comicId, chapterId) {
        const doc = new HtmlDocument(body)
        try {
            const images = []
            const content = doc.querySelector("#acontentz")
            const nodes = content
                ? content.querySelectorAll("img.imagecontent") : []
            for (const img of nodes) {
                let url = this.trim(img.attributes["data-src"]
                    || img.attributes.src)
                if (url.startsWith("//")) url = "https:" + url
                if (!/^https:\/\//i.test(url)) continue
                if (/sloading|book-cover-no|\/ads?\//i.test(url)) {
                    continue
                }
                images.push(url)
            }
            const params = /ReadParams\s*=\s*\{([\s\S]*?)\}/
                .exec(body)
            const field = (name) => {
                if (!params) return ""
                const m = new RegExp(name + "\\s*:\\s*'([^']*)'")
                    .exec(params[1])
                return m ? m[1] : ""
            }
            const scriptPath = images.length
                ? this.readerScriptPath(doc) : null
            return {
                images,
                scriptPath,
                isVip: field("chapterisvip") === "1",
                desktopOnly: /不支持桌面|不支持電腦|不支持电脑/
                    .test(body),
                urlNext: field("url_next"),
                urlPrevious: field("url_previous"),
                chapterId: field("chapterid") || chapterId,
            }
        } finally {
            doc.dispose()
        }
    }

    // 排序脚本：json2.js 之后的同站移动端 JS（文件名会变），
    // 老页面 chapterlog.js；只认静态目录单个 JS 文件
    readerScriptPath(doc) {
        const sources = doc.querySelectorAll("script[src]")
            .map((n) => this.trim(n.attributes.src))
        const jsonIdx = sources.findIndex(
            (src) => /\/scripts\/json2\.js(?:\?|$)/.test(src))
        const mobileRe = /\/themes\/mobile\/js\/[^/?#]+\.js(?:\?[^#]*)?$/
        let src = ""
        if (jsonIdx >= 0) {
            src = sources.slice(jsonIdx + 1)
                .find((s) => mobileRe.test(s)) || ""
        }
        if (!src) {
            src = sources.find((s) =>
                /\/themes\/mobile\/js\/chapterlog\.js/.test(s)) || ""
        }
        if (!src) return null
        const m = /^(?:(?:https:)?\/\/(?:www\.)?(?:bilimanga|bilicomic)\.net)?(\/themes\/mobile\/js\/[\w-]{1,80}\.js(?:\?v=[\w.-]{1,128})?)$/
            .exec(src)
        return m ? m[1] : null
    }

    /* ---------- 页序还原（只解析整数参数，不执行脚本） ---------- */

    // 规则段里的整数表达式只做加减乘求值，不运行网页代码
    ruleInteger(expr) {
        const text = String(expr).replace(/^\(([^()]+)\)$/, "$1")
        const parts = text.match(/0x[\da-f]+|\d+|[-+*]/gi)
        if (!parts || parts.join("") !== text || parts.length > 80) {
            return NaN
        }
        let sum = 0
        let term = 1
        let i = 0
        while (i < parts.length) {
            const sign = parts[i] === "-" ? -1 : 1
            if (sign === -1) i++
            if (i >= parts.length) return NaN
            const value = Number(parts[i++])
            term *= sign * value
            if (!Number.isSafeInteger(term)) return NaN
            if (i === parts.length) break
            const op = parts[i++]
            if (i === parts.length || !["+", "-", "*"].includes(op)) {
                return NaN
            }
            if (op === "*") continue
            sum += term
            if (!Number.isSafeInteger(sum)) return NaN
            term = op === "-" ? -1 : 1
        }
        return sum + term
    }

    // 从 JIEQI_READER_RULES 标记段识别洗牌参数：固定页数、
    // 章节种子系数/偏移、LCG 乘数/增量/模数。变量名混淆
    // 会变，按结构匹配；参数不全或不自洽返回 null。
    parseReaderRule(script) {
        if (typeof script !== "string" || script.length > 131072) {
            return null
        }
        const start = script.indexOf("JIEQI_READER_RULES_BEGIN")
        const end = script.indexOf("JIEQI_READER_RULES_END")
        if (start < 0 || end <= start) return null
        const code = script.slice(start, end).replace(/\s+/g, "")
        const init = /=([^,;=]{1,160}),[\w$]+=\[\],([\w$]+)=Number\([\w$]+\)\*\(([^()]+)\)\+\(([^()]+)\),([\w$]+)=\2;for\(/
            .exec(code)
        if (!init) return null
        const rest = code.slice(init.index + init[0].length)
        const loop = /;for\([^;{}]*;[^;{}]*;([\w$]+)--\)\{([\w$]+)=\(\2\*\(([^()]+)\)\+\(([^()]+)\)\)%\(([^()]+)\);/
            .exec(rest)
        if (!loop || loop[2] !== init[5]) return null
        const body = rest.slice(loop.index + loop[0].length)
        const swap = /^(?:var|let|const)([\w$]+)=Math(?:\.floor|\[(?:'floor'|"floor"|[\w$]+\(-?(?:0x[\da-fA-F]+|\d+)\))\])\(([\w$]+)\/\(([^()]+)\)\*\(([\w$]+)\+\(([^()]+)\)\)\),/
            .exec(body)
        if (!swap || swap[2] !== loop[2] || swap[4] !== loop[1]) {
            return null
        }
        const pair = /^([\w$]+)=([\w$]+)\[([\w$]+)\];\2\[\3\]=\2\[([\w$]+)\],\2\[\4\]=\1;?\}/
            .exec(body.slice(swap[0].length))
        if (!pair || pair[3] !== loop[1] || pair[4] !== swap[1]) {
            return null
        }
        const values = [init[1], init[3], init[4], loop[3],
            loop[4], loop[5], swap[3], swap[5]]
            .map((v) => this.ruleInteger(v))
        if (!values.every((n) => Number.isSafeInteger(n) && n >= 0)) {
            return null
        }
        const rule = {
            fixed: values[0], factor: values[1], offset: values[2],
            multiplier: values[3], increment: values[4],
            modulus: values[5],
        }
        if (!rule.modulus || rule.modulus !== values[6]
            || values[7] !== 1
            || !Number.isSafeInteger(
                rule.multiplier * rule.modulus + rule.increment)) {
            return null
        }
        return rule
    }

    async fetchReaderRule(scriptPath) {
        if (this._readerRuleCache
            && this._readerRuleCache.path === scriptPath
            && Date.now() < this._readerRuleCache.expires) {
            return this._readerRuleCache.rule
        }
        const rule = await this.getPage(scriptPath, (body, domain) => {
            const parsed = this.parseReaderRule(body)
            if (!parsed) throw this.invalidPage(domain, "图片排序脚本")
            return parsed
        })
        this._readerRuleCache = {
            path: scriptPath, rule, expires: Date.now() + 5 * 60 * 1000,
        }
        return rule
    }

    async restoreOrder(images, chapterId, scriptPath) {
        if (!scriptPath || images.length <= 1) return images
        let rule
        try {
            rule = await this.fetchReaderRule(scriptPath)
        } catch (e) {
            throw "无法确认本章图片顺序（排序脚本读取失败："
                + String(e) + "），请重试或打开原网页查看"
        }
        const { fixed, factor, offset, multiplier, increment,
            modulus } = rule
        if (images.length <= fixed + 1) return images
        const order = images.slice(fixed).map((_, i) => i)
        let state = Number(chapterId) * factor + offset
        if (!Number.isSafeInteger(state)) {
            throw "本章图片排序参数超出范围，请刷新目录后重试"
        }
        for (let i = order.length - 1; i > 0; i--) {
            const next = state * multiplier + increment
            if (!Number.isSafeInteger(next)) {
                throw "本章图片排序参数超出范围，请刷新目录后重试"
            }
            state = next % modulus
            const j = Math.floor(state / modulus * (i + 1))
            const t = order[i]
            order[i] = order[j]
            order[j] = t
        }
        const result = images.slice()
        order.forEach((page, slot) => {
            result[fixed + page] = images[fixed + slot]
        })
        return result
    }

    /* ---------- 正文图床探测 ---------- */

    splitImage(url) {
        const m = /^https:\/\/([^/]+)(\/[^#]*)$/i.exec(url)
        if (!m) return null
        return { host: m[1].toLowerCase(), pathQuery: m[2] }
    }

    rememberedImageHost() {
        if (this._goodImageHost) return this._goodImageHost
        try {
            const last = this.loadData("_last_good_image_host")
            if (typeof last === "string" && last.includes(".")) {
                return last
            }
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

    // 返回前大 Range 同时竞速探测候选图床（原图床 +
    // i.motiezw.com），谁先下完校验量谁胜并记住、改写
    // 整章域名。遇 403 自动换 headers 组合重试（见
    // imageHeaderCombos），胜出组合记住供正文加载用；
    // 全失败中文报错带原因，不返回下不动的图。
    // 填了图片代理时优先探测代理（直连被 IP 拦时靠
    // 它），代理失败回退直连组合，胜出路径记住。
    async probeAndRewriteImages(images, comicId, chapterId) {
        const parts = images.map((u) => this.splitImage(u))
        const first = parts.find(Boolean)
        if (!first) return images
        const selected = this.trim(this.loadSetting("imageHost"))
        const hosts = [...new Set([
            selected && selected !== "auto" ? selected : "",
            first.host,
            BiliManga.imageHost,
        ].filter(Boolean))]
        const referer = this.baseUrl + "/read/" + comicId
            + "/" + chapterId + ".html"
        const errors = []
        if (this.imageProxy) {
            if (this.rememberedImagePath() === "proxy"
                && Date.now() - (this._goodImagePathAt || 0)
                    < 10 * 60 * 1000) {
                return images.map((url) => this.applyImageProxy(url))
            }
            try {
                await this._probeImage(
                    this.applyImageProxy(
                        "https://" + first.host + first.pathQuery),
                    referer, 8000)
                this.rememberImagePath("proxy")
                return images.map((url) => this.applyImageProxy(url))
            } catch (e) {
                errors.push("图片代理 " + String(e))
            }
        }
        const remembered = this.rememberedImageHost()
        if (!this.imageProxy && remembered && hosts.includes(remembered)
            && this._goodImageHost === remembered
            && Date.now() - (this._goodImageAt || 0) < 10 * 60 * 1000) {
            return images.map((url, i) => parts[i]
                ? "https://" + remembered + parts[i].pathQuery : url)
        }
        const comboOrder = [...new Set([
            this.rememberedImageCombo(), 0, 1, 2, 3])]
        let combosTried = 0
        for (const combo of comboOrder) {
            combosTried++
            const deadline = Date.now() + 10000
            const pending = new Map()
            for (const host of hosts) {
                const remain = deadline - Date.now()
                const p = this._probeImage(
                    "https://" + host + first.pathQuery, referer,
                    Math.max(1000, Math.min(8000, remain)), combo)
                    .then(() => ({ ok: true }),
                        (e) => ({ ok: false, error: String(e) }))
                pending.set(host, p)
            }
            let saw403 = false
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
                    this.rememberImageCombo(combo)
                    if (this.imageProxy) {
                        this.rememberImagePath("direct")
                    }
                    return images.map((url, i) => parts[i]
                        ? "https://" + r.host + parts[i].pathQuery : url)
                }
                if (/HTTP 403/.test(r.error)) saw403 = true
                errors.push(r.host + " 组合" + combo + " " + r.error)
            }
            // 非 403（超时/5xx/太慢）换 headers 没用，不空转
            if (!saw403) break
        }
        throw "哔哩漫画图片加载失败：已自动尝试 " + hosts.length
            + " 个图床、" + combosTried + " 套请求头组合"
            + (this.imageProxy ? "和图片代理" : "") + "均不可用"
            + (errors.length ? "（" + errors.join("；") + "）" : "")
            + "。多半是当前 VPN 出口被图床拦截，"
            + "可换地区节点或关 VPN 后重试"
            + (this.imageProxy ? "，或检查图片代理是否部署正确"
                : "，或在源设置里填自建图片代理")
    }

    /* ---------- 账号登录 ---------- */

    async login(username, password) {
        const user = this.trim(username
            || this.loadSetting("accountUsername"))
        const pwd = password != null ? String(password)
            : String(this.loadSetting("accountPassword") || "")
        if (!user || !pwd) {
            throw "请先在源设置里填写哔哩漫画账号和密码"
        }
        if (this._loginBusy) throw "正在登录，请稍候"
        this._loginBusy = true
        try {
            const data = "username=" + encodeURIComponent(user)
                + "&password=" + encodeURIComponent(pwd)
                + "&act=login&usecookie=86400"
            let lastError = null
            for (const domain of this.candidateDomains()) {
                this.ensureNightCookie(domain)
                const origin = this.baseUrlFor(domain)
                let res
                try {
                    res = await Network.post(
                        origin + "/login.php?do=submit&jumpurl="
                        + encodeURIComponent(origin + "/"),
                        {
                            ...this.pageHeaders(origin + "/login.php"),
                            "Content-Type":
                                "application/x-www-form-urlencoded",
                        },
                        data)
                } catch (e) {
                    lastError = e
                    continue
                }
                const body = typeof res.body === "string" ? res.body : ""
                if (res.status >= 500 || res.status === 403
                    || res.status === 429) {
                    lastError = new Error(
                        "域名 " + domain + " 返回 HTTP " + res.status)
                    continue
                }
                const biz = this.businessError(body)
                if (biz) {
                    throw "哔哩漫画登录失败（服务器提示：" + biz
                        + "）：请确认账号和密码正确"
                        + "（没账号先在哔哩漫画官网注册）"
                }
                if (/name="frmlogin"|name="password"/.test(body)
                    && !this.hasLoginCookie()) {
                    throw "哔哩漫画登录失败：站点未接受这次登录，"
                        + "请确认账号和密码正确后重试"
                }
                this.rememberDomain(domain)
                this.ensureNightCookie(domain)
                try { this.deleteData("_logged_out") } catch (e) {}
                return "ok"
            }
            throw "哔哩漫画登录失败：已自动尝试多个域名仍连不上"
                + (lastError
                    ? "（" + (lastError.message || lastError) + "）" : "")
                + "，可换地区节点或关 VPN 后重试"
        } finally {
            this._loginBusy = false
        }
    }

    logout() {
        for (const domain of this.candidateDomains()) {
            try {
                Network.deleteCookies(this.baseUrlFor(domain))
            } catch (e) { /* 忽略 */ }
            this.ensureNightCookie(domain)
        }
        try { this.saveData("_logged_out", "1") } catch (e) {}
    }

    // 填了账号密码且没主动退出、登录 cookie 又不在时
    // 自动登录；失败不拦游客阅读
    async ensureLogin() {
        const user = this.trim(this.loadSetting("accountUsername"))
        const pwd = String(this.loadSetting("accountPassword") || "")
        if (!user || !pwd) return
        try {
            if (this.loadData("_logged_out")) return
        } catch (e) { /* 读不到就继续判断 */ }
        if (this.hasLoginCookie()) return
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
    }

    /* ---------- 链接识别与设置 ---------- */

    link = {
        domains: BiliManga.domains.slice(),
        linkToId: (url) => {
            const id = this.comicIdFromHref(url)
            if (id) return id
            const m = /\/read\/(\d+)\/catalog/.exec(String(url || ""))
            return m ? m[1] : null
        },
    }

    settings = {
        domain: {
            title: "主域名（失败自动切换）",
            type: "select",
            options: BiliManga.domains.map((d) => ({
                value: d,
                text: d === BiliManga.defaultDomain
                    ? d + "（默认）" : d,
            })),
            default: BiliManga.defaultDomain,
        },
        imageHost: {
            title: "图片图床（不可达自动换）",
            type: "select",
            options: [
                { value: "auto", text: "自动（竞速选快，推荐）" },
                {
                    value: "i.motiezw.com",
                    text: "i.motiezw.com 优先",
                },
            ],
            default: "auto",
        },
        imageProxy: {
            title: "图片代理地址（选填）",
            type: "input",
            default: "",
            description: "图床被当前网络拦截（全 403）时填自建"
                + "代理，默认空=直连。写法一（占位符，推荐）："
                + "https://你的域名/?url={url}；写法二（前缀）："
                + "https://你的域名/?url= 。填了优先走代理、"
                + "失败自动回退直连。Cloudflare Worker 示例见"
                + "源仓库 proxy-example/worker.js。",
        },
        accountUsername: {
            title: "哔哩漫画账号（选填）",
            type: "input",
            default: "",
            description: "游客可读大部分章节；VIP 章节填官方"
                + "账号和密码后点「登录哔哩漫画账号」。",
        },
        accountPassword: {
            title: "哔哩漫画密码（选填）",
            type: "input",
            default: "",
            description: "只存本机、只发哔哩漫画 HTTPS 登录接口。",
        },
        loginAccount: {
            title: "登录哔哩漫画账号",
            type: "callback",
            buttonText: "登录",
            callback: async () => {
                await this.login()
                UI.showMessage("哔哩漫画登录成功")
            },
        },
        logoutAccount: {
            title: "退出哔哩漫画登录",
            type: "callback",
            buttonText: "退出",
            callback: () => {
                this.logout()
                UI.showMessage("已退出哔哩漫画登录")
            },
        },
    }
}
