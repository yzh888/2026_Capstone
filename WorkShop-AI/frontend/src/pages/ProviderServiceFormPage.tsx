import { useEffect, useState, type FormEvent } from "react";
import { useTranslation } from "react-i18next";
import { Link, useNavigate, useParams } from "react-router-dom";
import { providerApi } from "../api/provider";
import type { Category, ServiceDescriptionDraft, ServicePricingInput, ServiceStatus } from "../types/api";
import { categoryLabel } from "../utils/category";
import { userMessageText, type UserMessage } from "../utils/errors";
import { focusFirstInvalid, invalidFieldProps, type FieldErrors } from "../utils/formValidation";
import { FieldError } from "../components/FieldError";
import { SUPPORTED_CURRENCIES, isSupportedCurrency, regionCurrency } from "../utils/currencies";
import { currencyFractionDigits, majorToMinorUnits } from "../utils/quoteRequest";

type ServiceField = "categoryId" | "title" | "description" | "price";
const SERVICE_FIELD_IDS: Record<ServiceField, string> = {
  categoryId: "service-category",
  title: "service-title",
  description: "service-description",
  price: "service-price",
};

// The price is typed in major units and stored in the currency's minor units
// (cents for TRY/AUD, none for JPY/KRW), so the allowed decimals follow the currency.
function priceDigitsFor(currency: string) {
  return currencyFractionDigits(currency) ?? 2;
}

function priceToMinor(value: string, currency: string) {
  return majorToMinorUnits(value, priceDigitsFor(currency));
}

function minorToPriceInput(priceMinor: number, currency: string) {
  const digits = priceDigitsFor(currency);
  return (priceMinor / 10 ** digits).toFixed(digits);
}

function validateService(form: Record<ServiceField | "currency", string>): FieldErrors<ServiceField> {
  const errors: FieldErrors<ServiceField> = {};
  if (!form.categoryId) errors.categoryId = { key: "errors.field.categoryId" };
  if (form.title.trim().length < 2) errors.title = { key: "errors.field.title" };
  if (!form.description.trim()) errors.description = { key: "errors.field.description" };
  if (priceToMinor(form.price, form.currency) === null) errors.price = { key: "errors.field.priceMinor" };
  return errors;
}

const DEFAULT_PRICING: ServicePricingInput = {
  priceKind: "fixed",
  unit: "job",
  inclusions: { labor: true, materials: false, tax: true, travel: true },
};

const PRICE_BASIS_OPTIONS = [
  { value: "fixed-job", priceKind: "fixed", unit: "job" },
  { value: "rate-hour", priceKind: "rate", unit: "hour" },
  { value: "rate-item", priceKind: "rate", unit: "item" },
  { value: "rate-square-metre", priceKind: "rate", unit: "square_metre" },
  { value: "starting-job", priceKind: "starting", unit: "job" },
] as const satisfies ReadonlyArray<{
  value: string;
  priceKind: ServicePricingInput["priceKind"];
  unit: ServicePricingInput["unit"];
}>;

export function ProviderServiceFormPage() {
  const { t, i18n } = useTranslation();
  const { id } = useParams();
  const navigate = useNavigate();
  const [categories, setCategories] = useState<Category[]>([]);
  const [form, setForm] = useState({
    categoryId: "",
    title: "",
    description: "",
    price: "",
    currency: regionCurrency() as string,
    skills: "",
    status: "active" as ServiceStatus,
  });
  const [busy, setBusy] = useState(false),
    [pricingLoading, setPricingLoading] = useState(Boolean(id)),
    [generating, setGenerating] = useState(false),
    [descriptionDraft, setDescriptionDraft] = useState<ServiceDescriptionDraft | null>(null),
    [error, setError] = useState<UserMessage | null>(null),
    [fieldErrors, setFieldErrors] = useState<FieldErrors<ServiceField>>({});
  const [pricing, setPricing] = useState<ServicePricingInput>(() => structuredClone(DEFAULT_PRICING));
  const change = (field: ServiceField, value: string) => {
    setForm((current) => ({ ...current, [field]: value }));
    setFieldErrors((current) => ({ ...current, [field]: undefined }));
  };
  // A listing loaded with a code outside the supported list keeps it selectable.
  const currencyOptions: string[] = isSupportedCurrency(form.currency)
    ? [...SUPPORTED_CURRENCIES]
    : [form.currency, ...SUPPORTED_CURRENCIES];
  const priceDigits = priceDigitsFor(form.currency);
  useEffect(() => {
    providerApi
      .listCategories()
      .then((r) => setCategories(r.categories))
      .catch((e) => setError({ error: e }));
    if (id) {
      Promise.all([providerApi.getService(id), providerApi.getServicePricing(id)])
        .then(([{ service: s }, { pricing: declaration }]) => {
          setForm({
            categoryId: s.categoryId,
            title: s.title,
            description: s.description,
            price: minorToPriceInput(s.priceMinor, s.currency),
            currency: s.currency,
            skills: s.skills.join(", "),
            status: s.status,
          });
          if (declaration.details) {
            setPricing({
              priceKind: declaration.details.basis.price_kind,
              unit: declaration.details.basis.unit,
              inclusions: Object.fromEntries(
                Object.entries(declaration.details.scope.inclusions)
                  .map(([key, value]) => [key, value === "included"]),
              ) as ServicePricingInput["inclusions"],
            });
          }
        })
        .catch((e) => setError({ error: e }))
        .finally(() => setPricingLoading(false));
    }
  }, [id]);
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    const errors = validateService(form);
    setFieldErrors(errors);
    if (Object.keys(errors).length) {
      focusFirstInvalid(SERVICE_FIELD_IDS, errors);
      return;
    }
    setBusy(true);
    try {
      const skills = form.skills
        .split(",")
        .map((x) => x.trim())
        .filter(Boolean);
      const payload = {
        categoryId: form.categoryId,
        title: form.title.trim(),
        description: form.description.trim(),
        priceMinor: priceToMinor(form.price, form.currency)!,
        currency: form.currency,
        skills,
        status: form.status,
        pricing,
      };
      if (id) await providerApi.updateService(id, payload);
      else await providerApi.createService(payload);
      navigate("/provider/services");
    } catch (x) {
      setError({ error: x });
    } finally {
      setBusy(false);
    }
  };
  const generateDescription = async () => {
    const category = categories.find((item) => item.id === form.categoryId);
    if (!category || form.title.trim().length < 2) {
      setError({ key: "providerWorkspace.serviceForm.generateMissingInput" });
      return;
    }
    setGenerating(true);
    setError(null);
    try {
      const skills = form.skills.split(",").map((item) => item.trim()).filter(Boolean);
      const { draft } = await providerApi.generateServiceDescription({
        categoryName: category.name,
        title: form.title.trim(),
        skills,
        serviceDetails: form.description.trim() || undefined,
        tone: "professional",
        language: i18n.resolvedLanguage?.startsWith("tr") ? "tr" : "en",
      });
      setDescriptionDraft(draft);
    } catch (x) {
      setError({ error: x });
    } finally {
      setGenerating(false);
    }
  };
  return (
    <main className="business-page">
      <div className="narrow-shell">
        <Link className="back-link" to="/provider/services">
          {t("providerWorkspace.serviceForm.back")}
        </Link>
        <section className="business-card form-card">
          <p className="business-kicker">{t("providerWorkspace.serviceForm.kicker")}</p>
          <h1>{id ? t("providerWorkspace.serviceForm.editTitle") : t("providerWorkspace.serviceForm.addTitle")}</h1>
          <p>{t("providerWorkspace.serviceForm.intro")}</p>
          <form className="business-form" onSubmit={submit} noValidate>
            <label>
              {t("providerWorkspace.serviceForm.category")}
              <select
                {...invalidFieldProps(SERVICE_FIELD_IDS.categoryId, fieldErrors.categoryId)}
                value={form.categoryId}
                onChange={(e) => change("categoryId", e.target.value)}
                required
              >
                <option value="">{t("providerWorkspace.serviceForm.selectCategory")}</option>
                {categories.map((c) => (
                  <option key={c.id} value={c.id}>
                    {categoryLabel(c.name, c.slug)}
                  </option>
                ))}
              </select>
            </label>
            <FieldError inputId={SERVICE_FIELD_IDS.categoryId} error={fieldErrors.categoryId} />
            <label>
              {t("providerWorkspace.serviceForm.serviceName")}
              <input
                {...invalidFieldProps(SERVICE_FIELD_IDS.title, fieldErrors.title)}
                minLength={2}
                maxLength={160}
                value={form.title}
                onChange={(e) => change("title", e.target.value)}
                placeholder={t("providerWorkspace.serviceForm.serviceNamePlaceholder")}
                required
              />
            </label>
            <FieldError inputId={SERVICE_FIELD_IDS.title} error={fieldErrors.title} />
            <label>
              {t("providerWorkspace.serviceForm.description")}
              <textarea
                {...invalidFieldProps(SERVICE_FIELD_IDS.description, fieldErrors.description)}
                rows={5}
                maxLength={5000}
                value={form.description}
                onChange={(e) => change("description", e.target.value)}
                required
              />
            </label>
            <button
              className="secondary-action ai-generate-action"
              type="button"
              disabled={busy || generating}
              onClick={generateDescription}
            >
              {generating
                ? t("providerWorkspace.serviceForm.generating")
                : descriptionDraft
                  ? t("providerWorkspace.serviceForm.regenerateDescription")
                  : t("providerWorkspace.serviceForm.generateDescription")}
            </button>
            <p className="hint">{t("providerWorkspace.serviceForm.generateHint")}</p>
            {descriptionDraft ? (
              <section className="ai-description-draft" aria-live="polite">
                <h2>{t("providerWorkspace.serviceForm.draftTitle")}</h2>
                <p>{descriptionDraft.description}</p>
                <div className="button-row">
                  <button
                    className="primary"
                    type="button"
                    onClick={() => {
                      change("description", descriptionDraft.description);
                      setDescriptionDraft(null);
                    }}
                  >
                    {t("providerWorkspace.serviceForm.useDraft")}
                  </button>
                  <button className="secondary-action" type="button" onClick={() => setDescriptionDraft(null)}>
                    {t("providerWorkspace.serviceForm.discardDraft")}
                  </button>
                </div>
              </section>
            ) : null}
            <FieldError inputId={SERVICE_FIELD_IDS.description} error={fieldErrors.description} />
            <label>
              {t("providerWorkspace.serviceForm.currency")}
              <select
                id="service-currency"
                value={form.currency}
                onChange={(e) => {
                  const currency = e.target.value;
                  setForm((current) => ({ ...current, currency }));
                  setFieldErrors((current) => ({ ...current, price: undefined }));
                }}
              >
                {currencyOptions.map((code) => (
                  <option key={code} value={code}>{code}</option>
                ))}
              </select>
            </label>
            <label>
              {t("providerWorkspace.serviceForm.price", { currency: form.currency })}
              <input
                {...invalidFieldProps(SERVICE_FIELD_IDS.price, fieldErrors.price)}
                type="number"
                min="0"
                step={priceDigits ? (1 / 10 ** priceDigits).toFixed(priceDigits) : "1"}
                value={form.price}
                onChange={(e) => change("price", e.target.value)}
                placeholder={t("providerWorkspace.serviceForm.pricePlaceholder")}
                required
              />
              <span className="hint">{t("providerWorkspace.serviceForm.priceHint")}</span>
            </label>
            <FieldError inputId={SERVICE_FIELD_IDS.price} error={fieldErrors.price} />
            <details className="service-pricing-details">
              <summary>{t("providerWorkspace.serviceForm.priceDetails")}</summary>
              <p className="hint">{t("providerWorkspace.serviceForm.priceDetailsHint")}</p>
              <label>
                {t("providerWorkspace.serviceForm.priceBasis")}
                <select
                  value={`${pricing.priceKind}-${pricing.unit}`}
                  onChange={(event) => {
                    const selected = PRICE_BASIS_OPTIONS.find((option) => option.value === event.target.value)!;
                    setPricing((current) => ({ ...current, priceKind: selected.priceKind, unit: selected.unit }));
                  }}
                >
                  {PRICE_BASIS_OPTIONS.map((option) => (
                    <option key={option.value} value={option.value}>
                      {t(`providerWorkspace.serviceForm.priceBasisOptions.${option.value}`)}
                    </option>
                  ))}
                </select>
              </label>
              <fieldset>
                <legend>{t("providerWorkspace.serviceForm.priceIncludes")}</legend>
                {(["labor", "materials", "tax", "travel"] as const).map((item) => (
                  <label className="service-pricing-inclusion" key={item}>
                    <input
                      type="checkbox"
                      checked={pricing.inclusions[item]}
                      onChange={(event) => setPricing((current) => ({
                        ...current,
                        inclusions: { ...current.inclusions, [item]: event.target.checked },
                      }))}
                    />
                    {t(`providerWorkspace.serviceForm.inclusions.${item}`)}
                  </label>
                ))}
              </fieldset>
            </details>
            <label>
              {t("providerWorkspace.serviceForm.skills")} <span className="hint">{t("providerWorkspace.serviceForm.skillsHint")}</span>
              <input
                value={form.skills}
                onChange={(e) => setForm({ ...form, skills: e.target.value })}
                placeholder={t("providerWorkspace.serviceForm.skillsPlaceholder")}
              />
            </label>
            <label>
              {t("providerWorkspace.serviceForm.listingStatus")}
              <select
                value={form.status}
                onChange={(e) =>
                  setForm({ ...form, status: e.target.value as ServiceStatus })
                }
              >
                <option value="active">{t("providerWorkspace.serviceStatus.active")}</option>
                <option value="draft">{t("providerWorkspace.serviceStatus.draft")}</option>
                <option value="inactive">{t("providerWorkspace.serviceStatus.inactive")}</option>
              </select>
            </label>
            {error && <p className="error">{userMessageText(error)}</p>}
            <div className="form-actions">
              <Link className="secondary-action" to="/provider/services">
                {t("providerWorkspace.serviceForm.cancel")}
              </Link>
              <button className="primary" disabled={busy || pricingLoading}>
                {busy ? t("providerWorkspace.common.saving") : t("providerWorkspace.serviceForm.save")}
              </button>
            </div>
          </form>
        </section>
      </div>
    </main>
  );
}
