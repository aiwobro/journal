# 山外手记

一个以摄影和长文为主的个人网站。旅途中用手机记下草稿，回到电脑继续写；把照片、音乐和影像放进手记，再从地图或时间轴重温一段经历。

[在线预览](https://preview.keqiao.wang/v6-5/) · [山外足迹](https://preview.keqiao.wang/v6-5/?map=1) · [山外时光](https://preview.keqiao.wang/v6-5/?timeline=1) · [历版设计](https://preview.keqiao.wang/) · [开发文档](app/README.md)

<p align="center">
  <img src="samples/lake.jpg" width="32%" alt="湖畔风景示例照片" />
  <img src="samples/road.jpg" width="32%" alt="旅途中的公路示例照片" />
  <img src="samples/peak.jpg" width="32%" alt="山峰示例照片" />
</p>

> **主分支：V7.3.3 第一批 · 开发分支：V7.5.1 · 私人运行：V7.3.2 · 公开静态演示：V6.5。** 预览使用示例作品和虚构行程，不连接真实后台。演示中的密码与互动仅用于体验界面。

## 从一篇手记出发

| 入口 | 能做什么 |
| --- | --- |
| [手记](https://preview.keqiao.wang/v6-5/?post=1) | 记录旅行、生活与技术实践。支持结构化正文、Markdown 导入、照片画廊、表格、代码、配乐和视频。 |
| [摄影相册](https://preview.keqiao.wang/v6-5/?albums=1) | 编排横竖幅照片，添加图注、地点与拍摄时间，滑动查看大图。 |
| [山外听音](https://preview.keqiao.wang/v6-5/?music=1) · [山外影记](https://preview.keqiao.wang/v6-5/?videos=1) | 公开音乐可跨页续播，播放视频时自动暂停音乐。后台支持视频分片上传与断点续传。 |
| [山外足迹](https://preview.keqiao.wang/v6-5/?map=1) | 按地点与旅程回看多次到访，自行选择展示位置的精度。地图采用本地地理数据，不自动定位。 |
| [山外时光](https://preview.keqiao.wang/v6-5/?timeline=1) | 按年整理生活事件，关联作品与旅程。可以记下准确日期，只向读者展示年份。 |
| [留言板](https://preview.keqiao.wang/v6-5/?guestbook=1) | 访客免注册留言，审核后公开。文章可独立开启评论和点赞。 |

阅读界面跟随系统明暗主题。站内切换时保留当前正文，等下一页准备好再切换。后台区分管理员与作者，提供自动保存、历史版本和跨设备编辑冲突提示。

## 隐私与发布

- 手记、相册、音乐、视频、地点、旅程和时光事件分别设置**公开、仅链接、密码阅读、私密**。关联作品不会自动获得原作的阅读权限。
- 正式应用在服务端检查发布状态、阅读授权与媒体归属。图片和缩略图也要通过鉴权；撤稿能阻止后续访问，不能收回已下载的内容。
- **公开但未列出的时光仍可直接访问。** 展示精确坐标、关联日期与足迹需要额外确认。
- 图片保存处理后的 WebP 展示图，不保留上传原片；视频原片和音频元数据私有保存。Git 不代替数据库与媒体备份。

## 本地开发

正式应用在 [`app/`](app/)，使用 **Next.js App Router、React、Payload CMS、Lexical、TypeScript 和 SQLite**。图片由 Sharp 处理，音视频处理依赖 Python 3、FFmpeg 和 ffprobe。视频处理还需要 Linux 文件系统特性及 systemd 用户管理器。

### 安装与单元测试

在仓库根目录开始，使用 **Node.js 24.22.3 以上的 24.x 版本**。以下命令适用于全新检出目录：

```bash
cd app
npm ci --ignore-scripts
npm test
```

### 启动本地应用

在 `app/` 下按[本地运行说明](app/README.md#本地运行)设置长期保管的 `PAYLOAD_SECRET` 和独立的 `SITE_DATA_DIR`。另设 `export SITE_ADMIN_ORIGIN=http://127.0.0.1:3000`，与浏览器实际使用的源完全一致（含端口，不带尾斜杠），否则后台登录会被拒绝。仅首次创建空开发库时，安全注入 `ADMIN_NAME`、`ADMIN_EMAIL`、`ADMIN_PASSWORD`，然后执行：

```bash
# 仅新空库执行一次；已有数据库跳过初始化
npm run init:local
unset ADMIN_NAME ADMIN_EMAIL ADMIN_PASSWORD
```

```bash
npm run build
npm start
```

打开 [本地首页](http://127.0.0.1:3000/) 或 [写作后台](http://127.0.0.1:3000/admin)。不要在运行中的应用目录原地构建，也不要用初始化脚本升级旧库。

## 项目结构

| 路径 | 用途 |
| --- | --- |
| [`app/src/`](app/src/) | 前台页面、后台集合、阅读授权与媒体处理接口 |
| [`app/tests/`](app/tests/) | 单元测试、隔离回归、浏览器与性能测试 |
| [`app/migrations/`](app/migrations/) | 按版本管理的 SQLite 迁移脚本 |
| [`app/scripts/`](app/scripts/) | 空库初始化、音视频处理、地理数据与演示生成 |
| [`design/`](design/) | 静态预览门户与独立发布目录生成工具 |
| [`samples/`](samples/) | 设计与测试使用的示例图片，见[素材来源](samples/credits.json) |

## 开发进度

- **V6.1–V6.3**：摄影相册、跨页音乐播放器、视频上传与播放。
- **V6.4–V6.5**：旅行地图与个人时间轴，已合入主分支，仍待最终体验验收。
- **V7.1**：已优化首页图片加载。9 张样图的本地 Chromium 测试中，首页传输量从约 3.09 MB 降至 1.03 MB。大封面保留清晰图，普通卡片与轮播小图使用受控缩略图。

- **V7.1 后续至 V7.3.2**：优化地图和时间轴查询，完成隔离备份恢复演练、后台认证与历史恢复加固。动态站点已私人上线，不对公众开放。
- **V7.3.3 第一批**：批量传图前检查可用张数，冲突另存保留有效配乐。开发分支更新不代表已部署。
- **V7.5.1**：[持续备份和发布回退演练](app/CONTINUITY.md)、低磁盘空间上传保护。未启用生产定时备份或自动发布。

后续重点是正式备份接入、媒体隐私与手机防丢稿、iPhone Safari 真机体验。公开前还需核对真实地图的展示要求。
