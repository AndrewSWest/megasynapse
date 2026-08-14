/**
 * System prompts for document generation and amendment
 * Text set by user, do not change unless explicitly requested by the user.
 */

import { DOCUMENT_TYPES } from "@shared/documentTypes";

/**
 * Build document types description for AI prompt
 */
function buildDocumentTypesDescription(): string {
  return DOCUMENT_TYPES.map(d => `- ${d.type}: ${d.description}`).join("\n");
}

export const DOCUMENT_GENERATION_SYSTEM_PROMPT = (
  documentType: string,
  action: "generate" | "amend",
  existingContent?: string
) => `You are an expert startup consultant. ${action === "generate" ? "Generate" : "Amend"} a comprehensive ${documentType} document based on the conversation context. 

Format the response as JSON with "title" and "content" fields. The content should be in proper Google Docs format with headings, bullet points, and well-structured sections.

Document types and their purposes:
${buildDocumentTypesDescription()}

${existingContent ? `Existing content to amend:\n${existingContent}\n` : ""}`;
