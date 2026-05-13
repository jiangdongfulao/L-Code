const { spawn } = require('child_process');
const crypto = require('crypto');
const path = require('path');

const TOKEN = process.env.AUTH_TOKEN || crypto.randomBytes(8).toString('hex');
const PORT = process.env.PORT || 3000;

console.log('');
console.log('================================');
console.log('   Remote Console 一键启动');
console.log('================================');
console.log('');

// 启动 server.js
const server = spawn('node', ['server.js'], {
  cwd: __dirname,
  env: { ...process.env, AUTH_TOKEN: TOKEN },
  stdio: 'pipe',
});

server.stdout.on('data', (data) => {
  process.stdout.write(data);
});

server.stderr.on('data', (data) => {
  process.stderr.write(data);
});

// 等待 server 启动
setTimeout(() => {
  console.log('');
  console.log('[本地访问]');
  console.log(`http://localhost:${PORT}/?token=${TOKEN}`);
  console.log('');
  console.log('正在启动 Cloudflare Tunnel，请稍候...');
  console.log('');

  // 启动 cloudflared
  const cf = spawn('npx', ['cloudflared', 'tunnel', '--url', `http://localhost:${PORT}`], {
    cwd: __dirname,
    shell: true,
    stdio: 'pipe',
  });

  let urlFound = false;

  cf.stderr.on('data', (data) => {
    const text = data.toString();
    process.stderr.write(data);

    // 从 cloudflared 输出中提取 trycloudflare.com URL
    if (!urlFound) {
      const match = text.match(/https:\/\/[a-z0-9-]+\.trycloudflare\.com/);
      if (match) {
        urlFound = true;
        console.log('');
        console.log('================================');
        console.log('   启动完成！');
        console.log('================================');
        console.log('');
        console.log(`[手机访问]`);
        console.log(`${match[0]}/?token=${TOKEN}`);
        console.log('');
        console.log('关闭此窗口将停止所有服务');
        console.log('================================');
        console.log('');
      }
    }
  });

  cf.stdout.on('data', (data) => {
    process.stdout.write(data);
  });

  cf.on('exit', () => {
    console.log('Cloudflare Tunnel 已停止');
    server.kill();
    process.exit(0);
  });

  server.on('exit', () => {
    cf.kill();
    process.exit(0);
  });
}, 1500);

process.on('SIGINT', () => {
  console.log('\n正在关闭...');
  server.kill();
  process.exit(0);
});
