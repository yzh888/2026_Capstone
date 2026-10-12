import { useEffect, useState, type ChangeEvent, type FormEvent } from "react";
import { Link } from "react-router-dom";
import { providerApi } from "../api/provider";
import { userApi } from "../api/user";
import { useAuth } from "../auth/AuthContext";
import type { Credential, PortfolioItem, ProviderProfile } from "../types/api";
import { messageForError } from "../utils/errors";
type AreaDraft = {
  key: string;
  id?: string;
  city: string;
  district: string;
  radius: number;
};
const MAX_UPLOAD_BYTES = 5 * 1024 * 1024;
const IMAGE_TYPES = ["image/jpeg", "image/png", "image/webp"];

function uploadValidationMessage(file: File, kind: "avatar" | "credential" | "portfolio") {
  const allowedTypes = kind === "credential" ? [...IMAGE_TYPES, "application/pdf"] : IMAGE_TYPES;
  if (!allowedTypes.includes(file.type)) {
    return kind === "credential"
      ? "Choose a PDF, JPEG, PNG or WebP certificate file."
      : "Choose a JPEG, PNG or WebP image.";
  }
  if (file.size > MAX_UPLOAD_BYTES) return "The selected file is larger than 5 MB.";
  return "";
}

export function EditProviderProfilePage({ accountMode = false, embedded = false, onProviderLoaded }: { accountMode?: boolean; embedded?: boolean; onProviderLoaded?: (provider: ProviderProfile) => void }) {
  const auth = useAuth();
  const [provider, setProvider] = useState<ProviderProfile | null>(null);
  const [form, setForm] = useState({
    businessName: "",
    description: "",
    experience: "0",
    displayName: "",
    phone: "",
  });
  const [credentials, setCredentials] = useState<Credential[]>([]),
    [portfolio, setPortfolio] = useState<PortfolioItem[]>([]);
  const [areaForm, setAreaForm] = useState({
    city: "Istanbul",
    district: "",
    radius: "15",
  });
  const [areaDrafts, setAreaDrafts] = useState<AreaDraft[]>([]);
  const [deletedAreaIds, setDeletedAreaIds] = useState<string[]>([]);
  const [busy, setBusy] = useState(false),
    [message, setMessage] = useState(""),
    [error, setError] = useState("");
  const load = () =>
    providerApi
      .getCurrent()
      .then(async ({ provider: p }) => {
        setProvider(p);
        onProviderLoaded?.(p);
        setForm({
          businessName: p.businessName,
          description: p.profileDescription || "",
          experience: String(p.experienceYears),
          displayName: auth.user?.displayName || "",
          phone: auth.user?.phone || "",
        });
        const [a, l, c, po] = await Promise.all([
          providerApi.listServiceAreas(p.id),
          providerApi.listLocations(),
          providerApi.listCredentials(p.id),
          providerApi.listPortfolio(p.id),
        ]);
        setAreaDrafts(
          a.serviceAreas.flatMap((area) => {
            const location = l.locations.find(
              (item) => item.id === area.locationId,
            );
            return location
              ? [
                  {
                    key: area.id,
                    id: area.id,
                    city: location.city,
                    district: location.district || "",
                    radius: area.radiusKm,
                  },
                ]
              : [];
          }),
        );
        setDeletedAreaIds([]);
        setCredentials(c.credentials);
        setPortfolio(po.items);
      })
      .catch((e) => setError(messageForError(e)));
  useEffect(() => {
    void load();
  }, []);
  const addArea = () => {
    const city = areaForm.city.trim();
    const district = areaForm.district.trim();
    const radius = Number(areaForm.radius);
    if (!city || !Number.isFinite(radius) || radius <= 0) {
      setError("Enter a city and a valid travel radius.");
      return;
    }
    const duplicate = areaDrafts.some(
      (area) =>
        area.city.toLowerCase() === city.toLowerCase() &&
        area.district.toLowerCase() === district.toLowerCase(),
    );
    if (duplicate) {
      setError("This service area is already in the list.");
      return;
    }
    setAreaDrafts([
      ...areaDrafts,
      { key: crypto.randomUUID(), city, district, radius },
    ]);
    setAreaForm({ city: "Istanbul", district: "", radius: "15" });
    setError("");
  };
  const removeArea = (area: AreaDraft) => {
    setAreaDrafts(areaDrafts.filter((item) => item.key !== area.key));
    if (area.id) setDeletedAreaIds([...deletedAreaIds, area.id]);
  };
  const saveServiceAreas = async (currentProvider: ProviderProfile) => {
    await Promise.all(
      deletedAreaIds.map((id) => providerApi.deleteServiceArea(id)),
    );
    for (const area of areaDrafts.filter((item) => !item.id)) {
      const { location } = await providerApi.createLocation({
        countryCode: "TR",
        city: area.city,
        district: area.district || null,
      });
      await providerApi.createServiceArea(currentProvider.id, {
        locationId: location.id,
        radiusKm: area.radius,
      });
    }
  };
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError("");
    setMessage("");
    try {
      await Promise.all([
        providerApi.updateCurrent({
          businessName: form.businessName,
          profileDescription: form.description.trim() || undefined,
          experienceYears: Number(form.experience),
        }),
        userApi.updateProfile({
          displayName: form.displayName,
          phone: form.phone.trim() || null,
        }),
      ]);
      await saveServiceAreas(provider!);
      await auth.refresh();
      setMessage("Professional profile and service areas saved.");
      load();
    } catch (x) {
      setError(messageForError(x));
    } finally {
      setBusy(false);
    }
  };
  const upload = async (
    e: ChangeEvent<HTMLInputElement>,
    kind: "avatar" | "credential" | "portfolio",
  ) => {
    const file = e.target.files?.[0];
    if (!file || !provider) return;
    const validationMessage = uploadValidationMessage(file, kind);
    if (validationMessage) {
      setError(validationMessage);
      e.target.value = "";
      return;
    }
    setBusy(true);
    setError("");
    setMessage("");
    try {
      if (kind === "avatar") {
        const { provider: updatedProvider } = await providerApi.uploadAvatar(provider.id, file);
        setProvider(updatedProvider);
      } else if (kind === "credential") {
        const { credential } = await providerApi.uploadCredential(
          provider.id,
          file,
          file.name.replace(/\.[^.]+$/, ""),
        );
        setCredentials((current) => [credential, ...current]);
      } else {
        const { item } = await providerApi.uploadPortfolio(provider.id, file, "Recent project");
        setPortfolio((current) => [item, ...current]);
      }
      setMessage(
        kind === "avatar"
          ? "Profile photo updated."
          : kind === "credential"
            ? "Certificate uploaded for verification."
            : "Portfolio image added.",
      );
    } catch (x) {
      setError(messageForError(x));
    } finally {
      setBusy(false);
      e.target.value = "";
    }
  };
  if (!provider)
    return (
      <main className="business-page">
        <p>{error || "Loading professional profile…"}</p>
      </main>
    );
  return (
    <section className={embedded ? 'provider-account-section' : 'business-page'}>
      <div className="business-shell">
        {!accountMode && <section className="page-title-row">
          <div>
            <p className="business-kicker">{accountMode ? "Account" : "Business profile"}</p>
            <h1>{accountMode ? "Account & professional profile" : "Edit professional profile"}</h1>
            <p>Manage your account details and the information customers use to choose your service.</p>
          </div>
          <Link className="secondary-action" to={`/providers/${provider.id}`}>
            Preview public profile
          </Link>
        </section>}
        {error && <p className="error">{error}</p>}
        {message && <p className="success">{message}</p>}
        <form className="profile-editor" onSubmit={submit}>
          <section className="business-card editor-main">
            <h2>Account &amp; profile details</h2>
            <div className="avatar-editor">
              {provider.profileImageUrl ? (
                <img src={provider.profileImageUrl} alt="Provider" />
              ) : (
                <span>{form.businessName.slice(0, 2).toUpperCase()}</span>
              )}
              <div>
                <strong>Profile photo</strong>
                <p className="hint">JPEG, PNG or WebP, up to 5 MB.</p>
                <label className="upload-button">
                  Change photo
                  <input
                    type="file"
                    accept="image/jpeg,image/png,image/webp"
                    onChange={(e) => upload(e, "avatar")}
                  />
                </label>
              </div>
            </div>
            <div className="form-two">
              <label>
                Business name
                <input
                  value={form.businessName}
                  onChange={(e) =>
                    setForm({ ...form, businessName: e.target.value })
                  }
                  required
                />
              </label>
              <label>
                Display name
                <input
                  value={form.displayName}
                  onChange={(e) =>
                    setForm({ ...form, displayName: e.target.value })
                  }
                  required
                />
              </label>
            </div>
            <label>
              About me
              <textarea
                rows={6}
                value={form.description}
                onChange={(e) =>
                  setForm({ ...form, description: e.target.value })
                }
                placeholder="Describe your experience and the kind of work you do."
              />
            </label>
            <div className="form-two">
              <label>
                Years of experience
                <input
                  type="number"
                  min="0"
                  max="100"
                  value={form.experience}
                  onChange={(e) =>
                    setForm({ ...form, experience: e.target.value })
                  }
                />
              </label>
              <label>
                Phone
                <input
                  type="tel"
                  value={form.phone}
                  onChange={(e) => setForm({ ...form, phone: e.target.value })}
                />
              </label>
            </div>
          </section>
          <section className="business-card">
            <div className="card-heading">
              <div>
                <h2>Service areas</h2>
                <p>Add every area where customers can book your services.</p>
              </div>
            </div>
            <div className="inline-form">
              <label>
                City
                <input
                  required
                  value={areaForm.city}
                  onChange={(e) =>
                    setAreaForm({ ...areaForm, city: e.target.value })
                  }
                />
              </label>
              <label>
                District <span className="hint">Optional</span>
                <input
                  placeholder="e.g. Kadıköy"
                  value={areaForm.district}
                  onChange={(e) =>
                    setAreaForm({ ...areaForm, district: e.target.value })
                  }
                />
              </label>
              <label>
                Travel radius <span className="hint">km</span>
                <input
                  type="number"
                  min="1"
                  max="10000"
                  required
                  value={areaForm.radius}
                  onChange={(e) =>
                    setAreaForm({ ...areaForm, radius: e.target.value })
                  }
                />
              </label>
              <button type="button" className="secondary" onClick={addArea}>
                ＋ Add area
              </button>
            </div>
            <p className="hint">
              Add the area to the list, then use Save changes at the bottom.
            </p>
            {areaDrafts.length ? (
              <ul className="service-area-list">
                {areaDrafts.map((area) => (
                  <li key={area.key}>
                    <div>
                      <strong>
                        {area.city}
                        {area.district ? ` · ${area.district}` : ""}
                      </strong>
                      <span>Travel radius: {area.radius} km</span>
                    </div>
                    <button
                      type="button"
                      className="text-danger"
                      onClick={() => removeArea(area)}
                    >
                      Remove
                    </button>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="empty-copy">No service areas in this profile.</p>
            )}
          </section>
          <div className="profile-subgrid">
            <section className="business-card">
              <div className="card-heading">
                <div>
                  <h2>Certificates</h2>
                  <p>Qualifications and verification.</p>
                </div>
                <label className="upload-button">
                  ＋ Upload
                  <input
                    type="file"
                    accept=".pdf,image/*"
                    onChange={(e) => upload(e, "credential")}
                  />
                </label>
              </div>
              {credentials.length ? (
                <ul className="document-list">
                  {credentials.map((c) => (
                    <li key={c.id}>
                      <div>
                        <strong>
                          {c.credentialName || c.credentialTypeCode}
                        </strong>
                        <span>{c.originalFilename}</span>
                      </div>
                      <span className={`status-chip ${c.verificationStatus}`}>
                        {c.verificationStatus}
                      </span>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="empty-copy">No certificates uploaded.</p>
              )}
            </section>
            <section className="business-card">
              <div className="card-heading">
                <div>
                  <h2>Portfolio</h2>
                  <p>Show customers your work. JPEG, PNG or WebP, up to 5 MB.</p>
                </div>
                <label className="upload-button">
                  ＋ Add photo
                  <input
                    type="file"
                    accept="image/jpeg,image/png,image/webp"
                    onChange={(e) => upload(e, "portfolio")}
                  />
                </label>
              </div>
              <div className="portfolio-editor">
                {portfolio.map(
                  (i) =>
                    i.mediaUrl && (
                      <img
                        key={i.id}
                        src={i.mediaUrl}
                        alt={i.caption || "Portfolio item"}
                      />
                    ),
                )}
                {!portfolio.length && (
                  <p className="empty-copy">No portfolio photos added.</p>
                )}
              </div>
            </section>
          </div>
          <div className="sticky-save">
            <button className="primary" disabled={busy}>
              {busy ? "Saving…" : "Save changes"}
            </button>
          </div>
        </form>
      </div>
    </section>
  );
}
