const express = require('express');
const cors = require('cors');
const fs = require('fs');
const path = require('path');

const app = express();
app.use(cors());
app.use(express.json());

const DB_FILE = path.join(__dirname, 'db.json');

// 读取数据库
function readDB() {
  try {
    if (fs.existsSync(DB_FILE)) {
      return JSON.parse(fs.readFileSync(DB_FILE, 'utf-8'));
    }
  } catch (e) {
    console.error('读取数据库失败:', e);
  }
  return { couples: [], notices: [] };
}

// 写入数据库
function writeDB(data) {
  fs.writeFileSync(DB_FILE, JSON.stringify(data, null, 2));
}

// 生成ID
function genId() {
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
}

// 健康检查
app.get('/', (req, res) => {
  res.json({ status: 'ok', name: '卿卿我我服务器', time: new Date().toISOString() });
});

/* ===== 情侣配对 ===== */

// 查询配对（通过code或userId）
app.get('/api/couples', (req, res) => {
  const { code, userId } = req.query;
  const db = readDB();

  if (code) {
    const couple = db.couples.find(c => c.code === code);
    return res.json({ success: true, data: couple || null });
  }

  if (userId) {
    const couple = db.couples.find(c => c.userA === userId || c.userB === userId);
    return res.json({ success: true, data: couple || null });
  }

  res.json({ success: false, message: '缺少参数' });
});

// 创建配对
app.post('/api/couples', (req, res) => {
  const { code, userId, role } = req.body;
  if (!code || !userId || !role) {
    return res.json({ success: false, message: '参数不完整' });
  }

  const db = readDB();

  // 检查是否已存在
  const existing = db.couples.find(c => c.code === code);
  if (existing) {
    return res.json({ success: false, message: '该情侣码已被使用' });
  }

  // 检查用户是否已配对
  const alreadyPaired = db.couples.find(c => c.userA === userId || c.userB === userId);
  if (alreadyPaired) {
    return res.json({ success: false, message: '你已经配对过了' });
  }

  const couple = {
    id: genId(),
    code,
    userA: role === 'A' ? userId : '',
    userA_name: role === 'A' ? '史皇帝' : '',
    userA_avatar: role === 'A' ? '👑' : '',
    userB: role === 'B' ? userId : '',
    userB_name: role === 'B' ? '宝贝' : '',
    userB_avatar: role === 'B' ? '💕' : '',
    createTime: new Date().toISOString()
  };

  db.couples.push(couple);
  writeDB(db);

  res.json({ success: true, data: couple });
});

// 加入配对
app.put('/api/couples/join', (req, res) => {
  const { code, userId, role } = req.body;
  if (!code || !userId || !role) {
    return res.json({ success: false, message: '参数不完整' });
  }

  const db = readDB();
  const couple = db.couples.find(c => c.code === code);

  if (!couple) {
    return res.json({ success: false, message: '未找到该情侣码' });
  }

  // 检查用户是否已配对
  const alreadyPaired = db.couples.find(c => c.userA === userId || c.userB === userId);
  if (alreadyPaired) {
    return res.json({ success: false, message: '你已经配对过了' });
  }

  // 检查角色是否被占用
  const targetField = role === 'A' ? 'userA' : 'userB';
  if (couple[targetField]) {
    return res.json({ success: false, message: '该角色已被占用' });
  }

  // 加入
  couple[targetField] = userId;
  couple[role === 'A' ? 'userA_name' : 'userB_name'] = role === 'A' ? '史皇帝' : '宝贝';
  couple[role === 'A' ? 'userA_avatar' : 'userB_avatar'] = role === 'A' ? '👑' : '💕';

  writeDB(db);
  res.json({ success: true, data: couple });
});

// 解除配对
app.delete('/api/couples/:id', (req, res) => {
  const db = readDB();
  const idx = db.couples.findIndex(c => c.id === req.params.id);
  if (idx === -1) {
    return res.json({ success: false, message: '未找到配对' });
  }

  const couple = db.couples[idx];
  // 同时删除相关通知
  db.notices = db.notices.filter(n => n.coupleCode !== couple.code);
  db.couples.splice(idx, 1);

  writeDB(db);
  res.json({ success: true });
});

/* ===== 消息通知 ===== */

// 获取通知
app.get('/api/notices', (req, res) => {
  const { userId, coupleCode, since } = req.query;
  const db = readDB();

  let notices = db.notices;

  if (coupleCode) {
    notices = notices.filter(n => n.coupleCode === coupleCode);
  }

  if (userId) {
    notices = notices.filter(n => n.toUser === userId || n.fromUser === userId);
  }

  // 按时间降序
  notices.sort((a, b) => new Date(b.createTime) - new Date(a.createTime));

  // 最多返回50条
  notices = notices.slice(0, 50);

  res.json({ success: true, data: notices });
});

// 发送通知
app.post('/api/notices', (req, res) => {
  const { coupleCode, fromUser, toUser, fromName, fromRole, voucherType, img, title, action, message } = req.body;

  if (!coupleCode || !fromUser) {
    return res.json({ success: false, message: '参数不完整' });
  }

  const db = readDB();

  const notice = {
    id: genId(),
    coupleCode,
    fromUser,
    toUser: toUser || '',
    fromName: fromName || '',
    fromRole: fromRole || '',
    type: 'voucher',
    voucherType: voucherType || '',
    img: img || '',
    title: title || '',
    action: action || '使用券券',
    message: message || '',
    timeStr: new Date().toLocaleString('zh-CN', { hour12: false }).replace(/\//g, '-'),
    read: false,
    createTime: new Date().toISOString()
  };

  db.notices.push(notice);
  writeDB(db);

  res.json({ success: true, data: notice });
});

// 标记已读
app.put('/api/notices/:id/read', (req, res) => {
  const db = readDB();
  const notice = db.notices.find(n => n.id === req.params.id);
  if (notice) {
    notice.read = true;
    writeDB(db);
  }
  res.json({ success: true });
});

// 全部标记已读
app.put('/api/notices/read-all', (req, res) => {
  const { userId } = req.body;
  const db = readDB();

  db.notices.forEach(n => {
    if (n.toUser === userId || !userId) {
      n.read = true;
    }
  });

  writeDB(db);
  res.json({ success: true });
});

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => {
  console.log(`服务器运行在端口 ${PORT}`);
});
