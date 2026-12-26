interface ImportMetaEnv {
  readonly VITE_API_BASE_URL?: string
  readonly VITE_REGISTRATION?: string
  readonly VITE_DEMO_EMAIL?: string
  readonly VITE_DEMO_PASSWORD?: string
  readonly VITE_EXPORT_MAX_ROWS?: string
}

interface ImportMeta {
  readonly env: ImportMetaEnv
}
