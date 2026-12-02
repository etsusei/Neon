<template>
  <song-table
    :songs="rows"
    :skeleton="loading && rows.length === 0 ? 10 : 0"
    scroll
    show-status
    :loading="loading"
    :has-more="hasMore"
    @play="play"
    @load-more="$emit('load-more')"
  />
</template>

<script>
import { mapMutations } from 'vuex';
import SongTable from './SongTable.vue';
import { toSongRow } from '../utils/songRow';

export default {
  components: { SongTable },
  props: {
    result: { type: Array, default: () => [] },
    loading: { type: Boolean, default: false },
    hasMore: { type: Boolean, default: true }
  },
  emits: ['load-more'],
  computed: {
    rows() {
      return (this.result || []).filter(Boolean).map(t => toSongRow(t));
    }
  },
  methods: {
    ...mapMutations({
      pushToPlayer: 'PushSearchTracks',
      toPlay: 'RequestTrackPlayback'
    }),
    play(index) {
      // 搜索单曲：只推送这一首歌，设置单次播放模式
      this.pushToPlayer([this.result[index]]);
      this.toPlay(0);
      this.$store.commit('SetSingleTrackPlayback', true);
    }
  }
};
</script>
