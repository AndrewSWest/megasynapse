/**
 * Shared document message utilities
 * Used by both client (optimistic updates) and server (database persistence)
 * to ensure consistent message content
 */

/**
 * Builds the user message content for document generation requests.
 * This is the single source of truth for this message template.
 *
 * @param type - The document type slug (e.g., "business-plan")
 * @param isAmending - Whether this is amending an existing document
 * @param title - The human-readable document title (e.g., "Business Plan")
 * @returns The formatted message content
 */
export function buildDocumentGenerationPrompt(
  type: string,
  isAmending: boolean,
  title: string,
): string {
  return `${isAmending ? "Amend the" : "Generate a"} ${title} document from our conversation so far.`;
}
