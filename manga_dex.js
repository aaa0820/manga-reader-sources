/**
 * MangaDex 源（漫读自维护源库）
 *
 * 接口参考：Venera 官方源库 venera-configs 的
 * manga_dex.js v1.2.0（key/作品 id/章节 id/封面
 * 路径/image_quality 设置沿用，换源保留书架/进度/
 * 设置，不能与官方版同时装）与 keiyoushi Mihon
 * 扩展 all/mangadex（availableTranslatedLanguage /
 * translatedLanguage 语言过滤、contentRating 分级、
 * feed 全分级、at-home 节点 + dataSaver、封面
 * uploads.mangadex.org/covers/{id}/{file}.512.jpg）
 * 核对的官方 API 协议，2026-12-23 本机复测；
 * 本文件为重新实现的版本，未整段照抄。
 *
 * 协议要点：
 * - 官方 API api.mangadex.org，无需登录游客可读。
 *   关键：MangaDex edge 把浏览器样式 UA 当机器人
 *   拦（2026-12-23 实测：桌面 Chrome UA 请求 API
 *   返回验证页 HTML、uploads 图片返回验证页、
 *   at-home 节点直接 404；应用 UA 全部正常）。
 *   故 API/图片/网页登录统一用应用 UA，不用
 *   浏览器 UA；仍被拦时中文报错提示换节点或
 *   网页登录过验证，不静默空白。
 * - 作品/章节 id 均为 UUID，与官方源一致。
 * - 章节默认只看简体中文（zh）+ 繁体中文
 *   （zh-hk），源设置可改语言（简中/繁中/中英/
 *   英文/全部）；feed 按 500/页翻完，长篇不丢章；
 *   外链章节（externalUrl 且无页数，官方跳转
 *   阅读）不列入目录，免得点了读不了。
 * - 成人内容默认过滤：contentRating 默认只含
 *   safe+suggestive，源设置可开 erotica /
 *   pornographic。详情/章节列表本身不按分级
 *   隐藏（书架已有作品照常打开）。
 * - 正文图走 at-home/server/{chapterId} 分配的
 *   图片节点，节点地址约 15 分钟过期，重新打开
 *   章节刷新；dataSaver 开关沿用官方
 *   image_quality 设置（Original/Compressed）。
 * - 正文图优先 at-home 节点：首图 256KB 大
 *   Range 先验节点（验吞吐），节点不可用才
 *   退 uploads.mangadex.org 兜底，不竞速改写
 *   （竞速会把整话改到 uploads，uploads 被
 *   验证拦时全话裂图）；封面 uploads 优先、
 *   mangadex.org 兜底。单图失败经 onLoadFailed
 *   在原图/压缩图与兜底域名间互切。
 *
 * 与官方源的主要差异：
 * - 发现页最近更新/热门/评分，不设推荐分区；
 *   分类含常用榜单 + 标签（中英对照，标签 id
 *   沿用官方固定表），带排序/状态选项；排行
 *   热门/评分/最近更新三榜。
 * - 标题优先简中→繁中→英文→日文，简介同理；
 *   标签名中文映射（未映射保留英文）。
 * - API 域名可填镜像（源设置 api_base），官方
 *   域名失败自动重试镜像；429/404/验证拦截均
 *   中文报错带服务器提示，不误报。
 *
 * 未实现：账号登录/收藏同步/评论（游客可读
 * 全部公开内容；官方源的论坛评论宿主未使用）。
 */
class MangaDex extends ComicSource {
    name = "MangaDex"

    key = "manga_dex"

    version = "1.0.4"

    // 网页登录入口：出口被人机验证拦时在 WebView 过验证回填 cookie
    loginUrl = "https://mangadex.org"
    // WebView UA 须与请求 UA（appUA）逐字一致，cf_clearance 绑 UA；
    // 浏览器 UA 反而触发 MangaDex edge 验证（见文件头实测）
    loginUserAgent = "MangaReader/1.0.0 (open-source manga reader; +https://github.com/aaa0820/yomari)"

    minAppVersion = "1.6.0"

    url = "https://cdn.jsdelivr.net/gh/aaa0820/yomari-sources@main/manga_dex.js"

    description = "MangaDex（漫读自维护版）"

    // 含成人分级（默认过滤，设置可开），声明成人源
    isAdult = true

    comicsPerPage = 30

    static apiBase = "https://api.mangadex.org"
    static uploadsBase = "https://uploads.mangadex.org"
    static siteBase = "https://mangadex.org"
    // 应用 UA：与宿主图片通道 withImageUa 同款；
    // 浏览器 UA 会被 MangaDex edge 验证拦（文件头）
    static appUA = "MangaReader/1.0.0 (open-source manga reader; "
        + "+https://github.com/aaa0820/yomari)"
    static probeBytes = 262144
    static probeMaxFullMs = 18000
    static pageSize = 30

    // 标签表：id 沿用 Venera 官方源固定表，
    // 名称中英对照（分类页显示中文）
    static tagMap = [
        ["动作", "Action", "391b0423-d847-456f-aff0-8b0cfc03066b"],
        ["冒险", "Adventure", "87cc87cd-a395-47af-b27a-93258283bbc6"],
        ["喜剧", "Comedy", "4d32cc48-9f00-4cca-9b5a-a839f0764984"],
        ["剧情", "Drama", "b9af3a63-f058-46de-a9a0-e0c13906197a"],
        ["奇幻", "Fantasy", "cdc58593-87dd-415e-bbc0-2ec27bf404cc"],
        ["恋爱", "Romance", "423e2eae-a7a2-4a8b-ac03-a8351462d71d"],
        ["科幻", "Sci-Fi", "256c8bd9-4904-4360-bf4f-508a76d67183"],
        ["悬疑", "Mystery", "ee968100-4191-4968-93d3-f82d72be7e46"],
        ["恐怖", "Horror", "cdad7e68-1419-41dd-bdce-27753074a640"],
        ["惊悚", "Thriller", "07251805-a27e-4d59-b488-f0bfbec15168"],
        ["日常", "Slice of Life", "e5301a23-ebd9-49dd-a0cb-2add944c7fe9"],
        ["校园", "School Life", "caaa44eb-cd40-4177-b930-79d3ef2afe87"],
        ["异世界", "Isekai", "ace04997-f6bd-436e-b261-779182193d3d"],
        ["转生", "Reincarnation", "0bc90acb-ccc1-44ca-a34a-b9f3a73259d0"],
        ["穿越", "Time Travel", "292e862b-2d17-4062-90a2-0356caa4ae27"],
        ["后宫", "Harem", "aafb99c1-7f60-43fa-b75f-fc9502ce29c7"],
        ["逆后宫", "Reverse Harem", "65761a2a-415e-47f3-bef2-a9dababba7a6"],
        ["百合", "Girls' Love", "a3c67850-4684-404e-9b7f-c69850ee5da6"],
        ["耽美", "Boys' Love", "5920b825-4181-4a17-beeb-9918b0ff7a30"],
        ["武侠", "Wuxia", "acc803a4-c95a-4c22-86fc-eb6b582d82a2"],
        ["历史", "Historical", "33771934-028e-4cb3-8744-691e866a923e"],
        ["军事", "Military", "ac72833b-c4e9-4878-b9db-6c8a4a99444a"],
        ["体育", "Sports", "69964a64-2f90-4d33-beeb-f3ed2875eb4c"],
        ["机甲", "Mecha", "50880a9d-5440-4732-9afb-8f457127e836"],
        ["超自然", "Supernatural", "eabc5b4c-6aff-42f3-b657-3e90cbd00b75"],
        ["心理", "Psychological", "3b60b75c-a2d7-4860-ab56-05f391bb889c"],
        ["犯罪", "Crime", "5ca48985-9a9d-4bd8-be29-80dc0303db72"],
        ["魔法少女", "Magical Girls", "81c836c9-914a-4eca-981a-560dad663e73"],
        ["全彩", "Full Color", "f5ba408b-0e7a-484d-8d49-4e9125ac96de"],
        ["长条漫", "Long Strip", "3e2b8dae-350e-4ab8-a8ce-016e844b9f0d"],
        ["同人", "Doujinshi", "b13b2a48-c720-44a9-9c77-39c9979373fb"],
        ["单篇", "Oneshot", "0234a31e-a729-4e28-9d6a-3f87c4966b9e"],
        ["四格", "4-Koma", "b11fda93-8f1d-4bef-b2ed-8803d3733170"],
        ["美食", "Cooking", "ea2bc92d-1c26-4930-ac7a-6b7d472a29ea"],
        ["医疗", "Medical", "c8cbe35b-1b2b-4a3f-9c37-db84c4514856"],
        ["音乐", "Music", "f42fbf9e-188a-447b-9fdc-f19dc1e4d685"],
        ["游戏", "Video Games", "9438db5a-7e2a-4ac0-b39e-e0d95a34b8a8"],
        ["虚拟现实", "Virtual Reality", "8c86611e-fab7-4986-9dec-d1a2f44acdd5"],
        ["吸血鬼", "Vampires", "d7d1730f-6eb0-4ba6-9437-602cac38664c"],
        ["僵尸", "Zombies", "631ef465-9aba-4afb-b0fc-ea10efe274a8"],
        ["怪物娘", "Monster Girls", "dd1f77c5-dea9-4e2b-97ae-224af09caf99"],
        ["恶魔", "Demons", "39730448-9a5f-48a2-85b0-a70db87b1233"],
        ["幽灵", "Ghosts", "3bb26d85-09d5-4d2e-880c-c34b974339e9"],
        ["动物", "Animals", "3de8c75d-8ee3-48ff-98ee-e20a65c86451"],
        ["忍者", "Ninja", "489dd859-9b61-4c37-af75-5b18e88daafc"],
        ["黑手党", "Mafia", "85daba54-a71c-4554-8a28-9901a8b0afad"],
        ["警察", "Police", "df33b754-73a3-4c54-80e6-1a74a8058539"],
        ["生存", "Survival", "5fff9cde-849c-4d78-aab0-0d52b2ee1d25"],
        ["悲剧", "Tragedy", "f8f62932-27da-4fe4-8ee1-6779a8c5edba"],
        ["性转", "Genderswap", "2bd2e8d0-f146-434a-9b51-fc9ff2c5fe6a"],
        ["女反派", "Villainess", "d14322ac-4d6f-4e9b-afd9-629d5f4d8a41"],
        ["获奖作品", "Award Winning", "0a39b5a1-b235-4886-a747-1d05d216532d"],
        ["官方上色", "Official Colored", "320831a8-4026-470b-94f6-8353740e6f04"],
        ["同人上色", "Fan Colored", "7b2ce280-79ef-4c09-9b58-12b7c23a9b78"],
        ["自出版", "Self-Published", "891cf039-b895-47f0-9229-bef4c96eccd4"],
        ["网络漫画", "Web Comic", "e197df38-d0e7-43b5-9b09-2842d0c326dd"],
        ["改编", "Adaptation", "f4122d1c-3b44-44d0-9936-ff7502c39ad3"],
        ["选集", "Anthology", "51d83883-4103-437c-b4b1-731cb73d786c"],
    ]

    static languageLabels = {
        "zh": "简体中文", "zh-hk": "繁体中文", "zh-tw": "繁体中文",
        "en": "英文", "ja": "日文", "ko": "韩文",
    }

    trim(v) {
        return v == null ? "" : String(v).trim()
    }

    /* ---------- 设置：语言 / 分级 / 画质 ---------- */

    // 章节语言：默认简中+繁中
    languages() {
        const v = this.trim(this.loadSetting("language"))
        switch (v) {
            case "zh": return ["zh"]
            case "zh-hk": return ["zh-hk"]
            case "zh-en": return ["zh", "zh-hk", "en"]
            case "en": return ["en"]
            case "all": return []
            default: return ["zh", "zh-hk"]
        }
    }

    // 内容分级：默认过滤成人（safe+suggestive）
    contentRatings() {
        const v = this.trim(this.loadSetting("content_rating"))
        switch (v) {
            case "erotica":
                return ["safe", "suggestive", "erotica"]
            case "all":
                return ["safe", "suggestive", "erotica",
                    "pornographic"]
            default:
                return ["safe", "suggestive"]
        }
    }

    get dataSaver() {
        // 沿用官方 image_quality：Compressed = dataSaver
        return this.trim(this.loadSetting("image_quality"))
            === "Compressed"
    }

    apiBases() {
        const custom = this.trim(this.loadSetting("api_base"))
            .replace(/\/+$/, "")
        const list = []
        if (/^https:\/\/[^/]+$/i.test(custom)) list.push(custom)
        list.push(MangaDex.apiBase)
        return [...new Set(list)]
    }

    /* ---------- API 请求 ---------- */

    apiHeaders() {
        return {
            "User-Agent": MangaDex.appUA,
            "Accept": "application/json",
            "Accept-Language": "zh-CN,zh;q=0.9,en;q=0.8",
            "Referer": MangaDex.siteBase + "/",
            "Origin": MangaDex.siteBase,
        }
    }

    errorTip(body) {
        try {
            const data = JSON.parse(body)
            if (Array.isArray(data.errors) && data.errors.length) {
                const e = data.errors[0]
                return this.trim(e.detail || e.title || "")
            }
            return this.trim(data.message || "")
        } catch (e) { return "" }
    }

    // path 以 / 开头；官方域名失败自动试镜像，
    // 业务错误（404/429/验证拦截）不换域名直接报
    async apiGet(path) {
        const errors = []
        for (const base of this.apiBases()) {
            let res
            let timer
            try {
                res = await Promise.race([
                    Network.get(base + path, this.apiHeaders()),
                    new Promise((_, reject) => {
                        timer = setTimeout(() => reject(new Error(
                            `连接 ${base} 超时（20 秒无响应）`)),
                            20000)
                    }),
                ])
            } catch (e) {
                errors.push(e instanceof Error ? e.message : String(e))
                continue
            } finally {
                clearTimeout(timer)
            }
            const body = typeof res.body === "string" ? res.body : ""
            const headers = {}
            for (const [k, v] of Object.entries(res.headers || {})) {
                headers[k.toLowerCase()] = String(v)
            }
            const location = headers["location"] || ""
            if (res.status >= 300 && res.status < 400
                && /\/edge\/challenge/.test(location)) {
                throw "MangaDex 对当前网络出口开启了人机验证"
                    + "（edge challenge）。请换 VPN 地区节点，"
                    + "或在源菜单用「网页登录」打开 mangadex.org "
                    + "过一次验证后重试"
            }
            if (res.status === 403) {
                throw "MangaDex 拒绝了当前网络出口的请求"
                    + "（HTTP 403，多半是人机验证拦截）。"
                    + "请换 VPN 地区节点，或在源菜单用"
                    + "「网页登录」打开 mangadex.org 过一次"
                    + "验证后重试"
            }
            if (res.status === 429) {
                throw "MangaDex 请求太频繁被限流（HTTP 429），"
                    + "请稍等一会儿再刷新"
            }
            if (res.status === 404) {
                const tip = this.errorTip(body)
                throw "MangaDex 上找不到该内容（HTTP 404）"
                    + (tip ? `，服务器提示：${tip}` : "")
                    + "。作品可能已下架或 id 已变更"
            }
            if (res.status !== 200) {
                const tip = this.errorTip(body)
                errors.push(`${base} 返回 HTTP ${res.status}`
                    + (tip ? `（${tip}）` : ""))
                continue
            }
            let data
            try {
                data = JSON.parse(body)
            } catch (e) {
                if (/<html|challenge/i.test(body.slice(0, 512))) {
                    throw "MangaDex 对当前网络出口开启了人机验证"
                        + "。请换 VPN 地区节点，或在源菜单用"
                        + "「网页登录」打开 mangadex.org 过一次"
                        + "验证后重试"
                }
                errors.push(`${base} 返回的不是 JSON 数据`)
                continue
            }
            if (data && data.result === "error") {
                const tip = this.errorTip(body)
                throw "MangaDex 接口报错"
                    + (tip ? `：${tip}` : "")
            }
            return data
        }
        throw "MangaDex 接口连接失败："
            + errors.join("；")
            + "。多半是当前 VPN 出口拦截了 api.mangadex.org，"
            + "可换地区节点或关 VPN 后重试"
    }

    /* ---------- 列表解析 ---------- */

    pickLocalized(map) {
        if (!map || typeof map !== "object") return ""
        return map["zh"] || map["zh-hk"] || map["zh-tw"]
            || map["en"] || map["ja"]
            || Object.values(map)[0] || ""
    }

    tagName(en) {
        const found = MangaDex.tagMap.find((e) => e[1] === en)
        return found ? found[0] : en
    }

    coverUrl(id, fileName) {
        if (!fileName) return ""
        const host = this.rememberedHost("cover")
            || MangaDex.uploadsBase
        return `${host}/covers/${id}/${fileName}.512.jpg`
    }

    parseComic(data) {
        const attrs = data.attributes || {}
        const titles = {}
        for (const [lang, t] of Object.entries(attrs.title || {})) {
            titles[lang] = t
        }
        for (const at of attrs.altTitles || []) {
            for (const [lang, t] of Object.entries(at || {})) {
                if (titles[lang] === undefined) titles[lang] = t
            }
        }
        const authors = []
        const artists = []
        let coverFile = ""
        for (const rel of data.relationships || []) {
            if (!rel || !rel.attributes) continue
            if (rel.type === "author" && rel.attributes.name) {
                authors.push(rel.attributes.name)
            } else if (rel.type === "artist"
                && rel.attributes.name) {
                artists.push(rel.attributes.name)
            } else if (rel.type === "cover_art") {
                coverFile = rel.attributes.fileName || ""
            }
        }
        const tags = (attrs.tags || [])
            .map((t) => t && t.attributes && t.attributes.name
                ? this.tagName(t.attributes.name.en || "")
                : "")
            .filter(Boolean)
        return {
            id: String(data.id || ""),
            title: this.pickLocalized(titles) || "未命名作品",
            subtitle: authors[0] || "",
            cover: this.coverUrl(data.id, coverFile),
            tags: tags,
            description: this.pickLocalized(attrs.description),
            status: attrs.status || "",
            authors: authors,
            artists: artists,
            updateTime: attrs.updatedAt || "",
            createTime: attrs.createdAt || "",
            contentRating: attrs.contentRating || "",
            availableLanguages:
                attrs.availableTranslatedLanguages || [],
        }
    }

    // 列表查询：orderKey 为 MangaDex order 字段
    async loadList({ orderKey, page, title, tagId, status }) {
        const p = Math.max(1, page || 1)
        const params = [
            "includes[]=cover_art",
            "includes[]=author",
            "includes[]=artist",
            "hasAvailableChapters=true",
            `limit=${MangaDex.pageSize}`,
            `offset=${(p - 1) * MangaDex.pageSize}`,
        ]
        if (orderKey) params.push(`order[${orderKey}]=desc`)
        for (const r of this.contentRatings()) {
            params.push(`contentRating[]=${r}`)
        }
        for (const lang of this.languages()) {
            params.push(`availableTranslatedLanguage[]=${lang}`)
        }
        if (title) {
            params.push(`title=${encodeURIComponent(title)}`)
        }
        if (tagId) params.push(`includedTags[]=${tagId}`)
        if (status) params.push(`status[]=${status}`)
        const data = await this.apiGet(
            `/manga?${params.join("&")}`)
        const wantLangs = this.languages()
        const comics = (data.data || [])
            .map((m) => this.parseComic(m))
            .filter((c) => c.id)
            // 服务端已按 availableTranslatedLanguage 过滤，
            // 再按作品自报语言兜底剔除，避免进详情才发现
            // 没有对应语言章节（字段缺失时不剔）
            .filter((c) => !wantLangs.length
                || !c.availableLanguages.length
                || c.availableLanguages.some(
                    (l) => wantLangs.includes(l)))
        const total = Number(data.total) || 0
        const maxPage = total
            ? Math.ceil(total / MangaDex.pageSize)
            : (comics.length < MangaDex.pageSize ? p : p + 1)
        // 封面域名首图顺序探测（会话内只测一次，不阻塞
        // 失败：列表照常返回，onImageLoad 再兜底）
        if (comics.length && comics[0].cover) {
            await this.pickImageHost(
                comics[0].cover, "cover").catch(() => "")
            const host = this.rememberedHost("cover")
            if (host) {
                for (const c of comics) {
                    c.cover = c.cover.replace(
                        /^https:\/\/[^/]+/, host)
                }
            }
        }
        return { comics: comics, maxPage: maxPage }
    }

    orderKeyOf(sort) {
        return {
            updated: "latestUploadedChapter",
            popular: "followedCount",
            rating: "rating",
            recent: "createdAt",
        }[sort] || "latestUploadedChapter"
    }

    /* ---------- 发现 ---------- */

    explore = [
        {
            title: "MangaDex",
            type: "singlePageWithMultiPart",
            load: async () => {
                const sections = [
                    ["最近更新", "updated"],
                    ["热门", "popular"],
                    ["评分", "rating"],
                ]
                const results = await Promise.all(sections.map(
                    async ([title, sort]) => {
                        try {
                            const r = await this.loadList({
                                orderKey: this.orderKeyOf(sort),
                                page: 1,
                            })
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
                        || "MangaDex 首页没有返回任何内容，"
                        + "可换节点重试，或在源设置放宽语言/分级"
                }
                return out
            },
        },
    ]

    /* ---------- 分类与排行 ---------- */

    category = {
        title: "MangaDex",
        enableRankingPage: true,
        parts: [
            {
                name: "常用",
                type: "fixed",
                categories: ["最近更新", "热门", "评分", "最新入库"],
                categoryParams: ["updated", "popular",
                    "rating", "recent"],
                itemType: "category",
            },
            {
                name: "标签",
                type: "fixed",
                categories: MangaDex.tagMap.map((e) => e[0]),
                categoryParams: MangaDex.tagMap.map((e) => e[2]),
                itemType: "category",
            },
        ],
    }

    categoryComics = {
        load: async (category, param, options, page) => {
            const s = this.trim(param)
            const p = Math.max(1, page || 1)
            const sort = ["updated", "popular", "rating", "recent"]
                .includes(options && options[0])
                ? options[0] : ""
            const status = ["ongoing", "completed",
                "hiatus", "cancelled"]
                .includes(options && options[1])
                ? options[1] : ""
            if (["updated", "popular", "rating", "recent"]
                .includes(s)) {
                return this.loadList({
                    orderKey: this.orderKeyOf(sort || s),
                    page: p, status: status,
                })
            }
            let tagId = /^[0-9a-f-]{36}$/i.test(s) ? s : ""
            if (!tagId) {
                const found = MangaDex.tagMap.find(
                    (e) => e[0] === category || e[1] === category)
                if (found) tagId = found[2]
            }
            if (!tagId) {
                throw "无法识别的分类，请从分类页重新进入"
            }
            return this.loadList({
                orderKey: this.orderKeyOf(sort || "popular"),
                page: p, tagId: tagId, status: status,
            })
        },
        optionList: [
            {
                options: [
                    "-默认排序",
                    "updated-最近更新",
                    "popular-热门",
                    "rating-评分",
                    "recent-最新入库",
                ],
                notShowWhen: null,
                showWhen: null,
            },
            {
                options: [
                    "-全部状态",
                    "ongoing-连载中",
                    "completed-已完结",
                    "hiatus-休刊",
                    "cancelled-已取消",
                ],
                notShowWhen: null,
                showWhen: null,
            },
        ],
        ranking: {
            options: [
                "popular-热门",
                "rating-评分",
                "updated-最近更新",
            ],
            load: async (option, page) => {
                const sort = ["popular", "rating", "updated"]
                    .includes(option) ? option : "popular"
                return this.loadList({
                    orderKey: this.orderKeyOf(sort),
                    page: Math.max(1, page || 1),
                })
            },
        },
    }

    /* ---------- 搜索 ---------- */

    search = {
        load: async (keyword, options, page) => {
            const kw = this.trim(keyword)
            if (!kw) throw "请输入搜索关键词"
            // tag:动作 / tag:Action 按标签搜（官方源同款语法）
            let title = kw
            let tagId = ""
            const m = /^tag:(.+)$/i.exec(kw)
            if (m) {
                const name = m[1].replace(/_/g, " ").trim()
                const found = MangaDex.tagMap.find(
                    (e) => e[0] === name
                        || e[1].toLowerCase() === name.toLowerCase())
                if (found) {
                    tagId = found[2]
                    title = ""
                }
            }
            const sort = ["updated", "popular", "rating", "recent"]
                .includes(options && options[0])
                ? options[0] : "popular"
            const status = ["ongoing", "completed",
                "hiatus", "cancelled"]
                .includes(options && options[1])
                ? options[1] : ""
            return this.loadList({
                orderKey: this.orderKeyOf(sort),
                page: Math.max(1, page || 1),
                title: title, tagId: tagId, status: status,
            })
        },
        optionList: [
            {
                label: "排序",
                type: "select",
                options: [
                    "popular-热门",
                    "updated-最近更新",
                    "rating-评分",
                    "recent-最新入库",
                ],
            },
            {
                label: "状态",
                type: "select",
                options: [
                    "-全部状态",
                    "ongoing-连载中",
                    "completed-已完结",
                    "hiatus-休刊",
                    "cancelled-已取消",
                ],
            },
        ],
        enableTagsSuggestions: false,
    }

    /* ---------- 图片域名竞速 ---------- */

    imageCombos() {
        return [
            {
                "User-Agent": MangaDex.appUA,
                "Accept": "image/avif,image/webp,image/*,*/*;q=0.8",
                "Accept-Language": "zh-CN,zh;q=0.9",
                "Referer": MangaDex.siteBase + "/",
                "Origin": MangaDex.siteBase,
            },
            {
                "User-Agent": MangaDex.appUA,
                "Accept": "*/*",
                "Accept-Language": "zh-CN,zh;q=0.9",
                "Referer": MangaDex.siteBase + "/",
            },
            {
                "User-Agent": MangaDex.appUA,
                "Accept": "*/*",
            },
        ]
    }

    rememberedHost(kind) {
        const field = kind === "cover" ? "_coverHost" : "_imageHost"
        if (this[field]) return this[field]
        try {
            const v = this.loadData("_last_good_" + kind + "_host")
            if (/^https:\/\/[^/]+$/i.test(v || "")) return v
        } catch (e) { /* 忽略 */ }
        return ""
    }

    rememberHost(kind, host) {
        const field = kind === "cover" ? "_coverHost" : "_imageHost"
        this[field] = host
        this[field + "At"] = Date.now()
        try {
            this.saveData("_last_good_" + kind + "_host", host)
        } catch (e) { /* 记不住不影响本次使用 */ }
    }

    get rememberedCombo() {
        if (this._comboIndex != null) return this._comboIndex
        try {
            const v = Number(this.loadData("_last_good_image_combo"))
            if (Number.isInteger(v) && v >= 0 && v < 3) return v
        } catch (e) { /* 忽略 */ }
        return 0
    }

    rememberCombo(i) {
        this._comboIndex = i
        try { this.saveData("_last_good_image_combo", i) } catch (e) { /* 忽略 */ }
    }

    comboOrder() {
        return [this.rememberedCombo, 0, 1, 2]
            .filter((v, i, a) => a.indexOf(v) === i)
    }

    // 单图探测：首图大 Range（前 256KB）模拟整图
    // 下载，按吞吐估算整图耗时，太慢判不可用
    async _probeImage(url, headers, timeoutMs) {
        let res
        let timer
        const startedAt = Date.now()
        try {
            res = await Promise.race([
                Network.get(url, {
                    ...headers,
                    "Range": `bytes=0-${MangaDex.probeBytes - 1}`,
                }),
                new Promise((_, reject) => {
                    timer = setTimeout(() => reject(new Error(
                        `下载校验量超时（${Math.round(timeoutMs / 1000)} 秒未下完 `
                        + `${Math.round(MangaDex.probeBytes / 1024)}KB）`)),
                        timeoutMs)
                }),
            ])
        } catch (e) {
            throw e instanceof Error ? e.message : String(e)
        } finally {
            clearTimeout(timer)
        }
        const elapsed = Math.max(1, Date.now() - startedAt)
        if (res.status >= 300 && res.status < 400) {
            throw `返回 HTTP ${res.status}（疑似人机验证拦截）`
        }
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
            if (estFullMs > MangaDex.probeMaxFullMs) {
                throw `下载太慢（${Math.round(received / 1024)}KB 用了 `
                    + `${(elapsed / 1000).toFixed(1)} 秒，整图预计 `
                    + `${Math.round(estFullMs / 1000)} 秒）`
            }
        } else if (!total && received > 0
            && received < MangaDex.probeBytes
            && received / elapsed < 16) {
            throw `下载太慢（吞吐约 ${Math.round(received / elapsed)}KB/s）`
        }
    }

    // 候选域名按优先级顺序探测，不竞速：
    // image 先 at-home 节点（sampleUrl 本身），
    // 节点不可用才退 uploads 兜底——竞速会因
    // uploads 探测更快把整话改写到 uploads，
    // uploads 被验证拦时全话裂图（真机实测）。
    // cover 先 uploads，mangadex.org 兜底。
    // 旧版记住的 image 域名（可能是 uploads）
    // 不再复用，at-home 节点每话重新分配。
    async pickImageHost(sampleUrl, kind) {
        const m = /^(https:\/\/[^/]+)(\/.*)$/.exec(
            String(sampleUrl || ""))
        if (!m) return ""
        const path = m[2]
        // 封面域名会话内记住 10 分钟免重复探测；
        // 正文 at-home 节点每话不同，不走这条
        if (kind === "cover") {
            const remembered = this.rememberedHost(kind)
            if (remembered && this._coverHostAt
                && Date.now() - this._coverHostAt < 10 * 60 * 1000) {
                return remembered
            }
        }
        const candidates = [...new Set(kind === "cover"
            ? [MangaDex.uploadsBase, MangaDex.siteBase]
            : [m[1], MangaDex.uploadsBase])]
        const combos = this.imageCombos()
        const errors = []
        for (const host of candidates) {
            for (const comboIndex of this.comboOrder()) {
                try {
                    await this._probeImage(
                        host + path, combos[comboIndex], 8000)
                    if (kind === "cover") {
                        this.rememberHost(kind, host)
                    }
                    this.rememberCombo(comboIndex)
                    return host
                } catch (e) {
                    const msg = String(e)
                    errors.push(
                        `${host} 组合${comboIndex + 1} ${msg}`)
                    // 超时/太慢换请求头没用，直接换域名
                    if (/超时|太慢/.test(msg)) break
                }
            }
        }
        throw "MangaDex 图片加载失败：已自动尝试 "
            + `${candidates.length} 个图片域名 × ${combos.length} 套请求头组合均不可用`
            + (errors.length ? `（${errors.slice(0, 6).join("；")}）` : "")
            + "。多半是当前 VPN 出口被 MangaDex 验证拦截"
            + "或拖慢了图床，可换地区节点、关 VPN，"
            + "或在源菜单用「网页登录」过验证后重试"
    }

    /* ---------- 详情与章节 ---------- */

    statusLabel(status) {
        return {
            ongoing: "连载中", completed: "已完结",
            hiatus: "休刊", cancelled: "已取消",
        }[status] || status || ""
    }

    async loadChapters(id, langsOverride) {
        const langs = langsOverride || this.languages()
        const groups = new Map()
        let offset = 0
        let total = Infinity
        let externalCount = 0
        while (offset < total) {
            const params = [
                "limit=500",
                `offset=${offset}`,
                "order[volume]=asc",
                "order[chapter]=asc",
                "includes[]=scanlation_group",
                // 章节列表不按分级隐藏（同 Mihon feed）
                "contentRating[]=safe",
                "contentRating[]=suggestive",
                "contentRating[]=erotica",
                "contentRating[]=pornographic",
            ]
            for (const lang of langs) {
                params.push(`translatedLanguage[]=${lang}`)
            }
            const data = await this.apiGet(
                `/manga/${id}/feed?${params.join("&")}`)
            const page = data.data || []
            total = Number(data.total) || 0
            offset += page.length
            for (const ch of page) {
                const attrs = ch.attributes || {}
                if (attrs.externalUrl && !attrs.pages) {
                    externalCount++
                    continue
                }
                const lang = attrs.translatedLanguage || "und"
                const groupName = MangaDex.languageLabels[lang]
                    || lang.toUpperCase()
                if (!groups.has(groupName)) {
                    groups.set(groupName, new Map())
                }
                const num = attrs.chapter
                let title = num != null && num !== ""
                    ? `第${num}话` : "单篇"
                if (attrs.volume) {
                    title = `卷${attrs.volume} ${title}`
                }
                if (attrs.title) title += ` ${attrs.title}`
                // 同话多汉化组：标题带组名区分，不合并丢章
                const dup = [...groups.get(groupName).values()]
                    .some((t) => t === title
                        || t.startsWith(title + "（"))
                if (dup) {
                    const rel = (ch.relationships || []).find(
                        (r) => r.type === "scanlation_group"
                            && r.attributes && r.attributes.name)
                    title += rel
                        ? `（${rel.attributes.name}）`
                        : `（${String(ch.id).slice(0, 6)}）`
                }
                groups.get(groupName).set(String(ch.id), title)
            }
            if (!page.length) break
        }
        return { groups: groups, externalCount: externalCount }
    }

    comic = {
        loadInfo: async (id) => {
            const comicId = this.trim(id)
            if (!comicId) throw "作品 id 为空，请从列表重新进入"
            const [detail, chapterResult] = await Promise.all([
                this.apiGet(`/manga/${comicId}`
                    + "?includes[]=cover_art"
                    + "&includes[]=author&includes[]=artist"),
                this.loadChapters(comicId),
            ])
            const comic = this.parseComic(detail.data || {})
            let stats = { rating: 0, follows: 0 }
            try {
                const s = await this.apiGet(
                    `/statistics/manga/${comicId}`)
                const st = (s.statistics || {})[comicId] || {}
                stats = {
                    rating: (st.rating || {}).average || 0,
                    follows: st.follows || 0,
                }
            } catch (e) { /* 统计失败不阻塞详情 */ }
            let chapters = chapterResult.groups
            let fellBack = false
            if (![...chapters.values()]
                .some((g) => g.size > 0)
                && this.languages().length) {
                // 列表自报有该语言但章节已下架/不可用时，
                // 退回全部语言展示，不直接报错
                const all = await this.loadChapters(comicId, [])
                if ([...all.groups.values()]
                    .some((g) => g.size > 0)) {
                    chapters = all.groups
                    fellBack = true
                }
            }
            if (![...chapters.values()]
                .some((g) => g.size > 0)) {
                const langText = this.languages().length
                    ? this.languages().map(
                        (l) => MangaDex.languageLabels[l] || l)
                        .join("/")
                    : "全部语言"
                throw `该作品没有${langText}章节`
                    + (chapterResult.externalCount
                        ? `（另有 ${chapterResult.externalCount} 章为`
                        + "外链跳转阅读，MangaDex 不提供图片）"
                        : "")
                    + "。可在源设置改章节语言后重试"
            }
            const tags = {
                ...(fellBack ? { "章节语言": [
                    "无简繁章节，已显示全部语言"] } : {}),
                "标签": comic.tags,
                "状态": [this.statusLabel(comic.status)]
                    .filter(Boolean),
                "作者": comic.authors,
                "画师": comic.artists,
            }
            return new ComicDetails({
                id: comic.id,
                title: comic.title,
                subtitle: comic.subtitle,
                cover: comic.cover,
                tags: tags,
                description: comic.description,
                updateTime: comic.updateTime,
                uploadTime: comic.createTime,
                status: this.statusLabel(comic.status),
                chapters: chapters,
                stars: stats.rating ? stats.rating / 2 : 0,
                url: `${MangaDex.siteBase}/title/${comic.id}`,
            })
        },

        loadEp: async (comicId, epId) => {
            const chapterId = this.trim(epId)
            if (!chapterId) {
                throw "章节 id 为空，请从目录重新进入"
            }
            const data = await this.apiGet(
                `/at-home/server/${chapterId}`)
            const chapter = data.chapter || {}
            const hash = chapter.hash || ""
            const original = chapter.data || []
            const saver = chapter.dataSaver || []
            const baseUrl = this.trim(data.baseUrl)
                || MangaDex.uploadsBase
            if (!hash || (!original.length && !saver.length)) {
                throw "该章节没有可读图片，可能是外链跳转章节"
                    + "或已被汉化组撤下，请换一章或换语言重试"
            }
            const useSaver = this.dataSaver && saver.length > 0
            const files = useSaver ? saver : original
            const prefix = useSaver ? "data-saver" : "data"
            let images = files.map(
                (f) => `${baseUrl}/${prefix}/${hash}/${f}`)
            // 首图顺序探测选域名（at-home 节点优先，uploads 兜底）
            const host = await this.pickImageHost(
                images[0], "image")
            if (host && host !== baseUrl) {
                images = images.map((u) => u.replace(
                    /^https:\/\/[^/]+/, host))
            }
            // 原图/压缩图互为单图失败兜底（官方源同款）
            this.imageFallbacks = this.imageFallbacks || {}
            const altFiles = useSaver ? original : saver
            const altPrefix = useSaver ? "data" : "data-saver"
            files.forEach((f, i) => {
                if (altFiles[i]) {
                    this.imageFallbacks[images[i]] =
                        `${host || baseUrl}/${altPrefix}/${hash}/${altFiles[i]}`
                }
            })
            // 已退到 uploads 时，原 at-home 节点留作
            // 单图失败兜底（节点可能只是首图探测抖动）
            this.imageNodeFallbacks = this.imageNodeFallbacks || {}
            if (host && host !== baseUrl) {
                files.forEach((f, i) => {
                    this.imageNodeFallbacks[images[i]] =
                        `${baseUrl}/${prefix}/${hash}/${f}`
                })
            }
            return { images: images }
        },

        onImageLoad: (url) => {
            const combos = this.imageCombos()
            const headers = combos[this.rememberedCombo]
            const isCover = /\/covers\//.test(url)
            const kind = isCover ? "cover" : "image"
            // 封面可改写到记住的胜出域名；正文图不改写
            // （旧版记住的可能是 uploads，会把 at-home
            // 节点图整话改到 uploads 后被验证拦）
            const remembered = isCover
                ? this.rememberedHost(kind) : ""
            let target = url
            if (remembered) {
                target = url.replace(/^https:\/\/[^/]+/, remembered)
            }
            const makeConfig = (t, seen) => {
                const config = { url: t, headers: headers }
                const fallbacks = []
                const alt = this.imageFallbacks
                    && this.imageFallbacks[t]
                if (alt) fallbacks.push(alt)
                const nodeAlt = this.imageNodeFallbacks
                    && this.imageNodeFallbacks[t]
                if (nodeAlt) fallbacks.push(nodeAlt)
                // 兜底域名：uploads 与原域名互切
                const hostMatch = /^(https:\/\/[^/]+)(\/.*)$/.exec(t)
                if (hostMatch
                    && hostMatch[1] !== MangaDex.uploadsBase) {
                    fallbacks.push(
                        MangaDex.uploadsBase + hostMatch[2])
                }
                if (hostMatch && isCover
                    && hostMatch[1] !== MangaDex.siteBase) {
                    fallbacks.push(
                        MangaDex.siteBase + hostMatch[2])
                }
                const next = fallbacks.find((f) => !seen[f])
                if (next) {
                    config.onLoadFailed = () => makeConfig(
                        next,
                        Object.assign({}, seen, { [t]: true }))
                }
                return config
            }
            return makeConfig(target, { [target]: true })
        },

        onTagClick: (namespace, tag) => {
            const found = MangaDex.tagMap.find(
                (e) => e[0] === tag || e[1] === tag)
            if (found) {
                return {
                    action: "category",
                    keyword: found[0],
                    param: found[2],
                }
            }
            return { action: "search", keyword: tag, param: null }
        },
    }

    /* ---------- 设置 ---------- */

    settings = {
        language: {
            title: "章节语言",
            type: "select",
            options: [
                { value: "zh-zh-hk", text: "简体+繁体中文（默认）" },
                { value: "zh", text: "仅简体中文" },
                { value: "zh-hk", text: "仅繁体中文" },
                { value: "zh-en", text: "中文+英文" },
                { value: "en", text: "仅英文" },
                { value: "all", text: "全部语言" },
            ],
            default: "zh-zh-hk",
        },
        content_rating: {
            title: "成人内容",
            type: "select",
            options: [
                { value: "safe", text: "过滤成人（默认）" },
                { value: "erotica", text: "含 erotica" },
                { value: "all", text: "全部（含 pornographic）" },
            ],
            default: "safe",
        },
        // 沿用官方源设置键名与取值，换源保留
        image_quality: {
            title: "图片质量",
            type: "select",
            options: [
                { value: "Original", text: "原图" },
                { value: "Compressed", text: "压缩图（省流量）" },
            ],
            default: "Original",
        },
        api_base: {
            title: "API 镜像地址（可选）",
            type: "input",
            default: "",
        },
    }
}
