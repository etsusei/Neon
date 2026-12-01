<template>
  <song-table
    :songs="rows"
    :removable="!!editable"
    @play="play"
    @remove="$emit('remove-track', $event)"
  />
</template>

<script>
import { mapMutations } from 'vuex';
import SongTable from './SongTable.vue';
import { toSongRow } from '../utils/songRow';

export default {
  components: { SongTable },
  props: ['tracks', 'editable'],
  emits: ['remove-track'],
  computed: {
    // 过滤掉增量加载时的 null 占位
    displayTracks() {
      return (this.tracks || []).filter(Boolean);
    },
    rows() {
      return this.displayTracks.map(t => toSongRow(t));
    }
  },
  methods: {
    ...mapMutations({
      pushToPlayer: 'PushTracks',
      toPlay: 'RequestTrackPlayback'
    }),
    play(index) {
      this.pushToPlayer(this.displayTracks);
      this.toPlay(index);
      this.$store.commit('SetSingleTrackPlayback', false);
    }
  }
};
</script>
