/**
 * W漫画源（漫读自维护源库）
 *
 * 接口参考：handahao 合集收录的 W漫画源 wmanhua.js
 * v1.0.3（用户现装上游版）与 NONO-ChisaKotegawa
 * venera-sources 的 wmanhua.js v1.1.0 核对的站点
 * 协议，2026-12-21 本机真实站点复测；本文件为重新
 * 实现的版本，未整段照抄。Venera 官方源库与
 * keiyoushi Mihon 扩展均无 W漫画（2026-12-21 查）。
 *
 * 协议要点（实测）：
 * - 站点只有 www.wmanhua.com（apex 与 m 子域连接
 *   被掐、无已知镜像），服务端渲染。首页分区今日
 *   推荐/热门漫画/本周排行/最近更新；最近更新
 *   /new?page=（每页 24 本、共 2 页）；排行 /hot
 *   （全站人气榜 + 人气/新作/收藏三榜面板）；
 *   分类 /sort?category/tag/status/order/page
 *   （每页 24 本）；搜索 /search?query&page。
 * - 作品 id 为数字或字母 slug（/comic/839.html、
 *   /comic/doupocangqiong.html），章节 key 为纯
 *   数字章节 id，与上游 v1.0.3 一致。详情页只
 *   渲染最新 12 话，全量目录 POST /comic/{数字
 *   contentId}（slug 作品 contentId 在详情脚本
 *   里，响应慢实测约 8 秒）；章节页
 *   /chapter/{contentId}-{章节id}.html 必须用
 *   数字 contentId，slug 拼章节实测 404（上游
 *   slug 作品阅读即栽在此），本源用 subId +
 *   id 映射修复。正文图由 totalPages +
 *   imgBaseUrl 拼接（1.webp 起），不执行网页
 *   脚本。图床 image4.wmanhua.com 与
 *   image1.wmanhua.com 同路径互通（封面/正文
 *   实测），无防盗链实测仍带 Referer/UA。
 * - 游客可读发现/分类/排行/搜索/详情/正文含
 *   最新章（实测）；登录 POST /login（JSON
 *   email/password/rememberMe），表单验证码
 *   初始隐藏、登录失败后服务器回 captchaRequired
 *   才要求算术验证码。详情「猜你喜欢」与首页
 *   「今日推荐」为推荐分区，不解析；页面注入的
 *   外链广告脚本/卡片一律过滤。
 *
 * 与上游源的主要差异：
 * - key 沿用上游的 "wmanhua"：换源保留书架/
 *   进度/设置，不能与上游版同时装。上游无源
 *   设置项，本源新增的域名/账号设置不冲突。
 * - 发现页热门漫画/本周排行/最近更新，不设
 *   「推荐」分区；分类含常用/分类/标签（带
 *   状态/排序选项），排行页人气/新作/收藏三榜。
 * - 域名错峰竞速（选定域名→www，失败同域名
 *   自动重试，站点偶发连接提前关闭实测），
 *   成功域名记住；默认可用不用手动切，可自填
 *   镜像。404/需登录等业务拒绝不换域名、直接
 *   中文报错带服务器提示，不误报网络问题。
 * - 正文/封面返回前用首图 256KB 大 Range 同时
 *   竞速图床（image4/image1/自填镜像）并按
 *   吞吐判可用，403 自动换请求头组合，胜出
 *   记住改写。
 * - 详情 5 分钟缓存 + 60 秒中文超时报错。
 * - 账号密码在源设置填（邮箱登录，密码只发
 *   官方 HTTPS www.wmanhua.com 登录接口，自填
 *   镜像不发密码），游客优先、需权限章节才
 *   自动登录，登录失效自动重登一次，退出后
 *   不自动；服务器要求验证码时中文报错说明
 *   源内不支持，不绕过验证码。
 *
 * 未实现：收藏同步、评论（漫读宿主暂未使用）。
 */
class Wmanhua extends ComicSource {
    name = "W漫画"

    key = "wmanhua"

    version = "1.0.0"

    minAppVersion = "1.6.0"

    url = "https://cdn.jsdelivr.net/gh/aaa0820/manga-reader-sources@main/wmanhua.js"

    description = "W漫画（漫读自维护版）"

    static defaultHost = "www.wmanhua.com"
    static hosts = [
        "www.wmanhua.com",
    ]
    static imageHosts = [
        "image4.wmanhua.com",
        "image1.wmanhua.com",
    ]
    static desktopUA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) "
        + "AppleWebKit/537.36 (KHTML, like Gecko) "
        + "Chrome/131.0.0.0 Safari/537.36"
    static mobileUA = "Mozilla/5.0 (Linux; Android 14; Pixel 7) "
        + "AppleWebKit/537.36 (KHTML, like Gecko) "
        + "Chrome/131.0.0.0 Mobile Safari/537.36"
    static probeBytes = 262144
    static probeMaxFullMs = 18000

    // 分类 category / 标签 tag / 状态 status：
    // 对齐上游 v1.0.3 并经站点分类页链接复核
    // （tag 66 站点不存在、89 与 23 同名「穿越」
    // 只留 23，新增 92 C108、93 古风）
    static categoryMap = [
        ["日本漫画", "category=1"], ["韩国漫画", "category=2"],
        ["大陆漫画", "category=3"], ["港台漫画", "category=4"],
        ["漫画", "category=5"],
    ]
    static tagMap = [
        ["欢乐", "tag=1"], ["生活", "tag=2"], ["爱情", "tag=3"],
        ["奇幻", "tag=4"], ["冒险", "tag=5"], ["轻改", "tag=6"],
        ["魔幻", "tag=7"], ["重生", "tag=8"], ["修仙", "tag=9"],
        ["校园", "tag=10"], ["悬疑", "tag=11"], ["侦探", "tag=12"],
        ["玄幻", "tag=13"], ["职场", "tag=14"], ["搞笑", "tag=15"],
        ["格斗", "tag=16"], ["游戏", "tag=17"], ["灵异", "tag=18"],
        ["性转", "tag=19"], ["仙侠", "tag=20"], ["都市", "tag=21"],
        ["后宫", "tag=22"], ["穿越", "tag=23"], ["百合", "tag=24"],
        ["转生", "tag=25"], ["女主", "tag=26"], ["热血", "tag=27"],
        ["末世", "tag=28"], ["异界", "tag=29"], ["异能", "tag=30"],
        ["长篇", "tag=31"], ["宫廷", "tag=32"], ["萌系", "tag=33"],
        ["系统", "tag=34"], ["魔法", "tag=35"], ["科幻", "tag=36"],
        ["日常", "tag=37"], ["惊悚", "tag=38"], ["末日", "tag=39"],
        ["历史", "tag=40"], ["四格", "tag=41"], ["音乐", "tag=42"],
        ["伪娘", "tag=43"], ["武侠", "tag=44"], ["励志", "tag=45"],
        ["机战", "tag=46"], ["耽美", "tag=47"], ["复仇", "tag=48"],
        ["养成", "tag=49"], ["同人", "tag=50"], ["舰娘", "tag=51"],
        ["东方", "tag=52"], ["治愈", "tag=53"], ["美食", "tag=54"],
        ["言情", "tag=55"], ["逆袭", "tag=56"], ["竞技", "tag=57"],
        ["节操", "tag=58"], ["战争", "tag=59"], ["爆笑", "tag=60"],
        ["爱倩", "tag=61"], ["生存", "tag=62"], ["恐怖", "tag=63"],
        ["妹控", "tag=64"], ["战斗", "tag=65"], ["舞蹈", "tag=67"],
        ["诡异", "tag=68"], ["网游", "tag=69"], ["病娇", "tag=70"],
        ["推理", "tag=71"], ["恋爱", "tag=72"], ["彩色", "tag=73"],
        ["其他", "tag=74"], ["TL", "tag=75"], ["宅系", "tag=76"],
        ["FATE", "tag=77"], ["C103", "tag=78"], ["C105", "tag=79"],
        ["歡樂向", "tag=80"], ["愛情", "tag=81"], ["冒險", "tag=82"],
        ["神鬼", "tag=83"], ["轻小说", "tag=84"], ["格鬥", "tag=85"],
        ["後宮", "tag=86"], ["C106", "tag=87"], ["C107", "tag=88"],
        ["性转换", "tag=90"], ["AA", "tag=91"], ["C108", "tag=92"],
        ["古风", "tag=93"],
    ]
    static statusMap = [["连载中", "status=1"], ["已完结", "status=2"]]
    static rankMap = [
        ["人气榜", "hot"], ["新作榜", "new"], ["收藏榜", "fav"],
    ]

    init() {
        this._infoCache = new Map()
        this._contentIds = new Map()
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
        return host.toLowerCase()
    }

    get selectedHost() {
        return Wmanhua.normalizeHost(this.loadSetting("domain"))
            || Wmanhua.defaultHost
    }

    get activeHost() {
        if (this._activeHost && this._activeFor === this.selectedHost) {
            return this._activeHost
        }
        try {
            const last = this.loadData("_last_good_host")
            const lastFor = this.loadData("_last_good_host_for")
            if (typeof last === "string" && last.includes(".")
                && lastFor === this.selectedHost) {
                return last
            }
        } catch (e) { /* 读不到就用选定域名 */ }
        return this.selectedHost
    }

    candidateHosts() {
        return [...new Set([this.activeHost, this.selectedHost,
            ...Wmanhua.hosts])]
    }

    rememberHost(host) {
        this._activeHost = host
        this._activeFor = this.selectedHost
        try {
            this.saveData("_last_good_host", host)
            this.saveData("_last_good_host_for", this.selectedHost)
        } catch (e) { /* 记不住不影响本次使用 */ }
    }

    pageHeaders(host, extra) {
        return {
            "User-Agent": Wmanhua.desktopUA,
            "Accept": "text/html,application/xhtml+xml,"
                + "application/xml;q=0.9,image/avif,image/webp,*/*;q=0.8",
            "Accept-Language": "zh-CN,zh;q=0.9,zh-TW;q=0.8",
            "Referer": "https://" + host + "/",
            ...(extra || {}),
        }
    }

    /* ---------- 页面请求：多域名错峰竞速 ---------- */

    // 从错误页提取服务器提示，没有则空
    serverTip(body) {
        const m = new RegExp("(当前内容不存在|内容不存在|漫画不存在|"
            + "章节不存在|页面不存在|不存在或已被删除|已下架|"
            + "需要登录|请先登录|登录后阅读|付费章节|会员专享|"
            + "金币不足|未找到[^<]{0,30}漫画)").exec(body || "")
        return m ? m[1] : ""
    }

    // parse(body, host) 返回结果；返回 null 表示该域名
    // 内容不可用（拦截页/结构不符）换下一个；抛
    // {message, fatal:true} 表示业务拒绝，不换域名。
    async _pageAttempt(path, host, timeoutMs, parse, opts) {
        let res
        let timer
        const method = (opts && opts.method) || "GET"
        try {
            const request = method === "POST"
                ? Network.post("https://" + host + path,
                    this.pageHeaders(host, opts && opts.headers),
                    (opts && opts.body) || "")
                : Network.get("https://" + host + path,
                    this.pageHeaders(host, opts && opts.headers))
            res = await Promise.race([
                request,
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
        if (res.status === 404) {
            const tip = this.serverTip(body)
            throw {
                message: "内容不存在（站点返回 404"
                    + (tip ? `，服务器提示：${tip}` : "")
                    + "），可能已下架或链接失效",
                fatal: true,
            }
        }
        if (res.status === 403 || res.status === 429 || res.status >= 500) {
            throw {
                message: `域名 ${host} 返回 HTTP ${res.status}`,
                fatal: false,
            }
        }
        if (res.status !== 200) {
            const tip = this.serverTip(body)
            throw {
                message: `W漫画返回 HTTP ${res.status}`
                    + (tip ? `（服务器提示：${tip}）` : ""),
                fatal: true,
            }
        }
        const parsed = parse(body, host)
        if (parsed == null) {
            throw {
                message: `域名 ${host} 返回的内容无法解析，可能是拦截页或站点改版`,
                fatal: false,
            }
        }
        return parsed
    }

    async fetchPage(path, parse, opts) {
        const o = opts || {}
        // 站点偶发连接提前关闭（实测）：候选域名竞速外
        // 再给默认域名留两次重试名额，错峰发出
        const queue = [...this.candidateHosts(),
            Wmanhua.defaultHost, Wmanhua.defaultHost]
        const deadline = Date.now() + (o.deadlineMs || 25000)
        const staggerMs = o.staggerMs || 2500
        const singleMs = o.timeoutMs || 12000
        let lastError = null
        let fatalError = null
        const attempt = async (host) => {
            const remain = deadline - Date.now()
            if (remain <= 0) throw { message: "请求超时", fatal: false }
            const data = await this._pageAttempt(
                path, host, Math.min(singleMs, remain), parse, o)
            this.rememberHost(host)
            return data
        }
        const pending = new Map()
        let started = 0
        let seq = 0
        const startNext = () => {
            if (started >= queue.length) return false
            const host = queue[started++]
            const id = seq++
            const p = attempt(host).then(
                (data) => ({ ok: true, data }),
                (e) => ({ ok: false, error: e }))
            pending.set(id, { host, p })
            return true
        }
        startNext()
        while (pending.size) {
            const racers = [...pending.entries()].map(([id, e]) =>
                e.p.then((r) => ({ id, host: e.host, ...r })))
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
            throw err
        }
        const detail = lastError && lastError.message
            ? `（${lastError.message}）` : ""
        throw `W漫画加载失败${detail}：已自动尝试 `
            + `${Math.max(started, 1)} 次仍失败，`
            + "可能是当前网络地区被限制或站点临时故障，"
            + "可关 VPN/换地区节点后重试"
    }

    /* ---------- 工具 ---------- */

    trim(v) { return String(v == null ? "" : v).trim() }

    cleanText(v) { return this.trim(v).replace(/\s+/g, " ") }

    // 作品 id 数字或 slug、章节 key 纯数字（上游同格式）；
    // 兼容完整链接
    comicIdFromHref(href) {
        const s = String(href || "")
        const m = /\/comic\/([^/?#]+?)\.html(?:[?#]|$)/.exec(s)
        if (m) return m[1]
        return /^[\w-]+$/.test(this.trim(s)) ? this.trim(s) : ""
    }

    chapterIdFromHref(href) {
        const m = /\/chapter\/[^/]+-(\d+)\.html/.exec(String(href || ""))
        return m ? m[1] : ""
    }

    absoluteUrl(url, host) {
        const u = this.trim(url).replace(/&amp;/g, "&")
        if (!u || u.startsWith("data:")) return ""
        if (/^https?:\/\//i.test(u)) return u
        if (u.startsWith("//")) return "https:" + u
        if (u.startsWith("/mh/")) {
            // 详情封面 data-line-path 只有图床路径
            return "https://" + Wmanhua.imageHosts[0] + u
        }
        if (u.startsWith("/")) return "https://" + host + u
        return "https://" + host + "/" + u
    }

    // 广告/外链卡过滤：只认真封面图（占位图/图标不算）
    isRealCover(url) {
        const u = String(url || "")
        if (!/^https?:\/\//i.test(u)) return false
        if (/loading|placeholder|favicon|logo|icon|qr\.png/i.test(u)) {
            return false
        }
        if (/\/resource\/image\/(?:loading|404)\./i.test(u)) return false
        return /\.(?:webp|jpg|jpeg|png)(?:\?|$)/i.test(u)
    }

    coverFromEl(el, host) {
        if (!el) return ""
        const img = el.querySelector("img")
        if (img) {
            for (const name of ["data-src", "src"]) {
                const url = this.absoluteUrl(img.attributes[name], host)
                if (this.isRealCover(url)) return url
            }
        }
        for (const sel of [".thumb", ".mini", ".cover"]) {
            const node = el.querySelector(sel)
            if (!node) continue
            const linePath = this.absoluteUrl(
                node.attributes["data-line-path"], host)
            if (this.isRealCover(linePath)) return linePath
            const style = node.attributes.style || ""
            const m = /background-image\s*:\s*url\(\s*["']?([^"')]+)["']?\s*\)/i
                .exec(style)
            if (m) {
                const url = this.absoluteUrl(m[1], host)
                if (this.isRealCover(url)) return url
            }
        }
        const style = el.attributes.style || ""
        const m = /background-image\s*:\s*url\(\s*["']?([^"')]+)["']?\s*\)/i
            .exec(style)
        if (m) {
            const url = this.absoluteUrl(m[1], host)
            if (this.isRealCover(url)) return url
        }
        return ""
    }

    /* ---------- 列表解析 ---------- */

    parseCard(el, host) {
        let link = null
        if (this.comicIdFromHref(el.attributes.href)
            && /\/comic\//.test(el.attributes.href || "")) {
            link = el
        } else {
            for (const a of el.querySelectorAll("a")) {
                if (/\/comic\/[^/]+\.html/.test(a.attributes.href || "")) {
                    link = a
                    break
                }
            }
        }
        if (!link) return null
        const id = this.comicIdFromHref(link.attributes.href)
        if (!id) return null
        const titleEl = el.querySelector("h3")
        let title = titleEl ? this.cleanText(titleEl.text) : ""
        if (!title) {
            title = this.cleanText(link.attributes["aria-label"])
                .replace(/^阅读/, "")
        }
        if (!title) {
            const thumb = el.querySelector(".thumb")
            if (thumb) {
                title = this.cleanText(thumb.attributes["aria-label"])
            }
        }
        if (!title) return null
        const cover = this.coverFromEl(el, host)
        const latestEl = el.querySelector(".comic-latest-chapter")
            || el.querySelector(".comic-chapter-label")
        const thumb = el.querySelector(".thumb")
        const metaEl = el.querySelector(".comic-meta")
        const subTitle = latestEl
            ? this.cleanText(latestEl.text)
            : (thumb && thumb.attributes["data-title"]
                ? this.cleanText(thumb.attributes["data-title"])
                : (metaEl ? this.cleanText(metaEl.text) : ""))
        return new Comic({
            id,
            title,
            cover: this.rewriteImageHost(cover),
            subTitle,
        })
    }

    parseCards(root, host) {
        const comics = []
        const seen = new Set()
        // 宿主与本地 harness 选择器都不保证逗号组合，逐个查
        for (const sel of ["a.book", "a.timeline-item",
            "article.comic-book", "article.comic-update",
            "article.comic-feature", "a.rank-row"]) {
            for (const el of root.querySelectorAll(sel)) {
                const comic = this.parseCard(el, host)
                if (comic && !seen.has(comic.id)) {
                    seen.add(comic.id)
                    comics.push(comic)
                }
            }
            if (comics.length) break
        }
        return comics
    }

    maxPageOf(body, page, count) {
        const m = /pager-input"[^>]*\bmax="(\d+)"/.exec(body)
            || /第\s*\d+\s*\/\s*(\d+)\s*页/.exec(body)
        if (m) {
            const n = Number(m[1])
            if (Number.isInteger(n) && n > 0) return n
        }
        return count >= 24 ? page + 1 : page
    }

    async loadList(path, page) {
        return this.fetchPage(path, (body, host) => {
            const doc = new HtmlDocument(body)
            const comics = this.parseCards(doc, host)
            if (!comics.length) {
                if (/未找到|暂无|没有找到|无结果|共找到 0/.test(body)) {
                    return { comics: [], maxPage: page }
                }
                return null
            }
            return {
                comics,
                maxPage: this.maxPageOf(body, page, comics.length),
            }
        })
    }

    /* ---------- 发现页（无推荐分区） ---------- */

    explore = [
        {
            title: "W漫画",
            type: "singlePageWithMultiPart",
            load: async () => {
                return this.fetchPage("/", (body, host) => {
                    const doc = new HtmlDocument(body)
                    const wanted = ["热门漫画", "本周排行", "最近更新"]
                    const covers = {}
                    for (const comic of this.parseCards(doc, host)) {
                        if (comic.cover) covers[comic.id] = comic.cover
                    }
                    const out = {}
                    for (const section of doc.querySelectorAll("section")) {
                        const h2 = section.querySelector("h2")
                        const title = h2 ? this.cleanText(h2.text) : ""
                        if (!wanted.includes(title) || out[title]) continue
                        let comics = this.parseCards(section, host)
                        if (!comics.length && title === "本周排行") {
                            // 排行 aside 可能不在 section 内
                            comics = []
                        }
                        for (const comic of comics) {
                            if (!comic.cover && covers[comic.id]) {
                                comic.cover = covers[comic.id]
                            }
                        }
                        if (comics.length) {
                            out[title] = comics.slice(0, 12)
                        }
                    }
                    if (!out["本周排行"]) {
                        // 排行 aside 嵌在热门 section 内，且页面
                        // 还有导航抽屉 aside，按标题找
                        let aside = null
                        for (const node of doc.querySelectorAll("aside")) {
                            const h2 = node.querySelector("h2")
                            if (h2 && this.cleanText(h2.text)
                                === "本周排行") {
                                aside = node
                                break
                            }
                        }
                        if (aside) {
                            const comics = []
                            const seen = new Set()
                            for (const li of aside.querySelectorAll("li")) {
                                const comic = this.parseCard(li, host)
                                if (comic && !seen.has(comic.id)) {
                                    seen.add(comic.id)
                                    if (!comic.cover && covers[comic.id]) {
                                        comic.cover = covers[comic.id]
                                    }
                                    comics.push(comic)
                                }
                            }
                            if (comics.length) out["本周排行"] = comics
                        }
                    }
                    // 按固定顺序输出，今日推荐不收
                    const ordered = {}
                    for (const title of wanted) {
                        if (out[title]) ordered[title] = out[title]
                    }
                    if (!Object.keys(ordered).length) return null
                    return ordered
                })
            },
        },
    ]

    /* ---------- 分类与排行 ---------- */

    category = {
        title: "W漫画",
        enableRankingPage: true,
        parts: [
            {
                name: "常用",
                type: "fixed",
                categories: ["最近更新", "排行榜", "连载中", "已完结"],
                categoryParams: ["new", "ranking",
                    "status=1", "status=2"],
                itemType: "category",
            },
            {
                name: "分类",
                type: "fixed",
                categories: ["全部",
                    ...Wmanhua.categoryMap.map((e) => e[0])],
                categoryParams: ["",
                    ...Wmanhua.categoryMap.map((e) => e[1])],
                itemType: "category",
            },
            {
                name: "标签",
                type: "fixed",
                categories: ["全部",
                    ...Wmanhua.tagMap.map((e) => e[0])],
                categoryParams: ["",
                    ...Wmanhua.tagMap.map((e) => e[1])],
                itemType: "category",
            },
        ],
    }

    async loadRank(panel, page) {
        if (page > 1) return { comics: [], maxPage: 1 }
        const key = Wmanhua.rankMap.some((e) => e[1] === panel)
            ? panel : "hot"
        return this.fetchPage("/hot", (body, host) => {
            const doc = new HtmlDocument(body)
            const root = doc.querySelector(
                `[data-panel="${key}"]`) || doc
            const comics = []
            const seen = new Set()
            for (const el of root.querySelectorAll("a.book")) {
                const comic = this.parseCard(el, host)
                if (comic && !seen.has(comic.id)) {
                    seen.add(comic.id)
                    comics.push(comic)
                }
            }
            if (!comics.length) return null
            return { comics, maxPage: 1 }
        })
    }

    categoryComics = {
        load: async (category, param, options, page) => {
            const p = Math.max(1, page || 1)
            const s = this.trim(param)
            if (s === "ranking" || category === "排行榜") {
                return this.loadRank("hot", p)
            }
            if (s === "new" || category === "最近更新") {
                return this.loadList("/new?page=" + p, p)
            }
            const o = options || []
            const optValue = (i) => {
                const v = this.trim(o[i]).split("-")[0].trim()
                return v === "x" ? "" : v
            }
            let base = s
            if (!base && category && category !== "全部") {
                const maps = [Wmanhua.categoryMap, Wmanhua.tagMap,
                    Wmanhua.statusMap]
                for (const map of maps) {
                    const found = map.find((e) => e[0] === category)
                    if (found) { base = found[1]; break }
                }
            }
            const parts = []
            if (base) parts.push(base)
            const status = optValue(0)
            if (status && !/^status=/.test(base)) parts.push(status)
            const order = optValue(1)
            if (/^order=(?:asc|desc)$/.test(order)) parts.push(order)
            parts.push("page=" + p)
            return this.loadList("/sort?" + parts.join("&"), p)
        },
        optionList: [
            {
                options: ["x-全部状态", "status=1-连载中",
                    "status=2-已完结"],
                showWhen: ["全部",
                    ...Wmanhua.categoryMap.map((e) => e[0]),
                    ...Wmanhua.tagMap.map((e) => e[0])],
            },
            {
                options: ["order=desc-更新逆序", "order=asc-更新正序"],
                showWhen: ["全部", "连载中", "已完结",
                    ...Wmanhua.categoryMap.map((e) => e[0]),
                    ...Wmanhua.tagMap.map((e) => e[0])],
            },
        ],
        ranking: {
            options: Wmanhua.rankMap.map((e) => `${e[1]}-${e[0]}`),
            load: async (option, page) => {
                return this.loadRank(option, Math.max(1, page || 1))
            },
        },
    }

    /* ---------- 搜索 ---------- */

    search = {
        load: async (keyword, options, page) => {
            const kw = this.trim(keyword)
            if (!kw) throw "请输入搜索关键词"
            const p = Math.max(1, page || 1)
            return this.loadList(
                "/search?query=" + encodeURIComponent(kw)
                    + "&page=" + p, p)
        },
    }

    /* ---------- 账号登录（游客优先，验证码不绕过） ---------- */

    savedCredentials() {
        try {
            return {
                account: String(this.loadSetting("account") || "").trim(),
                password: String(this.loadSetting("password") || ""),
            }
        } catch (e) { return { account: "", password: "" } }
    }

    async login(account, password) {
        const saved = this.savedCredentials()
        const user = String(account != null ? account : saved.account).trim()
        const pwd = password != null ? String(password) : saved.password
        if (!user || !pwd) {
            throw "请先在源设置里填写 W漫画邮箱和密码"
        }
        if (this._loginBusy) throw "正在登录，请稍候"
        this._loginBusy = true
        try {
            // 密码只发官方 HTTPS，自填镜像域名不参与登录。
            // 站点偶发连接提前关闭，网络失败自动重试
            // （最多 3 次），业务拒绝不重试。
            let res
            let lastError = null
            for (let attempt = 0; attempt < 3 && !res; attempt++) {
                try {
                    res = await Network.post(
                        "https://" + Wmanhua.defaultHost + "/login",
                        {
                            "User-Agent": Wmanhua.desktopUA,
                            "Accept-Language": "zh-CN,zh;q=0.9",
                            "Referer": "https://"
                                + Wmanhua.defaultHost + "/login",
                            "Content-Type": "application/json",
                        },
                        JSON.stringify({
                            email: user,
                            password: pwd,
                            rememberMe: true,
                        }))
                } catch (e) {
                    lastError = e
                }
            }
            if (!res) {
                throw "W漫画登录请求失败："
                    + (lastError && lastError.message
                        ? lastError.message : lastError)
                    + "（已自动重试 3 次），可换节点后重试"
            }
            const body = typeof res.body === "string" ? res.body : ""
            if (res.status === 403 || res.status === 429
                || res.status >= 500) {
                throw `W漫画登录失败（官方站点返回 HTTP ${res.status}），`
                    + "可换节点后重试"
            }
            let data = null
            try { data = JSON.parse(body) } catch (e) { /* 非 JSON */ }
            if (data && data.success) {
                try {
                    this.saveData("_wmanhua_logged_in", "1")
                    this.deleteData("_logged_out")
                } catch (e) { /* 记不住不影响本次会话 cookie */ }
                return "ok"
            }
            const tip = data && this.cleanText(data.message)
            if (data && data.captchaRequired) {
                throw "W漫画登录失败"
                    + (tip ? `（服务器提示：${tip}）` : "")
                    + "，服务器要求输入验证码，源内不支持验证码登录。"
                    + "请核对邮箱密码；密码无误仍被要求验证码时，"
                    + "先在 W漫画官网登录一次，稍后再在源里重试"
            }
            throw "W漫画登录失败"
                + (tip ? `（服务器提示：${tip}）` : "")
                + "，请核对邮箱密码（没账号先在 W漫画官网注册）"
        } finally {
            this._loginBusy = false
        }
    }

    logout() {
        for (const host of this.candidateHosts()) {
            try { Network.deleteCookies("https://" + host) } catch (e) { /* 忽略 */ }
        }
        try {
            this.deleteData("_wmanhua_logged_in")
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
            return "https://www.wmanhua.com/register"
        },
    }

    /* ---------- 图片图床竞速与请求头组合 ---------- */

    // 图片 URL -> {host, path}；带签名参数的不改写图床
    splitImage(url) {
        if (/[?#]/.test(String(url || ""))) return null
        const m = /^https:\/\/([^/]+)(\/.*)$/i.exec(String(url || ""))
        if (!m) return null
        return { host: m[1].toLowerCase(), path: m[2] }
    }

    get customImageHost() {
        return Wmanhua.normalizeHost(
            this.loadSetting("customImageHost"))
    }

    candidateImageHosts(originalHost) {
        return [...new Set([
            this.customImageHost,
            ...Wmanhua.imageHosts,
            originalHost,
        ].filter(Boolean))]
    }

    rememberedImageHost() {
        if (this._goodImageHost
            && this._goodImageFor === this.customImageHost) {
            return this._goodImageHost
        }
        try {
            const last = this.loadData("_last_good_image_host")
            const lastFor = this.loadData("_last_good_image_host_for")
            if (typeof last === "string" && last.includes(".")
                && lastFor === this.customImageHost) {
                return last
            }
        } catch (e) { /* 读不到就重新探测 */ }
        return ""
    }

    rememberImageHost(host) {
        this._goodImageHost = host
        this._goodImageFor = this.customImageHost
        this._goodImageAt = Date.now()
        try {
            this.saveData("_last_good_image_host", host)
            this.saveData("_last_good_image_host_for", this.customImageHost)
        } catch (e) { /* 记不住不影响本次使用 */ }
    }

    rewriteImageHost(url) {
        const host = this.rememberedImageHost()
        if (!host) return url
        const parts = this.splitImage(url)
        if (!parts || !Wmanhua.imageHosts.includes(parts.host)) {
            return url
        }
        return "https://" + host + parts.path
    }

    imageCombos(comicId, epId) {
        const referer = /^\d+$/.test(this.trim(comicId))
            && /^\d+$/.test(this.trim(epId))
            ? "https://" + this.activeHost + "/chapter/"
                + this.trim(comicId) + "-" + this.trim(epId) + ".html"
            : "https://" + this.activeHost + "/"
        return [
            {
                "User-Agent": Wmanhua.desktopUA,
                "Accept": "image/avif,image/webp,image/*,*/*;q=0.8",
                "Accept-Language": "zh-CN,zh;q=0.9",
                "Referer": referer,
            },
            {
                "User-Agent": Wmanhua.desktopUA,
                "Accept": "image/avif,image/webp,image/*,*/*;q=0.8",
                "Accept-Language": "zh-TW,zh;q=0.9,zh-CN;q=0.8",
                "Referer": "https://www.wmanhua.com/",
            },
            {
                "User-Agent": Wmanhua.mobileUA,
                "Accept": "image/avif,image/webp,image/*,*/*;q=0.8",
                "Accept-Language": "zh-CN,zh;q=0.9",
                "Referer": referer,
            },
            {
                "User-Agent": Wmanhua.desktopUA,
                "Accept": "image/*,*/*;q=0.8",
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

    // 单图床探测：首图大 Range（前 256KB）模拟整图下载，
    // 按吞吐估算整图耗时，太慢判不可用（小请求能过不
    // 代表整图能下）
    async _probeImageHost(host, path, headers, timeoutMs) {
        let res
        let timer
        const startedAt = Date.now()
        try {
            res = await Promise.race([
                Network.get("https://" + host + path, {
                    ...headers,
                    "Range": `bytes=0-${Wmanhua.probeBytes - 1}`,
                }),
                new Promise((_, reject) => {
                    timer = setTimeout(() => reject(new Error(
                        `下载校验量超时（${Math.round(timeoutMs / 1000)} 秒未下完 `
                        + `${Math.round(Wmanhua.probeBytes / 1024)}KB）`)),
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
        if (type && !/^image\//i.test(type)) {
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
            if (estFullMs > Wmanhua.probeMaxFullMs) {
                throw `下载太慢（${Math.round(received / 1024)}KB 用了 `
                    + `${(elapsed / 1000).toFixed(1)} 秒，整图预计 `
                    + `${Math.round(estFullMs / 1000)} 秒）`
            }
        } else if (!total && received > 0
            && received < Wmanhua.probeBytes
            && received / elapsed < 16) {
            throw `下载太慢（吞吐约 ${Math.round(received / elapsed)}KB/s）`
        }
        return host
    }

    // 图床同时竞速谁先下完校验量谁胜；整组 403/失败时
    // 换下一套请求头组合再竞速，胜出图床+组合记住
    async pickImageHost(firstUrl, comicId, epId) {
        const parts = this.splitImage(firstUrl)
        if (!parts) return ""
        const remembered = this.rememberedImageHost()
        if (remembered && this._goodImageHost === remembered
            && Date.now() - (this._goodImageAt || 0) < 10 * 60 * 1000) {
            return remembered
        }
        const hosts = this.candidateImageHosts(parts.host)
        const combos = this.imageCombos(comicId, epId)
        const order = [this.rememberedCombo, ...combos.keys()]
            .filter((v, i, a) => a.indexOf(v) === i && v < combos.length)
        const errors = []
        for (const comboIndex of order) {
            const deadline = Date.now() + 10000
            const pending = new Map()
            for (const host of hosts) {
                const remain = deadline - Date.now()
                const p = this._probeImageHost(
                    host, parts.path, combos[comboIndex],
                    Math.max(1000, Math.min(8000, remain)))
                    .then(() => ({ ok: true }),
                        (e) => ({ ok: false, error: String(e) }))
                pending.set(host, p)
            }
            while (pending.size) {
                const racers = [...pending.entries()].map(
                    ([host, p]) => p.then((r) => ({ host, ...r })))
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
        throw "W漫画图片加载失败：已自动尝试 "
            + `${hosts.length} 个图床 × ${order.length} 套请求头组合均不可用`
            + (errors.length ? `（${errors.slice(0, 6).join("；")}）` : "")
            + "。多半是当前 VPN 出口拦截或拖慢了图床，"
            + "可换地区节点或关 VPN 后重试"
    }

    async rewriteImages(images, comicId, epId) {
        const first = images.map((u) => this.splitImage(u)).find(Boolean)
        if (!first) return images
        const host = await this.pickImageHost(
            "https://" + first.host + first.path, comicId, epId)
        if (!host) return images
        return images.map((url) => {
            const p = this.splitImage(url)
            if (!p || !Wmanhua.imageHosts.includes(p.host)) {
                return url
            }
            return "https://" + host + p.path
        })
    }

    /* ---------- 详情与章节 ---------- */

    rememberContentId(id, contentId) {
        if (!this._contentIds) this._contentIds = new Map()
        this._contentIds.set(id, contentId)
        try {
            this.saveData("_content_id_" + id, contentId)
        } catch (e) { /* 记不住不影响本次阅读 */ }
    }

    knownContentId(id) {
        if (/^\d+$/.test(id)) return id
        if (this._contentIds && this._contentIds.has(id)) {
            return this._contentIds.get(id)
        }
        try {
            const saved = this.loadData("_content_id_" + id)
            if (typeof saved === "string" && /^\d+$/.test(saved)) {
                return saved
            }
        } catch (e) { /* 查不到就查详情 */ }
        return ""
    }

    parseInfoHead(body, host, id) {
        const doc = new HtmlDocument(body)
        const titleEl = doc.querySelector(".profile-title h1")
            || doc.querySelector("h1")
        const title = titleEl ? this.cleanText(titleEl.text) : ""
        if (!title) {
            const tip = this.serverTip(body)
            if (tip) {
                throw {
                    message: `W漫画详情加载失败（服务器提示：${tip}），`
                        + "可能已下架或链接失效",
                    fatal: true,
                }
            }
            return null
        }
        const contentMatch = /(?:const|let|var)\s+contentId\s*=\s*['"](\d+)['"]/
            .exec(body)
        const contentId = contentMatch ? contentMatch[1]
            : (/^\d+$/.test(id) ? id : "")
        let cover = ""
        const profile = doc.querySelector(".comic-profile")
        if (profile) cover = this.coverFromEl(profile, host)
        if (!this.isRealCover(cover)) cover = ""
        let author = ""
        let type = ""
        let updateTime = ""
        for (const p of doc.querySelectorAll(".profile-meta p")) {
            const text = this.cleanText(p.text)
            if (/作者[：:]/.test(text)) {
                author = text.replace(/作者[：:]/g, "").trim()
            }
            if (/类型[：:]/.test(text)) {
                type = text.replace(/类型[：:]/g, "").trim()
            }
            const timeEl = p.querySelector("time")
            if (timeEl) {
                updateTime = this.cleanText(timeEl.text)
                    || this.trim(timeEl.attributes.datetime)
            }
        }
        const statusEl = doc.querySelector(".profile-title span")
        let status = statusEl ? this.cleanText(statusEl.text) : ""
        status = status.replace(/^状态[：:]\s*/, "")
        const tags = []
        for (const a of doc.querySelectorAll(".profile-tags a")) {
            const t = this.cleanText(a.text)
            if (t && !tags.includes(t)) tags.push(t)
        }
        const descEl = doc.querySelector(".profile-desc")
        const description = descEl ? this.cleanText(descEl.text) : ""
        // 详情可见目录为最新 12 话倒序，用于校验全量
        // 接口的顺序方向（不拿它当完整目录）
        const visibleIds = []
        const listEl = doc.querySelector("#chaptersList")
        if (listEl) {
            for (const a of listEl.querySelectorAll("a")) {
                const cid = this.chapterIdFromHref(a.attributes.href)
                if (cid && !visibleIds.includes(cid)) {
                    visibleIds.push(cid)
                }
            }
        }
        const countEl = doc.querySelector("#chapterCount")
        const countMatch = countEl
            ? /共\s*(\d+)\s*[话話章]/.exec(countEl.text) : null
        return {
            title, contentId, cover, author, type, updateTime,
            status, tags, description, visibleIds,
            expected: countMatch ? Number(countMatch[1]) : 0,
        }
    }

    async loadChapters(head, id) {
        if (!head.contentId) {
            throw "W漫画详情没有返回完整目录标识，"
                + "可能是站点改版，请稍后重试"
        }
        const list = await this.fetchPage(
            "/comic/" + head.contentId,
            (body) => {
                let data
                try { data = JSON.parse(body) } catch (e) {
                    return null
                }
                if (!data || data.code !== 0 || !data.data
                    || !Array.isArray(data.data.chapters)) {
                    const tip = data
                        && this.cleanText(data.message || data.msg)
                    throw {
                        message: "W漫画完整目录加载失败"
                            + (tip ? `（服务器提示：${tip}）` : "")
                            + "，请稍后重试",
                        fatal: true,
                    }
                }
                const chapters = data.data.chapters
                    .filter((ch) => ch && /^\d+$/.test(String(ch.id))
                        && this.cleanText(ch.chapterName))
                    .map((ch) => [String(ch.id),
                        this.cleanText(ch.chapterName),
                        ch.contentId])
                if (!chapters.length) {
                    throw {
                        message: "W漫画详情没有返回章节，"
                            + "可能已下架、版权清理或站点改版",
                        fatal: true,
                    }
                }
                if (chapters.some((ch) => ch[2] != null
                    && String(ch[2]) !== head.contentId)) {
                    return null
                }
                const ids = chapters.map((ch) => ch[0])
                if (new Set(ids).size !== ids.length) return null
                if (head.visibleIds.some(
                    (cid) => !ids.includes(cid))) {
                    return null
                }
                if (head.expected
                    && chapters.length < head.expected) {
                    return null
                }
                // 可见目录倒序（最新在前）：全量接口若与
                // 它同向则整体反转成正序，保证「下一章」
                if (head.visibleIds.length > 1
                    && ids.indexOf(head.visibleIds[0])
                        < ids.indexOf(
                            head.visibleIds[head.visibleIds.length - 1])) {
                    chapters.reverse()
                }
                return chapters.map((ch) => [ch[0], ch[1]])
            },
            {
                method: "POST",
                headers: {
                    "X-Requested-With": "XMLHttpRequest",
                    "Accept": "application/json, text/plain, */*",
                    "Referer": "https://" + this.activeHost
                        + "/comic/" + id + ".html",
                },
                // 全量目录接口响应慢（实测 8~33 秒），
                // 单请求放宽到 45 秒且不并行重复打同一
                // 慢接口（错峰大于单请求超时，失败才重试）
                timeoutMs: 45000,
                staggerMs: 46000,
                deadlineMs: 58000,
            })
        return new Map(list)
    }

    async loadInfoFull(id) {
        const head = await this.fetchPage(
            "/comic/" + encodeURIComponent(id) + ".html",
            (body, host) => this.parseInfoHead(body, host, id))
        if (head.contentId) this.rememberContentId(id, head.contentId)
        const chapters = await this.loadChapters(head, id)
        const tagGroups = {}
        if (head.author) tagGroups["作者"] = [head.author]
        const statusTags = [head.status, head.type].filter(Boolean)
        if (statusTags.length) tagGroups["状态"] = statusTags
        if (head.tags.length) tagGroups["标签"] = head.tags
        return new ComicDetails({
            title: head.title,
            subTitle: head.author,
            cover: this.rewriteImageHost(head.cover),
            description: head.description,
            tags: tagGroups,
            updateTime: head.updateTime,
            chapters,
            // 章节 URL 必须用数字 contentId，slug 作品
            // 靠 subId 把数字 id 传给 loadEp
            subId: head.contentId || id,
            thumbnails: head.cover
                ? [this.rewriteImageHost(head.cover)] : [],
            url: "https://" + this.activeHost
                + "/comic/" + id + ".html",
        })
    }

    // 正文图：totalPages + imgBaseUrl 字符串拼接，
    // 只解释官网的拼接形状，不执行网页脚本
    parseChapter(body, host) {
        const countMatch = /\btotalPages\s*=\s*(?:parseInt\(\s*["']?)?(\d+)/
            .exec(body)
            || /\bvar\s+num\s*=\s*eval\(\s*["']?\s*(\d+)/
                .exec(body)
        const exprMatch = /\bimgBaseUrl\s*=\s*([^;]+)/.exec(body)
        let base = ""
        if (exprMatch) {
            const values = []
            const shape = exprMatch[1].replace(
                /"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'/g,
                (token) => {
                    values.push(token.slice(1, -1).replace(
                        /\\(u[0-9a-f]{4}|x[0-9a-f]{2}|[\s\S])/gi,
                        (_, c) => {
                            if (/^u/i.test(c)) {
                                return String.fromCharCode(
                                    parseInt(c.slice(1), 16))
                            }
                            if (/^x/i.test(c)) {
                                return String.fromCharCode(
                                    parseInt(c.slice(1), 16))
                            }
                            return { n: "\n", r: "\r", t: "\t" }[c] || c
                        }))
                    return "S"
                }).replace(/\s+/g, "")
            if (shape === "S+(S||S)+S") {
                base = values[0] + (values[1] || values[2]) + values[3]
            } else if (shape === "S") {
                base = values[0]
            } else if (shape === "S+S" || shape === "S+S+S") {
                base = values.join("")
            }
        }
        if (!base) {
            const legacy = /\bvar\s+pasd\s*=\s*["']([^"']+)["']/
                .exec(body)
            if (legacy) base = legacy[1]
        }
        const count = countMatch ? Number(countMatch[1]) : 0
        base = this.absoluteUrl(base, host)
        if (Number.isInteger(count) && count >= 1 && count <= 10000
            && /^https:\/\//.test(base)
            && this.isRealCover(base + "1.webp")) {
            if (!base.endsWith("/")) base += "/"
            return Array.from(
                { length: count }, (_, i) => base + (i + 1) + ".webp")
        }
        const tip = this.serverTip(body)
        if (/请先登录|需要登录|登录后|付费|会员专享|金币不足|解锁/.test(body)) {
            throw {
                message: "这一话需要登录/付费后阅读"
                    + (tip ? `（服务器提示：${tip}）` : "")
                    + "。在源设置填 W漫画邮箱密码后会自动登录重试；"
                    + "已登录仍不行多半是账号没有该章权限",
                fatal: true,
                auth: true,
            }
        }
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
                            "W漫画详情加载超时（60 秒）：多半是站点"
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
            const eid = this.chapterIdFromHref(epId)
                || (/^\d+$/.test(this.trim(epId))
                    ? this.trim(epId) : "")
            if (!eid) {
                throw "无法解析章节编号，请从详情页重新打开这一话"
            }
            let cid = this.knownContentId(this.trim(comicId))
            if (!cid) {
                // slug 作品且没走过详情：先查详情拿数字 id
                const key = this.comicIdFromHref(comicId)
                if (!key) {
                    throw "无法解析漫画编号，请从详情页重新打开这一话"
                }
                const head = await this.fetchPage(
                    "/comic/" + encodeURIComponent(key) + ".html",
                    (body, host) => this.parseInfoHead(body, host, key))
                cid = head.contentId
                if (!cid) {
                    throw "W漫画没有返回作品数字编号，"
                        + "可能是站点改版，请稍后重试"
                }
                this.rememberContentId(key, cid)
            }
            const load = () => this.fetchPage(
                "/chapter/" + cid + "-" + eid + ".html",
                (body, host) => this.parseChapter(body, host))
            let images
            try {
                images = await load()
            } catch (e) {
                // 需登录/付费：填了邮箱密码就登录（失效
                // 重登）后重试一次；游客无账号直接抛回
                if (!e || !e.auth) throw e
                const { account, password } = this.savedCredentials()
                let loggedOut = false
                try { loggedOut = !!this.loadData("_logged_out") } catch (err) { /* 忽略 */ }
                if (!account || !password || loggedOut) throw e
                try {
                    this.deleteData("_wmanhua_logged_in")
                } catch (err) { /* 忽略 */ }
                await this.login(account, password)
                images = await load()
            }
            if (!images.length) {
                throw "这一话没有返回图片，可能是需要登录/付费、"
                    + "已下架或站点改版"
            }
            return { images: await this.rewriteImages(images, cid, eid) }
        },

        onImageLoad: async (url, comicId, epId) => {
            const combos = this.imageCombos(
                this.knownContentId(this.trim(comicId))
                    || this.trim(comicId), epId)
            const index = Math.min(
                this.rememberedCombo, combos.length - 1)
            return {
                url: this.rewriteImageHost(url),
                headers: combos[index],
            }
        },

        onThumbnailLoad: async (url) => {
            let out = this.rewriteImageHost(url)
            try {
                const parts = this.splitImage(out)
                if (parts
                    && Wmanhua.imageHosts.includes(parts.host)) {
                    const winner = await this.pickImageHost(out, "", "")
                    if (winner) {
                        out = "https://" + winner + parts.path
                    }
                }
            } catch (e) { /* 探测失败退回原地址 */ }
            const combos = this.imageCombos("", "")
            const index = Math.min(
                this.rememberedCombo, combos.length - 1)
            return { url: out, headers: combos[index] }
        },

        onClickTag: (namespace, tag) => {
            if (namespace === "标签") {
                const found = Wmanhua.tagMap
                    .find((e) => e[0] === tag)
                if (found) {
                    return {
                        action: "category",
                        keyword: tag,
                        param: found[1],
                    }
                }
            }
            return { action: "search", keyword: tag, param: null }
        },

        idMatch: "^https?://(?:www\\.)?wmanhua\\.com/comic/[\\w-]+\\.html$",

        link: {
            domains: ["www.wmanhua.com", "wmanhua.com"],
            linkToId: (url) => {
                const id = this.comicIdFromHref(url)
                return id || null
            },
        },
    }

    settings = {
        domain: {
            title: "主域名（失败自动切换）",
            type: "input",
            default: Wmanhua.defaultHost,
            description: "默认 www.wmanhua.com，一般不用改。"
                + "有镜像时填镜像域名，优先竞速、失败自动回默认。",
        },
        customImageHost: {
            title: "镜像图床（选填）",
            type: "input",
            default: "",
            description: "默认图床 image4.wmanhua.com 与 "
                + "image1.wmanhua.com 自动竞速选快。有镜像图床时"
                + "填域名，优先竞速、失败自动回默认。",
        },
        account: {
            title: "邮箱（游客可读，需权限章节才需要）",
            type: "input",
            default: "",
        },
        password: {
            title: "密码（只发官方 HTTPS 登录接口）",
            type: "input",
            default: "",
        },
        loginButton: {
            title: "登录 W漫画账号",
            type: "callback",
            buttonText: "登录",
            callback: async () => {
                await this.login()
                UI.showMessage("W漫画登录成功")
            },
        },
        logoutButton: {
            title: "退出 W漫画登录",
            type: "callback",
            buttonText: "退出",
            callback: () => {
                this.logout()
                UI.showMessage("已退出 W漫画登录")
            },
        },
    }
}
