> 当前交付位置：`C:/Users/LiSu/Desktop/2026_Capstone/WorkShop-AI`。本次从干净的 `frontend` 分支创建 `feature/week9-ratings-ui` 并同步 17 个文件。以下原始路径和测试记录描述首次开发副本；本次仅修改相同 4 个页面并新增独立功能文件，已验证其他 Git 跟踪文件内容未改变。没有提交、推送或合并。新目录验证结果另附于本报告末尾。

# Week 9 前端开发交付报告

## 1. Completion Summary

| 任务 | 状态 | 集成位置 |
| --- | --- | --- |
| P0 Review Submission | 完成代码实现和可执行前端验证；真实数据库联调待验证 | Web 客户预约详情；Mobile 客户预约详情 |
| P1 Rating Summary | 完成代码实现和可执行前端验证；真实数据库联调待验证 | Web 服务商公开详情的评价区；Mobile 服务商详情的评价区 |
| P1 Trust Score Card | 完成代码实现和可执行前端验证；真实数据库联调待验证 | 与 Rating Summary 同区，并在评价成功后展示最新统计 |

原指定工作目录不存在，上传 ZIP 存在，因此在 `C:/Users/LiSu/Desktop/WorkShop-AI/2026_Capstone-frontend/WorkShop-AI` 解压并开发。ZIP 不包含 `.git`，不存在可保留的远程历史；已在解压副本创建原始文件基线提交，再建立 `feature/week9-ratings-ui`。功能修改保持未提交，没有配置远程、推送或合并。原始 ZIP 未修改。项目旧 AGENTS 的 Week 3 限制由本次明确授权的 Week 9 范围覆盖；附件中的说明仅作为代码和契约参考，没有执行其中无关的开发要求。

## 2. Files Changed

以下路径相对本报告所在项目根目录。仅修改 4 个已有页面，其余全部新增。

| 类型 | 文件 | 原因 |
| --- | --- | --- |
| 修改 | `frontend/src/pages/BookingDetailPage.tsx` | 将禁用的评价占位入口替换为已完成预约的评价组件；传递公开验证状态 |
| 修改 | `frontend/src/pages/PublicProviderProfilePage.tsx` | 在现有评价区域集成评分汇总和信任卡片 |
| 修改 | `mobile/src/screens/CustomerBookingDetailScreen.tsx` | 在本人已完成预约详情中集成评价组件 |
| 修改 | `mobile/src/screens/ProviderServiceDetailScreen.tsx` | 在现有客户评价区集成汇总与信任卡片 |
| 新增 | `frontend/src/api/ratings.ts` | Web 评价查询、创建、汇总及 Trust Score API 适配 |
| 新增 | `frontend/src/types/ratings.ts` | 五维真实字段、评分校验、公开状态映射 |
| 新增 | `frontend/src/hooks/useRatings.ts` | 查询、提交锁、异常重查和独立资源状态 |
| 新增 | `frontend/src/components/ratings/Ratings.tsx` | 可复用评价表单、评分汇总和信任卡片 |
| 新增 | `frontend/src/components/ratings/ratings.css` | 仅作用于 week9 类名的评分交互和响应式布局 |
| 新增 | `frontend/src/components/ratings/Ratings.test.tsx` | 13 项行为测试，覆盖成功、失败、重复、资格变化、统计和未知状态 |
| 新增 | `frontend/src/api/ratings.test.ts` | 3 项双端适配器和 Mobile 字段/校验测试 |
| 新增 | `frontend/scripts/week9-browser-check.cjs` | 可重跑的浏览器流程及多宽度溢出检查；测试响应只在脚本内拦截 |
| 新增 | `mobile/src/api/ratings.ts` | 使用现有认证客户端和 getFresh 的 Mobile API 适配 |
| 新增 | `mobile/src/types/ratings.ts` | 与 Web 对齐的五维字段与状态映射 |
| 新增 | `mobile/src/hooks/useRatings.ts` | Native 提交、重查及页面重新聚焦刷新 |
| 新增 | `mobile/src/components/ratings/Ratings.tsx` | 使用原生 View、Pressable、TextInput 和主题实现全部三项 UI |
| 新增 | `WEEK9_DELIVERY_REPORT.md` | 本交付报告 |

Web 与 Mobile 是独立项目，没有修改两者构建边界来建立新共享包；契约字段保持一致，并通过双端适配测试检查。没有新增生产或开发依赖，没有改动 package.json 或 lockfile。

## 3. API Integration

所有路径均相对现有 `/api/v1`。核对依据为后端 routes、validators、controller、repository、service 及 `docs/trust-score-v1.md`。

### 评价查询与提交

- `GET /bookings/:bookingId/reviews`：使用现有 Bearer token 与刷新机制。成功响应 `{ review }`；只有明确的 `404 REVIEW_NOT_FOUND` 才开放未评价表单。其他 404、认证、权限或网络错误都不当成“尚未评价”。
- `POST /bookings/:bookingId/reviews`：使用现有认证客户端；请求为 `overallRating`、`serviceQualityRating`、`communicationRating`、`priceSatisfactionRating`、`punctualityRating`，全部为 1–5 整数，另有可选 `reviewText`。空白文字发送 null，非空文字去除两端空白，最多 5000 字符。成功为 201 `{ review }`。
- UI 只在本人客户 workspace 的 completed 预约展示入口；Web 已有 ownsBooking 检查及 Mobile 已有 customerId 检查保留。后端继续执行最终权限及资格校验。
- 后端 `409 REVIEW_EXISTS`：重新查询已有评价，关闭创建入口。`409 BOOKING_NOT_COMPLETED` 或 `FORBIDDEN`：关闭提交，保留错误。任意不确定提交失败都先重查，不会自动再次 POST；重查失败时禁止重试提交，必须先恢复查询。同步 ref 锁与按钮 loading 同时防止重复点击。
- 成功后留在包含预约信息的当前详情，显示已保存五维评价及成功状态；新挂载统计面板读取最新结果。现有预约返回导航保留。

### Rating Summary

`GET /providers/:providerId/rating-summary` 为公开请求，不附认证。响应为 `{ ratingSummary: { providerId, reviewCount, averages, distribution, lastReviewedAt } }`。使用的 averages 字段是 `overall`、`serviceQuality`、`communication`、`priceSatisfaction`、`punctuality`，不是前端自行假定的通用 rating 字段；distribution 是键 1–5 的总体星级数量。UI 展示后端均值、总数和各星级数量；进度宽度仅表达数量比例，不重算评分。没有评价时展示 No reviews yet，null 均值展示破折号。

### Trust Score

`GET /providers/:providerId/trust-score` 为公开请求，响应严格使用 `{ trustScore: { providerId, score, status, version } }`。卡片的分数直接来自 score；Data Sufficiency 使用 status 的 `insufficient_data`、`provisional`、`final` 映射。没有推导新的信任分或评分原因。

**真实接口差异：Trust Score 本身没有 Rating、Review Count、Verification Status。** 前两项来自 Rating Summary 的 averages.overall 和 reviewCount；验证状态来自页面已经取得的 `GET /providers/:id` 的 provider.verificationStatus。未公开的 AI 分析、风险、证据及内部组成完全不读取、不展示。未知验证或数据状态展示 Unavailable，不猜测为“已验证”。分数缺失降级为破折号。

新统计读取携带 AbortSignal：Web 使用现有 apiRequest 的非缓存读取路径；Mobile 使用已有 getFresh。评价写入仍使用原 API 客户端的缓存失效机制。成功后统计新挂载立即刷新，Mobile 返回详情重新聚焦也会刷新。没有修改共享 API 客户端或后端契约。

## 4. UI/UX Consistency

Web 复用 business-card、primary-action、error、status-chip 等原有样式与现有字体；新增 CSS 只限定 week9 类名，使用项目已有卡片边框和绿色调。表单、摘要、Trust Score 是独立组件，不修改全局 CSS。

Mobile 复用 PrimaryButton、colors、spacing、radius，使用原有背景、文字、错误色和卡片外观。五维评分支持明确选中、原生无障碍 radio 状态和 44px 最小触控区域。Web 使用原生同组 radio，可键盘操作，fieldset/legend 关联维度，包含焦点状态。评价文字由 React 按文本渲染，没有注入 HTML。

查询、提交、错误、重试、已评价、空评价及成功状态均有独立展示；Trust API 失败不会隐藏仍可读取的评分和验证数据。未引入新 UI 框架或图表依赖。

## 5. Web/Mobile Compatibility

- Web 为 React 19 / TypeScript / Vite / React Router；Mobile 为独立 Expo SDK 54 / React Native / Expo Router。
- Web 统计卡片可自动变为单列；评分行适应小屏，文字可换行，textarea 不超出卡片。
- 实际 Edge/Playwright 检查了 1440、390、320px：评分选择、提交、成功后更新、重载防重复、公开统计/Trust Score、页面横向溢出检查全部通过，无 pageerror。查看了 320px 评价及 390px 服务商全页截图，并将评价表单放在独立卡片以改善窄屏宽度。
- 浏览器测试使用后端契约测试响应，不是连接真实数据库的数据验证。测试假数据仅在测试文件和脚本出现，生产 UI 全部请求 API。
- Android Expo 导出通过，证明 Native 路由和模块可打包；未执行 Android/iOS 真机或模拟器交互，未做 iOS 原生构建。不能将 Web 窄屏验证当成 Native 真机验证。

## 6. Testing Results

依赖使用各项目已有 lockfile 执行 `npm ci --no-audit --no-fund`，未更新依赖文件。

| 工作目录 | 实际命令 | 结果 |
| --- | --- | --- |
| frontend | `npm run build` | 通过，包括 TypeScript 和 Vite；保留大于 500kB chunk 警告 |
| frontend | `npm test -- src/components/ratings/Ratings.test.tsx src/api/ratings.test.ts --reporter=verbose` | 初次 13 项通过；随后增加 3 项边界测试，最终完整运行确认新增共 16 项全部通过 |
| frontend | `npm test -- --reporter=json --outputFile=../../week9-current-tests.json` | 最终 194 通过、38 失败，共 232 项；5 个既有文件失败 |
| 原始基线 frontend | 同等完整 `npm test`（JSON 输出到 baseline-tests.json） | 178 通过、38 失败，共 216 项；逐项比较失败 fullName 完全一致，本次新增失败 0 |
| frontend | `npm test -- src/components/ratings/Ratings.test.tsx src/pages/Bookings.test.tsx src/pages/BookingModalFlow.test.tsx src/pages/PublicProviderProfilePage.test.tsx src/api/bookings.test.ts src/utils/booking.test.ts --reporter=verbose` | 当次 67 通过、6 失败；6 项均为基线已有 Bookings mock 问题 |
| mobile | `npm run lint` | 最终通过，0 error / 0 warning；中间 focus hook warning 已修复 |
| mobile | `npx tsc --noEmit` | 不通过：既有 src/styles/index.ts:104 animationName 不属于已安装 RN 样式类型；原始基线复跑同样失败，没有扩大改动修复无关共享样式 |
| mobile | `npx expo export --platform android --output-dir ../../week9-mobile-export-final --max-workers 2` | 最终通过，1225 modules，Android Hermes bundle 导出成功 |
| backend | `npm test -- --runTestsByPath tests/reviews-core.unit.test.js tests/trust-score.http.test.js tests/trust-score.controller.test.js tests/trust-score.service.test.js tests/trust-score.repository.test.js` | 5 suites / 70 tests 全部通过 |
| backend | 上述加 `tests/reviews.integration.test.js tests/trust-score.integration.test.js` | 5 suites / 70 tests 通过，2 suites / 45 tests 失败；缺少 DB_HOST/PORT/NAME/USER/PASSWORD，未实际完成数据库用例 |
| 项目根目录 | `node frontend/scripts/week9-browser-check.cjs`（下述环境变量） | 3 个宽度全部通过；使用已安装 Edge。最初下载 Chromium 启动 spawn UNKNOWN，改用本机 Edge 后通过 |
| 项目根目录 | `git diff --check` | 通过；最终检查全部已有文件差异和新增文件 |

38 项原有 Web 失败分布：CustomerActivityHeader 2 项（缺 AuthProvider）；Layout 11 项、Bookings 6 项、Messages 18 项（mock 缺少 customerActivityNotifications 或 providerActivityNotifications）；CustomerRequestsPage 1 项（原请求参数断言与现有实现不一致）。未删除、跳过或削弱任何既有测试。

Frontend 没有现有 lint 脚本或 ESLint 配置，未声称执行过 Web ESLint。Mobile 没有现有 unit test runner，Native 适配器/字段在 Web Vitest 中另行验证，Native UI 以 lint、类型检查结果及 Android 导出为限。

浏览器复跑：先在 frontend 启动 `npm run dev -- --host 127.0.0.1`；在根目录 PowerShell 设置本次临时测试安装路径后运行：

```powershell
$env:WEEK9_PLAYWRIGHT_MODULE='C:/Users/LiSu/AppData/Local/npm-cache/_npx/420ff84f11983ee5/node_modules/playwright'
$env:WEEK9_BROWSER_EXECUTABLE='C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'
node frontend/scripts/week9-browser-check.cjs
```

脚本也支持 WEEK9_BASE_URL 和 WEEK9_BROWSER_OUTPUT。换机器需把 Playwright 模块与浏览器路径改为实际安装位置，不要求修改项目依赖。

## 7. Impact Assessment

- 只对 4 个已有页面做最小集成；原预约、支付、消息、报价、资料和评价列表逻辑保留。
- 没有修改共享组件、认证客户端、全局样式、配置、依赖、后端、数据库或 API 契约。
- 没有覆盖其他人的未提交代码；原目录不存在，开发基于独立解压副本。没有破坏性 Git 操作、功能提交、推送或合并。
- 因为上传内容没有 Git 历史，当前分支基于本地 ZIP 快照，不能直接等同于团队远程分支；合入真实团队仓库时建议复制新增文件并审阅 4 个页面的补丁。若团队同时编辑这 4 个集成点，存在小范围合并冲突可能。
- 新代码没有凭空业务评分、AI 分析、验证推测或认证 token；浏览器脚本里的测试 token 只配合拦截响应，不是有效凭据。

## 8. Remaining Issues

1. 真实 PostgreSQL/API 运行环境和有效测试账号未提供，真实创建、认证刷新、数据库一单一评及真实统计变化仍需在团队环境验证。
2. 原有 38 项 Web 测试失败、Mobile animationName 类型错误保留，已通过基线证明并非本次引入。
3. 未执行 Native 真机/模拟器与 iOS 原生构建；Android 导出不代表真机功能验收。
4. Vite 仍有 bundle 大小警告，没有为本任务重构全局打包。
5. 公开 Trust Score 不提供内部 AI 解释，依照要求不展示。Rating、Review Count、Verification 必须合并公开来源，接口字段差异见第 3 节。

## 9. Manual Verification Guide

先按原 README 配置并启动后端及数据库，使用已有有效客户和真实 completed 预约；不要用本报告测试夹具替代正式服务商数据。

1. Web：frontend 执行 `npm run dev`，登录客户；My Activity → Bookings → 选择 completed 预约（`/customer/bookings/<bookingId>`）。可见原预约信息和 Review service 独立卡片；pending/confirmed/in_progress/cancelled 预约不出现表单。
2. 分别给 Overall Rating、Quality、Communication、Price、Punctuality 评分，检查选中与键盘操作；缺少任一维度不能提交。可填可选文字，点击 Submit review；提交期间禁用操作，成功显示 Your review 和成功消息。
3. 重载同一预约，应显示已评价结果且无提交按钮。另一个标签先提交同单后在原标签提交，应由 REVIEW_EXISTS 恢复已有评价。网络断开时不应把查询失败当成“可评价”；提交失败保留输入，重查成功前禁止再次提交。
4. 服务搜索结果打开服务商公开资料（`/providers/<providerId>`），滚到评价区域。确认五维均值、总数、5→1 星数量与实际 rating-summary 响应一致；无评价的服务商显示 No reviews yet 和空均值。
5. 检查 Trust Score 卡片：分数来自 trust-score，Rating/Review Count 来自 rating-summary，Verification 来自 provider 公共资料；Data sufficiency 为后端 status 映射，无 AI 分析或风险说明。未知状态应为 Unavailable。
6. 在浏览器 Network 临时阻断 rating-summary 或 trust-score，确认各自错误与 Retry 控件，以及其他信息仍可显示；恢复后重试恢复数据。
7. 用 1440、390、320px 查看两页，确认评分行、分布、卡片文字、输入和提交按钮没有横向溢出。
8. Mobile：按原 README 连接 Expo 开发客户端，EXPO_PUBLIC_API_BASE_URL 指向手机可访问的真实后端地址（设备不能使用电脑 localhost）。Bookings → completed 预约验证评价；搜索 → 服务商详情 → Customer reviews 区域验证统计/Trust Score。提交后返回服务商详情，应重新聚焦刷新。

浏览器证据在项目上一级 `week9-browser-artifacts`：review-1440/390/320.png、provider-1440/390/320.png 和 results.json。Android 最终导出在同级 `week9-mobile-export-final`，测试 JSON/日志也位于项目上一级，均未加入源码改动。

## 本次指定目录验证

目标：`C:/Users/LiSu/Desktop/2026_Capstone/WorkShop-AI`。Git 分支：`feature/week9-ratings-ui`，从干净的 `frontend` 分支创建。

- 只同步 17 个文件；逐文件验证代码与已开发版本一致，其他已跟踪文件的 SHA-256 均未改变。
- frontend 和 mobile 均按现有 lockfile 执行 npm ci，没有更新依赖清单或 lockfile。
- frontend `npm run build`：通过（包括 TypeScript；仍有 chunk 大小警告）。
- frontend `npm test -- src/components/ratings/Ratings.test.tsx src/api/ratings.test.ts --reporter=dot`：最终 16/16 通过。首次因 Mobile 依赖尚未安装，跨端适配测试无法解析 expo/tsconfig.base；安装 Mobile 既有依赖后复跑通过。
- mobile `npm run lint`：通过。
- `git diff --check`：通过。
- 本次目录没有重新运行完整 Web 回归、Mobile 类型检查/Android 导出或真实数据库联调；此前验证结果及限制见上文。
- 无提交、推送、合并，没有修改后端、数据库、全局样式、共享组件或配置。
