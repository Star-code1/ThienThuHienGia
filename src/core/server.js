const express = require('express');

function startServer(client) {
  const app = express();

  app.get('/', (req, res) => {
    res.send('Thien Thu Hien Gia Discord Bot is running!');
  });

  // Health check API
  app.get('/api/status', (req, res) => {
    res.json({
      status: 'ok',
      botReady: client ? client.isReady() : false,
      botUser: client?.user ? client.user.tag : null,
      uptime: process.uptime(),
    });
  });

  // Truyền tin đội hình KHÔNG mở qua HTTP: lineupWatcher nhận yêu cầu từ MongoDB (notifyRequestedAt)

  // Cấu hình PORT: Ưu tiên BOT_PORT để không xung đột với Backend (mặc định 3001)
  const PORT = process.env.BOT_PORT || 3001;
  return app.listen(PORT, () => {
    console.log(`🌐 Bot Web API server listening on port ${PORT}`);
  });
}

module.exports = { startServer };
