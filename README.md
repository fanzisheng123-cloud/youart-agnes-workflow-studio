# YouArt Agnes Workflow Studio

一个按 YouArt 工作流编辑器思路重做的本地 AI 创作平台：黑底画布、节点工作流、底部指令栏、右侧 Agnes 运行面板，并接入文本、图像、视频 API。

## 已完成

- YouArt 风格的深色工作流 UI：左侧 Brief/模板/素材，中间可拖拽节点画布，底部 composer，右侧运行面板。
- 工作流逻辑：Brief -> Prompt -> Image -> Video -> Share。
- Agnes 文本接口：`agnes-2.0-flash`，用于 Prompt 优化和视觉策划。
- Agnes 图像接口：`agnes-image-2.1-flash` 文生图，`agnes-image-2.0-flash` 图生图/多图合成。
- Agnes 视频接口：`agnes-video-v2.0`，创建异步任务并轮询 `/videos/{task_id}`。
- 模型加载：切换文本、图片、视频时会请求 `/models`，失败时使用文档中的 Agnes 模型兜底。
- QA 自检：文本、图片、视频生成都会同步更新 QA 状态。
- 画布操作：普通上下滚轮交给页面滚动；按住 Ctrl/Command/Alt 加滚轮缩放；Shift/横向滚轮或空白拖拽移动画布。
- 服务端代理：API Key 放在 `.env` 或部署平台环境变量中，分享链接不会携带密钥。
- 导出 JSON 项目，支持后续复用。

## 本地运行

进入项目目录：

```bash
cd /Users/fanzisheng/Documents/Codex/2026-06-23/youart-https-youart-ai-zh-workflow/outputs/youart-agnes-workflow-studio
```

启动：

```bash
npm run dev
```

打开：

```txt
http://127.0.0.1:4173/
```

如果没有 `.env`，页面也可以临时填写 API Key。推荐使用 `.env`：

```txt
AGNES_API_KEY=your-agnes-api-key
AGNES_BASE_URL=https://apihub.agnes-ai.com/v1
PORT=4173
```

## 接入说明

默认 Base URL：

```txt
https://apihub.agnes-ai.com/v1
```

| 能力 | 模型 | 代理路由 | Agnes Endpoint |
| --- | --- | --- | --- |
| 文本/Prompt 优化 | `agnes-2.0-flash` | `/api/agnes/text` | `/chat/completions` |
| 文生图 | `agnes-image-2.1-flash` | `/api/agnes/image` | `/images/generations` |
| 图生图/多图 | `agnes-image-2.0-flash` | `/api/agnes/image` | `/images/generations` |
| 视频生成 | `agnes-video-v2.0` | `/api/agnes/video` | `/videos` |
| 视频轮询 | task id | `/api/agnes/video-status` | `/videos/{task_id}` |
| 模型列表 | text/image/video | `/api/agnes/models` | `/models` |

接口代理内置轻量重试，Agnes 网关短暂抖动或 5xx 时会自动再试，减少前端误报失败。

## 使用流程

1. 在左侧填写 Brief 或套用模板。
2. 点击底部 `优化 Prompt`，让 `agnes-2.0-flash` 生成稳定英文生图提示词。
3. 在右侧选择图像模式和尺寸，点击 `生成图片`。
4. 如需图生图，先添加公网图片 URL，再切换到 `图生图/多图 2.0`。
5. 图片完成后，切到视频模式，点击 `生成视频`。
6. 使用顶部导出按钮保存 JSON 项目。

## GitHub + 公网部署

仅部署到 GitHub Pages 不适合这个项目，因为 Pages 只能托管静态文件，不能安全保存 `AGNES_API_KEY`。推荐做法是：

1. 代码推送到 GitHub。
2. 用 Vercel 从 GitHub 导入这个仓库。
3. 在 Vercel Environment Variables 添加：

```txt
AGNES_API_KEY=your-agnes-api-key
AGNES_BASE_URL=https://apihub.agnes-ai.com/v1
```

4. 部署完成后，Vercel 会生成一个公网 HTTPS 链接，非同局域网用户也可以直接打开使用。

### 推送到 GitHub

建议仓库名：

```txt
youart-agnes-workflow-studio
```

初始化并推送：

```bash
git init
git add .
git commit -m "Build YouArt Agnes workflow studio"
git branch -M main
git remote add origin git@github.com:fan0123/youart-agnes-workflow-studio.git
git push -u origin main
```

如果使用 HTTPS：

```bash
git remote add origin https://github.com/fan0123/youart-agnes-workflow-studio.git
git push -u origin main
```

### Vercel

Vercel 部署时添加环境变量：

```txt
AGNES_API_KEY
AGNES_BASE_URL=https://apihub.agnes-ai.com/v1
```

该项目已包含 `vercel.json` 和 `api/agnes.js`，导入后可直接部署。

### Cloudflare Worker

Cloudflare Worker 可使用 `worker.js`，同样需要配置 `AGNES_API_KEY` 和 `AGNES_BASE_URL`。

## 注意

- 不要把真实 API Key 写进 `index.html` 或前端 JS。
- 本地上传图片只用于预览；Agnes 图生图/视频首帧建议使用公网可访问图片 URL。
- 视频是异步任务，创建成功后页面会自动轮询状态。
