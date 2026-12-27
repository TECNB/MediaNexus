export type QuarkFolder = { id: string; name: string }

export type QuarkBook = QuarkFolder & {
  title: string
  part: string
  groupId: string
  sizeBytes: number | null
  shelf: 'PRESENT' | 'MISSING' | 'UNKNOWN'
  shelfReason: string
}

export type QuarkListing = {
  folders: QuarkFolder[]
  files: QuarkBook[]
  partial: boolean
}
