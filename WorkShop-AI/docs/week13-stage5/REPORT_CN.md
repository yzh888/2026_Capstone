# 成员3 Week13：阶段5本地测试与集成前检查报告

日期：2026-10-22（Australia/Sydney）。本报告补充并更新上一轮交付说明；不把未完成的环境验收标记为通过。

## 结论

**成员3新增Web功能可进行本地代码审阅，建议确认后将本阶段的小范围修复和报告提交到 frontend；当前不具备直接合并 Main 的条件。** 尚有38项既有Web测试失败、2项既有Mobile类型错误、数据库集成验收受阻、真实支持/统计配置缺失，以及8个文件的合并文本冲突。未处理其他成员的冲突或业务代码。

## 检查基线与操作边界

- 当前分支 `frontend`；阶段开始时工作区干净，无其他成员未提交改动。当前已有提交 `384ecc8`（Help center.），修改前基线是父提交 `6b4c5d9`。本阶段没有执行 commit、push、checkout、merge 或创建PR。
- `git ls-remote` 只读核对结果：远程 frontend 为 `384ecc8`，远程 main 为 `d2c61e6`，与现有本地引用一致；未执行 fetch。
- 原始Week13提交实际29个文件：28个代码/配置/测试文件和1个说明文档。未发现未经归属确认的未提交代码。
- 基线使用临时归档和与当前代码相同的 node_modules 比较；没有切换、重置或覆盖工作区。依赖清单和已有锁文件未改动。现有Web锁文件与package.json不同步，复现性限制仍存在。
- Expo/工具链运行时生成的 `mobile/pnpm-lock.yaml` 是本轮临时副产物，已移除，不作为代码修改提交。没有删除用户原有文件。

## 三个模块逐项结论

| 检查项 | 结果与边界 |
| --- | --- |
| FAQ分类、搜索、清空、展开 | Web浏览器和专项测试通过；分类深链接刷新正常；无结果时提示清晰；键盘Enter可展开。Mobile源码和内容一致性检查通过，Android JS导出成功，但未进行真机交互验收。 |
| 帮助中心访问和指南 | `/help`、`/faq`正常；与当前注册、请求、接受报价、预约、消息、资料和服务商工作台路由核对，指南没有引入新业务流程。Mobile Help不受角色guard限制，已有分组优先级保留。 |
| 联系支持 | 无配置时明确显示未开放；使用隔离的example.test测试配置验证邮箱链接、事件和HTTPS优先规则；没有假工单。真实邮箱收信、外部支持站点和设备邮件应用尚未验证。 |
| Landing与导航 | 首页、CTA现有注册目的地正常；320/375/768/1024/1440px导航可见，无横向溢出；未发现本轮新增的死链接/无效按钮。 |
| SEO、OG、JSON-LD | 默认及有配置两种生产构建通过；初始HTML生成WebSite JSON-LD；有配置时生成正确og:url/og:image；帮助页metadata切换/恢复正确；FAQ schema与展示问题一致，空结果不输出空FAQ schema。 |
| Analytics | 未配置Tracking ID时默认关闭可运行；开启时仅派发allowlist本地事件，无运行时错误，不采集搜索正文/地址/邮箱。尚未接真实统计平台，不等于已完成数据收集。 |
| Loading、Empty、Error | 检查并复用现有加载骨架/忙碌状态、空结果清空入口、错误重试和Modal焦点机制；本轮新增帮助页空状态浏览器通过。现有Web API错误/重试测试含通过项，但38项失败所覆盖业务不能声称完成回归。Mobile服务商资料重试/退出错误已有实现，仍需真机及后端故障注入验收。 |
| 可访问性与一致性 | 15组公共页响应式检查、6次axe WCAG2 A/AA和WCAG2.1 AA扫描通过；键盘展开、焦点、metadata恢复通过。Web/Mobile帮助内容和主题一致；未完成屏幕阅读器、原生大字体/横屏/软键盘全量验收。 |

## 实际执行的验证

| 检查 | 命令/方式 | 结果 |
| --- | --- | --- |
| Web Build/Type Check | `pnpm build`（`tsc --noEmit && vite build`） | 通过；保留既有主包约624kB的大小提示，未通过提高阈值隐藏提示。 |
| Web Lint | 检查package.json | 未配置lint脚本/ESLint；不能声称Web lint通过。 |
| Web完整Unit/组件集成测试 | `pnpm exec vitest run --reporter=json ...` | 41个文件中36通过、5失败；204项通过、38项失败；没有pending/skip。 |
| 修改前Web对照 | 临时父提交归档执行同一Vitest和依赖 | 38个文件中33通过、5失败；194项通过、38项失败。失败测试的文件名+完整名称集合完全一致。 |
| 成员3专项 | HelpCenterPage/LandingPage/publicConfiguration | 10/10通过，包含本阶段先失败后修复的2项回归测试。 |
| Mobile Lint | `pnpm lint`；另执行`eslint . --no-cache` | 通过。 |
| Mobile Type Check | 当前与父提交均`tsc --noEmit` | 相同2项错误，无新增类型错误，详情见下文。 |
| Mobile Android JS构建 | `node node_modules/expo/bin/cli export --platform android --output-dir <临时目录>` | 通过，生成Hermes bundle约3.65MB；不是APK/AAB编译，也不等于原生运行通过。 |
| Mobile Web导出 | 当前/基线`expo export --platform web` | 均受Stripe原生模块导入阻塞；基线临时Metro配置仅增加junction依赖目录watchFolders以访问同一套依赖，没有改生产配置。 |
| Mobile Unit/Integration | 检查现有package.json | 未定义独立原生测试脚本；Web测试验证了Mobile静态内容/配置函数，不替代原生测试。 |
| Backend完整Unit/Integration | `jest --runInBand --json`，仅使用隔离的本地测试连接参数 | 50个suite：22通过、28失败；399项通过、499项报错，全部失败都含ECONNREFUSED 127.0.0.1:5432。没有跳过测试，数据库schema初始化失败，不能视为业务集成通过。 |
| Backend Build/Lint/Type Check | 检查现有package.json | JavaScript项目，未定义这些检查脚本。 |
| 页面交互 | Edge headless生产预览；默认和隔离测试配置两套 | 15组布局、6次axe、键盘、清空、焦点、深链接刷新、metadata、配置分支、营销事件通过，无pageerror。测试中未发送邮件。 |
| Git检查 | status、diff --check、ls-files -u、只读merge-tree | 阶段开始干净；无工作区冲突条目；diff空白检查通过；Main集成存在下列8个预测文本冲突。 |

Backend结果已完整写出后Jest提示未关闭异步句柄。仅停止了带本轮唯一outputFile参数的测试进程；未使用forceExit、未跳过/删除测试，也未把进程清理算作测试通过。Docker daemon不可用，5432没有监听服务，未连接真实/生产数据库。

## 全部38项Web失败与具体原因

下列每一项均在修改前、阶段开始以及修复后的完整测试中同样失败。测试mock或断言与已有代码不一致，并不证明对应真实业务已验证正确；需要原负责人确认后修正测试/实现。未擅自修改这些测试或业务代码。

| # | 文件 | 完整测试名称 | 具体原因 | 归因 |
| --- | --- | --- | --- | --- |
| 1 | `Bookings.test.tsx` | recalculates role-specific totals and paginates only the customers bookings | supportApi mock 缺少 customerActivityNotifications | 基线同样失败 |
| 2 | `Bookings.test.tsx` | never carries the previous account list into a failed refresh for another account | supportApi mock 缺少 customerActivityNotifications | 基线同样失败 |
| 3 | `Bookings.test.tsx` | keeps a booking visible when its historical request is no longer available | supportApi mock 缺少 providerActivityNotifications | 基线同样失败 |
| 4 | `Bookings.test.tsx` | does not automatically refresh bookings when the browser regains focus | supportApi mock 缺少 customerActivityNotifications | 基线同样失败 |
| 5 | `Bookings.test.tsx` | keeps history on a failed list refresh and distinguishes it from no bookings | supportApi mock 缺少 customerActivityNotifications | 基线同样失败 |
| 6 | `Bookings.test.tsx` | finds only the provider side of a mixed dual-role list | supportApi mock 缺少 providerActivityNotifications | 基线同样失败 |
| 7 | `CustomerRequestsPage.test.tsx` | filters the complete request list by the existing backend status query | 调用断言落后：期望3个参数，实际为 (1,10,undefined,'booked') | 基线同样失败 |
| 8 | `MessagesPage.test.tsx` | Messages workspace shows one navigation entry for a dual-role account and no read receipt | supportApi mock 缺少 customerActivityNotifications | 基线同样失败 |
| 9 | `MessagesPage.test.tsx` | Messages workspace keeps the legacy new-conversation route by opening a reusable conversation | supportApi mock 缺少 customerActivityNotifications | 基线同样失败 |
| 10 | `MessagesPage.test.tsx` | Messages workspace keeps text after uncertain delivery and never automatically retries | supportApi mock 缺少 customerActivityNotifications | 基线同样失败 |
| 11 | `MessagesPage.test.tsx` | Messages workspace prevents duplicate clicks and merges confirmed sends with later refreshes | supportApi mock 缺少 customerActivityNotifications | 基线同样失败 |
| 12 | `MessagesPage.test.tsx` | Messages workspace retains messages when refresh fails and offers retry | supportApi mock 缺少 customerActivityNotifications | 基线同样失败 |
| 13 | `MessagesPage.test.tsx` | Messages workspace ignores a late response from the previous conversation | supportApi mock 缺少 customerActivityNotifications | 基线同样失败 |
| 14 | `MessagesPage.test.tsx` | Messages workspace distinguishes denied access from an empty message history | supportApi mock 缺少 customerActivityNotifications | 基线同样失败 |
| 15 | `MessagesPage.test.tsx` | Messages workspace provider can reply to an existing customer conversation | supportApi mock 缺少 customerActivityNotifications | 基线同样失败 |
| 16 | `MessagesPage.test.tsx` | Messages workspace clears private messages on account logout | supportApi mock 缺少 customerActivityNotifications | 基线同样失败 |
| 17 | `MessagesPage.test.tsx` | Messages workspace keeps provider messages separate from personal enquiries and unrelated providers | supportApi mock 缺少 customerActivityNotifications | 基线同样失败 |
| 18 | `MessagesPage.test.tsx` | Messages workspace shows an incoming-message empty state rather than customer-side conversations | supportApi mock 缺少 customerActivityNotifications | 基线同样失败 |
| 19 | `MessagesPage.test.tsx` | Messages workspace shows only personal enquiries for a customer-only account without fetching a provider profile | supportApi mock 缺少 customerActivityNotifications | 基线同样失败 |
| 20 | `MessagesPage.test.tsx` | Messages workspace requires an explicit workspace switch for a customer conversation opened on the provider side | supportApi mock 缺少 customerActivityNotifications | 基线同样失败 |
| 21 | `MessagesPage.test.tsx` | Messages workspace opens incoming messages with the customer as the conversation partner | supportApi mock 缺少 customerActivityNotifications | 基线同样失败 |
| 22 | `MessagesPage.test.tsx` | Messages workspace shows dots only for conversations with unread message notifications | supportApi mock 缺少 customerActivityNotifications | 基线同样失败 |
| 23 | `MessagesPage.test.tsx` | Messages workspace clears only successfully read notifications when a conversation opens | supportApi mock 缺少 customerActivityNotifications | 基线同样失败 |
| 24 | `MessagesPage.test.tsx` | Messages workspace clears the navigation dot after the last unread conversation is opened | supportApi mock 缺少 customerActivityNotifications | 基线同样失败 |
| 25 | `MessagesPage.test.tsx` | Messages workspace keeps the dot when marking a notification read fails | supportApi mock 缺少 customerActivityNotifications | 基线同样失败 |
| 26 | `CustomerActivityHeader.test.tsx` | links the activity tabs to existing routes from /customer/requests | 缺少 AuthProvider 包装 | 基线同样失败 |
| 27 | `CustomerActivityHeader.test.tsx` | links the activity tabs to existing routes from /customer/bookings | 缺少 AuthProvider 包装 | 基线同样失败 |
| 28 | `Layout.test.tsx` | shows customer navigation for a customer-only account | supportApi mock 缺少 customerActivityNotifications | 基线同样失败 |
| 29 | `Layout.test.tsx` | keeps My Activity active on /customer/requests/request-1 | supportApi mock 缺少 customerActivityNotifications | 基线同样失败 |
| 30 | `Layout.test.tsx` | keeps My Activity active on /customer/bookings/booking-1 | supportApi mock 缺少 customerActivityNotifications | 基线同样失败 |
| 31 | `Layout.test.tsx` | shows provider navigation only for a dual-role account | supportApi mock 缺少 providerUnreadMessageNotifications | 基线同样失败 |
| 32 | `Layout.test.tsx` | marks My Jobs active on /provider/requests | supportApi mock 缺少 providerUnreadMessageNotifications | 基线同样失败 |
| 33 | `Layout.test.tsx` | marks My Jobs active on /provider/requests/request-1 | supportApi mock 缺少 providerUnreadMessageNotifications | 基线同样失败 |
| 34 | `Layout.test.tsx` | marks My Jobs active on /provider/bookings | supportApi mock 缺少 providerUnreadMessageNotifications | 基线同样失败 |
| 35 | `Layout.test.tsx` | marks My Jobs active on /provider/bookings/booking-1 | supportApi mock 缺少 providerUnreadMessageNotifications | 基线同样失败 |
| 36 | `Layout.test.tsx` | never offers a provider switch to an independent customer-only account | supportApi mock 缺少 customerActivityNotifications | 基线同样失败 |
| 37 | `Layout.test.tsx` | never renders a workspace switch after an account changes | supportApi mock 缺少 customerActivityNotifications | 基线同样失败 |
| 38 | `Layout.test.tsx` | shows a Messages dot when an unread message notification exists | supportApi mock 缺少 customerActivityNotifications | 基线同样失败 |

## Mobile两项类型错误

1. `mobile/src/hooks/useAiConversation.ts:4`，TS2307：直接导入`expo-modules-core`，当前依赖布局不能解析该模块；需AI/依赖负责人确认直接依赖声明，不能靠删除导入/屏蔽错误处理。
2. `mobile/src/styles/index.ts:104`，TS2345：`wave.animationName`不属于当前React Native的ViewStyle/TextStyle/ImageStyle；需样式负责人确认平台隔离或动画实现。
两项均在父提交同一套依赖下复现。本阶段没有修改这两个文件、依赖声明或类型检查标准。Mobile Web额外失败源于`app/(tabs)/payment-result.tsx`导入`@stripe/stripe-react-native`，最终触达`react-native/Libraries/Utilities/codegenNativeComponent`；父提交也复现。未替换支付实现。

## 后端集成失败明细

完整499项失败名称及根因保存在 [backend-failures.csv](backend-failures.csv)。以下按文件汇总；这批是基础设施阻塞，不应当报告为499个已证实业务缺陷。Week13提交对backend的diff为空，因此并非成员3改动了后端导致这些连接错误。

| 文件 | 报错测试数 | 根因 |
| --- | --- | --- |
| `admin-customer.integration.test.js` | 9 | PostgreSQL连接拒绝，初始化未完成 |
| `admin-provider.integration.test.js` | 7 | PostgreSQL连接拒绝，初始化未完成 |
| `ai-v3.integration.test.js` | 17 | PostgreSQL连接拒绝，初始化未完成 |
| `auth-accounts.integration.test.js` | 39 | PostgreSQL连接拒绝，初始化未完成 |
| `backend-api-v1.integration.test.js` | 35 | PostgreSQL连接拒绝，初始化未完成 |
| `booking-availability.integration.test.js` | 24 | PostgreSQL连接拒绝，初始化未完成 |
| `chat-client.integration.test.js` | 10 | PostgreSQL连接拒绝，初始化未完成 |
| `conversation-list-sort.integration.test.js` | 6 | PostgreSQL连接拒绝，初始化未完成 |
| `credential.integration.test.js` | 17 | PostgreSQL连接拒绝，初始化未完成 |
| `customer-reference-request.integration.test.js` | 21 | PostgreSQL连接拒绝，初始化未完成 |
| `location-resolution.integration.test.js` | 4 | PostgreSQL连接拒绝，初始化未完成 |
| `portfolio.integration.test.js` | 12 | PostgreSQL连接拒绝，初始化未完成 |
| `provider-ai-v3-snapshot.integration.test.js` | 1 | PostgreSQL连接拒绝，初始化未完成 |
| `provider-alternative.integration.test.js` | 49 | PostgreSQL连接拒绝，初始化未完成 |
| `provider-avatar.integration.test.js` | 6 | PostgreSQL连接拒绝，初始化未完成 |
| `provider-business-details.integration.test.js` | 1 | PostgreSQL连接拒绝，初始化未完成 |
| `provider-business-resubmission.integration.test.js` | 1 | PostgreSQL连接拒绝，初始化未完成 |
| `provider-favorites-snapshot.integration.test.js` | 1 | PostgreSQL连接拒绝，初始化未完成 |
| `provider-verification-list-snapshot.integration.test.js` | 1 | PostgreSQL连接拒绝，初始化未完成 |
| `provider-verification.integration.test.js` | 7 | PostgreSQL连接拒绝，初始化未完成 |
| `realtime.integration.test.js` | 21 | PostgreSQL连接拒绝，初始化未完成 |
| `request-attachment.integration.test.js` | 36 | PostgreSQL连接拒绝，初始化未完成 |
| `review-analysis.integration.test.js` | 29 | PostgreSQL连接拒绝，初始化未完成 |
| `reviews.integration.test.js` | 40 | PostgreSQL连接拒绝，初始化未完成 |
| `search.repository.test.js` | 37 | PostgreSQL连接拒绝，初始化未完成 |
| `service-request-targeting.integration.test.js` | 56 | PostgreSQL连接拒绝，初始化未完成 |
| `trust-score.integration.test.js` | 6 | PostgreSQL连接拒绝，初始化未完成 |
| `user-avatar.integration.test.js` | 6 | PostgreSQL连接拒绝，初始化未完成 |

## 本阶段已修复的问题

- 空搜索结果仍输出`FAQPage.mainEntity=[]`：改为有可展示问题时才输出，清空搜索后恢复。
- 两端支持邮箱接受带百分号编码控制字符/邮件头分隔的错误配置：拒绝这些字符，保留常用加号邮箱和已有HTTPS优先规则。
- 两项均先通过新增测试复现失败，再修复至通过；没有改任何既有业务测试。

## 实际文件清单

### 已有Week13提交（29个文件，含1个文档）

这些是此前开发范围，不是本阶段重新修改的29个文件。

- `docs/week13-frontend.md`
- `frontend/.env.example`
- `frontend/index.html`
- `frontend/src/App.tsx`
- `frontend/src/components/Layout.tsx`
- `frontend/src/components/LoadingScreen.tsx`
- `frontend/src/components/PageMetadata.tsx`
- `frontend/src/content/help.ts`
- `frontend/src/help.css`
- `frontend/src/lib/analytics.ts`
- `frontend/src/lib/publicConfiguration.test.ts`
- `frontend/src/lib/seo.ts`
- `frontend/src/lib/supportContact.ts`
- `frontend/src/main.tsx`
- `frontend/src/pages/HelpCenterPage.test.tsx`
- `frontend/src/pages/HelpCenterPage.tsx`
- `frontend/src/pages/LandingPage.test.tsx`
- `frontend/src/pages/LandingPage.tsx`
- `frontend/src/ux.css`
- `frontend/vite.config.ts`
- `mobile/.env.example`
- `mobile/app/_layout.tsx`
- `mobile/app/help.tsx`
- `mobile/src/components/Buttons.tsx`
- `mobile/src/content/help.ts`
- `mobile/src/screens/CustomerProfileScreen.tsx`
- `mobile/src/screens/HelpCenterScreen.tsx`
- `mobile/src/screens/provider/ProviderProfileScreen.tsx`
- `mobile/src/utils/supportContact.ts`

### 本阶段未提交修改（5个现有代码/测试文件 + 2个新增报告文件）

- `frontend/src/pages/HelpCenterPage.tsx`：空结果schema修复。
- `frontend/src/pages/HelpCenterPage.test.tsx`：新增空结果schema回归。
- `frontend/src/lib/supportContact.ts`：支持邮箱配置校验修复。
- `mobile/src/utils/supportContact.ts`：同步同一修复。
- `frontend/src/lib/publicConfiguration.test.ts`：覆盖Web/Mobile邮箱边界回归。
- `docs/week13-stage5/REPORT_CN.md`：本报告。
- `docs/week13-stage5/backend-failures.csv`：499项环境失败的完整清单。

没有新增运行依赖、修改package.json/已有锁文件、后端接口、数据库、认证/角色/支付状态逻辑。临时浏览器工具和构建/测试证据在系统临时目录，不属于项目依赖。

## 重复实现、API和其他成员影响

- `/help`和`/faq`分别注册一次，共用HelpCenterPage，未发现新增重复路由；帮助入口只增加导航。
- 两端静态内容和supportContact函数有有意镜像，避免跨应用打包边界改造。内容一致性测试以及两端函数的同一回归测试防止漂移；无额外重复组件系统。
- 本轮29文件的API层、backend和package.json diff为空。Mobile资料页重试沿用`providerApi.workspace()`，退出仍沿用原logout；新增捕获错误/加载反馈不改变业务状态机。
- `Layout`、`App`、`main`等共享入口对所有角色有影响，需要集成后重新验收。Main已引入翻译/语言切换等内容，不能用frontend版本覆盖Main版本。
- 当前没有其他成员未提交改动；此结论仅针对检查时状态，不能保证未来并行编辑无冲突。

## Main集成风险（只读检查，未解决）

引用：Main=`d2c61e6`，frontend=`384ecc8`；共同祖先`adba052`；Main独有40个提交、frontend独有4个提交。`git merge-tree <共同祖先> main HEAD`只输出预览，没有执行merge、改分支或写入冲突到工作区。

| 预测发生文本冲突的文件 | 是否属于成员3本轮29文件 |
| --- | --- |
| `frontend/src/components/Layout.tsx` | 是 |
| `frontend/src/components/LoadingScreen.tsx` | 是 |
| `frontend/src/components/booking/BookingRequestForm.tsx` | 否，来自此前分支改动 |
| `frontend/src/components/search/ServiceDetailModal.tsx` | 否，来自此前分支改动 |
| `frontend/src/pages/AdminPages.tsx` | 否，来自此前分支改动 |
| `frontend/src/pages/LandingPage.test.tsx` | 是 |
| `frontend/src/pages/LandingPage.tsx` | 是 |
| `frontend/src/utils/quoteRequest.ts` | 否，来自此前分支改动 |

另外`App.tsx`、`main.tsx`也在双方修改文件交集中；预览没有文本冲突不代表语义/路由/翻译集成正确。上述冲突均已报告，未擅自解决。本阶段5个修复/测试文件不在上述8个冲突文件中。

## 尚未完成与外部支持

- 由原负责人确认38项Web测试mock/参数断言和2项Mobile类型错误；修复后全量回归。
- 启动隔离PostgreSQL环境，使用专用测试数据库/账号重跑完整后端集成，以及客户请求→报价→预约→支付/评价、服务商工作台、消息和会话失效联调。
- 提供真实`VITE_SITE_URL`、可选`VITE_OG_IMAGE_URL`、`VITE_SUPPORT_URL/EMAIL`和`EXPO_PUBLIC_SUPPORT_URL/EMAIL`；确认真实支持渠道可达/收信。测试中的example.test值仅存在于临时隔离构建，不是正式配置。
- 确认统计平台和实际Tracking ID并接适配器；当前本地CustomEvent不是已上线Analytics。无配置时安全运行已验证。
- Android/iOS真机、屏幕阅读器、放大文字/横屏、软键盘、邮件应用、原生支付和权限行为仍需验收；本机无adb，Windows无Xcode，未完成APK/AAB/IPA构建或模拟器验证。
- SPA的非JS抓取器仍只能看到入口Landing metadata；帮助页独立静态分享卡片需未来确定预渲染/部署策略。
- 现有Web锁文件未同步、Mobile未提交锁文件，测试使用同一套现有依赖保证比较公平，但不能声称已验证干净机器的冻结依赖安装。
- 8个预测冲突必须由相关成员确认方案后再处理；合并完成后重新执行所有检查，当前不能直接合入Main。

## 下一步建议

可以在你确认后把本阶段5个局部修复/测试及2个报告文件提交到当前frontend分支，便于审阅和留存证据。此建议不等于建议现在合并Main。本阶段没有创建提交、Push、Merge或PR，等待你的下一步确认。
