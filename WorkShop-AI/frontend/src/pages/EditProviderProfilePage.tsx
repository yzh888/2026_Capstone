import { ProviderVerification, verificationCopy } from '../components/verification/ProviderVerification';
import { useEffect, useRef, useState, type ChangeEvent, type FormEvent } from "react";
import { Link } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { providerApi } from "../api/provider";
import { userApi } from "../api/user";
import { useAuth } from "../auth/AuthContext";
import { LocationAutocomplete } from "../components/search/LocationAutocomplete";
import type { Credential, LocationSuggestion, PortfolioItem, ProviderProfile, ServiceArea } from "../types/api";
import { userMessageText, type UserMessage } from "../utils/errors";
type AreaDraft = {
  key: string;
  id?: string;
  label: string;
  radius: number;
  // Present only for an area that is not saved yet.
  placeId?: string;
  selectionToken?: string;
};
type FieldName = "businessName" | "displayName" | "experience" | "location" | "radius";
// The backend accepts only these Geoapify result types as a public service area.
const SERVICE_AREA_RESULT_TYPES = ["city", "county", "district", "suburb"] as const;
type FieldErrors = Partial<Record<FieldName, string>>;
const MAX_UPLOAD_BYTES = 5 * 1024 * 1024;
const IMAGE_TYPES = ["image/jpeg", "image/png", "image/webp"];

function uploadValidationMessage(file: File, kind: "avatar" | "credential" | "portfolio"): UserMessage | null {
  const allowedTypes = kind === "credential" ? [...IMAGE_TYPES, "application/pdf"] : IMAGE_TYPES;
  if (!allowedTypes.includes(file.type)) {
    return kind === "credential"
      ? { key: "profile.upload.credentialType" }
      : { key: "profile.upload.imageType" };
  }
  if (file.size > MAX_UPLOAD_BYTES) return { key: "profile.upload.fileTooLarge" };
  return null;
}

function isIntegerInRange(value: string, min: number, max: number) {
  const number = Number(value);
  return Number.isInteger(number) && number >= min && number <= max;
}

function profileFieldErrors(form: { businessName: string; displayName: string; experience: string }): FieldErrors {
  const errors: FieldErrors = {};
  if (!form.businessName.trim()) errors.businessName = "profile.editor.validation.required";
  if (!form.displayName.trim()) errors.displayName = "profile.editor.validation.required";
  if (form.experience.trim() && !isIntegerInRange(form.experience, 0, 100)) {
    errors.experience = "profile.editor.validation.experienceRange";
  }
  return errors;
}

function areaLabel(area: ServiceArea) {
  const place = area.location;
  return place ? [place.district, place.city].filter(Boolean).join(", ") : "";
}

function areaFieldErrors(area: { location: LocationSuggestion | null; radius: string }): FieldErrors {
  const errors: FieldErrors = {};
  if (!area.location) errors.location = "profile.editor.validation.areaRequired";
  const radius = Number(area.radius);
  if (!area.radius.trim() || !Number.isFinite(radius) || radius <= 0 || radius > 10000) errors.radius = "profile.editor.validation.radiusRange";
  return errors;
}

// A number input reports unfinished text such as "-" or "1e" as an empty value, so the
// browser's badInput flag is checked as well.
function hasBadNumber(name: FieldName) {
  const input = document.getElementById(`provider-profile-${name}`) as HTMLInputElement | null;
  return Boolean(input?.validity.badInput);
}

function focusFirstError(names: FieldName[], errors: FieldErrors) {
  const first = names.find((name) => errors[name]);
  if (first) document.getElementById(`provider-profile-${first}`)?.focus();
}

export function EditProviderProfilePage({ accountMode = false, embedded = false, onProviderLoaded }: { accountMode?: boolean; embedded?: boolean; onProviderLoaded?: (provider: ProviderProfile) => void }) {
  const { t } = useTranslation();
  const auth = useAuth();
  const credentialTypeLabel = (code: string) =>
    t(`admin.credentialTypes.${code}` as never, { defaultValue: code.replace(/_/g, " ") }) as string;
  const [provider, setProvider] = useState<ProviderProfile | null>(null);
  const [form, setForm] = useState({
    businessName: "",
    description: "",
    experience: "0",
    displayName: "",
    phone: "",
  });
  const [verificationLocations, setVerificationLocations] = useState<import('../types/api').Location[]>([]);
  const [credentials, setCredentials] = useState<Credential[]>([]),
    [portfolio, setPortfolio] = useState<PortfolioItem[]>([]);
  const [areaForm, setAreaForm] = useState<{ location: LocationSuggestion | null; radius: string }>({
    location: null,
    radius: "15",
  });
  const [areaDrafts, setAreaDrafts] = useState<AreaDraft[]>([]);
  const [deletedAreaIds, setDeletedAreaIds] = useState<string[]>([]);
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});
  const fieldProps = (name: FieldName) => ({
    id: `provider-profile-${name}`,
    "aria-invalid": fieldErrors[name] ? true : undefined,
    "aria-describedby": fieldErrors[name] ? `provider-profile-${name}-error` : undefined,
  });
  const fieldError = (name: FieldName) =>
    fieldErrors[name] ? (
      <span className="error-copy" id={`provider-profile-${name}-error`} role="alert">
        {t(fieldErrors[name] as never)}
      </span>
    ) : null;
  const clearFieldError = (name: FieldName) =>
    setFieldErrors((current) => {
      if (!current[name]) return current;
      const next = { ...current };
      delete next[name];
      return next;
    });
  const saveLock = useRef(false);
  const editRevision = useRef(0);
  const [profileSaving, setProfileSaving] = useState(false);
  const [profileSaved, setProfileSaved] = useState(false);
  const [profileError, setProfileError] = useState<UserMessage | null>(null);
  const [busy, setBusy] = useState(false),
    [message, setMessage] = useState<UserMessage | null>(null),
    [error, setError] = useState<UserMessage | null>(null);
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
        const [a, c, po] = await Promise.all([
          providerApi.listServiceAreas(p.id),
          providerApi.listCredentials(p.id),
          providerApi.listPortfolio(p.id),
        ]);
        setAreaDrafts(
          a.serviceAreas.map((area) => ({
            key: area.id,
            id: area.id,
            label: areaLabel(area) || t("search.location.serviceArea"),
            radius: area.radiusKm,
          })),
        );
        setDeletedAreaIds([]);
        setCredentials(c.credentials);
        setVerificationLocations(a.serviceAreas.flatMap(area => area.location ? [{
          ...area.location, id: area.locationId, address: null, latitude: null, longitude: null,
        }] : []));
        setPortfolio(po.items);
      })
      .catch((e) => setError({ error: e }));
  useEffect(() => {
    void load();
  }, []);
  const addArea = () => {
    editRevision.current++;
    setProfileSaved(false);
    const location = areaForm.location;
    const errors = areaFieldErrors(areaForm);
    if (hasBadNumber("radius")) errors.radius = "profile.editor.validation.radiusRange";
    if (!location || Object.keys(errors).length) {
      setFieldErrors((current) => ({ ...current, location: errors.location, radius: errors.radius }));
      focusFirstError(["location", "radius"], errors);
      return;
    }
    // Saved areas are checked by the backend, which answers SERVICE_AREA_EXISTS.
    if (areaDrafts.some((area) => area.placeId === location.placeId)) {
      setError({ key: "profile.editor.areaDuplicate" });
      return;
    }
    setAreaDrafts([
      ...areaDrafts,
      {
        key: crypto.randomUUID(),
        label: location.label,
        radius: Number(areaForm.radius),
        placeId: location.placeId,
        selectionToken: location.selectionToken,
      },
    ]);
    setAreaForm({ location: null, radius: "15" });
    setError(null);
  };
  const removeArea = (area: AreaDraft) => {
    editRevision.current++;
    setProfileSaved(false);
    setAreaDrafts(areaDrafts.filter((item) => item.key !== area.key));
    if (area.id) setDeletedAreaIds([...deletedAreaIds, area.id]);
  };
  const saveServiceAreas = async (currentProvider: ProviderProfile) => {
    const deletions = await Promise.allSettled(deletedAreaIds.map(async (id) => {
      await providerApi.deleteServiceArea(id);
      setDeletedAreaIds(current => current.filter(item => item !== id));
    }));
    const failed = deletions.find(result => result.status === 'rejected');
    if (failed?.status === 'rejected') throw failed.reason;
    for (const area of areaDrafts) {
      if (area.id || !area.selectionToken) continue;
      const { serviceArea } = await providerApi.createServiceArea(currentProvider.id, {
        selectionToken: area.selectionToken,
        radiusKm: area.radius,
      });
      if (serviceArea.location) {
        const location = { ...serviceArea.location, id: serviceArea.locationId, address: null, latitude: null, longitude: null };
        setVerificationLocations(current => current.some(item => item.id === location.id) ? current : [...current, location]);
      }
      // Mark it saved at once, so a retry after a later failure does not add it twice.
      setAreaDrafts((current) => current.map((item) => (
        item.key === area.key ? { ...item, id: serviceArea.id, selectionToken: undefined } : item
      )));
    }
  };
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (saveLock.current || busy) return;
    setProfileSaved(false);
    const errors = profileFieldErrors(form);
    if (hasBadNumber("experience")) errors.experience = "profile.editor.validation.experienceRange";
    setFieldErrors((current) => ({
      ...current,
      businessName: errors.businessName,
      displayName: errors.displayName,
      experience: errors.experience,
    }));
    if (Object.keys(errors).length) {
      focusFirstError(["businessName", "displayName", "experience"], errors);
      return;
    }
    saveLock.current = true;
    const revision = editRevision.current;
    setProfileSaving(true);
    setBusy(true);
    setProfileError(null);
    try {
      const [profileSave, userSave] = await Promise.allSettled([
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
      if (profileSave.status === "rejected") throw profileSave.reason;
      if (userSave.status === "rejected") throw userSave.reason;
      const profileResult = profileSave.value;
      const userResult = userSave.value;
      setProvider(profileResult.provider);
      onProviderLoaded?.(profileResult.provider);
      auth.updateUser(userResult.user);
      await saveServiceAreas(profileResult.provider);
      setProfileSaved(editRevision.current === revision);
    } catch (x) {
      setProfileError({ error: x });
    } finally {
      saveLock.current = false;
      setProfileSaving(false);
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
    setError(null);
    setMessage(null);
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
        const { item } = await providerApi.uploadPortfolio(provider.id, file, "");
        setPortfolio((current) => [item, ...current]);
      }
      setMessage({
        key:
          kind === "avatar"
            ? "profile.editor.photoUpdated"
            : kind === "credential"
              ? "profile.editor.certificateUploaded"
              : "profile.editor.portfolioAdded",
      });
    } catch (x) {
      setError({ error: x });
    } finally {
      setBusy(false);
      e.target.value = "";
    }
  };
  if (!provider)
    return (
      <main className="business-page">
        <p>{error ? userMessageText(error) : t("profile.editor.loading")}</p>
      </main>
    );
  return (
    <section className={`provider-profile-editor ${embedded ? 'provider-account-section' : 'business-page'}`}>
      <div className="business-shell">
        {!accountMode && <section className="page-title-row">
          <div>
            <p className="business-kicker">{accountMode ? t("profile.editor.kickerAccount") : t("profile.editor.kickerBusiness")}</p>
            <h1>{accountMode ? t("profile.editor.titleAccount") : t("profile.editor.titleEdit")}</h1>
            <p>{t("profile.editor.intro")}</p>
          </div>
          <Link className="secondary-action" to={`/providers/${provider.id}`}>
            {t("profile.editor.previewPublic")}
          </Link>
        </section>}
        {error && <p className="error">{userMessageText(error)}</p>}
        {message && <p className="success">{userMessageText(message)}</p>}
        <form className="profile-editor" onSubmit={submit} onChangeCapture={() => { editRevision.current++; setProfileSaved(false); }} noValidate>
          <section className="business-card editor-main">
            <h2>{t("profile.editor.detailsHeading")}</h2>
            <div className="avatar-editor">
              {provider.profileImageUrl ? (
                <img src={provider.profileImageUrl} alt={t("profile.editor.photoAlt")} />
              ) : (
                <span>{form.businessName.slice(0, 2).toUpperCase()}</span>
              )}
              <div>
                <strong>{t("profile.editor.profilePhoto")}</strong>
                <p className="hint">{t("profile.editor.photoHint")}</p>
                <label className="upload-button">
                  {t("profile.editor.changePhoto")}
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
                {t("profile.editor.businessName")}
                <input
                  value={form.businessName}
                  onChange={(e) => {
                    setForm({ ...form, businessName: e.target.value });
                    clearFieldError("businessName");
                  }}
                  required
                  {...fieldProps("businessName")}
                />
                {fieldError("businessName")}
              </label>
              <label>
                {t("profile.editor.displayName")}
                <input
                  value={form.displayName}
                  onChange={(e) => {
                    setForm({ ...form, displayName: e.target.value });
                    clearFieldError("displayName");
                  }}
                  required
                  {...fieldProps("displayName")}
                />
                {fieldError("displayName")}
              </label>
            </div>
            <label>
              {t("profile.editor.aboutMe")}
              <textarea
                rows={6}
                value={form.description}
                onChange={(e) =>
                  setForm({ ...form, description: e.target.value })
                }
                placeholder={t("profile.editor.aboutPlaceholder")}
              />
            </label>
            <div className="form-two">
              <label>
                {t("profile.editor.experience")}
                <input
                  type="number"
                  min="0"
                  max="100"
                  value={form.experience}
                  onChange={(e) => {
                    setForm({ ...form, experience: e.target.value });
                    clearFieldError("experience");
                  }}
                  {...fieldProps("experience")}
                />
                {fieldError("experience")}
              </label>
              <label>
                {t("profile.editor.phone")}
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
                <h2>{t("profile.editor.serviceAreas")}</h2>
                <p>{t("profile.editor.serviceAreasIntro")}</p>
              </div>
            </div>
            <div className="inline-form service-area-form">
              <label>
                {t("profile.editor.serviceAreaLocation")}
                <LocationAutocomplete
                  id="provider-profile-location"
                  ariaLabel={t("profile.editor.serviceAreaLocation")}
                  placeholder={t("profile.editor.serviceAreaPlaceholder")}
                  value={areaForm.location}
                  allowedResultTypes={SERVICE_AREA_RESULT_TYPES}
                  onChange={(location) => {
                    if (!location) setAreaForm((current) => ({ ...current, location: null }));
                  }}
                  onSelectSuggestion={(suggestion) => {
                    setAreaForm((current) => ({ ...current, location: suggestion }));
                    clearFieldError("location");
                  }}
                />
                {fieldError("location")}
              </label>
              <label>
                {t("profile.editor.travelRadius")} <span className="hint">{t("profile.editor.km")}</span>
                <input
                  type="number"
                  min="1"
                  max="10000"
                  required
                  value={areaForm.radius}
                  onChange={(e) => {
                    setAreaForm({ ...areaForm, radius: e.target.value });
                    clearFieldError("radius");
                  }}
                  {...fieldProps("radius")}
                />
                {fieldError("radius")}
              </label>
              <button type="button" className="secondary" onClick={addArea}>
                {t("profile.editor.addArea")}
              </button>
            </div>
            <p className="hint">
              {t("profile.editor.areaHint")}
            </p>
            {areaDrafts.length ? (
              <ul className="service-area-list">
                {areaDrafts.map((area) => (
                  <li key={area.key}>
                    <div>
                      <strong>{area.label}</strong>
                      <span>{t("profile.editor.radiusValue", { radius: area.radius })}</span>
                    </div>
                    <button
                      type="button"
                      className="text-danger"
                      onClick={() => removeArea(area)}
                    >
                      {t("profile.editor.remove")}
                    </button>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="empty-copy">{t("profile.editor.noAreas")}</p>
            )}
          </section>
          <div className="profile-subgrid">
            <section className="business-card">
              <div className="card-heading">
                <div>
                  <h2>{t("profile.editor.certificates")}</h2>
                  <p>{t("profile.editor.certificatesIntro")}</p>
                </div>
                <label className="upload-button">
                  {t("profile.editor.upload")}
                  <input
                    type="file"
                    accept=".pdf,image/*"
                    onChange={(e) => upload(e, "credential")}
                  />
                </label>
              </div>
              {credentials.length > 0 && <p>{verificationCopy('Documents uploaded. Submit an application to begin the review.')}</p>}
              {credentials.length ? (
                <ul className="document-list">
                  {credentials.map((c) => (
                    <li key={c.id}>
                      <div>
                        <strong>
                          {c.credentialName || credentialTypeLabel(c.credentialTypeCode)}
                        </strong>
                        <span>{c.originalFilename}</span>
                      </div>
                      <span className={`status-chip ${c.verificationStatus}`}>
                        {t(`profile.verificationStatus.${c.verificationStatus}`, { defaultValue: c.verificationStatus })}
                      </span>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="empty-copy">{t("profile.editor.noCertificates")}</p>
              )}
            </section>
            <section className="business-card">
              <div className="card-heading">
                <div>
                  <h2>{t("profile.editor.portfolio")}</h2>
                  <p>{t("profile.editor.portfolioIntro")}</p>
                </div>
                <label className="upload-button">
                  {t("profile.editor.addPhoto")}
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
                        alt={i.caption || t("profile.editor.portfolioAlt")}
                      />
                    ),
                )}
                {!portfolio.length && (
                  <p className="empty-copy">{t("profile.editor.noPortfolio")}</p>
                )}
              </div>
            </section>
          </div>
          <div className="sticky-save profile-save-feedback" aria-busy={profileSaving}>
            {profileSaved && <p role="status" className="success">{t("profile.saveFeedback.profileSaved")}</p>}
            {profileError && <p role="alert" className="error">{userMessageText(profileError)}</p>}
            <button className="primary" disabled={busy}>
              {profileSaving ? t("profile.editor.saving") : t("profile.editor.saveChanges")}
            </button>
          </div>
        </form>
        <ProviderVerification profileDirty={form.businessName.trim()!==provider.businessName||form.description.trim()!==(provider.profileDescription||'')||Number(form.experience)!==provider.experienceYears} provider={provider} credentials={credentials} locations={verificationLocations} onStatus={status=>setProvider(current=>current?{...current,verificationStatus:status as ProviderProfile['verificationStatus']}:current)}/>
      </div>
    </section>
  );
}
