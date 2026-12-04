<script setup>
import { ref } from 'vue'
import Icon from './Icon.vue'
import Thumbnail from './Thumbnail.vue'

defineProps({ card: Object, collection: String, busy: Boolean })
const emit = defineEmits(['favorite'])
const pulse = ref(false)
function favorite() {
  pulse.value = true
  emit('favorite')
}
function dateLabel(value) {
  return new Intl.DateTimeFormat('zh-CN', {
    year: 'numeric', month: '2-digit', day: '2-digit'
  }).format(value).replaceAll('/', '.')
}
</script>

<template>
  <article class="home-feature">
    <Thumbnail :card="card" />
    <RouterLink class="home-feature-link" :to="{ path: '/all', query: { card: card.id } }">
      <span class="home-feature-label">今日一张</span>
      <span class="home-feature-caption">
        <strong>{{ card.title }}</strong>
        <small>{{ dateLabel(card.createdAt) }} · {{ collection || '未分类' }}</small>
      </span>
    </RouterLink>
    <button class="home-heart" type="button" :aria-pressed="card.favorite"
      :aria-label="card.favorite ? '取消收藏' : '收藏这张明信片'" :disabled="busy"
      :class="{ pulse }" @click="favorite" @animationend="pulse = false">
      <Icon name="heart"/>
    </button>
  </article>
</template>
