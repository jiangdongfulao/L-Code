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

function createSession(cwd, showDesktop) {
  const id = crypto.randomBytes(4).toString('hex');
  const session = { id, pty: null, buffer: [], clients: new Set(), cwd: cwd || DEFAULT_CWD, createdAt: Date.now(), tasks: new Map(), detectBuf: '' };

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
    // 检测 429 额度限制
    session.detectBuf += data;
    if (session.detectBuf.length > 5000) session.detectBuf = session.detectBuf.slice(-3000);
    if (session.detectBuf.includes('API Error: 429')) {
      const match = session.detectBuf.match(/限额将在\s*(\d{4}-\d{2}-\d{2}\s+\d{2}:\d{2}:\d{2})/);
      if (match) {
        const resetTime = match[1];
        const baseTime = new Date(new Date(resetTime).getTime() + 30000);
        console.log(`[会话 ${id}] 检测到 429 额度限制，重置时间: ${resetTime}，恢复时间: ${baseTime.toLocaleString()}`);

        // 收集并取消所有 pending 任务
        const pendingList = [];
        const cancelledIds = [];
        for (const [taskId, task] of session.tasks) {
          if (task.status === 'pending') {
            if (task.timer) clearTimeout(task.timer);
            pendingList.push(task.commands);
            cancelledIds.push(taskId);
            session.tasks.delete(taskId);
          }
        }

        // 创建独立任务：恢复命令 + 每个原任务各自独立，间隔 60 秒
        const newTasks = [];
        // 第一条：恢复任务
        newTasks.push({ commands: ['检查上面的任务有没有完成，要是没有完成的话继续'], offsetSec: 0 });
        // 后续：每个原任务保持独立
        pendingList.forEach((cmds, i) => {
          newTasks.push({ commands: cmds, offsetSec: (i + 1) * 5 });
        });

        const createdTasks = [];
        for (const { commands, offsetSec } of newTasks) {
          const tid = crypto.randomBytes(3).toString('hex');
          const executeAt = baseTime.getTime() + offsetSec * 1000;
          const delayMs = Math.max(1000, executeAt - Date.now());
          const task = {
            id: tid, commands, delaySeconds: Math.ceil(delayMs / 1000),
            createdAt: Date.now(), executeAt, status: 'pending', timer: null,
          };
          task.timer = setTimeout(() => executeTask(id, tid), delayMs);
          session.tasks.set(tid, task);
          createdTasks.push(task);
        }

        console.log(`[会话 ${id}] 已创建 ${createdTasks.length} 个恢复任务（含 ${pendingList.length} 个原任务重建）`);

        // 通知所有客户端
        for (const ws of session.clients) {
          if (ws.readyState !== ws.OPEN) continue;
          for (const cid of cancelledIds) ws.send(JSON.stringify({ type: 'task-deleted', taskId: cid }));
          for (const t of createdTasks) ws.send(JSON.stringify({ type: 'task-created', task: serializeTask(t) }));
          ws.send(JSON.stringify({ type: 'rate-limit', resetTime, taskCount: createdTasks.length, recoveryTime: baseTime.toLocaleString() }));
        }

        // 清除已匹配的内容
        session.detectBuf = session.detectBuf.replace(/API Error: 429[\s\S]{0,500}重置/, '');
      }
    }
  });

  session.pty.onExit(({ exitCode }) => {
    console.log(`[会话 ${id}] PTY 退出 (code=${exitCode})`);
    // 清理所有定时任务
    for (const [, task] of session.tasks) {
      if (task.timer) clearTimeout(task.timer);
    }
    session.tasks.clear();
    // 关闭所有客户端连接
    for (const ws of session.clients) {
      if (ws.readyState === ws.OPEN) ws.close(1000, 'instance-exit');
    }
    sessions.delete(id);
  });

  sessions.set(id, session);

  // 在桌面弹出可见的终端窗口
  if (showDesktop && process.platform === 'win32') {
    try {
      const { spawn, execSync } = require('child_process');
      const attachPath = path.join(__dirname, 'attach.js');
      // 优先使用 Windows Terminal（完美支持 ANSI），回退到 cmd
      const hasWt = (() => { try { execSync('where wt.exe', { stdio: 'ignore' }); return true; } catch (_) { return false; } })();
      let cmd;
      if (hasWt) {
        cmd = `wt.exe -w "Claude - ${id}" -d "${session.cwd}" cmd.exe /k node "${attachPath}" ${PORT} ${AUTH_TOKEN} ${id}`;
      } else {
        cmd = `start "Claude - ${id}" /d "${session.cwd}" cmd.exe /k node "${attachPath}" ${PORT} ${AUTH_TOKEN} ${id}`;
      }
      const win = spawn(cmd, [], {
        detached: true,
        stdio: 'ignore',
        shell: true,
        cwd: session.cwd,
        windowsHide: false,
      });
      win.unref();
      console.log(`[会话 ${id}] 已在桌面打开终端窗口 (${hasWt ? 'Windows Terminal' : 'cmd'})`);
    } catch (e) {
      console.error(`[会话 ${id}] 无法打开桌面窗口: ${e.message}`);
    }
  }

  return id;
}

// 序列化任务（去掉 timer）
function serializeTask(task) {
  return {
    id: task.id, commands: task.commands, delaySeconds: task.delaySeconds,
    createdAt: task.createdAt, executeAt: task.executeAt, status: task.status,
  };
}

// 执行定时任务
function executeTask(sessionId, taskId) {
  const session = sessions.get(sessionId);
  if (!session) return;
  const task = session.tasks.get(taskId);
  if (!task || task.status !== 'pending' || !session.pty) return;

  task.status = 'executing';
  console.log(`[会话 ${sessionId}] 定时任务 ${taskId} 开始执行 (${task.commands.length} 条指令)`);

  // 广播执行状态
  const notify = (msg) => {
    for (const ws of session.clients) {
      if (ws.readyState === ws.OPEN) ws.send(JSON.stringify(msg));
    }
  };

  notify({ type: 'task-executing', taskId });

  // 逐条发送命令，每条间隔 2 秒
  let i = 0;
  function sendNext() {
    if (i >= task.commands.length || !session.pty) {
      task.status = 'done';
      notify({ type: 'task-done', taskId });
      console.log(`[会话 ${sessionId}] 定时任务 ${taskId} 执行完毕`);
      // 5分钟后自动清理已完成的任务
      setTimeout(() => session.tasks.delete(taskId), 5 * 60 * 1000);
      return;
    }
    const cmd = task.commands[i];
    session.pty.write(cmd + '\r');
    notify({ type: 'task-executing', taskId, command: cmd, index: i });
    i++;
    setTimeout(sendNext, 2000);
  }
  sendNext();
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
      const newId = createSession(msg.cwd || DEFAULT_CWD, msg.showDesktop !== false);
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
    } else if (msg.type === 'schedule') {
      // 创建定时任务
      if (!session) return;
      const taskId = crypto.randomBytes(3).toString('hex');
      const commands = msg.commands.filter(c => c.trim());
      if (commands.length === 0) return;
      // 优先使用前端传的 executeAt，否则用 delaySeconds 计算
      let executeAt = msg.executeAt ? parseInt(msg.executeAt) : (Date.now() + Math.max(1, parseInt(msg.delaySeconds) || 60) * 1000);
      // 优先任务：确保 executeAt 比所有已有 pending 任务都早
      if (msg.priority) {
        let earliest = Infinity;
        for (const [, t] of session.tasks) {
          if (t.status === 'pending' && t.executeAt < earliest) earliest = t.executeAt;
        }
        if (executeAt >= earliest) executeAt = earliest - 1000; // 提前 1 秒确保最前
      }
      const delayMs = Math.max(1000, executeAt - Date.now());
      const delaySeconds = Math.ceil(delayMs / 1000);
      const task = {
        id: taskId, commands, delaySeconds, createdAt: Date.now(),
        executeAt, status: 'pending', timer: null,
      };
      // 设置定时执行
      task.timer = setTimeout(() => executeTask(session.id, taskId), delayMs);
      session.tasks.set(taskId, task);
      console.log(`[会话 ${session.id}] 定时任务 ${taskId} 已创建 (${msg.priority ? '优先, ' : ''}${commands.length} 条指令, ${new Date(executeAt).toLocaleString()} 执行)`);
      ws.send(JSON.stringify({ type: 'task-created', task: serializeTask(task) }));
    } else if (msg.type === 'list-tasks') {
      if (!session) return;
      const tasks = [...session.tasks.values()].map(serializeTask);
      ws.send(JSON.stringify({ type: 'task-list', tasks }));
    } else if (msg.type === 'update-task') {
      if (!session) return;
      const task = session.tasks.get(msg.taskId);
      if (!task || task.status !== 'pending') return;
      // 清除旧定时器
      if (task.timer) clearTimeout(task.timer);
      // 更新内容
      if (msg.commands && msg.commands.filter(c => c.trim()).length > 0) {
        task.commands = msg.commands.filter(c => c.trim());
      }
      // 更新执行时间
      const executeAt = msg.executeAt ? parseInt(msg.executeAt) : (Date.now() + Math.max(1, parseInt(msg.delaySeconds) || 60) * 1000);
      const delayMs = Math.max(1000, executeAt - Date.now());
      task.delaySeconds = Math.ceil(delayMs / 1000);
      task.executeAt = executeAt;
      // 重新设置定时器
      task.timer = setTimeout(() => executeTask(session.id, msg.taskId), delayMs);
      console.log(`[会话 ${session.id}] 定时任务 ${msg.taskId} 已更新 (${new Date(executeAt).toLocaleString()} 执行)`);
      ws.send(JSON.stringify({ type: 'task-updated', task: serializeTask(task) }));
    } else if (msg.type === 'delete-task') {
      if (!session) return;
      const task = session.tasks.get(msg.taskId);
      if (!task) return;
      if (task.timer) clearTimeout(task.timer);
      task.status = 'cancelled';
      session.tasks.delete(msg.taskId);
      console.log(`[会话 ${session.id}] 定时任务 ${msg.taskId} 已删除`);
      ws.send(JSON.stringify({ type: 'task-deleted', taskId: msg.taskId }));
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
