#!/bin/bash

# Profile Jest tests using Chrome DevTools Inspector with source map support
# Usage: ./scripts/profile-inspect.sh [test-pattern] [additional-jest-args...]

set -e

echo ""
echo "🔍 Chrome DevTools Inspector Profiling"
echo "======================================="
echo ""

# Get test pattern from first argument (if provided)
TEST_PATTERN=""
if [ $# -gt 0 ] && [[ "$1" != --* ]]; then
    TEST_PATTERN="$1"
    shift
fi

# Display what we're profiling
if [ -z "$TEST_PATTERN" ]; then
    echo "📋 Profiling: All tests"
else
    echo "📋 Profiling: $TEST_PATTERN"
fi
echo ""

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

# Get local IP for WSL users
if grep -qi microsoft /proc/version 2>/dev/null; then
    # WSL detected
    WSL_HOST_IP=$(cat /etc/resolv.conf | grep nameserver | awk '{print $2}')
    INSPECTOR_NOTE="🪟 WSL DETECTED: Use Windows browser to connect"
    INSPECTOR_URL="Open chrome://inspect in Windows Chrome"
else
    INSPECTOR_NOTE="💻 Open chrome://inspect in your browser"
    INSPECTOR_URL="chrome://inspect"
fi

echo "━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━"
echo "📌 IMPORTANT: Chrome DevTools Setup Required"
echo "━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━"
echo ""
echo "$INSPECTOR_NOTE"
echo ""
echo "Steps to start profiling:"
echo ""
echo "  1️⃣  Open Chrome and navigate to: $INSPECTOR_URL"
echo ""
echo "  2️⃣  Click 'Open dedicated DevTools for Node'"
echo "     (or click 'inspect' next to the target)"
echo ""
echo "  3️⃣  Go to the 'Performance' tab in DevTools"
echo ""
echo "  4️⃣  Click the Record button (⚫)"
echo ""
echo "  5️⃣  The test will start running automatically"
echo ""
echo "  6️⃣  Wait for the test to complete"
echo ""
echo "  7️⃣  Stop recording (⏹) to see the flame graph"
echo ""
echo "━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━"
echo ""
echo "✨ Benefits of Inspector Profiling:"
echo "   • See actual TypeScript source files (.ts)"
echo "   • Function names from your code (not 'anonymous')"
echo "   • Interactive timeline and memory profiling"
echo "   • Can set breakpoints during profiling"
echo ""
echo "⏳ Starting Node.js inspector..."
echo "   The process will pause until DevTools connects."
echo ""
echo "Press Ctrl+C to cancel if needed."
echo ""
echo "━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━"
echo ""

# Run Node.js with inspector (pauses on first line until debugger attaches)
NODE_ENV=test CROSS_ENCODER_ENABLED=false node \
  --inspect-brk=0.0.0.0:9229 \
  --enable-source-maps \
  "$JEST_CMD" \
  "${JEST_ARGS[@]}"

echo ""
echo "✅ Test execution completed!"
echo ""
echo "📊 Your performance profile is now visible in Chrome DevTools."
echo "   You should see TypeScript file names and function names!"
echo ""
