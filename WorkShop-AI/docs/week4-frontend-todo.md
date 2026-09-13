# Week 4 前端后续代办

本清单以客户文件 `WorkShop AI.pdf` 为需求依据。以下项目不包含在本次前端调整中。

## 待办

- 接通公开 Provider Profile 的 `Request quote` 和 `Message`，完成会话列表/历史消息页面，并在 Provider Dashboard 展示真实客户请求。搜索详情窗口已可创建会话并发送第一条消息。
- 将 Availability 与 Booking 数据组合，自动显示 `Available`、`Unavailable` 和 `Booked`；评估 Google Calendar、Apple Calendar 等外部日历同步。
- 数据契约稳定后，评估增加公开资料聚合接口，一次返回 Provider、Services、Service Areas、Availability、Credentials、Portfolio 和 Reviews，进一步减少公开页面请求次数。

## 扩展建议

- 如果客户确认需要 `Pricing Type` 和 `Estimated Duration`，先由后端和数据库增加正式字段，再恢复到前端服务表单；不要写入 `skills` 代替。
- 补充 Provider 身份、地址和证书审核流程，包括待审核、已认证、需修改和过期状态。
- 为 Week 4 各页面增加更完整的自动化测试和端到端验收测试。
