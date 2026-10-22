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
    price: "",
    skills: "",
    status: "active" as ServiceStatus,
  });
  const [busy, setBusy] = useState(false),
    [generating, setGenerating] = useState(false),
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
            price: (s.priceMinor / 100).toFixed(2),
            skills: s.skills.join(", "),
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
      setError(messageForError(x));
    } finally {
      setBusy(false);
    }
  };
  const generateDescription = async () => {
    const category = categories.find((item) => item.id === form.categoryId);
    if (!category || form.title.trim().length < 2) {
      setError("Choose a category and enter a service name before generating a description.");
      return;
    }
    setGenerating(true);
    setError("");
    try {
      const skills = form.skills.split(",").map((item) => item.trim()).filter(Boolean);
      const { draft } = await providerApi.generateServiceDescription({
        categoryName: category.name,
        title: form.title.trim(),
        skills,
        serviceDetails: form.description.trim() || undefined,
        tone: "professional",
        language: "en",
      });
      setForm((current) => ({ ...current, description: draft.description }));
    } catch (x) {
      setError(messageForError(x));
    } finally {
      setGenerating(false);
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
            <div className="description-field">
              <span className="description-label-row">
                <label htmlFor="service-description">Description</label>
                <button
                  className="ai-generate-action"
                  type="button"
                  disabled={busy || generating}
                  onClick={generateDescription}
                >
                  {generating ? "Generating…" : "Generate with AI"}
                </button>
              </span>
              <textarea
                id="service-description"
                rows={5}
                maxLength={5000}
                value={form.description}
                onChange={(e) =>
                  setForm({ ...form, description: e.target.value })
                }
                required
              />
              <span className="hint">AI creates an editable draft from the category, service name and skills. Check it before saving.</span>
            </div>
            <label>
              Price (TRY)
              <input
                type="number"
                min="0"
                step="0.01"
                value={form.price}
                onChange={(e) => setForm({ ...form, price: e.target.value })}
                placeholder="e.g. 1500"
                required
              />
              <span className="hint">Prices are stored and displayed in Turkish lira (₺).</span>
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
