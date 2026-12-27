export type BooksInspectionItem = {
  itemId: string
  status: 'READY' | 'REVIEW' | 'FAILED' | 'PUBLISHED' | 'DONE'
  message: string
  details: {
    documents: number
    images: number
    checks: string[]
    changes: string[]
    issues: string[]
    rechecked: boolean
  }
}
