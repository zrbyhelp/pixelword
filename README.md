# Pixelword

用 Three.js 和 WebGL 构建的 2D 像素世界。每格 48×48 像素，走过瓦片可以拾取 PX。

下载后直接打开 `index.html` 即可单机游玩。要让本机的多个浏览器共享地图，请安装 Node.js 22.13 或更高版本，在项目目录运行以下命令。

```sh
npm ci
npm start
```

打开 [本地游戏](http://127.0.0.1:4173/)。WASD 或方向键移动，滚轮缩放，E 切换模式。游玩时可点地行走，编辑时可穿过阻挡，触屏用摇杆移动。

编辑时点选单格或拖动框选。可铺设、填空、描边、擦除、复制粘贴，或为整格设置阻挡和通行。拖动图层左侧的手柄排序，人物分隔线上方的图层会盖住人物。

在素材分类里按名称或尺寸搜索。组合素材可拖到地图上预览。R 旋转，F 左右翻转，Esc 取消。选区和组合都要在人物 15 格内，确认后人物走到黄框处再执行。没有选区时，按空格可边走边铺脚下的一格。

每格首次取得或接手花费 1 PX，自己的格子可直接修改各层。阻挡独立于图层，擦除图案会保留阻挡。

本地服务把地图保存在 `data/tiles.sqlite`。人物、位置和拾币记录保存在浏览器中。单机存档和共享地图相互独立。

修改源码后用 `npm run build` 生成单文件网页。安装 Chrome 后可运行 `npm test`。

[代码许可 MIT](LICENSE) · [场景素材与授权](assets/Tile-Credits.txt) · [Three.js](https://threejs.org/) · [GitHub Octicons](assets/Octicons-LICENSE) · [Open-Meteo](https://open-meteo.com/)
