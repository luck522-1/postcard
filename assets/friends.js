/* 好友 · 聊天 · 寄明信片
 * 目前没有服务器：好友和聊天记录只存在本机（IndexedDB「postcard-friends」），好友的回复由本机模拟。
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
    flip: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 8h16m-5-5 5 5-5 5m7 3H5m5-5-5 5 5 5"/></svg>'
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
    if (state) return state
    var s = null
    try { s = await kvGet('kv', 'state') } catch (e) {}
    if (s && s.friends) {
      state = s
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
    save()
    return state
  }
  function friend(id) { return state.friends.find(function (f) { return f.id === id }) }
  function lastMsg(id) { var l = state.msgs[id] || []; return l[l.length - 1] }
  function preview(m) {
    if (!m) return '还没有聊过，寄一张明信片打个招呼吧'
    var who = m.from === 'me' ? '' : ''
    if (m.type === 'card') return who + '[明信片] ' + (m.card.title || '无题')
    if (m.type === 'sys') return m.text
    return who + m.text
  }
  function totalUnread() { return state ? state.friends.reduce(function (n, f) { return n + (f.unread || 0) }, 0) : 0 }

  // ---------- 图片地址缓存 ----------
  var urls = new Map()
  function mediaUrl(key) {
    if (urls.has(key)) return urls.get(key)
    var p = kvGet('media', key).then(function (b) { return b ? URL.createObjectURL(b) : '' }).catch(function () { return '' })
    urls.set(key, p)
    return p
  }
  function setImg(img, key) { mediaUrl(key).then(function (u) { if (u) img.src = u }) }

  // ---------- 弹层基础：动画开关、返回键 ----------
  function openDialog(d, cls) {
    if (!d.isConnected) document.body.append(d)
    if (!d.open) {
      d.showModal()
      // 打开时不让第一个按钮带上焦点框
      d.tabIndex = -1
      try { d.focus({ preventScroll: true }) } catch (e) {}
    }
    document.documentElement.classList.add('pcf-open')
    void d.offsetWidth
    requestAnimationFrame(function () { d.classList.add(cls || 'pcf-in') })
  }
  function closeDialog(d, ms) {
    return new Promise(function (ok) {
      if (!d.open || d._closing) return ok()
      d._closing = true
      d.classList.remove('pcf-in')
      if (d.classList.contains('pcf-friends')) d.classList.add('pcf-leaving')
      setTimeout(function () {
        d._closing = false
        d.classList.remove('pcf-leaving')
        if (d.open) d.close()
        if (!document.querySelector('dialog.pcf-page[open],dialog.pcf-sheet[open],dialog.pcf-viewer[open]')) document.documentElement.classList.remove('pcf-open')
        d.dispatchEvent(new Event('pcf-closed'))
        ok()
      }, reduced() ? 10 : ms || 300)
    })
  }
  // 重画整页时，留住挂在这页上的通知和提示
  function refill(d, kids) {
    var keep = [].slice.call(d.querySelectorAll(':scope > .pcf-banner, :scope > .pcf-toast'))
    d.replaceChildren.apply(d, kids.concat(keep))
  }
  function guard(d, onClose) {
    d.addEventListener('cancel', function (e) { e.preventDefault(); onClose() })
  }

  // ---------- 头像 ----------
  function avatar(f, size) {
    return h('span', { class: 'pcf-avatar' + (f.online ? ' on' : ''), style: { '--h': f.hue, '--s': (size || 50) + 'px' }, 'aria-hidden': 'true' }, (f.name || '?').slice(0, 1))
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
    friendsDlg.classList.remove('pcf-leaving', 'pcf-pushed')
    openDialog(friendsDlg)
  }
  function closeFriends() { if (friendsDlg) closeDialog(friendsDlg, 260) }
  async function renderFriends() {
    if (!friendsDlg) return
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
    chatId = id
    if (!chatDlg) {
      chatDlg = h('dialog', { class: 'pcf-page pcf-chat pcf-root', 'aria-label': '聊天' })
      guard(chatDlg, closeChat)
      edgeSwipe(chatDlg)
    }
    f.unread = 0; save(); updateBadge()
    var input = h('input', { type: 'text', placeholder: '写点什么…', enterkeyhint: 'send', maxlength: '500', 'aria-label': '消息',
      oninput: function () { field.classList.toggle('has-text', !!input.value.trim()) },
      onkeydown: function (e) { if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); sendText() } } })
    var field = h('div', { class: 'pcf-field' }, input, h('button', { type: 'button', class: 'pcf-send', 'aria-label': '发送', html: SVG.up, onclick: sendText }))
    function sendText() {
      var t = input.value.trim(); if (!t) return
      input.value = ''; field.classList.remove('has-text')
      push(id, { from: 'me', type: 'text', text: t })
      vibrate(8)
      replyTo(id, { type: 'text', text: t })
      input.focus()
    }
    refill(chatDlg, [
      h('div', { class: 'pcf-chat-top' },
        h('button', { type: 'button', class: 'pcf-icon-btn', 'aria-label': '返回', html: SVG.back, onclick: closeChat }),
        h('div', { class: 'pcf-who' }, avatar(f, 34), h('b', { text: f.name }), h('small', { class: 'pcf-status', text: f.online ? '在线' : (f.status || '') })),
        h('span')),
      h('div', { class: 'pcf-msgs', role: 'log', 'aria-live': 'polite' }),
      h('button', { type: 'button', class: 'pcf-jump', 'aria-label': '回到最新', onclick: function () { unseen = 0; var b = chatDlg.querySelector('.pcf-msgs'); b.scrollTo({ top: b.scrollHeight, behavior: 'smooth' }) } }, h('span'), h('i', { html: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 5v14m-6-6 6 6 6-6"/></svg>' })),
      h('div', { class: 'pcf-composer' },
        h('button', { type: 'button', class: 'pcf-icon-btn', 'aria-label': '寄明信片', html: SVG.card, onclick: function () { openPicker(id) } }),
        field)])
    unseen = 0
    setupReactions(chatDlg.querySelector('.pcf-msgs'))
    renderMsgs(false)
    if (friendsDlg && friendsDlg.open) friendsDlg.classList.add('pcf-pushed')
    openDialog(chatDlg)
    var box = chatDlg.querySelector('.pcf-msgs'); box.scrollTop = box.scrollHeight
    renderFriends()
  }
  function closeChat() {
    if (!chatDlg) return Promise.resolve()
    chatDlg.style.transform = ''
    if (friendsDlg) { friendsDlg.style.transform = ''; friendsDlg.style.removeProperty('--pcf-dim'); friendsDlg.classList.remove('pcf-pushed') }
    chatId = null
    renderFriends()
    return closeDialog(chatDlg, 380)
  }
  // 从屏幕左边缘往右拖，像 iPhone 一样拖回上一页
  function edgeSwipe(d) {
    var g = null
    d.addEventListener('pointerdown', function (e) {
      if (e.clientX > 40 || e.button !== 0) return
      g = { id: e.pointerId, x: e.clientX, t: e.timeStamp, dx: 0, on: false }
    })
    d.addEventListener('pointermove', function (e) {
      if (!g || e.pointerId !== g.id) return
      g.dx = Math.max(0, e.clientX - g.x)
      if (!g.on && g.dx > 8) { g.on = true; d.setPointerCapture(e.pointerId); d.style.transition = 'none'; if (friendsDlg) friendsDlg.style.transition = 'none' }
      if (!g.on) return
      var w = d.clientWidth, p = Math.min(1, g.dx / w)
      d.style.transform = 'translateX(' + g.dx + 'px)'
      if (friendsDlg && friendsDlg.open) { friendsDlg.style.transform = 'translateX(' + (-26 * (1 - p)) + '%)'; friendsDlg.style.setProperty('--pcf-dim', (.1 * (1 - p)).toFixed(3)) }
    })
    function up(e) {
      if (!g || e.pointerId !== g.id) return
      var done = g.on && (g.dx > d.clientWidth * 0.35 || g.dx / Math.max(1, e.timeStamp - g.t) > 0.5)
      var was = g.on
      g = null
      d.style.transition = ''; if (friendsDlg) friendsDlg.style.transition = ''
      if (!was) return
      if (done) {
        d.style.transform = ''; if (friendsDlg) { friendsDlg.style.transform = ''; friendsDlg.style.removeProperty('--pcf-dim') }
        closeChat()
      } else {
        d.style.transform = ''; if (friendsDlg) { friendsDlg.style.transform = ''; friendsDlg.style.removeProperty('--pcf-dim') }
      }
    }
    d.addEventListener('pointerup', up); d.addEventListener('pointercancel', up)
  }

  function cardEl(m, isNew) {
    var c = m.card, tall = c.ratio < 1
    var img = h('img', { alt: c.title || '明信片', decoding: 'async', draggable: 'false' })
    if (c.temp) img.src = c.temp
    else if (c.key) setImg(img, c.key + ':f')
    var sending = m.status === 'sending'
    var el = h('figure', { class: 'pcf-card' + (tall ? ' tall' : '') + (m.status === 'sending' ? ' is-sending' : '') + (m.status === 'failed' ? ' is-failed' : ''), role: 'button', tabindex: '0', 'aria-label': '看看「' + (c.title || '明信片') + '」', style: { '--r': c.ratio, '--ph': c.color },
      onclick: function () { if (m.status === 'failed') retry(m); else if (!sending && c.key) openViewer(m, el) } },
      h('div', { class: 'pcf-ph' }, img, c.back ? h('span', { class: 'pcf-duplex', text: '双面' }) : null,
        sending ? h('span', { class: 'pcf-sending' }, h('i'), '正在寄出…') : null),
      h('figcaption', null, h('b', { text: c.title || '无题' }), h('small', { text: c.date })),
      h('span', { class: 'pcf-postmark', 'aria-hidden': 'true', html: (m.from === 'me' ? '寄出' : '收到') + '<br>' + fmtDate(m.t).slice(5) }))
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
    if (m.status === 'failed') extra = h('button', { type: 'button', class: 'pcf-failed', onclick: function () { retry(m) } }, h('i', { text: '!' }), retryFns[m.id] ? '没有寄出，点这里重试' : '没有寄出，点这里删掉')
    var f = m.from === 'them' ? friend(chatId) : null
    var face = m.from === 'them' ? h('span', { class: 'pcf-face-slot' }, last && f ? avatar(f, 28) : null) : null
    var body
    if (m.type === 'card') {
      var c = cardEl(m, isNew)
      c.append(reactBadges(m) || '')
      body = h('div', { class: 'pcf-cardwrap' }, c, extra)
    } else {
      body = h('div', { class: 'pcf-bubble', text: m.text })
      body.append(reactBadges(m) || '')
      if (extra) body = h('div', { class: 'pcf-colwrap' }, body, extra)
    }
    var el = h('div', { class: cls, 'data-id': m.id }, face, body)
    delete m._pop
    if (m.type === 'card' && hint && !extra && m.status !== 'sending') return [el, h('small', { class: 'pcf-hint ' + m.from, text: '轻点看大图 · 长按可以回应' })]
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
      if (!prev || m.t - prev.t > 30 * 6e4) nodes.push(h('div', { class: 'pcf-sep', text: longTime(m.t) }))
      nodes.push.apply(nodes, [].concat(msgEl(m, prev, (!next || next.t - m.t > 30 * 6e4) ? null : next, animateLast && i === list.length - 1, i === lastCard)))
    })
    var last = list[list.length - 1]
    if (last && last.from === 'me' && (last.status === 'sent' || last.status === 'read')) nodes.push(h('div', { class: 'pcf-receipt', text: last.status === 'read' ? '已读' : '已送达' }))
    if (typing[chatId]) { var tf = friend(chatId); nodes.push(h('div', { class: 'pcf-msg them pcf-first pcf-last pcf-typing pcf-new' }, h('span', { class: 'pcf-face-slot' }, tf ? avatar(tf, 28) : null), h('div', { class: 'pcf-bubble' }, h('i'), h('i'), h('i')))) }
    var gap = box.scrollHeight - box.scrollTop - box.clientHeight, atBottom = gap < 120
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
      var id = row.dataset.id, kind = t.classList.contains('pcf-card') ? '.pcf-card' : '.pcf-bubble'
      pressT = setTimeout(function () {
        // 期间聊天可能重画过，按 id 重新找到这条
        var cur = box.querySelector('[data-id="' + id + '"] ' + kind) || t
        cur.classList.remove('pcf-pressing'); pressAt = null; swallowClick = Date.now(); openReactBar(cur, id)
      }, 430)
    })
    function cancel(e) {
      if (!pressAt) return
      if (e.type === 'pointermove' && Math.hypot(e.clientX - pressAt.x, e.clientY - pressAt.y) < 8) return
      clearTimeout(pressT); pressAt = null
      var p = box.querySelector('.pcf-pressing'); if (p) p.classList.remove('pcf-pressing')
    }
    ;['pointermove', 'pointerup', 'pointercancel'].forEach(function (n) { box.addEventListener(n, cancel) })
    box.addEventListener('scroll', updateJump, { passive: true })
    box.addEventListener('click', function (e) {
      if (Date.now() - swallowClick < 500) { e.preventDefault(); e.stopPropagation(); return }
      if (reactClose) { e.preventDefault(); e.stopPropagation(); reactClose() }
    }, true)
    box.addEventListener('contextmenu', function (e) { if (e.target.closest('.pcf-bubble, .pcf-card')) e.preventDefault() })
  }
  function openReactBar(target, id) {
    var m = (state.msgs[chatId] || []).find(function (x) { return x.id === id }); if (!m) return
    vibrate(12)
    var r = target.getBoundingClientRect(), host = chatDlg
    var shade = h('div', { class: 'pcf-shade' })
    // 被长按的那条浮到遮罩上面
    var ghost = target
    ghost.classList.add('pcf-lifted')
    var bar = h('div', { class: 'pcf-reactbar', role: 'menu' }, REACTS.map(function (e, i) {
      return h('button', { type: 'button', role: 'menuitem', class: m.reacts && m.reacts.me === e ? 'on' : null, style: { '--i': i }, text: e, 'aria-label': '回应 ' + e, onclick: function (ev) {
        ev.stopPropagation()
        m.reacts = m.reacts || {}
        m.reacts.me = m.reacts.me === e ? null : e
        m._pop = true
        vibrate(8); save(); close(); renderMsgs(false)
      } })
    }))
    var mine = m.from === 'me'
    var top = r.top - 62
    if (top < 70) top = r.bottom + 12
    bar.style.top = top + 'px'
    if (mine) bar.style.right = Math.max(10, innerWidth - r.right) + 'px'; else bar.style.left = Math.max(10, r.left) + 'px'
    function close() { reactClose = null; shade.classList.remove('on'); bar.classList.remove('on'); ghost.classList.remove('on'); setTimeout(function () { shade.remove(); bar.remove(); ghost.classList.remove('pcf-lifted') }, 260) }
    shade.addEventListener('click', function () { if (Date.now() - swallowClick > 450) close() })
    reactClose = close
    host.append(shade, bar)
    requestAnimationFrame(function () { shade.classList.add('on'); bar.classList.add('on'); ghost.classList.add('on') })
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
    d.append(grab, head, h('div', { class: 'pcf-sheet-body' }, body), foot ? h('div', { class: 'pcf-sheet-foot' }, foot) : null)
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
    setTimeout(function () { try { input.focus({ preventScroll: true }) } catch (e) {} }, 420)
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
    if (c.back) { back = h('img', { alt: '背面', draggable: 'false' }); setImg(back, c.key + ':b') }
    else {
      var stampImg = h('img', { alt: '' }); setImg(stampImg, c.key + ':f')
      var from = m.from === 'me' ? me : f.name, to = m.from === 'me' ? f.name : me
      back = h('div', { class: 'pcf-paper' },
        h('div', { class: 'pcf-paper-note', text: c.note || (m.from === 'me' ? '（这张没有写留言）' : '') }),
        h('div', { class: 'pcf-paper-side' }, h('span', { class: 'pcf-stamp' }, stampImg), h('span', { class: 'pcf-postmark', html: c.date.slice(0, 4) + '<br>' + c.date.slice(5) }),
          h('p', { text: 'To ' + (to || '') }), h('p', { text: c.place || '' }), h('p', { text: 'From ' + (from || '') })))
    }
    var flip = h('div', { class: 'pcf-v-flip' }, h('div', { class: 'pcf-face front' }, front), h('div', { class: 'pcf-face back' }, back))
    function toggle() { flip.classList.toggle('flipped'); vibrate(6) }
    flip.addEventListener('click', toggle)
    var stage = h('div', { class: 'pcf-v-stage', style: { '--vw': w + 'px', '--vh': hh + 'px' } }, flip)
    viewer.style.setProperty('--vw', w + 'px'); viewer.style.setProperty('--vh', hh + 'px')
    refill(viewer, [
      h('button', { type: 'button', class: 'pcf-icon-btn pcf-v-close', 'aria-label': '关闭', html: SVG.back, onclick: closeViewer }),
      h('p', { class: 'pcf-v-from', text: (m.from === 'me' ? '寄给 ' + (f.name || '') : (f.name || '') + ' 寄来的') + ' · ' + longTime(m.t) }),
      stage,
      h('div', { class: 'pcf-v-title', text: c.title || '无题' }, h('small', { text: c.date + (c.place ? ' · ' + c.place : '') })),
      h('button', { type: 'button', class: 'pcf-v-btn', html: SVG.flip + '翻面', onclick: toggle })])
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

  // ---------- 启动 ----------
  var queued = false
  function tick() { queued = false; injectNav(); injectDetail() }
  new MutationObserver(function () { if (!queued) { queued = true; requestAnimationFrame(tick) } })
    .observe(document.documentElement, { childList: true, subtree: true, attributes: true, attributeFilter: ['open'] })
  tick()
  load().then(updateBadge).catch(function () {})
  window.postcardFriends = { open: openFriends, chat: function (id) { return openFriends().then(function () { return openChat(id) }) } }
})()
