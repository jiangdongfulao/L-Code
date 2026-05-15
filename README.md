# L-Code

> 在手机浏览器里远程操控电脑上的 Claude Code

L-Code 是一个轻量级 Web 终端工具，让你随时随地用手机浏览器连接并操控电脑上运行的 Claude Code CLI。支持多实例管理、定时任务调度、API 额度自动恢复，通过 Cloudflare Tunnel 实现零配置外网访问。

## 功能

- **远程操控** — 手机浏览器直接操作电脑上的 Claude Code，完整终端体验
- **多实例管理** — 同时运行多个 Claude Code 会话，随时切换，断线不丢进程
- **手机快捷键栏** — ESC / Tab / Enter / 方向键、常用编程符号，可横向滑动
- **中文输入法** — 完整支持手机原生输入法，中英文混输无障碍
- **定时任务** — 预编排多行指令，设定时间自动执行，带倒计时和状态追踪
- **429 自动恢复** — 检测 API 额度耗尽后，自动解析重置时间，额度恢复后重新执行被中断的任务
- **桌面终端窗口** — 可选在电脑桌面上弹出独立终端窗口，手机和电脑同时操作同一会话
- **Token 认证** — 防止未授权访问
- **Cloudflare Tunnel** — 无需公网 IP，出门也能用

## 技术栈

| 层级   | 技术                                            |
| ---- | --------------------------------------------- |
| 后端   | Node.js + Express + node-pty + WebSocket (ws) |
| 前端   | xterm.js + 原生 JavaScript（单 HTML 文件，无框架）       |
| 外网穿透 | Cloudflare Tunnel (cloudflared)               |
| 平台支持 | Windows / macOS / Linux                       |

## 快速开始

### 环境要求

- Node.js v18+
- Claude Code 已安装（`claude` 命令可用）
- Windows / macOS / Linux

### 安装

```bash
git clone https://github.com/jiangdongfulao/L-Code.git
cd l-code
npm install
```

### 启动

```bash
node start.js
```

启动后会自动：

1. 启动 Web 服务（端口 3000）
2. 启动 Cloudflare Tunnel
3. 输出访问地址和 Token

```
================================
   启动完成！
================================

[本地访问]
http://localhost:3000/?token=xxxxxxxx

[手机访问]
https://xxx-xxx.trycloudflare.com/?token=xxxxxxxx
```

用手机打开那个地址即可。

### 单独启动（不用 Tunnel）

```bash
node server.js
```

局域网内直接用电脑 IP 访问：`http://192.168.x.x:3000/?token=xxx`

## 使用说明

### 首次访问

1. 打开网址，填入 Token
2. 选择或输入工作目录
3. 点击「新建实例」启动 Claude Code

### 再次访问

- 页面会列出所有运行中的实例，点击即可接入
- 也可以新建一个全新实例

### 手机操作

- 点击终端区域调出虚拟键盘输入文字
- 底部快捷键栏可左右滑动，包含 ESC、Tab、Enter、方向键、`/` 等常用符号
- 左上角「← 返回」按钮可回到首页切换实例

### 定时任务

- 点击右下角浮动按钮打开任务面板
- 输入多行指令，选择执行时间
- 任务状态实时追踪：等待中 → 执行中 → 已完成
- 遇到 429 额度限制时自动创建恢复任务

## 项目结构

```
├── server.js          # 后端服务（PTY 管理 + WebSocket + Express + 定时任务）
├── start.js           # 一键启动脚本（server + cloudflared 联动）
├── attach.js          # 桌面终端附加脚本（桥接桌面终端到 Web 会话）
├── public/
│   └── index.html     # 前端页面（xterm.js 终端 + 控制面板 + 任务管理）
├── package.json
└── .gitignore
```

## 常见问题

**Q: `npm install` 报错 node-pty 编译失败？**
A: Windows 上需要安装 [Visual Studio Build Tools](https://visualstudio.microsoft.com/visual-cpp-build-tools/)，勾选"桌面开发 with C++"。

**Q: 手机访问一直转圈？**
A: 检查 server.js 是否在运行，Token 是否正确，Cloudflare Tunnel 是否正常。

**Q: 电脑终端里直接开的 Claude Code 能在网页上看到吗？**
A: 不能。只有通过网页端新建的实例才能被远程连接，这是操作系统的终端（PTY）机制限制。

## License

MIT
