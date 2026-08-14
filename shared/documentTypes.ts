/**
 * Shared document types definition
 * Single source of truth for all document type metadata
 * Used by both client (UI rendering) and server (generation, labeling)
 */

export interface DocumentTypeInfo {
  type: string;
  title: string;
  description: string;
}

export const DOCUMENT_TYPES: DocumentTypeInfo[] = [
  { type: "business-plan", title: "Business Plan", description: "Comprehensive business strategy and financial plan" },
  { type: "market-research", title: "Market Research", description: "Research your target market and competition" },
  { type: "testimonials", title: "Testimonials", description: "Customer feedback and testimonials" },
  { type: "branding-guide", title: "Branding Guide", description: "Visual identity and brand guidelines" },
  { type: "pitch-deck", title: "Pitch Deck", description: "Investor presentation and pitch materials" },
  { type: "icp", title: "ICP (Ideal Customer Profile)", description: "Define your perfect customer" },
  { type: "roadmap", title: "Roadmap", description: "Product development timeline" },
  { type: "assumptions-risks", title: "Assumptions & Risks", description: "Key assumptions and risk assessment" },
  { type: "customer-interviews", title: "Customer Interviews", description: "Interview scripts and findings" },
  { type: "experiment-plan", title: "Experiment Plan", description: "Validation experiments and tests" },
  { type: "prd", title: "PRD (Product Requirements)", description: "Detailed product specifications" },
  { type: "gtm", title: "GTM (Go to Market) Brief", description: "Market entry strategy and tactics" },
  { type: "traction", title: "Traction Metrics", description: "Key performance indicators and growth metrics" },
  { type: "vision-mission", title: "One-Page Vision / Mission", description: "Company vision and mission statement" },
  { type: "recruiting", title: "Recruiting Scorecard", description: "Hiring criteria and evaluation framework" },
];

/**
 * Get document title by type slug
 * Falls back to title-casing the type if not found
 */
export function getDocumentTitle(type: string): string {
  const docType = DOCUMENT_TYPES.find(d => d.type === type);
  if (docType) {
    return docType.title;
  }
  return type
    .replace(/-/g, " ")
    .replace(/\b\w/g, (l: string) => l.toUpperCase());
}

/**
 * Get full document type info by type slug
 */
export function getDocumentTypeInfo(type: string): DocumentTypeInfo | undefined {
  return DOCUMENT_TYPES.find(d => d.type === type);
}

/**
 * Check if a type is a valid document type
 */
export function isValidDocumentType(type: string): boolean {
  return DOCUMENT_TYPES.some(d => d.type === type);
}
