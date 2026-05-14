/**
 * attach.js - 在桌面终端窗口中附加到已有的 PTY 会话
 * 用法: node attach.js <port> <token> <sessionId>
 *
 * 注意：不发送 resize 消息，PTY 尺寸由手机端控制，避免手机端显示错乱
 */
const WebSocket = require('ws');

const port = process.argv[2];
const token = process.argv[3];
const sessionId = process.argv[4];

if (!port || !token || !sessionId) {
  console.error('用法: node attach.js <port> <token> <sessionId>');
  process.exit(1);
}

const wsUrl = `ws://localhost:${port}?token=${encodeURIComponent(token)}`;
const ws = new WebSocket(wsUrl);

process.stdin.setRawMode(true);
process.stdin.resume();

// 清屏
process.stdout.write('\x1b[2J\x1b[H');

ws.on('open', () => {
  ws.send(JSON.stringify({ type: 'join', sessionId }));
  // 不发送 resize，PTY 尺寸由手机端控制
});

ws.on('message', (data) => {
  // 忽略 JSON 控制消息
  if (typeof data === 'string' && data.startsWith('{"type":"')) {
    try { JSON.parse(data); return; } catch (_) {}
  }
  process.stdout.write(data);
});

process.stdin.on('data', (data) => {
  if (ws.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify({ type: 'input', data: data.toString() }));
  }
});

ws.on('close', () => {
  process.stdout.write('\r\n\x1b[33m[连接已断开，可关闭此窗口]\x1b[0m\r\n');
  process.stdin.setRawMode(false);
  setTimeout(() => process.exit(0), 2000);
});

ws.on('error', (err) => {
  process.stdout.write('\r\n\x1b[31m连接错误: ' + err.message + '\x1b[0m\r\n');
  process.stdin.setRawMode(false);
  setTimeout(() => process.exit(1), 2000);
});

// Ctrl+C 只断开连接，不结束 Claude 进程
process.on('SIGINT', () => {
  process.stdout.write('\r\n\x1b[33m[正在断开连接...]\x1b[0m\r\n');
  ws.close();
});
