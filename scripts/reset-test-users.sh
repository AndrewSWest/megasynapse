#!/bin/bash
# Reset Test Users Script
# Resets all test users back to their original subscription states.

NODE_ENV=development npx tsx scripts/reset-test-users.ts
