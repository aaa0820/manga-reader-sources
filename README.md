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
2. 在源库列表里点「拷贝漫画」添加。
3. 回到首页/浏览页，源切换里选「拷贝漫画」即可。

注意：本源的 key 沿用官方源的 `copy_manga`。如果手机里已经装了官方源库的
拷贝漫画，添加本源会作为更新替换它，书架、阅读进度和源设置保留，不会丢；
两个版本不能同时装。

## 现有源

| 源 | 文件 | key | 版本 | 功能 |
|---|---|---|---|---|
| 拷贝漫画 | `copymanga.js` | `copy_manga` | 1.0.4 | 发现（推荐/最近更新/最新入库/完结/日周月排行）、热门/最近更新/排行、主题分类、搜索（含作者/汉化组选项）、详情、章节（分组+分页拉全）、阅读页图片（按质量设置改写、按 words 排序） |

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
node tests/harness.mjs --mock   # 离线：域名归一化、报错映射、章节分页、图片排序、选项映射
node tests/harness.mjs          # 真实接口：发现→搜索→排行→分类→详情→章节→图片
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
- 真实接口全链路通过：发现页 7 个分组（推荐 3 / 最近更新 12 / 最新入库 12 /
  完结 6 / 今日·本周·本月排行各 6）；搜索、排行、主题分类各有结果；
  首本详情拿到 72 章，第一章 52 张图片，首图与封面均可直接加载
  （HTTP 206，无需请求头）。
- 未测：真机（漫读 App 内）更新到 1.0.2 后阅读页图片数（用户
  VPN 出口下 region=0 章节请求与图床加载）；多分组章节的真机
  显示；长时间使用下的 210 限流表现。原默认域名
  `api.copy2000.online` 本机出口连接被掐（UND_ERR_SOCKET），
  该组合未测通，不代表手机不通。

## 维护

- 站点改版/换域名时：先改 `copymanga.js` 里对应接口或默认域名，
  `version` 递增，同步改 `index.json` 里的 `version`，跑一遍 harness
  两个模式再推送。用户在漫读里重新添加/更新源即可拿到新版。
- key 不要改：改了书架和设置就对不上了。
- 新增源时：一个源一个 `.js` 文件，在 `index.json` 数组里加一条
  （`name`/`fileName`/`key`/`version`/`description`）。
