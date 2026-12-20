import { t } from '../i18n'
import { apiClient, externalClient, getWithRetry } from "./http"
import { thumb } from "../utils/imgThumb"

const musicUrl = 'https://api.kxzjoker.cn/api/163_music'
const encodeKeyword = (keyword) => encodeURIComponent(keyword || '')

// 单批详情。调用者决定是否重试，取消后不再补发。
export const getSongsDetailChunk = (idsStr, signal) =>
  getWithRetry(`song/detail?ids=${idsStr}`, { signal })

// song/detail 的 privileges 数组与 songs 平行返回，合并进歌曲对象，
// 供列表标记 VIP(fee=1)/不可播(st<0)。返回 songs 数组。
export const mergePrivileges = (data) => {
  const songs = (data && data.songs) || []
  const privileges = (data && data.privileges) || []
  const map = {}
  privileges.forEach(p => { if (p && p.id != null) map[p.id] = p })
  songs.forEach(s => { if (s && !s.privilege && map[s.id]) s.privilege = map[s.id] })
  return songs
}

// 上游可能乱序、遗漏歌曲。以请求 ID 对齐每个批次，明确返回缺失项。
export function orderSongs(ids, data) {
  const byId = new Map(mergePrivileges(data).filter(Boolean).map(s => [String(s.id), s]))
  return ids.map(id => byId.get(String(id)) || null)
}

export async function getAllSongsBatched(trackIds, onBatch, { batchSize = 50, signal } = {}) {
  const ids = trackIds.map(t => t.id)
  const all = new Array(ids.length).fill(null)
  let cursor = 0
  const size = Math.max(1, Math.min(200, Math.floor(batchSize) || 50))
  const worker = async () => {
    while (cursor < ids.length && !signal?.aborted) {
      const start = cursor
      cursor += size
      const batch = ids.slice(start, start + size)
      let ordered = []
      try {
        const { data } = await getSongsDetailChunk(batch.join(','), signal)
        if (data?.code === 200 && Array.isArray(data.songs)) ordered = orderSongs(batch, data)
      } catch {
        // 单批失败保留空位，其他批次继续。调用者根据 missingIds 决定是否写入。
      }
      if (signal?.aborted) return
      ordered.forEach((song, i) => { all[start + i] = song })
      if (onBatch) onBatch(ordered.filter(Boolean), start, batch.length)
    }
  }
  await Promise.all(Array.from({ length: Math.min(4, Math.ceil(ids.length / size)) }, worker))
  return { songs: all.filter(Boolean), missingIds: ids.filter((id, i) => !all[i]) }
}

export const getAlbumInfo = (id, signal) => apiClient.get(`album?id=${id}`, { signal })
export const getPlayListInfo = (id, signal) => getWithRetry(`playlist/detail?id=${id}`, { signal })

export const getAllSongs = (id) => {
    return getWithRetry(`song/detail?ids=${id}`)
}

export const getArtistTrend = (id, signal) => {
    return apiClient.get(`artists?id=${id}`, { signal })
}

export const getArtistAlbum = (id, signal) => {
    return apiClient.get(`artist/album?id=${id}`, { signal })
}

// 获取歌曲播放URL - 调用后端统一接口（后端处理 VIP Cookie 和 fallback）
export const getSongUrl = async (id, signal) => {
    try {
        const response = await apiClient.get(`api/music/url?id=${id}`, { signal })
        if (response.data && response.data.code === 200 && response.data.data?.url) {
            return {
                data: {
                    url: response.data.data.url,
                    id: id,
                    source: response.data.data.source,
                    // 网易云登录用户的播放反馈：{ trial, reason, trialStart, trialEnd }
                    playInfo: response.data.data.playInfo || null
                }
            }
        }
        // 严格模式下后端会带具体原因(VIP 专属/地区不可播)，透传给播放器提示
        if (response.data) {
            return {
                data: {
                    url: null,
                    msg: response.data.msg || t('player.noUrl'),
                    playInfo: response.data.data?.playInfo || null
                }
            }
        }
    } catch (e) {
        if (signal?.aborted) throw e
        return { data: { url: null, msg: t('common.networkError'), networkError: true } }
    }
    return { data: { url: null, msg: t('player.noUrl') } }
}

/////////////////////////search//////////////////////////
export const searchSongs = (keyword, offset = 0, limit = 20, signal) => {
    return apiClient.get(`search?keywords=${encodeKeyword(keyword)}&type=1&offset=${offset}&limit=${limit}`, { signal })
}

// 获取单曲详情（包含封面）- 使用官方API（更可靠）
export const getSongDetailOfficial = async (songId) => {
    try {
        const response = await apiClient.get(`song/detail?ids=${songId}`);
        if (response.data.songs && response.data.songs.length > 0) {
            const song = response.data.songs[0];
            return {
                pic: thumb(song.al?.picUrl || '', 300),
                name: song.name,
                ar_name: song.ar?.[0]?.name || ''
            };
        }
        return null;
    } catch (e) {
        console.warn('获取歌曲详情失败', e.response?.status || e.code);
        return null;
    }
}

// 批量获取歌曲详情（一次请求获取多首歌的封面）
export const getSongsDetailBatch = async (songIds, signal) => {
    try {
        const idsStr = songIds.join(',');
        const response = await apiClient.get(`song/detail?ids=${idsStr}`, { signal });
        if (response.data.songs) {
            return mergePrivileges(response.data).map(song => ({
                ...song,
                al: song.al ? { ...song.al, picUrl: thumb(song.al.picUrl, 300) } : song.al
            }));
        }
        return [];
    } catch (e) {
        if (!signal?.aborted) console.warn('批量获取歌曲详情失败', e.response?.status);
        return [];
    }
}

// 获取单曲详情 - 使用第三方API（备用，用于下载）
export const getSongDetail = async (songId) => {
    try {
        const response = await externalClient.get(`${musicUrl}?url=https://y.music.163.com/m/song?id=${songId}&level=standard&type=json`);
        return response.data;
    } catch (e) {
        console.warn('获取歌曲详情失败', e.response?.status || e.code);
        return null;
    }
}

export const searchAlbums = (keyword, offset = 0, limit = 20, signal) => {
    return apiClient.get(`search?keywords=${encodeKeyword(keyword)}&type=10&offset=${offset}&limit=${limit}`, { signal })
}

export const searchArtists = (keyword, offset = 0, limit = 20, signal) => {
    return apiClient.get(`search?keywords=${encodeKeyword(keyword)}&type=100&offset=${offset}&limit=${limit}`, { signal })
}

export const searchLists = (keyword, offset = 0, limit = 20, signal) => {
    return apiClient.get(`search?keywords=${encodeKeyword(keyword)}&type=1000&offset=${offset}&limit=${limit}`, { signal })
}

export const getTrendList = () => {
    return apiClient.get(`top/playlist?limit=10&order=hot`)
}

export const getRank = () => {
    return apiClient.get(`toplist/detail`)
}

// 获取歌词
export const getLyric = (songId, signal) => {
    return apiClient.get(`lyric?id=${songId}`, { signal })
}
