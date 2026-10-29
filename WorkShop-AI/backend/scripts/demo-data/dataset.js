'use strict';
// Demo marketplace dataset used by scripts/reset-demo-data.js.
//
// Two markets side by side: Sydney (AUD, Australia/Sydney) and Istanbul
// (TRY, Europe/Istanbul). Every name, number, licence and address here is
// invented for demonstrations. Emails use the reserved .test domain.
//
// Times are relative: `day` is a calendar-day offset from the day the script
// runs (negative = past) and `hour` is local time in the provider's timezone,
// so the demo always has past, current and upcoming work.

const EMAIL_DOMAIN = 'demo.workshop-ai.test';

const markets = {
  au: { countryCode: 'AU', city: 'Sydney', currency: 'AUD', timezone: 'Australia/Sydney' },
  tr: { countryCode: 'TR', city: 'Istanbul', currency: 'TRY', timezone: 'Europe/Istanbul' },
};

// Public, shared suburb/district locations (no street address).
const locations = [
  { key: 'sydney-cbd', market: 'au', district: 'Sydney CBD', latitude: -33.8688, longitude: 151.2093 },
  { key: 'parramatta', market: 'au', district: 'Parramatta', latitude: -33.815, longitude: 151.0011 },
  { key: 'chatswood', market: 'au', district: 'Chatswood', latitude: -33.7969, longitude: 151.1803 },
  { key: 'bondi', market: 'au', district: 'Bondi', latitude: -33.8915, longitude: 151.2767 },
  { key: 'newtown', market: 'au', district: 'Newtown', latitude: -33.897, longitude: 151.179 },
  { key: 'burwood', market: 'au', district: 'Burwood', latitude: -33.8774, longitude: 151.104 },
  { key: 'liverpool', market: 'au', district: 'Liverpool', latitude: -33.92, longitude: 150.923 },
  { key: 'manly', market: 'au', district: 'Manly', latitude: -33.7969, longitude: 151.285 },
  { key: 'kadikoy', market: 'tr', district: 'Kadıköy', latitude: 40.9906, longitude: 29.029 },
  { key: 'besiktas', market: 'tr', district: 'Beşiktaş', latitude: 41.0422, longitude: 29.0083 },
  { key: 'sisli', market: 'tr', district: 'Şişli', latitude: 41.0602, longitude: 28.9877 },
  { key: 'uskudar', market: 'tr', district: 'Üsküdar', latitude: 41.0256, longitude: 29.0156 },
  { key: 'atasehir', market: 'tr', district: 'Ataşehir', latitude: 40.9833, longitude: 29.1167 },
  { key: 'bakirkoy', market: 'tr', district: 'Bakırköy', latitude: 40.9819, longitude: 28.8772 },
  { key: 'beyoglu', market: 'tr', district: 'Beyoğlu', latitude: 41.037, longitude: 28.977 },
  { key: 'maltepe', market: 'tr', district: 'Maltepe', latitude: 40.9357, longitude: 29.131 },
];

const admin = { key: 'admin', name: 'Demo Administrator', email: `admin@${EMAIL_DOMAIN}`, createdDaysAgo: 150 };

const MON_FRI = [1, 2, 3, 4, 5];
const MON_SAT = [1, 2, 3, 4, 5, 6];
const EVERY_DAY = [0, 1, 2, 3, 4, 5, 6];

// verification: 'verified' (approved submission), 'pending' (submission in
// review) or 'unverified' (never submitted).
const providers = [
  {
    key: 'au-electric', market: 'au', name: 'Daniel Morgan', email: `daniel.morgan@${EMAIL_DOMAIN}`, phone: '+61491570101',
    businessName: 'Harbour Spark Electrical', experienceYears: 12, verification: 'verified', createdDaysAgo: 120,
    description: 'Licensed electricians for homes and small offices across Western Sydney and the CBD. Power points, lighting and safety inspections with a written compliance certificate.',
    details: { entityType: 'legal_entity', commercialStatus: 'non_merchant', legalName: 'Harbour Spark Electrical Pty Ltd', tradeName: 'Harbour Spark Electrical', taxNumber: '51824753556', registeredLocation: 'parramatta' },
    areas: [['parramatta', 30], ['sydney-cbd', 20]],
    availability: { days: MON_SAT, start: '07:00', end: '18:00' },
    credentials: [
      { type: 'professional_licence', name: 'Electrical contractor licence', issuer: 'NSW licensing authority (demo)', number: 'EC-284715', issuedYearsAgo: 6, expiresInYears: 2, isPublic: true },
      { type: 'other', name: 'Public liability insurance certificate', issuer: 'Demo Insurance Co.', number: 'PLI-55120', issuedYearsAgo: 1, expiresInYears: 1, isPublic: false },
    ],
    services: [
      { key: 'au-electric-socket', category: 'electrician', title: 'Power point & socket installation', priceMinor: 18000, skills: ['power points', 'USB sockets', 'safety switches'], description: 'Install or replace up to three double power points, including USB-C outlets. Includes testing and a compliance certificate.' },
      { key: 'au-electric-lighting', category: 'electrician', title: 'LED downlight & lighting installation', priceMinor: 26000, skills: ['LED downlights', 'pendant lights', 'dimmers'], description: 'Supply and install up to six LED downlights or replace existing fittings, with dimmer options.' },
      { key: 'au-electric-safety', category: 'electrician', title: 'Switchboard safety inspection', priceMinor: 29000, skills: ['switchboards', 'RCD testing', 'fault finding'], description: 'Full switchboard inspection with RCD testing and a written report for landlords and buyers.' },
    ],
  },
  {
    key: 'au-clean', market: 'au', name: 'Mia Thompson', email: `mia.thompson@${EMAIL_DOMAIN}`, phone: '+61491570102',
    businessName: 'Fresh Nest Cleaning', experienceYears: 7, verification: 'verified', createdDaysAgo: 110,
    description: 'Friendly, insured cleaners for apartments and family homes in the inner city and eastern suburbs. Eco-friendly products on request.',
    details: { entityType: 'individual', commercialStatus: 'non_merchant', legalName: 'Mia Thompson', tradeName: 'Fresh Nest Cleaning', taxNumber: '83914571673', registeredLocation: 'newtown' },
    areas: [['sydney-cbd', 15], ['newtown', 10], ['bondi', 12]],
    availability: { days: MON_SAT, start: '08:00', end: '17:00' },
    credentials: [
      { type: 'other', name: 'Background check certificate', issuer: 'Demo Background Checks', number: 'BC-660218', issuedYearsAgo: 1, expiresInYears: 2, isPublic: true },
    ],
    services: [
      { key: 'au-clean-home', category: 'cleaning', title: 'Standard home clean', priceMinor: 14000, skills: ['kitchens', 'bathrooms', 'vacuuming'], description: 'Regular clean of a one or two-bedroom home: kitchen, bathroom, dusting, vacuuming and mopping.' },
      { key: 'au-clean-lease', category: 'cleaning', title: 'End-of-lease bond clean', priceMinor: 42000, skills: ['bond cleaning', 'oven cleaning', 'windows'], description: 'Detailed exit clean to agent checklist standard, including oven, inside cupboards and windows.' },
      { key: 'au-clean-oven', category: 'cleaning', title: 'Oven & kitchen deep clean', priceMinor: 16000, status: 'draft', skills: ['ovens', 'rangehoods'], description: 'Degrease oven, cooktop and rangehood filters. Draft listing, not yet published.' },
    ],
  },
  {
    key: 'au-plumb', market: 'au', name: 'Ethan Clarke', email: `ethan.clarke@${EMAIL_DOMAIN}`, phone: '+61491570103',
    businessName: 'Pipeline Plumbing Co.', experienceYears: 15, verification: 'verified', createdDaysAgo: 100,
    description: 'Family-run plumbing business covering the inner west and south-west. Blocked drains, leaks and hot water, with upfront pricing.',
    details: { entityType: 'legal_entity', commercialStatus: 'non_merchant', legalName: 'Pipeline Plumbing Co Pty Ltd', tradeName: 'Pipeline Plumbing Co.', taxNumber: '27650381942', registeredLocation: 'burwood' },
    areas: [['burwood', 25], ['liverpool', 20]],
    availability: { days: MON_FRI, start: '07:00', end: '17:00' },
    credentials: [
      { type: 'professional_licence', name: 'Plumbing contractor licence', issuer: 'NSW licensing authority (demo)', number: 'PL-310982', issuedYearsAgo: 9, expiresInYears: 3, isPublic: true },
      { type: 'professional_licence', name: 'Gasfitting licence', issuer: 'NSW licensing authority (demo)', number: 'GF-77421', issuedYearsAgo: 5, expiresInYears: 3, isPublic: true },
    ],
    services: [
      { key: 'au-plumb-drain', category: 'plumbing', title: 'Blocked drain clearing', priceMinor: 22000, skills: ['drain clearing', 'CCTV inspection', 'high-pressure jetting'], description: 'Clear blocked sinks, showers and toilets. Includes a camera check when the blockage keeps returning.' },
      { key: 'au-plumb-tap', category: 'plumbing', title: 'Leaking tap & toilet repair', priceMinor: 15000, skills: ['tap washers', 'cisterns', 'mixers'], description: 'Fix dripping taps, running cisterns and leaking toilet connections. Common parts included.' },
      { key: 'au-plumb-hotwater', category: 'plumbing', title: 'Hot water system service', priceMinor: 26000, status: 'inactive', skills: ['hot water', 'tempering valves'], description: 'Service of electric and gas storage hot water systems. Temporarily paused by the provider.' },
    ],
  },
  {
    key: 'au-cool', market: 'au', name: 'Sophie Nguyen', email: `sophie.nguyen@${EMAIL_DOMAIN}`, phone: '+61491570104',
    businessName: 'CoolAir Appliance Care', experienceYears: 4, verification: 'unverified', createdDaysAgo: 45,
    description: 'Air-conditioner servicing and whitegoods repairs on the North Shore and Northern Beaches.',
    details: { entityType: 'individual', commercialStatus: 'non_merchant', legalName: 'Sophie Nguyen', tradeName: 'CoolAir Appliance Care', taxNumber: null, registeredLocation: 'chatswood' },
    areas: [['chatswood', 20], ['manly', 15]],
    availability: { days: MON_SAT, start: '09:00', end: '18:00' },
    credentials: [],
    services: [
      { key: 'au-cool-aircon', category: 'air-conditioner-maintenance', title: 'Split system air-conditioner service', priceMinor: 17000, skills: ['split systems', 'filter cleaning', 'gas check'], description: 'Clean filters and coils, check refrigerant pressure and drainage for one split system.' },
      { key: 'au-cool-washer', category: 'home-appliance-repair', title: 'Washing machine repair', priceMinor: 15000, skills: ['front loaders', 'top loaders', 'pumps'], description: 'Diagnose and repair front and top loaders. Call-out and first 30 minutes of labour included.' },
      { key: 'au-cool-dishwasher', category: 'home-appliance-repair', title: 'Dishwasher repair', priceMinor: 15000, skills: ['drain pumps', 'door seals'], description: 'Fix draining, leaking and heating faults on most dishwasher brands.' },
    ],
  },
  {
    key: 'tr-electric', market: 'tr', name: 'Mehmet Kaya', email: `mehmet.kaya@${EMAIL_DOMAIN}`, phone: '+905550000101',
    businessName: 'Işık Elektrik', experienceYears: 14, verification: 'verified', createdDaysAgo: 115,
    description: 'Electrical installation and air-conditioner maintenance on the Anatolian side. Tidy work, fixed prices, same-week appointments.',
    details: { entityType: 'individual', commercialStatus: 'esnaf', legalName: 'Mehmet Kaya', tradeName: 'Işık Elektrik', taxOffice: 'Kadıköy', taxNumber: '4810293756', kepAddress: `isik.elektrik@demo.kep.tr`, registeredLocation: 'kadikoy' },
    areas: [['kadikoy', 15], ['atasehir', 12], ['uskudar', 10]],
    availability: { days: MON_SAT, start: '09:00', end: '19:00' },
    credentials: [
      { type: 'myk_vocational_qualification', name: 'Electrical installer vocational qualification', issuer: 'Vocational qualification authority (demo)', number: 'MYK-ELK-208341', issuedYearsAgo: 4, expiresInYears: 1, isPublic: true },
      { type: 'chamber_registration', name: 'Chamber of craftsmen registration', issuer: 'Istanbul craftsmen chamber (demo)', number: 'ESN-55823', issuedYearsAgo: 8, expiresInYears: null, isPublic: false },
    ],
    services: [
      { key: 'tr-electric-socket', category: 'electrician', title: 'Socket & switch installation', priceMinor: 90000, skills: ['sockets', 'switches', 'earthing'], description: 'Install or replace up to four sockets or switches, with earthing check. Materials quoted separately.' },
      { key: 'tr-electric-lighting', category: 'electrician', title: 'Chandelier & lighting installation', priceMinor: 120000, skills: ['chandeliers', 'spotlights', 'LED strips'], description: 'Mount chandeliers, spotlights and LED strips, including ceiling hooks and wiring.' },
      { key: 'tr-electric-aircon', category: 'air-conditioner-maintenance', title: 'Split air-conditioner maintenance', priceMinor: 150000, skills: ['split units', 'gas top-up', 'cleaning'], description: 'Indoor and outdoor unit cleaning, filter wash and gas pressure check for one split unit.' },
    ],
  },
  {
    key: 'tr-clean', market: 'tr', name: 'Ayşe Demir', email: `ayse.demir@${EMAIL_DOMAIN}`, phone: '+905550000102',
    businessName: 'Pırıl Temizlik', experienceYears: 10, verification: 'verified', createdDaysAgo: 105,
    description: 'Professional home and office cleaning teams in Beşiktaş, Şişli and Beyoğlu. Upholstery washing with our own machines.',
    details: { entityType: 'legal_entity', commercialStatus: 'tacir', legalName: 'Pırıl Temizlik Hizmetleri Ltd. Şti.', tradeName: 'Pırıl Temizlik', taxOffice: 'Beşiktaş', taxNumber: '7340918265', mersisNumber: '0734091826500017', kepAddress: 'piril.temizlik@demo.kep.tr', registeredLocation: 'besiktas' },
    areas: [['besiktas', 12], ['sisli', 10], ['beyoglu', 8]],
    availability: { days: EVERY_DAY, start: '08:00', end: '18:00' },
    credentials: [
      { type: 'trade_registry_document', name: 'Trade registry certificate', issuer: 'Istanbul trade registry (demo)', number: 'TSG-418203', issuedYearsAgo: 6, expiresInYears: null, isPublic: false },
    ],
    services: [
      { key: 'tr-clean-home', category: 'cleaning', title: 'Home cleaning (3+1 apartment)', priceMinor: 220000, skills: ['deep cleaning', 'kitchens', 'windows'], description: 'Two cleaners, about five hours: kitchen, bathrooms, inside windows, dusting and floors.' },
      { key: 'tr-clean-office', category: 'cleaning', title: 'Office cleaning', priceMinor: 350000, skills: ['offices', 'weekly contracts'], description: 'Cleaning for offices up to 120 m². Weekly and monthly contracts available.' },
      { key: 'tr-clean-sofa', category: 'cleaning', title: 'Sofa & upholstery washing', priceMinor: 180000, skills: ['sofas', 'armchairs', 'stain removal'], description: 'On-site washing of a three-seat sofa and two armchairs. Dry in about six hours.' },
      { key: 'tr-clean-renovation', category: 'cleaning', title: 'Post-renovation cleaning', priceMinor: 600000, status: 'inactive', skills: ['construction dust'], description: 'Dust and paint residue removal after renovation. Paused until the new team starts.' },
    ],
  },
  {
    key: 'tr-plumb', market: 'tr', name: 'Burak Şahin', email: `burak.sahin@${EMAIL_DOMAIN}`, phone: '+905550000103',
    businessName: 'Usta Tesisat & Çilingir', experienceYears: 18, verification: 'verified', createdDaysAgo: 95,
    description: 'Plumbing and locksmith services on the European side. Camera leak detection without breaking tiles; 24/7 door opening.',
    details: { entityType: 'individual', commercialStatus: 'esnaf', legalName: 'Burak Şahin', tradeName: 'Usta Tesisat', taxOffice: 'Bakırköy', taxNumber: '2918374650', kepAddress: 'usta.tesisat@demo.kep.tr', registeredLocation: 'bakirkoy' },
    areas: [['bakirkoy', 15], ['sisli', 12]],
    availability: { days: MON_SAT, start: '08:00', end: '20:00' },
    credentials: [
      { type: 'service_authorisation', name: 'Leak detection service authorisation', issuer: 'Equipment manufacturer (demo)', number: 'SYB-90321', issuedYearsAgo: 3, expiresInYears: 2, isPublic: true },
    ],
    services: [
      { key: 'tr-plumb-leak', category: 'plumbing', title: 'Water leak detection', priceMinor: 175000, skills: ['thermal camera', 'acoustic detection'], description: 'Find hidden leaks with thermal and acoustic devices before opening any wall or floor.' },
      { key: 'tr-plumb-tap', category: 'plumbing', title: 'Tap & mixer replacement', priceMinor: 80000, skills: ['mixers', 'shower sets'], description: 'Replace kitchen or bathroom mixers and shower sets. Customer may supply the fitting.' },
      { key: 'tr-plumb-door', category: 'locksmith', title: 'Emergency door opening', priceMinor: 70000, skills: ['door opening', 'lock change', 'steel doors'], description: 'Damage-free opening of locked doors, with optional cylinder replacement.' },
    ],
  },
  {
    key: 'tr-appliance', market: 'tr', name: 'Zeynep Arslan', email: `zeynep.arslan@${EMAIL_DOMAIN}`, phone: '+905550000104',
    businessName: 'Beyaz Eşya Servis Merkezi', experienceYears: 9, verification: 'pending', createdDaysAgo: 30,
    description: 'Independent repair service for washing machines, refrigerators and dishwashers. Original spare parts with a six-month warranty.',
    details: { entityType: 'legal_entity', commercialStatus: 'tacir', legalName: 'Arslan Beyaz Eşya Servis Ltd. Şti.', tradeName: 'Beyaz Eşya Servis Merkezi', taxOffice: 'Maltepe', taxNumber: '6029384751', mersisNumber: '0602938475100014', kepAddress: 'arslan.servis@demo.kep.tr', registeredLocation: 'maltepe' },
    areas: [['maltepe', 15], ['kadikoy', 10], ['atasehir', 10]],
    availability: { days: MON_FRI, start: '09:00', end: '18:00' },
    credentials: [
      { type: 'service_authorisation', name: 'Appliance service authorisation', issuer: 'Appliance service association (demo)', number: 'SYB-77310', issuedYearsAgo: 2, expiresInYears: 2, isPublic: false },
    ],
    services: [
      { key: 'tr-appliance-washer', category: 'home-appliance-repair', title: 'Washing machine repair', priceMinor: 130000, skills: ['pumps', 'bearings', 'error codes'], description: 'Fault diagnosis and repair at your home. Parts are quoted before any work starts.' },
      { key: 'tr-appliance-fridge', category: 'home-appliance-repair', title: 'Refrigerator repair', priceMinor: 160000, skills: ['no-frost', 'thermostats', 'gas charge'], description: 'Repair cooling, frost and noise problems on single and double-door refrigerators.' },
      { key: 'tr-appliance-dishwasher', category: 'home-appliance-repair', title: 'Dishwasher repair', priceMinor: 120000, status: 'draft', skills: ['drain pumps', 'heaters'], description: 'Draining and heating repairs. Draft listing, not yet published.' },
    ],
  },
];

const customers = [
  { key: 'olivia', market: 'au', name: 'Olivia Bennett', email: `olivia.bennett@${EMAIL_DOMAIN}`, phone: '+61491570201', createdDaysAgo: 80 },
  { key: 'jack', market: 'au', name: 'Jack Wilson', email: `jack.wilson@${EMAIL_DOMAIN}`, phone: '+61491570202', createdDaysAgo: 72 },
  { key: 'chloe', market: 'au', name: 'Chloe Martin', email: `chloe.martin@${EMAIL_DOMAIN}`, phone: null, createdDaysAgo: 66 },
  { key: 'noah', market: 'au', name: 'Noah Taylor', email: `noah.taylor@${EMAIL_DOMAIN}`, phone: '+61491570204', createdDaysAgo: 60 },
  { key: 'isla', market: 'au', name: 'Isla Roberts', email: `isla.roberts@${EMAIL_DOMAIN}`, phone: null, createdDaysAgo: 55 },
  { key: 'lucas', market: 'au', name: 'Lucas Brown', email: `lucas.brown@${EMAIL_DOMAIN}`, phone: '+61491570206', createdDaysAgo: 40 },
  { key: 'can', market: 'tr', name: 'Can Yıldız', email: `can.yildiz@${EMAIL_DOMAIN}`, phone: '+905550000201', createdDaysAgo: 85 },
  { key: 'elif', market: 'tr', name: 'Elif Çelik', email: `elif.celik@${EMAIL_DOMAIN}`, phone: '+905550000202', createdDaysAgo: 78 },
  { key: 'emre', market: 'tr', name: 'Emre Öztürk', email: `emre.ozturk@${EMAIL_DOMAIN}`, phone: null, createdDaysAgo: 70 },
  { key: 'selin', market: 'tr', name: 'Selin Koç', email: `selin.koc@${EMAIL_DOMAIN}`, phone: '+905550000204', createdDaysAgo: 64 },
  { key: 'deniz', market: 'tr', name: 'Deniz Aydın', email: `deniz.aydin@${EMAIL_DOMAIN}`, phone: '+905550000205', createdDaysAgo: 50 },
  { key: 'merve', market: 'tr', name: 'Merve Polat', email: `merve.polat@${EMAIL_DOMAIN}`, phone: null, createdDaysAgo: 46 },
];

// scenario:
//   completed | in_progress | confirmed | pending | booking_cancelled  -> booked
//   open | quoted | matched | needs_information | declined | cancelled -> not booked
// targeted requests come from a service page (raw query = service title);
// public requests are free text that any provider in the category may quote.
// `service` is the listing that is (or will be) quoted; `quoteService: null`
// quotes without a listing.
const requests = [
  // Sydney - booked
  { key: 'r01', customer: 'olivia', location: 'parramatta', provider: 'au-electric', service: 'au-electric-socket', targeted: true, scenario: 'completed', day: -40, hour: 10, hours: 2, paid: true,
    review: { overall: 5, quality: 5, communication: 5, price: 4, punctuality: 5, text: 'Daniel replaced three old power points and added USB-C outlets in the kitchen. Arrived on time and left everything clean.' } },
  { key: 'r02', customer: 'chloe', location: 'newtown', provider: 'au-clean', service: 'au-clean-home', targeted: true, scenario: 'completed', day: -32, hour: 9, hours: 3, paid: true,
    review: { overall: 4, quality: 4, communication: 5, price: 4, punctuality: 4, text: 'Very thorough in the bathroom and kitchen. A little late because of traffic but messaged ahead.' } },
  { key: 'r03', customer: 'noah', location: 'bondi', provider: 'au-clean', service: 'au-clean-lease', category: 'cleaning', targeted: false, scenario: 'completed', day: -21, hour: 8, hours: 5, paid: true,
    rawQuery: 'End-of-lease clean for a 2-bedroom apartment before the final inspection', description: 'Carpets were steam cleaned already. Oven and balcony need attention.',
    budget: [35000, 45000], quoteMessage: 'Bond clean to agent checklist, including oven and balcony. Re-clean guarantee within 72 hours.',
    review: { overall: 5, quality: 5, communication: 5, price: 5, punctuality: 5, text: 'Got the full bond back. The agent said it was one of the cleanest exits this year.' } },
  { key: 'r04', customer: 'isla', location: 'burwood', provider: 'au-plumb', service: 'au-plumb-drain', category: 'plumbing', targeted: false, scenario: 'completed', day: -18, hour: 14, hours: 2, paid: true, urgency: 'high',
    rawQuery: 'Kitchen sink is blocked and drains very slowly', description: 'Plunger did not help. Old house with cast iron pipes.',
    quoteMessage: 'Likely a grease build-up further down the line. Price includes jetting and a camera check if needed.',
    conversation: [
      ['customer', 'Hi Ethan, is street parking OK? The driveway is shared.'],
      ['provider', 'Street parking is fine. I will bring the jetter, it fits in the van.'],
      ['customer', 'Great, see you Thursday afternoon.'],
    ],
    review: { overall: 4, quality: 5, communication: 3, price: 4, punctuality: 4, text: 'Fixed the blockage quickly. Would have liked a heads-up about the camera fee before he started.' } },
  { key: 'r05', customer: 'jack', location: 'chatswood', provider: 'au-cool', service: 'au-cool-aircon', targeted: true, scenario: 'completed', day: -12, hour: 10, hours: 2, paid: true },
  { key: 'r06', customer: 'olivia', location: 'parramatta', provider: 'au-electric', service: 'au-electric-lighting', category: 'electrician', targeted: false, scenario: 'in_progress', day: -1, hour: 13, hours: 4, paid: true,
    rawQuery: 'Install six LED downlights in the living room', description: 'Existing ceiling has two old halogen lights. Access through the roof cavity is possible.',
    quoteMessage: 'Six warm-white LED downlights on a dimmer, using the existing circuit.',
    conversation: [
      ['provider', 'Hi Olivia, could you clear a path to the manhole in the hallway cupboard?'],
      ['customer', 'Done. The dog will be outside.'],
      ['provider', 'Thanks! Running a bit over today, I will finish the last two lights tomorrow morning.'],
    ] },
  { key: 'r07', customer: 'lucas', location: 'manly', provider: 'au-cool', service: 'au-cool-washer', targeted: true, scenario: 'confirmed', day: 3, hour: 11, hours: 2, paid: true,
    conversation: [
      ['customer', 'The machine shows error E21 and will not drain.'],
      ['provider', 'That is usually the drain pump or a blocked filter. I will bring a replacement pump just in case.'],
    ] },
  { key: 'r08', customer: 'isla', location: 'burwood', provider: 'au-plumb', service: 'au-plumb-tap', category: 'plumbing', targeted: false, scenario: 'confirmed', day: 5, hour: 9, hours: 2, paid: false,
    rawQuery: 'Toilet cistern keeps running after flushing', description: null, quoteMessage: 'Will replace the inlet valve and flush washer. Parts included.' },
  { key: 'r09', customer: 'noah', location: 'bondi', provider: 'au-clean', service: 'au-clean-home', targeted: true, scenario: 'pending', day: 6, hour: 10, hours: 3 },
  { key: 'r10', customer: 'olivia', location: 'parramatta', provider: 'au-electric', service: 'au-electric-safety', targeted: true, scenario: 'booking_cancelled', day: 2, hour: 9, hours: 2, paid: true, refunded: true, cancelledDaysAgo: 1 },
  // Sydney - not booked
  { key: 'r11', customer: 'jack', location: 'chatswood', provider: 'au-cool', quoteService: null, category: 'home-appliance-repair', targeted: false, scenario: 'quoted', createdDaysAgo: 2, preferredDay: 4,
    rawQuery: 'Fridge is not cooling properly', description: 'Freezer is fine, the fridge section is warm. About six years old.', quoteAmountMinor: 18000,
    quoteMessage: 'Probably a blocked air duct or a failed fan. Diagnosis and minor repair included; parts quoted separately.' },
  { key: 'r12', customer: 'lucas', location: 'manly', category: 'air-conditioner-maintenance', targeted: false, scenario: 'open', createdDaysAgo: 1, preferredDay: 6,
    rawQuery: 'Air conditioner smells musty when turned on', description: 'Two split systems, one in each bedroom.', budget: [15000, 30000] },
  { key: 'r13', customer: 'isla', location: 'burwood', provider: 'au-plumb', service: 'au-plumb-drain', targeted: true, scenario: 'needs_information', createdDaysAgo: 1, preferredDay: 4,
    responseNote: 'Is the blocked drain inside or outside the house? A photo of the outdoor gully would help me bring the right equipment.',
    conversation: [['provider', 'Is the blocked drain inside or outside the house? A photo of the outdoor gully would help me bring the right equipment.']] },
  { key: 'r14', customer: 'lucas', location: 'manly', provider: 'au-clean', service: 'au-clean-lease', targeted: true, scenario: 'declined', createdDaysAgo: 5, preferredDay: 7,
    responseReason: 'service_area', responseNote: 'Sorry, Manly is outside the area we cover this month.' },
  { key: 'r15', customer: 'olivia', location: 'parramatta', provider: 'au-electric', quoteService: null, category: 'electrician', targeted: false, scenario: 'cancelled', createdDaysAgo: 9, preferredDay: 5, quoteWithdrawn: true,
    rawQuery: 'Replace three smoke alarms with interconnected ones', description: null, quoteAmountMinor: 39000,
    quoteMessage: 'Three hard-wired interconnected smoke alarms, supplied and installed.' },

  // Istanbul - booked
  { key: 'r16', customer: 'can', location: 'kadikoy', provider: 'tr-electric', service: 'tr-electric-socket', targeted: true, scenario: 'completed', day: -35, hour: 10, hours: 2, paid: true,
    review: { overall: 5, quality: 5, communication: 5, price: 5, punctuality: 5, text: 'Mehmet Usta changed all the sockets in the living room and checked the earthing. Very clean work.' } },
  { key: 'r17', customer: 'elif', location: 'besiktas', provider: 'tr-clean', service: 'tr-clean-home', targeted: true, scenario: 'completed', day: -27, hour: 9, hours: 4, paid: true,
    review: { overall: 5, quality: 5, communication: 4, price: 4, punctuality: 5, text: 'Two cleaners came exactly on time. Windows and kitchen cabinets look new.' } },
  { key: 'r18', customer: 'merve', location: 'bakirkoy', provider: 'tr-plumb', service: 'tr-plumb-leak', category: 'plumbing', targeted: false, scenario: 'completed', day: -20, hour: 13, hours: 2, paid: true, urgency: 'high',
    rawQuery: 'Water is leaking under the kitchen cabinet, need someone to find the source', description: 'The downstairs neighbour has a stain on the ceiling.',
    quoteMessage: 'Thermal camera detection first; repair is quoted separately once the leak is found.',
    conversation: [
      ['customer', 'The neighbour downstairs says the stain is getting bigger.'],
      ['provider', 'Please close the main valve under the sink until I arrive.'],
      ['customer', 'Closed it. Thank you!'],
      ['provider', 'Found it: a cracked fitting behind the dishwasher. Replaced, no tiles broken.'],
    ],
    review: { overall: 3, quality: 4, communication: 4, price: 2, punctuality: 3, text: 'Found the leak without breaking tiles, but the final price was higher than I expected.' } },
  { key: 'r19', customer: 'deniz', location: 'atasehir', provider: 'tr-appliance', service: 'tr-appliance-washer', category: 'home-appliance-repair', targeted: false, scenario: 'completed', day: -9, hour: 11, hours: 2, paid: true,
    rawQuery: 'Washing machine stops mid-cycle and shows an error code', description: null,
    quoteMessage: 'Likely the door lock or pressure switch. Diagnosis included; parts quoted on site.' },
  { key: 'r20', customer: 'selin', location: 'uskudar', provider: 'tr-electric', service: 'tr-electric-aircon', targeted: true, scenario: 'confirmed', day: 4, hour: 10, hours: 2, paid: true },
  { key: 'r21', customer: 'emre', location: 'sisli', provider: 'tr-clean', service: 'tr-clean-sofa', category: 'cleaning', targeted: false, scenario: 'confirmed', day: 2, hour: 14, hours: 3, paid: false,
    rawQuery: 'Need a three-seat sofa and two armchairs washed', description: 'Light grey fabric, one coffee stain on the sofa.',
    quoteMessage: 'On-site washing with stain treatment. Please leave windows open for drying.',
    conversation: [
      ['customer', 'Is the stain remover safe for a cat?'],
      ['provider', 'Yes, we use a pet-safe product. Keep the cat in another room until it dries.'],
    ] },
  { key: 'r22', customer: 'can', location: 'kadikoy', provider: 'tr-appliance', service: 'tr-appliance-fridge', targeted: true, scenario: 'pending', day: 7, hour: 10, hours: 2 },
  { key: 'r23', customer: 'emre', location: 'sisli', provider: 'tr-plumb', service: 'tr-plumb-door', category: 'locksmith', targeted: false, scenario: 'pending', day: 1, hour: 9, hours: 1, urgency: 'high',
    rawQuery: 'Front door lock is jammed, need it opened and the cylinder replaced', description: 'Steel door, the key turns but the latch does not move.',
    quoteMessage: 'Damage-free opening plus a new security cylinder.',
    conversation: [
      ['customer', 'Can you come early? I need to leave for work at 10.'],
      ['provider', 'I can be there at 9. Please confirm the booking when you see this.'],
    ] },
  { key: 'r24', customer: 'merve', location: 'bakirkoy', provider: 'tr-plumb', service: 'tr-plumb-tap', targeted: true, scenario: 'booking_cancelled', day: 3, hour: 15, hours: 1, cancelledDaysAgo: 0 },
  { key: 'r25', customer: 'deniz', location: 'atasehir', provider: 'tr-electric', service: 'tr-electric-lighting', targeted: true, scenario: 'booking_cancelled', day: -6, hour: 11, hours: 2, cancelledDaysAgo: 8 },
  // Istanbul - not booked
  { key: 'r26', customer: 'selin', location: 'uskudar', provider: 'tr-appliance', quoteService: null, category: 'home-appliance-repair', targeted: false, scenario: 'quoted', createdDaysAgo: 1, preferredDay: 3,
    rawQuery: 'Dishwasher does not drain at the end of the cycle', description: 'Water stays at the bottom, there is a humming sound.', quoteAmountMinor: 110000,
    quoteMessage: 'Probably the drain pump. Includes cleaning the filter and pump; a new pump would be quoted separately.',
    conversation: [
      ['customer', 'Do you bring a replacement pump with you?'],
      ['provider', 'Yes, we carry the most common pumps. Which brand is the dishwasher?'],
    ] },
  { key: 'r27', customer: 'elif', location: 'besiktas', provider: 'tr-clean', service: 'tr-clean-office', category: 'cleaning', targeted: false, scenario: 'quoted', createdDaysAgo: 3, preferredDay: 5,
    rawQuery: 'Weekly cleaning for a small office (80 m²)', description: 'Two rooms, a kitchenette and one bathroom. Friday evenings preferred.', budget: [250000, 400000],
    quoteMessage: 'First visit at the listed price; weekly contract rate can be discussed afterwards.' },
  { key: 'r28', customer: 'can', location: 'kadikoy', provider: 'tr-electric', quoteService: null, category: 'electrician', targeted: false, scenario: 'matched', createdDaysAgo: 4, preferredDay: 6,
    rawQuery: 'Install a ceiling fan in the bedroom', description: 'There is already a ceiling light point.', quoteAmountMinor: 140000,
    quoteMessage: 'Fan mounting on the existing light point with a separate wall control.' },
  { key: 'r29', customer: 'emre', location: 'sisli', category: 'plumbing', targeted: false, scenario: 'open', createdDaysAgo: 0, preferredDay: 9,
    rawQuery: 'Bathroom renovation: move the shower drain and replace pipes', description: 'Small bathroom, about 5 m². Tiles will be removed by another team.', budget: [1500000, 2500000] },
  { key: 'r30', customer: 'deniz', location: 'atasehir', provider: 'tr-appliance', service: 'tr-appliance-washer', targeted: true, scenario: 'cancelled', createdDaysAgo: 6, preferredDay: 4 },
];

const favorites = [
  ['olivia', 'au-electric'], ['chloe', 'au-clean'], ['noah', 'au-clean'], ['isla', 'au-plumb'], ['jack', 'au-cool'],
  ['can', 'tr-electric'], ['elif', 'tr-clean'], ['merve', 'tr-plumb'], ['selin', 'tr-electric'], ['deniz', 'tr-appliance'],
];

const feedback = [
  { user: 'chloe', type: 'suggestion', status: 'pending', createdDaysAgo: 4, subject: 'Save my usual cleaning time',
    description: 'It would be nice if the app remembered that I always book Thursday mornings.' },
  { user: 'merve', type: 'complaint', status: 'in_progress', createdDaysAgo: 15, subject: 'Final price higher than the quote',
    description: 'The leak repair cost more than the quoted detection price. I would like the difference explained.',
    adminResponse: 'Thanks Merve, we have asked the provider for an itemised breakdown and will update you within two days.' },
  { user: 'jack', type: 'other', status: 'resolved', createdDaysAgo: 25, subject: 'How do I change my phone number?',
    description: 'I got a new number and cannot find where to update it.',
    adminResponse: 'You can change it under Account > Profile. We have also updated it for you.' },
];

const campaigns = [
  { key: 'spring-clean', title: 'Spring cleaning week', description: 'Book a home, office or upholstery clean this week and get your place ready for the warmer months.',
    targetType: 'category', categories: ['cleaning'], startsInDays: -3, endsInDays: 11, published: true },
  { key: 'aircon-check', title: 'Pre-summer air-conditioner check', description: 'Get your split system serviced before the first heatwave.',
    targetType: 'service', services: ['au-cool-aircon', 'tr-electric-aircon'], startsInDays: 10, endsInDays: 40, published: false },
];

module.exports = {
  EMAIL_DOMAIN, admin, campaigns, customers, favorites, feedback, locations, markets, providers, requests,
};
