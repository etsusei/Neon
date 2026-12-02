<template>
  <div class="st" :class="{ 'st--scroll': scroll, 'st--index': !showCover }" :style="{ '--st-cols': columns }">
    <div class="st-head" aria-hidden="true">
      <span class="st-head-lead">{{ showCover ? '' : '#' }}</span>
      <span>{{ $t('table.song') }}</span>
      <span v-if="showAlbum">{{ $t('table.album') }}</span>
      <span v-if="showArtist">{{ $t('table.artist') }}</span>
      <span></span>
    </div>
    <div class="st-body" ref="body" @scroll="onScroll">
      <div
        v-for="(song, index) in songs"
        :key="song.id || index"
        class="st-row reveal"
        :class="{ 'track-unavailable': song.unavailable }"
        @click="$emit('play', index)"
      >
        <div
          v-if="showCover"
          class="st-cover"
          v-bg-fade="song.cover ? thumb(song.cover, 100) : ''"
        ></div>
        <div v-else class="st-index">{{ index + 1 }}</div>

        <div class="st-title">
          <span class="st-name" :title="song.name">{{ song.name }}</span>
          <span class="vip-badge" v-if="song.vip">VIP</span>
        </div>

        <div v-if="showAlbum" class="st-cell st-album">
          <router-link
            v-if="song.album && song.album.id"
            class="st-link"
            :title="song.album.name"
            :to="{ name: 'Album', params: { albumId: `${song.album.id}` } }"
            @click.stop
          >{{ song.album.name }}</router-link>
          <span v-else-if="song.album" :title="song.album.name">{{ song.album.name }}</span>
        </div>

        <div v-if="showArtist" class="st-cell st-artist">
          <router-link
            v-if="song.artist && song.artist.id"
            class="st-link"
            :title="song.artist.name"
            :to="{ name: 'Artist', params: { artistId: `${song.artist.id}` } }"
            @click.stop
          >{{ song.artist.name }}</router-link>
          <span v-else-if="song.artist" :title="song.artist.name">{{ song.artist.name }}</span>
        </div>

        <!-- 手机端第二行：歌手（没有歌手列时退回专辑） -->
        <div class="st-sub">{{ subtitle(song) }}</div>

        <div class="st-actions">
          <button type="button" class="st-btn" :aria-label="$t('table.addToPlaylist')" :title="$t('table.addToPlaylist')" @click.stop="openAdd(song)">
            <player-icon name="plus" />
          </button>
          <button type="button" class="st-btn" :aria-label="$t('table.download')" :title="$t('table.download')" @click.stop="openDownload(song)">
            <player-icon name="download" />
          </button>
          <button
            v-if="removable"
            type="button"
            class="st-btn"
            :aria-label="$t('table.remove')"
            :title="$t('table.remove')"
            @click.stop="$emit('remove', song.raw)"
          >
            <player-icon name="trash" />
          </button>
        </div>
      </div>

      <!-- 加载骨架：歌曲还没到时占位，行高、列宽和真实行一致 -->
      <template v-if="songs.length === 0 && skeleton > 0">
        <div v-for="n in skeleton" :key="'sk-' + n" class="st-row st-row--skeleton" aria-hidden="true">
          <div v-if="showCover" class="st-cover sk"></div>
          <div v-else class="st-index"><span class="sk sk-line sk-index"></span></div>
          <div class="st-title"><span class="sk sk-line" :style="{ width: skWidth(n, 0) }"></span></div>
          <div v-if="showAlbum" class="st-cell st-album"><span class="sk sk-line" :style="{ width: skWidth(n, 1) }"></span></div>
          <div v-if="showArtist" class="st-cell st-artist"><span class="sk sk-line" :style="{ width: skWidth(n, 2) }"></span></div>
          <div class="st-sub"><span class="sk sk-line sk-sub" :style="{ width: skWidth(n, 3) }"></span></div>
          <div class="st-actions"></div>
        </div>
      </template>

      <template v-if="showStatus">
        <div class="st-status" v-if="loading && !(songs.length === 0 && skeleton > 0)">
          <i class="fa fa-spinner fa-spin"></i>
          <span>{{ $t('common.loading') }}</span>
        </div>
        <div class="st-status" v-else-if="hasMore && songs.length > 0">{{ $t('common.scrollMore') }}</div>
        <div class="st-status" v-else-if="songs.length > 0">{{ $t('common.noMore') }}</div>
      </template>
    </div>

    <add-to-playlist-popup :show="showAddPopup" :song="addTarget" @close="showAddPopup = false" />
    <download-quality-popup :show="showDownloadPopup" :song="downloadTarget" @close="showDownloadPopup = false" />
  </div>
</template>

<script>
import AddToPlaylistPopup from './AddToPlaylistPopup.vue';
import DownloadQualityPopup from './DownloadQualityPopup.vue';
import PlayerIcon from './player/PlayerIcon.vue';
import { thumb } from '../utils/imgThumb';

/*
 * 全站统一的歌曲列表（搜索 / 歌单 / 专辑 / 歌手热门 / 我的歌单）。
 * 只负责展示和「添加到歌单」「下载」两个弹窗；播放、移除、加载更多交给宿主。
 * songs 用 utils/songRow.js 的 toSongRow 归一化。
 */
export default {
  name: 'SongTable',
  components: { AddToPlaylistPopup, DownloadQualityPopup, PlayerIcon },
  props: {
    songs: { type: Array, default: () => [] },
    // false 时首列显示序号（专辑页）
    showCover: { type: Boolean, default: true },
    showAlbum: { type: Boolean, default: true },
    showArtist: { type: Boolean, default: true },
    removable: { type: Boolean, default: false },
    // true：列表在自身内部滚动（宿主给高度），底部渐隐，接近底部时发 load-more
    scroll: { type: Boolean, default: false },
    showStatus: { type: Boolean, default: false },
    loading: { type: Boolean, default: false },
    hasMore: { type: Boolean, default: false },
    // 没有歌曲时显示的骨架行数（宿主加载中传入，加载完传 0）
    skeleton: { type: Number, default: 0 }
  },
  emits: ['play', 'remove', 'load-more'],
  data() {
    return {
      showAddPopup: false,
      addTarget: null,
      showDownloadPopup: false,
      downloadTarget: null
    };
  },
  computed: {
    columns() {
      const cols = [this.showCover ? '44px' : '28px', 'minmax(0, 1.5fr)'];
      if (this.showAlbum) cols.push('minmax(0, 1fr)');
      if (this.showArtist) cols.push('minmax(0, 1fr)');
      const buttons = this.removable ? 3 : 2;
      cols.push(`${buttons * 32 + (buttons - 1) * 4 + 4}px`);
      return cols.join(' ');
    }
  },
  methods: {
    // 骨架每行每列给不同宽度，看起来不像整齐的色条
    skWidth(n, col) {
      const widths = [[52, 70, 44, 61, 38, 66], [46, 58, 34, 50, 62, 40], [40, 54, 62, 36, 48, 58], [30, 42, 26, 38, 46, 34]];
      return widths[col][n % 6] + '%';
    },
    thumb,
    subtitle(song) {
      if (this.showArtist && song.artist) return song.artist.name;
      if (song.album) return song.album.name;
      return song.artist ? song.artist.name : '';
    },
    onScroll(e) {
      if (!this.scroll) return;
      const el = e.target;
      if (el.scrollHeight - el.scrollTop - el.clientHeight < 100 && !this.loading && this.hasMore) {
        this.$emit('load-more');
      }
    },
    openAdd(song) {
      this.addTarget = {
        id: song.id,
        name: song.name,
        artist: song.artist ? song.artist.name : '',
        album: song.album ? song.album.name : '',
        cover: song.cover
      };
      this.showAddPopup = true;
    },
    openDownload(song) {
      this.downloadTarget = {
        id: song.id,
        name: song.name,
        artist: song.artist ? song.artist.name : ''
      };
      this.showDownloadPopup = true;
    }
  }
};
</script>

<style lang="scss" scoped>
/* 颜色全部走 liquid-glass.scss 的墨色 / L2 变量，暗色自动切换；表头和行共用 --st-cols 保证对齐 */
.st {
  display: flex;
  flex-direction: column;
  min-height: 0;
  text-align: left;
}

.st--scroll {
  height: 100%;
}

.st-head,
.st-row {
  display: grid;
  grid-template-columns: var(--st-cols);
  align-items: center;
  column-gap: 16px;
  padding: 0 12px;
}

.st-head {
  flex-shrink: 0;
  height: 32px;
  margin: 0 4px 4px;
  border-bottom: 1px solid var(--hair);
  font-size: 12px;
  color: var(--ink-3);
}

.st-head-lead {
  text-align: center;
}

.st-body {
  padding: 4px 4px 8px;
}

.st--scroll .st-body {
  flex: 1;
  min-height: 0;
  overflow: hidden auto;
  padding-bottom: 32px;
  /* 列表在容器边缘淡出，不被硬切 */
  -webkit-mask-image: linear-gradient(to bottom, transparent 0, #000 8px, #000 calc(100% - 40px), transparent 100%);
  mask-image: linear-gradient(to bottom, transparent 0, #000 8px, #000 calc(100% - 40px), transparent 100%);

  &::-webkit-scrollbar {
    width: 4px;
  }

  &::-webkit-scrollbar-thumb {
    border-radius: 2px;
    background: var(--hair);
  }
}

.st-row {
  height: 56px;
  border-radius: 12px;
  cursor: pointer;
  transition: background-color 150ms var(--ease);

  &:hover {
    background: var(--glass-l2-hover);

    .st-btn {
      color: var(--ink-2);
    }
  }
}

.st-row--skeleton {
  cursor: default;
  pointer-events: none;

  .sk-line {
    display: block;
  }

  .st-cover {
    box-shadow: none;
  }

  .sk-index {
    width: 14px;
    margin: 0 auto;
  }

  .sk-sub {
    height: 10px;
  }
}

.st--index .st-row {
  height: 48px;
}

.st-cover {
  width: 44px;
  height: 44px;
  border-radius: 8px;
  background-color: var(--glass-l2);
  background-size: cover;
  background-position: center;
  box-shadow: 0 0 0 0.5px var(--hair);
}

.st-index {
  text-align: center;
  font-size: 13px;
  color: var(--ink-3);
  font-variant-numeric: tabular-nums;
}

.st-title {
  display: flex;
  align-items: center;
  min-width: 0;

  .vip-badge {
    flex-shrink: 0;
  }
}

.st-name {
  min-width: 0;
  overflow: hidden;
  white-space: nowrap;
  text-overflow: ellipsis;
  font-size: 14px;
  font-weight: 500;
  color: var(--ink-1);
}

.st-cell {
  min-width: 0;
  overflow: hidden;
  white-space: nowrap;
  text-overflow: ellipsis;
  font-size: 13px;
  color: var(--ink-2);
}

.st-link {
  color: inherit;
  text-decoration: none;

  &:hover {
    color: var(--ink-1);
    text-decoration: underline;
    text-underline-offset: 2px;
  }
}

.st-sub {
  display: none;
}

.st-actions {
  display: flex;
  justify-content: flex-end;
  gap: 4px;
}

.st-btn {
  appearance: none;
  -webkit-appearance: none;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 32px;
  height: 32px;
  padding: 0;
  border: 0;
  border-radius: 50%;
  background: transparent;
  color: var(--ink-3);
  font-size: 17px;
  cursor: pointer;
  transition: background-color 150ms var(--ease), color 150ms var(--ease);

  &:hover {
    background: var(--glass-l2);
    color: var(--ink-1);
  }

  &:active {
    transform: scale(0.92);
  }

  &:focus-visible {
    outline: 2px solid var(--ink-1);
    outline-offset: 1px;
  }
}

.track-unavailable .st-cover {
  filter: grayscale(1);
}

.st-status {
  display: flex;
  justify-content: center;
  align-items: center;
  gap: 8px;
  padding: 16px 0 4px;
  font-size: 12px;
  color: var(--ink-3);
}

/* 手机：封面(或序号) | 歌名 + 第二行 | 操作；表头和专辑/歌手列隐藏 */
@media screen and (max-width: 520px) {
  .st-head,
  .st-album,
  .st-artist {
    display: none;
  }

  .st-body,
  .st--scroll .st-body {
    padding: 0 0 8px;
  }

  .st--scroll .st-body {
    padding-bottom: 24px;
  }

  .st-row {
    grid-template-columns: 48px minmax(0, 1fr) auto;
    grid-template-rows: auto auto;
    column-gap: 12px;
    row-gap: 2px;
    height: auto;
    padding: 8px 4px 8px 12px;
    border-radius: 0;
    border-bottom: 0.5px solid var(--hair);

    &:hover {
      background: transparent;
    }
  }

  .st--index .st-row {
    grid-template-columns: 24px minmax(0, 1fr) auto;
    height: auto;
  }

  .st-cover,
  .st-index {
    grid-row: 1 / 3;
  }

  .st-cover {
    width: 48px;
    height: 48px;
  }

  .st-title {
    grid-column: 2;
    grid-row: 1;
    align-self: end;
  }

  .st-name {
    font-size: 15px;
  }

  .st-sub {
    display: block;
    grid-column: 2;
    grid-row: 2;
    align-self: start;
    min-width: 0;
    overflow: hidden;
    white-space: nowrap;
    text-overflow: ellipsis;
    font-size: 12px;
    color: var(--ink-3);
  }

  .st-sub:empty {
    display: none;
  }

  .st-actions {
    grid-column: 3;
    grid-row: 1 / 3;
    gap: 0;
  }

  .st-btn {
    width: 40px;
    height: 40px;
    font-size: 19px;
  }
}
</style>
