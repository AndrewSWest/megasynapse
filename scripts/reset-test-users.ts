#!/usr/bin/env tsx
/**
 * Reset Test Users Script
 * 
 * Resets all test users back to their original subscription states.
 * Use this after testing checkout flows or other subscription changes.
 * 
 * Usage: npm run reset-test-users
 */

import { resetTestUsers, isDevEnvironment } from "../server/testUsers";

async function main() {
  if (!isDevEnvironment()) {
    console.error("ERROR: This script can only be run in development environment");
    console.error("Make sure NODE_ENV=development and REPLIT_DEPLOYMENT is not set");
    process.exit(1);
  }

  console.log("Resetting test users to original state...\n");

  try {
    await resetTestUsers();
    console.log("\n✅ Test users reset successfully!");
    console.log("\nTest users available:");
    console.log("  - test-new-user      : No subscription (checkout flow)");
    console.log("  - test-trialing      : Active trial (15 days left)");
    console.log("  - test-active-basic  : Active Launch subscription");
    console.log("  - test-active-premium: Active Build subscription");
    console.log("  - test-expired       : Expired subscription (renewal flow)");
    console.log("  - test-past-due      : Past due payment (recovery flow)");
    process.exit(0);
  } catch (error) {
    console.error("Failed to reset test users:", error);
    process.exit(1);
  }
}

main();
