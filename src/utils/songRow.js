import { isVipSong, isUnavailableSong } from './songBadge'

// 把各处接口返回的歌曲统一成 SongTable 用的行数据。
// 兼容两种形状：song/detail 的 al/ar，老搜索接口的 album/artists（封面放在 album.img1v1Url）。
// fallback 用于专辑页这类歌曲自身不带专辑信息的场景。
export const toSongRow = (track, fallback = {}) => {
  const al = track.al || track.album || null
  const ar = (track.ar && track.ar[0]) || (track.artists && track.artists[0]) || null
  const cover = track.al
    ? track.al.picUrl
    : (track.album ? (track.album.img1v1Url || track.album.picUrl) : '')
  const album = al && al.name ? al : fallback.album
  return {
    id: track.id,
    name: track.name,
    cover: cover || fallback.cover || '',
    album: album && album.name ? { id: album.id, name: album.name } : null,
    artist: ar && ar.name ? { id: ar.id, name: ar.name } : null,
    vip: isVipSong(track),
    unavailable: isUnavailableSong(track),
    raw: track
  }
}
