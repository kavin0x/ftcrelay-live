export const PRODUCT = 'FTCRelay'
export const TAGLINE =
  'FTC mentoring with recorded sessions and verified volunteer hours.'

function envString(key: string): string | undefined {
  const v = import.meta.env[key]
  return typeof v === 'string' && v.trim() ? v.trim() : undefined
}

/** Optional white-label: set VITE_TEAM_* when deploying for one FTC team. */
export const TEAM_NAME = envString('VITE_TEAM_NAME')
export const TEAM_NUMBER = envString('VITE_TEAM_NUMBER')
export const TEAM_URL = envString('VITE_TEAM_URL')

export const hasTeamBranding = Boolean(TEAM_NAME && TEAM_NUMBER)

/** Optional footer / auth credit (e.g. team site or maintainer). */
export const SITE_CREDIT_NAME = envString('VITE_SITE_CREDIT_NAME')
export const SITE_CREDIT_URL = envString('VITE_SITE_CREDIT_URL')

export const hasSiteCredit = Boolean(SITE_CREDIT_NAME)

export const DEMO_MENTEE_EMAIL =
  envString('VITE_DEMO_MENTEE_EMAIL') ?? 'demo-mentee@ftcrelay.local'
export const DEMO_MENTOR_EMAIL =
  envString('VITE_DEMO_MENTOR_EMAIL') ?? 'demo-mentor@ftcrelay.local'
export const DEMO_MENTEE_PASSWORD = 'MenteeDemo1'
export const DEMO_MENTOR_PASSWORD = 'MentorDemo1'

export function heroEyebrow(): string {
  if (hasTeamBranding && TEAM_NAME && TEAM_NUMBER) {
    return `${TEAM_NAME} · FTC Team ${TEAM_NUMBER}`
  }
  return 'Built for FTC teams worldwide'
}