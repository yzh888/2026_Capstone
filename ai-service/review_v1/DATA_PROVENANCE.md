# Labelled-data investigation and experimental fallback

Date: 2026-10-19. No customer data, scraping, private services, credential access
or paid API calls. No dataset or weights are redistributed.

| Candidate | Labels, size and provenance inspected | Access/licence outcome |
|---|---|---|
| Deceptive Opinion Spam Corpus | Primary negative-review paper: 400 crowd-instructed deceptive negatives and 400 assumed truthful web reviews, 20 Chicago hotels. Assumed truthful reviews are not gold-standard verified. Full v1.4 archive inventory/licence not independently verified. | myleott.com/op_spam_v1.4.zip returned HTTP 403; Cornell archive URL failed with URLError. No TLS bypass. Mirror permissions unestablished; mirrors unused. |
| YelpCHI | Author: 67,395 reviews, 201 Chicago hotels/restaurants, 38,063 reviewers. Recommended/filtered proxy labels, not verified fraud. | Author requires email for labelled download. No approved package or redistribution permission obtained; no email sent. |
| YelpNYC | Author: 359,052 reviews, 923 NYC restaurants, 160,225 reviewers. Same imperfect filter-label interpretation. | Author requires email for labelled download. No approved package or redistribution permission obtained; no email sent. |

Primary sources: [original negative corpus study](https://www.cs.cornell.edu/info/people/cardie/papers/NAACL13-Negative.pdf),
[YelpCHI author](https://shebuti.com/yelpchi-dataset/),
[YelpNYC author](https://shebuti.com/yelpnyc-dataset/).
Paper publication permissions or a mirror's code licence do not establish a
corpus redistribution licence. This is the access/permission outcome of this
run, not a claim these datasets never can be obtained legally.

All candidates mismatch Turkish local services in language, domain, time and
label meaning. Yelp filter labels are proxy supervision; instructed hotel
deception is not verified WorkShop marketplace fraud. Published results do not
transfer to this service or the present rules.

The user expressly authorized a conservative nonconstant heuristic when no
usable labelled package was accessible. This delivery uses owned hand-authored
rules/weights, not TF-IDF/Logistic Regression. No training or train/validation/test
split occurred. Fraud accuracy, precision, recall, FPR, confusion matrix and
held-out threshold sensitivity are NOT VERIFIED / N/A, never manufactured from
synthetic fixtures. Fixtures assert signal behavior only.

Future trained work needs permissions, integrity hashes, exact label semantics,
duplicate detection and group separation by reviewer/provider where metadata
permits. Freeze preprocessing/seeds, choose thresholds on validation only and
evaluate held-out data with group/domain leakage checks. That work and
production acceptance are outside this bounded heuristic delivery.
