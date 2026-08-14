#!/bin/bash

# Profile Jest tests with custom naming based on test pattern
# Usage: ./scripts/profile-jest.sh [test-pattern] [additional-jest-args...]

set -e

# Get test pattern from first argument (if provided)
TEST_PATTERN=""
if [ $# -gt 0 ] && [[ "$1" != --* ]]; then
    TEST_PATTERN="$1"
    shift
fi

# Determine profile name based on pattern
if [ -z "$TEST_PATTERN" ]; then
    # No pattern provided - profiling all tests
    PROFILE_NAME="profile-all-\${pid}.cpuprofile"
elif [[ "$TEST_PATTERN" == "server/__tests__/eval" ]] || [[ "$TEST_PATTERN" == "server/__tests__/eval/" ]]; then
    # Profiling all eval tests (exact match)
    PROFILE_NAME="profile-eval-all-\${pid}.cpuprofile"
else
    # Extract test name from path
    # Example: server/__tests__/eval/semanticSearchEval.test.ts -> semanticSearchEval
    CLEAN_NAME=$(echo "$TEST_PATTERN" | sed 's|.*/||' | sed 's|\.test\.ts$||' | sed 's|\.test\.js$||' | sed 's|[^a-zA-Z0-9-]|-|g')

    # If name is too long (more than 50 chars), truncate it
    if [ ${#CLEAN_NAME} -gt 50 ]; then
        CLEAN_NAME="${CLEAN_NAME:0:50}"
    fi

    PROFILE_NAME="profile-${CLEAN_NAME}-\${pid}.cpuprofile"
fi

# Create profiles directory
mkdir -p profiles

# Construct Jest command with test pattern if provided
JEST_CMD="./node_modules/jest/bin/jest.js"
if [ -n "$TEST_PATTERN" ]; then
    JEST_ARGS=("$TEST_PATTERN")
else
    JEST_ARGS=()
fi

# Add any additional arguments passed to the script
JEST_ARGS+=("$@")

# Ensure --runInBand is present (required for reliable profiling)
if [[ ! " ${JEST_ARGS[@]} " =~ " --runInBand " ]]; then
    JEST_ARGS+=("--runInBand")
fi

# Ensure --testTimeout is set (default to 60000ms if not provided)
if [[ ! " ${JEST_ARGS[@]} " =~ " --testTimeout" ]]; then
    JEST_ARGS+=("--testTimeout=60000")
fi

# Display what we're profiling
echo ""
echo "🔥 Profiling with Node.js CPU Profiler"
echo "======================================="
echo "Profile name: ${PROFILE_NAME}"
echo "Test pattern: ${TEST_PATTERN:-<all tests>}"
echo "Output dir:   ./profiles"
echo ""

# Run Node.js with CPU profiling
NODE_ENV=test CROSS_ENCODER_ENABLED=false node \
  --cpu-prof \
  --cpu-prof-name="$PROFILE_NAME" \
  --cpu-prof-dir=./profiles \
  "$JEST_CMD" \
  "${JEST_ARGS[@]}"

# Show the generated profile
GENERATED_FILE=$(ls -t profiles/*.cpuprofile 2>/dev/null | head -1)
if [ -n "$GENERATED_FILE" ]; then
    echo ""
    echo "✅ Profile generated: $GENERATED_FILE"
    echo "   Size: $(du -h "$GENERATED_FILE" | cut -f1)"
    echo ""
    echo "View with: npm run profile:view:wsl"
    echo ""
fi
