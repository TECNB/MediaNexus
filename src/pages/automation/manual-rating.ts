export function validManualRating(input: string) {
  return /^(?:[0-9](?:[.][0-9])?|10(?:[.]0)?)$/.test(input)
}
