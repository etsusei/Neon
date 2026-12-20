<template>
  <div class="artist-wrapper">
    <button v-if="error" class="neon-btn neon-btn--secondary" @click="loadArtist">{{ $t('common.retry') }}</button>
    <detail-hero v-else :loading="!artistName" :cover="imgCover" :title="artistName" round />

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
import { latestRequest } from '../utils/latestRequest';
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
      request: latestRequest(),
      error: false,
      imgCover: "",
      artistName: "",
      trendSong:null,
      albums:null,
      activeTab: 'trending',
      tabs: [
        { key: 'trending', label: 'artist.tab.trending' },
        { key: 'album', label: 'artist.tab.album' }
      ]
    };
  },
  watch: {
    artistId: { immediate: true, handler: 'loadArtist' }
  },
  beforeUnmount() {
    this.request.cancel();
  },
  methods: {
    loadArtist() {
      const signal = this.request.begin();
      this.imgCover = this.artistName = '';
      this.trendSong = this.albums = null;
      this.error = false;
      getArtistTrend(this.artistId, signal).then(({ data }) => {
        if (signal.aborted) return;
        if (Number(data.code) !== 200 || !data.artist) throw new Error('Missing artist');
        this.imgCover = thumb(data.artist.img1v1Url, 500);
        this.artistName = data.artist.name;
        this.trendSong = data.hotSongs || [];
      }).catch(() => {
        if (!signal.aborted) {
          this.error = true;
          this.trendSong = [];
        }
      });
      getArtistAlbum(this.artistId, signal).then(({ data }) => {
        if (!signal.aborted) this.albums = data.hotAlbums || [];
      }).catch(() => {
        if (!signal.aborted) this.albums = [];
      });
    }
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
