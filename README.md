# L-Code

在手机浏览器里远程操控电脑上的 Claude Code。

## 功能

- 手机浏览器直接操作电脑上的 Claude Code
- 多实例管理 — 同时运行多个 Claude Code 会话，随时切换
- 手机快捷键栏 — ESC / Tab / Enter / 方向键 / 常用符号，可横向滑动
- Token 认证 — 防止未授权访问
- Cloudflare Tunnel — 无需公网 IP，出门也能用
- 断线不丢进程 — 关闭页面不影响运行中的实例

## 技术栈

- **后端**: Node.js + node-pty + WebSocket (ws) + Express
- **前端**: xterm.js + 原生 JS
- **外网穿透**: Cloudflare Tunnel

## 快速开始

### 环境要求

- Node.js v18+
- Claude Code 已安装（`claude` 命令可用）
- Windows / macOS / Linux

### 安装

```bash
git clone https://gitee.com/eliiauk/l-code.git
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

## 项目结构

```
├── server.js          # 后端服务（PTY + WebSocket + Express）
├── start.js           # 一键启动脚本（server + cloudflared）
├── public/
│   └── index.html     # 前端页面（xterm.js 终端 + 控制面板）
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
