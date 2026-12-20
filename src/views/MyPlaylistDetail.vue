<template>
  <div class="playlist-detail-container">
    <div class="header">
      <div class="back-btn" @click="$router.back()">
        <i class="fa fa-arrow-left"></i>
      </div>
      <div class="playlist-header-info">
        <template v-if="loading && !playlist.name">
          <div class="playlist-cover sk"></div>
          <div class="playlist-meta playlist-meta--skeleton" aria-hidden="true">
            <span class="sk sk-line sk-title"></span>
            <span class="sk sk-line sk-count"></span>
          </div>
        </template>
        <template v-else>
          <div class="playlist-cover reveal" v-bg-fade="thumb(playlist.cover || defaultCover, 300)"></div>
          <div class="playlist-meta reveal">
            <h1>{{ playlist.name }}</h1>
            <p>{{ $t('list.totalSongs', { n: songs.length }) }}</p>
          </div>
        </template>
      </div>
      <button class="play-all-btn neon-btn neon-btn--primary reveal" @click="playAll" v-if="songs.length > 0">
        <i class="fa fa-play"></i> {{ $t('list.playAll') }}
      </button>
      <!-- 加载中给"播放全部"占好位置，按钮出现时列表不被往下推 -->
      <span v-else-if="loading" class="play-all-btn sk sk-btn" aria-hidden="true"></span>
    </div>

    <button v-if="error" class="neon-btn neon-btn--secondary" @click="loadPlaylist">{{ $t('common.retry') }}</button>
    <song-table
      v-else-if="songs.length > 0 || loading"
      class="songs-list"
      :songs="rows"
      :skeleton="loading ? skeletonRows : 0"
      :removable="!removing"
      @play="playSong"
      @remove="removeSong"
    />

    <div class="empty-state" v-else>
      <i class="fa fa-music"></i>
      <p>{{ $t('list.empty') }}</p>
    </div>

  </div>
</template>

<script>
import { latestRequest } from '../utils/latestRequest'
import { getPlaylist, removeSongFromPlaylist } from '../api/userApi'
import { mapMutations } from 'vuex'
import { ElMessage } from 'element-plus/es/components/message'
import { ElMessageBox } from 'element-plus/es/components/message-box'
import { thumb } from '../utils/imgThumb'
import SongTable from '../components/SongTable.vue'
import { toSongRow } from '../utils/songRow'
import { getSkeletonCount, setSkeletonCount } from '../utils/skeletonCount'
import { getAllSongsBatched } from '../api/neteaseApi'

export default {
  name: 'MyPlaylistDetail',
  props: ['id'],
  components: {
    SongTable
  },
  data() {
    return {
      playlist: {},
      request: latestRequest(),
      signal: null,
      error: false,
      removing: false,
      songs: [],
      // 网易云歌曲详情（song_id → 完整歌曲对象）：自建歌单只存了歌手名 / 专辑名，
      // 补上详情后歌手、专辑才有 ID 可以跳转，也能带上 VIP 和不可播放状态
      details: {},
      // 首次加载时头部和列表显示骨架；移除歌曲后的刷新保留现有内容，不闪骨架
      loading: true,
      // 骨架行数按这个歌单上次的歌曲数画（我的歌单列表页也会记下各歌单的歌曲数），最多 10 行
      skeletonRows: getSkeletonCount(`playlist:local:${this.id}`, 10, 10),
      defaultCover: 'https://p2.music.126.net/6y-UleORITEDbvrOLV0Q8A==/5639395138885805.jpg'
    }
  },
  computed: {
    // 自建歌单的歌曲转成播放器 / SongTable 通用的 al/ar 形状
    tracks() {
      return this.songs.map(s => this.details[s.song_id] || ({
        id: s.song_id,
        name: s.song_name,
        ar: [{ name: s.artist }],
        al: { name: s.album, picUrl: s.cover }
      }))
    },
    rows() {
      return this.tracks.map((t, i) => ({ ...toSongRow(t), raw: this.songs[i] }))
    }
  },
  methods: {
    thumb,
    ...mapMutations({
      pushToPlayer: 'PushTracks',
      toPlay: 'RequestTrackPlayback'
    }),
    async loadPlaylist() {
      const id = this.id
      const signal = this.signal = this.request.begin()
      this.loading = true
      this.error = this.removing = false
      this.playlist = {}
      this.songs = []
      this.details = {}
      this.skeletonRows = getSkeletonCount(`playlist:local:${id}`, 10, 10)
      try {
        const { data } = await getPlaylist(id, signal)
        if (signal.aborted) return
        if (data.code !== 200 || String(data.data?.id) !== String(id)) throw new Error('Missing playlist')
        this.playlist = data.data
        this.songs = data.data.songs
        setSkeletonCount(`playlist:local:${id}`, this.songs.length)
        this.loadDetails(signal)
      } catch {
        if (!signal.aborted) this.error = true
      } finally {
        if (!signal.aborted) this.loading = false
      }
    },
    async loadDetails(signal) {
      const tracks = this.songs.map(s => ({ id: s.song_id }))
      await getAllSongsBatched(tracks, batch => {
        if (signal.aborted) return
        batch.forEach(song => { this.details[song.id] = song })
      }, { signal })
    },
    playAll() {
      if (this.songs.length === 0) return
      this.playSong(0)
    },
    playSong(index) {
      this.pushToPlayer(this.tracks)
      this.toPlay(index)
      this.$store.commit('SetSingleTrackPlayback', false)
    },
    async removeSong(song) {
      if (this.removing || this.loading || !this.playlist.id) return
      const { id } = this.playlist
      const { song_id: songId } = song
      const signal = this.signal
      this.removing = true
      try {
        await ElMessageBox.confirm(this.$t('list.removeConfirm', { name: song.song_name }), this.$t('list.removeTitle'), {
          confirmButtonText: this.$t('list.removeOk'),
          cancelButtonText: this.$t('common.cancel'),
          type: 'warning',
          // 不锁滚动，避免滚动条消失导致布局跳动
          lockScroll: false
        })

        if (signal.aborted || String(this.id) !== String(id)) return
        await removeSongFromPlaylist(id, songId)
        if (signal.aborted) return
        this.songs = this.songs.filter(s => s.song_id !== songId)
        setSkeletonCount(`playlist:local:${id}`, this.songs.length)
        ElMessage.success(this.$t('list.removed'))
      } catch (err) {
        if (!signal.aborted && err !== 'cancel' && err !== 'close') ElMessage.error(this.$t('list.removeFailed'))
      } finally {
        if (!signal.aborted) this.removing = false
      }
    }
  },
  watch: {
    id: { immediate: true, handler: 'loadPlaylist' }
  },
  beforeUnmount() {
    this.request.cancel()
  }
}
</script>

<style lang="scss" scoped>
.playlist-detail-container {
  /* 占满可用宽度（最多 800px）：原来宽度跟着内容走，数据一到列表会从窄一下子撑开 */
  width: 100%;
  box-sizing: border-box;
  padding: 20px;
  max-width: 800px;
  margin: 0 auto;
}

.header {
  display: flex;
  align-items: center;
  gap: 20px;
  margin-bottom: 30px;
}

.back-btn {
  width: 40px;
  height: 40px;
  display: flex;
  align-items: center;
  justify-content: center;
  border-radius: 50%;
  background: rgba(0, 0, 0, 0.1);
  cursor: pointer;
  transition: all 0.2s;

  &:hover {
    background: rgba(0, 0, 0, 0.2);
  }
}

.playlist-header-info {
  display: flex;
  align-items: center;
  flex: 1;
}

.playlist-cover {
  width: 80px;
  height: 80px;
  border-radius: 12px;
  background-size: cover;
  background-position: center;
}

/* 头部骨架：标题和"N 首歌曲"两行，高度与真实文字一致，加载完不跳 */
.playlist-meta--skeleton {
  display: flex;
  flex-direction: column;
  justify-content: center;

  .sk-line {
    display: block;
  }

  .sk-title {
    width: 180px;
    height: 22px;
    margin: 3px 0 4px;
    border-radius: 8px;
  }

  .sk-count {
    width: 72px;
    height: 14px;
    margin-top: 9px;
  }
}

.playlist-meta {
  margin-left: 16px;

  h1 {
    margin: 0;
    font-size: 22px;
    color: var(--text-primary);
  }

  p {
    margin: 6px 0 0;
    color: var(--text-secondary);
  }
}

.sk-btn {
  display: block;
  width: 112px;
  flex-shrink: 0;
}

.play-all-btn {
  height: 40px;
  padding: 0 20px;
  border-radius: 10px;
  font-size: 14px;
  gap: 8px;
}

.songs-list {
  margin: 0 -12px;
}

.empty-state {
  text-align: center;
  padding: 60px 20px;
  color: var(--ink-3);

  i {
    font-size: 48px;
    margin-bottom: 16px;
  }
}

/* Mobile Optimization: 歌单详情竖排 + iOS 风格歌曲列表 */
@media screen and (max-width: 520px) {
  .playlist-detail-container {
    padding: 0 4px 24px 4px;
    position: relative;
    width: 100%;
    box-sizing: border-box;
    overflow-x: hidden;
  }

  .header {
    flex-direction: column;
    align-items: center;
    text-align: center;
    margin-top: 12px;
    margin-bottom: 24px;
    width: 100%;
  }

  /* 底部导航自带 Back，页内返回按钮隐藏 */
  .back-btn {
    display: none;
  }

  .playlist-header-info {
    flex-direction: column;
    align-items: center;
    justify-content: center;
    width: 100%;
    max-width: 100%;
    margin: 0;
    overflow: hidden;
  }

  .playlist-cover {
    width: 220px;
    height: 220px;
    margin: 0 auto 20px auto;
    box-shadow: 0 8px 24px rgba(0, 0, 0, 0.2);
  }

  .playlist-meta {
    margin-left: 0;
    margin-bottom: 16px;
    width: 100%;
  }

  .playlist-meta h1 {
    font-size: 24px;
    margin-bottom: 8px;
  }

  .play-all-btn {
    margin: 0 auto;
  }

  /* 手机端头部居中，骨架也居中、高度对齐真实标题（24px）和歌曲数 */
  .playlist-meta--skeleton {
    align-items: center;

    .sk-title {
      width: 160px;
      height: 26px;
      margin: 3px 0 14px;
    }

    .sk-count {
      height: 16px;
      margin-top: 6px;
    }
  }

  .songs-list {
    margin: 0;
  }
}
</style>
