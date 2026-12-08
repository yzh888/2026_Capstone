# 2026_Capstone  # WorkShop AI — AI-Driven Local Services Marketplace

> University of Sydney · COMP5703 Capstone Project (Semester 2, 2026) · 8-person team with an industry client

WorkShop AI is a multi-category local services marketplace (cleaning, electrical, plumbing, locksmith and more) designed for the Turkish market. Customers describe what they need in natural language; the platform parses the request, recommends and ranks suitable providers, and supports the full journey from quote to booking, payment, real-time chat and reviews. It ships as a **mobile app**, a **web app** and a **web admin console**, backed by a Node.js API and Python AI services.

> This repository is a personal archive mirrored from the team's university GitHub Enterprise repository, with the full commit history and all branches.

---

## ✨ Key Features

- **Natural-language service requests** — free-text requests are parsed into structured jobs (category, location, time window)
- **AI provider recommendation & ranking** — candidate providers are scored and ranked (Top-K) by a dedicated ranking service
- **Quotes & AI-assisted pricing** — providers send quotes; pricing suggestions support the quoting flow
- **Booking & availability** — availability validation, time-conflict checks, cancellation and rescheduling with a 24-hour cut-off
- **Payments** — Stripe checkout (Visa / Mastercard) with refund support
- **Notifications** — booking, quote, reminder, review and payment notifications (polling + WebSocket hybrid)
- **Real-time chat** between customers and providers (Socket.IO)
- **Reviews & ratings** — five-dimension ratings, NLP review analysis and fake-review detection, provider trust score
- **Auth & security** — Google Sign-In, JWT access/refresh tokens, 2FA (TOTP), rate limiting, Helmet
- **Admin console** — customer management, account suspend / resume
- **Internationalisation** — i18n across web and mobile

## 🧱 Tech Stack

| Layer | Technologies |
|---|---|
| Mobile | React Native, Expo (Expo Router), Stripe React Native, Google Sign-In |
| Web / Admin | React, React Router, i18next, Stripe.js, Socket.IO client |
| Backend API | Node.js, Express, PostgreSQL 16, Zod, Socket.IO, Stripe, OpenAPI / Swagger |
| AI services | Python, FastAPI, OpenAI API, hybrid semantic search, ranking engine, review NLP |
| DevOps | Docker, Docker Compose, Nginx reverse proxy (HTTPS), Azure Ubuntu VM |

## 🗺️ Architecture

```
 Mobile app (Expo) ─┐
 Web app (React) ───┼──► Backend API (Express, /api/v1) ──► PostgreSQL
 Admin console ─────┘          │        │
                               │        └──► Stripe (payments / refunds)
                               ▼
                AI services (FastAPI)
                ├─ request parsing & semantic recommendation  (ai-service)
                ├─ provider ranking & pricing                 (AI_Ranking_V2)
                └─ review NLP & fake-review detection         (AI_Review_NLP)
```

## 📁 Repository Structure

```
.
├── WorkShop-AI/
│   ├── backend/          # Express API, migrations, seeds, Docker Compose
│   ├── frontend/         # React web app + admin console
│   ├── mobile/           # React Native / Expo app
│   ├── chat-client/      # Real-time chat test client
│   ├── AI_Ranking_V2/    # Provider ranking & pricing engine (Python)
│   ├── AI_Review_NLP/    # Review analysis & fake-review detection (Python)
│   └── docs/             # Proposal, ERD
└── ai-service/           # Request parsing & semantic recommendation (FastAPI)
```

## 👤 My Role — Zihao (Hanser) Yan, Backend Lead

- Led the backend and owned the **Docker / local development environment** for the whole team
- Built **Booking & Availability**: booking creation and status flow, availability validation, time-conflict checks, 24-hour cancellation rules, tests and API docs
- Designed and built the **Notification System**: notification data model, seven notification types, booking / review reminders, moved from polling to a polling + WebSocket hybrid
- Built **Reviews & Ratings core**: review submission and queries, five-dimension rating summaries, permissions, API tests
- Implemented **Stripe payment and refund APIs** (sandbox, Visa / Mastercard)
- Implemented the original **Google Sign-In / OAuth** flow
- Integrated the backend with the team's **AI agent, ranking and pricing services**
- **Deployed the full system** on an Azure Ubuntu VM: Docker Compose (API + PostgreSQL + AI services), web build served behind an Nginx reverse proxy with HTTPS

## 🚀 Running Locally (Backend)

```bash
cd WorkShop-AI/backend
cp .env.example .env        # fill in your own keys
docker compose up --build
```

- API: `http://localhost:3001/api/v1`
- Swagger UI: `http://localhost:3001/api-docs`
- PostgreSQL: `localhost:5433` (migrations and seeds run on container start)

See each sub-folder's README for the web, mobile and AI services.

## 👥 Team

Built by an 8-person team for COMP5703 at the University of Sydney, in collaboration with an industry client.


# WorkShop AI — Customer Booking & Payment Flow / 顾客下单付款流程截图

Demo scenario: Sydney customer Isla Roberts books Pipeline Plumbing Co. to fix a running toilet cistern (A$150) and pays through Stripe.
Screenshots were taken with the demo dataset; the payment uses Stripe test mode.

演示场景：Sydney 顾客 Isla Roberts 预约 Pipeline Plumbing Co.（马桶水箱漏水维修，A$150），用 Stripe 付款。
截图来自演示数据，付款为 Stripe 测试模式。

## Customer / 顾客端

### 1. Search for services / 搜索服务
![Search for services](images/01-customer-search.png)

### 2. Search results / 搜索结果
![Search results](images/18-customer-search-results.png)

### 3. AI Assistant / AI 助手
![AI Assistant](images/19-customer-ai-assistant-en.png)

### 4. AI Assistant in Turkish / AI 助手（土耳其语界面）
![AI Assistant - Turkish](images/20-customer-ai-assistant-tr.png)

### 5. My requests / 我的请求
![My requests](images/02-customer-requests.png)

### 6. My bookings (before payment) / 我的预约（付款前）
![Bookings before payment](images/03-customer-bookings-before-payment.png)

### 7. Booking details (confirmed, awaiting payment) / 预约详情（已确认，待付款）
![Booking details - unpaid](images/04-customer-booking-detail-unpaid.png)

### 8. Secure payment page / 安全付款页
![Payment page](images/05-customer-payment-form.png)

### 9. Entering card details / 填写银行卡
![Card details entered](images/06-customer-payment-form-filled.png)

### 10. Payment successful, with confetti / 付款成功（礼花动画）
![Payment success confetti](images/07-customer-payment-success-celebration.png)

### 11. Payment complete / 付款完成
![Payment complete](images/08-customer-payment-success.png)

### 12. Booking details after payment / 付款后的预约详情
![Booking details - paid](images/09-customer-booking-detail-paid.png)

### 13. My bookings (after payment) / 我的预约（付款后）
![Bookings after payment](images/10-customer-bookings-after-payment.png)

### 14. A completed booking / 已完成的预约
![Completed booking](images/11-customer-booking-detail-completed.png)

## Provider (Pipeline Plumbing Co.) / 服务商端

### 15. Provider dashboard / 服务商首页
![Provider dashboard](images/12-provider-dashboard.png)

### 16. Incoming requests / 收到的请求
![Provider requests](images/13-provider-requests.png)

### 17. Provider bookings / 服务商的预约
![Provider bookings](images/14-provider-bookings.png)

### 18. Paid booking as seen by the provider / 服务商看到的已付款预约
![Provider booking details](images/15-provider-booking-detail-paid.png)

## Admin / 管理员端

### 19. Admin dashboard / 管理后台
![Admin dashboard](images/16-admin-dashboard.png)

### 20. Payment records / 付款记录
![Payment records](images/17-admin-payments.png)
