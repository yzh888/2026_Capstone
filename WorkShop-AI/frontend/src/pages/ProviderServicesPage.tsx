import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { providerApi } from "../api/provider";
import type { ProviderProfile, Service } from "../types/api";
import { messageForError } from "../utils/errors";
import { formatMinorCurrency } from "../utils/currency";
export function ProviderServicesPage({ embedded = false }: { embedded?: boolean }) {
  const [provider, setProvider] = useState<ProviderProfile | null>(null),
    [services, setServices] = useState<Service[]>([]),
    [error, setError] = useState("");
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
      .catch((e) => setError(messageForError(e)));
  useEffect(() => {
    void load();
  }, []);
  const remove = async (id: string) => {
    if (!window.confirm("Remove this service from public listings?")) return;
    try {
      const { service } = await providerApi.deactivateService(id);
      setServices((current) => current.map((item) => item.id === id ? service : item));
    } catch (caught) {
      setError(messageForError(caught));
    }
  };
  return (
    <section className={embedded ? 'provider-account-section' : 'business-page'}>
      <div className="business-shell">
        <section className="page-title-row">
          <div>
            <p className="business-kicker">Service listings</p>
            <h1>My services</h1>
            <p>Show customers what you offer and set clear prices.</p>
          </div>
          <Link className="primary-action" to="/provider/services/new">
            ＋ Add service
          </Link>
        </section>
        {error && <p className="error">{error}</p>}
        <section className="business-card">
          {!provider ? (
            <p>Loading services…</p>
          ) : services.length === 0 ? (
            <div className="empty-panel">
              <b>＋</b>
              <strong>No services yet</strong>
              <p>
                Add your first service so customers can understand what you
                offer.
              </p>
              <Link className="primary-action" to="/provider/services/new">
                Add your first service
              </Link>
            </div>
          ) : (
            <div className="service-list">
              {services.map((s) => (
                <article key={s.id}>
                  <div>
                    <div className="status-row">
                      <span className={`status-chip ${s.status}`}>
                        {s.status}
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
                      Edit
                    </Link>
                    {s.status !== "inactive" && (
                      <button
                        className="text-danger"
                        onClick={() => remove(s.id)}
                      >
                        Remove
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
