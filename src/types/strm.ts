export type StrmTask = {
  id: string
  label: string
  group: string
  running: boolean | null
  sourcePath?: string | null
  outputPath?: string | null
}

export type StrmTasks = {
  tasks: StrmTask[]
  fetchedAt: string
}

export type StrmTaskLog = {
  taskId: string
  text: string
  truncated: boolean
  fetchedAt: string
}

export type StrmApiResponse<T> = {
  code: number
  message: string
  data: T | null
}

export type StrmRunResult = {
  taskId: string
  status: 'SUBMITTED' | 'UNKNOWN' | 'SKIPPED'
  message: string
}
