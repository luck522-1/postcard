// 模拟 CloudBase：给 chat-api.js 一个假的 app（auth / rdb / storage），按 001-chat.sql 的规则在本机演示两人聊天。
// 只用于开发和验收界面：打开网址时带上 ?chat=mock 才会启用。数据放在本浏览器的 localStorage 和 IndexedDB，
// 同一浏览器里两个标签页可以分别登录两个账号互相收发；不同设备之间不通。

const KEY = 'pcf-mock-server';
const SESSION = 'pcf-mock-session';
const BLOB_DB = 'pcf-mock-blobs';

const SEED = {
  members: [
    { slot: 1, id: 'u-1111', username: 'xiaoman', password: 'demo1234', name: '小满', code: 'MAN234' },
    { slot: 2, id: 'u-2222', username: 'aqing', password: 'demo1234', name: '阿青', code: 'QIN567' },
  ],
  connection: null,
  messages: [],
  read: {},
  drafts: {},
  seq: 0,
};

function load() {
  let s;
  try { s = JSON.parse(localStorage.getItem(KEY)) || structuredClone(SEED); } catch { s = structuredClone(SEED); }
  s.connections ||= s.connection ? [s.connection] : [];
  return s;
}
async function passwordDigest(password, salt) {
  const encoder = new TextEncoder();
  const key = await crypto.subtle.importKey('raw', encoder.encode(password), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits({
    name: 'PBKDF2', salt: encoder.encode(salt), iterations: 600000, hash: 'SHA-256',
  }, key, 256);
  return Array.from(new Uint8Array(bits), (byte) => byte.toString(16).padStart(2, '0')).join('');
}
function save(s) { localStorage.setItem(KEY, JSON.stringify(s)); }
function fail(code) { return { data: null, error: { message: code, code } }; }
function ok(data) { return { data, error: null }; }
function delay() { return new Promise((r) => setTimeout(r, 180 + Math.random() * 320)); }
function flag(name) { const f = window.__chatMockFail || {}; if (f[name]) { if (f[name] !== 'always') delete f[name]; return true; } return false; }
function uuid() {
  if (crypto.randomUUID) return crypto.randomUUID();
  const b = crypto.getRandomValues(new Uint8Array(16)); b[6] = (b[6] & 15) | 64; b[8] = (b[8] & 63) | 128;
  const x = [...b].map((v) => v.toString(16).padStart(2, '0')).join('');
  return `${x.slice(0, 8)}-${x.slice(8, 12)}-${x.slice(12, 16)}-${x.slice(16, 20)}-${x.slice(20)}`;
}

function blobDb() {
  return new Promise((res, rej) => {
    const r = indexedDB.open(BLOB_DB, 1);
    r.onupgradeneeded = () => r.result.createObjectStore('o');
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  });
}
async function blobOp(mode, fn) {
  const d = await blobDb();
  return new Promise((res, rej) => {
    const tx = d.transaction('o', mode); const q = fn(tx.objectStore('o'));
    tx.oncomplete = () => { d.close(); res(q && q.result); };
    tx.onerror = () => { d.close(); rej(tx.error); };
  });
}

function me() { return sessionStorage.getItem(SESSION); }

function oneOverview(s, uid, target) {
  const account = s.members.find((m) => m.id === uid);
  const pair = s.connections.find((c) => [c.requester,c.recipient].includes(uid) && (!target || [c.requester,c.recipient].includes(target))) || null;
  const otherId = pair ? (pair.requester === uid ? pair.recipient : pair.requester) : null;
  const other = s.members.find((m) => m.id === otherId);
  let connection = 'none', readThrough = 0, peerReadThrough = 0, unreadCount = 0;
  if (other) {
    if (pair.acceptedAt) {
      connection = 'connected';
      readThrough = s.read[uid + ':' + other.id] || 0;
      peerReadThrough = s.read[other.id + ':' + uid] || 0;
      unreadCount = s.messages.filter((m) => m.recipientId === uid && m.senderId === other.id && m.id > readThrough).length;
    } else connection = pair.requester === uid ? 'outgoing' : 'incoming';
  }
  return {
    me: { id: account.id, name: account.name, friendCode: account.code, profileVersion: account.avatarVersion ?? null },
    peer: other ? { id: other.id, name: other.name, profileVersion: connection === 'connected' ? other.avatarVersion ?? null : null } : null,
    connection, readThrough: String(readThrough), peerReadThrough: String(peerReadThrough), unreadCount,
  };
}
function overview(s, uid) {
  const result = oneOverview(s,uid,s._peer);
  result.socialVersion = 3;
  result.conversations = s.connections.filter(c => [c.requester,c.recipient].includes(uid))
    .map(c => oneOverview(s,uid,c.requester === uid ? c.recipient : c.requester))
    .map(({me,...summary}) => summary);
  return result;
}
function peerOf(s, uid) {
  const ov = oneOverview(s,uid,s._peer);
  return ov.connection === 'connected' ? ov.peer.id : null;
}
function json(m, s) {
  const d = m.kind === 'text' ? null : s.drafts[m.senderId + ':' + m.clientId];
  return {
    id: String(m.id), clientId: m.clientId, senderId: m.senderId, createdAt: m.createdAt,
    kind: m.kind, text: m.text, card: m.card, media: d ? { front: d.front, back: d.back } : null,
  };
}
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

const RPC = {
  join(s, uid, {p_name}) { s.members.find(m => m.id === uid).name = p_name.trim(); return overview(s,uid); },
  overview(s, uid) { return overview(s, uid); },
  profile_avatars(s, uid) {
    return Object.fromEntries(s.members
      .filter((m) => m.avatarJpeg && (m.id === uid || s.connections.some(c => c.acceptedAt && [c.requester,c.recipient].includes(uid) && [c.requester,c.recipient].includes(m.id))))
      .map((m) => [m.id, { version: m.avatarVersion, jpeg: m.avatarJpeg }]));
  },
  update_profile(s, uid, { p_name, p_change_avatar, p_avatar_jpeg }) {
    const name = typeof p_name === 'string' ? p_name.trim() : '';
    if (!name || Array.from(name).length > 40 || /[\u0000-\u001f\u007f]/.test(name)) throw 'CHAT_INVALID_PROFILE_NAME';
    if (typeof p_change_avatar !== 'boolean' ||
        (p_avatar_jpeg !== null && (!p_change_avatar || typeof p_avatar_jpeg !== 'string' ||
          p_avatar_jpeg.length < 8 || p_avatar_jpeg.length > 49152 || p_avatar_jpeg.length % 4 ||
          !/^\/9j\/[A-Za-z0-9+/]*={0,2}$/.test(p_avatar_jpeg)))) throw 'CHAT_INVALID_AVATAR';
    const me = s.members.find((m) => m.id === uid);
    me.name = name;
    if (p_change_avatar) {
      me.avatarJpeg = p_avatar_jpeg;
      me.avatarVersion = p_avatar_jpeg ? uuid() : null;
    }
    return overview(s, uid);
  },
  request(s, uid, { p_code }) {
    const code = String(p_code || '').trim().replace(/-/g, '').toUpperCase();
    const peer = s.members.find((m) => m.code === code);
    if (peer && peer.id === uid) throw 'CHAT_OWN_CODE';
    if (!peer) throw 'CHAT_CODE_UNKNOWN';
    if (!s.connections.some(c => [c.requester,c.recipient].includes(uid) && [c.requester,c.recipient].includes(peer.id))) s.connections.push({requester:uid,recipient:peer.id,acceptedAt:null});
    return overview(s, uid);
  },
  respond(s, uid, { p_accept }) {
    const c = s.connections.find(c => c.recipient === uid && (!s._peer || c.requester === s._peer));
    if (p_accept == null || !c || c.recipient !== uid) throw 'CHAT_REQUEST_NOT_INCOMING';
    if (c.acceptedAt) { if (p_accept) return overview(s, uid); throw 'CHAT_REQUEST_ALREADY_ACCEPTED'; }
    if (p_accept) c.acceptedAt = new Date().toISOString(); else s.connections = s.connections.filter(x => x !== c);
    return overview(s, uid);
  },
  prepare(s, uid, { p_client_id, p_kind, p_has_back }) {
    if (!peerOf(s, uid)) throw 'CHAT_FRIEND_REQUIRED';
    if (!p_client_id || !['photo', 'postcard'].includes(p_kind) || (p_kind === 'photo' && p_has_back)) throw 'CHAT_INVALID_MEDIA';
    const k = uid + ':' + p_client_id;
    let d = s.drafts[k];
    if (!d) {
      if (s.messages.some((m) => m.senderId === uid && m.clientId === p_client_id)) throw 'CHAT_RETRY_MISMATCH';
      const dir = uuid();
      d = s.drafts[k] = { peer: peerOf(s, uid), kind: p_kind, hasBack: !!p_has_back, front: dir + '/front.jpg', back: p_has_back ? dir + '/back.jpg' : null, uploaded: {} };
    } else if (d.peer !== peerOf(s, uid) || d.kind !== p_kind || d.hasBack !== !!p_has_back) throw 'CHAT_RETRY_MISMATCH';
    return { front: d.front, back: d.back, frontUploaded: !!d.uploaded[d.front], backUploaded: !!(d.back && d.uploaded[d.back]) };
  },
  send(s, uid, { p_client_id, p_kind, p_body, p_card }) {
    const peer = peerOf(s, uid);
    if (!peer) throw 'CHAT_FRIEND_REQUIRED';
    const body = String(p_body || '').trim();
    if (!p_client_id || !['text', 'photo', 'postcard'].includes(p_kind) || body.length > 500 || (p_kind === 'text' && !body)) throw 'CHAT_INVALID_MESSAGE';
    let card = null;
    if (p_kind === 'postcard') {
      if (!p_card || typeof p_card.ratio !== 'number' || p_card.ratio < 0.05 || p_card.ratio > 20) throw 'CHAT_INVALID_POSTCARD';
      if (p_card.date && !/^\d{4}\.\d{2}\.\d{2}$/.test(p_card.date)) throw 'CHAT_INVALID_POSTCARD';
      card = { title: p_card.title || '', note: p_card.note || '', place: p_card.place || '', date: p_card.date || '', ratio: p_card.ratio };
    } else if (p_card) throw 'CHAT_INVALID_MESSAGE';
    const old = s.messages.find((m) => m.senderId === uid && m.clientId === p_client_id);
    if (old) {
      if (old.recipientId !== peer || old.kind !== p_kind || old.text !== body || !same(old.card, card)) throw 'CHAT_RETRY_MISMATCH';
      return json(old, s);
    }
    const d = s.drafts[uid + ':' + p_client_id];
    if (p_kind === 'text') { if (d) throw 'CHAT_RETRY_MISMATCH'; }
    else if (!d || d.peer !== peer || d.kind !== p_kind || !d.uploaded[d.front] || (d.hasBack && !d.uploaded[d.back])) throw 'CHAT_UPLOAD_INCOMPLETE';
    const m = { id: ++s.seq, clientId: p_client_id, senderId: uid, recipientId: peer, createdAt: new Date().toISOString(), kind: p_kind, text: body, card };
    s.messages.push(m);
    return json(m, s);
  },
  messages(s, uid, { p_before, p_after, p_limit }) {
    const peer = peerOf(s, uid);
    if (!peer) throw 'CHAT_FRIEND_REQUIRED';
    const size = Math.max(1, Math.min(100, p_limit || 30));
    let list = s.messages.filter((m) => [m.senderId, m.recipientId].includes(uid) && [m.senderId, m.recipientId].includes(peer));
    let more = false;
    if (p_after != null) { list = list.filter((m) => m.id > +p_after); more = list.length > size; list = list.slice(0, size); }
    else { if (p_before != null) list = list.filter((m) => m.id < +p_before); more = list.length > size; list = list.slice(-size); }
    return { items: list.map((m) => json(m, s)), more };
  },
  mark_read(s, uid, { p_id }) {
    const m = s.messages.find((x) => x.id === +p_id);
    if (!m || m.recipientId !== uid || m.senderId !== peerOf(s, uid)) throw 'CHAT_INVALID_READ_CURSOR';
    s.read[uid + ':' + m.senderId] = Math.max(s.read[uid + ':' + m.senderId] || 0, m.id);
    return overview(s, uid);
  },
};

export function createMockApp() {
  return {
    mock: true,
    auth: (() => {
      return {
        async getSession() { await delay(); return ok({ session: me() ? { user: { id: me() } } : null }); },
        async signUp({ email, password }) {
          const salt = uuid();
          const digest = await passwordDigest(password, salt);
          const s = load();
          if (s.members.some(m => m.username === email)) return fail('AUTH_USER_EXISTS');
          const id = uuid();
          s.members.push({id,username:email,salt,digest,name:email.split('@')[0],code:uuid().replace(/-/g,'').slice(0,6).toUpperCase()});
          save(s);
          return ok({verifyOtp:async ({token}) => {
            if(token !== '123456') return fail('AUTH_INVALID_OTP');
            sessionStorage.setItem(SESSION,id); return ok({user:{id}});
          }});
        },
        async signInWithPassword({ username, email, password }) {
          await delay();
          const member = load().members.find((x) => x.username === (email || username));
          if (!member) return fail('AUTH_INVALID_CREDENTIALS');
          const matches = member.digest
            ? await passwordDigest(password, member.salt) === member.digest
            : member.password === password;
          if (!matches) return fail('AUTH_INVALID_CREDENTIALS');
          if (!member.digest && !member.slot) {
            const salt = uuid();
            const digest = await passwordDigest(password, salt);
            const s = load();
            const current = s.members.find((x) => x.id === member.id);
            if (!current) return fail('AUTH_INVALID_CREDENTIALS');
            current.salt = salt;
            current.digest = digest;
            delete current.password;
            save(s);
          }
          sessionStorage.setItem(SESSION, member.id);
          return ok({ user: { id: member.id } });
        },
        async signOut() { sessionStorage.removeItem(SESSION); return ok({}); },
      };
    })(),
    rdb() {
      return {
        async rpc(name, params) {
          await delay();
          if (flag('network')) return fail('NETWORK_ERROR');
          const uid = me();
          if (!uid) return fail('AUTH_SESSION_MISSING');
          const fn = RPC[name.replace(/^postcard_chat_(social_)?/, '')];
          const s = load();
          if (!s.members.some((m) => m.id === uid)) return fail('CHAT_ACCESS_DENIED');
          s._peer = params?.p_peer;
          try { const data = fn(s, uid, params || {}); delete s._peer; save(s); return ok(data); } catch (e) { return fail(typeof e === 'string' ? e : 'CHAT_ERROR'); }
        },
      };
    },
    storage: {
      from() {
        return {
          async upload(path, blob) {
            await delay();
            if (/front/.test(path) ? flag('uploadFront') : flag('uploadBack')) return fail('NETWORK_ERROR');
            const s = load();
            const d = Object.values(s.drafts).find((x) => x.front === path || x.back === path);
            if (!d) return fail('STORAGE_NOT_ALLOWED');
            if (d.uploaded[path]) return fail('STORAGE_EXISTS');
            await blobOp('readwrite', (o) => o.put(blob, path));
            d.uploaded[path] = true; save(s);
            return ok({ path });
          },
          async download(path) {
            await delay();
            const b = await blobOp('readonly', (o) => o.get(path));
            return b ? ok(b) : fail('STORAGE_NOT_FOUND');
          },
        };
      },
    },
  };
}

// 方便验收：把模拟服务器清空回初始状态
export function resetMockServer() { localStorage.removeItem(KEY); sessionStorage.removeItem(SESSION); }
