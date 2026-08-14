export function getDocumentPrompt(documentTitle: string, isAmend: boolean): string {
  if (isAmend) {
    return `I'd like you to update my ${documentTitle}. What additional details would help improve it?`;
  }
  return `I'd like you to create a ${documentTitle} for my startup. What basic details do I need to provide to get started?`;
}
