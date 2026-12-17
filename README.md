# 全部都由 AI 制作

个人小项目合集。每个项目放在自己的目录里，尽量做到拿来就能看、能玩、能继续改。

## 项目列表

| 项目 | 简介 | 入口 |
| --- | --- | --- |
| **霓虹追缉 · Neon Heist 3.1** | 纯 HTML + CSS + JavaScript 的单文件俯视角开放世界小游戏：在 2000 × 2000 的夜猫城抢钱、涨通缉、藏身消星、躲开警员；可开 6 辆车、手刹漂移、追捕警车与路网 AI；**3.1 Vehicle Experience**——车窗抢劫放宽到约 32 km/h 慢速滑行也能得手，北仓大道与东岸大道拓宽到 152px，新增北仓货运广场与南港货车场两片可加速、甩尾掉头的真实驾驶空间。Canvas 2D，零依赖。 | [打开游戏](neon-heist/neon-heist.html) · [说明与截图](neon-heist/README.md) |
| **3.0 · Vehicle Crime（回滚点）** | 车窗抢劫首次登场：35px/s 低速、侧窗判定、共用奖励/通缉/警车响应。 | tag `v3.0`（`4c9fe90`） |

> 提示：把 HTML 文件下载到本机后双击即可离线游玩；`neon-heist/README.md` 里有 3.1 车窗手感、新的道路/场地布局、车辆 / 警车数值、源码结构、测试说明和已知限制。历史版本：3.0 `4c9fe90`（tag `v3.0`）、2.0 `c78c4f4`（tag `v2.0`）、1.0 `ecb8b65`（tag `v1.0`）。

![霓虹追缉 3.1 · 行驶中车窗抢劫成功](neon-heist/screenshots/v31-rolling-rob.png)

## 目录

```text
.
└─ neon-heist/          # 《霓虹追缉 · Neon Heist》
   ├─ neon-heist.html   # 可直接运行的单文件游戏
   ├─ README.md         # 玩法、结构与开发说明
   ├─ screenshots/      # 预览截图
   ├─ src/              # 分文件源码（中文注释）
   └─ tools/            # 构建与测试脚本（仅开发用）
```
