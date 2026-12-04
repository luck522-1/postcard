<script setup>
import Icon from './Icon.vue'
const items = [
  { to: '/', icon: 'collections', label: '合集' },
  { to: '/all', icon: 'all', label: '全部' },
  { to: '/add', icon: 'add', label: '添加' },
  { to: '/settings', icon: 'settings', label: '设置' }
]
</script>
<template>
  <nav aria-label="主导航">
    <RouterLink v-for="item in items" :key="item.to" :to="item.to" :class="{ add: item.icon === 'add' }" :aria-label="item.label">
      <span class="icon-wrap"><Icon :name="item.icon" /></span>
      <span v-if="item.icon !== 'add'">{{ item.label }}</span>
    </RouterLink>
  </nav>
</template>
