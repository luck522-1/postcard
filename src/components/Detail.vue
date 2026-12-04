<script setup>
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import { deleteCard, getOriginal, getThumbnail, updateCard } from '../db/postcards'
import { useImageViewer } from '../services/imageViewer'
import Icon from './Icon.vue'
import { giftState } from '../db/gift'
import { sharePostcard } from '#platform'
import { moveCard } from '../db/categories'
import { usePostcards } from '../stores/postcards'

const props = defineProps({ card: Object, index: Number, total: Number, categories: Array, anchor: Function, shared: Boolean, preview: String, prefetched: Object })
const emit = defineEmits(['step', 'close', 'removed'])
const store = usePostcards()
const modal = ref(null)
const surface = ref(null)
const menu = ref(false)
const frame = ref(null)
const flipped = ref(false)
const thumb = ref('')
const original = ref('')
const drag = ref(0)
const closing = ref(false)
const fadingOut = ref(false)
const error = ref('')
const busy = ref(false)
const edit = ref(null)
const confirmDelete = ref(false)
let generation = 0
let loadingOriginal, decoder, previousFocus, closeTimer, theme, oldTheme, themeMedia
let pendingOriginal = ''
const allowed = () => !closing.value && !busy.value && !edit.value && !confirmDelete.value && !menu.value
const viewer = useImageViewer({
  frame: surface,
  allowed,
  canZoom: () => !flipped.value,
  swipe: direction => emit('step', direction),
  drag: value => { drag.value = value },
  releaseDrag: () => close(true),
  tap: () => { void loadOriginal() }
})
const zoomed = computed(() => viewer.view.value.scale > 1.02)
const shape = computed(() => ({
  '--ratio': props.card.width / props.card.height,
  '--placeholder': props.card.dominantColor,
  '--drag': drag.value + 'px',
  '--drag-scale': Math.max(.8, 1 - drag.value / 900)
}))
const transforms = computed(() => {
  const { x, y, scale } = viewer.view.value
  return { transform: `translate(${x}px, ${y}px) scale(${scale})` }
})
const groupName = computed(() => props.categories.find(category => category.id === props.card.categoryId)?.name || '未分类')
const date = computed(() => new Date(props.card.createdAt).toLocaleDateString('sv-SE').replaceAll('-', '.'))
const receiver = ref('')
void giftState().then(state => { receiver.value = state.nickname }).catch(() => {})
function clearImages() {
  loadingOriginal?.abort()
  loadingOriginal = undefined
  for (const url of [thumb.value, original.value, pendingOriginal]) if (url) URL.revokeObjectURL(url)
  thumb.value = original.value = pendingOriginal = ''
  if (decoder) decoder.removeAttribute('src')
  decoder = undefined
}
watch(() => props.card.id, async id => {
  const version = ++generation
  clearImages()
  viewer.reset()
  flipped.value = false
  edit.value = null
  confirmDelete.value = menu.value = false
  error.value = ''
  try {
    const blob = props.prefetched?.id === id ? await props.prefetched.blob : await getThumbnail(id)
    if (version === generation && blob) thumb.value = URL.createObjectURL(blob)
  } catch { if (version === generation) error.value = '这张图暂时打不开，回到收藏册再试试。' }
}, { immediate: true, flush: 'sync' })
watch(modal, dialog => {
  if (!dialog) return
  previousFocus = document.activeElement
  dialog.showModal()
  updateTheme()
})
function updateTheme() {
  theme = document.querySelector('meta[name="theme-color"]')
  oldTheme = theme?.content
  themeMedia = matchMedia('(prefers-color-scheme: dark)')
  themeMedia.addEventListener('change', syncTheme)
  syncTheme()
  document.querySelector('.detail')?.addEventListener('close', restoreTheme, { once: true })
}
function syncTheme() {
  if (theme) theme.content = themeMedia.matches ? '#1A1417' : '#FBF7F4'
}
function restoreTheme() {
  themeMedia?.removeEventListener('change', syncTheme)
  if (theme && oldTheme) theme.content = oldTheme
}
onBeforeUnmount(() => {
  generation++
  clearImages()
  viewer.reset()
  clearTimeout(closeTimer)
  restoreTheme()
  previousFocus?.focus({ preventScroll: true })
})
async function loadOriginal() {
  if (original.value || loadingOriginal) return
  const controller = new AbortController()
  loadingOriginal = controller
  const version = generation
  let url
  try {
    const blob = await getOriginal(props.card.id, controller.signal)
    controller.signal.throwIfAborted()
    if (!blob) throw Error()
    url = pendingOriginal = URL.createObjectURL(blob)
    const image = decoder = new Image()
    image.src = url
    await image.decode()
    if (!controller.signal.aborted) original.value = url
  } catch {
    if (!controller.signal.aborted && version === generation) error.value = '暂时看不到大图，回到收藏册再打开试试。'
  } finally {
    if (url && original.value !== url) URL.revokeObjectURL(url)
    if (loadingOriginal === controller) {
      pendingOriginal = ''
      decoder = loadingOriginal = undefined
    }
  }
}
watch(() => viewer.view.value.scale > 2, overThreshold => {
  if (overThreshold) void loadOriginal()
})
function flip() {
  if (!allowed()) return
  viewer.reset()
  flipped.value = !flipped.value
}
async function share() {
  try {
    const blob = await getThumbnail(props.card.id)
    if (!blob) throw Error()
    await sharePostcard(props.card.title, blob)
  } catch { error.value = '没能打开分享，再试一次吧。' }
}
function close(animate = false) {
  if (busy.value || closing.value) return
  if (menu.value || edit.value || confirmDelete.value) { menu.value = false; edit.value = null; confirmDelete.value = false; return }
  const target = animate && props.anchor?.(props.card.id)
  generation++
  loadingOriginal?.abort()
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) { emit('close'); return }
  if (!target) {
    closing.value = fadingOut.value = true
    return
  }
  const bounds = frame.value.getBoundingClientRect()
  closing.value = true
  frame.value.style.transform = `translate(${target.left - bounds.left}px, ${target.top - bounds.top + drag.value}px) scale(${target.width / frame.value.offsetWidth})`
  const duration = Number.parseFloat(getComputedStyle(frame.value).transitionDuration) * 1000
  closeTimer = setTimeout(() => emit('close'), duration || 280)
}
async function run(operation, after) {
  if (busy.value) return
  busy.value = true
  error.value = ''
  try {
    await operation()
    await store.refresh()
    after?.()
  } catch (e) { error.value = '刚才没能保存，再试一次吧。' }
  finally { busy.value = false }
}
function startEdit() {
  menu.value = false
  edit.value = { title: props.card.title, note: props.card.note, place: props.card.place, tags: props.card.tags.join('、') }
}
function saveEdit() {
  const { title, note, place, tags } = edit.value
  return run(() => updateCard(props.card.id, { title: title.trim(), note, place, tags: [...new Set(tags.split(/[、,，]/).map(t => t.trim()).filter(Boolean))] }), () => { edit.value = null })
}
</script>

<template>
  <dialog ref="modal" class="detail" :class="{ 'shared-entry': shared, 'detail-exit': fadingOut }"
    @animationend.self="fadingOut && $event.animationName === 'detail-exit' && $emit('close')"
    :aria-label="card.title" @cancel.prevent="close()" @keydown.left.self="$emit('step', -1)" @keydown.right.self="$emit('step', 1)">
    <div class="detail-top">
      <button type="button" aria-label="返回" @click="close()"><Icon name="back"/></button>
      <span>{{ groupName }} · {{ index + 1 }} / {{ total }}</span>
      <button type="button" aria-label="更多操作" :aria-expanded="menu" @click="menu = !menu"><Icon name="more"/></button>
    </div>
    <div class="detail-stage" :class="{ 'detail-is-flipped': flipped }">
      <div ref="frame" class="detail-frame" :class="{ closing, 'shared-frame': shared }" :style="shape">
        <div ref="surface" class="detail-surface" @pointerdown="viewer.pointerDown" @pointermove="viewer.pointerMove"
          @pointerup="viewer.pointerEnd" @pointercancel="viewer.pointerEnd" @lostpointercapture="viewer.pointerEnd" @wheel="viewer.wheel">
          <div class="flip-card" :class="{ flipped }">
            <div class="card-face card-front" :aria-hidden="flipped">
              <div class="detail-image-mat" :style="transforms">
                <img v-if="original || thumb || preview" :src="original || thumb || preview" :alt="card.title"
                  decoding="async" draggable="false">
              </div>
            </div>
            <div class="card-face card-back" :aria-hidden="!flipped">
              <p class="card-note">{{ card.note || '想记住什么？点「编辑」，写一句话吧。' }}</p>
              <div class="back-address">
                <div class="postmarks">
                  <span class="postmark"><time>{{ date }}</time><span lang="en">COLLECTED</span></span>
                  <span class="stamp-frame"><img v-if="thumb || preview" :src="thumb || preview" alt="" decoding="async"></span>
                </div>
                <dl>
                  <div><dt>产地</dt><dd>{{ card.place || '—' }}</dd></div>
                  <div><dt>标签</dt><dd>{{ card.tags.join(' · ') || '—' }}</dd></div>
                  <div><dt>From</dt><dd>{{ receiver || '我' }}</dd><dt>To</dt><dd>未来的我</dd></div>
                </dl>
              </div>
            </div>
          </div>
        </div>
      </div>
      <div v-if="!flipped" class="detail-caption">
        <h2>{{ card.title }}</h2>
        <p><time>{{ date }}</time> · {{ groupName }}<template v-if="card.place"> · {{ card.place }}</template></p>
        <ul v-if="card.tags?.length" aria-label="标签"><li v-for="tag in card.tags" :key="tag">{{ tag }}</li></ul>
      </div>
      <div class="detail-hint">{{ flipped ? '背面 · 点「看正面」翻回去' : zoomed ? '再轻点一下，回到适应屏幕' : '轻点放大看原图，双指也能缩放' }}</div>
    </div>
    <div class="detail-bottom">
      <p v-if="error" role="alert">{{ error }}</p>
      <form v-if="edit" class="detail-edit detail-panel" @submit.prevent="saveEdit">
        <label>标题<input v-model="edit.title" required></label>
        <label>备注<textarea v-model="edit.note"></textarea></label>
        <label>产地<input v-model="edit.place"></label>
        <label>标签<input v-model="edit.tags" placeholder="用顿号分隔"></label>
        <button type="button" :disabled="busy" @click="edit = null">取消</button><button :disabled="busy || !edit.title.trim()">保存</button>
      </form>
      <div v-else-if="confirmDelete" class="detail-confirm detail-panel"><p>把「{{ card.title }}」放进最近删除吗？七天内还能找回来。</p><button :disabled="busy" @click="confirmDelete = false">取消</button><button class="danger" :disabled="busy" @click="run(() => deleteCard(card.id), () => $emit('removed'))">确认删除</button></div>
      <div v-else-if="menu" class="detail-panel detail-controls">
        <button :disabled="index === 0" @click="$emit('step', -1)">上一张</button>
        <button :disabled="index === total - 1" @click="$emit('step', 1)">下一张</button>
        <button :disabled="flipped" @click="menu = false; viewer.toggle()">{{ zoomed ? '适应屏幕' : '放大' }}</button>
        <select aria-label="移动合集" :disabled="busy" :value="card.categoryId || ''" @change="run(() => moveCard(card.id, $event.target.value || null), () => { menu = false })"><option value="">未分类</option><option v-for="c in categories" :key="c.id" :value="c.id">{{ c.name }}</option></select>
        <button :disabled="busy" @click="menu = false; confirmDelete = true">删除</button>
      </div>
      <div class="detail-toolbar">
        <button type="button" :disabled="busy" :aria-pressed="card.favorite" :aria-label="card.favorite ? '取消收藏' : '收藏'"
          @click="run(() => updateCard(card.id, { favorite: !card.favorite }))"><Icon name="heart"/></button>
        <button type="button" aria-label="分享预览图" @click="share"><Icon name="share"/></button>
        <button type="button" class="detail-flip-button" :disabled="busy || !!edit || confirmDelete || menu" @click="flip"><Icon name="flip"/>{{ flipped ? '看正面' : '翻面' }}</button>
        <button type="button" aria-label="编辑" :disabled="busy" @click="startEdit"><Icon name="edit"/></button>
      </div>
    </div>
  </dialog>
</template>
