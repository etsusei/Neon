<template>
  <div class="album-wrapper">
    <detail-hero
      :loading="!listName && !error"
      :cover="imgCover"
      :title="listName"
      :owner-name="creatorName"
      :owner-avatar="creatorImg"
      :description="detail"
    />
    <div class="list-section">
      <list-row :tracks="songlist" :track-ids="songs" :editable="canEdit && !removing" :skeleton="songlist.length || noMore || error ? 0 : skeletonRows" @remove-track="removeTrack"/>
      <!-- 懒加载哨兵：滚动接近底部时触发加载下一批 -->
      <div ref="sentinel" class="load-sentinel">
        <button v-if="error" class="neon-btn neon-btn--secondary" @click="retry">{{ $t('common.retry') }}</button>
        <span v-else-if="loading">{{ $t('common.loading') }}</span>
        <span v-else-if="noMore && songlist && songlist.length">{{ $t('common.allLoaded') }}</span>
      </div>
    </div>
  </div>
</template>

<script>
import listRow from "../components/listRow.vue";
import DetailHero from "../components/DetailHero.vue";
import { latestRequest } from '../utils/latestRequest';
import { getPlayListInfo, getSongsDetailChunk, orderSongs } from "../api/neteaseApi";
import { removeTracksFromNeteasePlaylist } from "../api/neteaseUserApi";
import { isNeteaseLoggedIn, getNeteaseProfile } from "../utils/neteaseAuth";
import { thumb } from "../utils/imgThumb";
import { getSkeletonCount } from "../utils/skeletonCount";
import { ElMessage } from "element-plus/es/components/message";
import { ElMessageBox } from "element-plus/es/components/message-box";

const BATCH_SIZE = 50;

export default {
  components: {
    listRow,
    DetailHero,
  },
  props:['listId'],
  data() {
    return {
      creatorName: "",
      creatorImg: "",
      imgCover: "",
      listName: "",
      detail: "",
      songs: null,        // 全部 trackIds（只有 id）
      songlist: [],       // 已加载的歌曲对象，按顺序追加
      loadedCount: 0,     // 已请求到的 trackIds 数量
      loading: false,
      noMore: false,
      observer: null,
      request: latestRequest(),
      signal: null,
      error: false,
      removing: false,
      creatorId: null,    // 歌单创建者，用于判断是否可编辑
    };
  },
  computed: {
    // 骨架行数：歌单详情到了就按真实歌曲数（最多 10）；之前按"我的歌单"记下的数量，没有记录就 10 行
    skeletonRows() {
      if (this.songs) return Math.min(this.songs.length, 10);
      return getSkeletonCount(`playlist:netease:${this.listId}`, 10, 10);
    },
    // 网易云登录且是自己创建的歌单才能删歌
    canEdit() {
      if (!this.creatorId || !isNeteaseLoggedIn()) return false;
      const profile = getNeteaseProfile();
      return !!(profile && profile.userId === this.creatorId);
    },
  },
  methods: {
    async getPlayList() {
      const id = this.listId;
      const signal = this.signal = this.request.begin();
      this.songs = null;
      this.creatorId = null;
      this.songlist = [];
      this.listName = this.imgCover = this.creatorImg = this.creatorName = this.detail = '';
      this.loadedCount = 0;
      this.noMore = this.error = this.loading = this.removing = false;
      try {
        const { data } = await getPlayListInfo(id, signal);
        if (signal.aborted) return;
        const playlist = data.playlist;
        if (Number(data.code) !== 200 || !playlist) throw new Error('Missing playlist');
        this.creatorImg = thumb(playlist.creator?.avatarUrl, 100);
        this.creatorName = playlist.creator?.nickname || '';
        this.creatorId = playlist.creator?.userId;
        this.listName = playlist.name;
        this.detail = playlist.description || '';
        this.songs = playlist.trackIds || [];
        this.imgCover = thumb(playlist.coverImgUrl, 500);
        this.noMore = this.songs.length === 0;
        await this.loadNextBatch();
      } catch {
        if (!signal.aborted) this.error = true;
      }
    },
    retry() {
      this.error = false;
      return this.songs ? this.loadNextBatch() : this.getPlayList();
    },
    async removeTrack(track) {
      if (!this.canEdit || this.removing) return;
      const { signal, listId } = this;
      this.removing = true;
      try {
        await ElMessageBox.confirm(this.$t('list.removeConfirm', { name: track.name }), this.$t('list.removeTitle'), {
          confirmButtonText: this.$t('list.removeOk'),
          cancelButtonText: this.$t('common.cancel'),
          type: "warning",
          // 不锁定页面滚动：锁定会让 body 滚动条消失、视口变宽，居中的播放器控件会跳动
          lockScroll: false,
        });

        if (signal.aborted || this.listId !== listId) return;
        const res = await removeTracksFromNeteasePlaylist(listId, track.id);
        if (signal.aborted) return;
        if (res.data.code === 200 || (res.data.body && res.data.body.code === 200)) {
          // 同步本地状态：展示列表、trackIds、懒加载游标一起修
          this.songlist = this.songlist.filter((s) => s.id !== track.id);
          const idx = (this.songs || []).findIndex((t) => t.id === track.id);
          if (idx > -1) {
            this.songs.splice(idx, 1);
            if (idx < this.loadedCount) this.loadedCount--;
          }
          ElMessage.success(this.$t('list.removed'));
        } else {
          ElMessage.error(res.data.msg || res.data.message || this.$t('list.removeFailed'));
        }
      } catch (err) {
        if (!signal.aborted && err !== "cancel" && err !== "close") {
          ElMessage.error(this.$t('list.removeFailed'));
        }
      } finally {
        if (!signal.aborted) this.removing = false;
      }
    },
    // 懒加载：每次只拉下一批 BATCH_SIZE 首；滚动接近底部时再拉下一批。
    // 既避免巨型请求在弱网整体卡死（分批），又避免进页面就全拉（懒加载）。
    async loadNextBatch() {
      // songs 未就绪时（歌单详情还没返回）哨兵可能已被 observer 触发
      const { signal } = this;
      if (signal?.aborted || this.loading || this.noMore || !this.songs || this.error) return;
      const ids = this.songs.slice(this.loadedCount, this.loadedCount + BATCH_SIZE).map(t => t.id);
      if (!ids.length) { this.noMore = true; return; }
      this.loading = true;
      try {
        const { data } = await getSongsDetailChunk(ids.join(','), signal);
        if (signal.aborted) return;
        if (Number(data.code) !== 200 || !Array.isArray(data.songs)) throw new Error('Invalid songs');
        const rows = orderSongs(ids, data).filter(Boolean);
        if (!rows.length) throw new Error('Empty batch');
        this.songlist.push(...rows);
        this.$store.commit('MergeQueueTracks', rows);
        this.loadedCount += ids.length;
        this.noMore = this.loadedCount >= this.songs.length;
        // 只有成功推进游标才能自动补页，失败时等待手动重试。
        this.$nextTick(() => { if (!signal.aborted) this.checkSentinel(); });
      } catch {
        if (!signal.aborted) this.error = true;
      } finally {
        if (!signal.aborted) this.loading = false;
      }
    },
    checkSentinel() {
      if (this.loading || this.noMore) return;
      const el = this.$refs.sentinel;
      if (!el) return;
      const rect = el.getBoundingClientRect();
      if (rect.top < (window.innerHeight || document.documentElement.clientHeight) + 300) {
        this.loadNextBatch();
      }
    },
    setupObserver() {
      const el = this.$refs.sentinel;
      if (!el) return;
      // 滚动容器是 AppMainLayout 的 .projects-section-content；找不到则退回视口
      const root = document.querySelector(".projects-section-content") || null;
      this.observer = new IntersectionObserver((entries) => {
        if (entries[0] && entries[0].isIntersecting) this.loadNextBatch();
      }, { root, rootMargin: "300px" });
      this.observer.observe(el);
    },
  },
  watch: {
    listId: { immediate: true, handler: 'getPlayList' }
  },
  mounted() {
    this.setupObserver();
  },
  beforeUnmount() {
    this.request.cancel();
    if (this.observer) { this.observer.disconnect(); this.observer = null; }
  },
};
</script>

<style lang="scss" scoped>
.album-wrapper {
  width: 100%;
  max-width: 1480px;
  display: flex;
  flex-direction: column;
}

.load-sentinel {
  width: 100%;
  min-height: 40px;
  display: flex;
  justify-content: center;
  align-items: center;
  padding: 12px 0;
  font-size: 13px;
  color: var(--ink-3);
}

/* 手机：底部留出播放器的空间 */
@media screen and (max-width: 520px) {
  .album-wrapper {
    padding-bottom: 24px;
  }
}
</style>
