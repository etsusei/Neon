<template>
  <div class="artist-wrapper">
    <detail-hero :loading="!artistName" :cover="imgCover" :title="artistName" round />

    <div class="artist-tabs neon-seg" role="tablist" :aria-label="$t('artist.tabsLabel')">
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

    <trending v-show="activeTab === 'trending'" :tracks="trendSong" />
    <cover v-show="activeTab === 'album'" :cover="albums" />
  </div>
</template>

<script>
import Trending from "../components/trending.vue";
import cover from "../components/cover.vue";
import { getArtistTrend,getArtistAlbum} from "../api/neteaseApi";
import { thumb } from "../utils/imgThumb";
import DetailHero from "../components/DetailHero.vue";
export default {
  components: {
    Trending,
    cover,
    DetailHero,
  },
  props:['artistId'],
  data() {
    return {
      artistImg: "",
      imgCover: "",
      artistName: "",
      detail: "",
      trendSong:null,
      albums:null,
      activeTab: 'trending',
      tabs: [
        { key: 'trending', label: 'artist.tab.trending' },
        { key: 'album', label: 'artist.tab.album' }
      ]
    };
  },
  methods:{
    getTrend(){
      getArtistTrend(this.artistId).then((result)=>{
        if(result.data.code=="200"){
          this.imgCover=thumb(result.data.artist.img1v1Url, 500);
          this.artistName=result.data.artist.name;
          this.trendSong=result.data.hotSongs;
        }
      })
    },
    getAlbum(){
      getArtistAlbum(this.artistId).then((result)=>{
        if(result.data.code=="200"){
          this.albums=result.data.hotAlbums || [];
        }
      }).catch(() => {
        // 失败也结束骨架
        this.albums = [];
      })
    }
  },
  mounted(){
    this.getTrend();
    this.getAlbum();
  }
};
</script>

<style lang="scss" scoped>
.artist-wrapper {
  width: 100%;
  max-width: 1480px;
  display: flex;
  flex-direction: column;
}

.artist-tabs {
  align-self: flex-start;
  margin-bottom: 12px;
}

@media screen and (max-width: 520px) {
  .artist-wrapper {
    padding-bottom: 24px;
  }
}
</style>
