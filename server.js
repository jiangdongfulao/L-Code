const express = require('express');
const http = require('http');
const { WebSocketServer } = require('ws');
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const os = require('os');

let pty;
try {
  pty = require('node-pty');
} catch (e) {
  console.error('node-pty 加载失败，请先运行: npm install');
  process.exit(1);
}

// ====== 配置 ======
const PORT = process.env.PORT || 3000;
const AUTH_TOKEN = process.env.AUTH_TOKEN || crypto.randomBytes(8).toString('hex');
const DEFAULT_CWD = process.env.USERPROFILE || process.env.HOME || os.homedir();

// ====== 多会话管理 ======
const sessions = new Map(); // sessionId -> { pty, buffer, clients, cwd, createdAt }

function createSession(cwd) {
  const id = crypto.randomBytes(4).toString('hex');
  const session = { pty: null, buffer: [], clients: new Set(), cwd: cwd || DEFAULT_CWD, createdAt: Date.now() };

  const isWin = process.platform === 'win32';
  const cmd = isWin ? 'cmd.exe' : 'claude';
  const args = isWin ? ['/c', 'claude', '--dangerously-skip-permissions'] : ['--dangerously-skip-permissions'];

  session.pty = pty.spawn(cmd, args, {
    name: 'xterm-256color',
    cols: 80,
    rows: 24,
    cwd: session.cwd,
    env: { ...process.env, TERM: 'xterm-256color' },
  });

  console.log(`[会话 ${id}] 已启动 (目录: ${session.cwd})`);

  session.pty.onData((data) => {
    session.buffer.push(data);
    if (session.buffer.length > 50000) session.buffer.splice(0, session.buffer.length - 50000);
    for (const ws of session.clients) {
      if (ws.readyState === ws.OPEN) ws.send(data);
    }
  });

  session.pty.onExit(({ exitCode }) => {
    console.log(`[会话 ${id}] PTY 退出 (code=${exitCode})`);
    const msg = `\r\n\x1b[31m[进程已退出，code=${exitCode}]\x1b[0m\r\n`;
    for (const ws of session.clients) {
      if (ws.readyState === ws.OPEN) ws.send(msg);
    }
    sessions.delete(id);
  });

  sessions.set(id, session);
  return id;
}

// ====== Express ======
const app = express();
const server = http.createServer(app);

app.use(express.static(path.join(__dirname, 'public')));
app.use('/vendor/xterm', express.static(path.join(__dirname, 'node_modules/xterm')));
app.use('/vendor/xterm-addon-fit', express.static(path.join(__dirname, 'node_modules/xterm-addon-fit')));

// 目录浏览
app.get('/api/list-dir', (req, res) => {
  const dir = req.query.path || DEFAULT_CWD;
  try {
    const entries = fs.readdirSync(dir, { withFileTypes: true });
    const dirs = entries.filter(e => e.isDirectory() && !e.name.startsWith('.')).map(e => e.name).sort();
    res.json({ path: dir, dirs });
  } catch (e) {
    res.json({ path: dir, dirs: [], error: e.message });
  }
});

// 查询所有活跃会话 + 系统上 claude 进程数
app.get('/api/sessions', (req, res) => {
  const list = [];
  for (const [id, s] of sessions) {
    list.push({
      id,
      cwd: s.cwd,
      clients: s.clients.size,
      createdAt: s.createdAt,
    });
  }

  // 检测系统上运行的 claude 进程数（仅供参考）
  let systemCount = 0;
  try {
    const { execSync } = require('child_process');
    const output = execSync('wmic process where "name=\'node.exe\'" get CommandLine 2>nul', { encoding: 'utf-8' });
    const lines = output.split('\n').filter(l => l.includes('claude-code'));
    systemCount = lines.length;
  } catch (_) {}

  res.json({ sessions: list, systemClaudeCount: systemCount });
});
  res.json(list);
});

// ====== WebSocket ======
const wss = new WebSocketServer({ server });

wss.on('connection', (ws, req) => {
  const url = new URL(req.url, `http://${req.headers.host}`);
  const token = url.searchParams.get('token');
  const sessionId = url.searchParams.get('session');

  if (token !== AUTH_TOKEN) {
    ws.close(4001, '认证失败');
    return;
  }

  // 没指定 session 或 session 不存在，等待前端发送 start 消息
  let session = sessionId ? sessions.get(sessionId) : null;

  if (session) {
    // 加入已有会话
    session.clients.add(ws);
    // 回放历史
    const history = session.buffer.join('');
    if (history) ws.send(history);
    console.log(`[会话 ${sessionId}] 新连接 (当前 ${session.clients.size} 个客户端)`);
  } else {
    console.log(`新连接 (等待分配会话)`);
  }

  ws.on('message', (raw) => {
    const msg = JSON.parse(raw.toString());

    if (msg.type === 'start') {
      // 新建会话
      const newId = createSession(msg.cwd || DEFAULT_CWD);
      const newSession = sessions.get(newId);
      newSession.clients.add(ws);
      // 把 sessionId 发回前端
      ws.send(JSON.stringify({ type: 'session-id', id: newId }));
      session = newSession;
      console.log(`[会话 ${newId}] 新连接 (当前 ${newSession.clients.size} 个客户端)`);
    } else if (msg.type === 'join') {
      // 加入已有会话
      const s = sessions.get(msg.sessionId);
      if (s) {
        s.clients.add(ws);
        const history = s.buffer.join('');
        if (history) ws.send(history);
        session = s;
        console.log(`[会话 ${msg.sessionId}] 新连接 (当前 ${s.clients.size} 个客户端)`);
      }
    } else if (msg.type === 'input' && typeof msg.data === 'string') {
      if (session && session.pty) session.pty.write(msg.data);
    } else if (msg.type === 'resize') {
      if (session && session.pty) {
        try { session.pty.resize(msg.cols, msg.rows); } catch (_) {}
      }
    }
  });

  ws.on('close', () => {
    if (session) {
      session.clients.delete(ws);
      console.log(`连接断开 (剩余 ${session.clients.size} 个客户端)`);
    }
  });
});

// ====== 启动 ======
server.listen(PORT, '0.0.0.0', () => {
  console.log('');
  console.log('================================');
  console.log('  Web Remote Console 已启动');
  console.log('================================');
  console.log(`  本地: http://localhost:${PORT}`);
  console.log(`  Token: ${AUTH_TOKEN}`);
  console.log('================================');
  console.log('');
});
