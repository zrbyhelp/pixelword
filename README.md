# Pixelword

用 Three.js 和 WebGL 构建的 2D 像素世界。每格 48×48 像素，走过瓦片可以拾取 PX。

下载后直接打开 `index.html` 即可单机游玩。要让本机的多个浏览器共享地图，请安装 Node.js 22.13 或更高版本，在项目目录运行以下命令。

```sh
npm ci
npm start
```

打开 [本地游戏](http://127.0.0.1:4173/)。用 WASD、方向键或点按移动，滚轮缩放。按 E 切换编辑模式，选择图层和素材分类。可在分类内展开浏览，按名称或尺寸搜索。

单格素材按空格铺在脚下，行走中也能铺设。多格素材可拖到地图上，点击影子或按空格，人物会走到落点再整体放置。放置前按 R 旋转，F 左右翻转，Esc 取消。

按实际占用的格子计价。每格首次取得或接手花费 1 PX，自己的格子可直接修改各层。

本地服务把地图保存在 `data/tiles.sqlite`。人物、位置和拾币记录保存在浏览器中。单机存档和共享地图相互独立。

修改源码后用 `npm run build` 生成单文件网页。安装 Chrome 后可运行 `npm test`。

[代码许可 MIT](LICENSE) · [场景素材与授权](assets/Tile-Credits.txt) · [Three.js](https://threejs.org/) · [GitHub Octicons](assets/Octicons-LICENSE) · [Open-Meteo](https://open-meteo.com/)
