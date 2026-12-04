<script setup>
import { ref, onMounted, onBeforeUnmount } from 'vue'
import { useRoute, useRouter, onBeforeRouteLeave } from 'vue-router'
import { isAndroid } from '#platform'
import { requestPersistence } from '../services/storage'
import { prepareImage } from '../services/images'
import { listCategories } from '../db/categories'
import { saveCard } from '../db/postcards'
import { usePostcards } from '../stores/postcards'

const router = useRouter()
const route = useRoute()
const store = usePostcards()
const categories = ref([])
const categoryId = ref(null)
const drafts = ref([])
const busy = ref('')
const current = ref(0)
const total = ref(0)
const issues = ref([])
const result = ref('')
let active = true
onMounted(async () => {
  try {
    categories.value = await listCategories()
    categoryId.value = categories.value.find(c => c.id === route.query.category)?.id ?? null
  }
  catch { issues.value.push('暂时打不开收藏册，关掉再打开试试。') }
})
onBeforeRouteLeave(() => busy.value !== '正在收藏')
onBeforeUnmount(() => {
  active = false
  drafts.value.forEach(draft => URL.revokeObjectURL(draft.preview))
})
async function selectFiles(event) {
  const files = Array.from(event.target.files)
  event.target.value = ''
  if (!files.length || busy.value) return
  issues.value = []
  result.value = ''
  busy.value = '正在准备'
  total.value = files.length
  try {
    for (const [index, file] of files.entries()) {
      if (!active) break
      current.value = index + 1
      try {
        const image = await prepareImage(file)
        if (!active) break
        drafts.value.push({ ...image, file, title: file.name, preview: URL.createObjectURL(image.thumb) })
      } catch (error) { issues.value.push(file.name + '：这张图没能打开，试试从相册重新选一张。') }
    }
  } finally { busy.value = '' }
}

async function save() {
  if (busy.value || !drafts.value.length) return
  const batch = [...drafts.value]
  busy.value = '正在收藏'
  issues.value = []
  total.value = batch.length
  let saved = 0
  try {
    for (const [index, draft] of batch.entries()) {
      current.value = index + 1
      const { file, thumb, width, height, dominantColor } = draft
      const now = Date.now()
      try {
        const id = Array.from(crypto.getRandomValues(new Uint8Array(16)), n => n.toString(16).padStart(2, '0')).join('')
        await saveCard({
          id, categoryId: categoryId.value, title: draft.title.trim() || file.name,
          note: '', tags: [], place: '', lonLat: null, favorite: false,
          width, height, dominantColor, fileName: file.name, mimeType: file.type,
          size: file.size, createdAt: now, updatedAt: now
        }, thumb, file)
        saved++
        if (!isAndroid && saved === 1) void requestPersistence(true)
        drafts.value.splice(drafts.value.indexOf(draft), 1)
        URL.revokeObjectURL(draft.preview)
      } catch (error) {
        issues.value.push(file.name + (error.name === 'QuotaExceededError' ? '：手机快装满了，腾一点空间再试试。' : '：刚才没能收好，再点一次保存吧。'))
      }
    }
    result.value = '已保存 ' + saved + ' 张明信片'
  } finally { busy.value = '' }
  if (!drafts.value.length) {
    store.notice = result.value
    await router.push('/all')
  }
}
</script>
<template>
  <section class="import-page">
    <header><h1>添加明信片</h1><p>从相册挑几张吧，这里会留下一份清晰的照片。</p></header>
    <div v-if="busy" class="progress-track" role="progressbar" :aria-label="busy" :aria-valuenow="current" :aria-valuemax="total" aria-valuemin="0">
      <i :style="{ width: (100 * current / total) + '%' }" />
    </div>
    <p v-if="busy" role="status">{{ busy }} {{ current }} / {{ total }}</p>
    <label class="action primary-action picker">从相册选图<input type="file" accept="image/*" multiple :disabled="!!busy" @change="selectFiles"></label>
    <template v-if="drafts.length">
      <div class="drafts">
        <label v-for="draft in drafts" :key="draft.preview">
          <img :src="draft.preview" alt="">
          标题<input v-model="draft.title" type="text" :disabled="!!busy">
        </label>
      </div>
      <label>保存到合集<select v-model="categoryId" :disabled="!!busy"><option :value="null">未分类</option><option v-for="c in categories" :key="c.id" :value="c.id">{{ c.name }}</option></select></label>
      <button class="action primary-action" :disabled="!!busy" @click="save">保存 {{ drafts.length }} 张</button>
    </template>
    <p v-if="result" role="status">{{ result }}</p>
    <ul v-if="issues.length" aria-live="polite"><li v-for="(issue,i) in issues" :key="i">{{ issue }}</li></ul>
  </section>
</template>



