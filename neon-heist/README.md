# 霓虹追缉 · Neon Heist 3.0

> Vehicle Crime：让车不再只是逃跑工具，而是参与抢劫的一种方式。
>
> 纯 **HTML + CSS + JavaScript** 单文件、Canvas 2D、零运行时依赖，双击 [`neon-heist.html`](neon-heist.html) 即可离线游玩。

**3.0 核心升级：车辆犯罪互动。** 在完整保留 2.0 的 2000×2000 地图、建筑、NPC、步行抢劫、通缉、藏身处、6 辆可驾驶车、手刹漂移、OBB + 子步进碰撞、路网警车追捕、驾驶 HUD、小地图和合成音效的基础上，新增 **低速车窗抢劫**：

- 停车/低速（≤35 px/s）把车靠到路人**侧面车窗**，按原来的 `空格` 就能得手；不再是「上车后只能逃跑」。
- 车内抢劫与步行抢劫走**同一个 `commitRobbery()` 结算函数**：同样的现金、得手计数、钱包清空/24–36 秒冷却、飘字金币、通缉 +1★、满星封顶、原有警察与警车响应，不是另起炉灶的第二套系统。
- 位置判定用**车身局部坐标**（车头方向 + 左右车窗），并检查建筑/其它车辆遮挡；不是简单的圆形范围，也不能隔着墙抢。
- 高速、无目标、隔墙、空钱包都有**明确失败原因与 HUD 反馈**，不会无条件发钱；连按空格/冷却中/NPC 空钱包/离开范围都不会重复领奖。
- 车内抢劫升到 3★ 时，原有警车会正常出动并追赶仍在驾驶的玩家；之后下车步行抢劫、再上车驾驶，现金 / 通缉 / 警车追捕形成连续循环。
- 不重做地图、不扩大城市、不重写驾驶物理、不重设计警察寻路、不新增外部依赖——这是一次 3.0 增量升级。

![3.0 实机：停在路人侧面按空格车窗抢劫成功](screenshots/v3-car-rob.png)

## 立即游玩

双击 [`neon-heist.html`](neon-heist.html)（推荐桌面 Edge / Chrome）。开始界面点「开始行动」或按 `Enter`。键盘操作；鼠标只用于菜单按钮和声音按钮。窄屏 HUD 自适应，但没有触屏方向盘/按键。

## 操作

### 步行

| 按键 | 作用 |
| --- | --- |
| `W` `A` `S` `D` / 方向键 | 移动；建筑和停着的车会挡路（可贴墙滑动） |
| `空格` | 抢钱 / 挥击：靠近有 `$` 气泡的路人时获得现金并 +1★（原有步行逻辑） |
| `E` | 距可驾驶车辆车身约 48px 内上车 |
| `P` / `Esc` | 暂停 / 继续（切出窗口也会自动暂停） |
| `M` | 静音开关（等价于右上角按钮） |
| `Enter` | 开始行动 / 暂停时继续 / 结算时再来一局 |
| `R` | 仅在「你被逮捕了」结算界面：重新开始 |

### 驾驶

| 按键 | 作用 |
| --- | --- |
| `W` / `↑` | 油门加速 |
| `S` / `↓` | 刹车；停住后继续按则倒车（倒车速度低于前进） |
| `A` `D` / `←` `→` | 转向（低速灵敏、高速稳定） |
| `Shift` | 手刹漂移（降低侧向抓地力、冒烟、胎痕） |
| `空格` | **3.0 新增：车窗抢劫**——仅在低速且路人位于车侧车窗互动范围内时出手（见下节） |
| `E` | 下车：车速 ≤45 px/s 且至少一侧落点无碰撞；否则给出提示并留在车内 |

键位没有新增或挪动：`空格` 在步行和驾驶两种状态下复用为同一个「抢劫」键，由 `tryAttack()` 按当前状态分流。

## 3.0 车窗抢劫（Vehicle Crime）

### 什么时候能抢

一次成功的车内抢劫必须**同时**满足：

1. **玩家坐在驾驶座**：`game.drivingCarId !== null`，车辆就是当前这辆；步行时仍走原 v1 逻辑。
2. **车辆低速**：车辆总速度 `hypot(vx,vy) ≤ CAR_ROB_MAX_SPEED = 35 px/s`（集中在 `src/00-core.js`，可调）。超过时不会自动抢，按 `空格` 也失败；系统不会在高速时自动发钱。
3. **NPC 有 `$`**：复用原有 NPC 状态 `money > 0 && refill <= 0`；空钱包/补钱冷却中的路人不算可抢目标。
4. **车侧车窗位**：把 NPC 转换到车身局部坐标 `(lx, ly)`（`+lx` 车头方向，`+ly` 车右侧）：
   - 沿车长方向：`|lx| ≤ halfLength + CAR_ROB_LENGTH_PAD`（pad = 10px，并排停靠时车头/车尾角也能伸手）
   - 车窗侧向：`halfWidth - CAR_ROB_SIDE_INSET ≤ |ly| ≤ halfWidth + CAR_ROB_SIDE_REACH`
     （inset = 6px，reach = 54px；例如跑车 `halfWidth=15`，即 |ly| 在 9～69px 之间）
   - 左右侧都行（`ly` 正为右侧、负为左侧，`side` 记录在结果里）；**车头正前方 / 正后方 `|ly|` 太小不属于侧窗位**。
   - 左右/前侧/后侧均按车辆当前朝向和世界坐标实时换算，车辆旋转绘制与判定一致。
5. **没有遮挡**：车身中心到 NPC 的连线不能被建筑（`segmentBlocked`）或其它民用/警车 OBB 挡住。隔着建筑对角或隔着别的车都不能抢。
6. **玩家按 `空格`**：只按一次抢一个——从全部同时满足条件的目标里取**离车身侧面最近**的一个（同分靠车头）。`ATTACK_COOLDOWN = 0.32s` 冷却期间再次按键不会重复结算。

> 调试锚点 `placeNpcAt` 只用于自动化测试摆位；正常游玩里 `debugAnchor` 永远为 `null`，NPC 沿原街道环线正常行走。

### 成功后发生什么

所有结算在 `commitRobbery(target, opts)` 内一次完成，步行和车内共用：

- NPC：`money=0`，`refill = 24~36s` 随机补钱冷却，`panic=2.0s` 惊慌快走，头顶冒 `!` 气泡；记录 `lastRobbedBy='car'`（步行则为 `'foot'`）与 `lastRobbedAt`。被抢后不会立即恢复正常。
- 玩家：现金 `game.cash += 金额`；`game.robs += 1`（总得手），车内抢劫另计 `game.carRobs += 1`；现金卡片滚动 + 弹跳动画。
- 反馈：目标头顶金色 `+$金额` 飘字、金币与火花粒子、车侧对应方向播放 0.3 秒「开车窗伸手」金色动画（`car.robAnim/robSide`）、`Sound.loot()` + 原有升星音效、轻微屏振。
- 附近 NPC：以被抢目标为中心 125px（`CAR_ROB_PANIC_RADIUS`）内的其它 NPC 也会 `panic ≥1.6s` 惊慌快走，但钱包/冷却不变、不被结算、不发生穿模。
- 通缉：**每次得手 +1★**，最多 5★；满星后再抢仍正常得现金/记得手，但星数和警力维持上限。所有通缉、广播、警员与警车同步仍走原 `syncPolice()`。
- HUD：驾驶 HUD 的交互行显示绿色成功态，例如 `得手 +$95 · 通缉 +1★ · 被警员目击！`（周围没有目击者时为 `路人尖叫，有人报案`）；原有现金卡、星图标、通缉说明、广播横幅与 `driveWarn` 警告行互不干扰。
- 目击者：步行警员或警车距离目标 ≤220px（`CAR_ROB_WITNESS_RANGE`）且连线无建筑遮挡时记入 `witnessIds`，HUD 提示「被警员目击！」，用于反馈犯罪暴露。**没有另建通缉系统**：仍沿用 1.0/2.0 的现有规则——通缉一涨就立即触发原追捕/增援，警车在 3★ 起正常加入。

### 失败也都有原因

| 情况 | 判定 code / 结果 | HUD 反馈（驾驶面板交互行，约 1.8 秒） | 奖励 |
| --- | --- | --- | --- |
| 车速 >35 px/s（即使紧贴侧窗） | `too_fast`，`canRob=false` | 高速靠近时实时显示「车速太快（xx/35 px/s）· 减速到 35 以下再抢」；按下后提示「车速太快（xx px/s）！减到 35 以下再抢」 | 0，不扣路人钱包/不加星 |
| 附近没有侧窗位置的目标 | `no_target` | 「附近没有可下手的目标 · 低速停在路人侧面」 | 0 |
| 侧窗位置但钱包已空 / 冷却中 | `empty` | 「这个路人的钱包已经空了」 | 0 |
| 侧窗位置但有建筑/其他车辆挡住 | `occluded` | 实时「隔着障碍，够不到路人」；按下后「隔着墙或障碍，抢不到！」 | 0 |
| 0.32 秒攻击冷却内连按 | `cooldown`（调试接口返回 attempted:false） | 保持上一次提示，不重复触发 | 0 |
| 抢完一次后同一个空钱包再按 | 冷却结束仍然失败 `empty`，直到 24–36 秒补钱 | 同上 | 0 |
| 抢到一半 NPC 离开互动范围（真实移动或测试挪走） | 不满足侧窗位，`no_target`/`too_fast` | 同上 | 0 |

### HUD 与视觉改动（小范围）

- 驾驶 HUD 保留 2.0 全部信息（车名、车型、km/h、状态、`按 E 下车`、`Shift 手刹`、W/S/A/D），按钮提示新增 `空格 车窗抢劫`，下方新增一条 `.drive-interact` 交互行（默认灰、目标就绪金色、成功绿色、警告/失败玫红）。
- 车身对应侧 `robAnim` 金色伸手弧线与钱币圈，复用原有金币/飘字粒子；目标脚下复用步行时的金色虚线环；小地图/音效/原有 HUD 布局不变。
- 原有控制不变：`WASD`/方向键、`E`、`Shift`、`P`/`Esc`、`M`、`Enter`、`R`；开车时按 `空格` 不会退出车辆或干扰转向。上下车、暂停、静音、重开、被捕等老流程继续照旧。

## 保留自 1.0 / 2.0 的完整内容

- **城市**：2000×2000；4 纵 4 横 8 条 104px 宽主干道、25 街区块、94 栋带霓虹招牌/屋顶细节的建筑、4 个藏身处（猫眼巷、西岸公园、月桂庭院、旧港暗巷）、3 处公园绿地（喷泉 / 池塘木栈桥 / 街头篮球场）。
- **步行玩法**：18 个沿街行人（9 个内圈街区环线各 2 人）；靠近有 `$` 的路人按空格抢钱，每次 +1★，钱包 24–36 秒后回血；4 个藏身处每 0.85 秒消 1★，离开清零进度，归零后追兵撤退；被步行警员靠近 34px 且视线无墙遮挡即被逮捕结算。**步行逻辑本身未改动**。
- **通缉与步行警员**：1–5★ 步行追捕警员 3 / 5 / 7 / 10 / 13 名，速度 170 / 187 / 205 / 226 / 250 px/s；0★ 2 名巡逻警；BFS 流场 16px 网格、125×125 格。
- **车辆与驾驶（2.0）**：6 辆可驾驶车（2 轿车 / 2 跑车 / 2 厢式车），极速 300 / 390 / 240 px/s，内部物理 px/s，HUD 用 km/h（`×0.36`）。带加速/滑行/刹车/倒车、低速灵敏高速稳定转向、手刹漂移、±1/60s 物理子步与帧率无关测试、极速封顶；SAT OBB 碰撞、≤6px 平移子步、贴墙滑动与轻微回弹、防原地旋转扫入墙；撞击车辆掉速/传冲量、撞行人/步行警员反馈；车辆不能进藏身处；下车速度≤45px/s、两侧落点碰撞检测、被挡拒绝下车。
- **警车追捕（2.0）**：16 路口节点 / 24 路段的 Dijkstra 路网，按 0.42 / 0.30 / 0.24s 间隔惰性重规划；3★ 1 辆（312px/s）、4★ 2 辆（342px/s）、5★ 3 辆（372px/s）；沿路网减速过弯，直线视线内 ≤360px 才直接追车，>460px 或丢视线退回路网；警车 OBB 接触即触发车辆逮捕结算；步行警员只在车几乎停住（<35px/s）且贴近时才能拉门；藏身处仅对步行生效，车开不进去也不能在车里消星；卡住过久远端路网节点重新出动。
- **画面 / 声音 / 界面**：离屏预渲染城市、俯视角几何小人/车辆（车窗、车灯、轮胎、阴影、车型细节、红蓝警灯、漂移烟/胎痕、伸手动画）；WebAudio 合成事件音 + 频率/音量随速度变化的发动机长音与最近警车警笛长音（常驻节点最多 2 组 / 4 振荡器，静音和暂停全静）；开始说明、暂停、结算、重开、静音、失焦自动暂停、响应式 HUD 全部保留。

### 3.0 新截图与保留的旧截图

![3.0 开始界面（含空格车窗抢劫说明）](screenshots/start.png)

| 2.0 玩家驾驶·手刹漂移 | 2.0 3★ 警车追捕 | 2.0 5★ 三辆警车围追 |
| --- | --- | --- |
| ![驾驶](screenshots/v2-driving.png) | ![3星追捕](screenshots/v2-police-chase.png) | ![5星追捕](screenshots/v2-high-wanted.png) |

| 步行藏身（v1） | 步行劫后结算（v1） | 手机竖屏驾驶 HUD（3.0） |
| --- | --- | --- |
| ![藏身处](screenshots/hideout.png) | ![被捕结算](screenshots/busted.png) | ![手机竖屏](screenshots/mobile.png) |

<details>
<summary>更多旧画面：步行实机、步行警员追捕、整座夜猫城静态地图</summary>

![步行实机（v1）](screenshots/gameplay.png)

| 步行警员追捕（v1） | 全城地图（v1 静态图） |
| --- | --- |
| ![步行追捕](screenshots/chase.png) | ![夜猫城全景](screenshots/city-map.jpg) |

</details>

## 目录结构

```text
neon-heist/
├─ neon-heist.html          # ★ 可直接运行的 3.0 单文件（由 src/ 构建，约 282 KB）
├─ README.md
├─ .gitignore               # 忽略 screenshots/_test/、日志等
├─ screenshots/             # 预览图：v3-car-rob / v2-* / start / mobile / 旧版步行图 / city-map.jpg
├─ src/
│  ├─ template.html         # HTML + CSS（驾驶 HUD 新增 drive-interact / 空格提示）+ 脚本占位符
│  ├─ 00-core.js            # 数值常量（3.0 车窗抢劫阈值/距离/动画/惊慌/目击半径 + 2.0 车型表）
│  ├─ 10-city.js            # 城市、藏身处、OBB/SAT 碰撞、步行 BFS、警车路网（3.0 未改）
│  ├─ 20-world.js           # 静态城市预渲染（3.0 未改）
│  ├─ 30-entities.js        # NPC/玩家/车辆/警车工厂 + 音频；NPC 新增被抢来源、调试锚点字段
│  ├─ 40-logic.js           # 3.0：evaluateVehicleRobbery / carRobOccluded / commitRobbery / tryVehicleRobbery / tryAttack 分流；2.0 驾驶物理、警车 AI、碰撞、藏身等
│  ├─ 50-render.js          # 3.0：驾驶 HUD 交互行同步、目标高亮复用、车窗伸手动画；2.0 渲染
│  └─ 60-main.js            # 启动、主循环、调试接口（3.0 新增 vehicleCrime / vehicleSpeed / simulateCarRobbery / npcRobbed / placeNpcAt / releaseNpc）
└─ tools/
   ├─ build.mjs             # 把 src/template.html + src/00..60.js 合成单文件 neon-heist.html
   ├─ cdp.mjs               # 自写轻量 CDP 无头 Edge 控制器（测试 / 截图）
   ├─ test-logic.mjs        # v1 行为测试（原样保留）：42 项
   ├─ test-torture.mjs      # v1 稳健性测试（原样保留）：12 项（含 27 次静止追捕）
   ├─ test-responsive.mjs   # v1 布局检查（原样保留）：7 个视口
   ├─ test-fps.mjs          # rAF 帧率粗测（可选）
   ├─ test-vehicles.mjs     # 2.0 车辆系统测试（保留，仅更新 1 条因 3.0 改变了空格语义的断言文案）：75 项
   ├─ test-vehicle-crime.mjs # ★ 3.0 新增：48 项车辆犯罪互动 / HUD / 警车接入 / 步行循环 / 重开测试
   └─ make-v2-screenshots.mjs # 重拍 2.0 预览图（可选）
```

## 本次修改内容摘要（3.0）

1. **新增车辆犯罪常量**（`src/00-core.js`）：`CAR_ROB_MAX_SPEED=35`、`CAR_ROB_SIDE_REACH=54`、`CAR_ROB_LENGTH_PAD=10`、`CAR_ROB_SIDE_INSET=6`、`CAR_ROB_ANIM=0.3`、`CAR_ROB_PANIC_RADIUS=125`、`CAR_ROB_WITNESS_RANGE=220`。阈值和范围不在多个函数里散写。
2. **新增判定与结算函数**（`src/40-logic.js`）：
   - `carRobOccluded(car, npc)`：建筑采样（`segmentBlocked`）+ 其它车辆 OBB 采样，禁止隔墙/隔车。
   - `evaluateVehicleRobbery(car, detailed)`：按车身局部坐标判定侧窗位、距离、车速、空钱包、遮挡；返回 `code` / `hint` / `target`，不修改玩法状态。
   - `publicCarRobEval(e)`：调试接口的纯对象序列化。
   - `commitRobbery(target, opts)`：步行与车内共用——钱包清空/冷却/惊慌/气泡/记录、加现金、得手数、飘字/金币/音效、+1★、`syncPolice()`；`opts.source='car'` 时另计 `carRobs`、播放车窗伸手动画、让附近 NPC 惊慌。
   - `collectVehicleRobWitnesses(target)`：收集 220px 内且无遮挡的步行警员/警车作为目击反馈。
   - `tryVehicleRobbery()`：执行一次真实的车内尝试；高速/隔墙/空钱包/无人分别给出失败原因与 HUD 提示；成功调用 `commitRobbery` 并写入 `game.lastCarRob` / `game.carRobMsg`。
   - `tryAttack()`：空格统一入口；驾驶状态转到 `tryVehicleRobbery()`，步行部分保持 v1 原流程（奖励抽取进共用 `commitRobbery`，行为与数值不变）。
   - `updateNpcs` 支持仅调试用的 `debugAnchor`；`updateVehicleTimers` 驱动 `robAnim` 衰减；`tryEnterVehicle`/`tryExitVehicle`/`resetRun` 清空 3.0 临时状态。
3. **HUD / 渲染**（`src/50-render.js` + `src/template.html`）：驾驶 HUD 新增 `#driveInteract` 交互行、`空格 车窗抢劫` 提示与金/绿/红三种状态样式；`updateDriveHudDom` 接入实时评估和临时反馈；驾驶时把 `promptTarget` 指向 `eval.target` 复用金色虚线环；`drawVehicle` 绘制车窗伸手金色动画；开始说明/顶部小字更新为 3.0 车窗抢劫说明；最小屏样式同步。
4. **调试接口扩展**（`src/60-main.js`）：`snapshot` 增加 `carRobs / lastCarRob / carRobMsg / carRobState` 与 NPC `lastRobbedBy / lastRobbedAt / anchored`；新增 `vehicleCrime`、`vehicleSpeed`、`simulateCarRobbery()`、`npcRobbed(id)`、`placeNpcAt(id,x,y,angle)`、`releaseNpc(id)`；原有 `window.__NEON_HEIST__` 接口全部保留。
5. **小幅稳定性调整**：`spawnChaser()` 的最低增援出生距离由 560px 提高到 **680px**（`src/30-entities.js`），给刚得手的玩家留出反应/逃进藏身处的时间，也消除 v1 `test-logic` 中「刚抢第一票传送到第二个 NPC 时偶尔被早到增援先抓到」的时序抖动；不影响任何数值规则或 27 次追捕稳健性测试。
6. **测试与文档**：新增 `tools/test-vehicle-crime.mjs`；原有 v1/v2 测试保留并回归；README/预览图更新。没有改动的模块：`10-city.js`、`20-world.js`（整城地图、路网、物理、警车 AI 均原样保留）。

## 自动化测试与 Milestone 状态

运行环境：Node v24.22.3 + 无头 Edge（Windows）；测试不需要 `npm install`，可用 `EDGE_PATH` 覆盖浏览器路径。`tools/` 只是开发/测试用，单文件运行不需要它们。

```powershell
node tools/build.mjs                # 改完 src/ 后重建单文件 neon-heist.html

# 3.0 新增：车辆犯罪互动测试（48 项）
node tools/test-vehicle-crime.mjs

# 原有测试（全部保留，在 3.0 上回归）
node tools/test-vehicles.mjs        # 75 项
node tools/test-logic.mjs           # 42 项
node tools/test-torture.mjs         # 12 项
node tools/test-responsive.mjs      # 7 个视口
node tools/test-fps.mjs             # 可选：帧率粗测
```

| Milestone | 状态 | 完成内容 |
| --- | --- | --- |
| **A：代码审查与方案确认** | ✅ 完成 | 核对基线 `c78c4f4`（v2.0）；通读现有 `tryAttack` / `nearestRobbable` / `updateNpcs` / 车辆工厂 / `updateDriving` / `tryEnterVehicle` / `tryExitVehicle` / `syncPolice` / 驾驶 HUD 渲染；确定「空格入口分流 + 共用 `commitRobbery` + 复用 `syncPolice` / 驾驶 HUD 交互行」最小侵入方案。 |
| **B：车内抢劫** | ✅ 完成 | 低速常量 35px/s、车身局部坐标侧窗位、距离/朝向/遮挡判定、空格触发、共用奖励与通缉、冷却+空钱包+离开范围防重复；`test-vehicle-crime.mjs` 通过。 |
| **C：警察响应与反馈** | ✅ 完成 | 原有 34px 步行规则未改；车内抢劫成功后 `syncPolice()` 正常调度，1★→3 名、2★→5 名、3★ 起 1 辆警车（并验证 3★ 刚出动的警车 0.6s 内实际接近）；目击者 220px 反馈；附近 NPC 惊慌；驾驶 HUD 就绪/成功/失败/目标离开等反馈；步行↔驾驶循环通过。 |
| **D：全面回归与交付** | ✅ 完成 | 见下方结果表；单文件离线构建、无控制台异常；更新 README / 截图；准备独立版本提交与标签。 |

### 3.0 最近一次实际运行结果

| 测试文件 | 覆盖 | 实际结果 |
| --- | --- | --- |
| **`test-vehicle-crime.mjs`（新增）** | 车内低速右侧/左侧/朝向旋转；35px/s 边界（35 可抢、35.2 不可）；60px/s 高速真实按键失败；车侧 69px 边界；车头正前不可；隔着建筑 `occluded`；一次只抢最近一个；旁边 NPC 吓了一跳但钱包不变；冷却中/空钱包/目标移开不重复发钱；真实三次连按空格只成功一次；真实高速/无目标失败反馈；目击警员→通缉 +1★→3 名警员追捕；2★ 抢到 3★→7 名步行警员 + 1 辆 312px/s 警车且 0.6s 内实际接近；5★ 封顶仍加钱；车内抢→下车→步行抢→再上车驾驶 + 3★ 警车；重开状态全清；原/新调试接口保留 | **48 / 48 通过** |
| `test-vehicles.mjs`（2.0，保留） | 6 车可开、三车型性能、真实 E/W/S/A/D/Shift、帧率一致、极速、撞墙/边界/车车/行人/警员、上下车安全、警车数量/极速/路网/逮捕、暂停/静音/重启、小地图、7 视口 HUD 不重叠 | **75 / 75 通过**（仅把一条旧断言说明文案更新为「车头正前方不属于侧窗互动区」；行为断言原本就通过） |
| `test-logic.mjs`（1.0，原样保留） | 步行移动/暂停/碰撞/抢钱升星/步行警力/藏身/逮捕/结算/R 重开/空钱包回血/静音 | **42 / 42 通过** |
| `test-torture.mjs`（1.0，原样保留） | 4 藏身处可达；27 次静止追捕；步行警员不穿墙；藏身处保护；按钮/Esc/Enter | **12 / 12 通过** |
| `test-responsive.mjs`（1.0，原样保留） | 1920×1080～360×740 共 7 个尺寸：开始界面与步行 HUD 不重叠、不横向溢出（驾驶 HUD 的 7 视口检查在 `test-vehicles.mjs` 内） | **7 / 7 尺寸通过** |
| `test-fps.mjs`（可选） | 无头 Edge rAF 粗测 | 运行正常，无错误（无头读数不代表真实显示器帧率） |
| 控制台 / 资源 | 全部上述测试期间 `Runtime.exceptionThrown`、`console.error`、外部资源请求 | **0** |

> 说明：为做**确定性**测试，`test-vehicle-crime.mjs` 用 `placeNpcAt` 把被测 NPC 固定到指定坐标，并挪开其余 NPC 避免路人意外入镜；真实键位路径（空格/E/WASD）仍用 CDP 键盘事件测试。所有游戏规则判定都走正式函数 `evaluateVehicleRobbery` / `tryAttack`，测试锚点在正常游玩中不会启用。截图 `v3-car-rob.png` 取自真实按空格抢劫成功的测试画面（未 P 图）。

## 调试 / 自动化接口（`window.__NEON_HEIST__`）

原有接口全部保留并继续可用（`snapshot`、`city`、`validateCity`、`mapPreview`、`blocked`、`flowAt`、`start/restart/pause/resume`、`attack`、`simulate`、`teleport`、`setStars`、`placeNearNpc`、`placeNearCar`、`enterCar`、`exitCar`、`exitInfo`、`teleportCar`、`holdKeys`、`setPlayerVelocity`、`teleportCop`、`carCollisionInfo`、`finiteCheck`、`audioState`、`minimapIcons` 等）。

3.0 新增：

- `vehicleCrime`（getter）：实时评估当前车窗抢劫；返回 `{active, carId, speed, speedKmh, speedLimit, lowSpeed, targetId, targetMoney, side, targetLocal:{lx,ly}, canRob, code, kind, hint, occluded, emptyNear, near:[{id,x,y,lx,ly,side,inSide,robbable,reason,eligible,distance}]}`。未驾驶时为 `{active:false, code:'not_driving', ...}`。
- `vehicleSpeed`（getter）：当前驾驶车辆 `{carId, speed, speedKmh, forwardSpeed, maxSpeed, robberySpeedLimit, lowEnoughToRob}`；未驾驶为 `null`。
- `simulateCarRobbery()`：模拟按一次空格；走真实规则与冷却。返回 `{attempted, success, ...}`，失败带 `reason: 'cooldown'|'not_driving'|'too_fast'|'empty'|'occluded'|'no_target'`；成功后含 `amount/targetId/side/witnessed/witnessIds/scaredIds/stars/starGained/...`。
- `npcRobbed(id)`：查询 NPC `{money, refill, robbed, panic, bubble, lastRobbedBy, lastRobbedAt, anchored, x, y}`。
- `placeNpcAt(id, x, y, angle=0)` / `releaseNpc(id)`：测试摆位锚点（仅调试；重开游戏自动清空）。
- `snapshot` 新增字段：`carRobs`、`lastCarRob`、`carRobMsg`、`carRobState`；`npcs[]` 增加 `lastRobbedBy` / `lastRobbedAt` / `anchored`。

## 已知问题与未实现（如实说明）

- **没有独立的潜行/延时报警系统**：3.0 按任务书「优先复用现有通缉等级和警察发现机制」，通缉一涨就立即触发原有追捕/增援（含 3★ 起警车），无论警察是否在附近；目击者只影响 HUD 文案与 `witnessIds` 反馈，并非「没被看见就不报警」。这是与 1.0/2.0 既有规则保持一致的简化。
- **车窗抢劫的抽象程度**：只判断车辆侧窗局部位置 + 连线遮挡；不模拟伸手拉车门/掏口袋/拖拽动作，不把 NPC 拉进车或撞倒；路人惊慌只是沿原环线加速快走（现有 NPC 行为），不是布娃娃 / 寻路逃跑 AI；附近警察只是原有警员/警车，没有因车窗抢劫新增步战或包抄 AI。
- **目击/遮挡的简化**：遮挡用线段对建筑 AABB 和其它车辆 OBB 的离散采样（约 6px 一步）；车窗位只允许左右侧面（沿车长超出车头/车尾 10px 容差，过大的正前/正后不在范围内）。建筑角落或极小缝隙的极端站位可能与视觉有 1–2px 误差，属于可调常量范围（`CAR_ROB_*`）。
- **未实现的 3.0 外内容**：不重做地图/道路、不扩漂移空间、不重写车辆物理与警车寻路、不加武器系统、不加多人联机、不加车辆血量/损毁/燃油、不加动态民用交通、不加触屏驾驶；仍只提供 6 辆可驾驶车与 3 种车型。
- **数值为街机调校**：35px/s 速度阈值、54px 侧窗伸手距离、0.32s 冷却、125px 惊慌半径、220px 目击半径都是集中在 `src/00-core.js` 的初始值，实机手感可按需调整；未做针对低端设备的专项性能预算测试（本机无头 Edge 帧率读数不锁帧，仅作烟雾测试参考）。
- **测试方式限制**：验证环境是本机 Windows + 无头 Edge；没有在 Firefox / Safari / 真手机触屏上逐一实测。确定性场景用调试锚点 / 快速推进，真实键位用 CDP 键盘事件；不同机器上时序可能略有差异，但规则判定同步执行、`simulate` 可复现。
- **调试接口仍可被手动用来作弊/摆位**（如 `placeNpcAt`、`teleportCar`、`setStars`）；它们只是测试/调试辅助，不是正式玩法功能，也不影响正常游玩逻辑。

## 版本记录与回滚

- **3.0**（当前改动，基线 `c78c4f4` / tag `v2.0`）：新增车窗抢劫（低速+侧窗位+遮挡+空格）、共用奖励/通缉结算、附近 NPC 惊慌、目击反馈、驾驶 HUD 交互行、车内伸手动画、3.0 专项 48 项测试与文档；1.0/2.0 功能与原有测试全部保留并通过回归。
- **2.0**（提交 `c78c4f4`，tag `v2.0`）：动态车辆系统、手刹漂移、OBB/子步碰撞、16 节点路网警车追捕、驾驶 HUD / 小地图 / 合成发动机与警笛、75 项车辆测试。
- **1.0**（提交 `ecb8b65`，tag `v1.0`）：步行版夜猫城。
- 回滚示例：`git checkout v2.0` / `git show v2.0:neon-heist/neon-heist.html > neon-heist-2.0.html`；每个版本均保留在 Git 历史中。

---

单文件零依赖 · 纯 Canvas 2D + WebAudio · 3.0 Vehicle Crime：停下车、摇下车窗，然后踩下油门之前记得——Whole city is watching.
