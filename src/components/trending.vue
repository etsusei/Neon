<template>
  <div class="trending-container">
    <song-table
      :songs="rows"
      :skeleton="tracks ? 0 : 10"
      :show-artist="false"
      scroll
      show-status
      :loading="loading"
      :has-more="hasMore"
      @play="play"
      @load-more="loadMore"
    />
  </div>
</template>

<script>
import { mapMutations } from 'vuex';
import SongTable from './SongTable.vue';
import { toSongRow } from '../utils/songRow';

const PAGE_SIZE = 20;

export default {
  components: { SongTable },
  props: ['tracks'],
  data() {
    return {
      displayCount: PAGE_SIZE,
      loading: false
    };
  },
  computed: {
    rows() {
      return (this.tracks || []).slice(0, this.displayCount).filter(Boolean).map(t => toSongRow(t));
    },
    hasMore() {
      return !!this.tracks && this.displayCount < this.tracks.length;
    }
  },
  watch: {
    tracks() {
      // tracks 变化时重置显示数量
      this.displayCount = PAGE_SIZE;
    }
  },
  methods: {
    ...mapMutations({
      pushToPlayer: 'PushTracks',
      toPlay: 'RequestTrackPlayback'
    }),
    play(index) {
      this.pushToPlayer(this.tracks);
      this.toPlay(index);
      this.$store.commit('SetSingleTrackPlayback', false);
    },
    loadMore() {
      this.loading = true;
      setTimeout(() => {
        this.displayCount += PAGE_SIZE;
        this.loading = false;
      }, 300);
    }
  }
};
</script>

<style scoped>
.trending-container {
  display: flex;
  flex-direction: column;
  max-height: 50vh;
}

@media screen and (max-width: 520px) {
  .trending-container {
    max-height: 60vh;
  }
}
</style>
