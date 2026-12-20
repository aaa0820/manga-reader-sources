# 漫读源库（manga-reader-sources）

「漫读」自维护的漫画源仓库。软件本身不内置任何源，用户自己把源库地址
添加到漫读里，再从源库挑选源安装。

## 源库地址

在漫读里添加这个地址：

```
https://cdn.jsdelivr.net/gh/aaa0820/manga-reader-sources@main/index.json
```

备选（GitHub raw，国内可能较慢）：

```
https://raw.githubusercontent.com/aaa0820/manga-reader-sources/main/index.json
```

## 如何添加（漫读 App 内）

1. 打开漫读 → 源管理 → 添加源库，粘贴上面的 `index.json` 地址。
2. 在源库列表里点要装的源添加（如「拷贝漫画」「绅士漫画」「禁漫天堂」「栗子漫画」）。
3. 回到首页/浏览页，源切换里选该源即可。

注意：本源库各源的 key 沿用官方/上游源的 key（拷贝 `copy_manga`、
绅士 `wnacg`、禁漫 `jm`、栗子 `lizimh`）。如果手机里已经装了官方/上游源库的同名源，添加本源会
作为更新替换它，书架、阅读进度和源设置保留，不会丢；两个版本
不能同时装。

## 现有源

| 源 | 文件 | key | 版本 | 功能 |
|---|---|---|---|---|
| 拷贝漫画 | `copymanga.js` | `copy_manga` | 1.0.5 | 发现（最近更新/最新入库/完结/日周月排行）、热门/最近更新/排行、主题分类、搜索（含作者/汉化组选项）、详情、章节（分组+分页拉全）、阅读页图片（按质量设置改写、按 words 排序） |
| 绅士漫画 | `wnacg.js` | `wnacg` | 1.0.0 | 发现（热门/最近更新/同人誌/單行本/雜誌短篇/Cosplay寫真）、热门/最近更新、分类（同人誌/單行本/雜誌短篇/3D/AI圖集等）、排行（今日/本周/本月/今年）、搜索（5 种排序）、详情（单话/合集章节）、阅读页图片、镜像自动切换、标题屏蔽关键词 |
| 禁漫天堂 | `jm.js` | `jm` | 1.0.0 | 发现（热门/最近更新/promote 分区，无推荐）、热门/最近更新/每週必看、分类（成人A漫 + 主题/角色/特殊标签搜索）、排行（总/月/周/日）、搜索（7 种排序）、详情（多章节）、阅读页图片、域名自动切换、类别屏蔽、图片解扰声明（见下） |
| 栗子漫画 | `lizimh.js` | `lizimh` | 1.0.0 | 发现（热门排行/最近更新/热播日漫/精选国漫/精选韩漫，无推荐分区）、地区/题材分类、排行（全部/国漫/日漫/韩漫）、搜索、详情（多章节）、阅读（旧章游客序号探测、新章需官方凭证）、API 入口自动恢复、图片线路后台刷新 |

源设置：

- **API 域名**（下拉选择，默认 `api.copy5000.com` 大陆专线）：国际服
  `api.mangacopy.com`、大陆专线 `mapi.copy20.com` / `mapi.copy2000.site` /
  `api.2026copy.com` / `api.copy3000.com` / `api.copy4000.com` /
  `api.copy5000.com`、热辣漫画 `mapi.hotmangasd.com` / `api.manga2025.com` /
  `mapi.hotmangasf.com` / `mapi.hotmangasg.com` / `mapi.elfgjfghkk.club` /
  `mapi.fgjfghkk.club` / `mapi.fgjfghkkcenter.club`，以及原默认 `api.copy2000.online`（海外）。
  详情页加载不出来时先在这里换一条线路试。
- **CDN 线路**（海外/大陆）：v1.0.4 起已知域名按 Mihon 拷贝扩展
  固定海外线路 Region=0（大陆专线域名也一样），这个设置只对
  自定义域名生效，一般不用改。
- 图片质量（800/1200/1500）、搜索方式（基础/网页端 API）、清除设备信息。

当前域名连接失败/限流（210）/403/5xx/空数据时，源会自动换域名重试：
选定域名 → 国际服 → 热辣线路2 → 大陆域名（均 Region=0），
region=1 只作最后兜底；详情请求多域名错峰竞速（2.5 秒错峰、
单请求 12 秒、总上限 20 秒），先拿到有效数据者胜，成功后记住
该域名。旧版默认域名 `api.copy2000.online`
的已存设置更新后自动迁移到新默认，不用手动切；想用回原默认在下拉里
显式选它即可。

未实现：账号登录、收藏同步、评论（漫读宿主暂未使用这些接口）。

### 绅士漫画源设置

- **镜像站点**（下拉选择，默认 `www.wnacghub.shop`）：另有
  `www.wnadult.shop` / `www.westnote.shop` / `www.wnacgfan.shop` /
  `www.wn01.cfd` / `www.wnacg.com`（与 Mihon 绅士漫画同款）。
  当前镜像连接失败/超时/403/429/5xx/返回拦截页时自动换镜像
  重试（错峰竞速：首选立即发、2.5 秒没回来发下一个、单镜像
  12 秒超时、总上限 25 秒），成功镜像记住后续直接用，不用
  手动切。旧官方源填过的自定义域名（`domain0`）也会被认。
- **标题屏蔽关键词**（输入框）：英文逗号或换行分隔、忽略大小写，
  始终作用于热门和最近更新（对齐 Mihon）；整页被屏蔽时自动
  向后扫描找未被屏蔽的内容。
- **在搜索结果中使用标题屏蔽**（开关，默认开）：开启后搜索与
  分类结果也应用屏蔽词。
- **黑名单过滤最大扫描页数**（默认 5）：每次加载最多检查多少个
  网站页面，只在启用屏蔽时生效。
- 游客限制：部分分类（如韩漫）与个别本子游客访问返回 404、
  站点要求登录；本源不实现登录，分类列表按游客可见范围
  （不含韩漫），遇到需登录内容给中文说明。
- 桌面 Chrome UA（移动 UA 返回移动版页面、选择器匹配不到）；
  封面/正文图带 Referer 与桌面 UA 防盗链头。
- 未实现：账号登录、收藏同步、评论（漫读宿主暂未使用）。

### 禁漫天堂源设置

- **API 域名（分流）**（下拉选择，默认 `www.cdnhjk.net`）：另有
  `www.cdnutc.cc` / `www.cdngwc.net` / `www.cdngwc.club`
  （Mihon 禁漫扩展 fallback）与 `www.cdntwice.org` /
  `www.cdnsha.org` / `www.cdnaspa.cc` / `www.cdnntr.cc`
  （Venera 官方 fallback，2026-12-20 实测已失效、仅作兜底
  候选）。旧官方源存值（线路序号 `"1"`~`"4"`）仍被认。
  当前域名连接失败/超时/403/429/5xx/404/解密失败时自动换
  域名重试（错峰竞速：首选立即发、2.5 秒没回来发下一个、
  单域名 12 秒超时、总上限 25 秒），成功域名记住后续直接
  用，不用手动切。启动后还会后台拉官方远端加密域名列表
  （`newsvr-2025.txt`，6 小时缓存）更新候选。
- **图片分流**（1~4，默认 1）：经 `/setting` 换图床域名，
  结果缓存；刷新失败用默认图床 `cdn-msp.jmapinodeudzn.net`。
- **屏蔽词列表（按类别）**（输入框）：对齐 Mihon，空格分隔、
  `//` 后为注释、忽略大小写，按类别标题全等匹配整本剔除
  （如填 `韓漫 cos`）；标题与标签不在过滤范围。
- **启动时刷新域名列表**（开关，默认开）与手动「刷新」按钮。
- 游客可看发现/分类/排行/搜索/详情/章节；收藏/点赞/发评论/
  签到需登录，本源不实现登录，接口回需登录时给中文说明。
- **图片解扰**：正文图有条带乱序，源已在 `onImageLoad` 按
  Venera 格式声明 `modifyImage` 解扰脚本（并带
  `descrambleNum` 条带数）。漫读宿主目前忽略 `modifyImage`
  只取请求头，宿主补齐图片改写前，乱序章节（章节 id
  ≥ 220980，绝大多数新章节）正文图仍是乱序的；封面与
  GIF、旧章节不受影响。
- 未实现：账号登录、收藏同步、评论、签到（漫读宿主暂未
  使用这些接口）。

### 栗子漫画源设置

- **API 入口**（下拉选择，默认自动）：内置入口
  `https://mh.lizimh.net`（官方 TXT 当前下发值，2026-12-20
  实测可用；官网 `sh.lizimh.com` 只有 App 下载、不是 API）。
  当前入口连接失败/超时/403/429/5xx 时多入口错峰竞速
  （2.5 秒错峰、单入口 12 秒、总上限 25 秒），全失败后走
  官方 TXT 域名恢复（`adnet.lizimh.com` / `adnet.lizi.lat`，
  DoH 查询 + AES-ECB 解密，宿主不支持故源内纯 JS 解），
  新入口校验 `configv2` 通过才采用并记住，不用手动切。
- **图片线路**（自动/线路1~4，默认自动）：按 `configv2`
  下发的 img_generator 规则选图床——普通图走
  `media.imgo.buzz`，`$jp$` 新版图走 `t2.yuhao.asia`
  （线路2 时走 CF 线 `pic.lizimh.net`）；配置后台刷新
  （6 小时缓存）更新图床与题材/地区清单，首请求用内置值。
  普通图床挂了阅读探测自动换备用线
  `fmimg.lizimh.net/jp` 重探。封面/正文图带 iPhone UA 与
  Referer 防盗链头。旧上游源的 `imageLine`/`maxPages`/
  `authToken` 存值同名兼容。
- **单章最大页数**（150/300/600，默认 300）：游客探测
  旧格式章节的页数上限，超限中文报错不返回半章。
- **官方登录凭证（选填）**：新版章节（`$jp$` 哈希文件名）
  游客拿不到整章图片清单（官方 `chapter/v3` 返回 401，
  实测），填本人官方 App 的 authorization 值后走官方
  清单阅读；凭证只发给栗子 API 入口，仍受账号阅读权限
  （VIP/付费）限制。未填时读新章给中文说明，旧章节游客
  照常可读。账号登录流程/收藏/评论未实现。
- 发现页不设推荐分区；地区分类不含「精选推荐」；状态
  筛选接口实测不生效（`isend` 参数被忽略、字段恒为 1），
  不做假入口，详情状态按最后更新时间推断。

## 实现说明

- 接口参考 Venera 官方源库 `venera-configs` 的 `copy_manga.js` v1.4.3
  （核对域名、请求头签名、接口路径），代码为重新实现，未整段照抄。
- `init()` 不发网络请求、不改写 `settings.base_url`；域名设置为空或被旧版
  写坏成 `"null"` 时回退默认域名，不会再拼出 `https://null/`。
- 详情与章节分组顺序请求，避免并行触发站点 210 限流；210 的等待重试由
  漫读宿主层处理。限流/地区封锁/需登录/已下架统一抛中文报错，不静默空白。
- v1.0.1（2026-12-20）：真机反馈点进详情页长时间转圈。详情结果内存
  缓存 5 分钟，重复打开/重试同一本不再重复打接口；详情加载设 60 秒
  截止，超时抛中文报错（提示等一两分钟/换节点）而不是无限转圈，截止
  后源停发后续章节请求，已在途请求若最终成功仍进缓存。API 域名改为
  Mihon 式下拉多线路（默认大陆专线 `api.copy5000.com`，旧默认已存
  设置自动迁移），线路按域名自动配对，域名失败自动切换（最多 3 个）；
  大陆线路的 request_id 请求加 4 秒超时，不再拖住详情页。更新方式：
  在漫读源库里重新添加/更新「拷贝漫画」到 1.0.1（key 不变，书架/
  进度/设置保留），更新后直接点详情试，不用改设置；还加载不出来再
  到源设置里手动换 API 域名。
- v1.0.2（2026-12-20）：热门/最近更新与 Mihon 对齐。分类页新增
  「热门」（`/api/v3/comics?ordering=-popular` 全站热度排序）与
  「最近更新」（`ordering=-datetime_updated` 全站更新时间排序），
  分页 30。发现页 homeIndex 的 hotComics 实测是最近更新前 12、
  newComics 是最新入库前 12，与 Mihon 热门不是一回事，分组改名
  「最近更新」「最新入库」。Mihon 的镜像站点/WebView 链接只影响
  网页打开与登录，本源不走网页、不登录，故不加该设置。
  同版修复阅读页只返回 1 张 support_app 占位图：实测 chapter2 在
  region=1 且 request_id 为空时只给占位图（request_id 获取失败
  被缓存为空时中招，列表/详情不受影响），region=0 不带
  request_id 或 region=1 带真实 request_id 都给真图。阅读页改为
  固定 region=0 请求、不依赖 request_id，识别到占位/空图片自动
  换域名重试（正常单页章节不误杀），全失败再强制刷新
  request_id 走原线路兜底；仍拿不到真图抛中文报错，不再把占位
  图当正文。更新后直接点一章阅读验图片数即可，不用改设置。
- 拷贝图床不需要防盗链请求头，封面和正文图直接加载（已实测）。

- v1.0.3（2026-12-20）：真机详情页报「返回了空数据（站点提示：
  请求成功）」——VPN 出口下大陆线路（region=1）详情接口静默回空，
  旧版把空数据当业务错误直接抛、不自愈。现空数据/校验失败自动
  重试：同域名先切 region=0（成功后记住，后续章节直接用），再
  换下一个域名；单请求加超时竞速（默认 15 秒、详情 10 秒），
  域名挂住及时换，不等宿主 5 次×30 秒重试；详情/章节不再先取
  marketing 的 request_id（空值实测正常，省最长 4 秒等待）；
  旧默认裸域名存值在设置下拉补同值选项（显示已迁移的 copy5000），
  select 的 value 与 option 对齐。更新后不用手动切域名，详情
  空数据会自动换线路。

- v1.0.4（2026-12-20）：真机 1.0.3 自愈仍失败（copy4000 超时，
  3 个名额耗在大陆线路）。核对 Mihon 拷贝扩展
  （LittleSurvival/copymanga-copy20 主线）源码发现请求差异：
  Mihon 在大陆专线域名上也固定 Region=0，详情
  `/api/v3/comic2/<id>` 不带任何 query（无 in_mainland/
  request_id/platform），headers 为网页式（Firefox UA、Origin
  https://2025copy.com、Version 日期版、Webp、platform=1、
  sec-fetch-*），无 device/签名/authorization；热辣域名
  Origin/Version/Webp 不同且不带 Region；章节列表带
  `_update=true`，chapter2 不带 query。旧版 region=1 +
  in_mainland=true + 空 request_id + App 签名头在 VPN 出口被
  静默回空，同手机 Mihon 正常。现 headers/URL 全面对齐 Mihon，
  自愈候选与详情竞速见上。更新后不用改设置，直接点详情验；
  顺便试源设置下拉（1.0.3 已对齐存值，仍点不动属宿主
  WebView 原生 select 问题，需宿主改自定义下拉）。

## 测试

`tests/harness.mjs` 模拟漫读宿主注入的全局 API（Network/Convert/Comic 等）：

```bash
node tests/harness.mjs --mock   # 拷贝离线：域名归一化、报错映射、章节分页、图片排序、选项映射
node tests/harness.mjs          # 拷贝真实接口：发现→搜索→排行→分类→详情→章节→图片
node tests/wnacg-harness.mjs --mock  # 绅士离线：镜像自动切换、标题屏蔽扫描、单话/合集、报错映射
node tests/wnacg-harness.mjs         # 绅士真实站点：发现→热门→最近更新→分类→排行→搜索→详情→章节→图片
node tests/jm-harness.mjs --mock     # 禁漫离线：纯 JS AES 解密、域名自动切换、类别屏蔽、解扰脚本条带顺序
node tests/jm-harness.mjs            # 禁漫真实接口：发现→热门→最近更新→分类→排行→每週必看→搜索→详情→章节→图片
node tests/lizimh-harness.mjs --mock # 栗子离线：签名、API 入口竞速/TXT 恢复、配置刷新、游客探测、官方清单、报错映射
node tests/lizimh-harness.mjs        # 栗子真实接口：发现→分类→排行→搜索→详情→章节探测→首图、新章游客报错
```

2026-12-20 实测（本机网络，海外线路）：

- mock 30 项全部通过（域名选择/旧默认迁移/线路配对/自动切换/缓存/超时/热门最近更新入口/占位图识别换域名/全占位报错/单页不误杀）。
- 占位图排查（2026-12-20，同一本书首章逐组合实测）：
  copy5000+region1+空 request_id、国际服+region1、copy20+region1
  均只返回 1 张 support_app 占位图；copy5000+region0、
  国际服+region0、copy5000+region1+真实 request_id 均返回
  52 张真图；in_mainland 参数改 true/false/不带不影响结果。
  修复后默认域名真实全链路复测：详情 72 章、第一章 52 图、
  首图 HTTP 206 可直接加载。
- 域名实测（本机出口，homeIndex 各 1 次）：大陆专线配大陆线路
  （region=1）时 copy5000/copy4000/copy3000/2026copy/copy20 均
  HTTP 200 且约 1 秒返回，copy5000 配海外线路则超时；
  `api.copy2000.online` 配海外线路 200、配大陆线路被掐连接；
  国际服与热辣线路2 两种线路均可；热辣线路1/3/4 本机被掐连接、
  线路5/6 返回非 JSON（本机测不通不等于手机不通，选项保留）。
  默认域名 copy5000 真实全链路复测通过（发现/搜索/排行/分类/
  详情 72 章/第一章 52 图，约 11 秒含节流间隔）。
- 真实接口全链路通过：发现页 6 个分组（最近更新 12 / 最新入库 12 /
  完结 6 / 今日·本周·本月排行各 6）；搜索、排行、主题分类各有结果；
  首本详情拿到 72 章，第一章 52 张图片，首图与封面均可直接加载
  （HTTP 206，无需请求头）。
- 未测：真机（漫读 App 内）更新到 1.0.2 后阅读页图片数（用户
  VPN 出口下 region=0 章节请求与图床加载）；多分组章节的真机
  显示；长时间使用下的 210 限流表现。原默认域名
  `api.copy2000.online` 本机出口连接被掐（UND_ERR_SOCKET），
  该组合未测通，不代表手机不通。

绅士漫画 v1.0.0（2026-12-20）：

- 接口参考 Mihon 绅士漫画扩展（keiyoushi/extensions-source
  `WNACG.kt`/`Filters.kt`/`Preferences.kt`：热门=本周收藏排行
  `/albums-favorite_ranking-page-N-type-week.html`、最近更新=
  `/albums-index-page-N.html`、搜索 `/search/index.php`、详情/
  章节选择器、阅读页图片正则、桌面 UA、标题屏蔽行为）与
  Venera 官方源 `wnacg.js` v1.0.6（key `wnacg`、分类 id），
  代码重新实现。
- mock 17 项全部通过（镜像 403+超时自动切换并记住、屏蔽词
  整页过滤扫描、搜索屏蔽开关、单话/合集详情与阅读、404
  中文报错、全部镜像失败报错、防盗链头）。
- 真实站点全链路通过（本机网络，默认镜像 wnacghub.shop）：
  6 个镜像首页均 HTTP 200；发现页 6 分区（热门 12 / 最近更新 6 /
  同人誌 12 / 單行本 12 / 雜誌短篇 12 / Cosplay寫真 12）；
  热门/最近更新/分类/排行各 20 本，搜索「合集」24 本；
  单话详情 54 张图、合集样本 7 话首章 49 张图，首图与封面
  带防盗链头 HTTP 206（不带头本机也能加载）。
- 未测：真机（漫读 App 内）安装与用户 VPN 出口下各镜像
  可用性、图床加载；需登录分类/本子的真机报错文案；标题
  屏蔽词真机输入（输入框单行，逗号分隔可用）。

禁漫天堂 v1.0.0（2026-12-20）：

- 接口参考 Venera 官方源 `jm.js` v1.4.0（App API、token 头、
  AES-ECB 响应解密、promote/categories/filter/search/album/
  chapter、scramble 条带算法）与 Mihon 禁漫扩展
  jinmantiantang（fallback 域名、热门 o=mv、类别屏蔽词、
  GIF 不解扰），代码重新实现。漫读宿主 `Convert.decryptAesEcb`
  不支持，源内纯 JS 实现 AES-ECB 解密（AES-256，key 为
  md5(secret) 的 hex 字符串）。
- mock 29 项全部通过（纯 JS AES 解密、域名 403 自动切换并
  记住、远端域名/图床后台刷新、旧设置序号映射、发现页过滤
  推荐分区、类别屏蔽、详情缓存、scrambleNum 边界、
  modifyImage 条带逆序含余数、401 中文报错、全部域名失败
  报错）。
- 真实接口全链路通过（本机网络，默认域名 cdnhjk.net）：
  发现页 7 分区（热门/最近更新/連載更新/禁漫去碼&全彩化/
  禁漫漢化組/韓漫更新/其他更新，各 12）；热门/最近更新/
  分类/周排行各 80 本，每週必看 20 本，搜索「禁漫漢化組」
  80 本；详情 16 章、首章 65 张图、次章 54 张图；首图
  webp 960x2249、封面 jpeg 398x531 均可加载。远端域名
  列表实测为 cdnutc.club/cdnutc.cc/cdngwc.net/cdngwc.club/
  cdnbtd.me。域名实测：cdnhjk/cdnutc.cc 可用，Venera 官方
  fallback 四域名已 404/拦截页（故 404 不再当内容不存在
  直接放弃，全部域名 404 才报不存在）。
- 解扰数值验证：首章第 6/11/21 页按 modifyImage 公式
  （条带逆序、余数并入最后一条）用 PIL 重排，接缝行差
  从乱序的 1.44/0.51/2.84 降到与图内行差同量级的
  1.18/0.58/0.00，条带顺序正确。
- 未测：真机（漫读 App 内）安装与用户 VPN 出口下各域名
  可用性；宿主未实现 modifyImage 前正文图乱序（已知宿主
  缺口，见上）；需登录内容的真机报错文案。


栗子漫画 v1.0.0（2026-12-20）：

- 接口参考公开 Venera 栗子漫画源（原作者 Walter498，
  handahao666-boop/venera_comic_source 收录的 `lizimh.js`
  v1.2.4：App API 签名路径 `lzsign/t`、configv2/home/data/
  rank/list/category/list/search/full/v2/detail/chapter/v3
  端点、官方 TXT 域名恢复、图片 generator 线路规则），
  代码重新实现，未含上游评论聚合功能。官网
  `sh.lizimh.com` 只有 App 下载；Mihon 无栗子扩展。
  key 沿用上游 `lizimh`，章节 key 同为序號，
  `imageLine`/`maxPages`/`authToken` 设置同名兼容。
- mock 25 项全部通过（发现分区无推荐、签名参数、分类/
  排行/搜索、详情序號排序、游客探测整章与起始页偏移、
  新版章节游客中文报错、官方清单 $jp$ 图床与凭证只发
  API 入口、坏入口自动切换、TXT 恢复新入口、业务拒绝
  不刷入口、图床 fallback、配置刷新去推荐分类）。
  拷贝/绅士/禁漫 mock 回归仍全过。
- 真实接口全链路通过（本机网络，默认入口
  mh.lizimh.net）：发现 5 分区（热门排行/最近更新/热播
  日漫/精选国漫/精选韩漫，各 12）；最近更新/题材/地区
  各 15 本，排行 96 本，搜索「斗破苍穹」100 本；详情
  样本 85 章，首章游客探测 129 页，封面/首图/末图
  HTTP 206。末章为新版哈希文件名，游客按预期中文报错
  需官方凭证（chapter/v3 游客 401 实测）。图片线路实测：
  普通图 media.imgo.buzz、$jp$ 图 t2.yuhao.asia 与备用
  fmimg.lizimh.net/jp 可用；config 下发的 t1.imge.store
  本机 403（generator 规则实际不走它），旧线路
  cdn/i.lzimg.xyz、cf-1.imgio.club 本机连接被掐。
  官方 TXT 实测：adnet.lizimh.com 解出 mh.lizimh.net，
  adnet.lizi.lat 为 http 入口（按校验规则拒绝）。
- 未测：真机（漫读 App 内）安装与用户 VPN 出口下 API/
  图床可用性；填官方凭证后的新版章节真机阅读（无测试
  账号）；个别作品目录为空（nums=0）时详情显示与报错。

## 维护

- 站点改版/换域名时：先改 `copymanga.js` 里对应接口或默认域名，
  `version` 递增，同步改 `index.json` 里的 `version`，跑一遍 harness
  两个模式再推送。用户在漫读里重新添加/更新源即可拿到新版。
- key 不要改：改了书架和设置就对不上了。
- 新增源时：一个源一个 `.js` 文件，在 `index.json` 数组里加一条
  （`name`/`fileName`/`key`/`version`/`description`）。
