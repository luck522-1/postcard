<script setup>
import {ref} from 'vue'
import {useRouter} from 'vue-router'
import gift from '../../gift.json'
import {changeGift} from '../db/gift'
const props = defineProps({ first: Boolean })
const router = useRouter()
const stage = ref(0)
const opening = ref(false)
function openLetter() {
  opening.value = true
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) stage.value = 1
}
const nickname = ref('')
const error = ref('')
async function finish(name) {
  try {
    await changeGift({welcomed:true,nickname:name.trim()})
    await router.replace('/')
  } catch { error.value='刚才没记住你的选择，再点一次试试。' }
}
</script>
<template>
<section class="letter-page">
  <template v-if="stage === 0"><div class="envelope" :class="{open:opening}" @transitionend="stage=1" aria-hidden="true"><i/></div><h1>有一封信给你</h1><button class="action primary-action" :disabled="opening" @click="openLetter">轻轻拆开</button></template>
  <template v-if="stage === 1"><article class="gift-paper"><h2>{{ gift.greeting }}</h2><p v-for="line in gift.paragraphs" :key="line">{{ line }}</p><footer>{{ gift.signature }}</footer></article>
    <button v-if="first" class="action primary-action" @click="stage=2">读完了</button><RouterLink v-else class="action" to="/settings">收好这封信</RouterLink></template>
  <form v-if="stage === 2" @submit.prevent="finish(nickname)"><h1>怎么称呼你？</h1><label>你的昵称<input v-model="nickname" maxlength="30" autocomplete="nickname"></label><button class="action primary-action">打开收藏册</button><button class="action" type="button" @click="finish('')">先跳过</button></form>
  <p v-if="error" role="alert">{{ error }}</p>
</section>
</template>
