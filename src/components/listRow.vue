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
  props: ['tracks', 'editable', 'trackIds'],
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
      const selected = this.displayTracks[index];
      if (!selected) return;
      const byId = new Map(this.displayTracks.map(t => [String(t.id), t]));
      // 即使只渲染了前 50 首，播放器也知道整张歌单的顺序。
      const queue = this.trackIds?.length
        ? this.trackIds.map(({ id }) => byId.get(String(id)) || { id, pending: true })
        : this.displayTracks;
      const position = queue.findIndex(t => String(t.id) === String(selected.id));
      if (position < 0) return;
      this.pushToPlayer(queue);
      this.toPlay(position);
      this.$store.commit('SetSingleTrackPlayback', false);
    }
  }
};
</script>
