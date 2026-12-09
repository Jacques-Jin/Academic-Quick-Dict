# 快速搜索词典（quickdict）

读文献时随手查术语，并找到这个词在本地文献里的出处。电脑上跑一个本地服务，浏览器打开网页；平板可以装成 PWA，断网也能查词、看词条、翻生词本、用 OCR 取词。

## 快速开始

```
cd app
npm install
npm run build
npm start
```

然后打开 `http://127.0.0.1:8765`。

- 不想敲命令：双击根目录的 `启动词典.bat`。缺依赖会自动安装，源码比构建产物新才重新构建，完成后自动打开浏览器；`--no-browser` 只起服务不开页面，`--check` 只打印自检报告。修改这个文件时须保持 GBK 编码 + CRLF 换行。
- 需要 Node 24：数据库用的是内置 `node:sqlite`，低版本没有这个模块。开发与测试都在 v24.22.1 上。
- 端口默认 8765，可用环境变量 `PORT` 改。
- 平板安装：`npm run cert` 生成自签证书，再 `npm start -- --https --host 0.0.0.0`，完整步骤见 [docs/平板安装说明.md](docs/平板安装说明.md)。
- 这台机器 C 盘紧张时，npm 命令前先 `export npm_config_cache=/d/tmp/npmcache TMP=/d/tmp/temp TEMP=/d/tmp/temp`。

## 常用命令

| 命令 | 作用 |
|---|---|
| `npm run dev` | 前端热更新 + 服务端监听 |
| `npm run build` | 类型检查并构建前端到 `app/dist` |
| `npm start` | 启动本地服务（会托管 `dist`） |
| `npm test` | 跑全部测试 |
| `npm run cert` | 生成自签 CA 与服务器证书到 `userdata/tls/` |
| `npm run bench` | 搜索延迟基准 |
| `npm run build:ecdict` / `build:index` / `build:synthetic` | 生成 ECDICT 精简词库、合并索引、合成测试词库 |
| `npm run validate` | 校验词库包 |
| `npm run sync:ocr` | 同步 OCR 的 worker、wasm 与模型 |
| `npm run icons` / `fixtures:ocr` / `ocr:accuracy` | 生成 PWA 图标、生成 OCR 测试夹具、跑 OCR 准确率 |

## 目录

```
词典/
├─ 00-工程计划/   PRD、开发计划、各阶段记录、验收记录
├─ app/           src（前端）、server（本地服务）、scripts（词库与资产脚本）、tests
├─ packs/         词库包与合并索引
├─ userdata/      用户数据库、导出文件、证书
├─ cache/         出处扫描缓存
├─ feedback/      反馈记录
└─ docs/          平板安装说明
```

## 数据落盘位置

路径相对 `词典/`，与 [PRD 5.4](00-工程计划/PRD.md) 一致。

| 数据 | 位置 | 格式 |
|---|---|---|
| 词库包 | `packs/<packId>/` | `manifest.json` + `entries.json` |
| 词库启用与高亮状态 | `packs/state.json` | JSON |
| 合并索引 | `packs/index.json`、`packs/index/<键>.json` | JSON，按检索键首字符分片 |
| 用户数据（桌面） | `userdata/user.db` | SQLite |
| 用户数据（平板） | 浏览器 IndexedDB | 对象仓库 |
| 扫描缓存 | `cache/scan.db` | SQLite（FTS5 trigram） |
| 反馈 | `feedback/feedback.jsonl` | JSONL，一行一条 |
| 导出 | `userdata/export-YYYYMMDD.json` | JSON，带载荷 SHA-256 |
| 本地证书 | `userdata/tls/` | PEM |

出处扫描默认扫 `词典/../../02-文献`，可在设置页改扫描根目录与是否包含 `.md`。

## 测试

`npm test` 跑全量：48 个文件 / 471 项，全部通过。全量内含一次真实语料扫描、一次真实 `vite build` 与真实 tesseract OCR，整套要跑几分钟；只想验证改动时，直接指定文件更快，例如 `npx vitest run tests/p7-boot.test.tsx`。

## 第三方资源与原作者

### 随项目分发的数据与模型

| 资源 | 原作者 / 项目 | 许可 |
|---|---|---|
| ECDICT 词库数据 | skywind3000 / [ECDICT](https://github.com/skywind3000/ECDICT) | MIT |
| OCR 模型 `eng`、`chi_sim` | naptha / [tessdata](https://github.com/naptha/tessdata) | MIT |
| OCR 引擎核心 wasm 与 worker | naptha / [tesseract.js](https://github.com/naptha/tesseract.js)、[tesseract.js-core](https://github.com/naptha/tesseract.js-core) | Apache-2.0 |

- **ECDICT**：`packs/ecdict-50k/` 的 5 万条兜底词条由 `app/scripts/build-ecdict.ts` 从 `https://raw.githubusercontent.com/skywind3000/ECDICT/master/ecdict.csv` 生成（按词频取前 5 万条，不足用 bnc 补齐）；原始 CSV 缓存在 `app/.cache/ecdict.csv`。它只做点击兜底，不参与取词高亮。
- **OCR 模型**：`app/public/ocr/eng.traineddata` 与 `chi_sim.traineddata` 由 `app/scripts/sync-ocr-assets.ts` 从 `https://cdn.jsdelivr.net/npm/@tesseract.js-data/eng/4.0.0_best_int/eng.traineddata.gz` 和 `https://cdn.jsdelivr.net/npm/@tesseract.js-data/chi_sim/4.0.0_best_int/chi_sim.traineddata.gz` 下载后解压得到，对应 npm 包 `@tesseract.js-data/*`（发布者 Balearica）。落盘时不压缩：浏览器里的下载工具（如 IDM）会劫走 `.gz` 请求并给页面一个 204 空响应，取词会一直卡在识别中。
- **OCR 引擎**：`app/public/ocr/worker.min.js` 与 `app/public/ocr/core/` 下的 wasm 从已安装的 `tesseract.js`、`tesseract.js-core` 复制而来。

### 运行时依赖

| 包（版本） | 项目 | 许可 |
|---|---|---|
| react、react-dom 19.3.1 | [react/react](https://github.com/react/react) | MIT |
| react-router-dom 7.18.7 | [remix-run/react-router](https://github.com/remix-run/react-router) | MIT |
| express 5.3.0 | [expressjs/express](https://github.com/expressjs/express) | MIT |
| pdfjs-dist 6.5.438 | [mozilla/pdf.js](https://github.com/mozilla/pdf.js) | Apache-2.0 |
| tesseract.js 7.0.0 | [naptha/tesseract.js](https://github.com/naptha/tesseract.js) | Apache-2.0 |
| idb 8.0.4 | [jakearchibald/idb](https://github.com/jakearchibald/idb) | ISC |
| csv-parse 7.0.3 | [adaltas/node-csv](https://github.com/adaltas/node-csv) | MIT |

### 开发、构建与测试依赖

| 包（版本） | 项目 | 许可 |
|---|---|---|
| vite 8.4.1、@vitejs/plugin-react 6.3.1 | [vitejs/vite](https://github.com/vitejs/vite)、[vite-plugin-react](https://github.com/vitejs/vite-plugin-react) | MIT |
| vite-plugin-pwa 2.0.0（含 workbox 7.4.1） | [vite-pwa/vite-plugin-pwa](https://github.com/vite-pwa/vite-plugin-pwa)、[googlechrome/workbox](https://github.com/googlechrome/workbox) | MIT |
| vitest 5.1.2 | [vitest-dev/vitest](https://github.com/vitest-dev/vitest) | MIT |
| typescript 7.0.2 | [microsoft/TypeScript](https://github.com/microsoft/TypeScript) | Apache-2.0 |
| tsx 4.23.15 | [privatenumber/tsx](https://github.com/privatenumber/tsx) | MIT |
| concurrently 10.1.0 | [open-cli-tools/concurrently](https://github.com/open-cli-tools/concurrently) | MIT |
| jsdom 31.0.1 | [jsdom/jsdom](https://github.com/jsdom/jsdom) | MIT |
| @testing-library/react 16.3.3 | [testing-library/react-testing-library](https://github.com/testing-library/react-testing-library) | MIT |
| @testing-library/user-event 14.6.14 | [testing-library/user-event](https://github.com/testing-library/user-event) | MIT |
| @testing-library/jest-dom 8.0.0 | [testing-library/jest-dom](https://github.com/testing-library/jest-dom) | MIT |
| fake-indexeddb 6.2.9 | [dumbmatter/fakeIndexedDB](https://github.com/dumbmatter/fakeIndexedDB) | Apache-2.0 |
| @napi-rs/canvas 1.2.1 | [Brooooooklyn/canvas](https://github.com/Brooooooklyn/canvas) | MIT |
| pinyin-pro 3.29.5 | [zh-lx/pinyin-pro](https://github.com/zh-lx/pinyin-pro) | MIT |
| @types/* | [DefinitelyTyped](https://github.com/DefinitelyTyped/DefinitelyTyped) | MIT |

### 只做过调研、没有用进代码的项目

[SilverDict](https://github.com/Crissium/SilverDict)、[eSearch](https://github.com/xushengfeng/eSearch)、[Text-Grab](https://github.com/TheJoeFin/Text-Grab)、[STranslate](https://github.com/ZGGSONG/STranslate)、[Tauri](https://github.com/tauri-apps/tauri)、[jsondiffpatch](https://github.com/benjamine/jsondiffpatch)、[RapidOCR](https://github.com/RapidAI/RapidOCR) 只在 [技术调研报告](00-工程计划/2026-12-07-技术调研报告.md) 里评估过，项目里没有它们的代码或数据。

### 本项目自制

- **学术词库 `packs/neuro-en/`**：30 条，从本地神经工程文献整理，含示例句、学科、关联词与法文别名；参与取词高亮。
- **合并索引与分片**：`packs/index.json`、`packs/index/`，由 `app/scripts/build-index.ts` 生成。
- **PWA 图标**：`app/public/icons/` 由 `app/scripts/make-icons.ts` 生成。
- **OCR 测试夹具**：`app/tests/fixtures/ocr/` 的 20 张图由 `app/scripts/make-ocr-fixtures.ts` 从本地 10 篇文献按 200% 渲染裁出，只用于本机测试，不要外传。
- **字体**：界面用 Consolas（英文与数字）与微软雅黑（中文），都是系统字体，没有随项目分发。

## 已知限制

- 人工验收项还没做：A1 录屏逐帧、A2 真实浏览器计时、A7 真实浏览器动效、A14 人工核对命中词、A21 离线与网络请求检查、A22 平板取词、A23 目测与截图、系统缩放 100%/150% 回归、阅读器 canvas 与文本层对位、平板安装说明的真机全流程。逐项结论与执行方式见 [验收记录](00-工程计划/验收记录.md)。
- 标准档 OCR 模型（约 31 MB）没有下载，设置页该档保持置灰；放进 `app/public/ocr/standard/` 后自动可选。
- 出处结果默认只展示前 500 条，标题里写总数。
- 离线期间新增的生词本与 tag 只留在本机浏览器，不会自动同步回电脑；需要时用设置页导出再在电脑端导入。

## 署名提醒

本项目自身没有指定许可。对外分发时，请保留上面各第三方资源的许可与署名，尤其是 ECDICT 的 MIT 许可与 skywind3000 的署名，以及 OCR 模型与引擎的许可文本。
