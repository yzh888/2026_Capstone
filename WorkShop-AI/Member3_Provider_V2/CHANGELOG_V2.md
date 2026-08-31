# Member 3 Provider V2.0 — Change Log

Compared with the previous package, V2.0 changes the following:

1. Adds Turkey-specific provider commercial status: `non_merchant`, `esnaf`, `tacir`.
2. Adds `provider_business_details` as a private one-to-one provider extension.
3. Adds proposed `users.phone_verified_at`.
4. Adds restricted tax office, tax number, MERSİS, KEP and registered-address references.
5. Keeps MERSİS/KEP conditional rather than universally required at DB level.
6. Interprets existing `locations.city` as Turkish `İl` and `locations.district` as `İlçe` for TR data.
7. Adds `Mahalle` and detailed NVI address components.
8. Reframes `smartphone` from persona fact to evidence-supported `mobile_first` UX strategy.
9. Adds TÜİK 2026 and June 2026 Armut evidence for digital/mobile/response-speed design.
10. Changes credential file field from `document_url` to restricted `document_storage_key`.
11. Adds Turkey-oriented credential code/label catalogue.
12. Adds `turkey_reference_data.json` to keep Turkish UI labels separate from program identifiers.
13. Adds `turkey_market_sources.md` for fact-to-design traceability.
14. Keeps `provider_erd_current.mmd` unchanged because it represents the group's implemented Database V1.
