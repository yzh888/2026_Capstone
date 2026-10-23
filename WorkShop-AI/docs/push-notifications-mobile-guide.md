# 手机系统推送通知 V1：移动端对接说明

后端通过 Expo Push Service 发送系统推送。App 内通知列表（`GET /notifications`）、已读状态、聊天和提醒的用法都不变，推送只是额外提醒用户“有新通知”。

> 当前状态：后端逻辑已经用模拟的 Expo 服务和隔离测试库验证过，**还没有在真实手机上测试过推送**。

## 1. 后端开关

推送默认关闭（`PUSH_NOTIFICATIONS_ENABLED=false`）。关闭时：

- 设备接口照常可用，响应里的 `pushEnabled` 是 `false`；
- 后端不会创建推送任务，也不会启动推送 worker；
- App 内通知不受影响。

其他配置项见 `backend/.env.example` 里的 `PUSH_*` 和 `EXPO_ACCESS_TOKEN`。

## 2. 设备编号 installationId

- 第一次启动时生成一个随机 UUID（例如 `Crypto.randomUUID()`），保存在 SecureStore 里，之后一直用它。
- 不要使用手机号、邮箱、IMEI 或广告 ID。
- 卸载后重新安装会生成新的 installationId。旧记录会在新记录用同一个 token 登记时自动停用。

## 3. 接口

所有接口都需要 `Authorization: Bearer <accessToken>`。

### 登记或更新

在以下时机调用：登录成功后、App 启动且已登录时、Expo token 变化时（`addPushTokenListener`）。重复调用不会出问题。

```http
PUT /api/v1/push-devices/6f1c2b9e-3a4d-4e5f-9a8b-7c6d5e4f3a2b
Content-Type: application/json

{ "platform": "ios", "pushToken": "ExponentPushToken[xxxxxxxxxxxxxxxxxxxxxx]" }
```

```json
201 Created（第一次登记）/ 200 OK（再次登记或更新）
{
  "device": {
    "installationId": "6f1c2b9e-3a4d-4e5f-9a8b-7c6d5e4f3a2b",
    "platform": "ios",
    "pushTokenPreview": "ExponentPushToken[...xxxx]",
    "lastRegisteredAt": "2026-10-19T12:00:00.000Z",
    "createdAt": "2026-10-19T12:00:00.000Z"
  },
  "pushEnabled": true
}
```

- `platform` 只能是 `ios` 或 `android`。
- `pushToken` 必须是 `ExponentPushToken[...]` 或 `ExpoPushToken[...]` 格式。
- 响应不会返回完整的 token。
- 同一台手机换账号登录后，用新账号再调用一次这个接口即可。旧账号还没发出的推送会被取消，不会再发到这台手机。
- 返回 `409 PUSH_DEVICE_CONFLICT` 时，稍后重试一次。

### 退出登录前解绑

```http
DELETE /api/v1/push-devices/6f1c2b9e-3a4d-4e5f-9a8b-7c6d5e4f3a2b
→ 204 No Content
```

请在清除登录状态**之前**调用（因为需要 access token）。重复调用也返回 204。如果 access token 已经过期，先刷新再调用；就算解绑失败，下一个账号登录后重新登记时，这台设备也会转到新账号。

### 查看自己的设备

```http
GET /api/v1/push-devices
→ 200 { "devices": [ ... ], "pushEnabled": true }
```

## 4. 推送内容

锁屏上只显示通用文案，不会出现聊天正文、姓名、地址或金额，例如：

| 通知类型 | 标题 | 正文 |
| --- | --- | --- |
| message_received, request_information_requested | New message | You have a new message. Open WorkShop AI to read it. |
| quote_* | Quote update | There is an update on a quote. Open WorkShop AI for details. |
| booking_* | Booking update | There is an update on one of your bookings. |
| booking_reminder | Upcoming booking | You have a booking coming up soon. |
| payment_succeeded | Payment update | There is an update on a payment. |

`data` 字段只包含下面这些内容：

```json
{
  "v": 1,
  "notificationId": "…uuid…",
  "type": "message_received",
  "target": "conversation",
  "conversationId": "…uuid…"
}
```

可能出现的 id 只有：`conversationId`、`requestId`、`quoteId`、`bookingId`、`paymentId`、`referenceRequestId`，而且一定是 UUID。payload 里不会有任何 URL。

## 5. 点击后的跳转约定

| target | 打开的页面 | 用到的 id |
| --- | --- | --- |
| `conversation` | 聊天页面 | `conversationId` |
| `service_request` | 服务请求或报价页面 | `requestId`（有时还带 `quoteId`） |
| `booking` | 预订详情 | `bookingId` |
| `reference_request` | 客户推荐请求 | `referenceRequestId` |
| `notifications` | 通知列表（兜底） | 无 |

移动端处理要求：

1. 只认上表里的 `target`。遇到不认识的值，或者对应 id 缺失，就打开通知列表。不要把 payload 里的任何字段当作 URL 打开。
2. 如果用户没有登录，先进入登录页，登录后再跳转。
3. 页面内容一律通过已有的鉴权接口加载（例如 `GET /conversations/:id/messages`）。如果后端返回 403 或 404，就显示通知列表。
4. 可以调用 `PATCH /notifications/{notificationId}/read` 标记已读。已读通知如果还没推送，后端就不会再推送。

## 6. 移动端或真实平台还需要完成的事

- 安装并配置 `expo-notifications`，申请通知权限，用 `getExpoPushTokenAsync({ projectId })` 获取 token，并在 Android 上创建默认通知 channel。
- iOS 推送需要 Apple 开发者会员和 APNs 配置（EAS credentials），Android 需要 FCM 配置。这次都没有做。
- 用真机验证：收到推送、点击跳转、换账号后旧账号不再收到推送、退出登录后不再收到推送。
- 如果 Expo 项目开启了 “Enhanced security for push notifications”，需要在服务器环境里配置 `EXPO_ACCESS_TOKEN`（不要提交到 git）。
- Expo 返回 ok ticket 只表示 Expo 收到了请求；receipt 返回 ok 只表示消息已经交给 Apple 或 Google。这两者都不代表手机一定显示了通知。
