/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_TEAM_NAME?: string
  readonly VITE_TEAM_NUMBER?: string
  readonly VITE_TEAM_URL?: string
  readonly VITE_SITE_CREDIT_NAME?: string
  readonly VITE_SITE_CREDIT_URL?: string
  readonly VITE_DEMO_MENTEE_EMAIL?: string
  readonly VITE_DEMO_MENTOR_EMAIL?: string
}

interface ImportMeta {
  readonly env: ImportMetaEnv
}