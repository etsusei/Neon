# Online Music Player Platform - UI改善版（Vue.js）

本プロジェクトは、UI を改善したオンライン音楽再生プラットフォームです。Vue.js を用いて構築されており、音楽の検索・再生・プレイリスト機能などを実装しています。

なお、本アプリで使用している API は中国の「NetEase Cloud Music（网易云音乐）」のものであり、著作権の関係により日本からは楽曲の取得ができない場合があります。大変恐縮ですが、すべての機能を正常にご覧いただくことはできません。何卒ご了承ください。


## Project setup
```
npm ci
```

### Compiles and hot-reloads for development
```
npm run serve
```

### Compiles and minifies for production
```
npm run build
```

### Offline regression checks

```
npm run lint -- --no-fix
npm test
```

CI uses Node.js 22. Set `VUE_APP_API_BASE_URL` to point the development server at a local Neon backend. Deploy the updated backend before this client so that selected exports and playlist details are available. Server builds default to the root path. GitHub Pages uses `VUE_APP_PAGES=1` and `VUE_APP_PUBLIC_PATH` for hash routing under the repository path.

### Customize configuration
See [Configuration Reference](https://cli.vuejs.org/config/).
