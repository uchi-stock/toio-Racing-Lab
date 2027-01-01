// OtherApps.jsx の型定義。既定値の無い分割代入の props は、「全て必須」と推論されるため、使わない props（currentAppId・tech など）も渡すことになる。それを防ぐ。
// react の型は、import せず、グローバルの React 名前空間を使う（AppShell.d.ts と同じ理由）。
export const OTHER_APPS_HUB_URL: string

export function hubLinkUrl(options?: { hubUrl?: string; category?: string; tech?: string }): string

export interface OtherAppsProps {
  apps?: Array<{ id: string; name: string; description?: string; url: string; loginRequired?: boolean; category?: string }>
  currentAppId?: string
  category?: string
  categoryLabel?: string
  tech?: string
  hubUrl?: string
  label?: string
}

export default function OtherApps(props: OtherAppsProps): React.ReactElement
