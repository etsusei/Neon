<template>
  <div class="search-warpper">
    <!-- 页内搜索框：移动端顶部搜索被隐藏后由此承担搜索入口 -->
    <!-- 页内搜索框：桌面（顶栏已去掉，入口是侧栏的放大镜）和手机上显示；保留顶栏的平板竖屏宽度用顶栏那个 -->
    <div class="page-search-container">
      <input
        ref="searchInput"
        class="page-search-input"
        v-model="localKeyword"
        type="search"
        enterkeyhint="search"
        :placeholder="$t('search.placeholder')"
        :aria-label="$t('search.action')"
        @keyup.enter="onSearch"
      />
      <button type="button" class="page-search-btn" :aria-label="$t('search.action')" @click="onSearch">
        <svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="2" viewBox="0 0 24 24" aria-hidden="true">
          <circle cx="11" cy="11" r="8"></circle>
          <path d="M21 21l-4.35-4.35"></path>
        </svg>
      </button>
    </div>

    <!-- 分段切换：和设置页等处共用 .neon-seg，四个结果页都保持挂载，切换不丢滚动位置 -->
    <div class="search-tabs neon-seg" role="tablist" :aria-label="$t('search.tabsLabel')">
      <button
        v-for="tab in tabs"
        :key="tab.key"
        type="button"
        role="tab"
        :aria-selected="activeTab === tab.key ? 'true' : 'false'"
        :class="{ active: activeTab === tab.key }"
        @click="activeTab = tab.key"
      >{{ $t(tab.label) }}</button>
    </div>

    <button v-if="current.error" class="neon-btn neon-btn--secondary" @click="loadPage(activeTab, true)">
      {{ $t('common.retry') }}
    </button>
    <p v-else-if="current.loaded && !current.items.length">{{ $t('common.empty') }}</p>
    <div class="search-panes" :key="keyword">
      <component
        v-for="tab in tabs" :key="tab.key" :is="tab.component" v-show="activeTab === tab.key"
        :result="pages[tab.key].items" :loading="pages[tab.key].loading"
        :has-more="pages[tab.key].more && !pages[tab.key].error"
        @load-more="loadPage(tab.key)"
      />
    </div>
  </div>
</template>

<script>
import listSearch from "../components/listSearch.vue"
import searchAlbum from "../components/searchAlbum.vue"
import searchArtist from "../components/searchArtist.vue"
import searchList from "../components/searchList.vue"
import {searchSongs,searchAlbums,searchArtists,searchLists,getSongsDetailBatch} from "../api/neteaseApi"

import { latestRequest } from '../utils/latestRequest'

const PAGE_SIZE = 20
const tabs = [
  { key: 'song', component: 'listSearch', label: 'search.tab.song', fetch: searchSongs, field: 'songs' },
  { key: 'album', component: 'searchAlbum', label: 'search.tab.album', fetch: searchAlbums, field: 'albums' },
  { key: 'artist', component: 'searchArtist', label: 'search.tab.artist', fetch: searchArtists, field: 'artists' },
  { key: 'list', component: 'searchList', label: 'search.tab.list', fetch: searchLists, field: 'playlists' }
]
const newPages = () => Object.fromEntries(tabs.map(tab => [
  tab.key, { items: [], offset: 0, loading: false, loaded: false, more: false, error: false }
]))

export default {
  components: { listSearch, searchAlbum, searchArtist, searchList },
  props: ['keyword'],
  data() {
    return {
      tabs, activeTab: 'song', localKeyword: '', pages: newPages(),
      searchRequest: latestRequest(), signal: null
    }
  },
  computed: {
    current() { return this.pages[this.activeTab] }
  },
  watch: {
    keyword: {
      immediate: true,
      handler(value) {
        // 换词时原子地替换四个分类，旧请求不能更新新页面的游标或 loading。
        this.signal = this.searchRequest.begin()
        this.pages = newPages()
        this.localKeyword = (value || '').trim()
        if (this.localKeyword) this.loadPage(this.activeTab)
        else this.$nextTick(() => {
          const input = this.$refs.searchInput
          if (input && input.offsetParent !== null) input.focus()
        })
      }
    },
    activeTab(key) {
      if (!this.pages[key].loaded) this.loadPage(key)
    }
  },
  beforeUnmount() {
    this.searchRequest.cancel()
  },
  methods: {
    onSearch() {
      const keyword = this.localKeyword.trim()
      if (!keyword) return
      if (keyword !== (this.keyword || '').trim()) {
        this.$router.push({ name: 'Search', params: { keyword } })
      } else if (this.current.error) this.loadPage(this.activeTab, true)
    },
    async loadPage(key, retry = false) {
      const page = this.pages[key]
      const keyword = (this.keyword || '').trim()
      const signal = this.signal
      if (!keyword || page.loading || (page.error && !retry) || (page.loaded && !page.more)) return
      page.loading = true
      page.error = false
      try {
        const tab = tabs.find(t => t.key === key)
        const { data } = await tab.fetch(keyword, page.offset, PAGE_SIZE, signal)
        if (signal.aborted) return
        if (Number(data.code) !== 200) throw new Error('Search failed')
        const items = data.result?.[tab.field] || []
        const start = page.items.length
        page.items.push(...items)
        page.offset += items.length
        page.more = items.length >= PAGE_SIZE
        page.loaded = true
        if (key === 'song' && items.length) this.fillCovers(page, start, items, signal)
      } catch {
        if (!signal.aborted) page.error = true
      } finally {
        if (!signal.aborted) page.loading = false
      }
    },
    async fillCovers(page, start, items, signal) {
      const songs = await getSongsDetailBatch(items.map(s => s.id), signal)
      if (signal.aborted) return
      const byId = new Map(songs.map(song => [String(song.id), song]))
      items.forEach((item, i) => {
        const song = page.items[start + i]
        const detail = byId.get(String(item.id))
        if (!detail || !song) return
        if (detail.al?.picUrl) song.album = { ...song.album, img1v1Url: detail.al.picUrl }
        if (detail.privilege) song.privilege = detail.privilege
      })
    }
  }
}
</script>

<style lang="scss" scoped>
.search-warpper{
  width: 100%;
  max-width: 1480px;
  height: 100%;
  display: flex;
  flex-direction: column;
  border-radius: 32px;
  text-align: left;
}

.page-search-container {
  display: flex;
  align-items: center;
  flex-shrink: 0;
  width: 100%;
  height: 44px;
  margin-bottom: 16px;
  padding-left: 18px;
  border-radius: 22px;
  background: var(--glass-l2);
  box-shadow: inset 0 0 0 1px var(--hair), inset 0 1px 0 var(--glass-l2-hi);
  transition: background-color 150ms var(--ease), box-shadow 150ms var(--ease);

  &:focus-within {
    background: var(--glass-l2-hover);
    box-shadow: inset 0 0 0 1px var(--ink-3), inset 0 1px 0 var(--glass-l2-hi);
  }
}

@media screen and (min-width: 521px) and (max-width: 768px),
  screen and (min-width: 768px) and (max-width: 1024px) and (orientation: portrait) {
  .page-search-container {
    display: none;
  }
}

.page-search-input {
  flex: 1;
  min-width: 0;
  height: 100%;
  border: none;
  outline: none;
  background: transparent;
  font: inherit;
  font-size: 15px;
  color: var(--ink-1);
  -webkit-appearance: none;
  appearance: none;

  &::placeholder {
    color: var(--ink-3);
  }

  &::-webkit-search-cancel-button {
    display: none;
  }
}

.page-search-btn {
  appearance: none;
  -webkit-appearance: none;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 36px;
  height: 36px;
  margin-right: 4px;
  padding: 0;
  border: 0;
  border-radius: 50%;
  background: transparent;
  color: var(--ink-2);
  cursor: pointer;
  transition: background-color 150ms var(--ease), color 150ms var(--ease);

  &:hover {
    background: var(--glass-l2);
    color: var(--ink-1);
  }

  &:focus-visible {
    outline: 2px solid var(--ink-1);
    outline-offset: 1px;
  }
}

.search-tabs {
  align-self: flex-start;
  flex-shrink: 0;
  margin-bottom: 12px;
}

/* 结果区占满卡片剩余高度，各结果页在自己内部滚动 */
.search-panes {
  flex: 1;
  min-height: 0;
  display: flex;
  flex-direction: column;

  > * {
    flex: 1;
    min-height: 0;
  }
}
</style>

<style lang="scss">
/* 搜索页自己管理滚动：页面容器撑满卡片剩余高度，结果列表在内部滚动并在卡片底边淡出 */
.projects-section-pages:has(> .search-warpper) {
  flex: 1 1 0;
  min-height: 0;
  margin-bottom: 0;
  align-items: stretch;
}
</style>
