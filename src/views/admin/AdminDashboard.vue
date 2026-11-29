<template>
  <div class="dashboard">
    <div class="adm-page-head">
      <h1 class="adm-page-title">概览</h1>
      <span class="adm-mono adm-muted">{{ rangeLabel }}</span>
    </div>

    <!-- 四个数字：标签 / 数字 / 对比 -->
    <section class="adm-card stats" aria-label="总数">
      <div v-for="stat in stats4" :key="stat.label" class="stat">
        <span class="stat-label">{{ stat.label }}</span>
        <span class="stat-num">{{ stat.value }}</span>
        <span class="stat-sub">
          {{ stat.subPrefix }}<b v-if="stat.subStrong">{{ stat.subStrong }}</b>{{ stat.subSuffix }}
        </span>
      </div>
    </section>

    <!-- 每日新增：两张共享横轴的小图，30 天连续 -->
    <section class="adm-card panel" aria-labelledby="trend-title">
      <div class="panel-head">
        <h2 id="trend-title">每日新增</h2>
        <span>悬停查看当天数字</span>
      </div>
      <div class="trend" @mouseleave="hover = null">
        <div class="trend-grid">
          <template v-for="series in trendSeries" :key="series.key">
            <span class="trend-name">{{ series.label }}</span>
            <svg
              class="trend-svg"
              :viewBox="`0 0 ${chart.w} ${chart.h}`"
              preserveAspectRatio="none"
              role="img"
              :aria-label="`近 30 天每日新增${series.label}，共 ${series.total}`"
            >
              <line :x1="0" :x2="chart.w" :y1="chart.h - 0.5" :y2="chart.h - 0.5" class="grid-base" />
              <line :x1="0" :x2="chart.w" y1="0.5" y2="0.5" class="grid-top" />
              <path v-for="bar in series.bars" :key="bar.i" v-show="bar.v > 0" :d="bar.d" class="bar" />
              <rect
                v-for="bar in series.bars"
                :key="'hit' + bar.i"
                class="hit"
                :x="bar.x - chart.gap / 2"
                y="0"
                :width="chart.bw + chart.gap"
                :height="chart.h"
                @mouseenter="onHover($event, series, bar)"
              />
            </svg>
            <span class="trend-total">+{{ series.total }}<small>30 天</small></span>
          </template>
          <div class="trend-axis adm-mono">
            <span v-for="tick in axisTicks" :key="tick">{{ tick }}</span>
          </div>
        </div>
        <div v-if="hover" class="trend-tip" :style="{ left: hover.left + 'px', top: hover.top + 'px' }">
          <span class="adm-mono">{{ hover.date }}</span>{{ hover.label }} +{{ hover.value }}
        </div>
      </div>
      <details class="trend-table">
        <summary>查看数据表</summary>
        <table class="adm-mono">
          <thead><tr><th>日期</th><th>用户</th><th>歌单</th></tr></thead>
          <tbody>
            <tr v-for="(d, i) in days" :key="d.key">
              <td>{{ d.short }}</td>
              <td>{{ trendSeries[0].bars[i].v }}</td>
              <td>{{ trendSeries[1].bars[i].v }}</td>
            </tr>
          </tbody>
        </table>
      </details>
    </section>

    <div class="lower">
      <!-- 被收藏最多的歌曲：封面是这一页唯一的颜色 -->
      <section class="adm-card panel" aria-labelledby="songs-title">
        <div class="panel-head">
          <h2 id="songs-title">被收藏最多的歌曲</h2>
          <span>按出现在多少个歌单里</span>
        </div>
        <ol v-if="topSongs.length" class="song-list">
          <li v-for="(s, i) in topSongs" :key="s.song_id">
            <span class="rank adm-mono">{{ i + 1 }}</span>
            <img v-if="s.coverUrl" :src="s.coverUrl" class="cover" alt="" loading="lazy" referrerpolicy="no-referrer" />
            <span v-else class="cover cover-empty"></span>
            <span class="song-text">
              <span class="song-name">{{ s.song_name || s.song_id }}<span v-if="s.artist" class="adm-muted"> · {{ s.artist }}</span></span>
              <span class="meter"><i :style="{ width: s.pct + '%' }"></i></span>
            </span>
            <span class="count">{{ s.count }}<small>个歌单</small></span>
          </li>
        </ol>
        <p v-else class="empty">还没有人收藏歌曲</p>
      </section>

      <div class="side-col">
        <section class="adm-card panel" aria-labelledby="artists-title">
          <div class="panel-head">
            <h2 id="artists-title">常听歌手</h2>
            <span>收藏歌曲数</span>
          </div>
          <ol v-if="topArtists.length" class="artist-list">
            <li v-for="a in topArtists" :key="a.artist">
              <span class="artist-name">{{ a.artist }}</span>
              <span class="artist-count">{{ a.count }}</span>
              <span class="meter"><i :style="{ width: a.pct + '%' }"></i></span>
            </li>
          </ol>
          <p v-else class="empty">暂无数据</p>
        </section>

        <section class="adm-card panel" aria-labelledby="new-title">
          <div class="panel-head">
            <h2 id="new-title">最新注册</h2>
          </div>
          <ul v-if="stats.recent_users.length" class="new-list">
            <li v-for="u in stats.recent_users" :key="u.id">
              <span class="avatar" aria-hidden="true">{{ u.username.charAt(0).toUpperCase() }}</span>
              <span class="new-name">{{ u.username }}<span v-if="u.is_admin" class="adm-muted"> · 管理员</span></span>
              <span class="adm-mono adm-muted">{{ shortDate(u.created_at) }}</span>
            </li>
          </ul>
          <p v-else class="empty">暂无用户</p>
        </section>
      </div>
    </div>
  </div>
</template>

<script>
import dayjs from 'dayjs'
import { getAdminStats } from '../../api/adminApi'
import { safeNeteaseThumb } from '../../utils/imgThumb'

const DAYS = 30
const CHART = { w: 600, h: 72, gap: 2 }
CHART.bw = (CHART.w - CHART.gap * (DAYS - 1)) / DAYS

const toInt = v => parseInt(v, 10) || 0
const fmt = n => toInt(n).toLocaleString('en-US')

export default {
  name: 'AdminDashboard',
  data() {
    return {
      chart: CHART,
      hover: null,
      stats: {
        counts: { user_count: 0, playlist_count: 0, song_count: 0, admin_count: 0 },
        user_trend: [],
        playlist_trend: [],
        top_songs: [],
        top_artists: [],
        recent_users: []
      }
    }
  },
  computed: {
    // 以今天为终点的连续 30 天：没有新增的日子也要占位，横轴才是真实的时间
    days() {
      const today = dayjs().startOf('day')
      return Array.from({ length: DAYS }, (_, i) => {
        const d = today.subtract(DAYS - 1 - i, 'day')
        return { key: d.format('YYYY-MM-DD'), short: d.format('MM/DD'), label: d.format('M月D日') }
      })
    },
    rangeLabel() {
      return `${this.days[0].short} – ${this.days[DAYS - 1].short}`
    },
    axisTicks() {
      return [0, 7, 14, 21, DAYS - 1].map(i => this.days[i].short)
    },
    trendSeries() {
      const build = (key, label, rows) => {
        const byDay = {}
        for (const row of rows) {
          const k = dayjs(row.date).format('YYYY-MM-DD')
          byDay[k] = (byDay[k] || 0) + toInt(row.count)
        }
        const values = this.days.map(d => byDay[d.key] || 0)
        return { key, label, values, total: values.reduce((a, b) => a + b, 0) }
      }
      const series = [
        build('users', '用户', this.stats.user_trend),
        build('playlists', '歌单', this.stats.playlist_trend)
      ]
      // 两张小图用同一个纵轴刻度，高度可以直接比较
      const max = Math.max(1, ...series.flatMap(s => s.values))
      const { w, h, gap, bw } = CHART
      return series.map(s => ({
        ...s,
        bars: s.values.map((v, i) => {
          const x = i * (bw + gap)
          const bh = v / max * (h - 4)
          const y = h - bh
          const r = Math.min(4, bw / 2, bh)
          const d = v > 0
            ? `M${x},${h}V${y + r}Q${x},${y} ${x + r},${y}H${x + bw - r}Q${x + bw},${y} ${x + bw},${y + r}V${h}Z`
            : ''
          return { i, x, v, d, w }
        })
      }))
    },
    stats4() {
      const c = this.stats.counts
      const users = toInt(c.user_count)
      const playlists = toInt(c.playlist_count)
      const songs = toInt(c.song_count)
      const [userSeries, listSeries] = this.trendSeries
      return [
        { label: '用户', value: fmt(users), subPrefix: '近 30 天 ', subStrong: `+${userSeries.total}`, subSuffix: '' },
        { label: '歌单', value: fmt(playlists), subPrefix: '近 30 天 ', subStrong: `+${listSeries.total}`, subSuffix: '' },
        { label: '收藏的歌曲', value: fmt(songs), subPrefix: playlists ? `平均每个歌单 ${Math.round(songs / playlists)} 首` : '还没有歌单', subStrong: '', subSuffix: '' },
        { label: '管理员', value: fmt(c.admin_count), subPrefix: `共 ${fmt(users)} 位用户`, subStrong: '', subSuffix: '' }
      ]
    },
    topSongs() {
      const list = this.stats.top_songs
      const max = Math.max(1, ...list.map(s => toInt(s.count)))
      return list.map(s => ({
        ...s,
        count: toInt(s.count),
        pct: toInt(s.count) / max * 100,
        coverUrl: safeNeteaseThumb(s.cover, 80)
      }))
    },
    topArtists() {
      const list = this.stats.top_artists
      const max = Math.max(1, ...list.map(a => toInt(a.count)))
      return list.map(a => ({ ...a, count: toInt(a.count), pct: toInt(a.count) / max * 100 }))
    }
  },
  async created() {
    try {
      const res = await getAdminStats()
      if (res.data.code === 200) {
        this.stats = res.data.data
      }
    } catch (err) {
      this.$toast.add({ severity: 'error', summary: '加载失败', detail: err.response?.data?.msg || '无法获取统计数据', life: 4000 })
    }
  },
  methods: {
    shortDate(d) {
      return dayjs(d).format('MM/DD')
    },
    onHover(event, series, bar) {
      const wrap = event.currentTarget.closest('.trend').getBoundingClientRect()
      const rect = event.currentTarget.getBoundingClientRect()
      this.hover = {
        label: series.label,
        value: bar.v,
        date: this.days[bar.i].label,
        left: rect.left + rect.width / 2 - wrap.left,
        top: rect.top - wrap.top - 6
      }
    }
  }
}
</script>

<style lang="scss" scoped>
.dashboard {
  display: flex;
  flex-direction: column;
  gap: 20px;
  max-width: 1440px;
}

/* ---------- 四个数字 ---------- */
.stats {
  display: grid;
  grid-template-columns: repeat(4, 1fr);
}

.stat {
  padding: 18px 20px;
  display: flex;
  flex-direction: column;
  gap: 4px;
  min-width: 0;

  & + .stat {
    box-shadow: inset 1px 0 0 var(--adm-hair);
  }
}

.stat-label {
  font-size: 13px;
  color: var(--adm-ink-2);
}

.stat-num {
  font-size: 30px;
  line-height: 36px;
  font-weight: 500;
  letter-spacing: -0.02em;
}

.stat-sub {
  font-size: 12px;
  color: var(--adm-ink-3);

  b {
    font-weight: 500;
    color: var(--adm-ink-1);
  }
}

/* ---------- 面板 ---------- */
.panel {
  padding: 20px;
  min-width: 0;
}

.panel-head {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 12px;
  margin-bottom: 16px;

  h2 {
    margin: 0;
    font-size: 15px;
    font-weight: 500;
  }

  span {
    font-size: 12px;
    color: var(--adm-ink-3);
  }
}

.empty {
  margin: 0;
  padding: 8px 0;
  font-size: 13px;
  color: var(--adm-ink-3);
}

/* ---------- 每日新增 ---------- */
.trend {
  position: relative;
}

.trend-grid {
  display: grid;
  grid-template-columns: 56px 1fr 56px;
  align-items: end;
  column-gap: 16px;
  row-gap: 14px;
}

.trend-name,
.trend-total {
  font-size: 13px;
  padding-bottom: 2px;
}

.trend-name {
  color: var(--adm-ink-2);
}

.trend-total {
  text-align: right;

  small {
    display: block;
    font-size: 12px;
    color: var(--adm-ink-3);
  }
}

.trend-svg {
  display: block;
  width: 100%;
  height: 72px;
  overflow: visible;
}

.grid-base {
  stroke: var(--adm-hair);
  stroke-width: 1;
  vector-effect: non-scaling-stroke;
}

.grid-top {
  stroke: var(--adm-hair);
  stroke-width: 1;
  stroke-dasharray: 2 4;
  vector-effect: non-scaling-stroke;
}

.bar {
  fill: var(--adm-bar);
}

.hit {
  fill: transparent;
  cursor: default;
}

.trend-axis {
  grid-column: 2;
  display: flex;
  justify-content: space-between;
  font-size: 11px;
  color: var(--adm-ink-3);
  margin-top: -6px;
}

.trend-tip {
  position: absolute;
  transform: translate(-50%, -100%);
  pointer-events: none;
  white-space: nowrap;
  padding: 6px 10px;
  border-radius: 8px;
  font-size: 12px;
  background: var(--adm-card);
  color: var(--adm-ink-1);
  box-shadow: 0 0 0 1px var(--adm-hair), 0 8px 24px rgba(0, 0, 0, 0.12);

  span {
    color: var(--adm-ink-3);
    margin-right: 6px;
  }
}

.trend-table {
  margin-top: 12px;
  font-size: 12px;
  color: var(--adm-ink-3);

  summary {
    cursor: pointer;
  }

  table {
    margin-top: 8px;
    border-collapse: collapse;
  }

  th,
  td {
    padding: 2px 12px 2px 0;
    text-align: left;
    font-weight: 400;
  }
}

/* ---------- 下半部分 ---------- */
.lower {
  display: grid;
  grid-template-columns: minmax(0, 1.6fr) minmax(0, 1fr);
  gap: 20px;
  align-items: start;
}

.side-col {
  display: flex;
  flex-direction: column;
  gap: 20px;
  min-width: 0;
}

ol,
ul {
  list-style: none;
  margin: 0;
  padding: 0;
}

.meter {
  display: block;
  height: 2px;
  border-radius: 1px;
  background: var(--adm-track);
  overflow: hidden;

  i {
    display: block;
    height: 100%;
    border-radius: 1px;
    background: var(--adm-ink-2);
  }
}

.song-list li {
  display: grid;
  grid-template-columns: 20px 40px minmax(0, 1fr) auto;
  align-items: center;
  column-gap: 12px;
  padding: 8px 0;
}

.rank {
  text-align: right;
  color: var(--adm-ink-3);
}

.cover {
  width: 40px;
  height: 40px;
  border-radius: 6px;
  object-fit: cover;
}

.cover-empty {
  background: var(--adm-raised);
  box-shadow: inset 0 0 0 1px var(--adm-hair);
}

.song-text {
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.song-name {
  font-size: 14px;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.count {
  font-size: 13px;
  text-align: right;

  small {
    margin-left: 2px;
    font-size: 12px;
    color: var(--adm-ink-3);
  }
}

.artist-list li {
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto;
  column-gap: 12px;
  row-gap: 4px;
  padding: 7px 0;
  font-size: 14px;

  .meter {
    grid-column: 1 / -1;
  }
}

.artist-name {
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.new-list li {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 7px 0;
  font-size: 14px;
}

.avatar {
  width: 28px;
  height: 28px;
  border-radius: 50%;
  flex-shrink: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 12px;
  font-weight: 500;
  color: var(--adm-ink-2);
  background: var(--adm-raised);
  box-shadow: inset 0 0 0 1px var(--adm-hair);
}

.new-name {
  flex: 1;
  min-width: 0;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

@media (max-width: 1100px) {
  .lower {
    grid-template-columns: minmax(0, 1fr);
  }
}

@media (max-width: 768px) {
  .stats {
    grid-template-columns: repeat(2, 1fr);
  }

  .stat:nth-child(3) {
    box-shadow: inset 0 1px 0 var(--adm-hair);
  }

  .stat:nth-child(4) {
    box-shadow: inset 1px 0 0 var(--adm-hair), inset 0 1px 0 var(--adm-hair);
  }

  .trend-grid {
    grid-template-columns: 40px 1fr 44px;
    column-gap: 8px;
  }
}
</style>
