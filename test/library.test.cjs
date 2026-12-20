const test = require('node:test')
const assert = require('node:assert/strict')
const { h, nextTick, reactive, watchEffect } = require('vue')
const { createMemoryHistory, createRouter, RouterView } = require('vue-router')
const { harness, mount, deferred, flush, renderer } = require('./harness.cjs')

function withProps(component, initial, globals = {}) {
  const props = reactive(initial)
  const page = { ...component, render: () => h('div') }
  const app = renderer.createApp({ render: () => h(page, { ...props, ref: 'page' }) })
  Object.assign(app.config.globalProperties, { $t: key => key, ...globals })
  const parent = app.mount({})
  return { vm: parent.$refs.page, props, unmount: () => app.unmount() }
}

test('换歌单时取消旧确认框，不能把 A 的移除操作提交给 B', async () => {
  const confirm = deferred()
  const removed = []
  const { load } = harness({
    'element-plus/es/components/message-box': { ElMessageBox: { confirm: () => confirm.promise } },
    '../api/userApi': {
      getPlaylist: async id => ({ data: { code: 200, data: { id, name: 'list-' + id, songs: [{ song_id: '7' }] } } }),
      removeSongFromPlaylist: (...args) => removed.push(args)
    },
    '../api/neteaseApi': { getAllSongsBatched: async () => {} }
  })
  let instance
  const component = { ...load('views/MyPlaylistDetail.vue').default, render() { instance = this; return h('div') } }
  const router = createRouter({ history: createMemoryHistory(), routes: [{ path: '/my-playlists/:id', props: true, component }] })
  const app = renderer.createApp({ render: () => h(RouterView) })
  app.config.globalProperties.$t = key => key
  await router.push('/my-playlists/1')
  app.use(router).mount({})
  await flush()
  const pending = instance.removeSong(instance.songs[0])
  await router.push('/my-playlists/2')
  await flush()
  confirm.resolve()
  await pending
  assert.equal(instance.playlist.name, 'list-2')
  assert.deepEqual(removed, [])
  app.unmount()
})

test('新搜索不被旧请求阻挡，封面不阻塞歌曲，只有点开分类时才查询', async () => {
  const first = deferred(), cover = deferred()
  const requests = []
  const { load } = harness({ '../api/neteaseApi': {
    searchSongs: async keyword => {
      requests.push(keyword)
      if (keyword === 'A') return first.promise
      return { data: { code: 200, result: { songs: [{ id: 2, name: keyword }] } } }
    },
    searchAlbums: async keyword => {
      requests.push('album-' + keyword)
      return { data: { code: 200, result: { albums: [{ id: 7 }] } } }
    },
    getSongsDetailBatch: () => cover.promise
  } })
  const p = withProps(load('views/search.vue').default, { keyword: 'A' })
  p.props.keyword = 'B'
  await flush()
  first.resolve({ data: { code: 200, result: { songs: [{ id: 1, name: 'A' }] } } })
  await flush()
  assert.equal(p.vm.current.items[0].name, 'B')
  assert.equal(p.vm.current.loading, false)
  assert.deepEqual(requests, ['A', 'B'])
  p.vm.activeTab = 'album'
  await flush()
  assert.equal(p.vm.current.items[0].id, 7)
  p.vm.activeTab = 'song'
  cover.resolve([{ id: 2, al: { picUrl: 'B-cover' } }])
  await flush()
  assert.equal(p.vm.current.items[0].album.img1v1Url, 'B-cover')
  assert.deepEqual(requests, ['A', 'B', 'album-B'])
  p.unmount()
})

test('歌单分页失败不循环，手动重试后从同一游标继续', async () => {
  let requests = 0
  const { load } = harness({ '../api/neteaseApi': {
    getPlayListInfo: async () => ({ data: { code: 200, playlist: { name: 'test', trackIds: [{ id: 1 }] } } }),
    getSongsDetailChunk: async () => ++requests === 1 ? { data: { code: 503 } } : { data: { code: 200, songs: [{ id: 1 }] } },
    orderSongs: (ids, data) => data.songs
  } })
  const { vm, unmount } = mount(load('views/list.vue').default, { lifecycle: false, props: { listId: 1 },
    store: load('store').default })
  await flush()
  assert(vm.error)
  assert.equal(vm.loadedCount, 0)
  for (let i = 0; i < 5; i++) await vm.loadNextBatch()
  assert.equal(requests, 1)
  await vm.retry()
  assert.equal(requests, 2)
  assert.equal(vm.loadedCount, 1)
  assert(vm.noMore)
  unmount()
})

test('切换来源后仅渲染最新结果', async () => {
  const first = deferred()
  const { load } = harness({ '../api/library': {
    loadUserPlaylists: async source => source === 'netease' ? first.promise : [{ id: 2, name: 'local' }]
  } })
  const { vm, unmount } = mount(load('views/MyPlaylists.vue').default, { lifecycle: false })
  vm.switchSource('netease')
  vm.switchSource('local')
  await flush()
  first.resolve([{ id: 1, name: 'netease' }])
  await flush()
  assert.equal(vm.playlists[0].name, 'local')
  unmount()
})

test('600 首歌曲按 100 首分批，乱序及遗漏按原 ID 对齐', async () => {
  const requests = []
  const { load } = harness({ './http': {
    getWithRetry: async url => {
      const ids = url.split('=')[1].split(',').map(Number)
      requests.push(ids)
      return { data: { code: 200, songs: ids.filter(id => id !== 200).reverse().map(id => ({ id })) } }
    }
  } })
  const tracks = Array.from({ length: 600 }, (_, i) => ({ id: i + 1 }))
  const { songs, missingIds } = await load('api/neteaseApi').getAllSongsBatched(tracks, null, { batchSize: 100 })
  assert.deepEqual(missingIds, [200])
  assert.deepEqual(songs, tracks.filter(t => t.id !== 200))
  assert.deepEqual(requests.map(r => r.length), Array(6).fill(100))
})

test('导入空歌单、完整歌单和缺失歌单，只有失败项留待重试', async () => {
  const writes = []
  const { load } = harness({
    '../api/neteaseApi': {
      getPlayListInfo: async id => ({ data: { code: 200, playlist: { trackIds: id === 1 ? [] : [{ id }] } } }),
      getAllSongsBatched: async ids => ids[0]?.id === 2 ? { songs: [], missingIds: [2] } : { songs: ids, missingIds: [] }
    },
    '../api/library': { restoreBackup: async data => {
      writes.push(data.playlists[0])
      return { imported: 1, skipped: 0 }
    } }
  })
  const { vm, unmount } = mount(load('components/ImportFromNetEasePopup.vue').default)
  vm.playlists = [1, 2, 3].map(id => ({ id, name: 'test-' + id }))
  vm.selectedIds = [1, 2, 3]
  await vm.importSelected()
  assert.deepEqual(vm.selectedIds, [2])
  assert.deepEqual(vm.report, { n: 2, skipped: 0, failed: 1, missing: 1 })
  assert.equal(writes.length, 2)
  assert.equal(writes[0].songs.length, 0)
  assert.equal(writes[1].songs[0].song_id, '3')
  unmount()
})

test('按 UTF-8 字节数拆分备份，版本 2.0 的批次顺序与恢复顺序一致', () => {
  const { load } = harness()
  const { backupBatches } = load('api/library')
  const playlists = ['小', '中', '大'].map(name => ({ name: name.repeat(20), songs: [] }))
  const batches = backupBatches({ version: '2.0', playlists }, 360)
  assert.deepEqual(batches, playlists.slice().reverse().map(p => [p]))
  assert.throws(() => backupBatches({ playlists }, 260), RangeError)
  assert.throws(() => backupBatches({ playlists: 'error' }), TypeError)
})

test('管理页迟到的详情不能覆盖新歌单或改变已确认的移除目标', async () => {
  const pending = deferred()
  let accept
  const removed = []
  const { load } = harness({ '../../api/adminApi': {
    getAdminPlaylistDetail: async id => id === 1 ? pending.promise : { data: { code: 200, data: { id, songs: [] } } },
    removeAdminPlaylistSong: async (...args) => removed.push(args)
  } })
  const { vm, unmount } = mount(load('views/admin/AdminPlaylists.vue').default, {
    lifecycle: false, globals: { $confirm: { require(opts) { accept = opts.accept } } }
  })
  const first = vm.openDetail({ id: 1 })
  await vm.openDetail({ id: 2 })
  pending.resolve({ data: { code: 200, data: { id: 1 } } })
  await first
  assert.equal(vm.detail.id, 2)
  vm.confirmRemoveSong({ song_id: '7' })
  await vm.openDetail({ id: 3 })
  await accept()
  assert.deepEqual(removed, [])
  unmount()
})

test('关闭预检后切换歌曲不能下载错误的目标，未知音质需确认', async () => {
  const pending = deferred()
  const started = []
  const { load } = harness({
    '../api/downloads': { startDownload: task => started.push(task) },
    '../api/http': { apiClient: { get: (url, options) => {
      if (!options.params) return Promise.resolve({ data: {} })
      if (options.params.id === 1) return pending.promise
      return Promise.resolve({ data: { code: 200, data: { available: true, matched: null } } })
    } } }
  })
  const p = withProps(load('components/DownloadQualityPopup.vue').default, { show: true, song: { id: 1 } })
  const old = p.vm.confirmDownload()
  p.vm.close()
  p.props.song = { id: 2 }
  await nextTick()
  pending.resolve({ data: { code: 200, data: { available: true, matched: true } } })
  await old
  assert.equal(started.length, 0)
  await p.vm.confirmDownload()
  assert.equal(p.vm.failInfo.unknown, true)
  p.vm.downloadAnyway()
  assert.equal(started[0].song.id, 2)
  p.unmount()
})

test('下载错误页不被保存，回退代理带原账号头，进度和完成状态响应式更新', async () => {
  const requests = [], saved = [], updates = []
  const { load, storage } = harness({}, {
    fetch: async (url, config) => {
      requests.push({ url, config })
      return requests.length === 1 ? new Response('error', { headers: { 'content-type': 'text/html' } })
        : new Response('ID3-audio', { headers: { 'content-type': 'audio/mpeg', 'content-length': '9' } })
    },
    document: {
      body: { appendChild() {} },
      createElement: () => ({ click() { saved.push(this.download) }, remove() {} })
    },
    setTimeout: () => 1, clearTimeout() {}
  })
  storage.setItem('netease_cookie', 'MUSIC_U=sample')
  const { activeDownloads, startDownload } = load('api/downloads')
  const stop = watchEffect(() => { updates.push(activeDownloads[0]?.percent) }, { flush: 'sync' })
  await startDownload({ session: load('utils/localAuth').captureSession(), song: { id: 7, name: 'song' },
    url: 'https://example.invalid/song.mp3', actual: { format: 'mp3' }, level: 'exhigh' })
  stop()
  assert.equal(requests[0].config.headers, undefined)
  assert.equal(requests[1].config.headers['X-Netease-Cookie'], encodeURIComponent('MUSIC_U=sample'))
  assert(!requests[1].url.includes('MUSIC_U'))
  assert.deepEqual(saved, ['song.mp3'])
  assert(updates.includes(100))
  assert(activeDownloads[0].done)
})

test('中英文词典的键与占位符一致', () => {
  const { load } = harness()
  const zh = load('i18n/zh').default, en = load('i18n/en').default
  assert.deepEqual(Object.keys(zh).sort(), Object.keys(en).sort())
  for (const key of Object.keys(zh)) {
    const params = text => (text.match(/\{\w+\}/g) || []).sort()
    assert.deepEqual(params(zh[key]), params(en[key]), key)
  }
})

test('专辑和歌手在同路由切换时忽略旧详情', async () => {
  const album = deferred(), artist = deferred()
  const { load } = harness({ '../api/neteaseApi': {
    getAlbumInfo: async id => id === 1 ? album.promise : { data: { album: { name: 'album B' } } },
    getArtistTrend: async id => id === 1 ? artist.promise : { data: { code: 200, artist: { name: 'artist B' } } },
    getArtistAlbum: async () => ({ data: { hotAlbums: [] } })
  } })
  const a = withProps(load('views/album.vue').default, { albumId: 1 })
  const b = withProps(load('views/artist.vue').default, { artistId: 1 })
  a.props.albumId = 2
  b.props.artistId = 2
  await flush()
  album.resolve({ data: { album: { name: 'album A' } } })
  artist.resolve({ data: { code: 200, artist: { name: 'artist A' } } })
  await flush()
  assert.equal(a.vm.albumName, 'album B')
  assert.equal(b.vm.artistName, 'artist B')
  a.unmount()
  b.unmount()
})
