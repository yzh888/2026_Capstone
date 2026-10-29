# Week 10 Demand Forecasting MVP

The provider workspace now exposes a short-term demand forecast backed by the
checked-in Gaziantep GİKOM 2024–2025 aggregate proxy. The feature is designed
for demonstration and workflow validation; it is not presented as WorkShop
customer demand.

## Flow

1. `ai-service` loads the privacy-safe daily aggregate CSV once.
2. `GET /ai/demand-forecast/catalogue` lists supported categories and districts.
3. `GET /ai/demand-forecast` returns a 7, 14 or 30 day seasonal-weekday estimate.
4. The Node backend proxies the result through authenticated
   `/api/v1/ai-demand` endpoints for provider and admin roles.
5. Providers can open `/provider/demand-forecast` to select a supported input
   and inspect the estimate, observed range and proxy-data notice.

The baseline averages the same weekday across the previous four weeks. It is
deterministic and intentionally easy to audit. Locksmith and home-appliance
repair are not exposed because the source contains no defensible observations
for those categories. When enough marketplace history exists, the proxy should
be replaced or recalibrated using service requests and completed bookings.
