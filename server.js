const express = require('express');
const cors = require('cors');
const { Pool } = require('pg');

const app = express();
app.use(cors());
app.use(express.json());

// PostgreSQL 连接
const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: process.env.DATABASE_URL ? { rejectUnauthorized: false } : false
});

// 初始化数据库表
async function initDB() {
  const client = await pool.connect();
  try {
    await client.query(`
      CREATE TABLE IF NOT EXISTS couples (
        id SERIAL PRIMARY KEY,
        code VARCHAR(50) UNIQUE NOT NULL,
        usera VARCHAR(100) DEFAULT '',
        usera_name VARCHAR(50) DEFAULT '',
        usera_avatar VARCHAR(20) DEFAULT '',
        userb VARCHAR(100) DEFAULT '',
        userb_name VARCHAR(50) DEFAULT '',
        userb_avatar VARCHAR(20) DEFAULT '',
        createtime TIMESTAMP DEFAULT NOW()
      );
    `);

    await client.query(`
      CREATE TABLE IF NOT EXISTS notices (
        id SERIAL PRIMARY KEY,
        couplecode VARCHAR(50) NOT NULL,
        fromuser VARCHAR(100) NOT NULL,
        touser VARCHAR(100) DEFAULT '',
        fromname VARCHAR(50) DEFAULT '',
        fromrole VARCHAR(10) DEFAULT '',
        type VARCHAR(20) DEFAULT 'voucher',
        vouchertype VARCHAR(30) DEFAULT '',
        img VARCHAR(20) DEFAULT '',
        title VARCHAR(100) DEFAULT '',
        action VARCHAR(50) DEFAULT '',
        message TEXT DEFAULT '',
        timestr VARCHAR(30) DEFAULT '',
        read BOOLEAN DEFAULT FALSE,
        createtime TIMESTAMP DEFAULT NOW()
      );
    `);

    console.log('数据库表初始化完成');
  } catch (e) {
    console.error('初始化数据库失败:', e);
  } finally {
    client.release();
  }
}

initDB();

// 生成ID
function genId() {
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
}

// 健康检查
app.get('/', (req, res) => {
  res.json({ status: 'ok', name: '卿卿我我服务器', time: new Date().toISOString() });
});

/* ===== 情侣配对 ===== */

// 查询配对
app.get('/api/couples', async (req, res) => {
  const { code, userId } = req.query;

  try {
    if (code) {
      const result = await pool.query('SELECT * FROM couples WHERE code = $1', [code]);
      const couple = result.rows[0] || null;
      if (couple) couple.code = couple.code;
      return res.json({ success: true, data: formatCouple(couple) });
    }

    if (userId) {
      const result = await pool.query(
        'SELECT * FROM couples WHERE usera = $1 OR userb = $1',
        [userId]
      );
      const couple = result.rows[0] || null;
      return res.json({ success: true, data: formatCouple(couple) });
    }

    res.json({ success: false, message: '缺少参数' });
  } catch (e) {
    console.error('查询配对失败:', e);
    res.json({ success: false, message: '服务器错误' });
  }
});

// 格式化配对数据
function formatCouple(c) {
  if (!c) return null;
  return {
    id: c.id,
    code: c.code,
    userA: c.usera,
    userA_name: c.usera_name,
    userA_avatar: c.usera_avatar,
    userB: c.userb,
    userB_name: c.userb_name,
    userB_avatar: c.userb_avatar,
    createTime: c.createtime
  };
}

// 创建配对
app.post('/api/couples', async (req, res) => {
  const { code, userId, role } = req.body;
  if (!code || !userId || !role) {
    return res.json({ success: false, message: '参数不完整' });
  }

  try {
    // 检查code是否已存在
    const existing = await pool.query('SELECT id FROM couples WHERE code = $1', [code]);
    if (existing.rows.length > 0) {
      return res.json({ success: false, message: '该情侣码已被使用' });
    }

    // 检查用户是否已配对
    const paired = await pool.query(
      'SELECT id FROM couples WHERE usera = $1 OR userb = $1',
      [userId]
    );
    if (paired.rows.length > 0) {
      return res.json({ success: false, message: '你已经配对过了' });
    }

    const userA = role === 'A' ? userId : '';
    const userA_name = role === 'A' ? '史皇帝' : '';
    const userA_avatar = role === 'A' ? '👑' : '';
    const userB = role === 'B' ? userId : '';
    const userB_name = role === 'B' ? '宝贝' : '';
    const userB_avatar = role === 'B' ? '💕' : '';

    const result = await pool.query(
      `INSERT INTO couples (code, usera, usera_name, usera_avatar, userb, userb_name, userb_avatar)
       VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING *`,
      [code, userA, userA_name, userA_avatar, userB, userB_name, userB_avatar]
    );

    res.json({ success: true, data: formatCouple(result.rows[0]) });
  } catch (e) {
    console.error('创建配对失败:', e);
    res.json({ success: false, message: '服务器错误' });
  }
});

// 加入配对
app.put('/api/couples/join', async (req, res) => {
  const { code, userId, role } = req.body;
  if (!code || !userId || !role) {
    return res.json({ success: false, message: '参数不完整' });
  }

  try {
    const result = await pool.query('SELECT * FROM couples WHERE code = $1', [code]);
    if (result.rows.length === 0) {
      return res.json({ success: false, message: '未找到该情侣码' });
    }

    const couple = result.rows[0];

    // 检查用户是否已配对
    const paired = await pool.query(
      'SELECT id FROM couples WHERE (usera = $1 OR userb = $1) AND code != $2',
      [userId, code]
    );
    if (paired.rows.length > 0) {
      return res.json({ success: false, message: '你已经配对过了' });
    }

    // 检查角色是否被占用
    const targetField = role === 'A' ? 'usera' : 'userb';
    if (couple[targetField]) {
      return res.json({ success: false, message: '该角色已被占用' });
    }

    // 加入配对
    const nameField = role === 'A' ? 'usera_name' : 'userb_name';
    const avatarField = role === 'A' ? 'usera_avatar' : 'userb_avatar';

    await pool.query(
      `UPDATE couples SET ${targetField} = $1, ${nameField} = $2, ${avatarField} = $3 WHERE code = $4`,
      [userId, role === 'A' ? '史皇帝' : '宝贝', role === 'A' ? '👑' : '💕', code]
    );

    // 查询更新后的数据
    const updated = await pool.query('SELECT * FROM couples WHERE code = $1', [code]);
    res.json({ success: true, data: formatCouple(updated.rows[0]) });
  } catch (e) {
    console.error('加入配对失败:', e);
    res.json({ success: false, message: '服务器错误' });
  }
});

// 解除配对
app.delete('/api/couples/:id', async (req, res) => {
  try {
    const couple = await pool.query('SELECT code FROM couples WHERE id = $1', [req.params.id]);
    if (couple.rows.length === 0) {
      return res.json({ success: false, message: '未找到配对' });
    }

    // 删除相关通知
    await pool.query('DELETE FROM notices WHERE couplecode = $1', [couple.rows[0].code]);
    // 删除配对
    await pool.query('DELETE FROM couples WHERE id = $1', [req.params.id]);

    res.json({ success: true });
  } catch (e) {
    console.error('删除配对失败:', e);
    res.json({ success: false, message: '服务器错误' });
  }
});

/* ===== 消息通知 ===== */

// 格式化通知
function formatNotice(n) {
  if (!n) return null;
  return {
    id: n.id,
    coupleCode: n.couplecode,
    fromUser: n.fromuser,
    toUser: n.touser,
    fromName: n.fromname,
    fromRole: n.fromrole,
    type: n.type,
    voucherType: n.vouchertype,
    img: n.img,
    title: n.title,
    action: n.action,
    message: n.message,
    timeStr: n.timestr,
    read: n.read,
    createTime: n.createtime
  };
}

// 获取通知
app.get('/api/notices', async (req, res) => {
  const { userId, coupleCode } = req.query;

  try {
    let query = 'SELECT * FROM notices WHERE 1=1';
    const params = [];
    let idx = 1;

    if (coupleCode) {
      query += ` AND couplecode = $${idx++}`;
      params.push(coupleCode);
    }

    if (userId) {
      query += ` AND (touser = $${idx} OR fromuser = $${idx})`;
      params.push(userId);
      idx++;
    }

    query += ' ORDER BY createtime DESC LIMIT 50';

    const result = await pool.query(query, params);
    const notices = result.rows.map(formatNotice);

    res.json({ success: true, data: notices });
  } catch (e) {
    console.error('获取通知失败:', e);
    res.json({ success: false, message: '服务器错误' });
  }
});

// 发送通知
app.post('/api/notices', async (req, res) => {
  const { coupleCode, fromUser, toUser, fromName, fromRole, voucherType, img, title, action, message } = req.body;

  if (!coupleCode || !fromUser) {
    return res.json({ success: false, message: '参数不完整' });
  }

  try {
    const timeStr = new Date().toLocaleString('zh-CN', { hour12: false }).replace(/\//g, '-');

    const result = await pool.query(
      `INSERT INTO notices (couplecode, fromuser, touser, fromname, fromrole, type, vouchertype, img, title, action, message, timestr)
       VALUES ($1, $2, $3, $4, $5, 'voucher', $6, $7, $8, $9, $10, $11) RETURNING *`,
      [coupleCode, fromUser, toUser || '', fromName || '', fromRole || '', voucherType || '', img || '', title || '', action || '使用券券', message || '', timeStr]
    );

    res.json({ success: true, data: formatNotice(result.rows[0]) });
  } catch (e) {
    console.error('发送通知失败:', e);
    res.json({ success: false, message: '服务器错误' });
  }
});

// 标记已读
app.put('/api/notices/:id/read', async (req, res) => {
  try {
    await pool.query('UPDATE notices SET read = TRUE WHERE id = $1', [req.params.id]);
    res.json({ success: true });
  } catch (e) {
    console.error('标记已读失败:', e);
    res.json({ success: false, message: '服务器错误' });
  }
});

// 全部标记已读
app.put('/api/notices/read-all', async (req, res) => {
  const { userId } = req.body;
  try {
    if (userId) {
      await pool.query('UPDATE notices SET read = TRUE WHERE touser = $1', [userId]);
    } else {
      await pool.query('UPDATE notices SET read = TRUE');
    }
    res.json({ success: true });
  } catch (e) {
    console.error('全部已读失败:', e);
    res.json({ success: false, message: '服务器错误' });
  }
});

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => {
  console.log(`服务器运行在端口 ${PORT}`);
});
