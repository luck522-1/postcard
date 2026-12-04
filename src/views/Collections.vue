<script setup>
import { computed, ref, onMounted, onUnmounted, nextTick } from 'vue'
import { useRouter } from 'vue-router'
import HomeFeature from '../components/HomeFeature.vue'
import './home.css'
import CollectionCard from '../components/CollectionCard.vue'
import Icon from '../components/Icon.vue'
import { updateCard } from '../db/postcards'
import { listCategories, writeCategory, removeCategory } from '../db/categories'
import { usePostcards } from '../stores/postcards'
import gift from '../../gift.json'
import {giftState,needsBackup} from '../db/gift'
import BackupPanel from '../components/BackupPanel.vue'
const profile=ref(null)
const router = useRouter()
const store = usePostcards()
const rows = ref([])
const dialog = ref(null)
const draft = ref({})
const deleting = ref(false)
const busy = ref(false)
const error = ref('')
const pageError = ref('')
const ready = ref(false)
const virtual = { id: null, name: '未分类' }
const groups = computed(() => {
  const result = new Map()
  for (const card of store.cards) {
    const id = card.categoryId ?? null
    if (!result.has(id)) result.set(id, [])
    result.get(id).push(card)
  }
  return [...rows.value, virtual].map(category => {
    const members = result.get(category.id) || []
    return { category, members, cover: members.find(c => c.id === category.coverPostcardId) || members[0] }
  })
})
const members = computed(() => groups.value.find(g => g.category.id === draft.value.id)?.members || [])
async function refresh() {
  try {
    const [categories] = await Promise.all([listCategories(), store.refresh()])
    profile.value = await giftState()
    rows.value = categories
    ready.value = true
    pageError.value = ''
  } catch { pageError.value = '暂时打不开合集，回到首页再试一次吧。' }
}
const today = ref(Date.now())
const localDate = computed(() => new Date(today.value))
const greeting = computed(() => {
  const hour = localDate.value.getHours()
  const opening = hour < 11 ? '早安' : hour < 14 ? '中午好' : hour < 18 ? '下午好' : '晚上好'
  return profile.value?.nickname ? opening + '，' + profile.value.nickname : opening
})
const featured = computed(() => {
  const cards = store.cards
  if (!cards.length) return null
  const now = localDate.value
  const sameDay = cards.find(card => {
    const date = new Date(card.createdAt)
    return date.getFullYear() < now.getFullYear() && date.getMonth() === now.getMonth() && date.getDate() === now.getDate()
  })
  const dayNumber = Date.UTC(now.getFullYear(), now.getMonth(), now.getDate()) / 86400000
  return sameDay || cards[dayNumber % cards.length]
})
const featuredCollection = computed(() => rows.value.find(row => row.id === featured.value?.categoryId)?.name)
const favoriteBusy = ref(false)
const favoriteError = ref('')
async function toggleFavorite() {
  if (favoriteBusy.value || !featured.value) return
  const card = featured.value
  favoriteBusy.value = true
  favoriteError.value = ''
  try {
    await updateCard(card.id, { favorite: !card.favorite })
    await store.refresh()
  } catch { favoriteError.value = '刚才没能收藏，再点一次试试。' }
  finally { favoriteBusy.value = false }
}

const compactTitle = ref(false)
const title = ref(null)
let observer
let themeMedia
function updateTheme() {
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', themeMedia.matches ? '#1A1417' : '#FBF7F4')
}
let clock
onMounted(() => {
  void refresh()
  observer = new IntersectionObserver(([entry]) => { compactTitle.value = !entry.isIntersecting })
  observer.observe(title.value)
  themeMedia = matchMedia('(prefers-color-scheme: dark)')
  updateTheme()
  themeMedia.addEventListener('change', updateTheme)
  clock = setInterval(() => { today.value = Date.now() }, 60000)
})
onUnmounted(() => {
  clearInterval(clock)
  observer?.disconnect()
  themeMedia?.removeEventListener('change', updateTheme)
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', '#0f0e0c')
})
async function edit(row) {
  draft.value = { id: row?.id, name: row?.name || '', coverPostcardId: row?.coverPostcardId || null, position: row ? rows.value.findIndex(c => c.id === row.id) : rows.value.length }
  deleting.value = false
  error.value = ''
  await nextTick()
  dialog.value.showModal()
}
async function submit() {
  if (busy.value) return
  busy.value = true
  try {
    if (deleting.value) await removeCategory(draft.value.id)
    else await writeCategory(draft.value)
    await refresh()
    dialog.value.close()
  } catch (e) { error.value = '没能存好，看看合集名称和封面，再试一次吧。' }
  finally { busy.value = false }
}
</script>
<template>
  <section class="home-page">
    <div class="home-compact" :class="{ visible: compactTitle }" aria-hidden="true">{{ gift.appName }}</div>
    <header class="home-heading">
      <h1 ref="title">{{ gift.appName }}</h1>
      <p class="home-greeting">{{ greeting }}，今天也值得收藏</p>
      <p v-if="ready" class="home-count">共 {{ store.cards.length }} 张 · {{ rows.length }} 个合集</p>
    </header>
    <p v-if="pageError || store.loadError" role="alert">{{ pageError || store.loadError }}</p>
    <template v-else-if="ready">
      <HomeFeature v-if="featured" :key="featured.id" :card="featured" :collection="featuredCollection"
        :busy="favoriteBusy" @favorite="toggleFavorite"/>
      <p v-if="favoriteError" role="alert">{{ favoriteError }}</p>
      <BackupPanel v-if="profile && needsBackup(profile,store.cards.length,today)" reminder @changed="refresh"/>
      <div v-if="!store.cards.length" class="gift-section"><Icon name="envelope"/><h2>从一张喜欢的明信片开始</h2><ol><li>去相册，挑几张喜欢的图。</li><li>选个合集，把它们放在一起。</li><li>轻点明信片翻到背面，点「编辑」写一句话。</li></ol><RouterLink class="action primary-action" to="/add">去相册挑一挑</RouterLink></div>
      <div class="home-section-heading"><h2>合集</h2><RouterLink to="/all">查看全部</RouterLink></div>
      <div class="collection-grid">
        <CollectionCard v-for="(g, index) in groups.filter(group => group.category.id || group.members.length)" :key="g.category.id || 'loose'" v-bind="g" :data-cover="index % 4" @edit="edit(g.category)" @open="router.push('/collections/' + (g.category.id || 'unfiled'))"/>
        <button class="new-collection" @click="edit()"><Icon name="add"/>新建合集</button>
      </div>
    </template>
    <dialog ref="dialog" class="sheet" aria-labelledby="editor-title" @cancel="busy && $event.preventDefault()">
      <form @submit.prevent="submit">
        <h2 id="editor-title">{{ deleting ? '删除合集？' : draft.id ? '编辑合集' : '新建合集' }}</h2>
        <p v-if="deleting">「{{ draft.name }}」中的明信片会移入「未分类」，照片和手记都会保留。七天内可以去「最近删除」找回这个合集。</p>
        <template v-else>
          <label>合集名称<input v-model="draft.name" required autofocus></label>
          <template v-if="draft.id">
            <label>封面<select v-model="draft.coverPostcardId"><option :value="null">最新加入的一张</option><option v-for="c in members" :key="c.id" :value="c.id">{{ c.title }}</option></select></label>
            <label>排序位置<select v-model="draft.position"><option v-for="(_,i) in rows" :key="i" :value="i">第 {{ i+1 }} 位</option></select></label>
            <button type="button" @click="deleting = true">删除合集</button>
          </template>
        </template>
        <p v-if="error" role="alert">{{ error }}</p>
        <div class="sheet-actions"><button type="button" :disabled="busy" @click="dialog.close()">取消</button><button :class="{danger: deleting}" :disabled="busy || (!deleting && !draft.name?.trim())">{{ deleting ? '确认删除' : '保存' }}</button></div>
      </form>
    </dialog>
  </section>
</template>
