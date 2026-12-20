<template>
  <div class="album-wrapper">
    <button v-if="error" class="neon-btn neon-btn--secondary" @click="getAlbum">{{ $t('common.retry') }}</button>
    <detail-hero v-else
      :loading="!albumName"
      :cover="imgCover"
      :title="albumName"
      :owner-name="artistName"
      :owner-avatar="artistImg"
      :description="detail"
    />
    <div class="list-section">
      <album-row :tracks="songs" :album-info="album" :skeleton="albumName || error ? 0 : 10"/>
    </div>
  </div>
</template>

<script>
import { latestRequest } from '../utils/latestRequest';
import { getAlbumInfo } from "../api/neteaseApi";
import AlbumRow from '../components/albumRow.vue';
import DetailHero from '../components/DetailHero.vue';
import { thumb } from "../utils/imgThumb";
export default {
  components: {
    AlbumRow,
    DetailHero,
  },
  props:['albumId'],
  data() {
    return {
      songs: [],
      request: latestRequest(),
      album: null,
      error: false,
      albumName: "",
      artistImg: "",
      imgCover: "",
      artistName: "",
      detail: "",
    };
  },
  watch: {
    albumId: { immediate: true, handler: 'getAlbum' }
  },
  beforeUnmount() {
    this.request.cancel();
  },
  methods: {
    async getAlbum() {
      const signal = this.request.begin();
      this.error = false;
      this.album = null;
      this.albumName = this.artistName = this.imgCover = this.artistImg = this.detail = '';
      this.songs = [];
      try {
        const { data } = await getAlbumInfo(this.albumId, signal);
        if (signal.aborted) return;
        const album = data.album;
        if (!album || data.resourceState === false) throw new Error('Missing album');
        this.album = album;
        this.artistName = album.artist?.name || '';
        this.albumName = album.name;
        this.artistImg = thumb(album.artist?.img1v1Url, 100);
        this.detail = album.description || '';
        this.imgCover = thumb(album.blurPicUrl || album.picUrl, 500);
        this.songs = data.songs || [];
      } catch {
        if (!signal.aborted) this.error = true;
      }
    }
  }
};
</script>

<style lang="scss" scoped>
.album-wrapper {
  width: 100%;
  max-width: 1480px;
  display: flex;
  flex-direction: column;
}

/* 手机：底部留出播放器的空间 */
@media screen and (max-width: 520px) {
  .album-wrapper {
    padding-bottom: 24px;
  }
}
</style>
