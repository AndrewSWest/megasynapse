#!/bin/bash

# Helper script for viewing CPU profiles on WSL

echo ""
echo "🔥 CPU Profile Viewer for WSL"
echo "=============================="
echo ""

# Get the latest profile (prefer new naming format, fallback to old)
LATEST_PROFILE=$(ls -t profiles/profile-*.cpuprofile profiles/CPU.*.cpuprofile 2>/dev/null | head -1)

if [ -z "$LATEST_PROFILE" ]; then
    echo "❌ No profiles found. Run 'npm run profile:single' or 'npm run profile:eval' first."
    exit 1
fi

echo "📊 Latest profile: $LATEST_PROFILE"
echo "   Size: $(du -h "$LATEST_PROFILE" | cut -f1)"
echo ""

# Convert Linux path to Windows path
WINDOWS_PATH="\\\\wsl\$\\Ubuntu$(pwd | sed 's/\//\\/g')\\profiles"
WINDOWS_FILE="$WINDOWS_PATH\\$(basename "$LATEST_PROFILE")"

echo "🪟 Windows Paths:"
echo "   Folder: $WINDOWS_PATH"
echo "   File:   $WINDOWS_FILE"
echo ""

echo "🌐 Viewing Options:"
echo ""
echo "   Option 1 (Easiest):"
echo "   1. Open https://www.speedscope.app/ in your Windows browser"
echo "   2. Go to Windows Explorer and paste: $WINDOWS_PATH"
echo "   3. Drag and drop $(basename "$LATEST_PROFILE") onto speedscope"
echo ""
echo "   Option 2 (Chrome DevTools):"
echo "   1. Open chrome://inspect in Chrome"
echo "   2. Click 'Open dedicated DevTools for Node'"
echo "   3. Go to 'Profiler' tab"
echo "   4. Click 'Load' and navigate to: $WINDOWS_PATH"
echo "   5. Select: $(basename "$LATEST_PROFILE")"
echo ""

echo "📁 All profiles:"
ls -lht profiles/profile-*.cpuprofile profiles/CPU.*.cpuprofile 2>/dev/null | awk '{print "   - " $9 " (" $5 ")"}'
echo ""
