<template>
  <div class="playlist-detail-container">
    <div class="header">
      <div class="back-btn" @click="$router.back()">
        <i class="fa fa-arrow-left"></i>
      </div>
      <div class="playlist-header-info">
        <div class="playlist-cover" :style="{ backgroundImage: `url(${thumb(playlist.cover || defaultCover, 300)})` }"></div>
        <div class="playlist-meta">
          <h1>{{ playlist.name }}</h1>
          <p>{{ songs.length }} 首歌曲</p>
        </div>
      </div>
      <button class="play-all-btn neon-btn neon-btn--primary" @click="playAll" v-if="songs.length > 0">
        <i class="fa fa-play"></i> 播放全部
      </button>
    </div>

    <song-table
      v-if="songs.length > 0"
      class="songs-list"
      :songs="rows"
      removable
      @play="playSong"
      @remove="removeSong"
    />

    <div class="empty-state" v-else>
      <i class="fa fa-music"></i>
      <p>歌单还是空的</p>
    </div>

  </div>
</template>

<script>
import { getPlaylistSongs, removeSongFromPlaylist, getMyPlaylists } from '../api/userApi'
import { mapMutations } from 'vuex'
import { ElMessage } from 'element-plus/es/components/message'
import { ElMessageBox } from 'element-plus/es/components/message-box'
import { thumb } from '../utils/imgThumb'
import SongTable from '../components/SongTable.vue'
import { toSongRow } from '../utils/songRow'

export default {
  name: 'MyPlaylistDetail',
  props: ['id'],
  components: {
    SongTable
  },
  data() {
    return {
      playlist: {},
      songs: [],
      defaultCover: 'https://p2.music.126.net/6y-UleORITEDbvrOLV0Q8A==/5639395138885805.jpg'
    }
  },
  computed: {
    // 自建歌单的歌曲转成播放器 / SongTable 通用的 al/ar 形状
    tracks() {
      return this.songs.map(s => ({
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
      try {
        // Get playlist info
        const playlistsRes = await getMyPlaylists()
        if (playlistsRes.data.code === 200) {
          this.playlist = playlistsRes.data.data.find(p => p.id == this.id) || {}
        }
        
        // Get songs
        const songsRes = await getPlaylistSongs(this.id)
        if (songsRes.data.code === 200) {
          this.songs = songsRes.data.data
        }
      } catch (err) {
        console.error('Load playlist error:', err)
      }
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
      try {
        await ElMessageBox.confirm(`确定要从歌单中移除「${song.song_name}」吗？`, '移除歌曲', {
          confirmButtonText: '移除',
          cancelButtonText: '取消',
          type: 'warning',
          // 不锁滚动，避免滚动条消失导致布局跳动
          lockScroll: false
        })
        
        const res = await removeSongFromPlaylist(this.id, song.song_id)
        if (res.data.code === 200) {
          this.loadPlaylist()
          ElMessage.success('已移除')
        }
      } catch (err) {
        if (err !== 'cancel') {
          ElMessage.error('移除失败')
        }
      }
    }
  },
  mounted() {
    this.loadPlaylist()
  }
}
</script>

<style lang="scss" scoped>
.playlist-detail-container {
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

  .songs-list {
    margin: 0;
  }
}
</style>
