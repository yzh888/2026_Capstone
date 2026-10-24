import enActivity from './en/activity.json';
import enAssistant from './en/assistant.json';
import enBookings from './en/bookings.json';
import enCommon from './en/common.json';
import enErrors from './en/errors.json';
import enHelp from './en/help.json';
import enMessages from './en/messages.json';
import enNotifications from './en/notifications.json';
import enPayments from './en/payments.json';
import enProfile from './en/profile.json';
import enProviderWorkspace from './en/providerWorkspace.json';
import enRatings from './en/ratings.json';
import enRequests from './en/requests.json';
import enSearch from './en/search.json';
import enServiceDetail from './en/serviceDetail.json';
import trActivity from './tr/activity.json';
import trAssistant from './tr/assistant.json';
import trBookings from './tr/bookings.json';
import trCommon from './tr/common.json';
import trErrors from './tr/errors.json';
import trHelp from './tr/help.json';
import trMessages from './tr/messages.json';
import trNotifications from './tr/notifications.json';
import trPayments from './tr/payments.json';
import trProfile from './tr/profile.json';
import trProviderWorkspace from './tr/providerWorkspace.json';
import trRatings from './tr/ratings.json';
import trRequests from './tr/requests.json';
import trSearch from './tr/search.json';
import trServiceDetail from './tr/serviceDetail.json';

// common.json sits at the top level; every other file becomes a section named after it.
export const en = {
  ...enCommon,
  activity: enActivity,
  assistant: enAssistant,
  bookings: enBookings,
  errors: enErrors,
  help: enHelp,
  messages: enMessages,
  notifications: enNotifications,
  payments: enPayments,
  profile: enProfile,
  providerWorkspace: enProviderWorkspace,
  ratings: enRatings,
  requests: enRequests,
  search: enSearch,
  serviceDetail: enServiceDetail,
};

export const tr = {
  ...trCommon,
  activity: trActivity,
  assistant: trAssistant,
  bookings: trBookings,
  errors: trErrors,
  help: trHelp,
  messages: trMessages,
  notifications: trNotifications,
  payments: trPayments,
  profile: trProfile,
  providerWorkspace: trProviderWorkspace,
  ratings: trRatings,
  requests: trRequests,
  search: trSearch,
  serviceDetail: trServiceDetail,
};
