import { createHash } from 'node:crypto';

const PUBLIC_ORIGIN = 'https://liangmouyin.com';
const DEFAULT_EMAIL_FROM = '梁三川 <noreply@liangmouyin.com>';
const MAX_BODY = 2000;
const MAX_NICKNAME = 40;
const SESSION_MS = 12 * 60 * 60 * 1000;

function allowedOrigin(origin) {
  return origin === PUBLIC_ORIGIN || /^http:\/\/(127\.0\.0\.1|localhost):\d+$/.test(origin || '');
}

function response(data, status = 200, origin = '') {
  const headers = { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' };
  if (allowedOrigin(origin)) {
    headers['access-control-allow-origin'] = origin;
    headers['access-control-allow-methods'] = 'GET, POST, OPTIONS';
    headers['access-control-allow-headers'] = 'content-type, authorization, x-comment-voter';
    headers.vary = 'Origin';
  }
  return new Response(status === 204 ? null : JSON.stringify(data), { status, headers });
}

function pagePath(value) {
  if (typeof value !== 'string' || value.length > 300 || !/^\/[a-zA-Z0-9/_-]+\/$/.test(value)) return null;
  return value;
}

function ipKey(request, env) {
  const ip = request.headers.get('CF-Connecting-IP') || 'local-preview';
  return createHash('sha256').update(`${env.IP_SALT || 'local-only'}:${ip}`).digest('hex');
}

function voterKey(voterId, env) {
  if (!/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(voterId || '')) return null;
  return createHash('sha256').update(`${env.IP_SALT}:vote:${voterId.toLowerCase()}`).digest('hex');
}

function avatarFor(email) {
  const hash = createHash('md5').update(email.trim().toLowerCase()).digest('hex');
  return `https://www.gravatar.com/avatar/${hash}?d=identicon&s=80`;
}

async function digest(value) {
  return new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value)));
}

async function sameSecret(left, right) {
  const a = await digest(left);
  const b = await digest(right);
  let difference = 0;
  for (let i = 0; i < a.length; i++) difference |= a[i] ^ b[i];
  return difference === 0;
}

function base64url(bytes) {
  return btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

async function signingKey(secret) {
  return crypto.subtle.importKey('raw', new TextEncoder().encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign', 'verify']);
}

async function adminToken(env) {
  const expiry = Date.now() + SESSION_MS;
  const signature = await crypto.subtle.sign('HMAC', await signingKey(env.SESSION_SECRET), new TextEncoder().encode(String(expiry)));
  return `${expiry}.${base64url(new Uint8Array(signature))}`;
}

async function isAdmin(request, env) {
  if (!env.SESSION_SECRET) return false;
  const token = (request.headers.get('authorization') || '').replace(/^Bearer\s+/i, '');
  const [expiry, signature] = token.split('.');
  if (!/^\d{13}$/.test(expiry || '') || Number(expiry) < Date.now() || !/^[A-Za-z0-9_-]+$/.test(signature || '')) return false;
  const expected = await adminTokenForExpiry(env.SESSION_SECRET, expiry);
  return await sameSecret(signature, expected);
}

async function adminTokenForExpiry(secret, expiry) {
  const signature = await crypto.subtle.sign('HMAC', await signingKey(secret), new TextEncoder().encode(expiry));
  return base64url(new Uint8Array(signature));
}

function publicRow(row) {
  return {
    id: row.id,
    parentId: row.parent_id || null,
    nickname: row.nickname,
    authorUrl: row.author_url || '',
    avatarUrl: row.avatar_url,
    body: row.body,
    createdAt: row.created_at,
    isAuthor: Boolean(row.is_author),
    voteScore: Number(row.vote_score || 0),
    viewerVote: Number(row.viewer_vote || 0)
  };
}

async function jsonBody(request) {
  if (Number(request.headers.get('content-length') || 0) > 8192) return null;
  try {
    const text = await request.text();
    return text.length <= 8192 ? JSON.parse(text) : null;
  } catch { return null; }
}

async function listComments(request, env, path, origin) {
  const viewer = env.IP_SALT ? voterKey(request.headers.get('x-comment-voter'), env) : null;
  const rows = await env.DB.prepare(`SELECT c.id, c.parent_id, c.nickname, c.author_url, c.avatar_url,
    c.body, c.created_at, c.is_author, COALESCE(SUM(v.value), 0) AS vote_score,
    COALESCE(MAX(CASE WHEN v.voter_key = ? THEN v.value END), 0) AS viewer_vote
    FROM simple_comments c LEFT JOIN simple_comment_votes v ON v.comment_id = c.id
    WHERE c.page_path = ? AND c.deleted_at IS NULL
    GROUP BY c.id ORDER BY c.created_at ASC LIMIT 500`).bind(viewer || '', path).all();
  return response({ comments: rows.results.map(publicRow) }, 200, origin);
}

async function postVote(request, env, origin) {
  if (!env.IP_SALT) return response({ error: '服务尚未配置。' }, 503, origin);
  const data = await jsonBody(request);
  const id = typeof data?.id === 'string' ? data.id : '';
  const value = data?.value;
  const voter = voterKey(data?.voterId, env);
  if (!id || id.length > 128 || !voter || ![-1, 0, 1].includes(value)) {
    return response({ error: '投票数据无效。' }, 400, origin);
  }
  const comment = await env.DB.prepare('SELECT id FROM simple_comments WHERE id = ? AND deleted_at IS NULL').bind(id).first();
  if (!comment) return response({ error: '留言不存在。' }, 404, origin);
  const key = ipKey(request, env);
  const banned = await env.DB.prepare('SELECT ip_key FROM simple_banned_ips WHERE ip_key = ?').bind(key).first();
  if (banned) return response({ error: '此网络暂时无法投票。' }, 403, origin);
  const now = Date.now();
  const permitted = await env.DB.prepare('INSERT INTO simple_post_limits(ip_key, last_at) VALUES(?, ?) ON CONFLICT(ip_key) DO UPDATE SET last_at = excluded.last_at WHERE simple_post_limits.last_at < ? RETURNING last_at').bind(`vote:${key}`, now, now - 300).first();
  if (!permitted) return response({ error: '操作太频繁，请稍后再试。' }, 429, origin);
  if (value === 0) {
    await env.DB.prepare('DELETE FROM simple_comment_votes WHERE comment_id = ? AND voter_key = ?').bind(id, voter).run();
  } else {
    await env.DB.prepare('INSERT INTO simple_comment_votes(comment_id, voter_key, value, created_at) VALUES(?, ?, ?, ?) ON CONFLICT(comment_id, voter_key) DO UPDATE SET value = excluded.value, created_at = excluded.created_at').bind(id, voter, value, now).run();
  }
  const tally = await env.DB.prepare('SELECT COALESCE(SUM(value), 0) AS score FROM simple_comment_votes WHERE comment_id = ?').bind(id).first();
  return response({ voteScore: Number(tally.score), viewerVote: value }, 200, origin);
}

function escapeHtml(value) {
  return String(value).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function excerptText(value, limit) {
  const chars = Array.from(String(value || '').replace(/\s+/g, ' ').trim());
  return chars.length > limit ? `${chars.slice(0, limit).join('')}…` : chars.join('');
}

async function notifyReplyEmail(env, replyRow, parentRow, path) {
  if (!env.RESEND_API_KEY) return;
  const to = String(parentRow?.email || '').trim().toLowerCase();
  if (!to || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(to)) return;
  const replyEmail = String(replyRow?.email || '').trim().toLowerCase();
  if (replyEmail && replyEmail === to) return;

  const title = await pageTitle(path);
  const pageHref = `${PUBLIC_ORIGIN}${path}`;
  const href = `${pageHref}#comment-${replyRow.id}`;
  const from = String(env.RESEND_FROM || DEFAULT_EMAIL_FROM).trim();
  const subject = `你在《${title}》的留言收到了新回复`;
  const parentExcerpt = excerptText(parentRow.body, 160);
  const replyBody = String(replyRow.body || '').trim();
  const authorBadge = replyRow.is_author
    ? ' <span style="display:inline-block;margin:0 4px;padding:0 6px;border-radius:3px;background:#e8f0fc;color:#1c6fcf;font-size:11px;line-height:18px;vertical-align:1px;">作者</span>'
    : '';
  const authorSuffix = replyRow.is_author ? '（作者）' : '';

  const text = [
    `${replyRow.nickname}${authorSuffix}在《${title}》下回复了你：`,
    '',
    replyBody,
    '',
    `你的原留言：${parentExcerpt}`,
    '',
    `前往文章查看并回复：${href}`,
    '',
    '——',
    '此邮件由系统自动发送，点击上方链接即可回到评论区回复。'
  ].join('\n');

  const html = `<!doctype html>
<html lang="zh-CN">
<body style="margin:0;padding:24px 16px;background:#f4f8fd;color:#0f1c2e;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,'PingFang SC','Hiragino Sans GB','Microsoft YaHei',sans-serif;font-size:14.5px;line-height:1.75;">
  <div style="max-width:520px;margin:0 auto;background:#ffffff;border:1px solid #ccdaee;border-radius:6px;padding:24px 26px;">
    <p style="margin:0 0 14px;font-size:13px;color:#5a7090;">
      <strong style="color:#0f1c2e;font-weight:600;">${escapeHtml(replyRow.nickname)}</strong>${authorBadge}
      在 <a href="${escapeHtml(pageHref)}" style="color:#1c6fcf;text-decoration:none;border-bottom:1px solid #ccdaee;">《${escapeHtml(title)}》</a> 下回复了你：
    </p>
    <div style="margin:0 0 18px;color:#0f1c2e;font-size:15px;white-space:pre-wrap;word-break:break-word;">${escapeHtml(replyBody)}</div>
    <div style="margin:0 0 20px;padding:2px 0 2px 12px;border-left:2px solid #d8a125;color:#5a7090;font-size:13px;line-height:1.65;">
      你的原留言：${escapeHtml(parentExcerpt)}
    </div>
    <p style="margin:0 0 18px;">
      <a href="${escapeHtml(href)}" style="color:#1c6fcf;text-decoration:none;font-size:14px;font-weight:500;">前往文章查看并回复 →</a>
    </p>
    <p style="margin:0;padding-top:14px;border-top:1px solid #e8f0fc;color:#7a8da8;font-size:12px;line-height:1.5;">
      此邮件由系统自动发送，点击上方链接即可回到评论区回复。
    </p>
  </div>
</body>
</html>`;

  try {
    const res = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        authorization: `Bearer ${env.RESEND_API_KEY}`,
        'content-type': 'application/json'
      },
      body: JSON.stringify({ from, to: [to], subject, html, text }),
      signal: AbortSignal.timeout(8000)
    });
    if (!res.ok) {
      const detail = await res.text().catch(() => '');
      console.error(`Resend email error ${res.status}:`, detail.slice(0, 300));
    }
  } catch (error) {
    console.error('Resend email error', error?.message || error);
  }
}

async function telegramSend(env, payload) {
  const res = await fetch(`https://api.telegram.org/bot${env.TELEGRAM_BOT_TOKEN}/sendMessage`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ chat_id: env.TELEGRAM_CHAT_ID, disable_web_page_preview: true, ...payload })
  });
  const data = await res.json().catch(() => null);
  if (!res.ok || !data?.ok) throw new Error(`Telegram sendMessage ${res.status}: ${JSON.stringify(data).slice(0, 300)}`);
  return data.result;
}

function decodeEntities(value) {
  return value.replace(/&(#x[0-9a-f]+|#\d+|amp|lt|gt|quot|apos|#39);/gi, (_, code) => {
    const named = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" }[code.toLowerCase()];
    if (named) return named;
    const n = code[1].toLowerCase() === 'x' ? parseInt(code.slice(2), 16) : parseInt(code.slice(1), 10);
    return Number.isFinite(n) ? String.fromCodePoint(n) : '';
  });
}

async function pageTitle(path) {
  try {
    const res = await fetch(`${PUBLIC_ORIGIN}${path}`, { signal: AbortSignal.timeout(3000), headers: { accept: 'text/html' } });
    if (!res.ok) return path;
    const html = (await res.text()).slice(0, 50000);
    const og = html.match(/<meta\s+property="og:title"\s+content="([^"]*)"/i);
    const title = og ? og[1] : (html.match(/<title>([^<]*)<\/title>/i) || [])[1]?.replace(/\s*\|\s*(?:梁三川|梁某银)\s*$/, '');
    const clean = decodeEntities(title || '').trim();
    return clean ? Array.from(clean).slice(0, 100).join('') : path;
  } catch {
    return path;
  }
}

async function notifyTelegram(env, row, path) {
  if (!env.TELEGRAM_BOT_TOKEN || !env.TELEGRAM_CHAT_ID) return;
  const chars = Array.from(row.body.replace(/\s+/g, ' '));
  const excerpt = chars.length > 200 ? `${chars.slice(0, 200).join('')}…` : chars.join('');
  const title = await pageTitle(path);
  const href = `${PUBLIC_ORIGIN}${path}#comments`;
  let who = `<b>${escapeHtml(row.nickname)}</b>`;
  if (row.parent_id) {
    let parentNick = '';
    try {
      const parent = await env.DB.prepare('SELECT nickname FROM simple_comments WHERE id = ?').bind(row.parent_id).first();
      parentNick = String(parent?.nickname || '').trim();
    } catch (error) {
      console.error('Telegram parent lookup failed', error?.message || error);
    }
    who += parentNick ? ` 回复 <b>${escapeHtml(parentNick)}</b>` : ' 回复了';
  }
  const text = `💬 <a href="${escapeHtml(href).replace(/"/g, '&quot;')}">${escapeHtml(title)}</a>\n\n${who}：${escapeHtml(excerpt)}`;
  let sent;
  try {
    sent = await telegramSend(env, { text, parse_mode: 'HTML' });
  } catch (error) {
    console.error('Telegram notify error', error?.message || error);
    return;
  }
  if (!sent?.message_id) return console.error('Telegram notify: no message_id returned');
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      await env.DB.prepare('INSERT OR REPLACE INTO simple_telegram_messages(message_id, comment_id, created_at) VALUES(?, ?, ?)')
        .bind(sent.message_id, row.id, Date.now()).run();
      return;
    } catch (error) {
      console.error(`Telegram mapping save failed (attempt ${attempt})`, error?.message || error);
    }
  }
}

async function commentForTelegramReply(env, replyTo) {
  let commentId = null;
  try {
    const mapped = await env.DB.prepare('SELECT comment_id FROM simple_telegram_messages WHERE message_id = ?').bind(replyTo.message_id).first();
    commentId = mapped?.comment_id || null;
  } catch (error) {
    console.error('Telegram mapping lookup failed', error?.message || error);
  }
  if (!commentId) return null;
  return env.DB.prepare('SELECT id, page_path, nickname, email, body FROM simple_comments WHERE id = ? AND deleted_at IS NULL').bind(commentId).first();
}

async function telegramWebhook(request, env, ctx) {
  const ok = () => new Response('ok');
  if (!env.TELEGRAM_WEBHOOK_SECRET || !env.TELEGRAM_BOT_TOKEN || !env.TELEGRAM_CHAT_ID) return new Response('not configured', { status: 404 });
  if (!await sameSecret(request.headers.get('x-telegram-bot-api-secret-token') || '', env.TELEGRAM_WEBHOOK_SECRET)) {
    return new Response('unauthorized', { status: 401 });
  }
  let update;
  try { update = await request.json(); } catch { return ok(); }
  const message = update?.message;
  if (!message || String(message.chat?.id) !== String(env.TELEGRAM_CHAT_ID)) return ok();
  const reply = (text, extra = {}) => telegramSend(env, { text, reply_to_message_id: message.message_id, ...extra })
    .catch(error => console.error('Telegram reply error', error?.message || error));
  const body = String(message.text || '').trim();
  if (!message.reply_to_message) {
    await reply('要回复读者，请直接"回复"那条新留言通知，再输入内容。');
    return ok();
  }
  if (!body) {
    await reply('只支持文字回复。');
    return ok();
  }
  if (/^\/del(?:@lmy_blog_comments_bot)?$/i.test(body)) {
    try {
      const target = await commentForTelegramReply(env, message.reply_to_message);
      if (!target) {
        await reply('这条留言已不存在');
        return ok();
      }
      const result = await env.DB.prepare('UPDATE simple_comments SET deleted_at = ? WHERE id = ? AND deleted_at IS NULL').bind(Date.now(), target.id).run();
      await reply(result.meta?.changes ? '已删除 🗑' : '这条留言已不存在');
    } catch (error) {
      console.error('Telegram delete error', error?.message || error);
      await reply('删除失败，请稍后再试或去管理页删除。');
    }
    return ok();
  }
  if (body.length > MAX_BODY) {
    await reply(`回复太长了，请控制在 ${MAX_BODY} 字以内。`);
    return ok();
  }
  try {
    const parent = await commentForTelegramReply(env, message.reply_to_message);
    if (!parent) {
      await reply('找不到对应的留言（可能已被删除），没有发布。');
      return ok();
    }
    const now = Date.now();
    const id = crypto.randomUUID();
    const replyRow = { id, parent_id: parent.id, nickname: '梁三川', email: '', body, created_at: now, is_author: 1 };
    await env.DB.prepare('INSERT INTO simple_comments(id, page_path, parent_id, nickname, email, avatar_url, body, created_at, ip_key, is_author) VALUES(?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
      .bind(id, parent.page_path, parent.id, replyRow.nickname, '', '', body, now, 'telegram', 1).run();
    if (parent.email && ctx) ctx.waitUntil(notifyReplyEmail(env, replyRow, parent, parent.page_path));
    await reply('已回复 ✅');
  } catch (error) {
    console.error('Telegram webhook error', error?.message || error);
    await reply('回复失败，请稍后再试或去管理页回复。');
  }
  return ok();
}

async function postComment(request, env, origin, ctx) {
  if (!env.IP_SALT) return response({ error: '服务尚未配置。' }, 503, origin);
  const data = await jsonBody(request);
  if (!data || data.website) return response({ error: '留言未提交。' }, 400, origin);
  const path = pagePath(data.path);
  const nickname = String(data.nickname || '').trim();
  const email = String(data.email || '').trim();
  const body = String(data.body || '').trim();
  const parentId = data.parentId ? String(data.parentId) : null;
  const admin = await isAdmin(request, env);
  if (!path || !body || body.length > MAX_BODY || (!admin && (!nickname || nickname.length > MAX_NICKNAME || (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) || email.length > 254))) {
    return response({ error: '请检查昵称、邮箱格式和留言内容。' }, 400, origin);
  }
  let parent = null;
  if (parentId) {
    parent = await env.DB.prepare('SELECT id, nickname, email, body FROM simple_comments WHERE id = ? AND page_path = ? AND deleted_at IS NULL').bind(parentId, path).first();
    if (!parent) return response({ error: '要回复的留言不存在。' }, 400, origin);
  }
  const key = ipKey(request, env);
  const now = Date.now();
  if (!admin) {
    const banned = await env.DB.prepare('SELECT ip_key FROM simple_banned_ips WHERE ip_key = ?').bind(key).first();
    if (banned) return response({ error: '此网络暂时无法留言。' }, 403, origin);
    const permitted = await env.DB.prepare('INSERT INTO simple_post_limits(ip_key, last_at) VALUES(?, ?) ON CONFLICT(ip_key) DO UPDATE SET last_at = excluded.last_at WHERE simple_post_limits.last_at < ? RETURNING last_at').bind(key, now, now - 30_000).first();
    if (!permitted) return response({ error: '发送太频繁，请稍后再试。' }, 429, origin);
  }
  const storedEmail = admin || !email ? '' : email.toLowerCase();
  const row = {
    id: crypto.randomUUID(), parent_id: parentId, nickname: admin ? '梁三川' : nickname,
    email: storedEmail,
    avatar_url: admin || !email ? '' : avatarFor(email),
    body, created_at: now, is_author: admin ? 1 : 0
  };
  await env.DB.prepare('INSERT INTO simple_comments(id, page_path, parent_id, nickname, email, avatar_url, body, created_at, ip_key, is_author) VALUES(?, ?, ?, ?, ?, ?, ?, ?, ?, ?)').bind(row.id, path, row.parent_id, row.nickname, row.email, row.avatar_url, row.body, now, key, row.is_author).run();
  if (ctx) {
    if (!admin) ctx.waitUntil(notifyTelegram(env, row, path));
    if (parent?.email) ctx.waitUntil(notifyReplyEmail(env, row, parent, path));
  }
  return response({ comment: publicRow(row) }, 201, origin);
}

async function adminLogin(request, env, origin) {
  if (!env.ADMIN_PASSWORD || !env.SESSION_SECRET || !env.IP_SALT) return response({ error: '管理功能尚未配置。' }, 503, origin);
  const data = await jsonBody(request);
  if (!data || typeof data.password !== 'string') return response({ error: '请输入密码。' }, 400, origin);
  const key = `login:${ipKey(request, env)}`;
  const now = Date.now();
  const permitted = await env.DB.prepare('INSERT INTO simple_post_limits(ip_key, last_at) VALUES(?, ?) ON CONFLICT(ip_key) DO UPDATE SET last_at = excluded.last_at WHERE simple_post_limits.last_at < ? RETURNING last_at').bind(key, now, now - 3_000).first();
  if (!permitted) return response({ error: '请稍后再试。' }, 429, origin);
  if (!await sameSecret(data.password, env.ADMIN_PASSWORD)) return response({ error: '密码错误。' }, 401, origin);
  return response({ token: await adminToken(env), expiresAt: now + SESSION_MS }, 200, origin);
}

async function adminList(env, origin, before) {
  const cursor = Number(before) || Date.now() + 1;
  const comments = await env.DB.prepare('SELECT id, page_path, parent_id, nickname, body, created_at, ip_key, deleted_at FROM simple_comments WHERE created_at < ? ORDER BY created_at DESC LIMIT 101').bind(cursor).all();
  const bans = await env.DB.prepare('SELECT ip_key, created_at FROM simple_banned_ips ORDER BY created_at DESC LIMIT 200').all();
  const hasMore = comments.results.length > 100;
  const page = comments.results.slice(0, 100);
  return response({ comments: page, bans: bans.results, nextBefore: hasMore ? page.at(-1).created_at : null }, 200, origin);
}

async function adminNicknames(env, origin, key) {
  if (!/^[a-f0-9]{64}$/.test(key || '')) return response({ error: '网络编号无效。' }, 400, origin);
  const rows = await env.DB.prepare('SELECT nickname, COUNT(*) AS comments FROM simple_comments WHERE ip_key = ? GROUP BY nickname ORDER BY comments DESC, nickname LIMIT 101').bind(key).all();
  return response({ nicknames: rows.results.slice(0, 100), hasMore: rows.results.length > 100 }, 200, origin);
}

async function adminAction(request, env, origin) {
  const data = await jsonBody(request);
  if (!data || !['delete', 'restore', 'ban', 'unban'].includes(data.action)) return response({ error: '操作无效。' }, 400, origin);
  if (data.action === 'delete' || data.action === 'restore') {
    const id = String(data.id || '');
    if (!id || id.length > 128) return response({ error: '留言 ID 无效。' }, 400, origin);
    const result = await env.DB.prepare('UPDATE simple_comments SET deleted_at = ? WHERE id = ?').bind(data.action === 'delete' ? Date.now() : null, id).run();
    if (!result.meta.changes) return response({ error: '留言不存在。' }, 404, origin);
  } else {
    const key = String(data.ipKey || '');
    if (!/^[a-f0-9]{64}$/.test(key)) return response({ error: '网络编号无效。' }, 400, origin);
    if (data.action === 'ban') await env.DB.prepare('INSERT OR IGNORE INTO simple_banned_ips(ip_key, created_at) VALUES(?, ?)').bind(key, Date.now()).run();
    else await env.DB.prepare('DELETE FROM simple_banned_ips WHERE ip_key = ?').bind(key).run();
  }
  return response({ ok: true }, 200, origin);
}

export default {
  async fetch(request, env, ctx) {
    const origin = request.headers.get('origin') || '';
    if (origin && !allowedOrigin(origin)) return response({ error: '来源未获允许。' }, 403);
    if (request.method === 'OPTIONS') return response({}, 204, origin);
    const url = new URL(request.url);
    try {
      if (request.method === 'POST' && url.pathname === '/telegram/webhook') return telegramWebhook(request, env, ctx);
      if (request.method === 'GET' && url.pathname === '/api/health') return response({ ok: true }, 200, origin);
      if (request.method === 'GET' && url.pathname === '/api/comments') {
        const path = pagePath(url.searchParams.get('path'));
        return path ? listComments(request, env, path, origin) : response({ error: '文章地址无效。' }, 400, origin);
      }
      if (request.method === 'POST' && url.pathname === '/api/comments') return postComment(request, env, origin, ctx);
      if (request.method === 'POST' && url.pathname === '/api/comments/vote') return postVote(request, env, origin);
      if (request.method === 'POST' && url.pathname === '/api/admin/login') return adminLogin(request, env, origin);
      if (url.pathname.startsWith('/api/admin/')) {
        if (!await isAdmin(request, env)) return response({ error: '请先登录管理页。' }, 401, origin);
        if (request.method === 'GET' && url.pathname === '/api/admin/comments') return adminList(env, origin, url.searchParams.get('before'));
        if (request.method === 'GET' && url.pathname === '/api/admin/nicknames') return adminNicknames(env, origin, url.searchParams.get('ipKey'));
        if (request.method === 'POST' && url.pathname === '/api/admin/action') return adminAction(request, env, origin);
      }
      return response({ error: '地址不存在。' }, 404, origin);
    } catch (error) {
      console.error(error);
      return response({ error: '服务暂时不可用。' }, 500, origin);
    }
  }
};
