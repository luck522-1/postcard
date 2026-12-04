<script setup>
import { applyUpdate, applyingUpdate, waitingWorker } from './services/pwa'
import BottomNav from './components/BottomNav.vue'
</script>

<template>
  <main>
    <RouterView v-slot="{ Component, route }">
      <Transition name="page" mode="out-in">
        <component :is="Component" :key="route.path" />
      </Transition>
    </RouterView>
  </main>
  <div v-if="waitingWorker && $route.path !== '/add'" class="update-banner" role="status">
    <span>有新版本</span>
    <button class="action" :disabled="applyingUpdate" @click="applyUpdate">{{ applyingUpdate ? '正在刷新…' : '点击刷新' }}</button>
  </div>
  <BottomNav v-if="!['/welcome','/letter'].includes($route.path)" />
</template>

