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

    <div class="search-panes">
      <list-search
        v-show="activeTab === 'song'"
        :result="songResult"
        :loading="songLoading"
        :hasMore="songHasMore"
        @load-more="loadMoreSongs"
      />
      <search-album
        v-show="activeTab === 'album'"
        :result="albumResult"
        :loading="albumLoading"
        :hasMore="albumHasMore"
        @load-more="loadMoreAlbums"
      />
      <search-artist
        v-show="activeTab === 'artist'"
        :result="artistResult"
        :loading="artistLoading"
        :hasMore="artistHasMore"
        @load-more="loadMoreArtists"
      />
      <search-list
        v-show="activeTab === 'list'"
        :result="listResult"
        :loading="listLoading"
        :hasMore="listHasMore"
        @load-more="loadMoreLists"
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

const PAGE_SIZE = 20;

export default {
    components:{
        listSearch,
        searchAlbum,
        searchArtist,
        searchList,
    },
    props:['keyword'],
    data(){
      return{
        localKeyword: (this.keyword || '').trim(),
        activeTab: 'song',
        tabs: [
          { key: 'song', label: 'search.tab.song' },
          { key: 'album', label: 'search.tab.album' },
          { key: 'artist', label: 'search.tab.artist' },
          { key: 'list', label: 'search.tab.list' }
        ],
        // Song
        songResult: [],
        songOffset: 0,
        songLoading: false,
        songHasMore: true,
        // Album
        albumResult: [],
        albumOffset: 0,
        albumLoading: false,
        albumHasMore: true,
        // Artist
        artistResult: [],
        artistOffset: 0,
        artistLoading: false,
        artistHasMore: true,
        // List
        listResult: [],
        listOffset: 0,
        listLoading: false,
        listHasMore: true
      }
    },
    computed: {
      // 实际用于请求的关键词：路由参数优先，页内输入兜底（BottomNav 用空格占位进入本页）
      activeKeyword() {
        return ((this.keyword || '').trim() || this.localKeyword.trim());
      }
    },
    methods:{
      // 从侧栏 / 底部导航进来时没有关键词：直接聚焦输入框，可以马上打字
      focusIfEmpty() {
        if (this.activeKeyword) return;
        this.$nextTick(() => {
          const el = this.$refs.searchInput;
          if (el && el.offsetParent !== null) el.focus();
        });
      },
      onSearch() {
        const kw = this.localKeyword.trim();
        if (!kw) return;
        if (kw !== (this.keyword || '').trim()) {
          this.$router.push({ name: 'Search', params: { keyword: kw } });
        }
      },
      // ========== Song ==========
      resetSongSearch() {
        this.songResult = [];
        this.songOffset = 0;
        this.songHasMore = true;
      },
      async getSongs(isLoadMore = false) {
        if (this.songLoading) return;
        if (!isLoadMore) this.resetSongSearch();
        
        if (!this.activeKeyword) return;
        this.songLoading = true;
        try {
          const result = await searchSongs(this.activeKeyword, this.songOffset, PAGE_SIZE);
          if (result.data.code == "200" && result.data.result.songs) {
            const songs = result.data.result.songs;
            if (songs.length < PAGE_SIZE) this.songHasMore = false;
            
            // 使用官方API批量获取封面（一次请求，更可靠）
            const songIds = songs.map(s => s.id);
            const detailSongs = await getSongsDetailBatch(songIds);
            
            // 创建 ID 到封面的映射
            const coverMap = {};
            detailSongs.forEach(ds => {
              if (ds && ds.al && ds.al.picUrl) {
                coverMap[ds.id] = ds.al.picUrl;
              }
            });
            
            // 为每首歌设置封面
            songs.forEach(song => {
              song.album = song.album || {};
              song.album.img1v1Url = coverMap[song.id] || song.album.picUrl || '';
            });
            
            this.songResult = isLoadMore ? [...this.songResult, ...songs] : songs;
            this.songOffset += songs.length;
          } else {
            this.songHasMore = false;
          }
        } catch (e) {
          console.error('搜索歌曲失败:', e);
        } finally {
          this.songLoading = false;
        }
      },
      loadMoreSongs() {
        if (this.songHasMore && !this.songLoading) this.getSongs(true);
      },

      // ========== Album ==========
      resetAlbumSearch() {
        this.albumResult = [];
        this.albumOffset = 0;
        this.albumHasMore = true;
      },
      async getAlbums(isLoadMore = false) {
        if (this.albumLoading) return;
        if (!isLoadMore) this.resetAlbumSearch();
        
        if (!this.activeKeyword) return;
        this.albumLoading = true;
        try {
          const result = await searchAlbums(this.activeKeyword, this.albumOffset, PAGE_SIZE);
          if (result.data.code == "200" && result.data.result.albums) {
            const albums = result.data.result.albums;
            if (albums.length < PAGE_SIZE) this.albumHasMore = false;
            
            this.albumResult = isLoadMore ? [...this.albumResult, ...albums] : albums;
            this.albumOffset += albums.length;
          } else {
            this.albumHasMore = false;
          }
        } catch (e) {
          console.error('搜索专辑失败:', e);
        } finally {
          this.albumLoading = false;
        }
      },
      loadMoreAlbums() {
        if (this.albumHasMore && !this.albumLoading) this.getAlbums(true);
      },

      // ========== Artist ==========
      resetArtistSearch() {
        this.artistResult = [];
        this.artistOffset = 0;
        this.artistHasMore = true;
      },
      async getArtists(isLoadMore = false) {
        if (this.artistLoading) return;
        if (!isLoadMore) this.resetArtistSearch();
        
        if (!this.activeKeyword) return;
        this.artistLoading = true;
        try {
          const result = await searchArtists(this.activeKeyword, this.artistOffset, PAGE_SIZE);
          if (result.data.code == "200" && result.data.result.artists) {
            const artists = result.data.result.artists;
            if (artists.length < PAGE_SIZE) this.artistHasMore = false;
            
            this.artistResult = isLoadMore ? [...this.artistResult, ...artists] : artists;
            this.artistOffset += artists.length;
          } else {
            this.artistHasMore = false;
          }
        } catch (e) {
          console.error('搜索艺人失败:', e);
        } finally {
          this.artistLoading = false;
        }
      },
      loadMoreArtists() {
        if (this.artistHasMore && !this.artistLoading) this.getArtists(true);
      },

      // ========== List ==========
      resetListSearch() {
        this.listResult = [];
        this.listOffset = 0;
        this.listHasMore = true;
      },
      async getLists(isLoadMore = false) {
        if (this.listLoading) return;
        if (!isLoadMore) this.resetListSearch();
        
        if (!this.activeKeyword) return;
        this.listLoading = true;
        try {
          const result = await searchLists(this.activeKeyword, this.listOffset, PAGE_SIZE);
          if (result.data.code == "200" && result.data.result.playlists) {
            const playlists = result.data.result.playlists;
            if (playlists.length < PAGE_SIZE) this.listHasMore = false;
            
            this.listResult = isLoadMore ? [...this.listResult, ...playlists] : playlists;
            this.listOffset += playlists.length;
          } else {
            this.listHasMore = false;
          }
        } catch (e) {
          console.error('搜索歌单失败:', e);
        } finally {
          this.listLoading = false;
        }
      },
      loadMoreLists() {
        if (this.listHasMore && !this.listLoading) this.getLists(true);
      }
    },
    watch: {
      keyword: {
        handler(newKeyword, oldKeyword) {
          if (newKeyword && newKeyword !== oldKeyword) {
            this.localKeyword = newKeyword.trim();
            this.focusIfEmpty();
            this.getSongs();
            this.getAlbums();
            this.getArtists();
            this.getLists();
          }
        },
        immediate: false
      }
    },
    mounted(){
      this.focusIfEmpty();
      this.getSongs();
      this.getAlbums();
      this.getArtists();
      this.getLists();
    }
};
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
