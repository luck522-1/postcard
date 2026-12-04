<script setup>
import { ref, onMounted, onBeforeUnmount } from 'vue'
import { getThumbnail } from '../db/postcards'
const props = defineProps({ card: Object })
const url = ref('')
const failed = ref(false)
let closed = false
onMounted(async () => {
  try {
    const blob = await getThumbnail(props.card.id)
    if (!closed) url.value = URL.createObjectURL(blob)
  } catch { failed.value = true }
})
onBeforeUnmount(() => { closed = true; if (url.value) URL.revokeObjectURL(url.value) })
</script>
<template>
  <div class="photo" :style="{ aspectRatio: card.width + '/' + card.height, backgroundColor: card.dominantColor }">
    <img v-if="url" :src="url" :alt="card.title" loading="lazy" decoding="async" @error="failed = true">
    <span v-if="failed">暂时看不到，点开试试</span>
  </div>
</template>
