# Venera Source Converter

**Venera Source Converter** 是一个中间层服务，将 **Venera** 漫画阅读器的 JavaScript 漫画源无缝转换为 REST API 格式。支持三平台部署：**腾讯云 EdgeOne Makers**、**Vercel** 以及 **本地/VPS PM2** 部署。

## 核心特点

- **无缝兼容 Venera 源**：直接加载 Venera 的 `.js` 漫画源文件，无需修改。在 Node.js vm 中模拟 Venera 运行时环境（`Network`, `HtmlDocument`, `Convert`, `UI`, `Utils` 等）。
- **三平台统一部署架构**：
  - **EdgeOne Makers**：基于 EdgeOne Node 云函数，全球边缘加速，配置 externalNodeModules 打包 sharp 原生模块。
  - **Vercel**：Next.js 15 App Router Serverless 部署，全球 CDN 加速。
  - **PM2 / Fastify (VPS)**：自有服务器高性能部署，支持本地磁盘与内存图片缓存。
- **标准化 REST API**：
  - **源配置**：`GET /config`
  - **搜索**：`GET /api/:source/search/:text/:page`
  - **详情**：`GET /api/:source/album/:id`
  - **章节图片**：`GET /api/:source/photo/:id/chapter/:chapter`
  - **图片代理**：`GET /api/image/proxy?url=...&source=...`（旧客户端兼容）
  - **稳定图片路径**：`GET /api/image/chapter/<source>/<comicId>/<epId>/<hash>/<page>` 与 `/api/image/cover/<source>/<comicId>/<hash>`，图片列表不再携带上游 URL。
- **智能图片管线 (sharp)**：
  - 支持 JPEG 压缩、PNG 量化、**LVGL v8/v9 预解码二进制**（indexed-8 结构；`lvgl=8/9` 选择头部版本）。
  - 支持 `ETag` 与 `If-None-Match` (304 Not Modified) 条件请求，极大节省带宽。
  - 支持源的 `onImageLoad`、`onThumbnailLoad` 钩子与防盗链处理。
- **容错与并发保护**：单飞请求合并（Singleflight）、进程内/磁盘 TTL 缓存、超时保护。

## 项目结构

```text
├── app/                  # Next.js 15 App Router (Vercel)
│   └── api/
│       ├── config/
│       ├── image/proxy/
│       └── [source]/
├── cloud-functions/      # EdgeOne Makers Node 云函数入口
│   ├── [[default]].ts
│   └── index.ts
├── sources/              # Venera JavaScript 漫画源文件 (*.js)
├── src/                  # 核心业务逻辑 (TypeScript)
│   ├── core/             # 运行时沙箱、图片管线、配置与协议转换
│   └── server.ts         # Fastify 独立服务器
├── venera-runtime/       # Venera 运行时 polyfill
├── docs/                 # 架构与部署文档
├── ecosystem.config.cjs  # PM2 配置文件 (默认端口 3008)
├── edgeone.json          # EdgeOne Makers 云函数配置
├── vercel.json           # Vercel 配置
└── package.json
```

## 部署方式

### 方式一：Vercel 部署
1. 导入 GitHub 仓库到 Vercel；
2. 环境变量配置（可选）：
   ```text
   ENABLED_SOURCES=copy_manga,manga_dex,nhentai,picacg
   ```
3. 部署后访问 `https://<your-project>.vercel.app/config`。

### 方式二：EdgeOne Makers 部署
1. 导入 Git 仓库至 EdgeOne Makers 控制台；
2. 框架预设选择"自定义"；
3. `edgeone.json` 自动配置 Node 22 运行时与 sharp 外部依赖。

### 方式三：本地 VPS 生产部署 (PM2)
```bash
npm install
npm run server:build
pm2 start ecosystem.config.cjs
```

## 测试

```bash
# 运行单元与图片管线测试
npm test

# 全量官方源可用性测试
npm run test:sources
```

## 许可证

本项目采用 MIT 许可证。
