const test = require('node:test')
const assert = require('node:assert/strict')
const { harness, mount, deferred, flush } = require('./harness.cjs')
const { nextTick } = require('vue')

class Audio {
  paused = true
  currentTime = 0
  duration = 180
  playCount = 0
  async play() {
    this.playCount++
    this.paused = false
    this.onplaying?.()
  }
  pause() {
    this.paused = true
    this.onpause?.()
  }
  removeAttribute() { this.src = '' }
  load() { this.ended = false }
}
const song = id => ({ id, name: 'song-' + id, ar: [{ name: 'artist' }], al: { name: '', picUrl: 'cover-' + id } })
const url = id => ({ data: { url: 'source-' + id } })
function setup(getSongUrl = async id => url(id)) {
  const { load, storage } = harness({
    '../api/neteaseApi': {
      getSongUrl,
      getSongsDetailBatch: async ids => ids.map(song)
    }
  }, { Audio })
  const store = load('store').default
  const player = load('components/MusicPlayer.vue').default
  const { vm, unmount } = mount(player, { store })
  const select = index => store.commit('RequestTrackPlayback', index)
  const queue = ids => store.commit('PushTracks', ids.map(song))
  queue([1, 2, 3])
  return { vm, unmount, select, queue, store, load, player, storage }
}

test('A → B → A 乱序返回，只执行最后一次有效播放和封面更新', async () => {
  const requests = []
  const p = setup(() => {
    const req = deferred()
    requests.push(req)
    return req.promise
  })
  for (const index of [0, 1, 0]) {
    p.select(index)
    await nextTick()
  }
  requests[2].resolve(url('latest'))
  requests[1].resolve({ data: { url: null } })
  requests[0].resolve(url('old'))
  await flush()
  assert.equal(p.vm.audio.src, 'source-latest')
  assert.equal(p.vm.audio.playCount, 1)
  assert.equal(p.vm.skipTimer, null)
  assert.equal(p.store.state.playback.coverImage, 'cover-1')
  p.unmount()
})

test('取链期间暂停、原生暂停、卸载重挂及旧请求晚到', async () => {
  const req = deferred()
  const p = setup(() => req.promise)
  p.select(0)
  await nextTick()
  p.vm.play()
  req.resolve(url(1))
  await flush()
  const audio = p.vm.audio
  assert.equal(audio.playCount, 0)
  await p.vm.resume()
  assert.equal(p.store.state.playback.isPlaying, true)
  audio.pause()
  assert.equal(p.store.state.playback.isPlaying, false)
  assert.equal(p.vm.wantsPlay, false)
  await p.vm.resume()
  p.unmount()
  assert(audio.paused)
  assert.equal(audio.src, '')
  assert.equal(p.store.state.tracks.length, 0)
  const next = mount(p.player, { store: p.store })
  assert.equal(next.vm.audio.playCount, 0)
  next.unmount()
  const late = deferred()
  const q = setup(() => late.promise)
  q.select(0)
  await nextTick()
  const old = q.vm.audio
  q.unmount()
  late.resolve(url(1))
  await flush()
  assert.equal(old.playCount, 0)
})

test('随机模式换短队列，上一首和下一首都使用有效下标，同一首可重播', async () => {
  const p = setup()
  p.select(0)
  await flush()
  p.vm.togglePlayMode()
  p.queue([8, 9])
  p.select(0)
  await flush()
  p.vm.prevTrack()
  await flush()
  assert.equal(p.vm.currentTrack.id, 9)
  p.vm.nextTrack()
  await flush()
  assert.equal(p.vm.currentTrack.id, 8)
  const count = p.vm.audio.playCount
  p.select(0)
  await flush()
  assert.equal(p.vm.audio.playCount, count + 1)
  p.unmount()
})

test('首批仅 50 首时也能播放第 51 首并补齐元数据', async () => {
  const p = setup()
  const tracks = Array.from({ length: 50 }, (_, i) => song(i + 1))
  const trackIds = Array.from({ length: 51 }, (_, i) => ({ id: i + 1 }))
  const rows = mount(p.load('components/listRow.vue').default, { props: { tracks, trackIds }, store: p.store })
  rows.vm.play(49)
  await flush()
  assert.equal(p.store.state.tracks.length, 51)
  p.vm.audio.ended = true
  p.vm.audio.onended()
  await flush()
  assert.equal(p.vm.audio.src, 'source-51')
  assert.equal(p.vm.currentTrack.name, 'song-51')
  assert.equal(p.store.state.playback.coverImage, 'cover-51')
  rows.unmount()
  p.unmount()
})

test('网易云用户跳过重复预取，播放被拒后状态一致且不自动切歌', async () => {
  let calls = 0
  const p = setup(async id => { calls++; return url(id) })
  p.storage.setItem('netease_cookie', 'MUSIC_U=sample')
  p.select(0)
  await flush()
  p.vm.audio.currentTime = 170
  p.vm.generateTime()
  assert.equal(calls, 1)
  p.vm.pause()
  p.vm.audio.play = async () => { throw new DOMException('blocked', 'NotAllowedError') }
  await p.vm.resume()
  assert.equal(p.vm.wantsPlay, false)
  assert.equal(p.store.state.playback.isPlaying, false)
  assert.equal(p.vm.skipTimer, null)
  p.unmount()
})

test('过期歌词不得覆盖当前歌曲', async () => {
  const a = deferred(), b = deferred()
  const { load } = harness({ '../api/neteaseApi': { getLyric: id => id === 1 ? a.promise : b.promise } })
  const store = load('store').default
  const { vm, unmount } = mount(load('components/LyricDisplay.vue').default, { store })
  const first = vm.fetchLyric(1)
  const second = vm.fetchLyric(2)
  b.resolve({ data: { lrc: { lyric: '[00:00.10]B' } } })
  await second
  a.resolve({ data: { lrc: { lyric: '[00:00.10]A' } } })
  await first
  assert.equal(vm.lyrics[0].text, 'B')
  unmount()
})

test('真实队列模板滚动后，点击可见行使用完整队列的下标', async () => {
  const { createRenderer, h } = require('vue')
  const { parse, compileTemplate } = require('@vue/compiler-sfc')
  const filename = require.resolve('../src/components/PlaylistPopup.vue')
  const source = parse(require('node:fs').readFileSync(filename, 'utf8')).descriptor.template.content
  const { code, errors } = compileTemplate({
    source, filename, id: 'queue', compilerOptions: { mode: 'function', prefixIdentifiers: true }
  })
  assert.deepEqual(errors, [])
  const rows = []
  const renderer = createRenderer({
    createElement() { const el = {}; rows.push(el); return el },
    patchProp(el, key, old, value) { el[key] = value },
    querySelector: () => ({}), createComment: () => ({}), createText: () => ({}),
    insert(el, parent, anchor) {
      el.parent = parent
      const children = parent.children ||= []
      children.splice(anchor ? children.indexOf(anchor) : children.length, 0, el)
    },
    remove(el) {
      const siblings = el.parent?.children
      if (siblings?.includes(el)) siblings.splice(siblings.indexOf(el), 1)
    },
    setElementText() {},
    parentNode: el => el.parent,
    nextSibling(el) {
      const siblings = el.parent.children
      return siblings[siblings.indexOf(el) + 1] || null
    }
  })
  const { load } = harness({}, { window: { removeEventListener() {} } })
  const component = load('components/PlaylistPopup.vue').default
  const store = load('store').default
  store.commit('PushTracks', Array.from({ length: 63 }, (_, i) => song(i + 1)))
  const app = renderer.createApp({
    ...component,
    data() { return { ...component.data(), start: 23 } },
    components: { PlayerIcon: () => h('span') },
    render: new Function('Vue', code)(require('vue'))
  }, { show: true })
  app.config.globalProperties.$t = key => key
  app.directive('liquid-glass', {})
  app.use(store).mount({})
  const items = rows.filter(el => el.class?.includes('popup-item'))
  assert.equal(items.length, 40)
  items.at(-1).onClick()
  assert.equal(store.getters.currentTrack.id, 63)
  app.unmount()
})
