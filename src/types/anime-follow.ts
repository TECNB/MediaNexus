export type AnimeFollowCandidate = {
  id: string
  candidate_ref: string
  title: string
  original_title: string
  cover: string | null
  season: number
  group: string | null
  resolution: string | null
  subtitle: string | null
  source: string | null
  rss_url: string
  subscribed: boolean
}

export type AnimeFollowSearchResult = {
  items: AnimeFollowCandidate[]
  total: number
}

export type AnimeFollowSubscriptionResult = {
  status: 'added' | 'exists'
  rule_id: number | null
  message: string
}
