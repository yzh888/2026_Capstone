import { useEffect, useState, type FormEvent } from "react";
import { useTranslation } from "react-i18next";
import { Link, useNavigate, useParams } from "react-router-dom";
import { providerApi } from "../api/provider";
import type { Category, ServiceStatus } from "../types/api";
import { categoryLabel } from "../utils/category";
import { userMessageText, type UserMessage } from "../utils/errors";
export function ProviderServiceFormPage() {
  const { t } = useTranslation();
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
    [error, setError] = useState<UserMessage | null>(null);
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
    setBusy(true);
    setError(null);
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
          <form className="business-form" onSubmit={submit}>
            <label>
              {t("providerWorkspace.serviceForm.category")}
              <select
                value={form.categoryId}
                onChange={(e) =>
                  setForm({ ...form, categoryId: e.target.value })
                }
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
            <label>
              {t("providerWorkspace.serviceForm.serviceName")}
              <input
                minLength={2}
                maxLength={160}
                value={form.title}
                onChange={(e) => setForm({ ...form, title: e.target.value })}
                placeholder={t("providerWorkspace.serviceForm.serviceNamePlaceholder")}
                required
              />
            </label>
            <label>
              {t("providerWorkspace.serviceForm.description")}
              <textarea
                rows={5}
                maxLength={5000}
                value={form.description}
                onChange={(e) =>
                  setForm({ ...form, description: e.target.value })
                }
                required
              />
            </label>
            <label>
              {t("providerWorkspace.serviceForm.price")}
              <input
                type="number"
                min="0"
                step="0.01"
                value={form.price}
                onChange={(e) => setForm({ ...form, price: e.target.value })}
                placeholder={t("providerWorkspace.serviceForm.pricePlaceholder")}
                required
              />
              <span className="hint">{t("providerWorkspace.serviceForm.priceHint")}</span>
            </label>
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
      </div>
    </main>
  );
}
