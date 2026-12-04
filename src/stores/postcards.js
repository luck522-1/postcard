import { defineStore } from 'pinia'
import { listCards } from '../db/postcards'

export const usePostcards = defineStore('postcards', {
  state: () => ({ cards: [], loaded: false, loadError: '', notice: '' }),
  actions: {
    async refresh() {
      this.loadError = ''
      try {
        this.cards = await listCards()
        this.loaded = true
      } catch {
        this.loadError = '暂时打不开收藏册，关掉再打开试试。'
      }
    }
  }
})
