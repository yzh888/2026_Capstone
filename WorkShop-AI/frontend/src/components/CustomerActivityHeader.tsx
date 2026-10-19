import { useEffect, useState, type ReactNode } from 'react';
import { NavLink, useNavigate, useOutletContext } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { formatLocale } from '../i18n';
import { supportApi, customerActivityNotificationPath } from '../api/support';
import { useAuth } from '../auth/AuthContext';
import type { LayoutOutletContext } from './Layout';
import type { Notification } from '../types/api';
import { notificationBody } from '../utils/notification';

export function CustomerActivityHeader({ action }: { action?: ReactNode }) {
  const { user } = useAuth();
  const { t } = useTranslation();
  const navigate = useNavigate();
  const outletContext = useOutletContext<LayoutOutletContext | undefined>();
  const setHasUnreadActivity = outletContext?.setHasUnreadActivity;
  const [notifications, setNotifications] = useState<Notification[]>([]);
  const [openingId, setOpeningId] = useState<string>();

  useEffect(() => {
    setNotifications([]);
    setHasUnreadActivity?.(false);
    if (!user) return;
    const controller = new AbortController();
    void supportApi.customerActivityNotifications(user.id, { signal: controller.signal, force: true })
      .then((items) => {
        if (controller.signal.aborted) return;
        const viewedAt = new Date().toISOString();
        const unread = items.filter((item) => !item.readAt);
        setNotifications(items.map((item) => item.readAt ? item : { ...item, readAt: viewedAt }));
        setHasUnreadActivity?.(false);
        unread.forEach((item) => {
          void supportApi.markNotificationRead(item.id).catch(() => {
            // A failed receipt is retried naturally when activity is opened again.
          });
        });
      })
      .catch(() => { /* Recent updates are supplementary to requests and bookings. */ });
    return () => controller.abort();
  }, [user?.id, setHasUnreadActivity]);

  const openNotification = async (notification: Notification) => {
    const path = customerActivityNotificationPath(notification);
    if (!path || openingId) return;
    setOpeningId(notification.id);
    if (!notification.readAt) {
      try {
        const result = await supportApi.markNotificationRead(notification.id);
        const readAt = result.notification.readAt || new Date().toISOString();
        setNotifications((current) => current.map((item) => item.id === notification.id ? { ...item, readAt } : item));
        setHasUnreadActivity?.(notifications.some((item) => item.id !== notification.id && !item.readAt));
      } catch { /* Keep the unread state, but do not block the destination. */ }
    }
    navigate(path);
  };

  return <>
    <header className="request-page-header customer-activity-header">
      <div>
        <p className="business-kicker">{t('activity.kicker')}</p>
        <h1>{t('activity.title')}</h1>
        <p>{t('activity.copy')}</p>
      </div>
      {action}
    </header>
    {notifications.length > 0 && <section aria-labelledby="recent-updates-heading">
      <h2 id="recent-updates-heading">{t('activity.recentUpdates')}</h2>
      <ul className="clean-list">
        {notifications.slice(0, 2).map((notification) => <li key={notification.id}>
          <div>
            <button className="link-button status-row" type="button" disabled={openingId === notification.id} onClick={() => void openNotification(notification)}>
              {!notification.readAt && <span className="message-unread-dot" aria-hidden="true" />}
              <strong>{t(`activity.notificationTitles.${notification.type}`, { defaultValue: notification.title })}</strong>
            </button>
            {notificationBody(notification) && <p className="booking-muted">{notificationBody(notification)}</p>}
          </div>
          <time className="booking-muted" dateTime={notification.createdAt}>{new Date(notification.createdAt).toLocaleString(formatLocale())}</time>
        </li>)}
      </ul>
    </section>}
    <nav className="customer-activity-tabs" aria-label={t('activity.sections')}>
      <NavLink to="/customer/requests" end>{t('activity.requests')}</NavLink>
      <NavLink to="/customer/bookings" end>{t('activity.bookings')}</NavLink>
      <NavLink to="/customer/references" end>{t('activity.references')}</NavLink>
    </nav>
  </>;
}
