/* 好友 · 聊天 · 寄明信片
 * 两种模式：
 *  - 接上聊天后端（chat-live.js 给出 window.postcardChatReady）：登录、好友申请、消息和图片都走 chat-api.js，没有自动回复。
 *  - 没接后端：好友和聊天记录只存在本机（IndexedDB「postcard-friends」），好友的回复由本机模拟。
 * 只读收藏数据（postcard-gallery），从不写入。 */
(function () {
  'use strict'
  if (!window.indexedDB || !window.HTMLDialogElement) return
  // 一些手机自带浏览器内核较旧，补上用到的小方法
  if (!Element.prototype.replaceChildren) Element.prototype.replaceChildren = function () { while (this.lastChild) this.removeChild(this.lastChild); this.append.apply(this, [].filter.call(arguments, function (x) { return x != null })) }

  // ---------- 小工具 ----------
  var SVG = {
    chat: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 11.5c0 3.9-3.6 7-8 7-1.1 0-2.2-.2-3.1-.5L4 19.5l1.4-3.6C4.5 14.7 4 13.2 4 11.5c0-3.9 3.6-7 8-7s8 3.1 8 7Z"/><path d="M9.2 10.4c.5-1 2-1 2.8.1.8-1.1 2.3-1.1 2.8-.1.5 1-.4 2.2-2.8 3.6-2.4-1.4-3.3-2.6-2.8-3.6Z"/></svg>',
    back: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m15 5-7 7 7 7"/></svg>',
    plus: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg>',
    plane: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 3 3 10.4l7.2 2.9L13.6 21 21 3Z"/><path d="m10.2 13.3 4.6-4.6"/></svg>',
    card: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3.5" y="4" width="17" height="16" rx="1.5"/><path d="m6.5 16 4-4.5 3 3 2-2 2.5 3.5"/><circle cx="15.5" cy="8.5" r="1.3"/></svg>',
    up: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 19V5m-6 6 6-6 6 6"/></svg>',
    album: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="5" width="14" height="14" rx="2"/><path d="M7 3h12a2 2 0 0 1 2 2v12"/><path d="m5.5 16 3.5-4 2.5 2.5 1.5-1.5 2 3"/><circle cx="12.5" cy="9" r="1.2"/></svg>',
    flip: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 8h16m-5-5 5 5-5 5m7 3H5m5-5-5 5 5 5"/></svg>',
    clock: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3.1 2"/></svg>'
  }
  function h(tag, attrs) {
    var el = document.createElement(tag)
    if (attrs) for (var k in attrs) {
      var v = attrs[k]
      if (v == null || v === false) continue
      if (k === 'html') el.innerHTML = v
      else if (k === 'text') el.textContent = v
      else if (k === 'style' && typeof v === 'object') for (var s in v) el.style.setProperty(s, v[s])
      else if (k.slice(0, 2) === 'on') el.addEventListener(k.slice(2), v)
      else el.setAttribute(k, v === true ? '' : v)
    }
    for (var i = 2; i < arguments.length; i++) {
      var c = arguments[i]
      if (c == null || c === false) continue
      if (Array.isArray(c)) c.forEach(function (x) { if (x) el.append(x) })
      else el.append(c)
    }
    return el
  }
  function uid() { return Date.now().toString(36) + Math.random().toString(36).slice(2, 8) }
  function pad(n) { return (n < 10 ? '0' : '') + n }
  function fmtDate(t) { var d = new Date(t); return d.getFullYear() + '.' + pad(d.getMonth() + 1) + '.' + pad(d.getDate()) }
  function dayDiff(t) { var a = new Date(); a.setHours(0, 0, 0, 0); var b = new Date(t); b.setHours(0, 0, 0, 0); return Math.round((a - b) / 864e5) }
  function clock(t) { var d = new Date(t); return pad(d.getHours()) + ':' + pad(d.getMinutes()) }
  function shortTime(t) {
    var dd = dayDiff(t)
    if (dd === 0) return clock(t)
    if (dd === 1) return '昨天'
    if (dd < 7) return '周' + '日一二三四五六'[new Date(t).getDay()]
    var d = new Date(t); return (d.getMonth() + 1) + '/' + d.getDate()
  }
  function longTime(t) {
    var dd = dayDiff(t)
    var day = dd === 0 ? '今天' : dd === 1 ? '昨天' : dd < 7 ? '周' + '日一二三四五六'[new Date(t).getDay()] : fmtDate(t)
    return day + ' ' + clock(t)
  }
  // 邮戳一样的日期：今天 · 午后 14:08
  function poetic(t) {
    var d = new Date(t), h = d.getHours()
    var part = h < 5 ? '深夜' : h < 8 ? '清晨' : h < 11 ? '上午' : h < 13 ? '正午' : h < 17 ? '午后' : h < 19 ? '黄昏' : h < 23 ? '夜里' : '深夜'
    var dd = dayDiff(t)
    var day = dd === 0 ? '今天' : dd === 1 ? '昨天' : dd < 7 ? '周' + '日一二三四五六'[d.getDay()] : fmtDate(t)
    return day + ' · ' + part + ' ' + clock(t)
  }
  function toLocalInput(ts) { var d = new Date(ts); return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()) + 'T' + pad(d.getHours()) + ':' + pad(d.getMinutes()) }
  function pick(list) { return list[Math.floor(Math.random() * list.length)] }
  function wait(ms) { return new Promise(function (r) { setTimeout(r, ms) }) }
  function vibrate(ms) { try { navigator.vibrate && navigator.vibrate(ms) } catch (e) {} }
  function reduced() { return window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches }

  // ---------- 存储 ----------
  function req(r) { return new Promise(function (ok, no) { r.onsuccess = function () { ok(r.result) }; r.onerror = function () { no(r.error) } }) }
  var ownDb = null
  function db() {
    if (ownDb) return ownDb
    var r = indexedDB.open('postcard-friends', 1)
    r.onupgradeneeded = function () { r.result.createObjectStore('kv'); r.result.createObjectStore('media') }
    ownDb = req(r)
    return ownDb
  }
  function kvGet(store, key) { return db().then(function (d) { return req(d.transaction(store).objectStore(store).get(key)) }) }
  function kvPut(store, key, val) { return db().then(function (d) { var tx = d.transaction(store, 'readwrite'); tx.objectStore(store).put(val, key); return new Promise(function (ok, no) { tx.oncomplete = ok; tx.onerror = function () { no(tx.error) } }) }) }

  // 收藏册数据：只读，用完就关，不挡住应用自己的升级
  function gallery(fn) {
    return new Promise(function (ok, no) {
      var r = indexedDB.open('postcard-gallery')
      r.onerror = function () { no(r.error) }
      r.onupgradeneeded = function () { r.transaction.abort() }
      r.onsuccess = function () {
        var d = r.result
        d.onversionchange = function () { d.close() }
        Promise.resolve(fn(d)).then(function (v) { d.close(); ok(v) }, function (e) { d.close(); no(e) })
      }
    })
  }
  function gGet(d, store, key) { return req(d.transaction(store).objectStore(store).get(key)) }
  function myCards() {
    return gallery(function (d) {
      return req(d.transaction('postcards').objectStore('postcards').getAll()).then(function (list) {
        list.sort(function (a, b) { return (b.createdAt || 0) - (a.createdAt || 0) })
        return Promise.all(list.map(function (c) { return gGet(d, 'thumbs', c.id).then(function (t) { c._thumb = t; return c }) }))
      })
    }).catch(function () { return [] })
  }
  function nickname() {
    return gallery(function (d) { return gGet(d, 'gift', 'state') }).then(function (s) { return (s && s.nickname) || '我' }).catch(function () { return '我' })
  }

  // 先只读尺寸，再按目标大小解码，几千万像素的相机原图也不会一下子占满内存
  function imageSize(blob) {
    return new Promise(function (ok) {
      var u = URL.createObjectURL(blob), img = new Image()
      img.onload = function () { URL.revokeObjectURL(u); ok({ w: img.naturalWidth, h: img.naturalHeight }) }
      img.onerror = function () { URL.revokeObjectURL(u); ok(null) }
      img.src = u
    })
  }
  async function decodeSmall(blob, max) {
    var size = await imageSize(blob)
    if (!size) throw new Error('这张图片打不开，换一张试试')
    var k = Math.min(1, max / Math.max(size.w, size.h))
    if (k < 1) {
      try { return await createImageBitmap(blob, { resizeWidth: Math.round(size.w * k), resizeHeight: Math.round(size.h * k), resizeQuality: 'high' }) } catch (e) {}
    }
    try { return await createImageBitmap(blob) } catch (e) {}
    // 兜底：用 <img> 解码
    return new Promise(function (ok, no) {
      var u = URL.createObjectURL(blob), img = new Image()
      img.onload = function () { ok(img); setTimeout(function () { URL.revokeObjectURL(u) }, 0) }
      img.onerror = function () { URL.revokeObjectURL(u); no(new Error('这张图片打不开，换一张试试')) }
      img.src = u
    })
  }
  async function shrink(blob, max, rotate) {
    if (!blob) return null
    var bmp = await decodeSmall(blob, max)
    var turn = ((rotate || 0) % 360 + 360) % 360
    var sw = bmp.naturalWidth || bmp.width, sh = bmp.naturalHeight || bmp.height, k = Math.min(1, max / Math.max(sw, sh))
    var w = Math.round(sw * k), hh = Math.round(sh * k)
    var side = turn === 90 || turn === 270
    var c = document.createElement('canvas')
    c.width = side ? hh : w; c.height = side ? w : hh
    var x = c.getContext('2d')
    x.translate(c.width / 2, c.height / 2); x.rotate(turn * Math.PI / 180)
    x.drawImage(bmp, -w / 2, -hh / 2, w, hh)
    bmp.close && bmp.close()
    return new Promise(function (ok, no) { c.toBlob(function (b) { b ? ok({ blob: b, w: c.width, h: c.height }) : no(new Error('图片处理失败')) }, 'image/jpeg', 0.86) })
  }

  // 从手机相册选的照片：第一张是正面，第二张（可选）是背面
  async function albumCard(files) {
    var key = uid()
    var f = await shrink(files[0], 960, 0)
    await kvPut('media', key + ':f', f.blob)
    var hasBack = false
    if (files[1]) { var b = await shrink(files[1], 960, 0); await kvPut('media', key + ':b', b.blob); hasBack = true }
    var name = (files[0].name || '').replace(/\.[^.]+$/, '')
    if (!name || /^(IMG|VID|DSC|PXL|Screenshot|mmexport|wx_camera)[_\-\d]*/i.test(name) || /^\d[\d_\-]*$/.test(name)) name = '随手拍'
    return { key: key, title: name.slice(0, 20), note: '', place: '', date: fmtDate(files[0].lastModified || Date.now()), ratio: f.w / f.h, color: '#c9bbae', back: hasBack }
  }

  // 把收藏里的一张做成可以寄出的快照（缩小后另存，原图不动）
  async function snapshot(id) {
    var data = await gallery(async function (d) {
      var c = await gGet(d, 'postcards', id)
      if (!c) return null
      var front = await gGet(d, 'blobs', 'previews/' + id) || await gGet(d, 'thumbs', id)
      var back = c.backPath ? await gGet(d, 'blobs', c.backPath) : null
      return { c: c, front: front, back: back }
    })
    if (!data || !data.front) throw new Error('找不到这张明信片')
    var c = data.c, key = uid()
    var f = await shrink(data.front, 960, 0)
    await kvPut('media', key + ':f', f.blob)
    var hasBack = false
    if (data.back) {
      var b = await shrink(data.back, 960, c.backRotate || 0)
      if (b) { await kvPut('media', key + ':b', b.blob); hasBack = true }
    }
    return { key: key, title: c.title || '', note: c.note || '', place: c.place || '', date: fmtDate(c.createdAt || Date.now()), ratio: f.w / f.h, color: c.dominantColor || '#c9bbae', back: hasBack, src: id }
  }

  // ---------- 好友送来的明信片：现场画一张 ----------
  var SCENES = ['sunset', 'lake', 'stars', 'hills', 'sea']
  async function paintScene(scene, seed) {
    var W = 960, H = 640, c = document.createElement('canvas'); c.width = W; c.height = H
    var x = c.getContext('2d'), rnd = mulberry(seed || 7)
    function grad(stops) { var g = x.createLinearGradient(0, 0, 0, H); stops.forEach(function (s) { g.addColorStop(s[0], s[1]) }); return g }
    function ridge(y, amp, color, step) {
      x.fillStyle = color; x.beginPath(); x.moveTo(0, H)
      for (var i = 0; i <= W; i += step) x.lineTo(i, y + Math.sin(i / 90 + rnd() * 0.6) * amp * 0.4 - rnd() * amp)
      x.lineTo(W, H); x.closePath(); x.fill()
    }
    function sun(cx, cy, r, color, glow) {
      var g = x.createRadialGradient(cx, cy, r * 0.2, cx, cy, r * 3.2); g.addColorStop(0, glow); g.addColorStop(1, 'transparent')
      x.fillStyle = g; x.fillRect(0, 0, W, H); x.fillStyle = color; x.beginPath(); x.arc(cx, cy, r, 0, 7); x.fill()
    }
    if (scene === 'sunset') {
      x.fillStyle = grad([[0, '#3b3a6b'], [.45, '#c86b78'], [.72, '#f4b183'], [1, '#f7d7a8']]); x.fillRect(0, 0, W, H)
      sun(W * .62, H * .62, 46, '#fff1d0', '#ffd9a066')
      ridge(H * .7, 60, '#7a4a5f', 24); ridge(H * .8, 40, '#4c3046', 18)
    } else if (scene === 'lake') {
      x.fillStyle = grad([[0, '#9ec5df'], [.5, '#dfe9ee'], [.52, '#b9d2df'], [1, '#6d97b0']]); x.fillRect(0, 0, W, H)
      for (var i = 0; i < 7; i++) { x.fillStyle = 'rgba(255,255,255,' + (.45 + rnd() * .3) + ')'; x.beginPath(); x.ellipse(rnd() * W, 60 + rnd() * 170, 90 + rnd() * 120, 18 + rnd() * 16, 0, 0, 7); x.fill() }
      ridge(H * .5, 50, '#6f8796', 20)
      x.fillStyle = 'rgba(255,255,255,.35)'; for (var j = 0; j < 40; j++) x.fillRect(rnd() * W, H * .55 + rnd() * H * .45, 30 + rnd() * 60, 2)
    } else if (scene === 'stars') {
      x.fillStyle = grad([[0, '#0f1633'], [.6, '#2c2f5a'], [1, '#6b5b7a']]); x.fillRect(0, 0, W, H)
      for (var k = 0; k < 180; k++) { x.fillStyle = 'rgba(255,255,240,' + rnd() + ')'; var s = rnd() * 2.2; x.fillRect(rnd() * W, rnd() * H * .7, s, s) }
      sun(W * .22, H * .24, 30, '#fbf3dc', '#fbf3dc22')
      ridge(H * .78, 30, '#c9a15a', 12); ridge(H * .86, 24, '#8a6a3a', 10)
    } else if (scene === 'hills') {
      x.fillStyle = grad([[0, '#f6d9c9'], [.6, '#f3eadf'], [1, '#e9e2d2']]); x.fillRect(0, 0, W, H)
      sun(W * .74, H * .3, 40, '#f29e7f', '#f29e7f33')
      ridge(H * .55, 70, '#9fb79a', 26); ridge(H * .68, 60, '#6f9471', 22); ridge(H * .82, 40, '#486b52', 18)
    } else {
      x.fillStyle = grad([[0, '#8fd0e6'], [.5, '#d8f0f2'], [.5, '#3e9bb8'], [1, '#1d5f7e']]); x.fillRect(0, 0, W, H)
      sun(W * .3, H * .2, 34, '#fffbe8', '#fffbe855')
      x.strokeStyle = 'rgba(255,255,255,.5)'; x.lineWidth = 2
      for (var w = 0; w < 26; w++) { var yy = H * .54 + rnd() * H * .44, xx = rnd() * W; x.beginPath(); x.moveTo(xx, yy); x.quadraticCurveTo(xx + 20, yy - 6, xx + 44, yy); x.stroke() }
      x.fillStyle = '#f3e1bf'; x.beginPath(); x.moveTo(0, H); x.quadraticCurveTo(W * .5, H * .86, W, H * .94); x.lineTo(W, H); x.fill()
    }
    // 一点胶片颗粒
    var img = x.getImageData(0, 0, W, H), p = img.data
    for (var q = 0; q < p.length; q += 4) { var n = (rnd() - .5) * 14; p[q] += n; p[q + 1] += n; p[q + 2] += n }
    x.putImageData(img, 0, 0)
    return new Promise(function (ok) { c.toBlob(ok, 'image/jpeg', 0.86) })
  }
  function mulberry(a) { return function () { a |= 0; a = a + 0x6D2B79F5 | 0; var t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296 } }
  async function friendCard(scene, title, note) {
    var key = uid(), blob = await paintScene(scene, Math.floor(Math.random() * 1e9))
    await kvPut('media', key + ':f', blob)
    return { key: key, title: title, note: note, date: fmtDate(Date.now()), ratio: 1.5, color: '#c9bbae', back: false }
  }

  // ---------- 状态 ----------
  var state = null, saving = 0
  var NAMES = ['小林', '一一', '阿树', '南风', '桃子', '小舟', '木木', '阿月', '橙子', '小柚']
  var CODE_CHARS = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ'
  function makeCode() { var s = ''; for (var i = 0; i < 6; i++) s += CODE_CHARS[Math.floor(Math.random() * CODE_CHARS.length)]; return s }
  function showCode(c) { return c.slice(0, 3) + '-' + c.slice(3) }
  function save() { clearTimeout(saving); saving = setTimeout(function () { kvPut('kv', 'state', state).catch(function () {}) }, 120) }

  async function load() {
    void outboxLoad()
    if (!liveTried) { liveTried = true; await liveBoot() }
    if (state) return state
    var s = null
    try { s = await kvGet('kv', 'state') } catch (e) {}
    if (s && s.friends) {
      state = s
      hideLive()
      // 旧记录的状态换成新写法；上次没寄完就关掉了应用的，标成未寄出
      Object.keys(state.msgs).forEach(function (k) {
        state.msgs[k].forEach(function (m) {
          if (m.status === '已送达') m.status = 'sent'
          else if (m.status === '已读') m.status = 'read'
          else if (m.status === 'sending') m.status = 'failed'
        })
      })
      return state
    }
    var now = Date.now()
    state = { me: { code: makeCode() }, friends: [], msgs: {} }
    var guo = { id: 'guo', name: '老郭', hue: 350, code: 'GUO520', online: true, status: '送你收藏册的人', unread: 2 }
    var qing = { id: 'qing', name: '阿青', hue: 175, code: 'QING77', online: true, status: '在大理', unread: 0 }
    var lu = { id: 'lu', name: '小鹿', hue: 32, code: 'LU2468', online: false, status: '周末想去看海', unread: 0 }
    state.friends = [guo, qing, lu]
    try {
      var c1 = await friendCard('sunset', '给你的第一张', '愿你收藏的每一张，\n都有想再看一眼的理由。\n\n—— 老郭')
      var c2 = await friendCard('lake', '洱海的清晨', '早上六点的洱海，云低得像要掉进水里。\n给你留了一点风。')
      state.msgs.guo = [
        { id: uid(), from: 'them', type: 'text', text: '收藏册用得还顺手吗？', t: now - 2 * 36e5 },
        { id: uid(), from: 'them', type: 'card', card: c1, t: now - 2 * 36e5 + 6e4 },
        { id: uid(), from: 'them', type: 'text', text: '也寄一张你喜欢的给我看看吧 ✉️', t: now - 2 * 36e5 + 9e4 }
      ]
      state.msgs.qing = [
        { id: uid(), from: 'them', type: 'text', text: '我刚从洱海回来，拍了好多云', t: now - 26 * 36e5 },
        { id: uid(), from: 'me', type: 'text', text: '快寄我一张！', t: now - 26 * 36e5 + 12e4 },
        { id: uid(), from: 'them', type: 'card', card: c2, t: now - 25 * 36e5 }
      ]
    } catch (e) { state.msgs.guo = []; state.msgs.qing = [] }
    state.msgs.lu = [{ id: uid(), from: 'them', type: 'text', text: '周末去看海吗？🌊', t: now - 3 * 864e5 }]
    guo.unread = state.msgs.guo.filter(function (m) { return m.from === 'them' }).length
    hideLive()
    save()
    return state
  }
  // 真实模式的聊天列表挂在 state.msgs.live，但不让它被存进本机记录
  function hideLive() { Object.defineProperty(state.msgs, 'live', { value: [], writable: true, enumerable: false, configurable: true }) }
  function friend(id) { if (id === 'live') return livePeer(); return state.friends.find(function (f) { return f.id === id }) }
  function lastMsg(id) { var l = state.msgs[id] || []; return l[l.length - 1] }
  function preview(m) {
    if (!m) return '还没有聊过，寄一张明信片打个招呼吧'
    var who = m.from === 'me' ? '' : ''
    if (m.type === 'card') return who + '[明信片] ' + (m.card.title || '无题')
    if (m.type === 'sys') return m.text
    return who + m.text
  }
  function totalUnread() { if (L?.ov?.conversations) return L.ov.conversations.reduce(function (n, c) { return n + (c.unreadCount || 0) + (c.connection === 'incoming' ? 1 : 0) }, 0); if (L) return L.ov ? (L.ov.unreadCount || 0) + (L.ov.connection === 'incoming' ? 1 : 0) : 0; return state ? state.friends.reduce(function (n, f) { return n + (f.unread || 0) }, 0) : 0 }

  // ---------- 图片地址缓存 ----------
  var urls = new Map()
  function mediaUrl(key) {
    if (urls.has(key)) return urls.get(key)
    if (key.slice(0, 6) === 'cloud:') return cloudUrl(key)
    var p = kvGet('media', key).then(function (b) { return b ? URL.createObjectURL(b) : '' }).catch(function () { return '' })
    urls.set(key, p)
    return p
  }
  function setImg(img, key) { mediaUrl(key).then(function (u) { if (u) img.src = u }) }

  // ---------- 弹层基础：动画开关、返回键 ----------
  var touchDialogs = matchMedia('(pointer: coarse)')
  function openDialog(d, cls) {
    if (touchDialogs.matches) d.classList.add(cls || 'pcf-in')
    if (!d.isConnected) document.body.append(d)
    if (!d.open) {
      // Focus a control when opening; focus text fields only on user interaction.
      var initial = d.querySelector('button:not([disabled])')
      initial?.setAttribute('autofocus', '')
      d.showModal()
      initial?.removeAttribute('autofocus')
    }
    document.documentElement.classList.add('pcf-open')
    if (!touchDialogs.matches) {
      void d.offsetWidth
      requestAnimationFrame(function () { if (d.open && !d._closing) d.classList.add(cls || 'pcf-in') })
    }
  }
  function closeDialog(d, ms) {
    return new Promise(function (ok) {
      if (!d.open || d._closing) return ok()
      d._closing = true
      var instant = touchDialogs.matches || reduced()
      if (!instant) {
        d.classList.remove('pcf-in')
        if (d.classList.contains('pcf-friends')) d.classList.add('pcf-leaving')
      }
      setTimeout(function () {
        d._closing = false
        d.classList.remove('pcf-leaving')
        if (d.open) d.close()
        d.classList.remove('pcf-in')
        if (!document.querySelector('dialog.pcf-page[open],dialog.pcf-sheet[open],dialog.pcf-viewer[open]')) document.documentElement.classList.remove('pcf-open')
        d.dispatchEvent(new Event('pcf-closed'))
        ok()
      }, instant ? 0 : ms || 300)
    })
  }
  // 重画整页时，留住挂在这页上的通知和提示
  function refill(d, kids) {
    var keep = [].slice.call(d.querySelectorAll(':scope > .pcf-banner, :scope > .pcf-toast'))
    d.replaceChildren.apply(d, kids.filter(function (x) { return x != null }).concat(keep))
  }
  function guard(d, onClose) {
    d.addEventListener('cancel', function (e) { e.preventDefault(); onClose() })
  }

  // ---------- 头像 ----------
  function avatar(f, size) {
    return h('span', { class: 'pcf-avatar' + (f.online ? ' on' : ''), style: { '--h': f.hue, '--s': (size || 50) + 'px' }, 'aria-hidden': 'true' },
      f.avatar ? h('img', { src: f.avatar, alt: '', draggable: 'false' }) : Array.from(f.name || '?')[0])
  }

  // ---------- 底部导航「好友」 ----------
  var navBtn = null
  function navButton() {
    if (navBtn) return navBtn
    navBtn = h('button', { type: 'button', class: 'pcf-nav pressable press-icon', 'aria-label': '好友', onclick: function () { openFriends() } },
      h('span', { class: 'icon-wrap', html: SVG.chat }, h('i', { class: 'pcf-badge', hidden: true })),
      h('span', { text: '好友' }))
    return navBtn
  }
  function injectNav() {
    var nav = document.querySelector('.bottom-nav')
    if (!nav) return
    var btn = navButton()
    if (btn.parentNode !== nav) {
      var settings = nav.querySelector('a[href="#/settings"]')
      nav.insertBefore(btn, settings || nav.querySelector('.nav-indicator'))
    }
    nav.classList.add('pcf-five')
  }
  function updateBadge() {
    var b = navButton().querySelector('.pcf-badge'), n = totalUnread()
    var was = b.hidden
    b.hidden = !n
    b.textContent = n > 99 ? '99+' : n
    if (!was && n) { b.style.animation = 'none'; void b.offsetWidth; b.style.animation = '' }
  }

  // ---------- 详情页「寄给好友」 ----------
  function injectDetail() {
    var bar = document.querySelector('dialog.detail[open] .detail-toolbar')
    if (!bar || bar.querySelector('.pcf-send-detail')) return
    var share = bar.querySelector('button[aria-label="分享原图"]')
    var btn = h('button', { type: 'button', class: 'pcf-send-detail pressable press-icon', 'aria-label': '寄给好友', html: SVG.plane, onclick: function (e) {
      e.stopPropagation()
      var m = location.hash.match(/[?&]card=([^&#]+)/)
      if (m) openShare(decodeURIComponent(m[1]), bar.closest('dialog').querySelector('.detail-frame'))
      else toast('先打开一张明信片再寄出')
    } })
    if (share && share.nextSibling) bar.insertBefore(btn, share.nextSibling)
    else bar.append(btn)
  }

  // ---------- 好友列表页 ----------
  var friendsDlg = null
  async function openFriends() {
    await load()
    if (!friendsDlg) {
      friendsDlg = h('dialog', { class: 'pcf-page pcf-friends pcf-root', 'aria-label': '好友' })
      guard(friendsDlg, function () { closeFriends() })
    }
    renderFriends()
    if (L) livePoll(true)
    friendsDlg.classList.remove('pcf-leaving', 'pcf-pushed')
    openDialog(friendsDlg)
  }
  function closeFriends() { if (friendsDlg) closeDialog(friendsDlg, 260) }
  async function renderFriends() {
    if (!friendsDlg) return
    if (L) return renderFriendsLive()
    var me = await nickname()
    var list = state.friends.slice().sort(function (a, b) { return ((lastMsg(b) || {}).t || b.addedAt || 0) - ((lastMsg(a) || {}).t || a.addedAt || 0) })
    var scroll = friendsDlg.querySelector('.pcf-scroll'), top = scroll ? scroll.scrollTop : 0
    refill(friendsDlg, [
      h('div', { class: 'pcf-top' },
        h('button', { type: 'button', class: 'pcf-icon-btn', 'aria-label': '返回', html: SVG.back, onclick: closeFriends }),
        h('span'),
        h('button', { type: 'button', class: 'pcf-icon-btn', 'aria-label': '添加好友', html: SVG.plus, onclick: openAdd })),
      h('div', { class: 'pcf-scroll' },
        h('header', { class: 'pcf-head' }, h('h1', { text: '好友' }), h('p', { text: '把喜欢的明信片，寄给想念的人' })),
        h('div', { class: 'pcf-mycode', role: 'button', tabindex: '0', onclick: openAdd },
          h('span', { class: 'pcf-stamp' }, h('i', { text: me.slice(0, 1) })),
          h('div', null, h('b', { text: me }), h('small', { text: '我的好友码 · 点这里加好友' })),
          h('code', { text: showCode(state.me.code) })),
        h('p', { class: 'pcf-section', text: '最近' }),
        h('ul', { class: 'pcf-list' }, list.map(function (f, i) {
          var m = lastMsg(f.id)
          return h('li', { class: 'pcf-row', style: { '--i': i }, role: 'button', tabindex: '0', onclick: function () { openChat(f.id) }, onkeydown: function (e) { if (e.key === 'Enter') openChat(f.id) } },
            avatar(f, 52),
            h('div', { class: 'pcf-row-main' },
              h('div', { class: 'pcf-row-top' }, h('b', { text: f.name }), h('time', { text: m ? shortTime(m.t) : '' })),
              h('div', { class: 'pcf-row-sub' }, h('span', { text: preview(m) }), f.unread ? h('i', { class: 'pcf-count', text: f.unread }) : null)))
        })),
        h('p', { class: 'pcf-foot', text: '好友与聊天记录只保存在这台设备上，不会上传。' }))])
    var ns = friendsDlg.querySelector('.pcf-scroll'); if (ns) ns.scrollTop = top
  }

  // ---------- 聊天页 ----------
  var chatDlg = null, chatId = null, typingTimer = 0
  async function openChat(id) {
    await load()
    var f = friend(id); if (!f) return
    if (id === 'live' && L.ov.connection !== 'connected') return openFriends()
    chatId = id
    if (!chatDlg) {
      chatDlg = h('dialog', { class: 'pcf-page pcf-chat pcf-root', 'aria-label': '聊天' })
      guard(chatDlg, closeChat)
      edgeSwipe(chatDlg)
    }
    if (id !== 'live') { f.unread = 0; save() }
    updateBadge()
    quoted = null
    var draftKey = conversationDraftKey(id)
    var draft = await readConversationDraft(id, draftKey)
    if (!isCurrentConversation(id, draftKey)) return
    var input = h('input', { type: 'text', placeholder: '写给' + f.name + '的一句话…', enterkeyhint: 'send', maxlength: '500', 'aria-label': '消息',
      oninput: function () { field.classList.toggle('has-text', !!input.value.trim()); saveConversationDraft(draftKey, input.value) },
      onkeydown: function (e) { if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); sendText() } } })
    var quoteBar = h('div', { class: 'pcf-quotebar' }, h('span'),
      h('button', { type: 'button', 'aria-label': '取消引用', text: '×', onclick: function (e) { e.stopPropagation(); clearQuote(); renderMsgs(false) } }))
    var slowBtn = h('button', { type: 'button', class: 'pcf-slow', 'aria-label': '慢递：选一个到达的日子', html: SVG.clock, onpointerdown: function (event) { event.preventDefault() }, onclick: function () { openSlow() } })
    var field = h('div', { class: 'pcf-field' }, input, slowBtn, h('button', { type: 'button', class: 'pcf-send', 'aria-label': '投进邮筒', html: SVG.plane, onpointerdown: function (event) { event.preventDefault() }, onclick: sendText }))
    input.value = draft
    field.classList.toggle('has-text', !!input.value.trim())
    function fly() {
      if (reduced()) return
      var b = chatDlg.querySelector('.pcf-send')
      if (!b) return
      b.classList.remove('pcf-flown'); void b.offsetWidth; b.classList.add('pcf-flown')
    }
    function sendText() {
      var t = input.value.trim(); if (!t || !isCurrentConversation(id, draftKey) || (id === 'live' && L.selecting)) return
      var q = quoted
      input.value = ''; field.classList.remove('has-text')
      saveConversationDraft(draftKey, ''); clearQuote()
      fly()
      if (id === 'live') { liveSendText(q ? ('「' + q.text + '」\n' + t) : t); return }
      push(id, { from: 'me', type: 'text', text: t, quote: q || undefined })
      vibrate(8)
      replyTo(id, { type: 'text', text: t })
    }
    // 慢递：挑一个日子，让这句话在路上走一会儿
    function openSlow() {
      var text = input.value.trim()
      if (!text) { toast('先写一句话吧'); return }
      var chosen = 1
      var options = [
        { label: '现在就寄', note: '马上到', at: function () { return Date.now() }, tag: '现在' },
        { label: '今夜写，明早到', note: '明天 7:20 · 醒来有一封信', at: function () { return tomorrowAt(7, 20) }, tag: '明早 7:20' },
        { label: '周末到', note: weekendNote(), at: function () { return weekendAt() }, tag: '周末 10:00' },
        { label: '挑一个日子', note: '信会在那天寄到', at: null, tag: '' }
      ]
      var when = h('input', { type: 'datetime-local', class: 'pcf-slow-when', hidden: true, value: toLocalInput(tomorrowAt(7, 20)) })
      var list = h('ul', { class: 'pcf-slow-list' }, options.map(function (o, i) {
        return h('li', {
          class: 'pcf-slow-item' + (i === chosen ? ' on' : ''), role: 'button', tabindex: '0',
          onclick: function () { pick(i) },
          onkeydown: function (e) { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); pick(i) } }
        }, h('i'), h('span', { text: o.label }), h('em', { text: o.note }))
      }))
      function pick(i) {
        chosen = i
        Array.prototype.forEach.call(list.children, function (li, n) { li.classList.toggle('on', n === i) })
        when.hidden = i !== 3
      }
      function chosenAt() {
        if (chosen === 3) { var v = Date.parse(when.value); return isNaN(v) ? tomorrowAt(7, 20) : v }
        return options[chosen].at()
      }
      var go = h('button', { type: 'button', class: 'pcf-primary', text: '投进邮筒', onclick: function () {
        if (!isCurrentConversation(id, draftKey) || (id === 'live' && L.selecting)) { toast('会话已变更，请重新选择'); return }
        var at = chosenAt()
        var label = chosen === 3 ? new Date(at).toLocaleString('zh-CN', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' }) : options[chosen].tag
        dialog.closeSheet()
        if (at - Date.now() < 6e4) { sendText(); return }
        input.value = ''; field.classList.remove('has-text')
        scheduleText(id, text, at, label).then(function () {
          if (!input.value) saveConversationDraft(draftKey, '')
          toast('会在 ' + label + ' 寄到，' + humanLeft(at - Date.now()))
        }).catch(function () { input.value = text; field.classList.add('has-text'); toast('没能保存慢递，请重试') })
      } })
      var dialog = sheet('这封信，什么时候到？', h('div', { class: 'pcf-slow-body' },
        h('p', { text: '慢一点，让它落在对方最想收到的那天。' }), list, when), go)
    }
    refill(chatDlg, [
      h('div', { class: 'pcf-chat-top' },
        h('button', { type: 'button', class: 'pcf-icon-btn', 'aria-label': '返回', html: SVG.back, onclick: closeChat }),
        h('div', { class: 'pcf-who' }, avatar(f, 32), h('b', { text: f.name })),
        h('span')),
      h('div', { class: 'pcf-msgs', role: 'log', 'aria-live': 'polite' }),
      h('button', { type: 'button', class: 'pcf-jump', 'aria-label': '回到最新', onclick: function () { unseen = 0; var b = chatDlg.querySelector('.pcf-msgs'); b.scrollTo({ top: b.scrollHeight, behavior: 'smooth' }) } }, h('span'), h('i', { html: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 5v14m-6-6 6 6 6-6"/></svg>' })),
      quoteBar,
      h('div', { class: 'pcf-composer' },
        h('button', { type: 'button', class: 'pcf-icon-btn', 'aria-label': '寄明信片', html: SVG.card, onclick: function () { openPicker(id) } }),
        field)])
    unseen = 0
    paintQuote()
    setupReactions(chatDlg.querySelector('.pcf-msgs'))
    renderMsgs(false)
    if (friendsDlg && friendsDlg.open) friendsDlg.classList.add('pcf-pushed')
    openDialog(chatDlg)
    var box = chatDlg.querySelector('.pcf-msgs'); box.scrollTop = box.scrollHeight
    renderFriends()
    if (id === 'live') liveOpenChat()
  }
  function closeChat() {
    if (!chatDlg) return Promise.resolve()
    if (reactClose) reactClose()
    chatDlg.style.transform = ''
    if (friendsDlg) { friendsDlg.style.transform = ''; friendsDlg.style.removeProperty('--pcf-dim'); friendsDlg.classList.remove('pcf-pushed') }
    chatId = null
    if (L) livePoll()
    renderFriends()
    return closeDialog(chatDlg, 380)
  }
  // ---------- 慢递：把一句话寄到某个日子 ----------
  var outbox = [], outboxLoaded = false, outboxTimer = 0
  function outboxLoad() {
    if (outboxLoaded) return Promise.resolve(outbox)
    outboxLoaded = true
    return kvGet('kv', 'outbox').then(function (v) {
      outbox = Array.isArray(v) ? v : []
      startOutbox()
      return outbox
    }, function () { outbox = []; startOutbox(); return outbox })
  }
  function outboxSave() { return kvPut('kv', 'outbox', outbox).catch(function () {}) }
  function startOutbox() {
    if (outboxTimer) return
    outboxTimer = setInterval(function () { flushOutbox() }, 15e3)
    flushOutbox()
  }
  function tomorrowAt(h, m) { var d = new Date(); d.setDate(d.getDate() + 1); d.setHours(h, m, 0, 0); return d.getTime() }
  function weekendAt() {
    var d = new Date(), gap = (6 - d.getDay() + 7) % 7
    if (gap === 0 && d.getHours() >= 10) gap = 7
    d.setDate(d.getDate() + gap); d.setHours(10, 0, 0, 0); return d.getTime()
  }
  function weekendNote() { var d = new Date(weekendAt()); return '周' + '日一二三四五六'[d.getDay()] + ' ' + clock(weekendAt()) }
  function humanLeft(ms) {
    var m = Math.max(1, Math.round(ms / 6e4))
    if (m < 60) return '还有 ' + m + ' 分钟'
    var h = Math.round(m / 60)
    if (h < 24) return '还有 ' + h + ' 小时'
    return '还有 ' + Math.round(h / 24) + ' 天'
  }
  function pendingFor(fid) {
    return outbox.filter(function (x) {
      if (x.fid !== fid) return false
      // 真后端多位好友共用 live，只显示记在这位好友名下的信
      if (fid !== 'live') return true
      return isOwnedLiveLetter(x)
    })
  }
  function isOwnedLiveLetter(item) {
    return !!L?.signedIn && !!item.clientId && item.accountId === L.ov?.me?.id &&
      item.mode === L.mode && item.peerId === livePeerId()
  }
  function livePeerId() { return L && L.ov && L.ov.peer ? (L.activePeer || L.ov.peer.id) : '' }
  function onwayEl(item) {
    var left = item.deliverAt - Date.now()
    var f = friend(item.fid)
    var to = (f && f.name) || item.peerName || '对方'
    return h('div', { class: 'pcf-onway' },
      h('span', { class: 'pcf-env' }),
      h('div', null, h('b', { text: '正在飞往' + to }),
        h('small', { text: (left > 0 ? humanLeft(left) : '就快到了') + '，落到' + to + '的信箱' })),
      h('span', { class: 'pcf-route' }))
  }
  async function flushOutbox() {
    await outboxLoad()
    var now = Date.now()
    var due = outbox.filter(function (x) { return x.deliverAt <= now })
    if (!due.length) { if (outbox.length && chatDlg && chatId) renderMsgs(false); return }
    for (var i = 0; i < due.length; i++) {
      var it = due[i]
      if (it.fid === 'live') {
        if (chatId !== 'live' || !isOwnedLiveLetter(it)) continue
        if (!await liveSendText(it.text, it.clientId)) continue
      } else {
        push(it.fid, { from: 'me', type: 'text', text: it.text, t: it.deliverAt })
        vibrate(8)
        replyTo(it.fid, { type: 'text', text: it.text })
      }
      outbox = outbox.filter(function (x) { return x.id !== it.id })
      await outboxSave()
    }
    if (chatDlg && chatId) renderMsgs(false)
    renderFriends()
  }
  async function scheduleText(fid, text, at, label) {
    var f = friend(fid)
    var letter = { id: uid(), fid: fid, text: text, deliverAt: at, label: label, peerName: f ? f.name : '', createdAt: Date.now() }
    if (fid === 'live') {
      letter.peerId = livePeerId()
      letter.accountId = L.ov?.me?.id
      letter.mode = L.mode
      letter.clientId = L.newId()
    }
    await outboxLoad()
    outbox.push(letter)
    try { await kvPut('kv', 'outbox', outbox) }
    catch (error) {
      outbox = outbox.filter(function (item) { return item.id !== letter.id })
      throw error
    }
    if (chatId === fid) renderMsgs(true)
  }
  // 从屏幕左边缘往右拖，像 iPhone 一样拖回上一页
  function edgeSwipe(d) {
    var gesture
    var interactive = 'input, textarea, select, button, a, label, [contenteditable], .pcf-composer, .pcf-cardnote'

    d.addEventListener('pointerdown', function (event) {
      if (!event.isPrimary || event.clientX > 40 || event.button !== 0 ||
          event.target.closest(interactive) || d.contains(document.activeElement) &&
          document.activeElement.matches('input, textarea, [contenteditable]')) return
      gesture = { id: event.pointerId, x: event.clientX, y: event.clientY, t: event.timeStamp, dx: 0, active: false }
    })
    d.addEventListener('pointermove', function (event) {
      if (!gesture || event.pointerId !== gesture.id) return
      gesture.dx = Math.max(0, event.clientX - gesture.x)
      if (!gesture.active) {
        var dy = Math.abs(event.clientY - gesture.y)
        if (dy > 10 && dy >= gesture.dx) { reset(); return }
        if (gesture.dx < 18 || gesture.dx < dy * 1.5) return
        gesture.active = true
        d.setPointerCapture(event.pointerId)
        d.style.transition = 'none'
        if (friendsDlg) friendsDlg.style.transition = 'none'
      }
      var progress = Math.min(1, gesture.dx / d.clientWidth)
      d.style.transform = 'translateX(' + gesture.dx + 'px)'
      if (friendsDlg?.open) {
        friendsDlg.style.transform = 'translateX(' + (-26 * (1 - progress)) + '%)'
        friendsDlg.style.setProperty('--pcf-dim', (.1 * (1 - progress)).toFixed(3))
      }
    })

    function reset() {
      if (gesture?.active) {
        d.style.transform = ''
        d.style.transition = ''
        if (friendsDlg) {
          friendsDlg.style.transform = ''
          friendsDlg.style.transition = ''
          friendsDlg.style.removeProperty('--pcf-dim')
        }
      }
      gesture = null
    }

    d.addEventListener('pointerup', function (event) {
      if (!gesture || event.pointerId !== gesture.id) return
      var distance = gesture.dx
      var speed = distance / Math.max(1, event.timeStamp - gesture.t)
      var committed = gesture.active && (distance > d.clientWidth * .35 || (distance > 55 && speed > .5))
      reset()
      if (committed) closeChat()
    })
    function cancel(event) { if (gesture?.id === event.pointerId) reset() }
    d.addEventListener('pointercancel', cancel)
    d.addEventListener('lostpointercapture', cancel)
    d.addEventListener('focusin', reset)
    d.addEventListener('close', reset)
  }

  function cardEl(m, isNew) {
    var c = m.card, tall = c.ratio < 1
    var img = h('img', { alt: c.title || '明信片', decoding: 'async', draggable: 'false' })
    if (c.temp) img.src = c.temp
    else if (c.key) setImg(img, c.key + ':f')
    var sending = m.status === 'sending'
    if (c.photo) {
      // 普通照片：服务器不记比例，图片到了再按实际比例摆
      var known = L && L.ratio[c.key]
      if (known) { c.ratio = known; tall = known < 1 }
      img.addEventListener('load', function () {
        var r = img.naturalWidth / img.naturalHeight
        if (!r || Math.abs(r - c.ratio) < 0.01) return
        c.ratio = r; if (L) L.ratio[c.key] = r
        el.style.setProperty('--r', r); el.classList.toggle('tall', r < 1)
      })
    }
    var el = h('figure', { class: 'pcf-card' + (tall ? ' tall' : '') + (c.photo ? ' photo' : '') + (m.status === 'sending' ? ' is-sending' : '') + (m.status === 'failed' ? ' is-failed' : ''), role: 'button', tabindex: '0', 'aria-label': '看看「' + (c.title || '明信片') + '」', style: { '--r': c.ratio, '--ph': c.color },
      onclick: function () { if (m.status === 'failed') retry(m); else if (!sending && c.key) openViewer(m, el) } },
      h('div', { class: 'pcf-ph' }, img, c.back ? h('span', { class: 'pcf-duplex', text: '双面' }) : null,
        sending ? h('span', { class: 'pcf-sending' }, h('i'), m.phase === 'uploading' ? '正在上传…' : '正在寄出…') : null),
      c.photo ? null : h('figcaption', null, h('b', { text: c.title || '无题' }), h('small', { text: c.date })),
      c.photo ? null : h('span', { class: 'pcf-postmark', 'aria-hidden': 'true' }, m.from === 'me' ? '寄出' : '收到', h('br'), fmtDate(m.t).slice(5)))
    return el
  }
  function breaks(a, b) { return !a || !b || a.from !== b.from || a.type === 'sys' || b.type === 'sys' || Math.abs(b.t - a.t) > 5 * 6e4 || a.type === 'card' || b.type === 'card' }
  function reactBadges(m) {
    var r = m.reacts || {}, out = []
    if (r.them) out.push(h('span', { class: 'pcf-react them-r', text: r.them, 'aria-label': '对方回应 ' + r.them }))
    if (r.me) out.push(h('span', { class: 'pcf-react me-r', text: r.me, 'aria-label': '我的回应 ' + r.me }))
    return out.length ? h('span', { class: 'pcf-reacts' + (m.from === 'me' ? ' on-left' : ''), 'data-pop': m._pop ? '1' : null }, out) : null
  }
  function msgEl(m, prev, next, isNew, hint) {
    if (m.type === 'sys') return h('div', { class: 'pcf-sys', text: m.text })
    var first = breaks(prev, m), last = breaks(m, next)
    var cls = 'pcf-msg ' + m.from + (first ? ' pcf-first' : '') + (last ? ' pcf-last' : '') + (isNew ? ' pcf-new' : '') + (m.reacts && (m.reacts.me || m.reacts.them) ? ' has-react' : '')
    var extra = null
    if (m.status === 'failed') extra = h('button', { type: 'button', class: 'pcf-failed', onclick: function () { retry(m) } }, h('i', { text: '!' }), (retryFns[m.id] || m.live) ? '没有寄出，点这里重试' : '没有寄出，点这里删掉')
    var mine = m.from === 'me'
    var f = mine ? (chatId === 'live' ? liveSelf() : null) : friend(chatId)
    var face = f ? h('span', { class: 'pcf-face-slot' }, last ? avatar(f, 32) : null) : null
    var body
    if (m.type === 'card') {
      var c = cardEl(m, isNew)
      c.append(reactBadges(m) || '')
      body = h('div', { class: 'pcf-cardwrap' }, c, extra)
    } else {
      var bcls = 'pcf-bubble' + (m.status === 'sending' ? ' is-sending' : '') + ((m.text || '').length > 40 ? ' pcf-long' : '')
      body = h('div', { class: bcls })
      if (m.quote) body.append(h('span', { class: 'pcf-quote-ref' }, h('b', { text: (m.quote.name || '对方') + '：' }), h('i', { text: m.quote.text })))
      body.append(document.createTextNode(m.text || ''))
      body.append(reactBadges(m) || '')
      if (extra) body = h('div', { class: 'pcf-colwrap' }, body, extra)
    }
    var el = h('div', { class: cls, 'data-id': m.id }, mine ? [body, face] : [face, body])
    delete m._pop
    if (m.type === 'card' && hint && !extra && m.status !== 'sending') return [el, h('small', { class: 'pcf-hint ' + m.from, text: chatId === 'live' ? '轻点看大图' : '轻点看大图 · 长按可以回应' })]
    return el
  }
  var unseen = 0
  function renderMsgs(animateLast) {
    if (!chatDlg || !chatId) return
    var box = chatDlg.querySelector('.pcf-msgs'), list = state.msgs[chatId] || []
    var nodes = [], lastCard = -1
    list.forEach(function (m, i) { if (m.type === 'card') lastCard = i })
    list.forEach(function (m, i) {
      var prev = list[i - 1], next = list[i + 1]
      if (!prev || m.t - prev.t > 30 * 6e4) nodes.push(h('div', { class: 'pcf-sep', text: poetic(m.t) }))
      nodes.push.apply(nodes, [].concat(msgEl(m, prev, (!next || next.t - m.t > 30 * 6e4) ? null : next, animateLast && i === list.length - 1, i === lastCard)))
    })
    var last = list[list.length - 1]
    if (chatId === 'live' && L && L.more) nodes.unshift(h('button', { type: 'button', class: 'pcf-older', text: L.loadingOld ? '正在加载…' : '查看更早的消息', onclick: liveOlder }))
    if (last && last.from === 'me' && (last.status === 'sent' || last.status === 'read')) nodes.push(h('div', { class: 'pcf-receipt', text: last.status === 'read' ? '已读到这封信' : '信已寄到' }))
    else if (last && last.from === 'me' && last.live && last.status === 'sending' && last.type === 'text') nodes.push(h('div', { class: 'pcf-receipt', text: '正在投递…' }))
    pendingFor(chatId).forEach(function (item) { nodes.push(onwayEl(item)) })
    if (typing[chatId]) { var tf = friend(chatId); nodes.push(h('div', { class: 'pcf-msg them pcf-first pcf-last pcf-typing pcf-new' }, h('span', { class: 'pcf-face-slot' }, tf ? avatar(tf, 32) : null), h('div', { class: 'pcf-bubble' }, h('i'), h('i'), h('i')))) }
    var gap = box.scrollHeight - box.scrollTop - box.clientHeight, atBottom = gap < (chatId === 'live' ? 32 : 120)
    var keep = box.scrollTop
    box.replaceChildren.apply(box, nodes)
    if (atBottom) { unseen = 0; box.scrollTo({ top: box.scrollHeight, behavior: animateLast && !reduced() ? 'smooth' : 'auto' }) }
    else {
      box.scrollTop = keep
      if (animateLast && last && last.from === 'me') { unseen = 0; box.scrollTo({ top: box.scrollHeight, behavior: reduced() ? 'auto' : 'smooth' }) }
      else if (animateLast) unseen++
    }
    updateJump()
  }
  function updateJump() {
    if (!chatDlg) return
    var box = chatDlg.querySelector('.pcf-msgs'), j = chatDlg.querySelector('.pcf-jump')
    if (!box || !j) return
    var far = box.scrollHeight - box.scrollTop - box.clientHeight > 240
    if (!far) unseen = 0
    j.classList.toggle('on', far)
    j.querySelector('span').textContent = unseen ? unseen + ' 条新消息' : ''
    j.classList.toggle('has-new', !!unseen)
  }

  // 长按气泡或明信片：像 iMessage 一样点一个表情回应
  var REACTS = ['❤️', '👍', '😂', '😮', '🥹']
  var pressT = 0, pressAt = null, swallowClick = 0, reactClose = null
  function setupReactions(box) {
    box.addEventListener('pointerdown', function (e) {
      var t = e.target.closest('.pcf-bubble, .pcf-card'); if (!t || t.closest('.pcf-typing')) return
      var row = t.closest('.pcf-msg'); if (!row || !row.dataset.id) return
      pressAt = { x: e.clientX, y: e.clientY }
      clearTimeout(pressT)
      t.classList.add('pcf-pressing')
      var id = row.dataset.id, kind = t.classList.contains('pcf-card') ? '.pcf-card' : '.pcf-bubble', live = chatId === 'live'
      pressT = setTimeout(function () {
        // 期间聊天可能重画过，按 id 重新找到这条
        var cur = box.querySelector('[data-id="' + id + '"] ' + kind) || t
        cur.classList.remove('pcf-pressing'); pressAt = null; swallowClick = Date.now(); openReactBar(cur, id, live)
      }, 430)
    })
    function cancel(e) {
      if (!pressAt) return
      if (e.type === 'pointermove' && Math.hypot(e.clientX - pressAt.x, e.clientY - pressAt.y) < 8) return
      clearTimeout(pressT); pressAt = null
      var p = box.querySelector('.pcf-pressing'); if (p) p.classList.remove('pcf-pressing')
    }
    ;['pointermove', 'pointerup', 'pointercancel'].forEach(function (n) { box.addEventListener(n, cancel) })
    box.addEventListener('scroll', function () {
      updateJump()
      if (chatId === 'live') {
        if (box.scrollTop < 60) liveOlder()
        liveMarkRead()
      }
    }, { passive: true })
    box.addEventListener('click', function (e) {
      if (Date.now() - swallowClick < 500) { e.preventDefault(); e.stopPropagation(); return }
      if (reactClose) { e.preventDefault(); e.stopPropagation(); reactClose() }
    }, true)
    box.addEventListener('contextmenu', function (e) { if (e.target.closest('.pcf-bubble, .pcf-card')) e.preventDefault() })
  }
  function openReactBar(target, id, actionsOnly) {
    var m = (state.msgs[chatId] || []).find(function (x) { return x.id === id }); if (!m) return
    vibrate(12)
    var r = target.getBoundingClientRect(), host = chatDlg
    var shade = h('div', { class: 'pcf-shade' })
    // 被长按的那条浮到遮罩上面
    var ghost = target
    ghost.classList.add('pcf-lifted')
    var mine = m.from === 'me'
    // 真后端的消息每轮都会重建，动作执行时按 id 重新取一次
    function current() { return (state.msgs[chatId] || []).find(function (x) { return x.id === id }) || m }
    var row = actionsOnly ? null : h('div', { class: 'pcf-react-row' }, REACTS.map(function (e, i) {
      return h('button', { type: 'button', role: 'menuitem', class: m.reacts && m.reacts.me === e ? 'on' : null, style: { '--i': i }, text: e, 'aria-label': '回应 ' + e, onclick: function (ev) {
        ev.stopPropagation()
        var cur = current()
        cur.reacts = cur.reacts || {}
        cur.reacts.me = cur.reacts.me === e ? null : e
        cur._pop = true
        vibrate(8); save(); close(); renderMsgs(false)
      } })
    }))
    var acts = []
    if (m.type === 'text' && m.text) acts.push({ label: '复制', run: function () { copyText(current().text) } })
    acts.push({ label: '引用', run: function () { setQuote(current(), mine); renderMsgs(false) } })
    if (chatId !== 'live' && mine && Date.now() - m.t < 12e4) acts.push({ label: '撤回', run: function () { recall(current()) } })
    acts.push({ label: chatId === 'live' ? '仅在本机删除' : '删除', run: function () { removeLocal(current()) } })
    var actions = h('div', { class: 'pcf-react-row pcf-actions' }, acts.map(function (a) {
      return h('button', { type: 'button', role: 'menuitem', class: 'pcf-act', text: a.label, onclick: function (ev) { ev.stopPropagation(); close(); a.run() } })
    }))
    var bar = h('div', { class: 'pcf-reactbar pcf-rich' + (actionsOnly ? ' pcf-actions-only' : ''), role: 'menu' }, row, actions)
    function close() { reactClose = null; shade.classList.remove('on'); bar.classList.remove('on'); ghost.classList.remove('on'); setTimeout(function () { shade.remove(); bar.remove(); ghost.classList.remove('pcf-lifted') }, 260) }
    shade.addEventListener('click', function () { if (Date.now() - swallowClick > 450) close() })
    reactClose = close
    host.append(shade, bar)
    var bh = bar.offsetHeight || 52, bw = bar.offsetWidth || 240
    var top = r.top - bh - 10
    if (top < 70) top = r.bottom + 12
    bar.style.top = top + 'px'
    if (mine) bar.style.right = Math.max(10, innerWidth - r.right) + 'px'
    else bar.style.left = Math.max(10, Math.min(r.left, innerWidth - bw - 10)) + 'px'
    requestAnimationFrame(function () { shade.classList.add('on'); bar.classList.add('on'); ghost.classList.add('on') })
  }

  // ---------- 复制 · 引用 · 撤回 · 删除 ----------
  var quoted = null
  function copyText(text) {
    function done() { toast('已经复制好了') }
    function fallback() {
      var ta = document.createElement('textarea')
      ta.value = text
      ta.style.cssText = 'position:fixed;left:-9999px;top:0;opacity:0'
      document.body.append(ta)
      ta.select()
      var ok = false
      try { ok = document.execCommand('copy') } catch (e) {}
      ta.remove()
      if (ok) done(); else toast('没能复制，试试长按选中')
    }
    try {
      if (!navigator.clipboard) return fallback()
      navigator.clipboard.writeText(text).then(done, fallback)
    } catch (e) { fallback() }
  }
  function setQuote(m, mine) {
    quoted = {
      id: m.id,
      name: mine ? '我' : ((friend(chatId) || {}).name || '对方'),
      text: m.type === 'card' ? '[明信片] ' + ((m.card && m.card.title) || '') : String(m.text || '').slice(0, 60)
    }
    paintQuote()
  }
  function clearQuote() { quoted = null; paintQuote() }
  function paintQuote() {
    var slot = chatDlg && chatDlg.querySelector('.pcf-quotebar'); if (!slot) return
    slot.classList.toggle('on', !!quoted)
    var t = slot.querySelector('span')
    if (t) t.textContent = quoted ? '回复 ' + quoted.name + '：' + quoted.text : ''
  }
  // 真后端删不了服务端的消息，但可以在这台设备上藏起来
  var hidden = {}, hiddenLoaded = false
  function hiddenKey() { return conversationDraftKey('live').replace(/^draft:/, 'hidden:') }
  function hiddenLoad() {
    if (hiddenLoaded) return Promise.resolve()
    hiddenLoaded = true
    return kvGet('kv', 'hidden').then(function (v) { if (v && typeof v === 'object') hidden = v }, function () {}).then(function () {})
  }
  function hiddenSave() { return kvPut('kv', 'hidden', hidden).catch(function () {}) }
  function hiddenHas(id) { var k = hidden[hiddenKey()]; return !!(k && k[id]) }
  function hideOne(id) {
    var k = hiddenKey()
    if (!hidden[k]) hidden[k] = {}
    hidden[k][id] = 1
    if (/^[sp]\d/.test(id)) hidden[k][id + 't'] = 1
    hiddenSave()
  }
  function recall(m) {
    if (Date.now() - m.t > 12e4) { toast('超过两分钟，撤不回了'); return }
    clearQuote()
    m.type = 'sys'
    m.text = '你撤回了一封信'
    delete m.card
    m.reacts = null
    save(); renderMsgs(false); renderFriends()
  }
  function removeLocal(m) {
    if (chatId === 'live') {
      hideOne(m.id)
      if (L) liveBuild(false)
      return
    }
    var list = state.msgs[chatId] || []
    var i = list.indexOf(m)
    if (i >= 0) list.splice(i, 1)
    save(); renderMsgs(false); renderFriends()
  }
  function conversationDraftKey(id) {
    var account = L?.ov?.me?.id, peer = L?.ov?.peer?.id
    return id === 'live' ? 'draft:' + JSON.stringify([L?.mode, account, peer]) : 'draft:demo:' + id
  }
  function isCurrentConversation(id, key) {
    return chatId === id && conversationDraftKey(id) === key && (id !== 'live' || !!L?.ov?.peer)
  }
  async function readConversationDraft(id, key) {
    try {
      var value = await kvGet('kv', key)
      if (typeof value === 'string') return value
      // The old live draft has no recorded sender or recipient.
      return id === 'live' ? '' : (await kvGet('kv', 'drafts'))?.[id] || ''
    } catch (e) { return '' }
  }
  function saveConversationDraft(key, value) {
    kvPut('kv', key, value).catch(function () {})
  }

  function push(fid, m) {
    m.id = m.id || uid(); m.t = m.t || Date.now()
    var list = state.msgs[fid] || (state.msgs[fid] = [])
    if (m.from === 'me' && !m.status) m.status = 'sent'
    list.push(m)
    var f = friend(fid)
    if (m.from === 'them' && chatId !== fid && f) {
      f.unread = (f.unread || 0) + 1
      banner(f, preview(m))
      vibrate([10, 40, 10])
    }
    save(); updateBadge()
    if (chatId === fid) renderMsgs(true)
    renderFriends()
    return m
  }

  // ---------- 寄出：先把卡片放进聊天（发送中），处理好照片再标成已送达 ----------
  var retryFns = {}
  function sendCard(fid, pending, make, text) {
    var m = push(fid, { from: 'me', type: 'card', status: 'sending', card: pending })
    var after = text ? push(fid, { from: 'me', type: 'text', text: text, status: 'sending' }) : null
    vibrate(12)
    function run() {
      m.status = 'sending'; if (after) after.status = 'sending'
      if (chatId === fid) renderMsgs(false)
      var started = Date.now()
      return (window.__pcfFailNext ? (window.__pcfFailNext = false, Promise.reject(new Error('网络开小差了'))) : make()).then(function (card) {
        // 至少让「正在寄出」停留一小会儿，不然一闪而过看不清
        return wait(Math.max(0, 650 - (Date.now() - started))).then(function () {
          if (pending.temp) URL.revokeObjectURL(pending.temp)
          m.card = card; m.status = 'sent'; if (after) after.status = 'sent'
          delete retryFns[m.id]
          save(); if (chatId === fid) { renderMsgs(false); scrollEnd() } renderFriends()
          replyTo(fid, { type: 'card', title: card.title })
        })
      }, function (e) {
        m.status = 'failed'; if (after) after.status = 'failed'
        retryFns[m.id] = run; if (after) retryFns[after.id] = run
        save(); if (chatId === fid) { renderMsgs(false); scrollEnd() }
        toast('没能寄出：' + (e && e.message || '请稍后再试'))
      })
    }
    save()
    return run()
  }
  function scrollEnd() {
    var box = chatDlg && chatDlg.querySelector('.pcf-msgs')
    if (box) box.scrollTo({ top: box.scrollHeight, behavior: reduced() ? 'auto' : 'smooth' })
  }
  function retry(m) {
    if (m.live) { vibrate(8); liveRetry(m.cid); return }
    var fn = retryFns[m.id]
    if (fn) { vibrate(8); fn(); return }
    // 应用重开后原图已经不在内存里了，只能删掉这条
    Object.keys(state.msgs).forEach(function (k) { state.msgs[k] = state.msgs[k].filter(function (x) { return x.id !== m.id }) })
    save(); renderMsgs(false); renderFriends()
  }

  // ---------- 模拟好友回复 ----------
  var typing = {}
  var TEXT_REPLIES = ['真好呀', '哈哈哈 我也是', '下次一起去！', '好呀好呀 ✨', '收到～', '嗯嗯，我懂', '想你啦']
  var ASK_REPLIES = ['当然啦', '我想想…应该是吧', '你猜～', '必须的！']
  var CARD_REPLIES = ['「%」也太好看了吧！', '这张我要收进收藏册里 🥹', '颜色好温柔，在哪儿拍的？', '已经翻到背面看了，好喜欢', '收到啦！挂在冰箱上了']
  var GIFTS = [['sea', '傍晚的海', '海风很大，\n但心里很安静。\n寄给你一点蓝色。'], ['stars', '麦田上的星星', '今晚星星很多，\n数到第七颗的时候想到了你。'], ['hills', '路过的山坡', '下次一起去走走吧，\n这里的风是甜的。'], ['sunset', '五点半的晚霞', '晚霞只停留十分钟，\n刚好够我想起你。'], ['lake', '湖边的云', '云走得很慢，\n像是在等谁。']]
  async function replyTo(fid, what) {
    var f = friend(fid); if (!f) return
    var list = state.msgs[fid]
    await wait(700 + Math.random() * 700)
    var changed = false; list.forEach(function (x) { if (x.from === 'me' && x.status === 'sent') { x.status = 'read'; changed = true } }); if (changed) { if (chatId === fid) renderMsgs(false); save() }
    await wait(300)
    typing[fid] = true; setStatus(fid, '正在输入…'); if (chatId === fid) renderMsgs(false)
    await wait(1100 + Math.random() * 1200)
    typing[fid] = false; setStatus(fid, f.online ? '在线' : f.status)
    if (what.type === 'card') {
      var mine = list.filter(function (x) { return x.from === 'me' && x.type === 'card' }).pop()
      if (mine) { mine.reacts = mine.reacts || {}; mine.reacts.them = '❤️'; mine._pop = true; save(); if (chatId === fid) renderMsgs(false); vibrate(6); await wait(500) }
      push(fid, { from: 'them', type: 'text', text: pick(CARD_REPLIES).replace('%', what.title || '这张') })
      if (Math.random() < 0.45) {
        typing[fid] = true; setStatus(fid, '正在挑一张明信片…'); if (chatId === fid) renderMsgs(false)
        var g = pick(GIFTS), card = await friendCard(g[0], g[1], g[2] + '\n\n—— ' + f.name)
        await wait(1400)
        typing[fid] = false; setStatus(fid, f.online ? '在线' : f.status)
        push(fid, { from: 'them', type: 'text', text: '回寄你一张～' })
        await wait(500)
        push(fid, { from: 'them', type: 'card', card: card })
      }
    } else {
      var lastMine = list.filter(function (x) { return x.from === 'me' && x.type === 'text' }).pop()
      if (lastMine && Math.random() < 0.35) { lastMine.reacts = lastMine.reacts || {}; lastMine.reacts.them = pick(['👍', '😂', '❤️']); lastMine._pop = true; save(); if (chatId === fid) renderMsgs(false) }
      push(fid, { from: 'them', type: 'text', text: pick(/[?？吗呢]$/.test(what.text) ? ASK_REPLIES : TEXT_REPLIES) })
    }
  }
  function setStatus(fid, text) {
    if (chatId !== fid || !chatDlg) return
    var s = chatDlg.querySelector('.pcf-status'); if (s) s.textContent = text || ''
  }

  // ---------- 底部面板 ----------
  function sheet(title, body, foot, opts) {
    var d = h('dialog', { class: 'pcf-sheet pcf-root', 'aria-label': title })
    function close() { return closeDialog(d, 380).then(function () { d.remove() }) }
    guard(d, close)
    d.addEventListener('click', function (e) { if (e.target === d) { var r = d.getBoundingClientRect(); if (e.clientY < r.top) close() } })
    var grab = h('div', { class: 'pcf-grab', 'aria-hidden': 'true' })
    var head = h('div', { class: 'pcf-sheet-head' }, h('h2', { text: title }), h('button', { type: 'button', text: '取消', onclick: close }))
    d.append(grab, head, h('div', { class: 'pcf-sheet-body' }, body))
    if (foot) d.append(h('div', { class: 'pcf-sheet-foot' }, foot))
    // 按住顶部往下拖可以关掉
    var g = null
    ;[grab, head].forEach(function (el) {
      el.addEventListener('pointerdown', function (e) { if (e.target.closest('button')) return; g = { id: e.pointerId, y: e.clientY, t: e.timeStamp, dy: 0 }; el.setPointerCapture(e.pointerId); d.style.transition = 'none' })
      el.addEventListener('pointermove', function (e) { if (!g || g.id !== e.pointerId) return; g.dy = Math.max(0, e.clientY - g.y); d.style.transform = 'translateY(' + g.dy + 'px)' })
      function up(e) {
        if (!g || g.id !== e.pointerId) return
        var shut = g.dy > 110 || g.dy / Math.max(1, e.timeStamp - g.t) > 0.6
        g = null; d.style.transition = ''; d.style.transform = ''
        if (shut) close()
      }
      el.addEventListener('pointerup', up); el.addEventListener('pointercancel', up)
    })
    d.closeSheet = close
    openDialog(d)
    return d
  }

  // 加好友
  function openAdd() {
    var input = h('input', { class: 'pcf-input', placeholder: '例如 ABC-234', autocomplete: 'off', autocapitalize: 'characters', maxlength: '7', 'aria-label': '朋友的好友码' })
    var err = h('p', { class: 'pcf-err' }), result = h('div')
    var btn = h('button', { type: 'button', class: 'pcf-primary', text: '查找', disabled: true })
    input.addEventListener('input', function () { err.textContent = ''; btn.disabled = input.value.replace(/[^0-9a-z]/gi, '').length !== 6 })
    input.addEventListener('keydown', function (e) { if (e.key === 'Enter' && !btn.disabled) btn.click() })
    var copyBtn = h('button', { type: 'button', text: '复制', onclick: function () {
      var t = showCode(state.me.code)
      ;(navigator.clipboard ? navigator.clipboard.writeText(t) : Promise.reject()).then(function () { copyBtn.textContent = '已复制'; vibrate(8) }, function () { copyBtn.textContent = t })
    } })
    var body = h('div', null,
      h('div', { class: 'pcf-codecard' }, h('span', { class: 'pcf-stamp' }, h('i', { text: '邮' })), h('div', null, h('small', { text: '我的好友码' }), h('code', { text: showCode(state.me.code) })), copyBtn),
      h('label', { class: 'pcf-label', text: '输入朋友的好友码' }), input, err, result)
    var d = sheet('加好友', body, btn)
    btn.addEventListener('click', async function () {
      var code = input.value.replace(/[^0-9a-z]/gi, '').toUpperCase()
      if (code === state.me.code) { err.textContent = '这是你自己的好友码哦'; return }
      var have = state.friends.find(function (f) { return f.code === code })
      if (have) { err.textContent = have.name + ' 已经是你的好友了'; return }
      btn.disabled = true
      result.replaceChildren(h('div', { class: 'pcf-spin' }))
      await wait(800)
      var n = 0; for (var i = 0; i < code.length; i++) n = (n * 31 + code.charCodeAt(i)) >>> 0
      var f = { id: 'f' + uid(), name: NAMES[n % NAMES.length], hue: n % 360, code: code, online: n % 3 !== 0, status: '刚刚加入', unread: 0, addedAt: Date.now() }
      result.replaceChildren(h('div', { class: 'pcf-found' }, avatar(f, 46), h('div', null, h('b', { text: f.name }), h('small', { text: '好友码 ' + showCode(code) })),
        h('button', { type: 'button', text: '加为好友', onclick: async function () {
          state.friends.push(f); state.msgs[f.id] = []; save()
          vibrate(10)
          await d.closeSheet()
          toast('已发送好友申请')
          renderFriends()
          await wait(1800)
          push(f.id, { from: 'them', type: 'sys', text: '你们已经是好友了，寄一张明信片打个招呼吧' })
          push(f.id, { from: 'them', type: 'text', text: '你好呀，我是' + f.name + ' 👋' })
        } })))
      btn.disabled = false
    })
  }

  // 在聊天里挑一张寄出
  async function openPicker(fid) {
    var cards = await myCards()
    var chosen = null
    var grid = h('div', { class: 'pcf-grid' })
    var sendBtn = h('button', { type: 'button', class: 'pcf-primary', text: '寄出', disabled: true })
    var note = h('input', { class: 'pcf-input', placeholder: '附一句话（可不写）', maxlength: '200', enterkeyhint: 'send' })
    var urlsLocal = [], album = null
    var fileInput = h('input', { type: 'file', accept: 'image/*', multiple: true, hidden: true })
    var albumBtn = h('button', { type: 'button', class: 'pcf-pick pcf-album', style: { '--i': 0 }, 'aria-pressed': 'false', onclick: function () { fileInput.value = ''; fileInput.click() } },
      h('div', { class: 'pcf-ph', html: SVG.album }), h('span', { class: 'pcf-album-label', text: '从相册选' }))
    var albumPreview = null
    fileInput.addEventListener('change', async function () {
      var files = [].slice.call(fileInput.files || []).filter(function (f) { return /^image\//.test(f.type) || /\.(jpe?g|png|webp|heic|heif|gif)$/i.test(f.name) })
      if (!files.length) return
      if (files.length > 2) toast('最多选两张：第一张做正面，第二张做背面')
      album = files.slice(0, 2)
      chosen = 'album'
      grid.querySelectorAll('.pcf-pick.on').forEach(function (x) { x.classList.remove('on'); x.setAttribute('aria-pressed', 'false') })
      // 相机原图可能有几千万像素，先缩成小图再显示，不卡界面
      albumBtn.querySelector('.pcf-ph').replaceChildren(h('i', { class: 'pcf-spin' }))
      try { albumPreview = await shrink(album[0], 480, 0) } catch (e) { albumPreview = null }
      if (!albumPreview) {
        album = null; chosen = null
        albumBtn.querySelector('.pcf-ph').innerHTML = SVG.album
        albumBtn.classList.remove('on'); sendBtn.disabled = true; sendBtn.textContent = '寄出'
        toast('这张图片打不开，换一张试试')
        return
      }
      var u = albumPreview ? URL.createObjectURL(albumPreview.blob) : ''
      albumBtn.querySelector('.pcf-ph').replaceChildren(u ? h('img', { src: u, alt: '' }) : h('span', { text: '?' }), album[1] ? h('span', { class: 'pcf-duplex', text: '双面' }) : '')
      albumBtn.querySelector('.pcf-album-label').textContent = album[1] ? '正反两张' : '相册里的照片'
      albumBtn.classList.add('on'); albumBtn.setAttribute('aria-pressed', 'true'); vibrate(6)
      sendBtn.disabled = false; sendBtn.textContent = '寄给 ' + friend(fid).name
    })
    grid.append(albumBtn, fileInput)
    cards.forEach(function (c, i) {
      var u = c._thumb ? URL.createObjectURL(c._thumb) : ''
      if (u) urlsLocal.push(u)
      var b = h('button', { type: 'button', class: 'pcf-pick', style: { '--i': Math.min(i, 20), '--ph': c.dominantColor || '#ccc' }, 'aria-pressed': 'false', onclick: function () {
        grid.querySelectorAll('.pcf-pick.on').forEach(function (x) { x.classList.remove('on'); x.setAttribute('aria-pressed', 'false') })
        albumBtn.classList.remove('on')
        if (chosen === c.id) { chosen = null } else { chosen = c.id; b.classList.add('on'); b.setAttribute('aria-pressed', 'true'); vibrate(6) }
        sendBtn.disabled = !chosen
        sendBtn.textContent = chosen ? '寄给 ' + friend(fid).name : '寄出'
      } }, h('div', { class: 'pcf-ph' }, u ? h('img', { src: u, alt: '', decoding: 'async' }) : null), h('span', { text: c.title || '无题' }))
      grid.append(b)
    })
    var body = h('div', null, grid,
      cards.length ? null : h('p', { class: 'pcf-empty', text: '收藏册里还没有明信片，可以直接从手机相册选一张。' }),
      h('p', { class: 'pcf-tip', text: '从相册选两张，会做成一张双面明信片（第一张是正面）。' }),
      h('label', { class: 'pcf-label', text: '留言' }), note)
    var d = sheet('寄一张明信片', body, sendBtn)
    d.addEventListener('pcf-closed', function () { urlsLocal.forEach(URL.revokeObjectURL) })
    note.addEventListener('keydown', function (e) { if (e.key === 'Enter' && !e.isComposing && chosen) sendBtn.click() })
    sendBtn.addEventListener('click', async function () {
      if (!chosen) return
      sendBtn.disabled = true
      var picked = grid.querySelector('.pcf-pick.on'), r = picked && picked.getBoundingClientRect()
      var text = note.value.trim(), pending, make
      if (fid === 'live') {
        if (chosen === 'album' && !album[1]) {
          var one = album[0]
          await d.closeSheet()
          if (r) await flyUp(picked, r)
          liveSendPhoto(one, text)
        } else if (chosen === 'album') {
          var two = album
          await d.closeSheet()
          openCompose({ front: function () { return shrinkJpeg(two[0], 0) }, back: function () { return shrinkJpeg(two[1], 0) }, title: '', note: '', place: '', date: fmtDate(two[0].lastModified || Date.now()), text: text })
        } else {
          var cid = chosen
          await d.closeSheet()
          openCompose(collectionSource(cid, text))
        }
        return
      }
      if (chosen === 'album') {
        var files = album
        pending = { temp: albumPreview ? URL.createObjectURL(albumPreview.blob) : '', title: '随手拍', date: fmtDate(Date.now()), ratio: albumPreview ? albumPreview.w / albumPreview.h : await ratioOf(files[0]), color: '#c9bbae', back: !!files[1] }
        make = function () { return albumCard(files) }
      } else {
        var id = chosen, c = cards.find(function (x) { return x.id === id }) || {}
        pending = { temp: c._thumb ? URL.createObjectURL(c._thumb) : '', title: c.title || '无题', date: fmtDate(c.createdAt || Date.now()), ratio: c.width && c.height ? c.width / c.height : 1.5, color: c.dominantColor || '#c9bbae', back: !!c.backPath }
        make = function () { return snapshot(id) }
      }
      await d.closeSheet()
      if (r) await flyUp(picked, r)
      sendCard(fid, pending, make, text)
    })
  }
  function ratioOf(file) { return imageSize(file).then(function (s) { return s && s.h ? s.w / s.h : 1.5 }) }

  // 卡片向上飞进聊天
  function flyUp(src, r) {
    if (reduced()) return Promise.resolve()
    var c = src.cloneNode(true)
    c.classList.add('pcf-fly'); c.classList.remove('on')
    Object.assign(c.style, { left: r.left + 'px', top: r.top + 'px', width: r.width + 'px', height: r.height + 'px', margin: 0, animation: 'none' })
    topHost().append(c)
    var tx = innerWidth - r.right - 30, ty = innerHeight * 0.55 - r.top - r.height
    c.getBoundingClientRect()
    requestAnimationFrame(function () { c.style.transform = 'translate(' + tx + 'px,' + ty + 'px) rotate(8deg) scale(1.15)'; c.style.opacity = '0' })
    return wait(420).then(function () { setTimeout(function () { c.remove() }, 400) })
  }

  // 从详情页寄给好友
  async function openShare(cardId, frame) {
    await load()
    if (L) {
      if (!L.ov) { toast('先登录聊天账号', '去登录', function () { openFriends() }); return }
      if (L.ov.conversations) {
        var friends = L.ov.conversations.filter(function (c) { return c.connection === 'connected' })
        if (!friends.length) { toast('还没有好友，先加一位', '去加好友', function () { openFriends() }); return }
        var choices = h('div', { class: 'pcf-box' })
        var choose = sheet('寄给谁', choices)
        friends.forEach(function (c) {
          choices.append(h('button', { type: 'button', class: 'pcf-row pcf-recipient', onclick: async function () {
            await choose.closeSheet()
            await liveSelectPeer(c.peer.id, collectionSource(cardId, ''))
          } }, avatar(livePeer(c.peer), 44), h('b', { text: c.peer.name })))
        })
        return
      }
      if (L.ov.connection !== 'connected') { toast('还没有好友，先加一位', '去加好友', function () { openFriends() }); return }
      openCompose(collectionSource(cardId, ''))
      return
    }
    var cards = await gallery(function (d) { return gGet(d, 'postcards', cardId).then(function (c) { return c ? gGet(d, 'thumbs', cardId).then(function (t) { c._thumb = t; return c }) : null }) }).catch(function () { return null })
    if (!cards) { toast('找不到这张明信片'); return }
    var c = cards, to = null
    var thumb = c._thumb ? URL.createObjectURL(c._thumb) : ''
    var ratio = (c.width && c.height) ? c.width / c.height : 1.5
    var card = h('figure', { class: 'pcf-card' + (ratio < 1 ? ' tall' : ''), style: { '--r': ratio, '--ph': c.dominantColor || '#ccc' } },
      h('div', { class: 'pcf-ph' }, thumb ? h('img', { src: thumb, alt: '' }) : null), h('figcaption', null, h('b', { text: c.title || '无题' }), h('small', { text: fmtDate(c.createdAt || Date.now()) })))
    var sendBtn = h('button', { type: 'button', class: 'pcf-primary', text: '选一位好友', disabled: true })
    var note = h('input', { class: 'pcf-input', placeholder: '附一句话（可不写）', maxlength: '200', enterkeyhint: 'send' })
    var row = h('div', { class: 'pcf-to', role: 'listbox', 'aria-label': '寄给谁' })
    var sorted = state.friends.slice().sort(function (a, b) { return ((lastMsg(b) || {}).t || 0) - ((lastMsg(a) || {}).t || 0) })
    sorted.forEach(function (f) {
      var b = h('button', { type: 'button', role: 'option', 'aria-selected': 'false', onclick: function () {
        row.querySelectorAll('button').forEach(function (x) { x.classList.remove('on'); x.setAttribute('aria-selected', 'false') })
        to = to === f.id ? null : f.id
        if (to) { b.classList.add('on'); b.setAttribute('aria-selected', 'true'); vibrate(6) }
        sendBtn.disabled = !to; sendBtn.textContent = to ? '寄给 ' + f.name : '选一位好友'
      } }, avatar(f, 56), h('span', { text: f.name }))
      row.append(b)
    })
    row.append(h('button', { type: 'button', onclick: function () { d.closeSheet().then(function () { openFriends().then(openAdd) }) } },
      h('span', { class: 'pcf-avatar', style: { '--s': '56px', background: 'var(--surface-2)', color: 'var(--text-dim)', 'box-shadow': 'none', 'font-family': 'inherit' }, html: SVG.plus }), h('span', { text: '加好友' })))
    var body = h('div', null, h('div', { class: 'pcf-preview' }, card), h('label', { class: 'pcf-label', text: '寄给' }), row, h('label', { class: 'pcf-label', text: '留言' }), note)
    var d = sheet('寄给好友', body, sendBtn)
    d.addEventListener('pcf-closed', function () { if (thumb) URL.revokeObjectURL(thumb) })
    note.addEventListener('keydown', function (e) { if (e.key === 'Enter' && !e.isComposing && to) sendBtn.click() })
    sendBtn.addEventListener('click', async function () {
      if (!to) return
      var fid = to, f = friend(fid)
      sendBtn.disabled = true
      var text = note.value.trim()
      // 卡片飞向选中的头像，再关掉面板
      var target = row.querySelector('button.on .pcf-avatar')
      if (target && !reduced()) {
        var r = card.getBoundingClientRect(), t = target.getBoundingClientRect()
        card.style.transition = 'transform .55s cubic-bezier(.5,0,.2,1), opacity .55s ease-in'
        card.style.transform = 'translate(' + (t.left + t.width / 2 - r.left - r.width / 2) + 'px,' + (t.top + t.height / 2 - r.top - r.height / 2) + 'px) scale(.12) rotate(-20deg)'
        card.style.opacity = '0'
        await wait(520)
        if (target.animate) target.animate([{ transform: 'scale(1.06)' }, { transform: 'scale(1.22)' }, { transform: 'scale(1.06)' }], { duration: 320, easing: 'cubic-bezier(.34,1.56,.64,1)' })
        await wait(260)
      }
      await d.closeSheet()
      var pending = { temp: c._thumb ? URL.createObjectURL(c._thumb) : '', title: c.title || '无题', date: fmtDate(c.createdAt || Date.now()), ratio: ratio, color: c.dominantColor || '#c9bbae', back: !!c.backPath }
      sendCard(fid, pending, function () { return snapshot(cardId) }, text).then(function () {
        var last = (state.msgs[fid] || []).filter(function (x) { return x.type === 'card' && x.from === 'me' }).pop()
        if (last && last.status === 'sent') toast('已寄给 ' + f.name, '去聊天', function () { openFriends().then(function () { openChat(fid) }) })
      })
    })
  }

  // ---------- 看明信片 ----------
  var viewer = null
  async function openViewer(m, fromEl) {
    var c = m.card, f = friend(chatId) || {}
    var me = await nickname()
    if (!viewer) { viewer = h('dialog', { class: 'pcf-viewer pcf-root', 'aria-label': '明信片' }); guard(viewer, closeViewer) }
    var maxW = Math.min(innerWidth * 0.9, 560), maxH = innerHeight * 0.58
    var w = Math.min(maxW, maxH * c.ratio), hh = w / c.ratio
    var front = h('img', { alt: c.title || '', draggable: 'false' }); setImg(front, c.key + ':f')
    var back
    if (c.photo) back = null
    else if (c.back) { back = h('img', { alt: '背面', draggable: 'false' }); setImg(back, c.key + ':b') }
    else {
      var stampImg = h('img', { alt: '' }); setImg(stampImg, c.key + ':f')
      var from = m.from === 'me' ? me : f.name, to = m.from === 'me' ? f.name : me
      back = h('div', { class: 'pcf-paper' },
        h('div', { class: 'pcf-paper-note', text: c.note || (m.from === 'me' ? '（这张没有写留言）' : '') }),
        h('div', { class: 'pcf-paper-side' }, h('span', { class: 'pcf-stamp' }, stampImg), h('span', { class: 'pcf-postmark' }, (c.date || '').slice(0, 4), h('br'), (c.date || '').slice(5)),
          h('p', { text: 'To ' + (to || '') }), h('p', { text: c.place || '' }), h('p', { text: 'From ' + (from || '') })))
    }
    var flip = h('div', { class: 'pcf-v-flip' }, h('div', { class: 'pcf-face front' }, front), back ? h('div', { class: 'pcf-face back' }, back) : null)
    function toggle() { if (!back) return; flip.classList.toggle('flipped'); vibrate(6) }
    flip.addEventListener('click', toggle)
    var stage = h('div', { class: 'pcf-v-stage', style: { '--vw': w + 'px', '--vh': hh + 'px' } }, flip)
    viewer.style.setProperty('--vw', w + 'px'); viewer.style.setProperty('--vh', hh + 'px')
    refill(viewer, [
      h('button', { type: 'button', class: 'pcf-icon-btn pcf-v-close', 'aria-label': '关闭', html: SVG.back, onclick: closeViewer }),
      h('p', { class: 'pcf-v-from', text: (m.from === 'me' ? '寄给 ' + (f.name || '') : (f.name || '') + ' 寄来的') + ' · ' + longTime(m.t) }),
      stage,
      c.photo ? h('div', { class: 'pcf-v-title', text: '照片' }) : h('div', { class: 'pcf-v-title', text: c.title || '无题' }, h('small', { text: (c.date || '') + (c.place ? ' · ' + c.place : '') })),
      back ? h('button', { type: 'button', class: 'pcf-v-btn', html: SVG.flip + '翻面', onclick: toggle }) : ''])
    // 下滑关闭
    var g = null
    stage.addEventListener('pointerdown', function (e) { g = { id: e.pointerId, x: e.clientX, y: e.clientY, on: false } })
    stage.addEventListener('pointermove', function (e) {
      if (!g || g.id !== e.pointerId) return
      var dy = e.clientY - g.y, dx = e.clientX - g.x
      if (!g.on && dy > 12 && dy > Math.abs(dx)) { g.on = true; stage.setPointerCapture(e.pointerId); stage.style.transition = 'none' }
      if (!g.on) return
      var p = Math.max(0, Math.min(1, dy / 400))
      stage.style.transform = 'translate(' + dx * .8 + 'px,' + Math.max(0, dy) * .9 + 'px) scale(' + (1 - p * .3) + ')'
      viewer.style.backgroundColor = 'rgb(26 21 19 / ' + (0.95 - p * 0.8) + ')'
    })
    function up(e) {
      if (!g || g.id !== e.pointerId) return
      var on = g.on, dy = e.clientY - g.y; g = null
      stage.style.transition = ''; viewer.style.backgroundColor = ''
      if (on) { e.stopPropagation(); flip.style.pointerEvents = 'none'; setTimeout(function () { flip.style.pointerEvents = '' }, 50) }
      if (on && dy > 110) closeViewer()
      else stage.style.transform = ''
    }
    stage.addEventListener('pointerup', up); stage.addEventListener('pointercancel', up)
    openDialog(viewer)
  }
  function closeViewer() { if (viewer) closeDialog(viewer, 300).then(function () { var s = viewer.querySelector('.pcf-v-stage'); if (s) s.style.transform = '' }) }

  // ---------- 通知与提示 ----------
  // 弹窗打开时，页面其他地方点不到；所以通知和提示放进最上面那层弹窗里
  function topHost() {
    var mine = ['dialog.pcf-viewer[open]', 'dialog.pcf-sheet[open]', 'dialog.pcf-chat[open]', 'dialog.pcf-friends[open]']
    for (var i = 0; i < mine.length; i++) { var l = document.querySelectorAll(mine[i]); if (l.length) return l[l.length - 1] }
    var open = [].filter.call(document.querySelectorAll('dialog[open]'), function (d) { try { return d.matches(':modal') } catch (e) { return true } })
    return open[open.length - 1] || document.body
  }
  function layer(el) {
    return {
      show: function () {
        var host = topHost()
        if (el.parentNode !== host) { el.classList.remove('pcf-show'); host.append(el) }
        void el.offsetWidth
        requestAnimationFrame(function () { el.classList.add('pcf-show') })
      },
      hide: function () { el.classList.remove('pcf-show') }
    }
  }
  var bannerEl = null, bannerLayer = null, bannerTimer = 0, bannerFid = null
  function banner(f, text) {
    if (!bannerEl) {
      bannerEl = h('div', { class: 'pcf-banner', role: 'status' })
      bannerLayer = layer(bannerEl)
      bannerEl.addEventListener('click', function () { bannerLayer.hide(); var id = bannerFid; openFriends().then(function () { openChat(id) }) })
      var sy = null
      bannerEl.addEventListener('pointerdown', function (e) { sy = e.clientY })
      bannerEl.addEventListener('pointermove', function (e) { if (sy != null && sy - e.clientY > 20) { sy = null; bannerLayer.hide() } })
    }
    bannerFid = f.id
    if (toastLayer) toastLayer.hide()
    bannerEl.replaceChildren(avatar(f, 40), h('div', null, h('b', { text: f.name }), h('span', { text: text })), h('time', { text: '刚刚' }))
    bannerLayer.show()
    clearTimeout(bannerTimer); bannerTimer = setTimeout(function () { bannerLayer.hide() }, 3800)
  }
  var toastEl = null, toastLayer = null, toastTimer = 0
  function toast(text, action, fn) {
    if (!toastEl) { toastEl = h('div', { class: 'pcf-toast', role: 'status' }); toastLayer = layer(toastEl) }
    toastEl.replaceChildren(h('span', { text: text }))
    if (action) toastEl.append(h('button', { type: 'button', text: action + ' ›', onclick: function () { toastLayer.hide(); fn() } }))
    toastLayer.show()
    clearTimeout(toastTimer); toastTimer = setTimeout(function () { toastLayer.hide() }, action ? 3600 : 2200)
  }

  // ---------- 接上聊天后端（真实 CloudBase 或 ?chat=mock 模拟接口） ----------
  // L.server：服务器上的消息（按 id 升序）；L.pending：还没被服务器收下的本机发送
  var L = null, liveTried = false
  var avatars = Object.create(null), profileWrite = 0
  var ERR = {
    AUTH_INVALID_CREDENTIALS: '用户名或密码不对',
    AUTH_SESSION_MISSING: '登录已过期，请重新登录',
    CHAT_ACCESS_DENIED: '这个账号不在聊天名单里',
    CHAT_INVALID_PROFILE_NAME: '昵称需要 1–40 个字符',
    CHAT_INVALID_AVATAR: '这张头像没能保存，请换一张试试',
    CHAT_FRIEND_REQUIRED: '你们还不是好友',
    CHAT_VERIFY_EMAIL: '请完成邮箱验证后再登录。',
    CHAT_OWN_CODE: '这是你自己的好友码哦',
    CHAT_REQUEST_RATE_LIMITED: '好友码尝试次数过多，请稍后再试。',
    CHAT_CODE_UNKNOWN: '没有找到这个好友码',
    CHAT_REQUEST_NOT_INCOMING: '这条好友申请已经不在了',
    CHAT_REQUEST_ALREADY_ACCEPTED: '你们已经是好友了',
    CHAT_INVALID_MESSAGE: '消息格式不对',
    CHAT_INVALID_MEDIA: '图片格式不对',
    CHAT_INVALID_POSTCARD: '明信片信息不完整',
    CHAT_RETRY_MISMATCH: '内容和上次发送的不一致，请重新发送',
    CHAT_UPLOAD_INCOMPLETE: '图片还没传完，请重试',
    CHAT_IMAGE_UNSUPPORTED: '只能寄 JPEG 图片',
    CHAT_IMAGE_TOO_LARGE: '图片太大了（超过 2 MB）',
    CHAT_SDK_LOAD_FAILED: '聊天服务没能加载，请检查网络后刷新',
    NETWORK_ERROR: '网络不太好，请稍后再试'
  }
  function errText(e) {
    var code = errCode(e)
    if (ERR[code]) return ERR[code]
    for (var k in ERR) if (code.indexOf(k) >= 0) return ERR[k]
    if (/network|fetch|timeout|offline/i.test(code)) return ERR.NETWORK_ERROR
    return code ? '出了点问题（' + String(code).slice(0, 40) + '）' : '出了点问题，请稍后再试'
  }
  function errCode(e) {
    if (!e) return ''
    var message = String(e.message || ''), code = String(e.code || '')
    var chatError = message.match(/\bCHAT_[A-Z_]+\b/)
    if (chatError) return chatError[0]
    if (code === 'invalid_password' || code === 'not_found') return 'AUTH_INVALID_CREDENTIALS'
    if (/^(token_expired|invalid_refresh_token|refresh_token_expired|PGRST301|AUTH_SESSION_MISSING)$/i.test(code)) return 'AUTH_SESSION_MISSING'
    if (code === 'unreachable') return 'NETWORK_ERROR'
    return code || message
  }
  // 消息 id 是十进制字符串，可能超过 JS 安全整数，按长度再按字典序比
  function cmp(a, b) { a = String(a || '0'); b = String(b || '0'); return a.length - b.length || (a < b ? -1 : a > b ? 1 : 0) }

  async function liveBoot() {
    var ready = window.postcardChatReady
    if (!ready) {
      // chat-live.js 是模块脚本，可能比本文件晚一点执行
      await wait(0)
      if (document.readyState === 'loading') await new Promise(function (r) { document.addEventListener('DOMContentLoaded', r, { once: true }) })
      ready = window.postcardChatReady
    }
    var r = null
    try { r = ready ? await ready : null } catch (e) { r = null }
    if (!r) return
    L = { mode: r.mode, api: r.api, newId: r.newClientId, error: r.error, ov: null, signedIn: false, server: [], pending: [], ratio: {}, paths: {}, syncAfter: '0', firstId: null, fetchingNew: false, epoch: 0, more: false, loaded: false, timer: 0, polling: false, loadingOld: false }
    if (r.mode === 'error') return
    try {
      L.signedIn = await L.api.isSignedIn()
      if (L.signedIn) await liveOverview()
    } catch (e) { L.bootError = errText(e); if (errCode(e) === 'CHAT_ACCESS_DENIED') L.denied = true }
    if (L.ov) await liveLoadPending()
    document.addEventListener('visibilitychange', function () { if (!document.hidden) livePoll(true) })
    addEventListener('online', function () { livePoll(true) })
    livePoll()
  }
  async function liveOverview() {
    var prev = L.ov
    var epoch = L.epoch, write = profileWrite, next = await L.api.getOverview()
    if (L.epoch !== epoch || write !== profileWrite) return L.ov
    L.ov = next
    var avatarsRefreshed = await syncProfileAvatars(next)
    if (L.epoch !== epoch || write !== profileWrite) return L.ov
    if (chatId === 'live') refreshChatProfile()
    L.signedIn = true
    // 不在聊天页时，有新消息就弹一条通知
    if (prev && L.ov.unreadCount > prev.unreadCount && chatId !== 'live' && L.ov.peer) banner(livePeer(), '发来 ' + (L.ov.unreadCount - prev.unreadCount) + ' 条新消息')
    if (prev && prev.connection !== 'incoming' && L.ov.connection === 'incoming' && L.ov.peer) banner(livePeer(), '想加你为好友')
    if (prev && prev.connection === 'outgoing' && L.ov.connection === 'connected') banner(livePeer(), '通过了你的好友申请')
    if (prev && prev.peerReadThrough !== L.ov.peerReadThrough && chatId === 'live') liveBuild(false)
    updateBadge()
    return L.ov
  }
  function avatarData(member) {
    var image = member && avatars[member.id]
    return image && image.version === member.profileVersion
      ? 'data:image/jpeg;base64,' + image.jpeg : null
  }

  async function syncProfileAvatars(overview) {
    if (!Object.prototype.hasOwnProperty.call(overview.me, 'profileVersion')) return
    var members = [overview.me, overview.peer].concat((overview.conversations || []).filter(function (c) { return c.connection === 'connected' }).map(function (c) { return c.peer })).filter(Boolean)
    var missing = members.some(function (member) { return member.profileVersion && !avatarData(member) })
    if (!missing) return
    var epoch = L.epoch
    try {
      var result = await L.api.getProfileAvatars()
      if (L.epoch !== epoch || L.ov !== overview) return
      members.forEach(function (member) {
        var value = result?.[member.id]
        if (value?.version === member.profileVersion &&
            typeof value.jpeg === 'string' && value.jpeg.length <= 49152 &&
            /^\/9j\/[A-Za-z0-9+/]*={0,2}$/.test(value.jpeg)) avatars[member.id] = value
      })
      return true
    } catch (error) {
      // The rest of chat remains available if avatars cannot be retrieved.
    }
  }

  function liveSelf() {
    var me = L?.ov?.me
    return me ? { name: me.name || '我', avatar: avatarData(me), hue: 341 } : null
  }

  function refreshChatProfile() {
    var peer = livePeer(), me = liveSelf(), header = chatDlg?.querySelector('.pcf-who')
    if (!header || !peer || !me) return
    var name = header.querySelector('b')
    if (name.textContent !== peer.name) name.textContent = peer.name

    function updateFace(face, person, size) {
      var expected = person.avatar || null
      var current = face.querySelector('img')?.getAttribute('src') || null
      if (current !== expected || (!expected && face.textContent !== Array.from(person.name)[0])) {
        face.replaceWith(avatar(person, size))
      }
    }
    updateFace(header.querySelector('.pcf-avatar'), peer, 32)
    chatDlg.querySelectorAll('.pcf-msg.them > .pcf-face-slot > .pcf-avatar').forEach(function (face) { updateFace(face, peer, 32) })
    chatDlg.querySelectorAll('.pcf-msg.me > .pcf-face-slot > .pcf-avatar').forEach(function (face) { updateFace(face, me, 32) })
  }

  function livePeer(member) {
    if (!L || !L.ov || (!member && !L.ov.peer)) return null
    var p = member || L.ov.peer, n = 0
    for (var i = 0; i < p.id.length; i++) n = (n * 31 + p.id.charCodeAt(i)) >>> 0
    return { id: 'live', name: p.name || '好友', avatar: avatarData(p), hue: n % 360, online: false, status: '' }
  }

  async function liveSelectPeer(id, compose) {
    if (!L.ov?.conversations) return openChat('live')
    if (L.pending.some(function (p) { return p.running || p.status === 'sending' })) { toast('消息正在寄出，请稍后切换好友'); return }
    if (L.selecting) return
    L.selecting = true
    var epoch = L.epoch
    try {
      var overview = await L.api.getOverview(id)
      if (L.epoch !== epoch || !L.signedIn) return
      if (overview.connection !== 'connected' || overview.peer?.id !== id) {
        toast('这位好友的会话暂时不可用')
        return
      }
      await liveSavePending()
      if (L.epoch !== epoch || !L.signedIn) return
      if (L.pending.some(function (p) { return p.running || p.status === 'sending' })) { toast('消息正在寄出，请稍后切换好友'); return }
      L.epoch++
      L.api.selectPeer(id)
      L.activePeer = id
      L.server = []; L.pending = []; L.loaded = false; L.more = false
      L.firstId = null; L.syncAfter = '0'; L.fetchingNew = false
      L.loadingOld = L.polling = marking = false
      state.msgs.live = []
      L.ov = overview
      await liveLoadPending()
      if (L.epoch !== epoch + 1 || !L.signedIn) return
      await syncProfileAvatars(overview)
      if (L.epoch !== epoch + 1 || !L.signedIn) return
      if (L.ov.connection === 'connected') {
        if (compose) await openCompose(compose)
        else await openChat('live')
      }
    } catch (e) { toast(errText(e)) }
    finally { L.selecting = false; livePoll() }
  }

  function liveAddFriend() {
    var input = h('input', { class: 'pcf-input', placeholder: '例如 ABC-234', autocomplete: 'off', autocapitalize: 'characters', maxlength: '7', 'aria-label': '朋友的好友码' })
    var err = h('p', { class: 'pcf-err', role: 'status' })
    var send = h('button', { type: 'submit', class: 'pcf-primary', text: '发送好友申请', disabled: true })
    var form = h('form', { class: 'pcf-box' }, h('label', { class: 'pcf-label' }, '朋友的好友码', input), err, send)
    var d = sheet('添加好友', form)
    var busy = false
    input.addEventListener('input', function () { err.textContent = ''; send.disabled = busy || input.value.replace(/[^0-9a-z]/gi, '').length !== 6 })
    form.addEventListener('submit', async function (e) {
      e.preventDefault()
      if (busy || send.disabled) return
      busy = true; send.disabled = true; input.disabled = true
      try {
        L.ov = await L.api.requestFriend(input.value.replace(/[^0-9a-z]/gi, '').toUpperCase())
        await d.closeSheet(); renderFriends(); updateBadge(); livePoll(true)
        toast('好友申请已处理，请查看好友列表')
      } catch (error) { err.textContent = errText(error) }
      finally { busy = false; input.disabled = false; send.disabled = false }
    })
  }

  function socialFriendRows(ov) {
    var rows = ov.conversations || []
    var friends = rows.filter(function (c) { return c.connection === 'connected' })
    var requests = rows.filter(function (c) { return c.connection !== 'connected' })
    var kids = [h('button', { type: 'button', class: 'pcf-primary pcf-add-friend', text: '添加好友', onclick: liveAddFriend })]
    requests.forEach(function (c) {
      var peer = livePeer(c.peer), buttons
      if (c.connection === 'incoming') {
        var yes = h('button', { type: 'button', class: 'pcf-primary', text: '接受' })
        var no = h('button', { type: 'button', class: 'pcf-ghost', text: '拒绝' })
        var respond = async function (accept) {
          yes.disabled = no.disabled = true
          try { L.ov = await L.api.respondToFriendRequest(accept, c.peer.id); await syncProfileAvatars(L.ov); renderFriends(); updateBadge() }
          catch (e) { toast(errText(e)); yes.disabled = no.disabled = false }
        }
        yes.onclick = function () { respond(true) }; no.onclick = function () { respond(false) }
        buttons = h('div', { class: 'pcf-request-btns' }, no, yes)
      }
      kids.push(h('div', { class: 'pcf-box' },
        h('div', { class: 'pcf-request' }, avatar(peer, 44), h('div', null, h('b', { text: peer.name }), h('small', { text: c.connection === 'incoming' ? '想加你为好友' : '已发送申请，等待对方确认' }))), buttons))
    })
    kids.push(h('p', { class: 'pcf-section', text: '好友 · ' + friends.length }),
      h('ul', { class: 'pcf-list' }, friends.map(function (c) {
        var peer = livePeer(c.peer)
        return h('li', { class: 'pcf-row', role: 'button', tabindex: '0', 'data-peer': c.peer.id,
          onclick: function () { liveSelectPeer(c.peer.id) },
          onkeydown: function (e) { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); liveSelectPeer(c.peer.id) } } },
          avatar(peer, 52), h('div', { class: 'pcf-row-main' }, h('b', { text: peer.name }),
            h('div', { class: 'pcf-row-sub' }, h('span', { text: c.unreadCount ? c.unreadCount + ' 条未读消息' : '点开聊天' }),
              c.unreadCount ? h('i', { class: 'pcf-count', text: c.unreadCount }) : null)))
      })))
    return kids
  }

  // 轮询：页面可见时，聊天页每 5 秒取新消息，好友页每 5 秒、其他时候每 30 秒看一下概况
  function livePoll(now) {
    if (!L || !L.signedIn) return
    clearTimeout(L.timer)
    if (document.hidden) return
    var fast = chatId === 'live' || (friendsDlg && friendsDlg.open)
    L.timer = setTimeout(liveTick, now ? 0 : fast ? 5000 : 30000)
  }
  async function liveTick() {
    if (!L || !L.signedIn || L.polling) return
    L.polling = true
    var epoch = L.epoch
    try {
      var before = JSON.stringify(L.ov)
      await liveOverview()
      if (L.epoch !== epoch) return
      if (chatId === 'live' && L.ov.connection === 'connected') await liveFetchNew()
      if (friendsDlg && friendsDlg.open && chatId !== 'live' && before !== JSON.stringify(L.ov) && !typingIn(friendsDlg)) renderFriends()
    } catch (e) {
      if (L.epoch === epoch && errCode(e) === 'AUTH_SESSION_MISSING') { liveSignedOut(); toast('登录已过期，请重新登录') }
    }
    if (L.epoch === epoch) { L.polling = false; livePoll() }
  }

  // 消息
  function liveAdd(items) {
    var have = {}, changed = false
    L.server.forEach(function (m) { have[m.id] = true })
    items.forEach(function (m) {
      if (!have[m.id]) { L.server.push(m); have[m.id] = true; changed = true }
      if (m.media) { L.paths['cloud:' + m.id + ':f'] = m.media.front; if (m.media.back) L.paths['cloud:' + m.id + ':b'] = m.media.back }
      // 服务器已经收下的发送，从待发里拿掉（防止重复显示）
      var p = L.pending.find(function (x) { return x.cid === m.clientId && m.senderId === L.ov.me.id })
      if (p) liveDropPending(p, m)
    })
    if (changed) L.server.sort(function (a, b) { return cmp(a.id, b.id) })
    if (L.server.length) L.firstId = L.server[0].id
    return changed
  }
  async function liveFetchNew() {
    if (!L.loaded || L.fetchingNew) return
    var epoch = L.epoch, got = false
    L.fetchingNew = true
    try {
      for (var page = 0; page < 20; page++) {
        var r = await L.api.listMessages({ after: L.syncAfter, limit: 50 })
        if (L.epoch !== epoch) return
        if (!r.items.length) break
        if (liveAdd(r.items)) got = true
        // A send receipt can arrive ahead of an unseen message. Advance only from fetched pages.
        L.syncAfter = r.items[r.items.length - 1].id
        if (!r.more) break
      }
    } finally {
      if (L.epoch === epoch) {
        L.fetchingNew = false
        if (got) liveBuild(true)
        liveMarkRead()
      }
    }
  }
  async function liveOpenChat() {
    var epoch = L.epoch
    await hiddenLoad()
    if (!L.loaded) {
      var box = chatDlg.querySelector('.pcf-msgs')
      box.replaceChildren(h('div', { class: 'pcf-spin pcf-loading' }))
      try {
        var r = await L.api.listMessages({ limit: 30 })
        if (L.epoch !== epoch) return
        liveAdd(r.items)
        L.syncAfter = r.items.length ? r.items[r.items.length - 1].id : '0'
        L.more = r.more; L.loaded = true
      } catch (e) {
        if (L.epoch !== epoch) return
        box.replaceChildren(h('div', { class: 'pcf-sys', text: '消息没能加载：' + errText(e) }), h('button', { type: 'button', class: 'pcf-older', text: '重试', onclick: liveOpenChat }))
        return
      }
    } else {
      try { await liveFetchNew() } catch (e) {}
    }
    if (L.epoch !== epoch || chatId !== 'live') return
    liveBuild(false)
    var b = chatDlg.querySelector('.pcf-msgs'); b.scrollTop = b.scrollHeight
    liveMarkRead()
    livePoll()
  }
  async function liveOlder() {
    if (!L || !L.more || L.loadingOld || !L.firstId) return
    L.loadingOld = true
    var epoch = L.epoch
    var box = chatDlg.querySelector('.pcf-msgs'), btn = box.querySelector('.pcf-older')
    if (btn) btn.textContent = '正在加载…'
    try {
      var r = await L.api.listMessages({ before: L.firstId, limit: 30 })
      if (L.epoch !== epoch) return
      var h0 = box.scrollHeight, t0 = box.scrollTop
      liveAdd(r.items); L.more = r.more
      L.loadingOld = false
      liveBuild(false)
      box.scrollTop = t0 + (box.scrollHeight - h0)
    } catch (e) { if (L.epoch !== epoch) return; L.loadingOld = false; if (btn) btn.textContent = '没能加载，点这里重试' }
  }
  // 已读以真正看到为准：聊天页开着、网页在前台，才把最新一条标成已读
  var marking = false
  async function liveMarkRead() {
    if (!L || chatId !== 'live' || document.hidden || marking || !L.ov) return
    var box = chatDlg && chatDlg.open && chatDlg.querySelector('.pcf-msgs')
    if (!box || box.scrollHeight - box.scrollTop - box.clientHeight > 32) return
    var epoch = L.epoch, meId = L.ov.me.id, last = null
    for (var i = L.server.length - 1; i >= 0; i--) if (L.server[i].senderId !== meId) { last = L.server[i]; break }
    if (!last || cmp(last.id, L.ov.readThrough) <= 0) return
    marking = true
    try {
      var ov = await L.api.markRead(last.id)
      if (L.epoch === epoch) { L.ov = ov; updateBadge() }
    } catch (e) {}
    if (L.epoch === epoch) marking = false
  }
  document.addEventListener('visibilitychange', function () { if (!document.hidden) liveMarkRead() })

  // 把服务器消息和待发消息拼成聊天页用的列表
  function liveBuild(animate) {
    if (!L || !state) return
    var meId = L.ov && L.ov.me.id, peerRead = L.ov ? L.ov.peerReadThrough : '0', out = []
    L.server.forEach(function (m) {
      var mine = m.senderId === meId, t = Date.parse(m.createdAt) || Date.now()
      var status = mine ? (cmp(m.id, peerRead) <= 0 ? 'read' : 'sent') : null
      var base = { from: mine ? 'me' : 'them', t: t, status: status }
      if (m.kind === 'text') { out.push(Object.assign({ id: 's' + m.id, type: 'text', text: m.text }, base)); return }
      var c = m.card || {}
      out.push(Object.assign({ id: 's' + m.id, type: 'card', card: { key: 'cloud:' + m.id, title: c.title || '', note: c.note || '', place: c.place || '', date: c.date || '', ratio: c.ratio || 4 / 3, color: '#c9bbae', back: !!(m.media && m.media.back), photo: m.kind === 'photo' } }, base))
      if (m.text) out.push(Object.assign({ id: 's' + m.id + 't', type: 'text', text: m.text }, base))
    })
    L.pending.forEach(function (p) {
      var base = { from: 'me', t: p.t, status: p.status, live: true, cid: p.cid, phase: p.phase }
      if (p.kind === 'text') { out.push(Object.assign({ id: 'p' + p.cid, type: 'text', text: p.text }, base)); return }
      var c = p.card || {}
      out.push(Object.assign({ id: 'p' + p.cid, type: 'card', card: { key: 'lp:' + p.cid, title: c.title || '', note: c.note || '', place: c.place || '', date: c.date || '', ratio: p.ratio || 4 / 3, color: '#c9bbae', back: p.hasBack, photo: p.kind === 'photo' } }, base))
      if (p.text) out.push(Object.assign({ id: 'p' + p.cid + 't', type: 'text', text: p.text }, base))
    })
    if (out.some(function (m) { return hiddenHas(m.id) })) out = out.filter(function (m) { return !hiddenHas(m.id) })
    state.msgs.live = out
    if (chatId === 'live') renderMsgs(animate)
  }

  // 图片：按需从云端下载，缓存成本机地址
  function cloudUrl(key) {
    var path = L && L.paths[key]
    if (!path) return Promise.resolve('')
    var p = L.api.downloadImage(path).then(function (b) { return b ? URL.createObjectURL(b) : '' }).catch(function () { urls.delete(key); return '' })
    urls.set(key, p)
    return p
  }

  // 发送：先放进聊天（发送中），图片和内容存在本机，失败后用同一个 clientId、同样的内容重试，服务器不会重复收
  function pendKey() { return 'livePending:' + (L.ov ? L.ov.me.id : '') + (L.ov?.peer ? ':' + L.ov.peer.id : '') }
  function liveSavePending() {
    var list = L.pending.map(function (p) { return { cid: p.cid, kind: p.kind, text: p.text, card: p.card, ratio: p.ratio, hasBack: p.hasBack, t: p.t } })
    return kvPut('kv', pendKey(), list).catch(function () {})
  }
  async function liveLoadPending() {
    var list = null, epoch = L.epoch
    try {
      list = await kvGet('kv', pendKey())
      if (!list && !L.activePeer) list = await kvGet('kv', 'livePending:' + (L.ov ? L.ov.me.id : ''))
    } catch (e) {}
    if (L.epoch !== epoch) return
    L.pending = (list || []).map(function (p) { p.status = 'failed'; p.epoch = epoch; return p })
    if (!L.activePeer && L.ov?.peer && list) { await liveSavePending(); await kvPut('kv', 'livePending:' + L.ov.me.id, []).catch(function () {}) }
  }
  function liveDropPending(p, m) {
    L.pending = L.pending.filter(function (x) { return x !== p })
    p.done = true
    // 刚寄出的图片直接沿用本机这份，不用再下载一遍
    if (m && p.kind !== 'text') {
      urls.set('cloud:' + m.id + ':f', mediaUrl('lp:' + p.cid + ':f'))
      if (p.hasBack) urls.set('cloud:' + m.id + ':b', mediaUrl('lp:' + p.cid + ':b'))
      if (p.kind === 'photo' && p.ratio) L.ratio['cloud:' + m.id] = p.ratio
    }
    liveSavePending()
    setTimeout(function () {
      db().then(function (d) { var tx = d.transaction('media', 'readwrite'); tx.objectStore('media').delete('lp:' + p.cid + ':f'); tx.objectStore('media').delete('lp:' + p.cid + ':b') }).catch(function () {})
    }, 3000)
  }
  async function liveRun(p) {
    if (!L.signedIn || p.epoch !== L.epoch || p.running || p.done) return
    p.running = true; p.status = 'sending'; p.phase = p.kind === 'text' ? 'sending' : 'uploading'
    liveBuild(false)
    var epoch = L.epoch, started = Date.now()
    try {
      var m
      if (p.kind === 'text') m = await L.api.sendText({ clientId: p.cid, text: p.text })
      else {
        var front = await kvGet('media', 'lp:' + p.cid + ':f')
        var back = p.hasBack ? await kvGet('media', 'lp:' + p.cid + ':b') : null
        if (L.epoch !== epoch) return
        if (!front || (p.hasBack && !back)) throw new Error('图片在本机找不到了，请重新选择')
        var onPhase = function (ph) { if (L.epoch === epoch) { p.phase = ph; if (chatId === 'live') liveBuild(false) } }
        if (p.kind === 'photo') m = await L.api.sendPhoto({ clientId: p.cid, image: front, text: p.text, onPhase: onPhase })
        else m = await L.api.sendPostcard(Object.assign({ clientId: p.cid, front: front, back: back, ratio: p.ratio, text: p.text, onPhase: onPhase }, p.card))
        await wait(Math.max(0, 500 - (Date.now() - started)))
      }
      if (L.epoch !== epoch) return
      p.running = false
      liveAdd([m])
      if (!p.done) liveDropPending(p, m)
      liveBuild(false); renderFriends()
    } catch (e) {
      if (L.epoch !== epoch) return
      p.running = false
      if (p.done) return
      var code = errCode(e)
      // 图片在服务器上已经有了但归属/路径对不上（已存在、没传完）：自动换新 clientId 再来一次
      if (!p.freshTried && p.kind !== 'text' && (code === 'CHAT_UPLOAD_INCOMPLETE' || /already exists|already_exists|ObjectExists/i.test(String((e && e.message) || '')))) {
        p.freshTried = true
        if (await rotatePendingCid(p)) { p.status = 'sending'; p.error = ''; liveBuild(false); liveRun(p); return }
      }
      p.status = 'failed'
      p.error = String((e && (e.message || e.code)) || '')
      liveBuild(false)
      if (code === 'CHAT_RETRY_MISMATCH') {
        // 同一个 clientId 的内容和服务器上的对不上，不能再重试了
        L.pending = L.pending.filter(function (x) { return x !== p }); liveSavePending(); liveBuild(false)
      }
      toast('没能寄出：' + errText(e))
      if (code === 'AUTH_SESSION_MISSING') liveSignedOut()
    }
  }
  // 换一个新的 clientId 重发：服务器上的图片路径跟着换，避开“已存在/不属于本会话”的死胡同
  async function rotatePendingCid(p) {
    if (p.kind === 'text' || p.epoch !== L.epoch) return false
    var fresh = L.newId()
    try {
      var front = await kvGet('media', 'lp:' + p.cid + ':f')
      if (!front) return false
      await kvPut('media', 'lp:' + fresh + ':f', front)
      if (p.hasBack) {
        var back = await kvGet('media', 'lp:' + p.cid + ':b')
        if (!back) return false
        await kvPut('media', 'lp:' + fresh + ':b', back)
      }
    } catch (e) { return false }
    if (p.epoch !== L.epoch || !L.pending.includes(p)) return false
    p.cid = fresh
    await liveSavePending()
    return true
  }
  // 先用原 ID 重试，避免服务器已收下但客户端没收到响应时重复寄出。
  async function liveRetry(cid) {
    var p = L && L.pending.find(function (x) { return x.cid === cid })
    if (!p) return
    p.error = ''
    liveRun(p)
  }
  function liveQueue(p) {
    if (!L.signedIn || !L.ov || L.selecting || L.ov.connection !== 'connected') return null
    p.cid = p.cid || L.newId(); p.t = Date.now(); p.status = 'sending'; p.epoch = L.epoch
    L.pending.push(p)
    return p
  }
  async function liveSendText(t, clientId) {
    if (clientId && (L.pending.some(function (p) { return p.cid === clientId }) ||
        L.server.some(function (m) { return m.clientId === clientId && m.senderId === L.ov?.me?.id }))) return true
    var p = liveQueue({ kind: 'text', text: t, cid: clientId })
    if (!p) return
    await liveSavePending()
    vibrate(8)
    liveBuild(true)
    liveRun(p)
    return true
  }
  // 缩成最长边 960 的 JPEG，超过 2 MB 就再压一压
  async function shrinkJpeg(file, rotate) {
    var r = await shrink(file, 960, rotate || 0)
    if (r.blob.size > 2 * 1024 * 1024) r = await shrink(file, 720, rotate || 0)
    return r
  }
  async function liveSendPhoto(file, text) {
    var epoch = L.epoch, img
    try { img = await shrinkJpeg(file, 0) } catch (e) { toast(e.message || '这张图片打不开'); return }
    if (L.epoch !== epoch) return
    var p = liveQueue({ kind: 'photo', text: text, ratio: img.w / img.h, hasBack: false })
    if (!p) return
    try { await kvPut('media', 'lp:' + p.cid + ':f', img.blob) } catch (e) {}
    if (p.epoch !== L.epoch) return
    await liveSavePending()
    vibrate(12)
    liveBuild(true)
    liveRun(p)
  }
  async function liveSendPostcard(src) {
    var p = liveQueue({ kind: 'postcard', text: src.text, ratio: src.front.w / src.front.h, hasBack: !!src.back, card: { title: src.title, note: src.note, place: src.place, date: src.date } })
    if (!p) return
    try {
      await kvPut('media', 'lp:' + p.cid + ':f', src.front.blob)
      if (src.back) await kvPut('media', 'lp:' + p.cid + ':b', src.back.blob)
    } catch (e) {}
    if (p.epoch !== L.epoch) return
    await liveSavePending()
    vibrate(12)
    liveBuild(true)
    await liveRun(p)
    // 从详情页寄出时人不在聊天页，寄好了给个提示
    if (chatId !== 'live') {
      var peer = livePeer()
      if (p.done && peer) toast('已寄给 ' + peer.name, '去聊天', function () { openFriends().then(function () { openChat('live') }) })
      else if (!p.done) toast('没有寄出，可以到聊天里重试', '去聊天', function () { openFriends().then(function () { openChat('live') }) })
    }
  }

  // 收藏册里的一张：正面用预览图，背面按收藏里记的角度转正
  function collectionSource(id, text) {
    var info = null
    function get() {
      if (info) return info
      info = gallery(async function (d) {
        var c = await gGet(d, 'postcards', id)
        if (!c) return null
        var front = await gGet(d, 'blobs', 'previews/' + id) || await gGet(d, 'thumbs', id)
        var back = c.backPath ? await gGet(d, 'blobs', c.backPath) : null
        return { c: c, front: front, back: back }
      })
      return info
    }
    return {
      meta: function () { return get().then(function (x) { return x && x.c }) },
      front: function () { return get().then(function (x) { if (!x || !x.front) throw new Error('找不到这张明信片'); return shrinkJpeg(x.front, 0) }) },
      back: function () { return get().then(function (x) { return x && x.back ? shrinkJpeg(x.back, x.c.backRotate || 0) : null }) },
      text: text
    }
  }

  // 寄出前看一眼：正反面预览，可以交换，再填标题和留言
  async function openCompose(src) {
    var composeEpoch = L.epoch
    var recipient = L.ov?.peer?.id
    var peer = livePeer()
    if (!peer || !L.ov || L.ov.connection !== 'connected') { toast('还没有好友，先加一位'); return }
    var meta = src.meta ? await src.meta().catch(function () { return null }) : null
    var faces = h('div', { class: 'pcf-faces' }, h('div', { class: 'pcf-spin' }))
    var swapBtn = h('button', { type: 'button', class: 'pcf-swap', hidden: true }, h('span', { html: SVG.flip }), '交换正反面')
    var title = h('input', { class: 'pcf-input', placeholder: '给这张起个名字', maxlength: '40', value: (meta && meta.title) || src.title || '' })
    var note = h('textarea', { class: 'pcf-input pcf-area', placeholder: '写在背面的话（可不写）', maxlength: '300', rows: '3' })
    note.value = (meta && meta.note) || src.note || ''
    var text = h('input', { class: 'pcf-input', placeholder: '附一句话（可不写）', maxlength: '200', enterkeyhint: 'send', value: src.text || '' })
    var btn = h('button', { type: 'button', class: 'pcf-primary', text: '寄给 ' + peer.name, disabled: true })
    var body = h('div', null, faces, swapBtn,
      h('label', { class: 'pcf-label', text: '标题' }), title,
      h('label', { class: 'pcf-label', text: '背面留言' }), note,
      h('label', { class: 'pcf-label', text: '附一句话' }), text)
    var d = sheet('寄出前看一眼', body, btn)
    var made = [], front = null, back = null
    function face(img, label) {
      var u = URL.createObjectURL(img.blob); made.push(u)
      return h('figure', { class: 'pcf-face-prev' + (img.w < img.h ? ' tall' : ''), style: { '--r': img.w / img.h } }, h('img', { src: u, alt: label }), h('figcaption', { text: label }))
    }
    function paint() {
      faces.replaceChildren(face(front, '正面'), back ? face(back, '背面') : h('div', { class: 'pcf-face-none', text: '没有背面，对方会看到你写的留言' }))
      swapBtn.hidden = !back
    }
    d.addEventListener('pcf-closed', function () { made.forEach(URL.revokeObjectURL) })
    try {
      var r = await Promise.all([src.front(), src.back()])
      front = r[0]; back = r[1]
    } catch (e) { faces.replaceChildren(h('p', { class: 'pcf-err', text: e.message || '图片打不开' })); return }
    paint(); btn.disabled = false
    swapBtn.addEventListener('click', function () { var t = front; front = back; back = t; vibrate(6); paint(); faces.classList.remove('pcf-swapped'); void faces.offsetWidth; faces.classList.add('pcf-swapped') })
    text.addEventListener('keydown', function (e) { if (e.key === 'Enter' && !e.isComposing) btn.click() })
    btn.addEventListener('click', async function () {
      btn.disabled = true
      var date = (meta && meta.createdAt) ? fmtDate(meta.createdAt) : (src.date || fmtDate(Date.now()))
      await d.closeSheet()
      if (L.selecting || L.epoch !== composeEpoch || L.ov?.peer?.id !== recipient) { toast('收件人已变化，请重新选择'); return }
      liveSendPostcard({ front: front, back: back, title: title.value.trim(), note: note.value.trim(), place: (meta && meta.place) || src.place || '', date: date, text: text.value.trim() })
    })
  }

  // ---------- 真实模式的好友页 ----------
  function typingIn(d) { var a = document.activeElement; return a && a.tagName === 'INPUT' && d.contains(a) && !!a.value }
  function liveSignedOut() {
    L.api.selectPeer(null); L.activePeer = null; L.epoch++; avatars = Object.create(null); L.signedIn = false; L.ov = null; L.server = []; L.pending = []; L.loaded = false; L.more = false; L.syncAfter = '0'; L.firstId = null; L.paths = {}; L.ratio = {}
    L.fetchingNew = L.polling = L.loadingOld = marking = false
    clearTimeout(L.timer)
    urls.forEach(function (p, k) { if (k.slice(0, 6) === 'cloud:' || k.slice(0, 3) === 'lp:') { p.then(function (u) { if (u) URL.revokeObjectURL(u) }); urls.delete(k) } })
    if (state) state.msgs.live = []
    if (chatId === 'live') { if (viewer && viewer.open) closeViewer(); closeChat() }
    updateBadge(); renderFriends()
  }
  function renderFriendsLive() {
    var d = friendsDlg, ov = L.ov
    var top = h('div', { class: 'pcf-top' },
      h('button', { type: 'button', class: 'pcf-icon-btn', 'aria-label': '返回', html: SVG.back, onclick: closeFriends }),
      h('span'), h('span'))
    var head = h('header', { class: 'pcf-head' }, h('h1', { text: '好友' }, L.mode === 'mock' ? h('span', { class: 'pcf-tag', text: '演示接口' }) : null), h('p', { text: '把喜欢的明信片，寄给想念的人' }))
    var kids = [head]
    if (L.mode === 'error') kids.push(h('div', { class: 'pcf-box' }, h('p', { text: errText(L.error) }), h('button', { type: 'button', class: 'pcf-primary', text: '刷新网页', onclick: function () { location.reload() } })))
    else if (!ov) kids.push(liveLogin())
    else {
      var code = h('code', { text: showCode(ov.me.friendCode) })
      var copy = h('button', { type: 'button', class: 'pcf-account-copy', text: '复制', 'aria-live': 'polite', onclick: function () {
        ;(navigator.clipboard ? navigator.clipboard.writeText(code.textContent) : Promise.reject()).then(function () {
          copy.textContent = '已复制'
          vibrate(8)
        }, function () {
          var selection = window.getSelection()
          if (selection) {
            var range = document.createRange()
            range.selectNodeContents(code)
            selection.removeAllRanges()
            selection.addRange(range)
          }
          copy.textContent = '请长按复制'
        })
      } })
      var ownFace = avatar(liveSelf(), 44)
      var ownName = h('b', { class: 'pcf-account-name', text: ov.me.name || '我' })
      var identity = Object.prototype.hasOwnProperty.call(ov.me, 'profileVersion')
        ? h('button', { type: 'button', class: 'pcf-account-main pcf-profile-trigger', 'aria-label': '编辑资料', onclick: openProfile },
            ownFace, ownName, h('span', { class: 'pcf-account-edit', text: '编辑资料' }))
        : h('div', { class: 'pcf-account-main' }, ownFace, ownName)
      kids.push(h('section', { class: 'pcf-mycode pcf-account', 'aria-label': '我的资料' },
        identity,
        h('div', { class: 'pcf-account-code' },
          h('div', { class: 'pcf-account-code-details' }, h('small', { text: '我的好友码' }), code),
          copy)))
      var peer = livePeer()
      if (ov.conversations) {
        kids.push.apply(kids, socialFriendRows(ov))
      } else if (ov.connection === 'connected') {
        var lm = state.msgs.live[state.msgs.live.length - 1]
        var last = L.server[L.server.length - 1]
        var sub = lm ? preview(lm) : last ? (last.kind === 'text' ? last.text : last.kind === 'photo' ? '[照片]' : '[明信片] ' + ((last.card && last.card.title) || '无题')) : '还没有聊过，寄一张明信片打个招呼吧'
        var t = lm ? lm.t : last ? Date.parse(last.createdAt) : 0
        kids.push(h('p', { class: 'pcf-section', text: '好友' }),
          h('ul', { class: 'pcf-list' }, h('li', { class: 'pcf-row', role: 'button', tabindex: '0', onclick: function () { openChat('live') }, onkeydown: function (e) { if (e.key === 'Enter') openChat('live') } },
            avatar(peer, 52),
            h('div', { class: 'pcf-row-main' },
              h('div', { class: 'pcf-row-top' }, h('b', { text: peer.name }), h('time', { text: t ? shortTime(t) : '' })),
              h('div', { class: 'pcf-row-sub' }, h('span', { text: sub }), ov.unreadCount ? h('i', { class: 'pcf-count', text: ov.unreadCount }) : null)))))
      } else if (ov.connection === 'incoming') {
        var yes = h('button', { type: 'button', class: 'pcf-primary', text: '接受' }), no = h('button', { type: 'button', class: 'pcf-ghost', text: '拒绝' })
        var answer = async function (ok) {
          yes.disabled = no.disabled = true
          try { L.ov = await L.api.respondToFriendRequest(ok); vibrate(10); toast(ok ? '你们已经是好友了' : '已拒绝') } catch (e) { toast(errText(e)); try { await liveOverview() } catch (x) {} }
          renderFriends(); updateBadge()
        }
        yes.onclick = function () { answer(true) }; no.onclick = function () { answer(false) }
        kids.push(h('p', { class: 'pcf-section', text: '好友申请' }),
          h('div', { class: 'pcf-request' }, avatar(peer, 46), h('div', null, h('b', { text: peer.name }), h('small', { text: '想加你为好友' })), h('div', { class: 'pcf-request-btns' }, no, yes)))
      } else if (ov.connection === 'outgoing') {
        kids.push(h('p', { class: 'pcf-section', text: '好友申请' }),
          h('div', { class: 'pcf-request' }, avatar(peer, 46), h('div', null, h('b', { text: peer.name }), h('small', { text: '已发送申请，等对方确认' })), h('span', { class: 'pcf-wait', text: '等待中' })))
      } else {
        var input = h('input', { class: 'pcf-input', placeholder: '例如 ABC-234', autocomplete: 'off', autocapitalize: 'characters', maxlength: '7', 'aria-label': '朋友的好友码' })
        var err = h('p', { class: 'pcf-err' })
        var send = h('button', { type: 'button', class: 'pcf-primary', text: '发送好友申请', disabled: true })
        input.addEventListener('input', function () { err.textContent = ''; send.disabled = input.value.replace(/[^0-9a-z]/gi, '').length !== 6 })
        input.addEventListener('keydown', function (e) { if (e.key === 'Enter' && !send.disabled) send.click() })
        send.addEventListener('click', async function () {
          send.disabled = true
          try { L.ov = await L.api.requestFriend(input.value.replace(/[^0-9a-z]/gi, '').toUpperCase()); vibrate(10); toast(L.ov.connection === 'connected' ? '你们已经是好友了' : '已发送好友申请'); renderFriends() } catch (e) { err.textContent = errText(e); send.disabled = false }
        })
        kids.push(h('p', { class: 'pcf-section', text: '加好友' }), h('div', { class: 'pcf-box' }, h('label', { class: 'pcf-label', text: '输入朋友的好友码' }), input, err, send))
      }
      kids.push(h('div', { class: 'pcf-foot' },
        h('p', { text: L.mode === 'mock' ? '现在连的是演示接口：数据只存在这个浏览器里，用来试界面。' : '聊天记录和寄出的图片保存在云端，换手机登录同一账号也能看到。' }),
        h('button', { type: 'button', class: 'pcf-link', text: '退出登录', onclick: async function () { try { await L.api.signOut(); liveSignedOut() } catch (e) { toast(errText(e)) } } })))
    }
    var scroll = d.querySelector('.pcf-scroll'), st = scroll ? scroll.scrollTop : 0
    // 登录框正在输入时，不要重画把输入打断
    if (!ov && d.querySelector('.pcf-login') && L.mode !== 'error') return
    refill(d, [top, h('div', { class: 'pcf-scroll' }, kids)])
    var ns = d.querySelector('.pcf-scroll'); if (ns) ns.scrollTop = st
  }
  async function makeProfileAvatar(file) {
    if (!file || file.size > 20 * 1024 * 1024) throw Error('请选择一张 20 MB 以内的图片')
    var bitmap = await decodeSmall(file, 384)
    try {
      var width = bitmap.naturalWidth || bitmap.width, height = bitmap.naturalHeight || bitmap.height
      var size = Math.min(width, height)
      var canvas = document.createElement('canvas')
      canvas.width = canvas.height = 144
      var context = canvas.getContext('2d')
      context.fillStyle = '#fff'
      context.fillRect(0, 0, 144, 144)
      context.drawImage(bitmap, (width - size) / 2, (height - size) / 2, size, size, 0, 0, 144, 144)
      var jpeg = canvas.toDataURL('image/jpeg', .79).split(',')[1]
      if (!jpeg || jpeg.length > 49152 || jpeg.slice(0, 4) !== '/9j/') throw Error('头像处理失败，请换一张图片')
      return jpeg
    } finally {
      bitmap.close?.()
    }
  }

  function openProfile() {
    var me = L?.ov?.me
    if (!me || !Object.prototype.hasOwnProperty.call(me, 'profileVersion')) return
    var name = h('input', { class: 'pcf-input', value: me.name, type: 'text',
      maxlength: '80', enterkeyhint: 'done', autocomplete: 'nickname' })
    var preview = h('div', { class: 'pcf-profile-preview' })
    var photo = h('input', { type: 'file', accept: 'image/*', 'aria-label': '选择头像' })
    var remove = h('button', { type: 'button', class: 'pcf-profile-remove', text: '恢复默认头像' })
    var error = h('p', { class: 'pcf-err', role: 'status' })
    var submit = h('button', { type: 'submit', class: 'pcf-primary', text: '保存' })
    var form = h('form', { class: 'pcf-box pcf-profile' },
      preview, h('label', { class: 'pcf-profile-file' }, '从相册选头像', photo), remove,
      h('label', { class: 'pcf-label' }, '聊天昵称', name), error, submit)
    var d = sheet('编辑资料', form)
    var jpeg = null, changeAvatar = false, saving = false, pending = false, selection = 0

    function draw() {
      var src = changeAvatar ? jpeg && 'data:image/jpeg;base64,' + jpeg : avatarData(me)
      preview.replaceChildren(avatar({ name: name.value.trim() || '我', avatar: src, hue: 341 }, 76))
      remove.hidden = !src
    }
    draw()
    name.addEventListener('input', draw)
    photo.addEventListener('change', async function () {
      var file = photo.files?.[0]
      if (!file) return
      photo.value = ''
      var pick = ++selection
      pending = true
      submit.disabled = true
      error.textContent = ''
      try {
        var next = await makeProfileAvatar(file)
        if (pick !== selection || !d.open) return
        jpeg = next
        changeAvatar = true
        draw()
      } catch (e) {
        if (pick === selection) error.textContent = e.message || '头像处理失败，请换一张图片'
      } finally {
        if (pick === selection) { pending = false; submit.disabled = false }
      }
    })
    remove.addEventListener('click', function () {
      selection++; pending = false; submit.disabled = false
      jpeg = null; changeAvatar = true; error.textContent = ''; draw()
    })
    form.addEventListener('submit', async function (e) {
      e.preventDefault()
      if (saving || pending) return
      var nickname = name.value.trim()
      if (!nickname || Array.from(nickname).length > 40) {
        error.textContent = ERR.CHAT_INVALID_PROFILE_NAME
        return
      }
      var epoch = L.epoch
      profileWrite++
      saving = true
      name.disabled = photo.disabled = remove.disabled = submit.disabled = true
      submit.textContent = '正在保存…'
      error.textContent = ''
      try {
        var overview = await L.api.updateProfile({ name: nickname, changeAvatar: changeAvatar, avatarJpeg: jpeg })
        if (L.epoch !== epoch) return
        L.ov = overview
        if (changeAvatar && jpeg) avatars[me.id] = { version: overview.me.profileVersion, jpeg: jpeg }
        else if (changeAvatar) delete avatars[me.id]
        await d.closeSheet()
        renderFriends()
        refreshChatProfile()
        toast('资料已保存')
      } catch (e) {
        if (L.epoch === epoch) error.textContent = errText(e)
      } finally {
        profileWrite++
        saving = false
        name.disabled = photo.disabled = remove.disabled = submit.disabled = false
        submit.textContent = '保存'
        livePoll(true)
      }
    })
  }

  function liveRegister() {
    var email = h('input', { class: 'pcf-input', type: 'email', required: true, autocomplete: 'email', 'aria-label': '注册邮箱', placeholder: '邮箱' })
    var name = h('input', { class: 'pcf-input', required: true, maxlength: '40', autocomplete: 'nickname', 'aria-label': '注册昵称', placeholder: '聊天昵称' })
    var pass = h('input', { class: 'pcf-input', type: 'password', required: true, minlength: '8', autocomplete: 'new-password', 'aria-label': '注册密码', placeholder: '密码，至少 8 位' })
    var code = h('input', { class: 'pcf-input', autocomplete: 'one-time-code', inputmode: 'numeric', 'aria-label': '邮箱验证码', placeholder: '邮箱收到的验证码', hidden: true })
    var err = h('p', { class: 'pcf-err', role: 'status' })
    var btn = h('button', { type: 'submit', class: 'pcf-primary', text: '发送注册验证码' })
    var form = h('form', { class: 'pcf-box pcf-register' }, email, name, pass, code, err, btn)
    var d = sheet('注册聊天账号', form), verify = null, busy = false
    form.addEventListener('submit', async function (event) {
      event.preventDefault()
      if (busy) return
      busy = true; btn.disabled = true; err.textContent = ''
      try {
        if (!verify) {
          var result = await L.api.signUp({ email: email.value, password: pass.value })
          if (result.verify) {
            verify = result.verify; email.disabled = name.disabled = pass.disabled = true
            code.hidden = false; code.required = true; btn.textContent = '验证并完成注册'
            return
          }
        } else await verify(code.value)
        L.ov = await L.api.join(name.value.trim())
        L.signedIn = true; L.bootError = ''; L.api.selectPeer(null); L.activePeer = null
        await liveLoadPending(); pass.value = ''; await d.closeSheet()
        var login = friendsDlg.querySelector('.pcf-login'); if (login) login.remove()
        renderFriends(); updateBadge(); livePoll()
      } catch (error) { err.textContent = errText(error) }
      finally { busy = false; btn.disabled = false }
    })
  }

  function liveLogin() {
    var user = h('input', { class: 'pcf-input', placeholder: '用户名或邮箱', autocomplete: 'username', autocapitalize: 'none', spellcheck: 'false', 'aria-label': '用户名' })
    var pass = h('input', { class: 'pcf-input', type: 'password', placeholder: '密码', autocomplete: 'current-password', 'aria-label': '密码', enterkeyhint: 'go' })
    var err = h('p', { class: 'pcf-err', text: L.bootError || '' })
    var btn = h('button', { type: 'submit', class: 'pcf-primary', text: '登录' })
    var form = h('form', { class: 'pcf-box pcf-login' },
      h('b', { text: '登录聊天账号' }), h('small', { text: '使用用户名或邮箱登录，与好友互寄明信片。' }),
      user, pass, err, btn, h('button', { type: 'button', class: 'pcf-link', text: '注册新账号', onclick: liveRegister }))
    form.addEventListener('submit', async function (e) {
      e.preventDefault()
      if (!user.value.trim() || !pass.value) { err.textContent = '请填写用户名和密码'; return }
      btn.disabled = true; btn.textContent = '正在登录…'; err.textContent = ''
      try {
        try { L.ov = await L.api.signIn({ username: user.value, password: pass.value }) }
        catch (loginError) {
          if (errCode(loginError) !== 'CHAT_ACCESS_DENIED') throw loginError
          L.ov = await L.api.join(user.value.trim().split('@')[0].slice(0, 40))
        }
        await syncProfileAvatars(L.ov)
        L.signedIn = true; L.bootError = ''
        await liveLoadPending()
        pass.value = ''
        form.remove()
        renderFriends(); updateBadge(); livePoll()
      } catch (x) {
        err.textContent = errText(x)
        if (errCode(x) === 'CHAT_ACCESS_DENIED') { try { await L.api.signOut() } catch (y) {} }
        btn.disabled = false; btn.textContent = '登录'
      }
    })
    return form
  }

  // ---------- 启动 ----------
  var queued = false
  function tick() { queued = false; injectNav(); injectDetail() }
  new MutationObserver(function () { if (!queued) { queued = true; requestAnimationFrame(tick) } })
    .observe(document.documentElement, { childList: true, subtree: true, attributes: true, attributeFilter: ['open'] })
  tick()
  load().then(updateBadge).catch(function () {})
  window.postcardFriends = { open: openFriends, chat: function (id) { return openFriends().then(function () { return openChat(id) }) } }
})()
