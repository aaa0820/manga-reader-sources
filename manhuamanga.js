/**
 * 漫畫manga源（漫读自维护源库）
 *
 * 接口参考：keiyoushi Mihon 扩展 zh/manhuamanga
 * （漫画manga，www.mh03.com，MCCMSWeb 主题：
 * /category/order/hits|addtime/page/N 列表、
 * /search/{关键词}/{页} 搜索、.comic-list
 * .comic-item 卡片、.comic-main-info 详情、
 * #chapter-list .chapter-item 章节、img[data-src]
 * 正文图、封面需站点 Referer、搜索验证码与
 * 429 限流）核对的站点协议，2026-12-21 本机
 * 真实站点复测；本文件为重新实现的版本，未整段
 * 照抄。handahao 合集与 Venera 官方源库无同站
 * 源，key 用 Mihon 扩展名 "manhuamanga"，作品
 * id 为站点 slug（如 yirenzhixia），章节 key 为
 * chapter_{作品数字id}_{章节id}.html。
 *
 * 协议要点（实测）：
 * - 游客可读发现/分类/排行/搜索/详情/章节/
 *   正文（含最新章）。站点登录有图形验证码
 *   （/user/login 的 pcode + /api/code，实测），
 *   源内不实现登录、不绕验证码；付费/需登录
 *   章节中文报错。
 * - 发现走 /custom/top 总人气排行榜、分类列表
 *   人气/更新排序与 /custom/end 完结页，不解析
 *   首页（避开热门推荐分区与广告卡）；排行页
 *   /custom/top 的 rank-item 与 comic-item
 *   去重合并。分类组合路径
 *   /category/finish/{1|2}/order/{hits|addtime}
 *   /tags/{id}/page/N 实测可用。
 * - 封面 comic.5um.net、正文图 manhua.5um.net，
 *   无 Referer 实测回 HTML 拦截页（Mihon 注
 *   567），防盗链头已带全；两图床同路径互通
 *   待验，返回前首图 256KB 大 Range 同时竞速
 *   候选图床验吞吐，403/拦截页自动换请求头
 *   组合，胜出图床+组合记住改写（旧书架封面
 *   也经注册改写）。
 * - 章节目录站点升序（第1话在前，公告在尾，
 *   实测），保持原序保证「下一章」方向。
 * - 搜索过频回 429「搜索过于频繁」（Mihon 注），
 *   中文报错提示稍后再试；搜索触发验证码
 *   （code-div）时中文说明，不静默空结果。
 *
 * 与 Mihon 扩展的主要差异：
 * - 发现页总人气排行/最近更新/最新上架/已完结，
 *   不设推荐分区（/custom/recom 热门推荐不收）；
 *   分类含常用/题材（带排序/状态选项）；排行
 *   总人气/人气/更新三榜。
 * - 域名错峰竞速（www.mh03.com→mh03.com→
 *   自填镜像，失败自动重试），成功域名记住；
 *   404/不存在/验证码等业务拒绝不换域名、
 *   直接中文报错带服务器提示，不误报网络。
 * - 详情 5 分钟缓存 + 60 秒中文超时报错。
 *
 * 未实现：账号登录（图形验证码）、收藏同步、
 * 评论（漫读宿主暂未使用）。
 */
class ManhuaManga extends ComicSource {
    name = "漫畫manga"

    key = "manhuamanga"

    version = "1.0.0"

    minAppVersion = "1.6.0"

    url = "https://cdn.jsdelivr.net/gh/aaa0820/manga-reader-sources@main/manhuamanga.js"

    description = "漫畫manga（漫读自维护版）"

    // Mihon 标 MIXED，声明成人源
    isAdult = true

    static bases = ["https://www.mh03.com", "https://mh03.com"]
    static imageHosts = ["manhua.5um.net", "comic.5um.net"]
    static desktopUA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:150.0) "
        + "Gecko/20100101 Firefox/150.0"
    static chromeUA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) "
        + "AppleWebKit/537.36 (KHTML, like Gecko) "
        + "Chrome/131.0.0.0 Safari/537.36"
    static mobileUA = "Mozilla/5.0 (Linux; Android 14; Pixel 7) "
        + "AppleWebKit/537.36 (KHTML, like Gecko) "
        + "Chrome/131.0.0.0 Mobile Safari/537.36"
    static probeBytes = 262144
    static probeMaxFullMs = 18000

    // 题材分类：站点 /category/ 实测（2026-12-21）
    static categoryMap = [
        ["全部", ""], ["热血", "6"], ["冒险", "7"],
        ["科幻", "8"], ["霸总", "9"], ["玄幻", "10"],
        ["校园", "11"], ["修真", "12"], ["搞笑", "13"],
        ["穿越", "14"], ["后宫", "15"], ["耽美", "16"],
        ["恋爱", "17"], ["悬疑", "18"], ["恐怖", "19"],
        ["战争", "20"], ["动作", "21"], ["同人", "22"],
        ["竞技", "23"], ["励志", "24"], ["架空", "25"],
        ["灵异", "26"], ["百合", "27"], ["古风", "28"],
        ["生活", "29"], ["真人", "30"], ["都市", "31"],
        ["日常", "48"], ["神鬼", "49"], ["幽默爆笑", "50"],
        ["推理", "51"], ["青春", "52"], ["爆笑", "53"],
        ["纯爱", "54"], ["剧情", "55"], ["逆袭", "56"],
        ["少年", "57"], ["奇幻冒险", "58"], ["美食", "59"],
        ["奇幻", "60"], ["唯美", "61"], ["治愈", "62"],
        ["爱情", "63"], ["TL", "64"], ["搞笑喜剧", "65"],
        ["合集", "66"], ["短篇", "67"], ["后宫·宮廷", "68"],
        ["格斗", "69"], ["魔幻", "70"], ["恐怖·惊悚", "71"],
        ["西幻", "72"], ["推理悬疑", "73"], ["韩漫", "74"],
        ["脑洞", "75"], ["暗黑", "76"], ["欢乐向", "77"],
        ["长条", "78"], ["武侠", "79"], ["大女主", "80"],
        ["异形", "81"],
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
        return ManhuaManga.normalizeBase(
            this.loadSetting("api_host"))
    }

    get selectedBase() {
        return this.customBase || ManhuaManga.bases[0]
    }

    get activeBase() {
        if (this._activeBase && this._activeFor === this.selectedBase) {
            return this._activeBase
        }
        try {
            const last = ManhuaManga.normalizeBase(
                this.loadData("_last_good_base"))
            const lastFor = this.loadData("_last_good_base_for")
            if (last && lastFor === this.selectedBase) return last
        } catch (e) { /* 读不到就用选定域名 */ }
        return this.selectedBase
    }

    candidateBases() {
        return [...new Set([this.activeBase, this.selectedBase,
            ...ManhuaManga.bases]), this.activeBase]
    }

    rememberBase(base) {
        this._activeBase = base
        this._activeFor = this.selectedBase
        try {
            this.saveData("_last_good_base", base)
            this.saveData("_last_good_base_for", this.selectedBase)
        } catch (e) { /* 记不住不影响本次使用 */ }
    }

    headersFor(base) {
        return {
            "User-Agent": ManhuaManga.desktopUA,
            "Accept": "text/html,application/xhtml+xml,"
                + "application/xml;q=0.9,*/*;q=0.8",
            "Accept-Language": "zh-CN,zh;q=0.9,zh-TW;q=0.8",
            "Referer": base + "/",
        }
    }

    /* ---------- 页面请求：多域名错峰竞速 ---------- */

    // parse(body, base) 返回结果；返回 null 表示
    // 内容无法解析（拦截页/改版），换域名重试；
    // 抛 {fatal:true} 表示业务拒绝直接报错
    async _pageAttempt(base, path, parse, timeoutMs) {
        let res
        let timer
        try {
            res = await Promise.race([
                Network.get(base + path, this.headersFor(base)),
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
        if (res.status === 429) {
            throw {
                message: "漫畫manga请求过于频繁（HTTP 429）"
                    + "，请等一会儿再重试",
                fatal: true,
            }
        }
        if (res.status === 404) {
            throw {
                message: "漫畫manga页面不存在（HTTP 404），"
                    + "可能已下架或链接失效",
                fatal: true,
            }
        }
        if (res.status === 403 || res.status >= 500
            || (res.status >= 300 && res.status < 400)) {
            throw {
                message: `域名 ${base} 返回 HTTP ${res.status}`,
                fatal: false,
            }
        }
        if (res.status !== 200) {
            throw {
                message: `漫畫manga返回 HTTP ${res.status}`,
                fatal: true,
            }
        }
        if (/\/err\/comic/.test(body.slice(0, 2000))
            && body.length < 5000) {
            throw {
                message: "漫畫manga作品不存在或已下架"
                    + "（站点跳转到错误页）",
                fatal: true,
            }
        }
        const result = parse(body, base)
        if (result == null) {
            throw {
                message: `域名 ${base} 返回的内容无法解析，可能是拦截页或站点改版`,
                fatal: false,
            }
        }
        return result
    }

    async fetchPage(path, parse, opts) {
        const o = opts || {}
        const queue = this.candidateBases()
        const deadline = Date.now() + (o.deadlineMs || 25000)
        const staggerMs = o.staggerMs || 2500
        const singleMs = o.timeoutMs || 12000
        let lastError = null
        let fatalError = null
        const attempt = async (base) => {
            const remain = deadline - Date.now()
            if (remain <= 0) throw { message: "请求超时", fatal: false }
            const result = await this._pageAttempt(
                base, path, parse, Math.min(singleMs, remain))
            this.rememberBase(base)
            return result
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
        if (fatalError) throw new Error(fatalError.message)
        const detail = lastError && lastError.message
            ? `（${lastError.message}）` : ""
        throw `漫畫manga加载失败${detail}：已自动尝试 `
            + `${Math.max(started, 1)} 次仍失败，`
            + "可能是当前网络地区被限制或站点临时故障，"
            + "可关 VPN/换地区节点后重试"
    }

    /* ---------- 工具与列表解析 ---------- */

    trim(v) { return String(v == null ? "" : v).trim() }

    cleanText(v) { return this.trim(v).replace(/\s+/g, " ") }

    comicIdFromHref(href) {
        const s = this.trim(href)
        const m = /\/comic_([A-Za-z0-9_-]+)\.html(?:[?#]|$)/.exec(s)
            || /^([A-Za-z0-9_-]+)$/.exec(s)
        return m ? m[1] : ""
    }

    absoluteUrl(url, base) {
        const u = this.trim(url).replace(/&amp;/g, "&")
        if (!u || u.startsWith("data:")) return ""
        if (/^https?:\/\//i.test(u)) return u
        if (u.startsWith("//")) return "https:" + u
        if (u.startsWith("/")) return base + u
        return base + "/" + u
    }

    // 广告/外链卡过滤：只认站点作品链接与真封面图
    isRealCover(url) {
        const u = String(url || "")
        if (!/^https?:\/\//i.test(u)) return false
        if (/loading|placeholder|favicon|logo|icon|load\.gif/i
            .test(u)) {
            return false
        }
        return /\.(?:webp|jpg|jpeg|png)(?:\?|$)/i.test(u)
    }

    // 封面图床 comic.5um.net 与正文图床
    // manhua.5um.net 同路径不互通（实测正文路径
    // 在封面图床 404），两类图分别竞速、分别记住
    imageKind(url) {
        return String(url || "").includes("/comic/cover/")
            ? "cover" : "page"
    }

    rememberedImageHost(kind) {
        const field = kind === "cover"
            ? "_goodCoverHost" : "_goodPageHost"
        if (this[field]) return this[field]
        try {
            const v = this.loadData("_last_good_" + kind + "_host")
            if (ManhuaManga.imageHosts.includes(v)) return v
        } catch (e) { /* 忽略 */ }
        return ""
    }

    rememberImageHost(kind, host) {
        const field = kind === "cover"
            ? "_goodCoverHost" : "_goodPageHost"
        const atField = kind === "cover"
            ? "_goodCoverAt" : "_goodPageAt"
        this[field] = host
        this[atField] = Date.now()
        try {
            this.saveData("_last_good_" + kind + "_host", host)
        } catch (e) { /* 记不住不影响本次使用 */ }
    }

    rewriteImageHost(url) {
        const host = this.rememberedImageHost(this.imageKind(url))
        if (!host) return url
        return String(url || "").replace(
            /^https:\/\/(?:manhua|comic)\.5um\.net(\/.*)$/i,
            "https://" + host + "$1")
    }

    coverFromImg(img, base) {
        if (!img) return ""
        for (const name of ["data-src", "data-original", "src"]) {
            const url = this.absoluteUrl(
                img.attributes[name], base)
            if (this.isRealCover(url)) {
                return this.rewriteImageHost(url)
            }
        }
        return ""
    }

    parseCard(el, base) {
        const link = el.querySelector("h3 a")
            || el.querySelector("a")
        const id = link
            ? this.comicIdFromHref(link.attributes.href) : ""
        if (!id) return null
        const img = el.querySelector("img")
        const title = this.cleanText(link.attributes.title)
            || this.cleanText(link.text)
            || this.cleanText(img && img.attributes.alt)
        if (!title) return null
        const authorEl = el.querySelector(".comic-author")
        return new Comic({
            id,
            title,
            cover: this.coverFromImg(img, base),
            subTitle: authorEl
                ? this.cleanText(authorEl.text) : "",
        })
    }

    parseListing(body, base, page) {
        const doc = new HtmlDocument(body)
        if (doc.querySelector("#code-div")) {
            throw {
                message: "漫畫manga搜索触发了图形验证码，"
                    + "宿主暂不支持源内输入验证码。"
                    + "请换个网络/节点后重试，或稍后再搜",
                fatal: true,
            }
        }
        const comics = []
        const seen = new Set()
        const selectors = [".comic-list .comic-item",
            ".comic-item", ".rank-top-item", ".rank-item"]
        for (const selector of selectors) {
            for (const el of doc.querySelectorAll(selector)) {
                const comic = this.parseCard(el, base)
                if (comic && !seen.has(comic.id)) {
                    seen.add(comic.id)
                    comics.push(comic)
                }
            }
            if (comics.length && selector !== ".rank-top-item") {
                break
            }
        }
        if (!comics.length) {
            if (/没有找到|暂无|未找到|无结果|0\s*条结果/
                .test(body.replace(/<[^>]+>/g, ""))) {
                return { comics: [], maxPage: 1 }
            }
            return null
        }
        // 分页：末页的「下一页」指向自身
        let maxPage = Math.max(1, page || 1)
        const pagination = doc.querySelector(".pagination")
        if (pagination) {
            const next = pagination.querySelector("a.next")
            const current = pagination.querySelector("a.on")
            const nextHref = next
                ? String(next.attributes.href || "") : ""
            const currentHref = current
                ? String(current.attributes.href || "") : ""
            if (nextHref && nextHref !== currentHref) {
                maxPage = (page || 1) + 1
            }
            for (const a of pagination.querySelectorAll("a")) {
                const n = parseInt(this.cleanText(a.text), 10)
                if (Number.isFinite(n) && n > maxPage) {
                    maxPage = n
                }
            }
        }
        return { comics, maxPage }
    }

    loadListing(path, page) {
        return this.fetchPage(path,
            (body, base) => this.parseListing(body, base, page))
    }

    categoryPath(page, order, finish, tagId) {
        let path = "/category"
        if (finish) path += "/finish/" + finish
        if (order) path += "/order/" + order
        if (tagId) path += "/tags/" + tagId
        path += "/page/" + Math.max(1, page || 1)
        return path
    }

    /* ---------- 发现页（无推荐分区） ---------- */

    explore = [
        {
            title: "漫畫manga",
            type: "singlePageWithMultiPart",
            load: async () => {
                const sections = [
                    ["总人气排行", () => this.loadListing(
                        "/custom/top", 1)],
                    ["最近更新", () => this.loadListing(
                        this.categoryPath(1, "addtime"), 1)],
                    ["最新上架", () => this.loadListing(
                        "/custom/new", 1)],
                    ["已完结", () => this.loadListing(
                        "/custom/end", 1)],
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
                        || "漫畫manga首页没有返回任何内容，可关 VPN/换节点重试"
                }
                return out
            },
        },
    ]

    /* ---------- 分类与排行 ---------- */

    category = {
        title: "漫畫manga",
        enableRankingPage: true,
        parts: [
            {
                name: "常用",
                type: "fixed",
                categories: ["总人气排行", "最近更新",
                    "最新上架", "已完结", "排行榜"],
                categoryParams: ["top", "update", "new",
                    "end", "ranking"],
                itemType: "category",
            },
            {
                name: "题材",
                type: "fixed",
                categories: ManhuaManga.categoryMap
                    .map((e) => e[0]),
                categoryParams: ManhuaManga.categoryMap
                    .map((e) => "tags:" + e[1]),
                itemType: "category",
            },
        ],
    }

    categoryComics = {
        load: async (category, param, options, page) => {
            const s = this.trim(param)
            const p = Math.max(1, page || 1)
            if (s === "top" || s === "ranking"
                || category === "总人气排行"
                || category === "排行榜") {
                return this.loadListing("/custom/top", 1)
            }
            if (s === "new" || category === "最新上架") {
                return this.loadListing("/custom/new", 1)
            }
            if (s === "end" || category === "已完结") {
                return this.loadListing("/custom/end", 1)
            }
            const order = ["hits", "addtime"]
                .includes(options && options[0])
                ? options[0] : "hits"
            const finish = ["1", "2"]
                .includes(options && options[1])
                ? options[1] : ""
            if (s === "update" || category === "最近更新") {
                return this.loadListing(
                    this.categoryPath(p, "addtime", finish), p)
            }
            const m = /^tags:(\d*)$/.exec(s)
            if (m) {
                return this.loadListing(
                    this.categoryPath(p, order, finish, m[1]), p)
            }
            const found = ManhuaManga.categoryMap
                .find((e) => e[0] === category)
            if (found) {
                return this.loadListing(this.categoryPath(
                    p, order, finish, found[1]), p)
            }
            throw "无法识别的分类，请从分类页重新进入"
        },
        optionList: [
            {
                options: [
                    "hits-人气",
                    "addtime-更新时间",
                ],
                notShowWhen: null,
                showWhen: null,
            },
            {
                options: [
                    "-全部状态",
                    "1-连载",
                    "2-完结",
                ],
                notShowWhen: null,
                showWhen: null,
            },
        ],
        ranking: {
            options: [
                "top-总人气排行",
                "hits-人气排行",
                "addtime-更新排行",
            ],
            load: async (option, page) => {
                const p = Math.max(1, page || 1)
                if (option === "top") {
                    return this.loadListing("/custom/top", 1)
                }
                return this.loadListing(this.categoryPath(
                    p, option === "addtime" ? "addtime" : "hits"), p)
            },
        },
    }

    /* ---------- 搜索 ---------- */

    search = {
        load: async (keyword, options, page) => {
            const kw = this.trim(keyword)
            if (!kw) throw "请输入搜索关键词"
            const p = Math.max(1, page || 1)
            return this.loadListing(
                "/search/" + encodeURIComponent(kw) + "/" + p, p)
        },
        optionList: [],
    }

    /* ---------- 图片探测与请求头组合 ---------- */

    imageCombos(comicId, epId) {
        const base = this.activeBase
        const referer = epId
            ? base + "/" + this.trim(epId)
            : base + "/comic_" + this.trim(comicId) + ".html"
        return [
            {
                "User-Agent": ManhuaManga.desktopUA,
                "Accept": "image/avif,image/webp,image/*,*/*;q=0.8",
                "Accept-Language": "zh-CN,zh;q=0.9",
                "Referer": referer,
            },
            {
                "User-Agent": ManhuaManga.chromeUA,
                "Accept": "image/avif,image/webp,image/*,*/*;q=0.8",
                "Accept-Language": "zh-CN,zh;q=0.9",
                "Referer": base + "/",
            },
            {
                "User-Agent": ManhuaManga.mobileUA,
                "Accept": "image/avif,image/webp,image/*,*/*;q=0.8",
                "Accept-Language": "zh-TW,zh;q=0.9",
                "Referer": referer,
            },
            {
                "User-Agent": ManhuaManga.desktopUA,
                "Accept": "*/*",
                "Accept-Language": "en-US,en;q=0.9",
                "Referer": base + "/",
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
                    "Range": `bytes=0-${ManhuaManga.probeBytes - 1}`,
                }),
                new Promise((_, reject) => {
                    timer = setTimeout(() => reject(new Error(
                        `下载校验量超时（${Math.round(timeoutMs / 1000)} 秒未下完 `
                        + `${Math.round(ManhuaManga.probeBytes / 1024)}KB）`)),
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
            throw `返回的不是图片（${type}，可能是防盗链拦截页）`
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
            if (estFullMs > ManhuaManga.probeMaxFullMs) {
                throw `下载太慢（${Math.round(received / 1024)}KB 用了 `
                    + `${(elapsed / 1000).toFixed(1)} 秒，整图预计 `
                    + `${Math.round(estFullMs / 1000)} 秒）`
            }
        } else if (!total && received > 0
            && received < ManhuaManga.probeBytes
            && received / elapsed < 16) {
            throw `下载太慢（吞吐约 ${Math.round(received / elapsed)}KB/s）`
        }
    }

    // 候选图床同时竞速谁先下完校验量谁胜；整组
    // 失败换下一套请求头组合再竞速，胜出记住。
    // 全页封面共享一次探测
    async pickImageHost(url, comicId, epId) {
        const m = /^https:\/\/(?:manhua|comic)\.5um\.net(\/.*)$/i
            .exec(String(url || ""))
        if (!m) return ""
        const kind = this.imageKind(url)
        const remembered = this.rememberedImageHost(kind)
        const atField = kind === "cover"
            ? "_goodCoverAt" : "_goodPageAt"
        if (remembered && this[atField]
            && Date.now() - this[atField] < 10 * 60 * 1000) {
            return remembered
        }
        const pickField = kind === "cover"
            ? "_pickCoverPromise" : "_pickPagePromise"
        if (this[pickField]) return this[pickField]
        const path = m[1]
        const originalHost = /^https:\/\/([^/]+)/i.exec(url)[1]
        const hosts = [...new Set(
            [remembered, originalHost,
                ...ManhuaManga.imageHosts].filter(Boolean))]
        const combos = this.imageCombos(comicId, epId)
        this[pickField] = (async () => {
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
                        this.rememberImageHost(kind, r.host)
                        this.rememberCombo(comboIndex)
                        return r.host
                    }
                    errors.push(
                        `${r.host} 组合${comboIndex + 1} ${r.error}`)
                }
            }
            throw "漫畫manga图片加载失败：已自动尝试 "
                + `${hosts.length} 个图床 × ${combos.length} 套请求头组合均不可用`
                + (errors.length
                    ? `（${errors.slice(0, 6).join("；")}）` : "")
                + "。多半是当前 VPN 出口拦截或拖慢了图床，"
                + "可换地区节点或关 VPN 后重试"
        })()
        try {
            return await this[pickField]
        } finally {
            this[pickField] = null
        }
    }

    /* ---------- 详情与章节 ---------- */

    parseDetail(body, base, id) {
        const doc = new HtmlDocument(body)
        const info = doc.querySelector(".comic-main-info")
        if (!info) return null
        const titleEl = info.querySelector("h1")
        const title = this.cleanText(titleEl && titleEl.text)
            .replace(/^《/, "").replace(/》$/, "")
        if (!title) return null
        const stats = info.querySelectorAll(".stat-item span")
            .map((el) => this.cleanText(el.text))
        let author = ""
        let rating = ""
        for (const stat of stats) {
            if (stat.startsWith("作者：")) {
                author = stat.slice(3).trim()
            }
            if (stat.startsWith("评分：")) {
                rating = stat.slice(3).trim()
            }
        }
        const tagEls = info.querySelectorAll(".comic-tags .tag")
            .map((el) => this.cleanText(el.text))
            .filter(Boolean)
        const tags = tagEls.length
            ? tagEls[0].split(/\s+/).filter(Boolean) : []
        const status = tagEls[1] || ""
        const coverImg = doc.querySelector(".comic-cover-large img")
            || info.querySelector("img")
        const descEl = doc.querySelector(".comic-description p")
        const description = descEl
            ? this.cleanText(descEl.text) : ""
        // 章节站点升序，保持原序；只认 chapter_ 链接
        const chapters = new Map()
        const chapterEls = doc.querySelectorAll(
            "#chapter-list .chapter-item a")
        for (const a of chapterEls) {
            const href = String(a.attributes.href || "")
            const m = /\/(chapter_\d+_\d+\.html)(?:[?#]|$)/
                .exec(href)
            if (!m || chapters.has(m[1])) continue
            chapters.set(m[1],
                this.cleanText(a.text)
                || `第${chapters.size + 1}话`)
        }
        if (!chapters.size) {
            throw {
                message: "漫畫manga详情没有返回章节，"
                    + "可能已下架、版权清理，或该作品需登录后查看"
                    + "（站点登录有图形验证码，源内无法代登）",
                fatal: true,
            }
        }
        const tagGroups = {}
        if (author) tagGroups["作者"] = [author]
        if (tags.length) tagGroups["标签"] = tags
        if (status) tagGroups["状态"] = [status]
        if (rating) tagGroups["评分"] = [rating]
        const cover = this.coverFromImg(coverImg, base)
        return new ComicDetails({
            title,
            subTitle: author,
            cover,
            description,
            tags: tagGroups,
            chapters,
            thumbnails: cover ? [cover] : [],
            url: base + "/comic_" + id + ".html",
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
                const promise = this.fetchPage(
                    "/comic_" + key + ".html",
                    (body, base) => this.parseDetail(body, base, key))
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
                            "漫畫manga详情加载超时（60 秒）：多半是站点"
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
            const chapter = this.trim(epId)
            if (!/^chapter_\d+_\d+\.html$/.test(chapter)) {
                throw "无法解析章节编号，请从详情页重新打开这一话"
            }
            const images = await this.fetchPage("/" + chapter,
                (body, base) => {
                    const doc = new HtmlDocument(body)
                    const list = []
                    const seen = new Set()
                    for (const img of doc.querySelectorAll(
                        "img.comic-image")) {
                        const url = this.absoluteUrl(
                            img.attributes["data-src"]
                            || img.attributes.src, base)
                        if (url && this.isRealCover(url)
                            && !seen.has(url)) {
                            seen.add(url)
                            list.push(url)
                        }
                    }
                    if (!list.length) {
                        if (/VIP|付费|金币|登录后|請登錄|请登录|购买/
                            .test(body)) {
                            throw {
                                message: "这一话需要登录/VIP/付费解锁，"
                                    + "游客看不了。本源不绕过付费与验证码"
                                    + "限制（站点登录有图形验证码），"
                                    + "请在浏览器登录漫畫manga处理后重试，"
                                    + "或换一话看",
                                fatal: true,
                            }
                        }
                        return null
                    }
                    return list
                })
            await this.pickImageHost(images[0], comicId, epId)
            return {
                images: images.map(
                    (u) => this.rewriteImageHost(u)),
            }
        },

        onImageLoad: async (url, comicId, epId) => {
            const combos = this.imageCombos(comicId, epId)
            const index = Math.min(
                this.rememberedCombo, combos.length - 1)
            return {
                url: this.rewriteImageHost(url),
                headers: combos[index],
            }
        },

        onThumbnailLoad: async (url) => {
            try {
                await this.pickImageHost(url, "", "")
            } catch (e) { /* 探测失败退回原地址 */ }
            const combos = this.imageCombos("", "")
            const index = Math.min(
                this.rememberedCombo, combos.length - 1)
            return {
                url: this.rewriteImageHost(url),
                headers: combos[index],
            }
        },

        onClickTag: (namespace, tag) => {
            const found = ManhuaManga.categoryMap
                .find((e) => e[0] === tag)
            if (found && found[1]) {
                return {
                    action: "category",
                    keyword: tag,
                    param: "tags:" + found[1],
                }
            }
            return { action: "search", keyword: tag, param: null }
        },

        idMatch: "^https?://(?:www\\.)?mh03\\.com"
            + "/(?:comic_[A-Za-z0-9_-]+|chapter_\\d+_\\d+)\\.html$",

        link: {
            domains: ["mh03.com", "www.mh03.com"],
            linkToId: (url) => {
                const s = String(url || "")
                const chapter = /\/(chapter_\d+_\d+\.html)/
                    .exec(s)
                if (chapter) return chapter[1]
                const id = this.comicIdFromHref(s)
                return id || null
            },
        },
    }

    settings = {
        api_host: {
            title: "镜像域名（选填，默认 www.mh03.com，失败自动切换）",
            type: "input",
            default: "",
        },
    }
}
