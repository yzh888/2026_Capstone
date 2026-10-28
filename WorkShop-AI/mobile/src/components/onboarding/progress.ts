// Keep the two platform policies equivalent; completion is never stored locally.
export type Progress = 'completed' | 'incomplete' | 'unknown';
export type OnboardingProfile = { businessName: string; experienceYears: number; verificationStatus: string; operationalStatus?: string };
export function profileProgress(profile: OnboardingProfile | null, name: string): Progress {
  if (!profile) return 'unknown';
  return profile.businessName.trim().length >= 2 && profile.businessName.trim().length <= 160 && name.trim().length >= 2 && name.trim().length <= 120 ? 'completed' : 'incomplete';
}
export function serviceProgress(totals: (number | null)[], profile: OnboardingProfile | null, accountStatus: string): Progress {
  if (totals.some(total => total !== null && total > 0)) return 'completed';
  const complete = totals.length === 4 && totals.every(total => total === 0);
  const visible = profile?.operationalStatus === 'active' && accountStatus === 'active' && !['rejected', 'suspended'].includes(profile.verificationStatus);
  return complete && visible ? 'incomplete' : 'unknown';
}
export function verificationCopy(status?: string) {
  switch (status) {
    case 'verified': return 'Your provider verification is verified.';
    case 'pending': return 'Your provider verification is pending. View your profile for the current status.';
    case 'rejected': return 'Your provider verification was rejected. Review your profile and certificates.';
    case 'suspended': return 'Your provider verification is suspended. View your profile for the current status.';
    case 'unverified': return 'Your provider verification is unverified. You can add or review certificates in your profile.';
    default: return 'Provider verification status is unavailable. View your profile to check it.';
  }
}
