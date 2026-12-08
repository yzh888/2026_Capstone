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
