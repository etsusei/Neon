<template>
  <song-table
    :songs="rows"
    :show-cover="false"
    :show-album="false"
    @play="play"
  />
</template>

<script>
import { mapMutations } from 'vuex';
import SongTable from './SongTable.vue';
import { toSongRow } from '../utils/songRow';

export default {
  components: { SongTable },
  props: ['tracks', 'albumInfo'],
  computed: {
    rows() {
      // 专辑歌曲可能不带封面/专辑信息，用 albumInfo 兜底（「添加到歌单」需要）
      const info = this.albumInfo || {};
      const fallback = { cover: info.picUrl, album: info.name ? { id: info.id, name: info.name } : null };
      return (this.tracks || []).filter(Boolean).map(t => toSongRow(t, fallback));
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
    }
  }
};
</script>
