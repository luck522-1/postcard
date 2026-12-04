import { shallowRef } from 'vue'

const home = { x: 0, y: 0, scale: 1 }
const zero = { x: 0, y: 0, scale: 0 }
const fitTolerance = 1.02
const clamp = (value, min, max) => Math.max(min, Math.min(max, value))
const midpoint = ([a, b]) => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 })
const distance = ([a, b]) => Math.max(1, Math.hypot(a.x - b.x, a.y - b.y))

export function useImageViewer({ frame, allowed, canZoom, swipe, drag, releaseDrag, tap }) {
  const view = shallowRef(home)
  const pointers = new Map()
  let gesture, animation, wheelTimer

  function stop() {
    cancelAnimationFrame(animation)
    clearTimeout(wheelTimer)
    animation = wheelTimer = undefined
  }
  function reset() {
    stop()
    for (const id of pointers.keys()) {
      if (frame.value?.hasPointerCapture(id)) frame.value.releasePointerCapture(id)
    }
    pointers.clear()
    gesture = undefined
    view.value = home
    drag(0)
  }
  function center() {
    const rect = frame.value.getBoundingClientRect()
    return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 }
  }
  function limits(scale) {
    return { x: frame.value.offsetWidth * scale / 2, y: frame.value.offsetHeight * scale / 2 }
  }
  function rubber(value, limit) {
    const excess = Math.max(0, Math.abs(value) - limit)
    return Math.sign(value) * (Math.min(Math.abs(value), limit) + 80 * (1 - Math.exp(-excess / 180)))
  }
  function constrain(position) {
    if (position.scale <= fitTolerance) return home
    const max = limits(position.scale)
    return { ...position, x: clamp(position.x, -max.x, max.x), y: clamp(position.y, -max.y, max.y) }
  }
  function transformAbout(start, from, to, origin, scale) {
    const ratio = scale / start.scale
    return {
      scale,
      x: to.x - origin.x - (from.x - origin.x - start.x) * ratio,
      y: to.y - origin.y - (from.y - origin.y - start.y) * ratio
    }
  }
  function spring(target, initial = zero) {
    stop()
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) { view.value = target; return }
    const start = view.value
    const started = performance.now()
    const axes = ['x', 'y', 'scale']
    const decay = 13
    const frequency = 15
    function tick(now) {
      const time = (now - started) / 1000
      if (time >= .65) { view.value = target; animation = undefined; return }
      const position = { ...target }
      for (const axis of axes) {
        const offset = start[axis] - target[axis]
        position[axis] += Math.exp(-decay * time) * (offset * Math.cos(frequency * time)
          + (initial[axis] + decay * offset) / frequency * Math.sin(frequency * time))
      }
      position.scale = clamp(position.scale, .5, 40)
      view.value = position
      animation = requestAnimationFrame(tick)
    }
    animation = requestAnimationFrame(tick)
  }
  function settle(velocity = zero) {
    const current = view.value
    spring(constrain({ ...current, x: current.x + velocity.x * .24, y: current.y + velocity.y * .24 }), velocity)
  }
  function toggle(point = center()) {
    if (!allowed() || !canZoom()) return
    const current = view.value
    spring(current.scale > fitTolerance ? home : constrain(transformAbout(current, point, point, center(), 2.5)))
  }
  function point(event) { return { x: event.clientX, y: event.clientY } }
  function beginSingle(at, pan, suppressTap = false, time = performance.now()) {
    gesture = { at, start: view.value, mode: pan ? 'pan' : 'swipe', suppressTap, moved: false, time, last: at, velocity: zero }
  }
  function pointerDown(event) {
    if (event.button !== 0 || !allowed() || pointers.size >= 2) return
    const interrupted = animation !== undefined || wheelTimer !== undefined
    stop()
    const at = point(event)
    pointers.set(event.pointerId, at)
    event.currentTarget.setPointerCapture(event.pointerId)
    if (pointers.size === 1) {
      beginSingle(at, canZoom() && (view.value.scale < 1 || view.value.scale > fitTolerance || interrupted), false, event.timeStamp)
      drag(0)
    } else {
      drag(0)
      const pair = [...pointers.values()]
      gesture = { mode: 'pinch', start: view.value, mid: midpoint(pair), distance: distance(pair), origin: center() }
    }
  }
  function pointerMove(event) {
    if (!pointers.has(event.pointerId)) return
    const at = point(event)
    pointers.set(event.pointerId, at)
    if (gesture.mode === 'pinch') {
      if (!canZoom()) return
      const pair = [...pointers.values()]
      const scale = clamp(gesture.start.scale * distance(pair) / gesture.distance, .5, 40)
      view.value = transformAbout(gesture.start, gesture.mid, midpoint(pair), gesture.origin, scale)
      return
    }
    const x = at.x - gesture.at.x
    const y = at.y - gesture.at.y
    gesture.moved ||= Math.hypot(x, y) > 6
    if (!gesture.moved) return
    if (gesture.mode === 'swipe') {
      drag(y > Math.abs(x) ? y : 0)
      return
    }
    const time = Math.max(8, event.timeStamp - gesture.time)
    gesture.velocity = {
      x: clamp((at.x - gesture.last.x) / time * 1000, -2400, 2400),
      y: clamp((at.y - gesture.last.y) / time * 1000, -2400, 2400),
      scale: 0
    }
    gesture.last = at
    gesture.time = event.timeStamp
    const { start } = gesture
    const max = limits(start.scale)
    // Apply resistance to new movement while preserving the interrupted position.
    view.value = {
      ...start,
      x: start.x + rubber(start.x + x, max.x) - rubber(start.x, max.x),
      y: start.y + rubber(start.y + y, max.y) - rubber(start.y, max.y)
    }
  }
  function pointerEnd(event) {
    if (!pointers.delete(event.pointerId)) return
    const canceled = event.type !== 'pointerup'
    if (pointers.size) {
      beginSingle(pointers.values().next().value, true, true, event.timeStamp)
      return
    }
    const finished = gesture
    gesture = undefined
    if (!canceled && finished.mode === 'swipe' && finished.moved) {
      const x = event.clientX - finished.at.x
      const y = event.clientY - finished.at.y
      if (y > 100 && y > Math.abs(x)) releaseDrag()
      else if (Math.abs(x) > 55 && Math.abs(x) > Math.abs(y)) swipe(x < 0 ? 1 : -1)
    }
    drag(0)
    if (!canceled && !finished.moved && !finished.suppressTap && finished.mode !== 'pinch' && canZoom()) {
      tap?.()
      toggle(point(event))
      return
    }
    if (finished.mode !== 'swipe') {
      const velocity = !canceled && finished.moved && event.timeStamp - finished.time < 100 ? finished.velocity : zero
      settle(velocity)
    }
  }
  function wheel(event) {
    if (!allowed() || !canZoom() || pointers.size) return
    event.preventDefault()
    stop()
    const at = point(event)
    const delta = event.deltaY * (event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? 240 : 1)
    const scale = clamp(view.value.scale * Math.exp(-delta * .002), .5, 40)
    view.value = transformAbout(view.value, at, at, center(), scale)
    wheelTimer = setTimeout(() => settle(), 110)
  }
  return { view, reset, toggle, pointerDown, pointerMove, pointerEnd, wheel }
}
