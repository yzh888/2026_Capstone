# Turkey Market Research Traceability — Member 3 Provider V2.0

Research checked on 31 August 2026. This file records **what the source supports** and **what design decision was derived from it**. It is not legal advice.

## 1. Armut — Kullanıcı Sözleşmesi

Source: https://info.armut.com/kullanici-sozlesmesi

Supported observations:

- Armut defines a service provider broadly as a person, organisation or legal entity that creates a professional profile.
- Provider-profile onboarding may request name/brand/title, contact details, tax office and tax number, plus applicable permit, licence, diploma, service-authorisation, trade-registry, chamber-registration documents and references.
- Current terms distinguish providers who are `tacir/esnaf` from those who are not.
- For the `tacir/esnaf` branch, the terms reference a trade/business/registered-brand identifier, KEP, tax number for `esnaf` or MERSİS number for `tacir`, registered/main address and verified-phone information.
- For the non-`tacir/esnaf` branch, the terms reference name/surname, residence province, main address and verified-phone information.

Design impact:

- Add `commercial_status = non_merchant | esnaf | tacir`.
- Add a private `provider_business_details` table.
- Reserve KEP, tax and MERSİS data only for applicable onboarding/verification logic.
- Do not put those identifiers in the public `providers` table.

## 2. Armut Provider Help — matched opportunities

Source: https://armuttr.zendesk.com/hc/tr/articles/28350764956060-Hizmet-arayan-bir-m%C3%BC%C5%9Fteriye-nas%C4%B1l-ula%C5%9Fabilirim-Talep-ilanlar%C4%B1na-nas%C4%B1l-ula%C5%9Fabilirim

Published: 22 June 2026.

Supported observations:

- Customer requests are matched to suitable providers.
- Opportunities are delivered through Armut mobile applications and email.
- Requests are not simply displayed as a fully open list.
- A request can close after approximately four providers send offers.

Design impact:

- Provider UX should emphasise notifications, concise request detail and rapid quotation.
- Mobile-first is reasonable as a product strategy when combined with broader Turkish digital-usage evidence.

## 3. Armut Provider Help — quote response time

Source: https://armuttr.zendesk.com/hc/tr/articles/28353068182044-Bir-i%C5%9F-f%C4%B1rsat%C4%B1na-teklif-vermek-i%C3%A7in-ne-kadar-s%C3%BCrem-var

Published: 22 June 2026.

Supported observation:

- Armut reports that offers arriving in the first 60 minutes have a much higher probability of selection than offers arriving on the second day.

Design impact:

- Response speed is a meaningful provider-side UX factor.

## 4. TÜİK — Household ICT Usage Survey 2026

Source: https://veriportali.tuik.gov.tr/tr/press/58006/metadata

Published: 5 August 2026.

Supported observations:

- Internet usage among people aged 16–74 reached 92.3% in 2026.
- WhatsApp usage reached 90.0%.

Design impact:

- Strong population-level support for digital/mobile-friendly interaction patterns.
- This source does **not** measure smartphone preference specifically among plumbers, electricians or other providers. Therefore the persona uses `mobile_first` as an evidence-supported design assumption, not a provider-demographic fact.

## 5. NVI — Adres Kayıt Sistemi / Address Standard

Sources:

- https://www.nvi.gov.tr/kayseri/aks-adres-kayit-sistemi
- https://nvi.gov.tr/kurumlar/nvi.gov.tr/mevzuat/nufusmevzuat/yonerge/AdresKayitSistemiUygulamaYonergesi.pdf

Supported observations:

The official address standard includes components such as:

- İl
- İlçe
- Köy / Belde where applicable
- Mahalle
- Meydan / Bulvar / Cadde / Sokak / Küme Evler
- Site / Blok
- Dış Kapı No
- İç Kapı No
- Posta Kodu
- fixed/address identification number

Design impact:

- Existing `locations.city` is interpreted as `İl` for Turkish records and `locations.district` as `İlçe`.
- Add `neighborhood` and optional detailed components rather than relying only on a free-text address.
- Public service areas should generally stop at area-level data; exact registered/private addresses remain restricted.

## 6. Türkiye Ministry of Trade — MERSİS

Sources:

- https://ticaret.gov.tr/ic-ticaret/ticaret-sicili/merkezi-sicil-kayit-sistemi-mersis
- https://ticaret.gov.tr/ic-ticaret/sikca-sorulan-sorular/ticaret-sicili

Supported observations:

- MERSİS is Türkiye's central registry information system for companies/commercial enterprises.
- Ministry FAQ describes the MERSİS number as a 16-digit unique identifier for trade-registry-registered companies and commercial enterprises.

Design impact:

- `mersis_number` is represented as a restricted optional 16-digit field for the applicable provider branch.

## 7. BTK — KEP

Sources:

- https://www.btk.gov.tr/kayitli-elektronik-posta-genel-bilgi
- https://btk.gov.tr/kep-e-iliskin-sikca-sorulan-sorular

Supported observations:

- KEP is a legally valid and technically secure registered electronic-mail system.
- BTK's KEP rules do not mean every person universally must hold a KEP account; other legal/sector rules can create obligations.

Design impact:

- Store `kep_address` as a nullable restricted field and let final provider-verification policy decide when it is required.
- Do not hard-code a universal KEP requirement in the database merely because the field exists.

## 8. Armut Privacy Policy — provider data categories

Source: https://info.armut.com/gizlilik

Supported observations:

Armut's current provider privacy information lists provider-related data categories including identity, contact, MERSİS, KEP, tax, address/postal, professional-experience and service-performance information.

Design impact:

- Reinforces the need to separate marketplace/public profile data from restricted onboarding/compliance data.

## Evidence classification used by V2.0

- **Official fact:** TÜİK, NVI, Ministry of Trade, BTK.
- **Incumbent marketplace observation:** Armut workflow/onboarding.
- **Product design assumption:** WorkShop AI mobile-first provider UX, derived from the above evidence.

This separation prevents the design document from presenting a product assumption as if it were a Turkish national statistic or legal rule.
