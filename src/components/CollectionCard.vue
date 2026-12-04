<script setup>
import { onBeforeUnmount } from 'vue'
import Icon from './Icon.vue'
import Thumbnail from './Thumbnail.vue'
const props = defineProps({ category: Object, members: Array, cover: Object })
const emit = defineEmits(['edit', 'open'])
let timer
let held = false
let start
function cancel() { clearTimeout(timer) }
function down(e) {
  cancel()
  held = false
  if (!props.category.id || e.button !== 0) return
  start = [e.clientX, e.clientY]
  timer = setTimeout(() => { held = true; navigator.vibrate?.(10); emit('edit') }, 550)
}
function moved(e) {
  if (start && Math.hypot(e.clientX-start[0], e.clientY-start[1]) > 8) cancel()
}
function open() {
  if (!held) emit('open')
  held = false
}
onBeforeUnmount(cancel)
</script>
<template>
  <article class="stack">
    <button class="cover" @pointerdown="down" @pointermove="moved" @pointerup="cancel" @pointerleave="cancel" @pointercancel="cancel" @contextmenu.prevent @click="open">
      <Thumbnail v-if="cover" :key="cover.id" :card="cover" />
      <Icon v-else class="empty-cover-icon" name="postcard" />
      <span class="caption"><strong>{{ category.name }}</strong><small>{{ members.length }} 张</small></span>
      <span v-if="$attrs['data-cover'] !== undefined" class="home-seal" aria-hidden="true">{{ category.name.slice(0, 1) }}</span>
    </button>
    <button v-if="category.id" class="edit-collection" :aria-label="'编辑' + category.name" @click="$emit('edit')">
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" aria-hidden="true"><circle v-for="x in [5,12,19]" :key="x" :cx="x" cy="12" r="1"/></svg>
    </button>
  </article>
</template>
