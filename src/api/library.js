import { getMyPlaylists, importPlaylists } from './userApi'
import { getNeteaseUserPlaylists } from './neteaseUserApi'
import { getNeteaseProfile } from '../utils/neteaseAuth'
import { captureSession, isCurrentSession } from '../utils/localAuth'

export async function loadUserPlaylists(source, signal) {
  if (source === 'local') {
    const { data } = await getMyPlaylists(signal)
    if (data.code !== 200) throw new Error('Playlist lookup failed')
    return data.data
  }
  const profile = getNeteaseProfile()
  if (!profile?.userId) throw new Error('Missing NetEase profile')
  const playlists = await getNeteaseUserPlaylists(profile.userId, signal)
  return playlists.map(p => ({
    id: p.id, name: p.name, cover: p.coverImgUrl, song_count: p.trackCount,
    isOwn: p.creator?.userId === profile.userId
  }))
}

// 一个歌单在一个事务中完成。超大备份按歌单分包，不拆散单个歌单的事务。
export function backupBatches(data, maxBytes = 16 * 1024 * 1024) {
  if (!Array.isArray(data?.playlists) || (data.version != null && !['1.0', '2.0'].includes(data.version))) {
    throw new TypeError('Invalid backup')
  }
  const encoder = new TextEncoder()
  const batches = []
  let group = []
  let size = 256
  // 服务端按添加顺序建单。2.0 文件从末尾的一批开始恢复，维持整份备份的展示顺序。
  for (const playlist of data.playlists) {
    if (!playlist?.name || !Array.isArray(playlist.songs)) throw new TypeError('Invalid playlist')
    const bytes = encoder.encode(JSON.stringify(playlist)).length + 1
    if (bytes + 256 > maxBytes) throw new RangeError('Playlist too large')
    if (group.length && size + bytes > maxBytes) {
      batches.push(group)
      group = []
      size = 256
    }
    group.push(playlist)
    size += bytes
  }
  if (group.length) batches.push(group)
  return data.version === '2.0' ? batches.reverse() : batches
}

export async function restoreBackup(data, { retry = false, signal, onProgress } = {}) {
  const session = captureSession()
  const batches = backupBatches(data)
  const summary = { imported: 0, skipped: 0, duplicates: 0, inserted: 0 }
  for (const playlists of batches) {
    if (signal?.aborted || !isCurrentSession(session, true)) throw new Error('Session changed')
    const { data: result } = await importPlaylists({ version: data.version || '1.0', playlists, retry })
    if (result.code !== 200 || !result.data) throw new Error('Import failed')
    for (const field of Object.keys(summary)) summary[field] += result.data[field] || 0
    if (onProgress) onProgress(summary)
  }
  return summary
}
