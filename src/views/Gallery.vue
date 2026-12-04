<script setup>
import { computed, ref, onMounted, onBeforeUnmount, watch, nextTick } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import Detail from '../components/Detail.vue'
import Icon from '../components/Icon.vue'
import Thumbnail from '../components/Thumbnail.vue'
import { listCategories, moveCards } from '../db/categories'
import { addCardTags, deleteCards, getThumbnail } from '../db/postcards'
import { usePostcards } from '../stores/postcards'
const props = defineProps({ category: String })
const store = usePostcards()
const categories = ref([])
const selecting = ref(false)
const picked = ref([])
const query = ref('')
const sort = ref('latest')
const activeTags = ref([])
const sheet = ref(null)
const action = ref('')
const destination = ref('')
const tagText = ref('')
const batchError = ref('')
const entering = ref(null)
const preview = ref(null)
let hold
let start
let suppressClick = false
const ready = ref(false)
const busy = ref(false)
const error = ref('')
const current = computed(() => categories.value.find(c => c.id === props.category))
const missing = computed(() => props.category && props.category !== 'unfiled' && !current.value)
const title = computed(() => !props.category ? '全部明信片' : props.category === 'unfiled' ? '未分类' : current.value?.name || '合集')
const sourceCards = computed(() => props.category ? store.cards.filter(c => c.categoryId === (current.value?.id ?? null)) : store.cards)
const tags = computed(() => [...new Set(sourceCards.value.flatMap(card => card.tags || []))].sort((a,b) => a.localeCompare(b,'zh-CN')))
const cards = computed(() => {
  const term = query.value.trim().toLowerCase()
  const visible = sourceCards.value.filter(card =>
    [card.title, card.note, card.place, ...(card.tags || [])].some(value => (value || '').toLowerCase().includes(term))
    && activeTags.value.every(tag => card.tags?.includes(tag)))
  if (sort.value === 'oldest') return visible.reverse()
  if (sort.value === 'favorite') return visible.sort((a,b) => Number(!!b.favorite) - Number(!!a.favorite))
  return visible
})
function toggleTag(tag) {
  activeTags.value = activeTags.value.includes(tag) ? activeTags.value.filter(value => value !== tag) : [...activeTags.value, tag]
}
watch(tags, available => {
  activeTags.value = activeTags.value.filter(tag => available.includes(tag))
})
watch(cards, visible => {
  const ids = new Set(visible.map(card => card.id))
  picked.value = picked.value.filter(id => ids.has(id))
})
const route = useRoute()
const router = useRouter()
const selectedIndex = computed(() => cards.value.findIndex(card => card.id === route.query.card))
const selected = computed(() => cards.value[selectedIndex.value])
const prefetched = ref(null)
watch(selectedIndex, (index, previous) => {
  if (index < 0) { prefetched.value = null; return }
  const direction = previous >= 0 && index < previous ? -1 : 1
  const next = cards.value[index + direction] || cards.value[index - direction]
  if (!next) { prefetched.value = null; return }
  if (next.id === prefetched.value?.id) return
  prefetched.value = { id: next.id, blob: getThumbnail(next.id).catch(() => undefined) }
}, { flush: 'post' })
const imageOrder = computed(() => new Map(cards.value.map((card, index) => [card.id, index])))
const columns = computed(() => {
  const result = [[], []]
  const heights = [0, 0]
  for (const card of cards.value) {
    const col = heights[0] <= heights[1] ? 0 : 1
    result[col].push(card)
    heights[col] += card.height / card.width
  }
  return result
})
function detailLocation(id) {
  return { query: id ? { ...route.query, card: id } : { ...route.query, card: undefined } }
}
function step(offset) {
  const next = cards.value[selectedIndex.value + offset]
  if (next) router.replace(detailLocation(next.id))
}
function closeDetail() { router.replace(detailLocation()) }
async function openDetail(event, id, navigate) {
  if (suppressClick) { activate(event, id); return }
  if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) {
    return navigate(event)
  }
  event.preventDefault()
  if (entering.value) return
  const photo = event.currentTarget.querySelector('.photo')
  const image = photo?.querySelector('img')
  preview.value = image?.naturalWidth ? { id, url: image.currentSrc } : null
  const update = async () => {
    photo?.style.removeProperty('view-transition-name')
    await router.replace(detailLocation(id))
    await nextTick()
  }
  if (!photo || !document.startViewTransition || matchMedia('(prefers-reduced-motion: reduce)').matches) return update()
  entering.value = id
  photo.style.viewTransitionName = 'postcard'
  try {
    const transition = document.startViewTransition(update)
    await transition.finished
  } catch {
    if (route.query.card !== id) await update()
  } finally {
    photo.style.removeProperty('view-transition-name')
    entering.value = null
  }
}
function anchor(id) {
  return document.getElementById('photo-' + id)?.getBoundingClientRect()
}
async function refresh() {
  categories.value = await listCategories()
  await store.refresh()
  ready.value = true
}
onMounted(async () => { try { await refresh() } catch { error.value = '无法读取合集。' } })
onBeforeUnmount(() => { store.notice = ''; cancelHold() })
function toggleCard(id) {
  picked.value = picked.value.includes(id) ? picked.value.filter(value => value !== id) : [...picked.value, id]
}
function finishSelection() {
  suppressClick = false
  selecting.value = false
  picked.value = []
}
function cancelHold() { clearTimeout(hold) }
function pointerDown(e, id) {
  cancelHold()
  suppressClick = false
  if (e.button !== 0 || selecting.value) return
  start = [e.clientX, e.clientY]
  hold = setTimeout(() => {
    suppressClick = true
    navigator.vibrate?.(10)
    selecting.value = true
    picked.value = [id]
  }, 550)
}
function pointerMove(e) {
  if (start && Math.hypot(e.clientX - start[0], e.clientY - start[1]) > 8) cancelHold()
}
function activate(e, id) {
  e.preventDefault()
  if (!suppressClick || e.detail === 0) toggleCard(id)
  suppressClick = false
}
const newTags = computed(() => [...new Set(tagText.value.split(/[、,，]/).map(tag => tag.trim()).filter(Boolean))])
async function openBatch(kind) {
  action.value = kind
  destination.value = ''
  tagText.value = ''
  batchError.value = ''
  await nextTick()
  sheet.value.showModal()
}
async function applyBatch() {
  if (busy.value || !picked.value.length || (action.value === 'tags' && !newTags.value.length)) return
  const ids = [...picked.value]
  const kind = action.value
  busy.value = true
  batchError.value = ''
  try {
    if (kind === 'move') await moveCards(ids, destination.value || null)
    else if (kind === 'tags') await addCardTags(ids, newTags.value)
    else await deleteCards(ids)
    await refresh()
    store.notice = kind === 'move' ? '已移动 ' + ids.length + ' 张' : kind === 'tags' ? '已为 ' + ids.length + ' 张添加标签' : '已删除 ' + ids.length + ' 张'
    sheet.value.close()
    finishSelection()
  } catch (e) { batchError.value = '刚才没能保存，回到列表再试一次吧。' }
  finally { busy.value = false }
}
</script>

<template>
  <section>
    <header><h1>{{ title }}</h1><p v-if="ready && !missing">共 {{ sourceCards.length }} 张</p></header>
    <p v-if="store.notice" role="status">{{ store.notice }}</p>
    <p v-if="error || store.loadError" role="alert">{{ error || store.loadError }}</p>
    <p v-if="!ready && !error">正在读取收藏…</p>
    <div v-else-if="missing" class="empty"><h2>这个合集已被删除</h2><RouterLink class="action" to="/">返回合集</RouterLink></div>
    <div v-else-if="ready && !sourceCards.length" class="empty">
      <Icon name="postcard"/><h2>{{ category ? '这里还没有明信片' : '还没有明信片' }}</h2>
      <p>{{ category ? '把属于这个合集的明信片放进来。' : '从相册挑几张，开始你的收藏册' }}</p>
      <RouterLink class="action primary-action" :to="{ path: '/add', query: current ? { category: current.id } : {} }">去相册挑一张</RouterLink>
    </div>
    <template v-else-if="ready">
      <div class="gallery-tools">
        <input v-model="query" type="search" aria-label="搜索明信片" placeholder="搜索标题、备注、标签、产地">
        <div class="gallery-actions">
          <select v-model="sort" aria-label="明信片排序">
            <option value="latest">最新加入</option><option value="oldest">最早加入</option><option value="favorite">星标优先</option>
          </select>
          <button type="button" @click="selecting ? finishSelection() : selecting = true">{{ selecting ? '退出多选' : '多选' }}</button>
        </div>
        <div v-if="tags.length" class="tag-strip" aria-label="筛选标签">
          <button v-for="tag in tags" :key="tag" :aria-pressed="activeTags.includes(tag)" @click="toggleTag(tag)">{{ tag }}</button>
        </div>
        <div v-if="selecting" class="gallery-actions batch-actions">
          <span role="status">已选 {{ picked.length }} 张</span>
          <button :disabled="!picked.length" @click="openBatch('move')">移动</button>
          <button :disabled="!picked.length" @click="openBatch('tags')">加标签</button>
          <button :disabled="!picked.length" @click="openBatch('delete')">删除</button>
        </div>
      </div>
      <div v-if="!cards.length" class="empty"><h2>没找到符合条件的明信片</h2><p>换个关键词，或取消部分标签试试。</p></div>
      <div v-else class="masonry">
        <div v-for="(column, index) in columns" :key="index" class="masonry-column">
          <div v-for="card in column" :key="card.id" :style="{ '--photo-delay': Math.min(imageOrder.get(card.id), 10) }">
            <RouterLink
              :to="detailLocation(card.id)" replace custom v-slot="{ href, navigate }">
              <button v-if="selecting" class="photo-select" :class="{ picked: picked.includes(card.id) }" type="button" :aria-label="card.title" :aria-pressed="picked.includes(card.id)" @pointerdown="suppressClick = false" @click="activate($event, card.id)">
                <Thumbnail :card="card"/><span class="pick-mark" aria-hidden="true">{{ picked.includes(card.id) ? '✓' : '' }}</span>
              </button>
              <a v-else :id="'photo-' + card.id" :href="href" class="photo-link" :aria-label="card.title"
                @pointerdown="pointerDown($event, card.id)" @pointermove="pointerMove" @pointerup="cancelHold" @pointerleave="cancelHold" @pointercancel="cancelHold" @contextmenu.prevent
                @click="openDetail($event, card.id, navigate)">
                <Thumbnail :card="card"/>
                <svg v-if="card.favorite" class="photo-star" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 2l3 6 7 1-5 5 1 8-6-4-6 4 1-8-5-5 7-1z"/></svg>
              </a>
            </RouterLink>
            <span v-if="selecting" class="selected-title">{{ card.title }}</span>
          </div>
        </div>
      </div>
    </template>
    <dialog ref="sheet" class="sheet" aria-labelledby="batch-title" @cancel="busy && $event.preventDefault()">
      <form @submit.prevent="applyBatch">
        <h2 id="batch-title">{{ action === 'move' ? '移动明信片' : action === 'tags' ? '添加标签' : '删除明信片？' }}</h2>
        <label v-if="action === 'move'">目标合集<select v-model="destination"><option value="">未分类</option><option v-for="item in categories" :key="item.id" :value="item.id">{{ item.name }}</option></select></label>
        <label v-else-if="action === 'tags'">标签<input v-model="tagText" placeholder="用顿号或逗号分隔"></label>
        <p v-else>把这 {{ picked.length }} 张放进「最近删除」吗？七天内还能找回来。</p>
        <p v-if="batchError" role="alert">{{ batchError }}</p>
        <div class="sheet-actions">
          <button type="button" :disabled="busy" @click="sheet.close()">取消</button>
          <button :class="{ danger: action === 'delete' }" :disabled="busy || !picked.length || (action === 'tags' && !newTags.length)">{{ action === 'delete' ? '确认删除' : '确认' }}</button>
        </div>
      </form>
    </dialog>
    <Detail v-if="selected && !selecting" :card="selected" :index="selectedIndex" :total="cards.length" :categories="categories" :anchor="anchor" :shared="entering === selected.id" :prefetched="prefetched" :preview="preview?.id === selected.id ? preview.url : ''" @step="step" @close="closeDetail" @removed="closeDetail"/>
  </section>
</template>
