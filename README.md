# 全部都由 AI 制作

个人小项目合集。每个项目放在自己的目录里，尽量做到拿来就能看、能玩、能继续改。

## 项目列表

| 项目 | 简介 | 入口 |
| --- | --- | --- |
| **霓虹追缉 · Neon Heist 3.0** | 纯 HTML + CSS + JavaScript 的单文件俯视角开放世界小游戏：在 2000 × 2000 的夜猫城抢钱、涨通缉、藏身消星、躲开警员；可开 6 辆车、手刹漂移、追捕警车与路网 AI；**3.0 新增 Vehicle Crime 车窗抢劫**——低速停车靠到路人侧面按空格得手，和步行抢劫共用现金 / 通缉 / 警察响应。Canvas 2D，零依赖。 | [打开游戏](neon-heist/neon-heist.html) · [说明与截图](neon-heist/README.md) |

> 提示：把 HTML 文件下载到本机后双击即可离线游玩；`neon-heist/README.md` 里有 3.0 车窗抢劫规则、车辆 / 警车数值、源码结构、测试说明和已知限制。历史版本：2.0 `c78c4f4`（tag `v2.0`）、1.0 `ecb8b65`（tag `v1.0`）。

![霓虹追缉 3.0 · 车窗抢劫成功](neon-heist/screenshots/v3-car-rob.png)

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
