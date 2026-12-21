/**
 * 动漫屋源（漫读自维护源库）
 *
 * 接口参考：handahao 合集收录的动漫屋源 dm5.js
 * v7.0.3（用户现装上游版）与 Mihon/keiyoushi
 * 动漫屋扩展（lib-multisrc/dm5）核对的站点协议，
 * 2026-12-21 本机真实站点复测；本文件为重新实现
 * 的版本，未整段照抄。Venera 官方源库无动漫屋源。
 *
 * 协议要点（实测）：
 * - 移动版 m.dm5.com 与桌面版 www.dm5.com /
 *   www.dm5.cn / m.dm5.cn 同站不同结构：移动版
 *   列表 .manga-list-2、搜索 .book-list、详情
 *   .detail-main-info-title，桌面版列表 .mh-item、
 *   详情 div.banner_detail_form；两版章节都在
 *   .detail-list-select。请求带桌面 UA、
 *   Accept-Language: zh-TW 与 isAdult=1 cookie
 *   （对齐 Mihon，部分漫画不带会被隐藏）。
 * - 列表 /manhua-list[-tag{n}|-area{n}][-group{n}]
 *   [-st{n}][-s{n}][-pay{n}][-p{n}]/，排序 s10
 *   人气（默认）/s2 最近更新/s18 最新上架，
 *   每页 21 本（页面 var pagesize）；排行
 *   /manhua-rank/ 四榜（人气/新番/收藏/吐槽，
 *   rankList_1~4，各 30 本，封面为横图）；
 *   搜索 /search?f=2&language=1&title=&page=。
 * - 作品 id 为 manhua-{slug}（上游同格式，个别
 *   旧链接为 m{数字}），章节 key 为 m{数字}
 *   （上游同格式）；详情章节顺序因漫画而异
 *   （正序/倒序都有），主序列倒序时整组反转
 *   （连载/番外分组独立处理），保证「下一章」方向。
 * - 章节页移动版图片在 P.A.C.K.E.R. 打包脚本的
 *   newImgs 数组里（源内纯字符串解包，不执行
 *   脚本）；桌面版走 chapterfun.ashx（DM5_CID/
 *   MID/VIEWSIGN 签名逐页取图）。正文图为签名
 *   URL 且必须带章节页完整 Referer，无 Referer
 *   实测 403；封面 mhfm{1..9}us.cdndm5.com
 *   同路径互通、无防盗链。
 * - 游客可读发现/分类/排行/搜索/详情/正文
 *   （实测）；站点登录有旋转图片验证码，源内
 *   不实现登录，付费/VIP/限制章节中文报错并
 *   带服务器提示。
 *
 * 与上游源的主要差异：
 * - key 沿用上游的 "dm5"：换源保留书架/进度/
 *   设置，不能与上游版同时装。作品 id、章节
 *   key、`domain` 设置（输入框，默认 m.dm5.com）
 *   均与上游一致。
 * - 发现页人气排行/最近更新/最新上架/已完结，
 *   不设「推荐」分区、不解析首页（避开强势安利/
 *   VIP 特价/精品书单与广告卡）；分类含常用/
 *   题材/地区/受众/状态，排行页四榜。
 * - 域名错峰竞速（选定域名→m.dm5.com→www.dm5.com
 *   →www.dm5.cn→m.dm5.cn，2.5 秒错峰、单请求
 *   12 秒、总上限 25 秒），成功域名记住；默认
 *   可用不用手动切。404/付费等业务拒绝不换域名、
 *   直接中文报错带服务器提示。
 * - 正文返回前用首图 256KB 大 Range 探测请求头
 *   组合并按吞吐判可用，403 自动换组合，胜出
 *   记住；封面图床同路径竞速选快并记住改写。
 * - 详情 5 分钟缓存 + 60 秒中文超时报错。
 *
 * 未实现：账号登录（站点有旋转图片验证码）、
 * 收藏同步、评论（漫读宿主暂未使用）。
 */
class Dm5 extends ComicSource {
    name = "动漫屋"

    key = "dm5"

    version = "1.0.0"

    minAppVersion = "1.6.0"

    url = "https://cdn.jsdelivr.net/gh/aaa0820/manga-reader-sources@main/dm5.js"

    description = "动漫屋（漫读自维护版）"

    isAdult = true

    static defaultHost = "m.dm5.com"
    static hosts = [
        "m.dm5.com",
        "www.dm5.com",
        "www.dm5.cn",
        "m.dm5.cn",
    ]
    static desktopUA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) "
        + "AppleWebKit/537.36 (KHTML, like Gecko) "
        + "Chrome/131.0.0.0 Safari/537.36"
    static mobileUA = "Mozilla/5.0 (Linux; Android 14; Pixel 7) "
        + "AppleWebKit/537.36 (KHTML, like Gecko) "
        + "Chrome/131.0.0.0 Mobile Safari/537.36"
    static probeBytes = 262144

    // 题材/地区/受众/状态数字 ID：上游 v7.0.2 真网
    // 取证沿用；题材与地区不能同时拼（站点 404），
    // 分类各 part 独立进入，不做跨维度组合。
    static tagMap = [
        ["校园", "tag1"], ["冒险", "tag2"], ["历史", "tag4"],
        ["后宫", "tag8"], ["战争", "tag12"], ["奇幻", "tag14"],
        ["魔法", "tag15"], ["悬疑", "tag17"], ["神鬼", "tag20"],
        ["科幻", "tag25"], ["恋爱", "tag26"], ["同人", "tag30"],
        ["热血", "tag31"], ["推理", "tag33"], ["运动", "tag34"],
        ["绅士", "tag36"], ["搞笑", "tag37"], ["机甲", "tag40"],
    ]
    static areaMap = [
        ["港台", "area35"], ["日韩", "area36"],
        ["大陆", "area37"], ["欧美", "area52"],
    ]
    static groupMap = [
        ["少年向", "group1"], ["少女向", "group2"], ["青年向", "group3"],
    ]
    static statusMap = [["连载中", "st1"], ["已完结", "st2"]]
    static rankMap = [
        ["人气榜", "rankList_1"], ["新番榜", "rankList_2"],
        ["收藏榜", "rankList_3"], ["吐槽榜", "rankList_4"],
    ]

    init() {
        this._infoCache = new Map()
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

    get selectedHost() {
        return Dm5.normalizeHost(this.loadSetting("domain"))
            || Dm5.defaultHost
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
            ...Dm5.hosts])]
    }

    rememberHost(host) {
        this._activeHost = host
        this._activeFor = this.selectedHost
        try {
            this.saveData("_last_good_host", host)
            this.saveData("_last_good_host_for", this.selectedHost)
        } catch (e) { /* 记不住不影响本次使用 */ }
    }

    pageHeaders(host) {
        return {
            "User-Agent": Dm5.desktopUA,
            "Accept": "text/html,application/xhtml+xml,"
                + "application/xml;q=0.9,image/avif,image/webp,*/*;q=0.8",
            "Accept-Language": "zh-TW,zh;q=0.9,zh-CN;q=0.8",
            "Referer": "https://" + host + "/",
            "Cookie": "isAdult=1",
        }
    }

    /* ---------- 页面请求：多域名错峰竞速 ---------- */

    // parse(body, host) 返回结果；返回 null 表示该域名
    // 内容不可用（拦截页/结构不符）换下一个；抛
    // {message, fatal:true} 表示业务拒绝，不换域名。
    async _pageAttempt(path, host, timeoutMs, parse) {
        let res
        let timer
        try {
            res = await Promise.race([
                Network.get("https://" + host + path,
                    this.pageHeaders(host)),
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
            throw {
                message: "内容不存在（站点返回 404），可能已下架或链接失效",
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
            throw {
                message: `动漫屋返回 HTTP ${res.status}`,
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

    async fetchPage(path, parse) {
        const hosts = this.candidateHosts()
        const deadline = Date.now() + 25000
        let lastError = null
        let fatalError = null
        const attempt = async (host) => {
            const remain = deadline - Date.now()
            if (remain <= 0) throw { message: "请求超时", fatal: false }
            const data = await this._pageAttempt(
                path, host, Math.min(12000, remain), parse)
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
                    setTimeout(() => resolve({ stagger: true }), 2500)))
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
            if (!pending.size) startNext()
        }
        if (fatalError) throw fatalError.message
        const detail = lastError && lastError.message
            ? `（${lastError.message}）` : ""
        throw `动漫屋加载失败${detail}：已自动尝试 `
            + `${Math.max(started, 1)} 个域名仍失败，`
            + "可能是当前网络地区被限制或站点临时故障，"
            + "可关 VPN/换地区节点后重试"
    }

    /* ---------- 工具 ---------- */

    trim(v) { return String(v == null ? "" : v).trim() }

    cleanText(v) { return this.trim(v).replace(/\s+/g, " ") }

    comicIdFromHref(href) {
        const path = String(href || "").split("?")[0].split("#")[0]
            .replace(/\/+$/, "")
        const m = /\/(manhua-[^/]+)$/i.exec(path)
            || /\/(m\d+)$/i.exec(path)
        if (!m) return ""
        // 分类/排行等站点页不是漫画
        if (/^manhua-(list|rank|new|original|rexue|maoxian|xiaoyuan|gufeng)$/i
            .test(m[1])) {
            return ""
        }
        return m[1]
    }

    absoluteUrl(url, host) {
        const u = this.trim(url).replace(/&amp;/g, "&")
        if (!u) return ""
        if (/^https?:\/\//i.test(u)) return u
        if (u.startsWith("//")) return "https:" + u
        if (u.startsWith("/")) return "https://" + host + u
        return "https://" + host + "/" + u
    }

    isRealCover(url) {
        const u = String(url || "")
        if (!/^https?:\/\//i.test(u)) return false
        if (u.includes("_880x385")) return false
        if (/\/dm5\/images?\//i.test(u) || /\/images\/mobile\//i.test(u)) {
            return false
        }
        if (/\.(?:gif|svg)(?:\?|$)/i.test(u)) return false
        return true
    }

    coverFromItem(item, host) {
        const preferred = [
            "img.manga-list-2-cover-img",
            "img.book-list-cover-img",
            "img.detail-main-bg",
        ]
        for (const sel of preferred) {
            const img = item.querySelector(sel)
            if (!img) continue
            const url = this.absoluteUrl(
                img.attributes["data-src"] || img.attributes.src, host)
            if (this.isRealCover(url) && !url.includes("_320x246")) {
                return url
            }
        }
        const coverEl = item.querySelector(".mh-cover")
        if (coverEl) {
            const style = coverEl.attributes.style || ""
            const m = /url\(['"]?([^'")]+)['"]?\)/.exec(style)
            if (m) {
                const url = this.absoluteUrl(m[1], host)
                if (this.isRealCover(url)) return url
            }
        }
        for (const img of item.querySelectorAll("img")) {
            const cls = img.attributes.class || ""
            if (cls.includes("manga-list-1-cover-img")
                || cls.includes("rank-list-cover-img")) {
                continue
            }
            const url = this.absoluteUrl(
                img.attributes["data-src"] || img.attributes.src, host)
            if (this.isRealCover(url) && !url.includes("_320x246")) {
                return url
            }
        }
        return ""
    }

    // 移动列表/搜索 + 桌面列表/搜索统一卡片解析
    parseCards(body, host) {
        const doc = new HtmlDocument(body)
        const comics = []
        const seen = new Set()
        const items = [
            ...doc.querySelectorAll(".manga-list-2 li"),
            ...doc.querySelectorAll(".book-list li"),
            ...doc.querySelectorAll(".mh-item"),
        ]
        for (const item of items) {
            let id = ""
            let title = ""
            for (const a of item.querySelectorAll("a")) {
                const cid = this.comicIdFromHref(a.attributes.href)
                if (!cid || /^m\d+$/.test(cid)) continue
                id = cid
                title = this.cleanText(a.attributes.title)
                    || this.cleanText(a.text)
                break
            }
            if (!id || seen.has(id)) continue
            const titleEl = item.querySelector(".manga-list-2-title")
                || item.querySelector(".book-list-info-title")
                || item.querySelector(".title")
            if (titleEl && this.cleanText(titleEl.text)) {
                title = this.cleanText(titleEl.text)
            }
            if (!title) continue
            const cover = this.coverFromItem(item, host)
            if (!cover) continue
            const tipEl = item.querySelector(".manga-list-2-tip")
                || item.querySelector(".chapter")
            const descEl = item.querySelector(".book-list-info-desc")
            seen.add(id)
            comics.push(new Comic({
                id,
                title,
                cover: this.rewriteCoverHost(cover),
                subTitle: tipEl ? this.cleanText(tipEl.text) : "",
                description: descEl
                    ? this.cleanText(descEl.text).slice(0, 120) : "",
            }))
        }
        return comics
    }

    pageSizeOf(body, fallback) {
        const m = /var pagesize\s*=\s*"?(\d+)"?/.exec(body)
        const n = m ? Number(m[1]) : 0
        return n > 0 ? n : fallback
    }

    async loadList(path, page) {
        return this.fetchPage(path, (body, host) => {
            const comics = this.parseCards(body, host)
            if (!comics.length) return null
            const size = this.pageSizeOf(body, 21)
            return {
                comics,
                maxPage: comics.length >= size ? page + 1 : page,
            }
        })
    }

    listPath(seg, sort, pay, page) {
        let path = "/manhua-list"
        if (seg) path += "-" + seg
        if (sort && sort !== "s10") path += "-" + sort
        if (pay) path += "-" + pay
        if (page > 1) path += "-p" + page
        return path + "/"
    }

    /* ---------- 发现页（无推荐分区） ---------- */

    explore = [
        {
            title: "动漫屋",
            type: "singlePageWithMultiPart",
            load: async () => {
                const sections = [
                    ["人气排行", this.listPath("", "s10", "", 1)],
                    ["最近更新", this.listPath("", "s2", "", 1)],
                    ["最新上架", this.listPath("", "s18", "", 1)],
                    ["已完结", this.listPath("st2", "s10", "", 1)],
                ]
                const results = await Promise.all(sections.map(
                    async ([title, path]) => {
                        try {
                            const r = await this.loadList(path, 1)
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
                        || "动漫屋首页没有返回任何内容，可关 VPN/换节点重试"
                }
                return out
            },
        },
    ]

    /* ---------- 分类与排行 ---------- */

    category = {
        title: "动漫屋",
        enableRankingPage: true,
        parts: [
            {
                name: "常用",
                type: "fixed",
                categories: ["人气排行", "最近更新", "最新上架", "排行榜"],
                categoryParams: ["s10", "s2", "s18", "ranking"],
                itemType: "category",
            },
            {
                name: "题材",
                type: "fixed",
                categories: ["全部", ...Dm5.tagMap.map((e) => e[0])],
                categoryParams: ["", ...Dm5.tagMap.map((e) => e[1])],
                itemType: "category",
            },
            {
                name: "地区",
                type: "fixed",
                categories: ["全部", ...Dm5.areaMap.map((e) => e[0])],
                categoryParams: ["", ...Dm5.areaMap.map((e) => e[1])],
                itemType: "category",
            },
            {
                name: "受众",
                type: "fixed",
                categories: ["全部", ...Dm5.groupMap.map((e) => e[0])],
                categoryParams: ["", ...Dm5.groupMap.map((e) => e[1])],
                itemType: "category",
            },
            {
                name: "状态",
                type: "fixed",
                categories: ["全部", ...Dm5.statusMap.map((e) => e[0])],
                categoryParams: ["", ...Dm5.statusMap.map((e) => e[1])],
                itemType: "category",
            },
        ],
    }

    async loadRank(listId, page) {
        if (page > 1) return { comics: [], maxPage: 1 }
        return this.fetchPage("/manhua-rank/", (body, host) => {
            const doc = new HtmlDocument(body)
            const list = doc.querySelector("#" + listId)
            if (!list) return null
            const comics = []
            const seen = new Set()
            let rank = 0
            for (const a of list.querySelectorAll("a")) {
                const id = this.comicIdFromHref(a.attributes.href)
                if (!id || /^m\d+$/.test(id) || seen.has(id)) continue
                const titleEl = a.querySelector(".rank-list-info-right-title")
                const title = titleEl
                    ? this.cleanText(titleEl.text)
                    : this.cleanText(a.attributes.title)
                if (!title) continue
                const img = a.querySelector("img")
                const cover = img
                    ? this.absoluteUrl(
                        img.attributes["data-src"] || img.attributes.src,
                        host)
                    : ""
                if (!this.isRealCover(cover)) continue
                rank++
                seen.add(id)
                const subEl = a.querySelector(".rank-list-info-right-subtitle")
                comics.push(new Comic({
                    id,
                    title,
                    cover: this.rewriteCoverHost(cover),
                    description: `第${rank}名`
                        + (subEl && this.cleanText(subEl.text)
                            ? " · " + this.cleanText(subEl.text).slice(0, 60)
                            : ""),
                }))
            }
            if (!comics.length) return null
            return { comics, maxPage: 1 }
        })
    }

    categoryComics = {
        load: async (category, param, options, page) => {
            const p = Math.max(1, page || 1)
            const s = this.trim(param).replace(/^-+/, "")
            const o = options || []
            const optValue = (i) => {
                const v = this.trim(o[i]).split("-")[0].trim()
                return v === "x" ? "" : v
            }
            if (s === "ranking" || category === "排行榜") {
                return this.loadRank("rankList_1", p)
            }
            if (/^s\d+$/.test(s)) {
                return this.loadList(this.listPath("", s, optValue(0), p), p)
            }
            let seg = ""
            if (/^(?:tag|area|group|st)\d+$/.test(s)) {
                seg = s
            } else {
                const maps = [Dm5.tagMap, Dm5.areaMap,
                    Dm5.groupMap, Dm5.statusMap]
                for (const map of maps) {
                    const found = map.find((e) => e[0] === category)
                    if (found) { seg = found[1]; break }
                }
            }
            const sort = optValue(0) || "s10"
            return this.loadList(
                this.listPath(seg, sort, optValue(1), p), p)
        },
        optionList: [
            {
                options: ["s10-人气最旺", "s2-最近更新", "s18-最新上架"],
                showWhen: ["全部", ...Dm5.tagMap.map((e) => e[0]),
                    ...Dm5.areaMap.map((e) => e[0]),
                    ...Dm5.groupMap.map((e) => e[0]),
                    ...Dm5.statusMap.map((e) => e[0])],
            },
            {
                options: ["x-全部", "pay0-免费", "pay1-付费", "pay2-VIP免费"],
                showWhen: ["人气排行", "最近更新", "最新上架", "全部",
                    ...Dm5.tagMap.map((e) => e[0]),
                    ...Dm5.areaMap.map((e) => e[0]),
                    ...Dm5.groupMap.map((e) => e[0]),
                    ...Dm5.statusMap.map((e) => e[0])],
            },
        ],
        ranking: {
            options: Dm5.rankMap.map((e) => `${e[1]}-${e[0]}`),
            load: async (option, page) => {
                const listId = Dm5.rankMap.some((e) => e[1] === option)
                    ? option : "rankList_1"
                return this.loadRank(listId, Math.max(1, page || 1))
            },
        },
    }

    /* ---------- 搜索 ---------- */

    search = {
        load: async (keyword, options, page) => {
            const kw = this.trim(keyword)
            if (!kw) throw "请输入搜索关键词"
            const p = Math.max(1, page || 1)
            const path = "/search?f=2&language=1&title="
                + encodeURIComponent(kw) + "&page=" + p
            return this.fetchPage(path, (body, host) => {
                if (/没有找到|暂无.*结果|search-empty/i.test(body)
                    && !this.parseCards(body, host).length) {
                    return { comics: [], maxPage: p }
                }
                const comics = this.parseCards(body, host)
                if (!comics.length) return null
                return {
                    comics,
                    maxPage: comics.length >= 20 ? p + 1 : p,
                }
            })
        },
    }

    /* ---------- P.A.C.K.E.R. 纯字符串解包（不执行脚本） ---------- */

    unpackPacked(text) {
        let result = String(text || "")
        for (let loop = 0; loop < 5; loop++) {
            const m = /eval\s*\(\s*function\s*\(\s*p\s*,\s*a\s*,\s*c\s*,\s*k\s*,\s*e\s*,\s*d\s*\)\s*\{[\s\S]*?\}\s*\(\s*(['"])([\s\S]*?)\1\s*,\s*(\d+)\s*,\s*(\d+)\s*,\s*(['"])([\s\S]*?)\5\.split\(\s*(['"])\|\7\s*\)\s*,\s*0\s*,\s*\{\}\s*\)\s*\)/
                .exec(result)
            if (!m) break
            const radix = Number(m[3])
            const count = Number(m[4])
            const dict = m[6].split("|")
            if (!radix || !count) break
            const encode = (n) => {
                let s = ""
                let v = n
                do {
                    const r = v % radix
                    v = Math.floor(v / radix)
                    s = (r > 35
                        ? String.fromCharCode(r + 29)
                        : r.toString(36)) + s
                } while (v > 0)
                return s
            }
            let unpacked = m[2]
            for (let i = count - 1; i >= 0; i--) {
                const key = encode(i)
                const value = dict[i] || key
                unpacked = unpacked.replace(
                    new RegExp("\\b" + key + "\\b", "g"),
                    () => value)
            }
            if (unpacked === m[2]) break
            result = result.replace(m[0], () => unpacked)
        }
        return result
    }

    // 老章节图片路径含中文/方括号，未编码请求会被图床 403
    encodeImageUrl(url) {
        try {
            return encodeURI(url).replace(/\[/g, "%5B").replace(/\]/g, "%5D")
        } catch (e) {
            return url
        }
    }

    extractNewImgs(html) {
        // URL 路径可能含 [ ]（如 [one_piece]），不能以首个 ] 截断
        const m = /newImgs\s*=\s*\[([\s\S]*?)\]\s*;/.exec(html)
            || /newImgs\s*=\s*new\s+Array\s*\(([\s\S]*?)\)\s*;/.exec(html)
        if (!m) return []
        const images = []
        const seen = new Set()
        const re = /(['"])((?:https?:)?\/\/[^'"]+)\1/g
        let hit
        while ((hit = re.exec(m[1]))) {
            let url = hit[2].replace(/\\\//g, "/")
                .replace(/&amp;/g, "&").replace(/\\+$/, "")
            if (url.startsWith("//")) url = "https:" + url
            if (!/\.(?:jpg|jpeg|png|webp)(?:\?|$)/i.test(url)) continue
            if (seen.has(url) || url.includes("page_default_img")) continue
            seen.add(url)
            images.push(this.encodeImageUrl(url))
        }
        return images
    }

    /* ---------- 图片请求头组合与封面图床竞速 ---------- */

    imageCombos(epId) {
        const ep = this.trim(epId)
        const chapterPath = /^m\d+(?:-p\d+)?$/i.test(ep)
            ? "/" + ep + "/" : "/"
        const hosts = [...new Set([this.activeHost, "m.dm5.com",
            "www.dm5.com", "www.dm5.cn"])]
        return hosts.map((host, i) => ({
            "User-Agent": i === 3 ? Dm5.mobileUA : Dm5.desktopUA,
            "Accept": "image/avif,image/webp,image/*,*/*;q=0.8",
            "Accept-Language": i === 2
                ? "zh-CN,zh;q=0.9" : "zh-TW,zh;q=0.9,zh-CN;q=0.8",
            "Referer": "https://" + host + chapterPath,
        }))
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

    async _probeImage(url, headers) {
        const started = Date.now()
        let timer
        let res
        try {
            res = await Promise.race([
                Network.get(url, {
                    ...headers,
                    "Range": `bytes=0-${Dm5.probeBytes - 1}`,
                }),
                new Promise((_, reject) => {
                    timer = setTimeout(
                        () => reject(new Error("探测超时")), 8000)
                }),
            ])
        } finally {
            clearTimeout(timer)
        }
        if (res.status !== 200 && res.status !== 206) {
            throw new Error("HTTP " + res.status)
        }
        const received = typeof res.body === "string" ? res.body.length : 0
        const seconds = Math.max(0.1, (Date.now() - started) / 1000)
        if (received > 0 && received < Dm5.probeBytes
            && received / seconds < 16 * 1024) {
            throw new Error("图床太慢（约 "
                + Math.round(received / seconds / 1024) + "KB/s）")
        }
        return true
    }

    async pickImageCombo(firstUrl, epId) {
        const combos = this.imageCombos(epId)
        const order = [this.rememberedCombo, ...combos.keys()]
            .filter((v, i, a) => a.indexOf(v) === i && v < combos.length)
        const reasons = []
        for (const i of order) {
            try {
                await this._probeImage(firstUrl, combos[i])
                this.rememberCombo(i)
                return combos[i]
            } catch (e) {
                reasons.push(`组合${i + 1}：${e && e.message ? e.message : e}`)
            }
        }
        throw "动漫屋图片加载失败（" + reasons.join("；")
            + "）：图床可能拦截了当前网络出口，"
            + "可关 VPN/换地区节点后重试"
    }

    // 封面 mhfm{1..9}us 同路径互通：记住胜出图床改写
    get rememberedCoverHost() {
        if (this._coverHost) return this._coverHost
        try {
            const v = this.loadData("_last_good_cover_host")
            if (typeof v === "string"
                && /^mhfm\d+us\.cdndm5\.com$/.test(v)) {
                return v
            }
        } catch (e) { /* 忽略 */ }
        return ""
    }

    rewriteCoverHost(url) {
        const host = this.rememberedCoverHost
        if (!host) return url
        return String(url).replace(
            /^https:\/\/mhfm\d+us\.cdndm5\.com\//i,
            "https://" + host + "/")
    }

    async pickCoverHost(sampleUrl) {
        if (this._coverProbe) return this._coverProbe
        if (this._coverProbeAt
            && Date.now() - this._coverProbeAt < 10 * 60 * 1000) {
            return this.rememberedCoverHost
        }
        const m = /^https:\/\/(mhfm\d+us\.cdndm5\.com)(\/.*)$/i
            .exec(String(sampleUrl || ""))
        if (!m) return ""
        const path = m[2]
        const candidates = [...new Set([this.rememberedCoverHost, m[1],
            "mhfm5us.cdndm5.com", "mhfm1us.cdndm5.com",
            "mhfm9us.cdndm5.com", "mhfm2us.cdndm5.com"].filter(Boolean))]
        const headers = {
            "User-Agent": Dm5.desktopUA,
            "Accept-Language": "zh-TW,zh;q=0.9",
            "Referer": "https://" + this.activeHost + "/",
        }
        this._coverProbe = (async () => {
            const attempts = candidates.map(async (host) => {
                await this._probeImage("https://" + host + path, headers)
                return host
            })
            // 谁先下完 256KB 校验量谁胜
            const winner = await new Promise((resolve) => {
                let failed = 0
                for (const p of attempts) {
                    p.then(resolve, () => {
                        failed++
                        if (failed >= attempts.length) resolve("")
                    })
                }
            })
            this._coverProbeAt = Date.now()
            if (winner) {
                this._coverHost = winner
                try {
                    this.saveData("_last_good_cover_host", winner)
                } catch (e) { /* 忽略 */ }
            }
            return winner
        })()
        try {
            return await this._coverProbe
        } finally {
            this._coverProbe = null
        }
    }

    /* ---------- 详情与章节 ---------- */

    chapterNumber(title) {
        const text = String(title || "")
        const ch = /第\s*(\d+(?:\.\d+)?)\s*(?:话|話|回|集|章|節|节)/
            .exec(text)
        const vol = /第\s*(\d+(?:\.\d+)?)\s*(?:卷|冊|册)/.exec(text)
            || /^\s*(\d+(?:\.\d+)?)\s*(?:卷|冊|册)/.exec(text)
        if (ch) {
            return {
                series: "chapter",
                volume: vol ? parseFloat(vol[1]) : 0,
                number: parseFloat(ch[1]),
            }
        }
        if (vol) {
            return { series: "volume", volume: 0, number: parseFloat(vol[1]) }
        }
        return null
    }

    // 站点章节顺序因漫画而异：主序列倒序才重排升序，
    // 番外/公告等非主序列保持原相对顺序接在最后
    normalizeChapterOrder(chapters) {
        const items = []
        let position = 0
        for (const [id, title] of chapters.entries()) {
            items.push({
                id, title, position: position++,
                key: this.chapterNumber(title),
            })
        }
        const groups = {}
        for (const item of items) {
            if (!item.key) continue
            if (!groups[item.key.series]) groups[item.key.series] = []
            groups[item.key.series].push(item)
        }
        let main = null
        for (const name of Object.keys(groups)) {
            if (!main || groups[name].length > groups[main].length) {
                main = name
            }
        }
        if (!main || groups[main].length < 3) return chapters
        const mainItems = groups[main]
        const first = mainItems[0].key
        const last = mainItems[mainItems.length - 1].key
        const descending = first.volume > last.volume
            || (first.volume === last.volume && first.number > last.number)
        if (!descending) return chapters
        // 倒序整组反转即站点正序（卷在话前等原排版保留）；
        // 无编号条目（公告/杂图）接在最后
        const reversed = items.slice().reverse()
        const ordered = new Map()
        for (const item of reversed) {
            if (item.key) ordered.set(item.id, item.title)
        }
        for (const item of reversed) {
            if (!item.key) ordered.set(item.id, item.title)
        }
        return ordered
    }

    parseInfo(body, host, id) {
        const doc = new HtmlDocument(body)
        const titleEl = doc.querySelector(".detail-main-info-title")
            || doc.querySelector(".banner_detail_form .title")
            || doc.querySelector(".normal-top-title")
            || doc.querySelector("h1")
        let title = titleEl ? this.cleanText(titleEl.text) : ""
        title = title.replace(/\s*\d+(?:\.\d+)?分\s*$/, "").trim()
        if (!title) return null

        let cover = ""
        const coverImg = doc.querySelector(".detail-main-cover img")
            || doc.querySelector("img.detail-main-bg")
            || doc.querySelector(".banner_detail_form .cover img")
        if (coverImg) {
            cover = this.absoluteUrl(
                coverImg.attributes["data-src"] || coverImg.attributes.src,
                host)
        }
        if (!this.isRealCover(cover)) {
            cover = ""
            for (const img of doc.querySelectorAll("img")) {
                const url = this.absoluteUrl(
                    img.attributes["data-src"] || img.attributes.src, host)
                if (this.isRealCover(url) && !url.includes("_320x246")
                    && !url.includes("/chaptercover/")) {
                    cover = url
                    break
                }
            }
        }

        const descEl = doc.querySelector(".detail-desc")
            || doc.querySelector(".banner_detail_form .content")
        let description = descEl ? this.cleanText(descEl.text) : ""
        if (!description) {
            const meta = doc.querySelector("meta[name='Description']")
                || doc.querySelector("meta[name='description']")
            if (meta) description = this.cleanText(meta.attributes.content)
        }

        const authors = []
        for (const a of doc.querySelectorAll(
            ".detail-main-info-author a")) {
            const t = this.cleanText(a.text)
            if (t && !authors.includes(t)) authors.push(t)
        }
        if (!authors.length) {
            const sub = doc.querySelector(".banner_detail_form .subtitle a")
            if (sub && this.cleanText(sub.text)) {
                authors.push(this.cleanText(sub.text))
            }
        }
        const tags = []
        for (const a of doc.querySelectorAll(".detail-main-info-class a")) {
            const t = this.cleanText(a.text)
            if (t && !tags.includes(t)) tags.push(t)
        }
        if (!tags.length) {
            for (const a of doc.querySelectorAll(
                ".banner_detail_form .tip a")) {
                const t = this.cleanText(a.text)
                if (t && !tags.includes(t)) tags.push(t)
            }
        }
        let status = ""
        const statusMatch = /(连载中|已完结|完结)/.exec(body)
        if (statusMatch) status = statusMatch[1]
        const updateEl = doc.querySelector(".detail-list-title-3")
        const updateTime = updateEl ? this.cleanText(updateEl.text) : ""

        // 分组名：移动版 detail-selector-item / 桌面版
        // detail-list-title 的 onclick 里带分组 id，
        // 桌面版 ul 无 id 时按顺序对应
        const groupNames = {}
        const orderedNames = []
        for (const a of doc.querySelectorAll("a")) {
            const onclick = a.attributes.onclick || ""
            const gm = /'(detail-list-select-\d+)'/.exec(onclick)
            if (!gm) continue
            const name = this.cleanText(a.text)
                .replace(/[（(]\d+[）)]\s*$/, "").trim()
            if (!name || name === "评论") continue
            groupNames[gm[1]] = name
            if (!orderedNames.includes(name)) orderedNames.push(name)
        }
        const groups = []
        const seen = new Set()
        let totalChapters = 0
        const containers = doc.querySelectorAll(".detail-list-select")
        containers.forEach((container, index) => {
            const map = new Map()
            for (const a of container.querySelectorAll("a")) {
                const href = String(a.attributes.href || "").split("?")[0]
                const m = /\/(m\d+(?:-p\d+)?)\/?$/i.exec(href)
                    || /\/(manhua-[^/]+-[^/]+)\/?$/i.exec(href)
                if (!m || seen.has(m[1])) continue
                if (m[1] === id) continue
                let chapterTitle = this.cleanText(a.text)
                    .replace(/\s*\d{4}-\d{2}-\d{2}\s*$/, "").trim()
                if (!chapterTitle) {
                    chapterTitle = this.cleanText(a.attributes.title) || m[1]
                }
                seen.add(m[1])
                map.set(m[1], chapterTitle)
            }
            if (!map.size) return
            totalChapters += map.size
            const name = groupNames[container.attributes.id]
                || orderedNames[index]
                || (containers.length > 1 ? `分组${index + 1}` : "")
            groups.push([name, this.normalizeChapterOrder(map)])
        })
        let chapters
        if (groups.length === 1) {
            chapters = groups[0][1]
        } else {
            chapters = new Map(groups)
        }
        if (!totalChapters) {
            const restricted = /限制|成人|18\+|登录后|請登錄|请登录/
                .test(body)
            throw {
                message: restricted
                    ? "动漫屋详情没有返回章节：该漫画可能是限制级，"
                        + "站点要求登录确认（登录有图片验证码，"
                        + "源内无法代登），可在浏览器登录动漫屋后重试，"
                        + "或换一本看"
                    : "动漫屋详情没有返回章节，可能已下架、"
                        + "版权清理或站点改版",
                fatal: true,
            }
        }
        const tagGroups = {}
        if (authors.length) tagGroups["作者"] = authors
        const statusTags = [status, updateTime].filter(Boolean)
        if (statusTags.length) tagGroups["状态"] = statusTags
        if (tags.length) tagGroups["标签"] = tags
        return new ComicDetails({
            title,
            cover: this.rewriteCoverHost(cover),
            description,
            tags: tagGroups,
            updateTime,
            chapters,
        })
    }

    comic = {
        loadInfo: async (id) => {
            const key = this.trim(id).replace(/^https?:\/\/[^/]+/i, "")
                .replace(/^\/+|\/+$/g, "")
            if (!/^(?:manhua-[^/]+|m\d+)$/i.test(key)) {
                throw "无法解析漫画编号，请从发现、搜索或分类页重新打开"
            }
            if (!this._infoCache) this._infoCache = new Map()
            let entry = this._infoCache.get(key)
            if (!entry || Date.now() - entry.at > 5 * 60 * 1000) {
                const promise = this.fetchPage("/" + key + "/",
                    (body, host) => this.parseInfo(body, host, key))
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
                            "动漫屋详情加载超时（60 秒）：多半是站点"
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
            const eid = this.trim(epId).replace(/^https?:\/\/[^/]+/i, "")
                .replace(/^\/+|\/+$/g, "")
            if (!/^(?:m\d+(?:-p\d+)?|manhua-[^/]+)$/i.test(eid)) {
                throw "无法解析章节编号，请从详情页重新打开这一话"
            }
            const images = await this.fetchPage("/" + eid + "/",
                (body, host) => this.parseChapter(body, host, eid))
            if (!images.length) {
                throw "这一话没有返回图片，可能是需要登录/付费、"
                    + "已下架或站点改版"
            }
            await this.pickImageCombo(images[0], eid)
            return { images }
        },

        onImageLoad: async (url, comicId, epId) => {
            const combos = this.imageCombos(epId)
            const index = Math.min(this.rememberedCombo, combos.length - 1)
            return { url, headers: combos[index] }
        },

        onThumbnailLoad: async (url) => {
            let out = this.rewriteCoverHost(url)
            try {
                const winner = await this.pickCoverHost(out)
                if (winner) {
                    out = String(out).replace(
                        /^https:\/\/mhfm\d+us\.cdndm5\.com\//i,
                        "https://" + winner + "/")
                }
            } catch (e) { /* 探测失败退回原地址 */ }
            return {
                url: out,
                headers: {
                    "User-Agent": Dm5.desktopUA,
                    "Accept": "image/avif,image/webp,image/*,*/*;q=0.8",
                    "Accept-Language": "zh-TW,zh;q=0.9",
                    "Referer": "https://" + this.activeHost + "/",
                },
            }
        },

        onClickTag: (namespace, tag) => {
            if (namespace === "标签") {
                const found = Dm5.tagMap.find((e) => e[0] === tag)
                if (found) {
                    return { action: "category", keyword: tag, param: found[1] }
                }
            }
            return { action: "search", keyword: tag, param: null }
        },
    }

    // 章节页解析：移动版 newImgs；桌面版 viewsign 逐页
    // chapterfun（返回 Promise 时由 fetchPage 外层等待，
    // 这里用同步标记 + 异步补齐，见 loadEpChapterfun）
    parseChapter(body, host, eid) {
        const unpacked = this.unpackPacked(body)
        const images = this.extractNewImgs(unpacked)
        if (images.length) return images
        const cid = /var DM5_CID\s*=\s*(\d+)/.exec(body)
        const mid = /var DM5_MID\s*=\s*(\d+)/.exec(body)
        const count = /var DM5_IMAGE_COUNT\s*=\s*(\d+)/.exec(body)
        const sign = /var DM5_VIEWSIGN\s*=\s*"([^"]+)"/.exec(body)
        const dt = /var DM5_VIEWSIGN_DT\s*=\s*"([^"]+)"/.exec(body)
        if (cid && mid && count && sign && dt) {
            return this.loadChapterfun(host, eid, {
                cid: cid[1], mid: mid[1], count: Number(count[1]),
                sign: sign[1], dt: dt[1],
            })
        }
        const pay = /view-pay|付费章节|付費章節|需要购买|購買後|购买后|金币不足|登录后阅读|登錄後閱讀/
            .test(body)
        if (pay) {
            const doc = new HtmlDocument(body)
            const tipEl = doc.querySelector(".view-pay-form .subtitle")
                || doc.querySelector(".view-pay-form")
            const tip = tipEl ? this.cleanText(tipEl.text).slice(0, 80) : ""
            throw {
                message: "这一话需要登录/付费后阅读"
                    + (tip ? `（服务器提示：${tip}）` : "")
                    + "。动漫屋登录有图片验证码，源内无法代登，"
                    + "可在浏览器登录购买后再回来读",
                fatal: true,
            }
        }
        return null
    }

    async loadChapterfun(host, eid, sign) {
        if (!sign.count || sign.count > 500) {
            throw {
                message: "动漫屋章节页数异常，可能是站点改版",
                fatal: true,
            }
        }
        const byPage = new Array(sign.count)
        let nextPage = 1
        const worker = async () => {
            while (nextPage <= sign.count) {
                const page = nextPage++
                byPage[page - 1] = await this.chapterfunPage(
                    host, eid, sign, page)
            }
        }
        await Promise.all(Array.from(
            { length: Math.min(6, sign.count) }, () => worker()))
        return [...new Set(byPage.filter(Boolean))]
    }

    async chapterfunPage(host, eid, sign, page) {
        const path = "/" + eid + "/chapterfun.ashx?cid=" + sign.cid
            + "&page=" + page + "&key=&language=1&gtk=6"
            + "&_cid=" + sign.cid + "&_mid=" + sign.mid
            + "&_dt=" + encodeURIComponent(sign.dt)
            + "&_sign=" + encodeURIComponent(sign.sign)
        let res
        try {
            res = await Network.get("https://" + host + path, {
                ...this.pageHeaders(host),
                "Referer": "https://" + host + "/" + eid + "/",
            })
        } catch (e) {
            throw {
                message: "动漫屋章节图片清单请求失败："
                    + (e && e.message ? e.message : e),
                fatal: false,
            }
        }
        if (res.status !== 200) {
            throw {
                message: `动漫屋章节图片清单返回 HTTP ${res.status}`,
                fatal: false,
            }
        }
        const script = this.unpackPacked(res.body)
        const pix = /var pix\s*=\s*"([^"]*)"/.exec(script)
        const pvalue = /var pvalue\s*=\s*\[\s*"([^"]*)"/.exec(script)
        const query = /pix\+pvalue\[i\]\+(["'])(\?[^"']*)\1/
            .exec(script)
        if (!pix || !pvalue) {
            throw {
                message: "动漫屋章节图片清单无法解析，可能是站点改版",
                fatal: false,
            }
        }
        let url = pix[1] + pvalue[1] + (query ? query[2] : "")
        if (url.startsWith("//")) url = "https:" + url
        if (!/^https?:\/\//i.test(url)) {
            url = this.absoluteUrl(url, host)
        }
        return this.encodeImageUrl(url)
    }

    settings = {
        domain: {
            title: "主域名（失败自动切换）",
            type: "input",
            default: Dm5.defaultHost,
            description: "默认 m.dm5.com（移动版）；失败时自动换 "
                + "www.dm5.com / www.dm5.cn / m.dm5.cn，"
                + "一般不用改。与上游版同名设置兼容。",
        },
    }
}
