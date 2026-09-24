import type { ReactNode } from 'react';
import { NavLink } from 'react-router-dom';

export function CustomerActivityHeader({ action }: { action?: ReactNode }) {
  return <>
    <header className="request-page-header customer-activity-header">
      <div>
        <p className="business-kicker">Customer workspace</p>
        <h1>My Activity</h1>
        <p>Track your service requests and confirmed bookings.</p>
      </div>
      {action}
    </header>
    <nav className="customer-activity-tabs" aria-label="My Activity sections">
      <NavLink to="/customer/requests" end>Requests</NavLink>
      <NavLink to="/customer/bookings" end>Bookings</NavLink>
    </nav>
  </>;
}
