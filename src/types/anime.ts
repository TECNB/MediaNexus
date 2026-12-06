export type JavaApiResponse<TData> = {
  code: number
  message: string
  data: TData | null
}
