const state = {
    tracks: [{
        id: 0,
        name: "",
        artist: "",
        album: ""
    }],
    playback: {
        requestedTrackIndex: undefined,
        currentTrackIndex: null,
        isPlaying: false,
        coverImage: "",
        currentTime: 0,
        seekTime: null,
        mode: "sequence",
        isSingleTrack: false,
        shuffledIndices: []
    },
    audioIntensity: 0.0,
    isImmersiveMode: false,
    lyricDarkMode: false,
    // 播放背景实际画面的平均亮度（sRGB 0–1），由背景组件上报；null 表示还没有
    musicBgLuminance: null,
    isDarkMode: false,
    // 播放背景样式：flow 流动封面（默认）/ classic 经典色块（原 NewBgAlternative）
    bgStyle: (typeof localStorage !== 'undefined' && localStorage.getItem('neon_bg_style') === 'classic') ? 'classic' : 'flow',
    isPlayerExpanded: false // 移动端播放器是否展开为全屏

}

export default state;
