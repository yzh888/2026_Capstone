import { useEffect, useState, type FormEvent } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { providerApi } from "../api/provider";
import type { Category, ServiceStatus } from "../types/api";
import { messageForError } from "../utils/errors";
export function ProviderServiceFormPage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const [categories, setCategories] = useState<Category[]>([]);
  const [form, setForm] = useState({
    categoryId: "",
    title: "",
    description: "",
    pricingType: "starting",
    price: "",
    duration: "",
    skills: "",
    status: "active" as ServiceStatus,
  });
  const [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  useEffect(() => {
    providerApi
      .listCategories()
      .then((r) => setCategories(r.categories))
      .catch((e) => setError(messageForError(e)));
    if (id)
      providerApi
        .getService(id)
        .then(({ service: s }) =>
          setForm({
            categoryId: s.categoryId,
            title: s.title,
            description: s.description,
            pricingType: "starting",
            price: (s.priceMinor / 100).toFixed(2),
            duration:
              s.skills
                .find((item) => item.startsWith("Duration: "))
                ?.replace("Duration: ", "") || "",
            skills: s.skills
              .filter((item) => !item.startsWith("Duration: "))
              .join(", "),
            status: s.status,
          }),
        )
        .catch((e) => setError(messageForError(e)));
  }, [id]);
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      const skills = form.skills
        .split(",")
        .map((x) => x.trim())
        .filter(Boolean);
      if (form.duration.trim())
        skills.push(`Duration: ${form.duration.trim()}`);
      const payload = {
        categoryId: form.categoryId,
        title: form.title.trim(),
        description: form.description.trim(),
        priceMinor: Math.round(Number(form.price) * 100),
        currency: "AUD",
        skills,
        status: form.status,
      };
      if (id) await providerApi.updateService(id, payload);
      else await providerApi.createService(payload);
      navigate("/provider/services");
    } catch (x) {
      setError(messageForError(x));
    } finally {
      setBusy(false);
    }
  };
  return (
    <main className="business-page">
      <div className="narrow-shell">
        <Link className="back-link" to="/provider/services">
          ← Back to services
        </Link>
        <section className="business-card form-card">
          <p className="business-kicker">Service listing</p>
          <h1>{id ? "Edit service" : "Add a service"}</h1>
          <p>Give customers a clear description and starting price.</p>
          <form className="business-form" onSubmit={submit}>
            <label>
              Category
              <select
                value={form.categoryId}
                onChange={(e) =>
                  setForm({ ...form, categoryId: e.target.value })
                }
                required
              >
                <option value="">Select a category</option>
                {categories.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Service name
              <input
                minLength={2}
                maxLength={160}
                value={form.title}
                onChange={(e) => setForm({ ...form, title: e.target.value })}
                placeholder="e.g. Emergency electrician"
                required
              />
            </label>
            <label>
              Description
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
            <div className="form-two">
              <label>
                Pricing type
                <select
                  value={form.pricingType}
                  onChange={(e) =>
                    setForm({ ...form, pricingType: e.target.value })
                  }
                >
                  <option value="fixed">Fixed</option>
                  <option value="hourly">Hourly</option>
                  <option value="starting">Starting from</option>
                </select>
              </label>
              <label>
                Price (AUD)
                <input
                  type="number"
                  min="0"
                  step="0.01"
                  value={form.price}
                  onChange={(e) => setForm({ ...form, price: e.target.value })}
                  required
                />
              </label>
            </div>
            <label>
              Estimated duration
              <input
                value={form.duration}
                onChange={(e) => setForm({ ...form, duration: e.target.value })}
                placeholder="e.g. 1–2 hours"
              />
            </label>
            <label>
              Skills <span className="hint">Separate with commas</span>
              <input
                value={form.skills}
                onChange={(e) => setForm({ ...form, skills: e.target.value })}
                placeholder="Repairs, Installation"
              />
            </label>
            <label>
              Listing status
              <select
                value={form.status}
                onChange={(e) =>
                  setForm({ ...form, status: e.target.value as ServiceStatus })
                }
              >
                <option value="active">Active</option>
                <option value="draft">Draft</option>
                <option value="inactive">Inactive</option>
              </select>
            </label>
            {error && <p className="error">{error}</p>}
            <div className="form-actions">
              <Link className="secondary-action" to="/provider/services">
                Cancel
              </Link>
              <button className="primary" disabled={busy}>
                {busy ? "Saving…" : "Save service"}
              </button>
            </div>
          </form>
        </section>
      </div>
    </main>
  );
}
