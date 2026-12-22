# 审核测试源（全虚构）

供应用审核与功能演示的测试源，单独 `index.json`，**不进正式源库
index**。全部作品、作者、简介、正文均为虚构，名称含「测试/演示」，
不含任何真实作品与侵权内容，软件不内置这些源，由用户自行添加。

| 文件 | 名称 | key | 格式 | 内容 |
|---|---|---|---|---|
| `demo-comic.js` | 演示漫画（测试） | `demo_comic` | Venera JS 漫画源 | 8 部虚构漫画，每部 3 话、每话 6 页；封面/正文为 picsum.photos 占位图（随机照片，与作品无关） |
| `demo-novel.json` | 演示小说（测试） | `legado:https://example.com/?demo_novel_source=1`（宿主按 bookSourceUrl 派生） | Legado 书源 JSON | 3 部虚构短篇，每部 3 章；正文由 `@js` 规则本地生成，封面为 picsum 占位图 |
| `demo-offline.js` | 离线演示漫画（测试） | `demo_offline` | Venera JS 漫画源 | 同 8 部虚构漫画，封面/正文为内置 SVG data URI 占位图（每页不同色+话数/页码），断网全流程 |
| `demo-offline-novel.js` | 离线演示小说（测试） | `demo_offline_novel` | 漫读 JS 小说源（`type="novel"` + `comic.loadChapter`） | 3 部虚构短篇，每部 3 章，正文与 SVG 封面全内置，断网全流程 |

四个源均支持发现/分类/排行（小说为测试总榜）/搜索/详情/章节/阅读。
搜索「测试」返回全部作品，也可按标题、作者、题材搜。

## 导入方法

### 方式一：源库地址（推荐，推送到 GitHub 后可用）

在漫读「插件仓库」粘贴本目录 `index.json` 的地址，点「添加源库」，
再逐个安装条目。地址格式（与正式源库同仓、不同目录）：

```
https://raw.githubusercontent.com/aaa0820/manga-reader-sources/main/test-sources/index.json
```

或 jsDelivr 镜像：

```
https://cdn.jsdelivr.net/gh/aaa0820/manga-reader-sources@main/test-sources/index.json
```

源库条目的 `fileName` 按 index 地址同目录拼接，四个源文件与
`index.json` 须放在同一目录。

### 方式二：单个源文件 URL

在源管理「添加源」粘贴单个源文件 URL，例如：

```
https://raw.githubusercontent.com/aaa0820/manga-reader-sources/main/test-sources/demo-comic.js
https://raw.githubusercontent.com/aaa0820/manga-reader-sources/main/test-sources/demo-novel.json
https://raw.githubusercontent.com/aaa0820/manga-reader-sources/main/test-sources/demo-offline.js
https://raw.githubusercontent.com/aaa0820/manga-reader-sources/main/test-sources/demo-offline-novel.js
```

### 方式三：文件/粘贴导入

- `demo-novel.json`（Legado 书源）：复制文件全文，在源管理
  「添加源」输入框直接粘贴 JSON 文本即可添加（宿主识别
  `{` 开头的书源 JSON）。
- JS 源（`.js` 三个）：宿主添加入口只认文件 URL，不认粘贴的
  JS 代码；本地文件需先放到可直链访问的位置（GitHub raw /
  jsDelivr / 自有静态托管），再用方式二的 URL 添加。审核时
  如需离线预置，可把源文件随包分发后由审核方托管直链，
  或用方式一的源库地址一次装齐。

## 小说格式结论（重要）

- **Legado `@js` 纯生成可行，但不能断网**：宿主
  （`manga-reader/src/sources/legado.ts`）在跑
  `ruleSearch/ruleExplore/ruleBookInfo/ruleToc/ruleContent`
  之前，会先抓取 `searchUrl/exploreUrl/bookUrl/tocUrl/
  chapterUrl` 页面，抓不到（断网/非 2xx）直接报错，规则
  根本不执行。`@js` 列表规则可返回虚构对象数组、字段规则
  可返回虚构正文（`jsLib` 放虚构数据，`baseUrl/key/page`
  变量可用），但前提是占位页能抓到。
- 因此 `demo-novel.json` 的所有 URL 只指向
  `https://example.com/?demo_novel_...` 根路径占位页
  （实测 200；`example.com/book/1` 这类子路径是 404，
  不能用），书/章编号放 query 里由规则解析，页面内容
  不被读取。联网时发现/搜索/详情/目录/正文全通，
  断网不可用。
- **真离线小说用 JS 小说源**：宿主支持 Venera JS 源声明
  `type="novel"` 并实现 `comic.loadChapter` 返回段落
  （`venera.ts` chapterText），故离线小说做成
  `demo-offline-novel.js` 而非 `.json`，断网全流程可用。
  离线漫画同理为纯内置 JS 源 + SVG data URI 图片
  （宿主图片通道对 `data:` URL 直接放行）。

## 审核说明

- 全部标题、作者（标注「虚构」）、简介、章节名、正文均为
  本目录内虚构创作，无真实作品、无抓取站点、无侵权内容。
- 图片：`demo-comic.js`/`demo-novel.json` 用 picsum.photos
  占位照片服务（seed 固定）；离线源用程序生成的 SVG 色块
  占位图。图片与虚构作品内容无关，仅演示图片加载。
- 网络请求：JS 源不请求任何内容站点（`demo-comic` 仅图片
  走 picsum）；Legado 源只抓 example.com 占位页 + picsum
  封面。无登录、无付费、无成人内容。
- key 与正式源完全独立（`demo_comic` / `demo_offline` /
  `demo_offline_novel` / Legado 派生 key），可与正式源同装。

## 验证

```bash
node demo-harness.mjs           # 本地断言 + example.com 占位页实抓
node demo-harness.mjs --picsum  # 额外实抓 picsum 封面/正文图
```

harness 模拟宿主 API 加载四源，断言发现/分类/排行/搜索/
详情/章节/正文（漫画 8 部×3 话×6 页、小说 3 部×3 章正文
非空）；JS 源断言期间 Network 一律抛错，证明数据全本地。
