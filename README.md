# PoseGuide · 人像摆姿库

PoseGuide 是一个面向摄影师和人像练习者的浏览器工具。拍摄前可以按人数、场景和服装找姿势，整理成一份拍摄清单。到了现场，可以全屏翻看参考图、叠加骨架，也可以用姿势教练比较自己的动作。

当前项目包含 **6,443 条姿势参考**，覆盖单人、双人和多人合影，支持桌面和手机浏览。下方截图均使用项目的 AI 生成练习样片。

![PoseGuide 桌面图墙。左侧是筛选条件，右侧是街拍人像参考。](docs/images/gallery-desktop.webp)

## 拍摄流程

| 使用场景 | 在 PoseGuide 里怎么做 |
| --- | --- |
| **拍前找参考** | 用中文关键词搜索，或组合人数、场景、服装、构图、光线等筛选条件。摄影大师按国别分组，也可按人像风格浏览。 |
| **现场讲动作** | 打开姿势详情，查看姿势口诀、机位和常见错误。可切换骨架、全屏放大，也可按图墙顺序翻页。 |
| **管理拍摄顺序** | 把参考图加入清单并重新排序。现场进入拍摄模式，标记「已拍」后继续下一张。 |
| **练习和复盘** | 从参考姿势打开教练，用摄像头或本地照片对比动作。合影参考支持 2–6 人站位和逐人提示。 |

![桌面姿势详情。画面与姿势说明并排展示，底部可切换图片、收藏及全屏。](docs/images/pose-detail.webp)

![手机上的拍摄流程。从筛选姿势到查看骨架，再到按清单拍摄和进行照片分析。](docs/images/mobile-workflow.webp)

## 本地运行

项目使用原生 HTML、CSS 和 JavaScript。仓库已有可直接读取的静态数据，浏览时启动静态服务器即可。

```bash
python3 -m http.server 5173
```

打开 [本地图墙](http://localhost:5173/)。摄像头模式需要浏览器授权，并在 `localhost` 或 HTTPS 页面上运行。照片分析和姿态推理在浏览器本地完成。首次运行识别时会按需加载 MediaPipe 运行时和模型，浏览过的图像和模型可以由 Service Worker 缓存。

| 页面 | 用途 |
| --- | --- |
| [图墙](index.html) | 检索、筛选、详情、收藏 |
| [拍摄清单](reader.html) | 调整顺序、开始拍摄、记录进度 |
| [姿势教练](coach.html) | 摄像头练习、照片分析、合影站位 |

收藏、拍摄清单和偏好保存在当前浏览器的 `localStorage` 中。姿势详情可通过 URL 分享。

## 部署到 GitHub Pages

1. 将 `.gitignore` 允许提交的站点文件推送到 GitHub。根目录的 `.nojekyll` 让 Pages 直接发布静态文件。
2. 在仓库的 **Settings → Pages** 选择 **Deploy from a branch**，将发布来源设为上传文件的分支和 `/(root)`。站点地址通常为 `https://<账号>.github.io/<仓库名>/`。
3. 发布后检查图墙、作品详情、图片、摄像头权限和 PWA。GitHub Pages 的发布站点上限为 **1 GB**，以实际部署目录的体积为准。

[配置 GitHub Pages 发布源](https://docs.github.com/en/pages/getting-started-with-github-pages/configuring-a-publishing-source-for-your-github-pages-site) · [GitHub Pages 容量限制](https://docs.github.com/en/pages/getting-started-with-github-pages/github-pages-limits)

### 图片来源与公开发布

- **姿势练习**使用项目生成的人像示例。样片保存在 `assets/img/`，姿势说明和关节点保存在 `data/poses/`。
- **摄影研究档案**包含带出处的馆藏作品及摄影集预览，用于学习和参考。准备公开版时，逐项确认第三方图像的公开展示和分发权限，并同步处理对应的图像引用与数据条目。图库条目的来源和作品集关联保存在 [摄影档案数据](data/master-photos.json)。
