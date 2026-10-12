import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { Link } from "react-router-dom";
import { providerApi } from "../api/provider";
import type { ProviderProfile, Service } from "../types/api";
import { userMessageText, type UserMessage } from "../utils/errors";
import { formatMinorCurrency } from "../utils/currency";
export function ProviderServicesPage({ embedded = false }: { embedded?: boolean }) {
  const { t } = useTranslation();
  const [provider, setProvider] = useState<ProviderProfile | null>(null),
    [services, setServices] = useState<Service[]>([]),
    [error, setError] = useState<UserMessage | null>(null);
  const load = () =>
    providerApi
      .getCurrent()
      .then(async ({ provider: p }) => {
        setProvider(p);
        const groups = await Promise.all(
          ["active", "draft", "inactive"].map((s) =>
            providerApi.listServices(p.id, s),
          ),
        );
        setServices(groups.flatMap((g) => g.services));
      })
      .catch((e) => setError({ error: e }));
  useEffect(() => {
    void load();
  }, []);
  const remove = async (id: string) => {
    if (!window.confirm(t("providerWorkspace.services.confirmRemove"))) return;
    try {
      const { service } = await providerApi.deactivateService(id);
      setServices((current) => current.map((item) => item.id === id ? service : item));
    } catch (caught) {
      setError({ error: caught });
    }
  };
  return (
    <section className={embedded ? 'provider-account-section' : 'business-page'}>
      <div className="business-shell">
        <section className="page-title-row">
          <div>
            <p className="business-kicker">{t("providerWorkspace.services.kicker")}</p>
            <h1>{t("providerWorkspace.services.title")}</h1>
            <p>{t("providerWorkspace.services.intro")}</p>
          </div>
          <Link className="primary-action" to="/provider/services/new">
            {t("providerWorkspace.services.addService")}
          </Link>
        </section>
        {error && <p className="error">{userMessageText(error)}</p>}
        <section className="business-card">
          {!provider ? (
            <p>{t("providerWorkspace.services.loading")}</p>
          ) : services.length === 0 ? (
            <div className="empty-panel">
              <b>＋</b>
              <strong>{t("providerWorkspace.services.emptyTitle")}</strong>
              <p>{t("providerWorkspace.services.emptyCopy")}</p>
              <Link className="primary-action" to="/provider/services/new">
                {t("providerWorkspace.services.addFirst")}
              </Link>
            </div>
          ) : (
            <div className="service-list">
              {services.map((s) => (
                <article key={s.id}>
                  <div>
                    <div className="status-row">
                      <span className={`status-chip ${s.status}`}>
                        {t(`providerWorkspace.serviceStatus.${s.status}`)}
                      </span>
                    </div>
                    <h2>{s.title}</h2>
                    <p>{s.description}</p>
                    <div className="service-meta">
                      <strong>{formatMinorCurrency(s.priceMinor, s.currency)}</strong>
                      {s.skills.length > 0 && (
                        <span>{s.skills.join(" · ")}</span>
                      )}
                    </div>
                  </div>
                  <div className="row-actions">
                    <Link
                      className="secondary-action"
                      to={`/provider/services/${s.id}/edit`}
                    >
                      {t("providerWorkspace.services.edit")}
                    </Link>
                    {s.status !== "inactive" && (
                      <button
                        className="text-danger"
                        onClick={() => remove(s.id)}
                      >
                        {t("providerWorkspace.common.remove")}
                      </button>
                    )}
                  </div>
                </article>
              ))}
            </div>
          )}
        </section>
      </div>
    </section>
  );
}
