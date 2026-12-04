const BUCKET = 'postcard-chat';
const MAX_IMAGE_BYTES = 2 * 1024 * 1024;
const CLIENT_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const OBJECT_PATH = /^[0-9a-f-]{36}\/(?:front|back)\.jpg$/;
const CURSOR = /^(?:0|[1-9]\d{0,18})$/;

export function newClientId() {
  if (typeof crypto.randomUUID === 'function') return crypto.randomUUID();

  const bytes = crypto.getRandomValues(new Uint8Array(16));
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
  return [hex.slice(0, 8), hex.slice(8, 12), hex.slice(12, 16), hex.slice(16, 20), hex.slice(20)].join('-');
}

function requireClientId(id) {
  if (typeof id !== 'string' || !CLIENT_ID.test(id)) {
    throw new TypeError('A v4 UUID is required for the outgoing message.');
  }
}

function requireCursor(id) {
  if (typeof id !== 'string' || !CURSOR.test(id) || (id.length === 19 && id > '9223372036854775807')) {
    throw new TypeError('The message cursor must be a decimal string.');
  }
}

function resultData(result) {
  if (result.error) {
    if (result.error instanceof Error) throw result.error;
    const error = new Error(result.error.message || 'CloudBase request failed.', { cause: result.error });
    error.code = result.error.code;
    throw error;
  }
  return result.data;
}

function requireJpeg(image) {
  if (!(image instanceof Blob) || !image.size || image.type !== 'image/jpeg') {
    throw new Error('CHAT_IMAGE_UNSUPPORTED');
  }
  if (image.size > MAX_IMAGE_BYTES) throw new Error('CHAT_IMAGE_TOO_LARGE');
}

export function createChatApi(app) {
  // v3 文档里 auth 是属性（app.auth），旧版本是函数（app.auth()），两种都兼容
  const auth = typeof app.auth === 'function' ? app.auth() : app.auth;
  const db = app.rdb();
  const storage = app.storage.from(BUCKET);

  async function rpc(name, params = {}) {
    return resultData(await db.rpc('postcard_chat_' + name, params));
  }

  function sendMessage(clientId, kind, text, card = null) {
    return rpc('send', { p_client_id: clientId, p_kind: kind, p_body: text, p_card: card });
  }

  async function upload(path, image) {
    resultData(await storage.upload(path, image, { contentType: 'image/jpeg', upsert: false }));
  }

  async function sendMedia({ clientId, kind, front, back, text, card, onPhase }) {
    requireClientId(clientId);
    requireJpeg(front);
    if (back) requireJpeg(back);

    onPhase?.('uploading');
    const paths = await rpc('prepare', {
      p_client_id: clientId,
      p_kind: kind,
      p_has_back: Boolean(back),
    });
    if (!paths.frontUploaded) await upload(paths.front, front);
    if (back && !paths.backUploaded) await upload(paths.back, back);

    onPhase?.('sending');
    return sendMessage(clientId, kind, text, card);
  }

  return {
    async isSignedIn() {
      const data = resultData(await auth.getSession());
      return Boolean(data?.session);
    },

    async signIn({ username, password }) {
      resultData(await auth.signInWithPassword({ username: username.trim(), password }));
      return rpc('overview');
    },

    async signOut() {
      resultData(await auth.signOut());
    },

    getOverview() {
      return rpc('overview');
    },

    getProfileAvatars() {
      return rpc('profile_avatars');
    },

    updateProfile({ name, changeAvatar = false, avatarJpeg = null }) {
      return rpc('update_profile', {
        p_name: name,
        p_change_avatar: changeAvatar,
        p_avatar_jpeg: avatarJpeg,
      });
    },

    requestFriend(code) {
      return rpc('request', { p_code: code });
    },

    respondToFriendRequest(accept) {
      return rpc('respond', { p_accept: accept });
    },

    listMessages({ before = null, after = null, limit = 30 } = {}) {
      if (before !== null) requireCursor(before);
      if (after !== null) requireCursor(after);
      if (before !== null && after !== null) throw new TypeError('Use one message cursor at a time.');
      return rpc('messages', { p_before: before, p_after: after, p_limit: limit });
    },

    markRead(id) {
      requireCursor(id);
      return rpc('mark_read', { p_id: id });
    },

    sendText({ clientId, text }) {
      requireClientId(clientId);
      return sendMessage(clientId, 'text', text);
    },

    sendPhoto({ clientId, image, text = '', onPhase }) {
      return sendMedia({ clientId, kind: 'photo', front: image, text, onPhase });
    },

    sendPostcard({
      clientId, front, back = null, ratio, title = '', note = '', place = '', date = '', text = '', onPhase,
    }) {
      if (!Number.isFinite(ratio) || ratio < 0.05 || ratio > 20) {
        throw new Error('CHAT_INVALID_POSTCARD');
      }
      return sendMedia({
        clientId,
        kind: 'postcard',
        front,
        back,
        text,
        card: { title, note, place, date, ratio },
        onPhase,
      });
    },

    async downloadImage(path) {
      if (typeof path !== 'string' || !OBJECT_PATH.test(path)) {
        throw new TypeError('Use an attachment reference from the message.');
      }
      return resultData(await storage.download(path));
    },
  };
}
