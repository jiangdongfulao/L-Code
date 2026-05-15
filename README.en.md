# L-Code

> Remotely control Claude Code on your PC from your phone browser

L-Code is a lightweight web terminal tool that lets you connect to and control Claude Code CLI running on your computer from anywhere using your phone browser. It features multi-instance management, scheduled tasks, automatic API quota recovery, and zero-config external access via Cloudflare Tunnel.

## Features

- **Remote Control** — Full terminal experience of Claude Code on your phone browser
- **Multi-instance** — Run multiple Claude Code sessions simultaneously, switch anytime, processes survive disconnections
- **Mobile Quick Keys** — ESC / Tab / Enter / Arrow keys, common programming symbols, horizontally scrollable
- **IME Support** — Full support for mobile native input methods, Chinese/English mixed input
- **Scheduled Tasks** — Pre-compose multi-line commands, set execution time, with countdown and status tracking
- **429 Auto-Recovery** — Detects API quota exhaustion, parses reset time, and automatically re-executes interrupted tasks after quota resets
- **Desktop Terminal** — Optional independent terminal window on desktop, phone and PC can simultaneously operate the same session
- **Token Auth** — Prevents unauthorized access
- **Cloudflare Tunnel** — No public IP needed, works from anywhere

## Tech Stack

| Layer | Tech |
|---|---|
| Backend | Node.js + Express + node-pty + WebSocket (ws) |
| Frontend | xterm.js + Vanilla JavaScript (single HTML file, no framework) |
| Tunnel | Cloudflare Tunnel (cloudflared) |
| Platform | Windows / macOS / Linux |

## Quick Start

### Prerequisites

- Node.js v18+
- Claude Code installed (`claude` command available)
- Windows / macOS / Linux

### Install

```bash
git clone https://github.com/jiangdongfulao/L-Code.git
cd l-code
npm install
```

### Launch

```bash
node start.js
```

This will automatically:

1. Start the web server (port 3000)
2. Start Cloudflare Tunnel
3. Print the access URL and Token

```
================================
   Ready!
================================

[Local]
http://localhost:3000/?token=xxxxxxxx

[Phone]
https://xxx-xxx.trycloudflare.com/?token=xxxxxxxx
```

Open the URL on your phone and you're good to go.

### Start without Tunnel

```bash
node server.js
```

Access via LAN IP: `http://192.168.x.x:3000/?token=xxx`

## Usage

### First Visit

1. Open the URL and enter the Token
2. Select or enter a working directory
3. Click "New Instance" to start Claude Code

### Return Visit

- The page lists all running instances — click to reconnect
- Or create a brand new instance

### Mobile Controls

- Tap the terminal area to bring up the virtual keyboard
- Bottom quick key bar slides horizontally with ESC, Tab, Enter, arrow keys, `/`, etc.
- Top-left back button returns to the home panel to switch instances

### Scheduled Tasks

- Tap the floating button (bottom-right) to open the task panel
- Enter multi-line commands and set execution time
- Real-time status tracking: Pending → Running → Completed
- Auto-creates recovery tasks when 429 quota limits are hit

## Project Structure

```
├── server.js          # Backend (PTY management + WebSocket + Express + task scheduler)
├── start.js           # One-click launcher (server + cloudflared)
├── attach.js          # Desktop terminal attach script (bridges desktop terminal to web session)
├── public/
│   └── index.html     # Frontend (xterm.js terminal + control panel + task management)
├── package.json
└── .gitignore
```

## FAQ

**Q: `npm install` fails on node-pty compilation?**
A: On Windows, install [Visual Studio Build Tools](https://visualstudio.microsoft.com/visual-cpp-build-tools/) with "Desktop development with C++" selected.

**Q: Phone keeps loading?**
A: Check if server.js is running, Token is correct, and Cloudflare Tunnel is working.

**Q: Can I see Claude Code opened directly in the PC terminal on the web?**
A: No. Only instances created through the web interface can be remotely connected. This is a PTY limitation.

## License

MIT
