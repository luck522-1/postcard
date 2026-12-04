import { createApp } from 'vue'
import { createPinia } from 'pinia'
import { createRouter, createWebHashHistory } from 'vue-router'
import App from './App.vue'
import AddConfirm from './views/AddConfirm.vue'
import './styles/import.css'
import Collections from './views/Collections.vue'
import './styles/collections.css'
import Gallery from './views/Gallery.vue'
import Settings from './views/Settings.vue'
import { initializeAndroid, isAndroid } from '#platform'
import { retryOriginalCleanup } from './db/postcards'
import { registerWorker } from './services/pwa'
import './styles/tokens.css'
import './styles/base.css'
import './styles/texture.css'
import './styles/detail.css'

import Letter from './views/Letter.vue'
import Trash from './views/Trash.vue'
import About from './views/About.vue'
import {giftState,purgeTrash} from './db/gift'
import './styles/gift.css'
const routes = [
  {path:'/welcome',component:Letter,props:{first:true}},
  {path:'/letter',component:Letter},
  {path:'/trash',component:Trash},
  {path:'/about',component:About},
  { path: '/', component: Collections },
  { path: '/all', component: Gallery },
  { path: '/collections/:category', component: Gallery, props: true },
  { path: '/add', component: AddConfirm },
  { path: '/settings', component: Settings },
  { path: '/:pathMatch(.*)*', redirect: '/' }
]
const router = createRouter({ history: createWebHashHistory(), routes })
async function start() {
  router.beforeEach(async to => {
    try {
      const state = await giftState()
      if (!state.welcomed && to.path !== '/welcome') return '/welcome'
      if (state.welcomed && to.path === '/welcome') return '/'
    } catch { return true }
  })
  await purgeTrash().catch(() => {})
  if (isAndroid) await retryOriginalCleanup().catch(error => console.warn('原图清理暂不可用', error))
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') void purgeTrash().catch(() => {})
  })
  createApp(App).use(createPinia()).use(router).mount('#app')
  await router.isReady()
  if (isAndroid) initializeAndroid(router)
  else void registerWorker()
}
void start()



import './styles/gallery.css'

