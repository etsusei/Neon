<template>
  <div class="album-wrapper">
    <detail-hero
      :cover="imgCover"
      :title="albumName"
      :owner-name="artistName"
      :owner-avatar="artistImg"
      :description="detail"
    />
    <div class="list-section">
      <album-row :tracks="songs"/>
    </div>
  </div>
</template>

<script>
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
      songs: [
        {
          name: "",
          id: null,
        },
      ],
      albumName: "",
      artistImg: "",
      imgCover: "",
      artistName: "",
      detail: "",
    };
  },
  methods: {
    getAlbum() {
      getAlbumInfo(this.albumId).then((result) => {
        if (result.data.resourceState == true) {
          this.artistName = result.data.album.artist.name;
          this.albumName = result.data.album.name;
          this.artistImg = thumb(result.data.album.artist.img1v1Url, 100);
          this.detail = result.data.album.description;
          this.imgCover = thumb(result.data.album.blurPicUrl, 500);
          this.songs = result.data.songs;
        }
      });
    },
  },
  mounted() {
    this.getAlbum();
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

/* 手机：底部留出播放器的空间 */
@media screen and (max-width: 520px) {
  .album-wrapper {
    padding-bottom: 24px;
  }
}
</style>
