/**
 * 离线演示漫画（测试）（审核测试源，全虚构）
 *
 * 纯内置虚构数据 + SVG data URI 占位图，断网全流程。
 * 8 部虚构作品，每部 3 话、每话 6 页。发现/分类/排行/
 * 搜索/详情/章节/阅读全走本地虚构数据，不请求任何
 * 内容站点。名称含「测试」，仅供审核与功能演示，
 * 不含真实作品，不进正式源库 index。
 */
class DemoOffline extends ComicSource {
    name = "离线演示漫画（测试）"

    key = "demo_offline"

    version = "1.0.0"

    minAppVersion = "1.6.0"

    description = "离线演示漫画测试源：8部虚构作品，封面/正文为内置SVG占位图，断网全流程可用"

    static works = [
    {
        "id": "star-post",
        "title": "星尘邮局（测试）",
        "author": "林小满（虚构）",
        "tags": [
            "奇幻",
            "治愈"
        ],
        "status": "连载中",
        "pop": 982,
        "updated": "2026-12-20",
        "hue": 258,
        "desc": "虚构测试漫画：小镇邮局每晚收到来自星星的信，邮差阿澈逐封送到收信人手里。内容为审核演示虚构，无真实作品。",
        "eps": [
            "第1话 星星的来信",
            "第2话 迟到十年的包裹",
            "第3话 邮戳上的月亮"
        ]
    },
    {
        "id": "paper-plane",
        "title": "纸飞机大冒险（测试）",
        "author": "陈一航（虚构）",
        "tags": [
            "冒险",
            "日常"
        ],
        "status": "连载中",
        "pop": 915,
        "updated": "2026-12-19",
        "hue": 205,
        "desc": "虚构测试漫画：一架纸飞机载着三个小伙伴飞过屋顶、河流与云层。内容为审核演示虚构，无真实作品。",
        "eps": [
            "第1话 起飞的下午",
            "第2话 河面上的风",
            "第3话 云层快递员"
        ]
    },
    {
        "id": "cat-cafe",
        "title": "猫咪咖啡馆日记（测试）",
        "author": "苏青禾（虚构）",
        "tags": [
            "日常",
            "治愈"
        ],
        "status": "已完结",
        "pop": 1040,
        "updated": "2026-12-15",
        "hue": 32,
        "desc": "虚构测试漫画：巷口咖啡馆的店长是一只橘猫，每天用一杯热牛奶解决客人的小烦恼。内容为审核演示虚构，无真实作品。",
        "eps": [
            "第1话 橘猫店长",
            "第2话 雨天的热牛奶",
            "第3话 打烊后的星星"
        ]
    },
    {
        "id": "time-repair",
        "title": "时光修理铺（测试）",
        "author": "顾长安（虚构）",
        "tags": [
            "奇幻",
            "科幻"
        ],
        "status": "连载中",
        "pop": 876,
        "updated": "2026-12-21",
        "hue": 174,
        "desc": "虚构测试漫画：修理铺只修坏掉的时间，齿轮、钟摆和一小段走丢的下午。内容为审核演示虚构，无真实作品。",
        "eps": [
            "第1话 走丢的下午",
            "第2话 倒转的钟摆",
            "第3话 齿轮花园"
        ]
    },
    {
        "id": "sea-library",
        "title": "海底图书馆（测试）",
        "author": "沈听澜（虚构）",
        "tags": [
            "奇幻",
            "冒险"
        ],
        "status": "已完结",
        "pop": 1105,
        "updated": "2026-12-10",
        "hue": 192,
        "desc": "虚构测试漫画：潜水员在海底发现一座图书馆，借书证是一枚会发光的贝壳。内容为审核演示虚构，无真实作品。",
        "eps": [
            "第1话 发光的贝壳",
            "第2话 鲸鱼管理员",
            "第3话 归还的潮汐"
        ]
    },
    {
        "id": "robot-gardener",
        "title": "机器人园丁（测试）",
        "author": "陆小麦（虚构）",
        "tags": [
            "科幻",
            "治愈"
        ],
        "status": "连载中",
        "pop": 803,
        "updated": "2026-12-18",
        "hue": 128,
        "desc": "虚构测试漫画：退役机器人接管社区花园，学会给每一株番茄起名字。内容为审核演示虚构，无真实作品。",
        "eps": [
            "第1话 第一株番茄",
            "第2话 浇水的算法",
            "第3话 开花的信号"
        ]
    },
    {
        "id": "cloud-train",
        "title": "云端列车（测试）",
        "author": "白鹭洲（虚构）",
        "tags": [
            "冒险",
            "科幻"
        ],
        "status": "连载中",
        "pop": 947,
        "updated": "2026-12-22",
        "hue": 222,
        "desc": "虚构测试漫画：只在雨后出现的云端列车，乘客的车票是一段想去的远方。内容为审核演示虚构，无真实作品。",
        "eps": [
            "第1话 雨后的站台",
            "第2话 车票与远方",
            "第3话 穿过彩虹隧道"
        ]
    },
    {
        "id": "rainbow-weather",
        "title": "彩虹气象站（测试）",
        "author": "唐小满（虚构）",
        "tags": [
            "日常",
            "奇幻"
        ],
        "status": "已完结",
        "pop": 768,
        "updated": "2026-12-08",
        "hue": 318,
        "desc": "虚构测试漫画：山顶气象站预报的不是天气，而是明天会出现什么颜色的心情。内容为审核演示虚构，无真实作品。",
        "eps": [
            "第1话 明天的颜色",
            "第2话 雾里的信标",
            "第3话 彩虹值班表"
        ]
    }
]

    // 封面/正文用内置 SVG data URI 占位（每页不同色 +
    // 标题/话数/页码文字），断网也能全流程阅读。
    svgUri(width, height, hue, title, sub) {
        const esc = (s) => String(s).replace(/&/g, "&amp;")
            .replace(/</g, "&lt;").replace(/>/g, "&gt;")
        const svg = "<svg xmlns='http://www.w3.org/2000/svg' "
            + "width='" + width + "' height='" + height + "'>"
            + "<rect width='100%' height='100%' fill='hsl("
            + hue + ",65%,72%)'/>"
            + "<circle cx='" + Math.round(width * 0.78)
            + "' cy='" + Math.round(height * 0.2) + "' r='"
            + Math.round(width * 0.16) + "' fill='hsl("
            + ((hue + 60) % 360) + ",70%,55%)' opacity='0.7'/>"
            + "<circle cx='" + Math.round(width * 0.18)
            + "' cy='" + Math.round(height * 0.82) + "' r='"
            + Math.round(width * 0.22) + "' fill='hsl("
            + ((hue + 140) % 360) + ",60%,50%)' opacity='0.55'/>"
            + "<text x='50%' y='46%' font-size='"
            + Math.round(width * 0.07)
            + "' font-family='sans-serif' font-weight='bold' "
            + "fill='#243044' text-anchor='middle'>"
            + esc(title) + "</text>"
            + "<text x='50%' y='56%' font-size='"
            + Math.round(width * 0.055)
            + "' font-family='sans-serif' fill='#243044' "
            + "text-anchor='middle'>" + esc(sub) + "</text>"
            + "<text x='50%' y='92%' font-size='"
            + Math.round(width * 0.04)
            + "' font-family='sans-serif' fill='#43536b' "
            + "text-anchor='middle'>离线演示 · 虚构测试内容</text>"
            + "</svg>"
        return "data:image/svg+xml;charset=utf-8,"
            + encodeURIComponent(svg)
    }

    coverUrl(w) {
        return this.svgUri(600, 800, w.hue, w.title, "测试封面")
    }

    pageUrl(w, ep, page) {
        return this.svgUri(800, 1100,
            (w.hue + ep * 37 + page * 23) % 360,
            w.title, "第" + ep + "话 · 第" + page + "页")
    }

    trim(v) { return String(v == null ? "" : v).trim() }

    work(id) {
        const w = DemoOffline.works.find((x) => x.id === this.trim(id))
        if (!w) throw "测试作品不存在，请从发现、分类或搜索页重新打开"
        return w
    }

    toComic(w) {
        return new Comic({
            id: w.id,
            title: w.title,
            cover: this.coverUrl(w),
            subTitle: w.author,
            subtitle: w.author,
            description: w.desc,
            tags: w.tags.slice(),
            updateTime: w.updated,
        })
    }

    list(works, page) {
        const p = Math.max(1, page || 1)
        const size = 12
        const start = (p - 1) * size
        return {
            comics: works.slice(start, start + size)
                .map((w) => this.toComic(w)),
            maxPage: Math.max(1, Math.ceil(works.length / size)),
        }
    }

    sorted(works, sort) {
        const arr = works.slice()
        if (sort === "latest") {
            arr.sort((a, b) => b.updated.localeCompare(a.updated))
        } else if (sort === "title") {
            arr.sort((a, b) => a.title.localeCompare(b.title, "zh"))
        } else {
            arr.sort((a, b) => b.pop - a.pop)
        }
        return arr
    }

    explore = [
        {
            title: "离线演示漫画（测试）",
            type: "singlePageWithMultiPart",
            load: async () => ({
                "测试精选": this.sorted(DemoOffline.works, "popular")
                    .slice(0, 8).map((w) => this.toComic(w)),
                "最近更新": this.sorted(DemoOffline.works, "latest")
                    .slice(0, 8).map((w) => this.toComic(w)),
                "热门排行": this.sorted(DemoOffline.works, "popular")
                    .slice(0, 5).map((w) => this.toComic(w)),
            }),
        },
    ]

    category = {
        title: "离线演示漫画（测试）",
        enableRankingPage: true,
        parts: [
            {
                name: "常用",
                type: "fixed",
                categories: ["全部测试漫画", "连载中", "已完结"],
                categoryParams: ["all", "ongoing", "finished"],
                itemType: "category",
            },
            {
                name: "题材",
                type: "fixed",
                categories: ["日常", "冒险", "科幻", "治愈", "奇幻"],
                categoryParams: ["tag:日常", "tag:冒险", "tag:科幻",
                    "tag:治愈", "tag:奇幻"],
                itemType: "category",
            },
        ],
    }

    categoryComics = {
        load: async (category, param, options, page) => {
            const p = this.trim(param)
            let works = DemoOffline.works
            if (p === "ongoing" || category === "连载中") {
                works = works.filter((w) => w.status === "连载中")
            } else if (p === "finished" || category === "已完结") {
                works = works.filter((w) => w.status === "已完结")
            } else if (p.startsWith("tag:")) {
                works = works.filter((w) => w.tags.includes(p.slice(4)))
            } else if (category && category !== "全部测试漫画"
                && !p) {
                works = works.filter((w) => w.tags.includes(category))
            }
            const sort = (options && options[0]) || "popular"
            return this.list(this.sorted(works, sort), page)
        },
        optionList: [
            {
                options: ["*popular-热度排序", "latest-最近更新",
                    "title-标题排序"],
            },
        ],
        ranking: {
            options: ["day-测试日榜", "week-测试周榜",
                "month-测试月榜", "total-测试总榜"],
            load: async (option, page) => {
                // 虚构热度按榜单做确定性微调，排序可复现
                const seed = { day: 7, week: 13, month: 29,
                    total: 0 }[option] || 0
                const works = DemoOffline.works.slice().sort((a, b) =>
                    (b.pop + ((b.pop * seed) % 97))
                    - (a.pop + ((a.pop * seed) % 97)))
                return this.list(works, page)
            },
        },
    }

    search = {
        load: async (keyword, options, page) => {
            const kw = this.trim(keyword)
            if (!kw) throw "请输入搜索关键词"
            const all = ["测试", "演示", "全部", "虚构"].includes(kw)
            const works = all ? DemoOffline.works : DemoOffline.works.filter((w) =>
                w.title.includes(kw) || w.author.includes(kw)
                || w.tags.some((t) => t.includes(kw))
                || w.desc.includes(kw))
            return this.list(this.sorted(works, "popular"), page)
        },
        optionList: [],
    }

    comic = {
        loadInfo: async (id) => {
            const w = this.work(id)
            const group = new Map()
            w.eps.forEach((title, i) => {
                group.set(w.id + "-ep" + (i + 1), title)
            })
            const chapters = new Map()
            chapters.set("章节", group)
            return new ComicDetails({
                title: w.title,
                subTitle: w.author,
                subtitle: w.author,
                cover: this.coverUrl(w),
                description: w.desc,
                tags: {
                    "作者": [w.author],
                    "题材": w.tags.slice(),
                    "状态": [w.status],
                    "说明": ["虚构测试作品", "每话6页"],
                },
                chapters,
                updateTime: w.updated,
                subId: w.id,
            })
        },

        loadEp: async (comicId, epId) => {
            const w = this.work(comicId)
            const m = /-ep(\d+)$/.exec(this.trim(epId))
            const ep = m ? Number(m[1]) : 0
            if (!ep || ep < 1 || ep > w.eps.length) {
                throw "测试章节不存在，请从详情页重新打开"
            }
            const images = []
            for (let p = 1; p <= 6; p++) {
                images.push(this.pageUrl(w, ep, p))
            }
            return { images }
        },

        onThumbnailLoad: async (url) => ({ url }),
        onImageLoad: async (url) => ({ url }),

        onClickTag: (namespace, tag) => {
            if (namespace === "作者") {
                return { action: "search", keyword: tag, param: null }
            }
            return { action: "category", keyword: tag,
                param: "tag:" + tag }
        },
    }
}
