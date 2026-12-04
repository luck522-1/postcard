/* 拍立得主题的小功能：手写体开关、合集内添加、下滑关闭大图。只读写本文件自己的设置，不碰收藏数据。 */
(function () {
  'use strict'
  var FONT_KEY = 'postcard-hand-font'
  var root = document.documentElement

  function read(key) { try { return localStorage.getItem(key) } catch (e) { return null } }
  function write(key, value) { try { localStorage.setItem(key, value) } catch (e) {} }

  // 1. 手写体开关：设置 →「照片外观」
  function applyFont() { root.classList.toggle('plain-font', read(FONT_KEY) === 'off') }
  applyFont()

  function injectFontToggle() {
    var panels = document.querySelectorAll('.paper-panel')
    for (var i = 0; i < panels.length; i++) {
      var panel = panels[i]
      var h = panel.querySelector('h2')
      if (!h || h.textContent.trim() !== '照片外观' || panel.querySelector('.hand-font-toggle')) continue
      var label = document.createElement('label')
      label.className = 'print-setting preference-toggle hand-font-toggle'
      var input = document.createElement('input')
      input.type = 'checkbox'
      input.checked = read(FONT_KEY) !== 'off'
      input.addEventListener('change', function (e) {
        write(FONT_KEY, e.target.checked ? 'on' : 'off')
        applyFont()
      })
      var track = document.createElement('span')
      track.className = 'preference-track'
      track.setAttribute('aria-hidden', 'true')
      label.append(input, track, document.createTextNode('标题用手写体'))
      panel.appendChild(label)
    }
  }

  // 2. 在某个合集里点底部「+」，自动选好这个合集
  document.addEventListener('click', function (e) {
    var link = e.target.closest && e.target.closest('.bottom-nav a')
    if (!link) return
    var href = link.getAttribute('href') || ''
    if (!/#\/add$/.test(href)) return
    var m = location.hash.match(/^#\/collections\/([^/?#]+)/)
    if (!m) return
    e.preventDefault()
    e.stopImmediatePropagation()
    location.hash = '#/add?category=' + m[1]
  }, true)

  // 3. 大图页向下滑动关闭，单手更好操作
  var drag = null
  function stage() { return document.querySelector('dialog.detail[open] .detail-photo-area') }
  function detailDialog() { return document.querySelector('dialog.detail[open]') }
  function fadeDialog(p, animate) {
    var d = detailDialog()
    if (!d) return
    d.style.transition = animate ? 'background-color .28s cubic-bezier(.2,.8,.2,1)' : ''
    if (p == null) { d.style.removeProperty('background'); d.style.removeProperty('--pc-chrome'); return }
    d.style.background = 'rgb(26 21 19 / ' + (1 - p * 0.92).toFixed(3) + ')'
    d.style.setProperty('--pc-chrome', Math.max(0, 1 - p * 2.2).toFixed(3))
  }
  function resetStage(animate) {
    var s = stage()
    fadeDialog(null, animate)
    if (!s) return
    s.style.transition = animate ? 'transform .28s cubic-bezier(.2,.8,.2,1), opacity .28s' : ''
    s.style.transform = ''
    s.style.opacity = ''
  }
  document.addEventListener('pointerdown', function (e) {
    var area = e.target.closest && e.target.closest('dialog.detail[open] .detail-photo-area')
    if (!area || e.button !== 0) { drag = null; return }
    var dialog = area.closest('dialog')
    if (dialog.classList.contains('detail-is-flipped') || dialog.querySelector('.detail-is-flipped')) { drag = null; return }
    drag = { id: e.pointerId, x: e.clientX, y: e.clientY, url: location.href, active: false }
  }, true)
  document.addEventListener('pointermove', function (e) {
    if (!drag || e.pointerId !== drag.id) return
    var dx = e.clientX - drag.x, dy = e.clientY - drag.y
    if (!drag.active) {
      if (dy > 14 && dy > Math.abs(dx) * 1.4) drag.active = true
      else if (Math.abs(dx) > 14 || dy < -14) { drag = null; return }
      else return
    }
    var s = stage()
    if (!s) return
    s.style.transition = ''
    // 像系统相册：照片跟着手指走（也能左右偏），越往下越小，背景渐渐透出收藏册
    var p = Math.max(0, Math.min(1, dy / 380))
    s.style.transform = 'translate(' + dx * 0.9 + 'px,' + dy * 0.9 + 'px) scale(' + Math.max(0.62, 1 - p * 0.38) + ')'
    s.style.opacity = ''
    fadeDialog(p, false)
  }, true)
  function end(e) {
    if (!drag || e.pointerId !== drag.id) return
    var d = drag
    drag = null
    if (!d.active) return
    var dy = e.clientY - d.y
    if (e.type === 'pointerup' && dy > 110 && location.href === d.url) {
      var back = document.querySelector('dialog.detail[open] .detail-top button')
      if (back) { back.click(); setTimeout(function () { resetStage(false) }, 400); return }
    }
    resetStage(true)
  }
  document.addEventListener('pointerup', end, true)
  document.addEventListener('pointercancel', end, true)


  // 4. 背面留言太长时自动缩小字号，尽量一屏看完
  function fitNotes() {
    var notes = document.querySelectorAll('dialog.detail[open] .card-note')
    for (var i = 0; i < notes.length; i++) {
      var n = notes[i]
      var key = n.textContent + '|' + n.clientWidth + 'x' + n.clientHeight
      if (n.dataset.fitKey === key) continue
      n.style.fontSize = ''
      n.style.removeProperty('--note-line')
      if (!n.clientHeight) continue
      var size = 21
      while (n.scrollHeight > n.clientHeight + 2 && size > 14) {
        size -= 1
        n.style.fontSize = 'calc(' + size + ' * var(--paper-unit))'
        n.style.setProperty('--note-line', 'calc(' + Math.round(size * 1.52) + ' * var(--paper-unit))')
      }
      n.dataset.fitKey = n.textContent + '|' + n.clientWidth + 'x' + n.clientHeight
    }
  }
  window.addEventListener('resize', function () { requestAnimationFrame(fitNotes) })

  // 5. 生僻字的手写字体（hand-b，约 1MB）在空闲时提前下载，避免第一次出现时文字闪一下
  function prefetchHandFont() {
    if (!document.fonts || !document.fonts.load || root.classList.contains('plain-font')) return
    var c = navigator.connection
    if (c && (c.saveData || /(^|-)2g$/.test(c.effectiveType || ''))) return
    document.fonts.load('16px "Postcard Hand"', '\u4E11\u4E18').catch(function () {})
  }
  function whenIdle(fn) {
    if (window.requestIdleCallback) requestIdleCallback(fn, { timeout: 8000 })
    else setTimeout(fn, 3000)
  }
  window.addEventListener('load', function () { setTimeout(function () { whenIdle(prefetchHandFont) }, 5000) })

  // 6. 大图页的照片不要被浏览器当成可拖走的图片，否则滑动会被中断
  document.addEventListener('dragstart', function (e) {
    if (e.target.closest && e.target.closest('dialog.detail')) e.preventDefault()
  }, true)

  // 7. 手机返回键一层一层退：先关面板/菜单/原图，再关详情，再回上一级页面
  var guarded = false, ignorePop = 0
  function topLayer() {
    var list = document.querySelectorAll('dialog[open]:not(.detail)')
    if (list.length) return list[list.length - 1]
    return document.querySelector('dialog.detail[open][data-back-layer]')
  }
  function closeLayer(dlg) {
    var ev = new Event('cancel', { cancelable: true })
    dlg.dispatchEvent(ev)
    if (!ev.defaultPrevented && !dlg.classList.contains('detail') && dlg.open) dlg.close()
  }
  function syncGuard() {
    var layer = topLayer()
    if (layer && !guarded) {
      history.pushState(Object.assign({}, history.state, { pcLayer: 1 }), '', location.href)
      guarded = true
    } else if (!layer && guarded) {
      guarded = false
      if (history.state && history.state.pcLayer) { ignorePop++; history.back() }
    }
  }
  window.addEventListener('popstate', function () {
    if (ignorePop) { ignorePop--; return }
    if (!guarded) return
    guarded = false
    var layer = topLayer()
    if (layer) closeLayer(layer)
    setTimeout(syncGuard, 60)
  })
  window.addEventListener('hashchange', function () {
    if (guarded && !(history.state && history.state.pcLayer)) guarded = false
  })
  var guardQueued = false
  new MutationObserver(function () {
    if (guardQueued) return
    guardQueued = true
    requestAnimationFrame(function () { guardQueued = false; syncGuard() })
  }).observe(document.documentElement, { subtree: true, childList: true, attributes: true, attributeFilter: ['open', 'data-back-layer'] })

  // 8. 底部导航按层级走：在「全部」「设置」之间切换不堆历史，回「合集」就是返回上一级
  function router() {
    var el = document.getElementById('app')
    var app = el && el.__vue_app__
    return app && app.config.globalProperties.$router
  }
  var TOP = { '/': 1, '/all': 1, '/settings': 1 }
  document.addEventListener('click', function (e) {
    var link = e.target.closest && e.target.closest('.bottom-nav a')
    if (!link || e.defaultPrevented) return
    var href = (link.getAttribute('href') || '').replace(/^#/, '')
    var r = router()
    if (!r || !TOP[href]) return
    var cur = r.currentRoute.value.path
    if (href === cur) return
    var back = history.state && history.state.back
    if (href === '/') {
      e.preventDefault(); e.stopImmediatePropagation()
      if (back === '/') r.back(); else r.replace('/')
    } else if (cur === '/all' || cur === '/settings') {
      e.preventDefault(); e.stopImmediatePropagation()
      r.replace(href)
    }
  }, true)

  // Use one keyboard inset for both native dialogs and chat. Read once per frame.
  var keyboard = navigator.virtualKeyboard
  var viewport = window.visualViewport
  var keyboardInset = 0
  var keyboardFrame = 0
  if (keyboard) {
    try { keyboard.overlaysContent = true } catch (e) {}
    keyboard.addEventListener('geometrychange', requestKeyboardFit)
  }
  if (viewport) {
    viewport.addEventListener('resize', requestKeyboardFit)
    viewport.addEventListener('scroll', requestKeyboardFit)
  }
  window.addEventListener('resize', requestKeyboardFit)

  function requestKeyboardFit() {
    if (!keyboardFrame) keyboardFrame = requestAnimationFrame(fitKeyboard)
  }

  function fitKeyboard() {
    keyboardFrame = 0
    var height = root.clientHeight
    var rect = keyboard && keyboard.boundingRect
    var inset = rect && rect.height > 0 ? height - rect.top : 0
    if (viewport && Math.abs(viewport.scale - 1) < 0.02) {
      var visualInset = height - viewport.height - viewport.offsetTop
      // Small viewport changes also happen as the browser toolbar moves.
      if (visualInset >= 60) inset = Math.max(inset, visualInset)
    }
    inset = Math.min(height, Math.max(0, Math.round(inset)))
    if (inset === keyboardInset) return

    var previous = keyboardInset
    keyboardInset = inset
    root.style.setProperty('--pc-keyboard-inset', inset + 'px')
    window.dispatchEvent(new CustomEvent('postcard:keyboard', { detail: { inset: inset, previous: previous } }))

    var field = document.activeElement
    if (previous || !inset || !field?.matches('input, textarea, [contenteditable]') || field.closest('dialog')) return
    if (field.getBoundingClientRect().bottom > height - inset - 12) {
      field.scrollIntoView({ block: 'nearest', behavior: 'instant' })
    }
  }

  // 10. 刚打开应用时，等首屏的照片都解码好再显示
  if (root.classList.contains('pc-booting')) {
    var bootStart = performance.now()
    var bootCheck = function () {
      var t = performance.now() - bootStart
      var main = document.querySelector('#app main')
      var photos = main ? main.querySelectorAll('.photo') : []
      var vh = window.innerHeight, seen = 0, done = true, imgs = []
      for (var i = 0; i < photos.length; i++) {
        var r = photos[i].getBoundingClientRect()
        if (r.bottom < 0 || r.top > vh || !r.width) continue
        seen++
        var img = photos[i].querySelector('img')
        if (!img && photos[i].textContent.trim()) continue
        if (!img || !img.complete || !img.naturalWidth) { done = false; break }
        imgs.push(img)
      }
      var loading = main && /正在读取/.test(main.textContent)
      var show = function () { root.classList.remove('pc-booting') }
      if (t > 1400) return show()
      if (main && !loading && seen && done) {
        Promise.all(imgs.map(function (im) { return im.decode().catch(function () {}) })).then(function () { requestAnimationFrame(show) })
        setTimeout(show, 300)
        return
      }
      if (main && !loading && !seen && t > 450) return show()
      requestAnimationFrame(bootCheck)
    }
    requestAnimationFrame(bootCheck)
  }

  // 11. 换页时先关掉页面里的过渡动画一小会儿，避免卡片从初始位置滑到最终位置造成抖动和放大
  var lastPage = null, enterTimer = 0
  new MutationObserver(function () {
    var main = document.querySelector('#app main')
    var page = main && main.firstElementChild
    if (!page || page === lastPage) return
    lastPage = page
    root.classList.add('pc-entering')
    clearTimeout(enterTimer)
    enterTimer = setTimeout(function () { root.classList.remove('pc-entering') }, 600)
  }).observe(document.getElementById('app') || document.documentElement, { childList: true, subtree: true })

  var pending = false
  new MutationObserver(function () {
    if (pending) return
    pending = true
    requestAnimationFrame(function () { pending = false; injectFontToggle(); fitNotes() })
  }).observe(document.documentElement, { childList: true, subtree: true })
})()
