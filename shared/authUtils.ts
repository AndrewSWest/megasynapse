/**
 * List of email domains that receive complimentary access.
 * All emails matching these domains get free "basic" tier access.
 */
const COMPLIMENTARY_DOMAINS = ["megasynapse.com"];

/**
 * Checks if an email address belongs to a complimentary access domain.
 * @param email The user's email address
 * @returns true if the email should receive complimentary access
 */
export function isComplimentaryEmail(email: string | null | undefined): boolean {
  if (!email) return false;
  
  const normalizedEmail = email.toLowerCase().trim();
  const domain = normalizedEmail.split("@")[1];
  
  if (!domain) return false;
  
  return COMPLIMENTARY_DOMAINS.includes(domain);
}
