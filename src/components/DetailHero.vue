<template>
  <!-- 详情页头部（专辑 / 歌单 / 歌手）：模糊封面 + 暗色压层，文字固定用白色，深浅模式都清楚 -->
  <section class="hero" :class="{ 'hero--round': round }">
    <div class="hero-bg" v-bg-fade="cover"></div>
    <div class="hero-scrim"></div>
    <div class="hero-inner">
      <div class="hero-cover" :class="loading ? 'sk' : 'reveal'" v-bg-fade="loading ? '' : cover"></div>
      <div class="hero-info hero-info--skeleton" v-if="loading" aria-hidden="true">
        <span class="sk sk-line sk-title"></span>
        <span class="sk sk-line sk-owner" v-if="!round"></span>
      </div>
      <div class="hero-info reveal" v-else>
        <h2 class="hero-title">{{ title }}</h2>
        <div class="hero-owner" v-if="ownerName">
          <span class="hero-avatar" v-if="ownerAvatar" v-bg-fade="ownerAvatar"></span>
          <span class="hero-owner-name">{{ ownerName }}</span>
        </div>
        <p class="hero-desc" v-if="description">{{ description }}</p>
      </div>
    </div>
  </section>
</template>

<script>
export default {
  name: 'DetailHero',
  props: {
    cover: { type: String, default: '' },
    title: { type: String, default: '' },
    ownerName: { type: String, default: '' },
    ownerAvatar: { type: String, default: '' },
    description: { type: String, default: '' },
    // 歌手页：圆形头像
    round: { type: Boolean, default: false },
    // 数据还没到：封面和文字显示骨架，到了以后淡入
    loading: { type: Boolean, default: false }
  }
};
</script>

<style lang="scss" scoped>
.hero {
  position: relative;
  isolation: isolate;
  flex-shrink: 0;
  width: 100%;
  min-height: 260px;
  margin-bottom: 16px;
  border-radius: 24px;
  overflow: hidden;
  background: #2a2a2e;
  color: #fff;
  text-align: left;
}

.hero-bg {
  position: absolute;
  inset: -40px;
  z-index: -2;
  background-size: cover;
  background-position: center;
  filter: blur(40px) saturate(1.3);
}

/* 压暗 + 左侧更暗，保证白字在任何封面上都可读 */
.hero-scrim {
  position: absolute;
  inset: 0;
  z-index: -1;
  background:
    linear-gradient(90deg, rgba(0, 0, 0, 0.45) 0%, rgba(0, 0, 0, 0.2) 70%),
    rgba(0, 0, 0, 0.18);
}

.hero-inner {
  display: flex;
  align-items: center;
  gap: 32px;
  min-height: 260px;
  padding: 32px 40px;
}

.hero-cover {
  flex-shrink: 0;
  width: 180px;
  height: 180px;
  border-radius: 14px;
  background-color: rgba(255, 255, 255, 0.12);
  background-size: cover;
  background-position: center;
  box-shadow: 0 12px 32px rgba(0, 0, 0, 0.35), 0 0 0 0.5px rgba(255, 255, 255, 0.15);
}

.hero--round .hero-cover {
  border-radius: 50%;
}

.hero-info {
  display: flex;
  flex-direction: column;
  gap: 10px;
  min-width: 0;
  max-width: 560px;
}

.hero-title {
  margin: 0;
  font-size: 30px;
  font-weight: 700;
  line-height: 1.2;
  color: #fff;
  overflow-wrap: anywhere;
}

.hero-owner {
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: 14px;
  color: rgba(255, 255, 255, 0.82);
}

.hero-avatar {
  width: 24px;
  height: 24px;
  border-radius: 50%;
  background-size: cover;
  background-position: center;
  box-shadow: 0 0 0 0.5px rgba(255, 255, 255, 0.25);
}

.hero-desc {
  margin: 2px 0 0;
  max-height: calc(1.6em * 3);
  overflow: hidden auto;
  font-size: 13px;
  line-height: 1.6;
  color: rgba(255, 255, 255, 0.7);
  white-space: pre-line;

  &::-webkit-scrollbar {
    width: 3px;
  }

  &::-webkit-scrollbar-thumb {
    border-radius: 2px;
    background: rgba(255, 255, 255, 0.25);
  }
}

/* 手机：竖排居中、大封面 */
@media screen and (max-width: 520px) {
  .hero {
    min-height: 0;
    border-radius: 20px;
  }

  .hero-scrim {
    background: rgba(0, 0, 0, 0.32);
  }

  .hero-inner {
    flex-direction: column;
    gap: 18px;
    min-height: 0;
    padding: 28px 20px 24px;
    text-align: center;
  }

  .hero-cover {
    width: 200px;
    height: 200px;
  }

  .hero-info {
    align-items: center;
    max-width: 100%;
  }

  .hero-title {
    font-size: 24px;
  }
}

/* 头部骨架：压在暗色压层上，用浅色半透明块 */
.hero .sk {
  background: rgba(255, 255, 255, 0.16);
}

.hero-info--skeleton {
  display: flex;
  flex-direction: column;
  gap: 12px;
  flex: 1;
  min-width: 0;

  .sk-line {
    display: block;
  }

  .sk-title {
    width: 260px;
    max-width: 80%;
    height: 24px;
    border-radius: 8px;
  }

  .sk-owner {
    width: 120px;
    height: 14px;
  }
}
</style>
