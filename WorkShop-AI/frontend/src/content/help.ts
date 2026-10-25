// Static help content. Keep the mobile copy in mobile/src/content/help.ts in sync.
export const helpCategories = [
  { id: 'account', label: 'Account & access' },
  { id: 'customers', label: 'Finding & booking services' },
  { id: 'providers', label: 'For service providers' },
  { id: 'troubleshooting', label: 'Troubleshooting' },
] as const;

export const faqs = [
  {
    id: 'get-started',
    category: 'account',
    question: 'How do I get started?',
    answer:
      'Choose Sign up, enter your details and select a customer or provider account. Customers can search for local services. Providers complete a business profile before managing their services.',
  },
  {
    id: 'sign-in',
    category: 'account',
    question: 'What should I do if I cannot sign in?',
    answer:
      'Check your email address and password, then try again. If you use Google, choose Continue with Google. Check your connection if the server cannot be reached. Never share your password or verification codes.',
  },
  {
    id: 'find-service',
    category: 'customers',
    question: 'How do I find a suitable provider?',
    answer:
      'After signing in as a customer, use Search to describe the job and choose a location. Compare the available service information, prices, ratings and verification status. AI suggestions are a starting point; review the details before making a decision.',
  },
  {
    id: 'request-quote',
    category: 'customers',
    question: 'How do requests, quotes and bookings work?',
    answer:
      'Send a service request with the job details, location and preferred time. Review responses in My Activity and use Messages to clarify details. Accept a suitable quote and follow the booking steps. Accepting a quote and creating a booking are separate steps; check the booking confirmation.',
  },
  {
    id: 'manage-booking',
    category: 'customers',
    question: 'Where can I check a booking or payment?',
    answer:
      'Open My Activity and select Bookings. The booking details show its current status and any available actions. Use the payment action shown for that booking, where available. If a payment result is unclear, check the booking before trying again.',
  },
  {
    id: 'provider-setup',
    category: 'providers',
    question: 'What should I add to my provider profile?',
    answer:
      'Complete your business details, service areas, services and availability in Account. Add relevant portfolio items and credentials where applicable. Verification is reviewed separately; uploading a document does not automatically make a provider verified.',
  },
  {
    id: 'provider-jobs',
    category: 'providers',
    question: 'How do I respond to customer requests?',
    answer:
      'Open My Jobs, then Requests. Read the request details and use the available response or quote actions. Use Messages for clarification. Keep prices, timing and service details clear before the customer proceeds to a booking.',
  },
  {
    id: 'provider-bookings',
    category: 'providers',
    question: 'Where do I manage accepted work?',
    answer:
      'Open My Jobs, then Bookings to view scheduled work and its status. Open a booking to see the actions available for its current stage. Keep your availability up to date in Account.',
  },
  {
    id: 'no-results',
    category: 'troubleshooting',
    question: 'Why are there no search results?',
    answer:
      'Try a broader location or remove filters. No matching results does not mean the request failed. Check the selected category and location before searching again.',
  },
  {
    id: 'connection',
    category: 'troubleshooting',
    question: 'What if a page fails to load or my connection drops?',
    answer:
      'Check your connection and use Retry if it is available. Before repeating a booking, payment or message action, check whether it already completed. If your session has expired, sign in again. Do not send passwords, payment card details or identity documents when asking for help.',
  },
];

export const guides = [
  {
    id: 'customer-guide',
    title: 'Customer guide',
    steps: [
      'Create a customer account and sign in.',
      'Search by job and location; compare service and provider details.',
      'Send a service request and review quotes in My Activity.',
      'Clarify details in Messages, accept a suitable quote and complete the booking steps.',
      'Follow the booking status and payment actions; leave a review after a completed booking.',
    ],
  },
  {
    id: 'provider-guide',
    title: 'Provider guide',
    steps: [
      'Create a provider account and complete your business profile.',
      'Add services, service areas, availability and relevant credentials in Account.',
      'Review customer requests in My Jobs and respond using the available actions.',
      'Confirm job details through Messages and submit a clear quote.',
      'Manage scheduled work in Bookings and keep customers informed.',
    ],
  },
];
