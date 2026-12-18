# Pixelword

用 Three.js 和 WebGL 构建的 2D 像素世界。每格 48×48 像素，走过瓦片可以拾取 PX。

下载后直接打开 `index.html` 即可单机游玩。要让本机的多个浏览器共享地图，请安装 Node.js 22.13 或更高版本，在项目目录运行以下命令。

```sh
npm ci
npm start
```

打开 [本地游戏](http://127.0.0.1:4173/)。用 WASD、方向键或点按移动，滚轮缩放。按 E 切换编辑模式，选择图层和瓦片后按空格确认。只能修改脚下的一格，首次取得或接手整格花费 1 PX。

本地服务把地图保存在 `data/tiles.sqlite`。人物、位置和拾币记录保存在浏览器中。单机存档和共享地图相互独立。

修改源码后用 `npm run build` 生成单文件网页。安装 Chrome 后可运行 `npm test`。

[MIT](LICENSE) · [Three.js](https://threejs.org/) · [GitHub Octicons](assets/Octicons-LICENSE) · [Open-Meteo](https://open-meteo.com/)
