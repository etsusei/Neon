<template>
  <teleport to="body">
    <transition name="fade">
      <div v-if="show" class="dl-overlay" @click.self="close">
        <div class="dl-popup">
          <!-- 液态玻璃三层结构，与 LiquidCard 保持一致 -->
          <div class="dl-glass-effect" v-liquid-glass></div>
          <div class="dl-glass-tint"></div>
          <div class="dl-glass-shine"></div>
          <div class="dl-glass-content">
          <div class="popup-header">
            <span class="popup-title">{{ $t('dl.title') }}</span>
            <div class="popup-close" @click="close">
              <i class="fa fa-times"></i>
            </div>
          </div>

          <div class="song-brief" v-if="song">
            <span>{{ song.name }}<template v-if="song.artist"> - {{ song.artist }}</template></span>
          </div>

          <div class="max-quality-tip" v-if="maxLevelLabel">
            <span>{{ $t('dl.maxQuality', { label: maxLevelLabel }) }}</span>
          </div>

          <!-- 选择质量和格式 -->
          <div v-if="!failInfo" class="select-section">
            <div class="section-label">{{ $t('dl.format') }}</div>
            <div class="format-tabs">
              <div
                v-for="f in formats"
                :key="f.key"
                class="format-tab"
                :class="{ active: selectedFormat === f.key, unavailable: !isFormatAvailable(f.key) }"
                @click="switchFormat(f.key)"
              >{{ $t(f.label) }}</div>
            </div>

            <div class="section-label">{{ $t('dl.quality') }}</div>
            <div class="level-list">
              <div
                v-for="opt in currentLevels"
                :key="opt.level"
                class="level-item"
                :class="{ selected: selectedLevel === opt.level, unavailable: !isLevelAvailable(opt.level) }"
                @click="selectLevel(opt)"
              >
                <div class="level-radio"><span v-if="selectedLevel === opt.level"></span></div>
                <div class="level-info">
                  <div class="level-name">
                    {{ $t(opt.name) }}
                    <span v-if="opt.level === maxLevel" class="max-badge">{{ $t('dl.best') }}</span>
                  </div>
                  <div class="level-desc">{{ isLevelAvailable(opt.level) ? $t(opt.desc) : $t('dl.unavailable') }}</div>
                </div>
              </div>
            </div>

            <button class="download-btn neon-btn neon-btn--primary" @click="confirmDownload" :disabled="checking">
              <i class="fa" :class="checking ? 'fa-spinner fa-spin' : 'fa-download'"></i>
              {{ checking ? $t('dl.checking') : $t('dl.start') }}
            </button>
          </div>

          <!-- 无对应资源 / 下载不了：询问是否重新选择 -->
          <div v-else class="fail-section">
            <div class="fail-icon"><i class="fa fa-exclamation-circle"></i></div>
            <template v-if="failInfo.type === 'mismatch'">
              <div class="fail-title">{{ $t('dl.noResource', { label: requestedLabel }) }}</div>
              <div class="fail-desc">
                {{ $t('dl.actualIs') }}<b>{{ actualLabel }}</b><br />
                {{ $t('dl.reselectAsk') }}
              </div>
              <div class="fail-actions">
                <button class="neon-btn neon-btn--secondary" @click="failInfo = null">{{ $t('dl.reselect') }}</button>
                <button class="neon-btn neon-btn--primary" @click="downloadAnyway" :disabled="checking">
                  {{ $t('dl.downloadAvailable') }}
                </button>
              </div>
            </template>
            <template v-else>
              <div class="fail-title">{{ $t('dl.failTitle') }}</div>
              <div class="fail-desc">{{ $t('dl.failDesc') }}</div>
              <div class="fail-actions">
                <button class="neon-btn neon-btn--secondary" @click="close">{{ $t('common.cancel') }}</button>
                <button class="neon-btn neon-btn--primary" @click="failInfo = null">{{ $t('dl.reselect') }}</button>
              </div>
            </template>
          </div>
          </div>
        </div>
      </div>
    </transition>
  </teleport>

  <!-- 直链下载进度：fetch 流式读取时浏览器下载栏不显示进度，自己画一个，弹窗关闭后仍常驻右下角 -->
  <teleport to="body">
    <div class="dl-progress-stack" v-if="activeDownloads.length">
      <div v-for="d in activeDownloads" :key="d.key" class="dl-progress-item">
        <div class="dl-progress-name" :title="d.filename">
          <i class="fa" :class="d.done ? 'fa-check-circle' : 'fa-download'"></i>
          <span>{{ d.filename }}</span>
        </div>
        <div class="dl-progress-bar">
          <div
            class="dl-progress-fill"
            :class="{ indeterminate: d.percent == null && !d.done }"
            :style="{ width: (d.done ? 100 : (d.percent == null ? 100 : d.percent)) + '%' }"
          ></div>
        </div>
        <div class="dl-progress-meta">{{ d.metaText }}</div>
      </div>
    </div>
  </teleport>
</template>

<script>
import { baseUrl, apiClient } from '../api/http'
import { ElMessage } from 'element-plus/es/components/message'
import { t } from '../i18n'

// 各音质挡位的完整名称（词典 key：dl.label.<level>）
const LEVEL_LABELS = {
  standard: true,
  higher: true,
  exhigh: true,
  lossless: true,
  hires: true
}
const levelLabel = level => t('dl.label.' + level)

// 音质从高到低，用于找最高可下挡位
const LEVEL_ORDER = ['hires', 'lossless', 'exhigh', 'higher', 'standard']
const FORMAT_LEVELS = {
  mp3: ['standard', 'higher', 'exhigh'],
  flac: ['lossless', 'hires']
}

const formatBytes = (n) => {
  if (typeof n !== 'number' || !isFinite(n)) return ''
  if (n >= 1048576) return (n / 1048576).toFixed(1) + ' MB'
  if (n >= 1024) return Math.round(n / 1024) + ' KB'
  return n + ' B'
}

let downloadKeySeq = 0

export default {
  name: 'DownloadQualityPopup',
  props: {
    show: {
      type: Boolean,
      default: false
    },
    // { id, name, artist }
    song: {
      type: Object,
      default: null
    }
  },
  data() {
    return {
      formats: [
        { key: 'mp3', label: 'dl.format.mp3' },
        { key: 'flac', label: 'dl.flacLossless' }
      ],
      levelsByFormat: {
        mp3: [
          { level: 'standard', name: 'dl.level.standard', desc: 'dl.desc.standard' },
          { level: 'higher', name: 'dl.level.higher', desc: 'dl.desc.higher' },
          { level: 'exhigh', name: 'dl.level.exhigh', desc: 'dl.desc.exhigh' }
        ],
        flac: [
          { level: 'lossless', name: 'dl.level.lossless', desc: 'dl.desc.lossless' },
          { level: 'hires', name: 'dl.level.hires', desc: 'dl.desc.hires' }
        ]
      },
      selectedFormat: 'mp3',
      selectedLevel: 'exhigh',
      checking: false,
      failInfo: null,
      // 各音质挡位是否实际可下载(用 hires 挡位向后端探测一次得出)；null 表示未知，不做限制
      qualityMap: null,
      maxLevel: null,
      // 进行中的直链下载，驱动右下角进度条
      activeDownloads: []
    }
  },
  computed: {
    currentLevels() {
      return this.levelsByFormat[this.selectedFormat] || []
    },
    maxLevelLabel() {
      return this.maxLevel ? levelLabel(this.maxLevel) : null
    },
    requestedLabel() {
      return LEVEL_LABELS[this.selectedLevel] ? levelLabel(this.selectedLevel) : this.selectedLevel
    },
    actualLabel() {
      const actual = this.failInfo && this.failInfo.actual
      if (!actual) return this.$t('dl.unknown')
      // 后端会尽量返回实际的音质等级，优先用它
      if (actual.level && LEVEL_LABELS[actual.level]) return levelLabel(actual.level)
      if (!actual.format) return this.$t('dl.unknown')
      if (actual.format === 'flac') return this.$t('dl.flacLossless')
      const kbps = actual.br ? Math.round(actual.br / 1000) : null
      return kbps ? `MP3 ${kbps}kbps` : 'MP3'
    }
  },
  watch: {
    show(val) {
      // 每次打开重置到选择视图，保留上次选的挡位
      if (val) {
        this.failInfo = null
        this.checking = false
        this.fetchQuality()
      }
    }
  },
  methods: {
    isLevelAvailable(level) {
      // 详情还没拿到(或拿失败)时不做限制，保持原有流程
      if (!this.qualityMap) return true
      return !!this.qualityMap[level]
    },
    isFormatAvailable(key) {
      if (!this.qualityMap) return true
      return (FORMAT_LEVELS[key] || []).some(l => this.qualityMap[l])
    },
    async fetchQuality() {
      this.qualityMap = null
      this.maxLevel = null
      if (!this.song || !this.song.id) return
      const songId = this.song.id
      try {
        // 用最高挡位(hires)向后端探测一次，actual 即服务器实际能解析到的最高音质。
        // 不能用 song/detail 的 sq/hr 字段：那只说明资源存在，账号无权限时实际拿不到，
        // 会出现"显示有 FLAC 但下载时说最高 320k"的不一致。
        // 后端按 歌曲+挡位 缓存解析结果，用户之后按最高挡位下载时会直接命中。
        const res = await apiClient.get(`api/music/download/check?id=${songId}&level=hires`)
        const data = res.data && res.data.data
        // 弹窗可能已经关掉或换了歌，丢弃过期结果
        if (!this.song || this.song.id !== songId) return
        if (!(res.data.code === 200 && data && data.available)) return
        const max = this.resolveActualLevel(data.actual)
        if (!max) return
        // maxRank 之后(音质更低)的挡位都可下载，之前(音质更高)的都拿不到
        const maxRank = LEVEL_ORDER.indexOf(max)
        const map = {}
        LEVEL_ORDER.forEach((l, i) => { map[l] = i >= maxRank })
        this.qualityMap = map
        this.maxLevel = max
        this.ensureSelectable()
      } catch (e) {
        // 探测失败就不展示最高音质，也不限制选择
        console.warn('获取歌曲音质信息失败:', e)
      }
    },
    // 把后端返回的实际资源信息归一成挡位：优先用 level 字段，缺失时按格式/码率推断
    resolveActualLevel(actual) {
      if (!actual) return null
      if (actual.level && LEVEL_LABELS[actual.level]) return actual.level
      if (actual.format === 'flac') return 'lossless'
      if (actual.format === 'mp3') {
        if (!actual.br || actual.br >= 300000) return 'exhigh'
        if (actual.br >= 180000) return 'higher'
        return 'standard'
      }
      return null
    },
    // 当前选中的格式/挡位没有资源时，自动落到可用的最高挡位
    ensureSelectable() {
      if (!this.qualityMap) return
      if (!this.isFormatAvailable(this.selectedFormat)) {
        const other = this.selectedFormat === 'mp3' ? 'flac' : 'mp3'
        if (this.isFormatAvailable(other)) this.selectedFormat = other
      }
      if (!this.isLevelAvailable(this.selectedLevel)) {
        const best = LEVEL_ORDER.find(
          l => (FORMAT_LEVELS[this.selectedFormat] || []).includes(l) && this.qualityMap[l]
        )
        if (best) this.selectedLevel = best
      }
    },
    selectLevel(opt) {
      if (!this.isLevelAvailable(opt.level)) return
      this.selectedLevel = opt.level
    },
    switchFormat(key) {
      if (this.selectedFormat === key || !this.isFormatAvailable(key)) return
      this.selectedFormat = key
      this.selectedLevel = key === 'flac' ? 'lossless' : 'exhigh'
      this.ensureSelectable()
    },
    async confirmDownload() {
      if (!this.song || this.checking) return
      this.checking = true
      try {
        const res = await apiClient.get(
          `api/music/download/check?id=${this.song.id}&level=${this.selectedLevel}`
        )
        const data = res.data && res.data.data
        if (res.data.code === 200 && data && data.available) {
          if (data.matched) {
            this.triggerDownload()
            ElMessage.success(this.$t('dl.started'))
            this.close()
          } else {
            // 有资源但音质不满足所选挡位，询问是否重选
            this.failInfo = { type: 'mismatch', actual: data.actual }
          }
        } else {
          this.failInfo = { type: 'unavailable' }
        }
      } catch (err) {
        console.error('Download check error:', err)
        this.failInfo = { type: 'unavailable' }
      } finally {
        this.checking = false
      }
    },
    downloadAnyway() {
      this.triggerDownload()
      ElMessage.success(this.$t('dl.started'))
      this.close()
    },
    async triggerDownload() {
      const filename = this.song.artist
        ? `${this.song.name} - ${this.song.artist}`
        : `${this.song.name}`
      const query = `id=${this.song.id}&level=${this.selectedLevel}`

      // 优先直连网易 CDN 下载：音频不经过服务器中转。
      // 服务器部署在海外时回国带宽极小(几 KB/s)，而网易 CDN 对国内用户是本地网络，
      // 且返回 access-control-allow-origin: *，可以直接 fetch 成 blob 保存。
      try {
        const res = await apiClient.get(`api/music/download/url?${query}`)
        const data = res.data && res.data.data
        if (res.data.code === 200 && data && data.url) {
          const ext = data.format === 'flac' ? 'flac' : 'mp3'
          await this.saveFromUrl(data.url, `${filename}.${ext}`)
          return
        }
      } catch (err) {
        console.warn('直链下载失败，回退服务器代理下载:', err)
      }

      // 回退：服务器代理下载，用隐藏 iframe 触发，避免页面跳转
      const downloadUrl = `${baseUrl}api/music/download?${query}&name=${encodeURIComponent(filename)}`
      const iframe = document.createElement('iframe')
      iframe.style.display = 'none'
      iframe.src = downloadUrl
      document.body.appendChild(iframe)
      setTimeout(() => {
        document.body.removeChild(iframe)
      }, 8000)
    },
    // 流式拉取并显示进度：网易 CDN 带 access-control-expose-headers: *，content-length 可读
    async saveFromUrl(url, filename) {
      const entry = {
        key: ++downloadKeySeq,
        filename,
        percent: null,
        metaText: this.$t('dl.connecting'),
        done: false
      }
      this.activeDownloads.push(entry)
      const removeEntry = (delay = 0) => {
        setTimeout(() => {
          const i = this.activeDownloads.indexOf(entry)
          if (i !== -1) this.activeDownloads.splice(i, 1)
        }, delay)
      }

      try {
        const resp = await fetch(url)
        if (!resp.ok) throw new Error(`fetch failed: ${resp.status}`)

        const total = Number(resp.headers.get('content-length')) || 0
        const reader = resp.body.getReader()
        const chunks = []
        let received = 0
        for (;;) {
          const { done, value } = await reader.read()
          if (done) break
          chunks.push(value)
          received += value.length
          if (total) {
            entry.percent = Math.min(100, Math.round((received / total) * 100))
            entry.metaText = `${formatBytes(received)} / ${formatBytes(total)}`
          } else {
            entry.metaText = formatBytes(received)
          }
        }

        const blob = new Blob(chunks, {
          type: filename.endsWith('.flac') ? 'audio/flac' : 'audio/mpeg'
        })
        const objectUrl = URL.createObjectURL(blob)
        const a = document.createElement('a')
        a.href = objectUrl
        a.download = filename
        document.body.appendChild(a)
        a.click()
        a.remove()
        setTimeout(() => URL.revokeObjectURL(objectUrl), 10000)

        entry.done = true
        entry.percent = 100
        entry.metaText = this.$t('dl.done', { size: formatBytes(received) })
        removeEntry(3000)
      } catch (err) {
        // 失败就撤掉进度条，由调用方回退到服务器代理下载
        removeEntry()
        throw err
      }
    },
    close() {
      this.failInfo = null
      this.checking = false
      this.$emit('close')
    }
  }
}
</script>

<style lang="scss" scoped>
/* L3 浮层。没有强调色：选中靠更实的 L2，主按钮和进度条用墨色。
   颜色全部来自 styles/liquid-glass.scss 的玻璃变量，暗色由 body.dark-mode-active 上的变量切换 */
.dl-overlay {
  position: fixed;
  top: 0;
  left: 0;
  right: 0;
  bottom: 0;
  background: rgba(0, 0, 0, 0.4);
  z-index: 200;
  display: flex;
  align-items: center;
  justify-content: center;
}

.dl-popup {
  position: relative;
  isolation: isolate;
  width: 360px;
  border-radius: 20px;
  overflow: hidden;
  box-shadow: var(--glass-l3-shadow);
  color: var(--ink-1);
}

.dl-glass-effect {
  position: absolute;
  z-index: 0;
  inset: 0;
  pointer-events: none;
  backdrop-filter: blur(24px);
  -webkit-backdrop-filter: blur(24px);
  backdrop-filter: url(#glass-distortion) blur(24px);
  -webkit-backdrop-filter: url(#glass-distortion) blur(24px);
}

.dl-glass-tint {
  position: absolute;
  z-index: 1;
  inset: 0;
  pointer-events: none;
  background-color: var(--glass-l3);
  transition: background-color 0.5s var(--ease);
}

.dl-glass-shine {
  position: absolute;
  z-index: 2;
  inset: 0;
  pointer-events: none;
  overflow: hidden;
  border-radius: inherit;
  box-shadow: inset 0 1px 0 var(--glass-l3-shine), inset 0 0 0 1px var(--hair);
}

.dl-glass-content {
  position: relative;
  z-index: 3;
  display: flex;
  flex-direction: column;
}

.popup-header {
  display: flex;
  align-items: center;
  height: 56px;
  padding: 0 12px 0 20px;

  .popup-title {
    font-size: 15px;
    font-weight: 500;
  }

  .popup-close {
    margin-left: auto;
    width: 32px;
    height: 32px;
    display: flex;
    align-items: center;
    justify-content: center;
    cursor: pointer;
    border-radius: 8px;
    color: var(--ink-2);
    transition: background-color 150ms var(--ease), color 150ms var(--ease);

    &:hover {
      background: var(--glass-l2-hover);
      color: var(--ink-1);
    }
  }
}

.song-brief {
  padding: 0 20px;
  font-size: 14px;
  line-height: 20px;
  color: var(--ink-1);

  span {
    display: block;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
}

.max-quality-tip {
  padding: 2px 20px 0;
  font-size: 12px;
  line-height: 16px;
  color: var(--ink-3);
}

.select-section {
  padding: 4px 16px 16px;
}

.section-label {
  font-size: 12px;
  line-height: 16px;
  color: var(--ink-3);
  margin: 12px 4px 8px;
}

/* 格式：分段切换 */
.format-tabs {
  display: flex;
  padding: 2px;
  border-radius: 10px;
  background: var(--glass-l2);
  box-shadow: inset 0 1px 0 var(--glass-l2-hi);
}

.format-tab {
  flex: 1;
  height: 28px;
  display: flex;
  align-items: center;
  justify-content: center;
  border-radius: 8px;
  font-size: 13px;
  color: var(--ink-2);
  cursor: pointer;
  transition: background-color 150ms var(--ease), color 150ms var(--ease);

  &:hover:not(.active):not(.unavailable) {
    color: var(--ink-1);
  }

  &.active {
    background: var(--glass-l2-strong);
    color: var(--ink-1);
    box-shadow: inset 0 1px 0 var(--glass-l2-hi), 0 1px 2px rgba(0, 0, 0, 0.06);
  }

  &.unavailable {
    opacity: 0.4;
    cursor: not-allowed;
  }
}

/* 音质：选中行是更实的 L2 + 墨色圆点 */
.level-list {
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.level-item {
  display: flex;
  align-items: center;
  gap: 12px;
  min-height: 48px;
  padding: 6px 12px;
  border-radius: 10px;
  cursor: pointer;
  transition: background-color 150ms var(--ease);

  &:hover:not(.unavailable) {
    background: var(--glass-l2-hover);
  }

  &.selected,
  &.selected:hover {
    background: var(--glass-l2-strong);
    box-shadow: inset 0 1px 0 var(--glass-l2-hi), 0 1px 2px rgba(0, 0, 0, 0.06);
  }

  &.unavailable {
    opacity: 0.4;
    cursor: not-allowed;
  }
}

.max-badge {
  margin-left: 6px;
  font-size: 12px;
  font-weight: 400;
  color: var(--ink-3);
}

.level-radio {
  width: 16px;
  height: 16px;
  border-radius: 50%;
  box-shadow: inset 0 0 0 1.5px var(--ink-3);
  display: flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;

  span {
    width: 8px;
    height: 8px;
    border-radius: 50%;
    background: var(--ink-1);
  }
}

.level-item.selected .level-radio {
  box-shadow: inset 0 0 0 1.5px var(--ink-1);
}

.level-info {
  min-width: 0;
}

.level-name {
  font-size: 14px;
  line-height: 20px;
}

.level-desc {
  font-size: 12px;
  line-height: 16px;
  color: var(--ink-3);
}

.download-btn {
  width: 100%;
  height: 44px;
  margin-top: 16px;
  border-radius: 10px;
  font-size: 14px;
  gap: 8px;
}

.fail-section {
  padding: 8px 20px 20px;
  text-align: center;
}

.fail-icon {
  font-size: 32px;
  color: var(--ink-3);
  margin-bottom: 8px;
}

.fail-title {
  font-size: 15px;
  font-weight: 500;
  margin-bottom: 8px;
}

.fail-desc {
  font-size: 13px;
  color: var(--ink-2);
  line-height: 1.7;
  margin-bottom: 16px;

  b {
    font-weight: 500;
    color: var(--ink-1);
  }
}

.fail-actions {
  display: flex;
  gap: 8px;

  .neon-btn {
    flex: 1;
    height: 40px;
    font-size: 14px;
  }
}

.fade-enter-active,
.fade-leave-active {
  transition: opacity 0.2s var(--ease);
}

.fade-enter-from,
.fade-leave-to {
  opacity: 0;
}

@media screen and (max-width: 520px) {
  .dl-overlay {
    box-sizing: border-box;
    padding: max(12px, env(safe-area-inset-top)) 12px max(12px, env(safe-area-inset-bottom));
  }

  .dl-popup {
    width: calc(100% - 24px);
    max-width: 360px;
    max-height: calc(100dvh - 24px - env(safe-area-inset-top) - env(safe-area-inset-bottom));
  }

  .dl-glass-content {
    max-height: calc(100dvh - 24px - env(safe-area-inset-top) - env(safe-area-inset-bottom));
    overflow-y: auto;
    -webkit-overflow-scrolling: touch;
  }

  .popup-header {
    padding: 0 8px 0 16px;
  }

  .song-brief,
  .max-quality-tip {
    padding-left: 16px;
    padding-right: 16px;
  }

  .select-section {
    padding: 4px 12px 16px;
  }
}
</style>

<!-- 下载进度卡 teleport 到 body，不能用 scoped；L3 浮层 -->
<style lang="scss">
.dl-progress-stack {
  position: fixed;
  right: 16px;
  bottom: 16px;
  z-index: 300;
  display: flex;
  flex-direction: column;
  gap: 8px;
  width: 280px;
  max-width: calc(100vw - 32px);
}

.dl-progress-item {
  padding: 12px;
  border-radius: 12px;
  background: var(--glass-l3);
  backdrop-filter: blur(24px) saturate(1.1);
  -webkit-backdrop-filter: blur(24px) saturate(1.1);
  box-shadow: var(--glass-l3-shadow), inset 0 1px 0 var(--glass-l3-shine), inset 0 0 0 1px var(--hair);
  font-size: 12px;
  color: var(--ink-1);
}

.dl-progress-name {
  display: flex;
  align-items: center;
  gap: 6px;
  margin-bottom: 8px;
  font-size: 13px;

  i {
    color: var(--ink-3);
    flex-shrink: 0;
  }

  span {
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
}

.dl-progress-bar {
  height: 4px;
  border-radius: 2px;
  background: var(--hair);
  overflow: hidden;
}

.dl-progress-fill {
  height: 100%;
  border-radius: 2px;
  background: var(--ink-1);
  transition: width 0.25s var(--ease);

  // 拿不到 content-length 时的不确定态：滚动光带
  &.indeterminate {
    background: linear-gradient(90deg, var(--hair), var(--ink-2), var(--hair));
    background-size: 200% 100%;
    animation: dl-indeterminate 1.2s linear infinite;
  }
}

@keyframes dl-indeterminate {
  from { background-position: 200% 0; }
  to { background-position: -200% 0; }
}

.dl-progress-meta {
  margin-top: 6px;
  color: var(--ink-3);
  font-variant-numeric: tabular-nums;
}
</style>
