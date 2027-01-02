export interface TvFollow {
  tmdb: number
  season: number
  title: string
  total: number
  aired: number[]
  collected: number[]
  nextAir: string | null
  checked: number
  nextCheck: number | null
  message: string
  taskId: string | null
}
