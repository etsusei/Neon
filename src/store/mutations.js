import * as types from './mutation-types';
import { thumb } from '../utils/imgThumb';

function requestTrackPlayback(state, trackIndex) {
    if (!Number.isInteger(trackIndex) || !state.tracks[trackIndex]) return;
    state.playback.requestedTrackIndex = trackIndex;
    state.playback.currentTrackIndex = trackIndex;
    state.playback.seekTime = null;
    // 同一首重播也会更新请求序号，不用定时器在 mutation 外写状态。
    state.playback.requestId++;
}

function queueTrack(song) {
    const album = song.al || song.album || {};
    const artist = song.ar?.[0] || song.artists?.[0];
    return {
        id: song.id,
        name: song.name || String(song.id),
        artist: artist?.name || '',
        album: album.name || '',
        cover: thumb(album.picUrl || album.img1v1Url || '', 400),
        pending: !!song.pending
    };
}

function replaceQueue(state, songs) {
    state.tracks = songs.filter(Boolean).map(queueTrack);
    state.playback.shuffledIndices = [];
    state.playback.currentTrackIndex = null;
    state.playback.requestedTrackIndex = undefined;
    state.playback.currentTime = 0;
}

function setPlaybackActive(state, isPlaying) {
    state.playback.isPlaying = isPlaying;
}

function setPlaybackCover(state, coverUrl) {
    state.playback.coverImage = coverUrl || "";
}

function setPlaybackTime(state, time) {
    state.playback.currentTime = time;
}

function setPlaybackSeekTime(state, time) {
    state.playback.seekTime = time;
}

function setPlaybackMode(state, mode) {
    state.playback.mode = mode;
}

function setSingleTrackPlayback(state, isSingleTrack) {
    state.playback.isSingleTrack = isSingleTrack;
}

function setShuffledPlaybackOrder(state, indices) {
    state.playback.shuffledIndices = indices;
}

const mutations = {
    [types.PushTracks]: replaceQueue,
    [types.PushSearchTracks]: replaceQueue,
    [types.MergeQueueTracks](state, songs) {
        if (!songs.length) return;
        const byId = new Map(songs.map(s => [String(s.id), s]));
        for (const track of state.tracks) {
            const song = byId.get(String(track.id));
            if (track.pending && song) Object.assign(track, queueTrack(song));
        }
    },
    [types.ResetPlayback](state) {
        replaceQueue(state, []);
        Object.assign(state.playback, {
            isPlaying: false, isSingleTrack: false, seekTime: null, coverImage: ''
        });
        state.isPlayerExpanded = false;
        state.isImmersiveMode = false;
        state.audioIntensity = 0;
    },

    [types.RequestTrackPlayback]: requestTrackPlayback,
    [types.SetCurrentTrackIndex]: requestTrackPlayback,
    [types.SetPlaybackActive]: setPlaybackActive,
    [types.SetPlaybackCover]: setPlaybackCover,
    [types.SetPlaybackTime]: setPlaybackTime,
    [types.SetPlaybackSeekTime]: setPlaybackSeekTime,
    [types.SetPlaybackMode]: setPlaybackMode,
    [types.SetSingleTrackPlayback]: setSingleTrackPlayback,
    [types.SetShuffledPlaybackOrder]: setShuffledPlaybackOrder,

    [types.SetAudioIntensity](state, intensity) {
        state.audioIntensity = intensity;
    },
    [types.ToggleImmersiveMode](state) {
        state.isImmersiveMode = !state.isImmersiveMode;
    },
    [types.SetLyricDarkMode](state, isDark) {
        state.lyricDarkMode = isDark;
    },
    [types.ToggleDarkMode](state) {
        state.isDarkMode = !state.isDarkMode;
    },
    [types.SetMusicBgLuminance](state, lum) {
        state.musicBgLuminance = lum;
    },
    [types.SetBgStyle](state, style) {
        state.bgStyle = style === 'classic' ? 'classic' : 'flow';
        localStorage.setItem('neon_bg_style', state.bgStyle);
    },
    [types.SetIsPlayerExpanded](state, isExpanded) {
        state.isPlayerExpanded = isExpanded;
    },

    // Legacy aliases.
    [types.GetIndex]: requestTrackPlayback,
    [types.PushIndex]: requestTrackPlayback,
    [types.SetIsPlaying]: setPlaybackActive,
    [types.SetCurrentTrackCover]: setPlaybackCover,
    [types.SetCurrentTime]: setPlaybackTime,
    [types.SetSeekTime]: setPlaybackSeekTime,
    [types.SetPlayMode]: setPlaybackMode,
    [types.SetSinglePlay]: setSingleTrackPlayback,
    [types.SetShuffledIndices]: setShuffledPlaybackOrder
}

export default mutations;
