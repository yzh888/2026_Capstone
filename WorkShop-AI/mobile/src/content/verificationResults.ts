const messages = {
  "en": {
    "pending": "Pending review",
    "verified": "Approved",
    "rejected": "Rejected",
    "newSubmission": "New submission",
    "submit": "Submit for verification",
    "suspended": "This provider is suspended and cannot submit an application.",
    "inactive": "An active provider account is required to submit an application."
  },
  "tr": {
    "pending": "İnceleme bekliyor",
    "verified": "Onaylandı",
    "rejected": "Reddedildi",
    "newSubmission": "Yeni başvuru",
    "submit": "Doğrulama için gönder",
    "suspended": "Bu hizmet sağlayıcı askıya alınmıştır ve başvuru gönderemez.",
    "inactive": "Başvuru göndermek için aktif bir hizmet sağlayıcı hesabı gereklidir."
  }
} as const;
export function verificationResultCopy(key: keyof typeof messages.en, locale = Intl.DateTimeFormat().resolvedOptions().locale) {
 return messages[locale.toLowerCase().startsWith('tr') ? 'tr' : 'en'][key];
}
