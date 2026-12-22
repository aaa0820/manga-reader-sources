/**
 * 离线演示小说（测试）（审核测试源，全虚构）
 *
 * 漫读 JS 小说源格式（type="novel" + comic.loadChapter
 * 返回段落，宿主 venera.ts 支持）。3 部虚构短篇，每部
 * 3 章，正文与 SVG 封面全内置，断网全流程可用。
 * 说明：Legado JSON 书源宿主会先抓 searchUrl/bookUrl/
 * chapterUrl 页面再跑 @js 规则，断网必然失败，做不到
 * 真离线，故离线小说用此 JS 格式（见 README）。
 */
class DemoOfflineNovel extends ComicSource {
    name = "离线演示小说（测试）"

    key = "demo_offline_novel"

    version = "1.0.0"

    minAppVersion = "1.6.0"

    type = "novel"

    description = "离线演示小说测试源：3部虚构短篇，正文与封面全内置，断网全流程可用"

    static books = [
    {
        "id": "moon-postman",
        "title": "月亮邮差（测试）",
        "author": "苏青禾（虚构）",
        "kind": "奇幻,治愈",
        "seed": "demo-novel-moon",
        "intro": "虚构测试短篇：小镇邮差每晚替月亮送信，收信人都是白天没说出口的心事。审核演示虚构作品，无真实出处。",
        "chapters": [
            [
                "第一章 屋顶上的信箱",
                [
                    "阿澈是青石镇唯一的邮差，白天送报纸和包裹，夜里却有一份没人知道的工作：替月亮送信。",
                    "每到月亮升过屋顶，邮局后院那只生锈的信箱就会轻轻响一声，里面躺着一封没有邮票的信，信封上只写着收信人的名字。",
                    "第一封信写给巷口卖豆浆的王奶奶。她拆开信，看了很久，忽然笑着说，原来老头子在梦里还惦记着少放糖。",
                    "阿澈站在月光里，忽然明白，有些话白天说不出口，夜里就会自己找到路。"
                ]
            ],
            [
                "第二章 迟到的道歉",
                [
                    "第二封信的收信人是木匠老周，寄信人是他十年没回家的儿子。信里只有一句话：爸，椅子我学会修了。",
                    "老周把信压在刨子底下，第二天一早，他把院门敞开，摆了两把椅子，一把给自己，一把空着。",
                    "阿澈送完信往回走，月亮把他的影子拉得很长。他想，迟到的话只要肯出发，就不算太晚。"
                ]
            ],
            [
                "第三章 月亮的回信",
                [
                    "第三个夜里，信箱里躺着一封写给阿澈的信。寄信人一栏画着一弯小小的月亮。",
                    "信里说：谢谢你替我跑了这么多夜路。从今晚起，你也可以把心事放进信箱，我替你送到明天。",
                    "阿澈把白天没敢说出口的那句我想家写在纸上，投进信箱。月亮亮了亮，像是点头。",
                    "第二天清晨，青石镇的屋顶上落满了薄薄的月光，每一扇窗户都亮得比平时早一点。（虚构测试短篇完）"
                ]
            ]
        ]
    },
    {
        "id": "paper-boat",
        "title": "纸船远航记（测试）",
        "author": "陈一航（虚构）",
        "kind": "冒险,日常",
        "seed": "demo-novel-boat",
        "intro": "虚构测试短篇：一只纸船从小溪出发，载着三个愿望去看大海。审核演示虚构作品，无真实出处。",
        "chapters": [
            [
                "第一章 小溪出发",
                [
                    "小满把作业本最后一页折成一只纸船，在船帆上写了三个愿望：看大海、交朋友、平安回家。",
                    "纸船顺着门前的小溪出发，水花在船头跳来跳去，像一群送行的小鱼。",
                    "它先遇见一只迷路的蜻蜓，蜻蜓落在桅杆上歇脚，顺便告诉它：大海在太阳落下的方向。"
                ]
            ],
            [
                "第二章 河面上的风",
                [
                    "小溪汇进大河，风浪一下子大了。纸船被浪头托起又放下，船帆上的字被水打湿，却一个也没有糊掉。",
                    "一条老鲤鱼游到船边，说：愿望写得越清楚，船就越稳。纸船把三个愿望在心里念了一遍，果然不再打转。",
                    "夜里，河面倒映着星星，纸船以为自己航行在天上，悄悄把第二个愿望划掉一半：朋友已经交到了。"
                ]
            ],
            [
                "第三章 看见大海",
                [
                    "第七天清晨，河水忽然变得辽阔，纸船听见了从未听过的声音，那是大海在呼吸。",
                    "它在浪花里转了个圈，把第一个愿望送给海风，然后调转船头，顺着退潮的水往回漂。",
                    "小满在小溪边捡到湿漉漉的纸船，船帆上多了一行小字：大海很好，家也很好。（虚构测试短篇完）"
                ]
            ]
        ]
    },
    {
        "id": "talking-clock",
        "title": "会说话的旧钟（测试）",
        "author": "顾长安（虚构）",
        "kind": "奇幻,日常",
        "seed": "demo-novel-clock",
        "intro": "虚构测试短篇：修理铺里一座旧座钟会说话，它只提醒人们别错过重要的时刻。审核演示虚构作品，无真实出处。",
        "chapters": [
            [
                "第一章 半夜的报时",
                [
                    "时光修理铺的角落里立着一座旧座钟，钟摆每摆一下，就会小声嘀咕一句：慢一点，慢一点。",
                    "学徒小林第一次听见时吓了一跳，师傅却说：它不报时，它报的是人心里的时辰。",
                    "那天夜里，旧钟忽然敲了十三下。师傅披衣起身，说：走，有人正在错过重要的时刻。"
                ]
            ],
            [
                "第二章 十三点的客人",
                [
                    "客人是车站的调度员老赵，他和女儿约好在站台见面，却因为加班错过了最后一班车。",
                    "旧钟的指针慢慢倒转，站台的灯一盏盏重新亮起。老赵跑进站台时，女儿正提着行李站在月光里。",
                    "小林问师傅：时间真的能倒转吗？师傅说：不能，但提醒可以提前。"
                ]
            ],
            [
                "第三章 钟摆的花园",
                [
                    "春天，修理铺后院开满了花。旧钟的嘀咕变成了：看花，看花。来修表的人都忍不住在院里坐一会儿。",
                    "小林把这句话刻在钟座上。从那以后，青石镇的人走路都慢了一点，笑容却多了一点。",
                    "旧钟依然每天摆动，提醒每一个路过的人：重要的时刻，往往就藏在慢下来的那一分钟里。（虚构测试短篇完）"
                ]
            ]
        ]
    }
]

    trim(v) { return String(v == null ? "" : v).trim() }

    book(id) {
        const b = DemoOfflineNovel.books.find(
            (x) => x.id === this.trim(id))
        if (!b) throw "测试小说不存在，请从发现、分类或搜索页重新打开"
        return b
    }

    coverUrl(b, index) {
        const hue = [258, 205, 32][index % 3]
        const esc = (s) => String(s).replace(/&/g, "&amp;")
            .replace(/</g, "&lt;").replace(/>/g, "&gt;")
        const svg = "<svg xmlns='http://www.w3.org/2000/svg' "
            + "width='600' height='800'>"
            + "<rect width='100%' height='100%' fill='hsl("
            + hue + ",60%,74%)'/>"
            + "<text x='50%' y='46%' font-size='44' "
            + "font-family='sans-serif' font-weight='bold' "
            + "fill='#243044' text-anchor='middle'>"
            + esc(b.title) + "</text>"
            + "<text x='50%' y='56%' font-size='34' "
            + "font-family='sans-serif' fill='#243044' "
            + "text-anchor='middle'>" + esc(b.author) + "</text>"
            + "<text x='50%' y='92%' font-size='26' "
            + "font-family='sans-serif' fill='#43536b' "
            + "text-anchor='middle'>离线演示 · 虚构测试内容</text>"
            + "</svg>"
        return "data:image/svg+xml;charset=utf-8,"
            + encodeURIComponent(svg)
    }

    toComic(b) {
        const index = DemoOfflineNovel.books.indexOf(b)
        return new Comic({
            id: b.id,
            title: b.title,
            cover: this.coverUrl(b, index),
            subTitle: b.author,
            subtitle: b.author,
            description: b.intro,
            tags: b.kind.split(","),
        })
    }

    list(books, page) {
        const p = Math.max(1, page || 1)
        const size = 12
        const start = (p - 1) * size
        return {
            comics: books.slice(start, start + size)
                .map((b) => this.toComic(b)),
            maxPage: Math.max(1, Math.ceil(books.length / size)),
        }
    }

    explore = [
        {
            title: "离线演示小说（测试）",
            type: "singlePageWithMultiPart",
            load: async () => ({
                "测试精选": DemoOfflineNovel.books
                    .map((b) => this.toComic(b)),
                "治愈短篇": DemoOfflineNovel.books
                    .filter((b) => b.kind.includes("治愈"))
                    .map((b) => this.toComic(b)),
            }),
        },
    ]

    category = {
        title: "离线演示小说（测试）",
        enableRankingPage: true,
        parts: [
            {
                name: "题材",
                type: "fixed",
                categories: ["全部测试小说", "奇幻", "冒险", "治愈", "日常"],
                categoryParams: ["all", "奇幻", "冒险", "治愈", "日常"],
                itemType: "category",
            },
        ],
    }

    categoryComics = {
        load: async (category, param, options, page) => {
            const kind = this.trim(param) || category
            const books = (!kind || kind === "all"
                || kind === "全部测试小说")
                ? DemoOfflineNovel.books
                : DemoOfflineNovel.books.filter(
                    (b) => b.kind.includes(kind))
            return this.list(books, page)
        },
        optionList: [],
        ranking: {
            options: ["total-测试总榜"],
            load: async (option, page) =>
                this.list(DemoOfflineNovel.books, page),
        },
    }

    search = {
        load: async (keyword, options, page) => {
            const kw = this.trim(keyword)
            if (!kw) throw "请输入搜索关键词"
            const all = ["测试", "演示", "全部", "虚构"].includes(kw)
            const books = all ? DemoOfflineNovel.books
                : DemoOfflineNovel.books.filter((b) =>
                    b.title.includes(kw) || b.author.includes(kw)
                    || b.kind.includes(kw) || b.intro.includes(kw))
            return this.list(books, page)
        },
        optionList: [],
    }

    comic = {
        loadInfo: async (id) => {
            const b = this.book(id)
            const group = new Map()
            b.chapters.forEach((ch, i) => {
                group.set(b.id + "-ch" + (i + 1), ch[0])
            })
            const chapters = new Map()
            chapters.set("章节", group)
            return new ComicDetails({
                title: b.title,
                subTitle: b.author,
                subtitle: b.author,
                cover: this.coverUrl(b,
                    DemoOfflineNovel.books.indexOf(b)),
                description: b.intro,
                tags: {
                    "作者": [b.author],
                    "题材": b.kind.split(","),
                    "说明": ["虚构测试短篇", "全3章"],
                },
                chapters,
                subId: b.id,
            })
        },

        // 宿主小说正文入口：返回 {title, paragraphs}
        loadChapter: async (comicId, epId) => {
            const b = this.book(comicId)
            const m = /-ch(\d+)$/.exec(this.trim(epId))
            const n = m ? Number(m[1]) : 0
            if (!n || n < 1 || n > b.chapters.length) {
                throw "测试章节不存在，请从详情页重新打开"
            }
            const ch = b.chapters[n - 1]
            return { title: ch[0], paragraphs: ch[1].slice() }
        },

        onThumbnailLoad: async (url) => ({ url }),
        onImageLoad: async (url) => ({ url }),
        onClickTag: (namespace, tag) => {
            if (namespace === "作者") {
                return { action: "search", keyword: tag, param: null }
            }
            return { action: "category", keyword: tag, param: tag }
        },
    }
}
