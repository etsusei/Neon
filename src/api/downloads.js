import { reactive } from 'vue'
import { ElMessage } from 'element-plus/es/components/message'
import { t } from '../i18n'
import { baseUrl, sessionHeaders } from './http'
import { isCurrentSession } from '../utils/localAuth'

const formatBytes = (n) => {
  if (typeof n !== 'number' || !isFinite(n)) return ''
  if (n >= 1048576) return (n / 1048576).toFixed(1) + ' MB'
  if (n >= 1024) return Math.round(n / 1024) + ' KB'
  return n + ' B'
}

let downloadKeySeq = 0

export const activeDownloads = reactive([])

export function cancelDownloads() {
  activeDownloads.forEach(entry => {
    entry.cancelled = true
    entry.controller?.abort()
    clearTimeout(entry.removeTimer)
  })
  activeDownloads.splice(0)
}

function remove(entry) {
  const index = activeDownloads.indexOf(entry)
  if (index !== -1) activeDownloads.splice(index, 1)
}

const audioTypes = new Map([
  ['audio/mpeg', 'mp3'], ['audio/mp3', 'mp3'], ['audio/flac', 'flac'], ['audio/x-flac', 'flac']
])

async function receive(entry, task, proxy) {
  const { song, level, url, session, actual } = task
  const controller = entry.controller = new AbortController()
  const options = { signal: controller.signal, credentials: 'omit' }
  let target = url
  if (proxy) {
    // 只有同一后端可接收登录头，直链 CDN 不携带任何账号信息。
    target = baseUrl + 'api/music/download?' + new URLSearchParams({ id: song.id, level })
    options.headers = sessionHeaders(session)
    options.redirect = 'error'
  }

  let idle
  const touch = () => {
    clearTimeout(idle)
    idle = setTimeout(() => controller.abort(), 30000)
  }
  touch()
  try {
    const response = await fetch(target, options)
    const mime = (response.headers.get('content-type') || '').split(';')[0].trim().toLowerCase()
    const format = audioTypes.get(mime) || (mime === 'application/octet-stream' && actual?.format)
    if (response.status !== 200 || !response.body || !format || (actual?.format && actual.format !== format)) {
      throw new Error('Not a complete audio response')
    }
    entry.filename = entry.title + '.' + format
    const total = Number(response.headers.get('content-length')) || 0
    const reader = response.body.getReader()
    const chunks = []
    let received = 0
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      if (entry.cancelled || !isCurrentSession(session, true)) throw new Error('Cancelled')
      touch()
      chunks.push(value)
      received += value.byteLength
      entry.percent = total ? Math.min(100, Math.round(received / total * 100)) : null
      entry.metaText = total ? `${formatBytes(received)} / ${formatBytes(total)}` : formatBytes(received)
    }
    if (!received || (total && received !== total && !response.headers.get('content-encoding'))) {
      throw new Error('Empty or partial audio')
    }
    return new Blob(chunks, { type: format === 'flac' ? 'audio/flac' : 'audio/mpeg' })
  } finally {
    clearTimeout(idle)
    controller.abort()
  }
}

export async function startDownload(task) {
  if (!isCurrentSession(task.session, true)) return
  const { song } = task
  const title = song.artist ? `${song.name} - ${song.artist}` : song.name
  const entry = reactive({
    key: ++downloadKeySeq, title, filename: title, percent: null,
    metaText: t('dl.connecting'), done: false, cancelled: false
  })
  activeDownloads.push(entry)
  try {
    let blob
    try {
      if (task.url) blob = await receive(entry, task, false)
    } catch {
      // CDN 跨域或传输失败，仍使用预检时的同一歌曲、音质和账号。
    }
    if (entry.cancelled || !isCurrentSession(task.session, true)) return remove(entry)
    if (!blob) {
      entry.metaText = t('dl.connecting')
      entry.percent = null
      blob = await receive(entry, task, true)
    }
    if (entry.cancelled || !isCurrentSession(task.session, true)) return remove(entry)
    const url = URL.createObjectURL(blob)
    const link = document.createElement('a')
    link.href = url
    link.download = entry.filename
    document.body.appendChild(link)
    link.click()
    link.remove()
    setTimeout(() => URL.revokeObjectURL(url), 10000)
    entry.done = true
    entry.percent = 100
    entry.metaText = t('dl.done', { size: formatBytes(blob.size) })
    entry.removeTimer = setTimeout(() => remove(entry), 3000)
  } catch {
    remove(entry)
    if (!entry.cancelled && isCurrentSession(task.session, true)) ElMessage.error(t('dl.transferFailed'))
  }
}
