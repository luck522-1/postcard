const holdDelay = 550
const moveThreshold = 8

export function createGalleryDrag({ onArm, onHold, onDrop }) {
  let active

  function showGhost(gesture) {
    const photo = gesture.source.querySelector(".photo")
    if (!photo) return
    const ghost = photo.cloneNode(true)
    ghost.classList.add("gallery-drag-ghost")
    ghost.setAttribute("aria-hidden", "true")
    ghost.style.width = Math.min(photo.getBoundingClientRect().width, 114) + "px"
    document.body.append(ghost)
    gesture.ghost = ghost
  }

  function updateTarget(gesture, x, y) {
    const hit = document.elementFromPoint(x, y)?.closest("[data-gallery-drag-id]")
    const target = hit && hit !== gesture.source && gesture.gallery.contains(hit) ? hit : null
    if (gesture.target === target) return
    gesture.target?.classList.remove("is-gallery-drop-target")
    gesture.target = target
    target?.classList.add("is-gallery-drop-target")
  }

  function move(event) {
    const gesture = active
    if (!gesture || event.pointerId !== gesture.pointerId) return
    const { clientX: x, clientY: y } = event
    if (!gesture.dragging) {
      if (Math.hypot(x - gesture.x, y - gesture.y) < moveThreshold) return
      if (!gesture.armed) return cancel()
      gesture.dragging = true
      showGhost(gesture)
    }
    if (gesture.ghost) {
      gesture.ghost.style.left = x + "px"
      gesture.ghost.style.top = y + "px"
    }
    updateTarget(gesture, x, y)
  }

  function ignoreReleaseClick() {
    const timeout = setTimeout(clear, 500)
    window.addEventListener("click", ignore, true)
    window.addEventListener("pointerdown", clear, true)

    function ignore(event) {
      if (event.detail === 0) return
      event.preventDefault()
      event.stopImmediatePropagation()
      clear()
    }

    function clear() {
      clearTimeout(timeout)
      window.removeEventListener("click", ignore, true)
      window.removeEventListener("pointerdown", clear, true)
    }
  }

  function finish(event) {
    const gesture = active
    if (!gesture || event.pointerId !== gesture.pointerId) return
    if (gesture.dragging) updateTarget(gesture, event.clientX, event.clientY)
    const targetId = gesture.target?.dataset.galleryDragId
    cancel()
    if (!gesture.armed || !gesture.source.isConnected) return
    ignoreReleaseClick()
    if (targetId) onDrop(gesture.id, targetId)
    else if (!gesture.dragging) onHold(gesture.id)
  }

  // Let short swipes scroll normally. Suppress scrolling only after the hold is recognized.
  function stopTouchScroll(event) {
    if (event.touches.length !== 1) return cancel()
    if (active?.armed && event.cancelable) event.preventDefault()
  }

  function cancelPointer(event) {
    if (active?.pointerId === event.pointerId) cancel()
  }

  function cancel() {
    if (!active) return
    clearTimeout(active.timer)
    active.ghost?.remove()
    active.source.classList.remove("is-gallery-drag-source")
    active.target?.classList.remove("is-gallery-drop-target")
    active = undefined
    window.removeEventListener("pointermove", move, true)
    window.removeEventListener("pointerup", finish, true)
    window.removeEventListener("pointercancel", cancelPointer, true)
    window.removeEventListener("touchmove", stopTouchScroll, true)
    window.removeEventListener("blur", cancel)
  }

  function start(event, id) {
    if (event.button !== 0 || !event.isPrimary) return
    cancel()
    const source = event.currentTarget
    const gallery = source.closest(".masonry")
    if (!gallery) return
    const gesture = {
      id, source, gallery, pointerId: event.pointerId,
      x: event.clientX, y: event.clientY
    }
    active = gesture
    gesture.timer = setTimeout(() => {
      if (!source.isConnected) return cancel()
      gesture.armed = true
      source.classList.add("is-gallery-drag-source")
      onArm()
    }, holdDelay)
    window.addEventListener("pointermove", move, true)
    window.addEventListener("pointerup", finish, true)
    window.addEventListener("pointercancel", cancelPointer, true)
    window.addEventListener("touchmove", stopTouchScroll, { capture: true, passive: false })
    window.addEventListener("blur", cancel)
  }

  return { start, cancel }
}
