import { useEffect, useState, type FormEvent } from "react";
import { useTranslation } from "react-i18next";
import { Link, useNavigate, useParams } from "react-router-dom";
import { providerApi } from "../api/provider";
import type { Category, ServiceDescriptionDraft, ServiceStatus } from "../types/api";
import { categoryLabel } from "../utils/category";
import { userMessageText, type UserMessage } from "../utils/errors";
import { focusFirstInvalid, invalidFieldProps, type FieldErrors } from "../utils/formValidation";
import { FieldError } from "../components/FieldError";

type ServiceField = "categoryId" | "title" | "description" | "price";
const SERVICE_FIELD_IDS: Record<ServiceField, string> = {
  categoryId: "service-category",
  title: "service-title",
  description: "service-description",
  price: "service-price",
};

function isValidPrice(value: string) {
  const amount = Number(value);
  if (value.trim() === "" || !Number.isFinite(amount) || amount < 0) return false;
  return Math.abs(Math.round(amount * 100) - amount * 100) < 1e-6;
}

function validateService(form: Record<ServiceField, string>): FieldErrors<ServiceField> {
  const errors: FieldErrors<ServiceField> = {};
  if (!form.categoryId) errors.categoryId = { key: "errors.field.categoryId" };
  if (form.title.trim().length < 2) errors.title = { key: "errors.field.title" };
  if (!form.description.trim()) errors.description = { key: "errors.field.description" };
  if (!isValidPrice(form.price)) errors.price = { key: "errors.field.priceMinor" };
  return errors;
}

import { PricingDeclarationEditor } from "../components/quotes/PricingDeclarationEditor";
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
    skills: "",
    status: "active" as ServiceStatus,
  });
  const [busy, setBusy] = useState(false),
    [generating, setGenerating] = useState(false),
    [descriptionDraft, setDescriptionDraft] = useState<ServiceDescriptionDraft | null>(null),
    [error, setError] = useState<UserMessage | null>(null),
    [fieldErrors, setFieldErrors] = useState<FieldErrors<ServiceField>>({});
  const change = (field: ServiceField, value: string) => {
    setForm((current) => ({ ...current, [field]: value }));
    setFieldErrors((current) => ({ ...current, [field]: undefined }));
  };
  useEffect(() => {
    providerApi
      .listCategories()
      .then((r) => setCategories(r.categories))
      .catch((e) => setError({ error: e }));
    if (id)
      providerApi
        .getService(id)
        .then(({ service: s }) =>
          setForm({
            categoryId: s.categoryId,
            title: s.title,
            description: s.description,
            price: (s.priceMinor / 100).toFixed(2),
            skills: s.skills.join(", "),
            status: s.status,
          }),
        )
        .catch((e) => setError({ error: e }));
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
        priceMinor: Math.round(Number(form.price) * 100),
        currency: "TRY",
        skills,
        status: form.status,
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
              {t("providerWorkspace.serviceForm.price")}
              <input
                {...invalidFieldProps(SERVICE_FIELD_IDS.price, fieldErrors.price)}
                type="number"
                min="0"
                step="0.01"
                value={form.price}
                onChange={(e) => change("price", e.target.value)}
                placeholder={t("providerWorkspace.serviceForm.pricePlaceholder")}
                required
              />
              <span className="hint">{t("providerWorkspace.serviceForm.priceHint")}</span>
            </label>
            <FieldError inputId={SERVICE_FIELD_IDS.price} error={fieldErrors.price} />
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
              <button className="primary" disabled={busy}>
                {busy ? t("providerWorkspace.common.saving") : t("providerWorkspace.serviceForm.save")}
              </button>
            </div>
          </form>
        </section>
        {id && <PricingDeclarationEditor kind="service" id={id} />}
      </div>
    </main>
  );
}
