# Profiling Guide for Eval Tests

This guide explains how to profile eval tests using flame graphs and other visualization tools to identify performance bottlenecks.

## Overview

This project provides **two profiling approaches** for eval tests:

### 1. Chrome DevTools Inspector (Recommended for Investigation) ⭐
- **Best for:** Investigating specific performance issues
- **Pros:** See TypeScript source files, actual function names, interactive timeline
- **Cons:** Requires manual Chrome DevTools interaction
- **Commands:** `npm run profile:inspect` or `profile:inspect:single`

### 2. Node.js --cpu-prof with Speedscope
- **Best for:** Quick profiling, automated profiling, CI/CD
- **Pros:** Fully automated, generates shareable .cpuprofile files
- **Cons:** No TypeScript source maps (shows compiled JavaScript)
- **Commands:** `npm run profile:eval` or `profile:single`

### Available Tools
- **Chrome DevTools Inspector**: Live profiling with TypeScript source map support
- **Node.js --cpu-prof**: Built-in V8 CPU profiler (no dependencies)
- **Speedscope**: Web-based flame graph viewer for .cpuprofile files
- **v8-profiler-next**: Optional programmatic profiling for specific code sections

**Note:** While Clinic.js is installed, it has compatibility issues with Jest's ESM configuration.

## Quick Start

### Profile All Eval Tests

Generate a CPU profile for all eval tests:

```bash
npm run profile:eval
```

This will:
1. Run all tests in `server/__tests__/eval`
2. Generate a `.cpuprofile` file in `profiles/`
3. You can then view it with speedscope or Chrome DevTools

### Profile a Specific Test

To profile a single test file:

```bash
npm run profile:single -- server/__tests__/eval/semanticSearchEval.test.ts --testTimeout=60000 --runInBand
```

### View Generated Profiles

After profiling, view the results interactively:

```bash
# For WSL users (easiest method)
npm run profile:view:wsl

# Start speedscope and select a profile file (Linux/Mac)
npm run profile:view

# Or open a specific profile directly
speedscope profiles/CPU.*.cpuprofile
```

The WSL helper (`profile:view:wsl`) shows Windows paths and instructions for accessing profiles from Windows Explorer.

## Chrome DevTools Inspector Profiling (Recommended for Source Maps)

### Why Use Inspector?

The `--cpu-prof` method above has a limitation: **it doesn't support TypeScript source maps**. You'll see compiled JavaScript function names and "anonymous" functions instead of your actual TypeScript code.

**Chrome DevTools Inspector provides:**
- ✅ **TypeScript source file names** (`.ts` instead of `.js`)
- ✅ **Actual function names** from your services
- ✅ **Interactive timeline** with memory profiling
- ✅ **Ability to set breakpoints** during profiling
- ❌ Requires manual Chrome DevTools interaction

### Profile All Eval Tests with Inspector

```bash
npm run profile:inspect
```

### Profile a Specific Test with Inspector

```bash
npm run profile:inspect:single -- server/__tests__/eval/semanticSearchEval.test.ts
```

### Workflow for WSL Users

1. **Run the inspector command** (it will pause and show instructions)
2. **Open Chrome in Windows** and navigate to: `chrome://inspect`
3. **Click "Open dedicated DevTools for Node"**
4. **Go to the "Performance" tab**
5. **Click the Record button** (⚫)
6. **Test starts automatically** - wait for it to complete
7. **Stop recording** (⏹) to see the flame graph

### Enabling Network Track (Recommended)

To see what's happening during idle/waiting periods (like OpenAI API calls):

**Before starting your first recording:**

1. **Click the ⚙️ gear icon** in the Performance tab (top-right)
2. **Enable these options:**
   - ✅ **Network** - Shows HTTP requests in the timeline
   - ✅ Screenshots (optional - helps correlate timing)
   - ✅ Memory (optional - see memory usage)
3. **Close settings** and record normally

**What the Network track shows:**

```
Timeline View:
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
Main:     ▭ (code) ▬▬▬▬▬▬ (idle) ▬▬▬▬▬▬ (code) ▭
Network:           ▬▬▬▬▬▬▬▬▬▬▬▬▬▬
                   ↑ This is your API call
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
```

**Hover over network bars to see:**
- URL (e.g., `https://api.openai.com/v1/embeddings`)
- Duration (e.g., 1.2s)
- Timing breakdown:
  - **Queueing**: Waiting to start
  - **Request sent**: Upload time
  - **Waiting (TTFB)**: **← This is your inference/processing time**
  - **Content Download**: Download time

**For eval tests, you'll typically see:**
- `POST api.openai.com/v1/embeddings` - Embedding generation (100-500ms)
- `POST api.openai.com/v1/chat/completions` - AI inference (1-3s)
- Database queries (if using remote DB) - Usually fast (<100ms)

**Alternative: Use Network Tab Alongside Performance**

If you don't see the Network track:

1. **Before profiling**: Open the **Network tab** in DevTools
2. **Click "Preserve log"** checkbox
3. **Switch to Performance tab** and record
4. **After recording**: Check Network tab to see all requests with timing

This shows the same information but in a different view.

### What You'll See

Instead of:
```
anonymous (from internal/modules/cjs/loader.js)
  └─ anonymous (from index.js)
     └─ anonymous (from googleapis.js)
```

You'll see:
```
semanticSearchEval.test.ts:25
  └─ ragService.searchWithRAG
     └─ embeddingService.generateEmbeddings
        └─ OpenAI.embeddings.create
```

### Comparing the Two Methods

| Feature | --cpu-prof (speedscope) | Inspector (Chrome DevTools) |
|---------|------------------------|------------------------------|
| TypeScript source maps | ❌ No | ✅ Yes |
| Automatic | ✅ Yes | ❌ Manual steps |
| Shareable files | ✅ .cpuprofile | ❌ Must export manually |
| WSL friendly | ✅ Yes | ⚠️ Need Windows browser |
| Function names | Compiled JS | TypeScript source |
| Best for | Quick profiling, CI | Deep investigation |

**Recommendation:** Use Inspector when investigating specific performance issues. Use --cpu-prof for quick checks and automated profiling.

## Available Commands

| Command | Description |
|---------|-------------|
| `npm run profile:eval` | CPU profile for all eval tests (speedscope) |
| `npm run profile:single -- <test-file>` | CPU profile for specific test (speedscope) |
| `npm run profile:inspect` | Live profile all eval tests (Chrome DevTools, source maps) ⭐ |
| `npm run profile:inspect:single -- <test-file>` | Live profile specific test (Chrome DevTools, source maps) ⭐ |
| `npm run profile:view` | Open speedscope to view profiles (Linux/Mac) |
| `npm run profile:view:wsl` | Show WSL paths and viewing instructions (WSL users) |
| `speedscope <file>` | Open specific .cpuprofile file |

## Understanding Flame Graphs

### How to Read Flame Graphs

Flame graphs show the call stack over time:

- **X-axis (width)**: Time spent in that function
- **Y-axis (height)**: Call stack depth
- **Wider boxes**: More time spent (potential bottlenecks)
- **Color**: Random (not meaningful, just for visual separation)

### What to Look For

1. **Wide plateaus**: Functions consuming significant CPU time
2. **Tall stacks**: Deep call chains that might benefit from optimization
3. **Repeated patterns**: Functions called many times that could be cached

### Interactive Features in Speedscope

Speedscope flame graphs are interactive:

- **Click** a box to zoom into that subtree
- **Hover** to see function details and timing
- **Search** (Ctrl+F / Cmd+F) for specific function names
- **View modes**: Switch between Time Order, Left Heavy, and Sandwich views
- **Pan and Zoom**: Use mouse wheel or trackpad to navigate large profiles

## Mapping Performance to Source Code

### TypeScript Source Maps

The project is configured to generate source maps, so flame graphs will show:

- **Original TypeScript file paths** (e.g., `server/services/ragService.ts:45`)
- **Original function names** from your TypeScript code
- **Line numbers** matching your source files

### Opening Files from Profiles

When you see a performance issue:

1. Note the file path and line number from the flame graph
2. Open the file in your editor: `server/services/ragService.ts:45`
3. The flame graph shows the exact function consuming CPU time

### Using Chrome DevTools

For .cpuprofile files (from v8-profiler-next):

1. Open Chrome: `chrome://inspect`
2. Click "Open dedicated DevTools for Node"
3. Go to "Profiler" tab
4. Click "Load" and select your .cpuprofile file
5. View flame chart with clickable links to source code

### VSCode Integration

VSCode can open .cpuprofile files:

1. Install "VS Code Flame Graph Viewer" extension
2. Open the .cpuprofile file in VSCode
3. Click on flame graph boxes to jump to source code

## Programmatic Profiling with v8-profiler-next

For fine-grained control over specific test cases:

```typescript
import * as v8Profiler from 'v8-profiler-next';
import * as fs from 'fs';

describe('Performance test', () => {
  let profile: any;

  beforeAll(() => {
    // Start profiling before tests
    v8Profiler.startProfiling('my-test', true);
  });

  afterAll(() => {
    // Stop and save profile after tests
    profile = v8Profiler.stopProfiling('my-test');
    profile.export((error: Error | null, result: string) => {
      fs.writeFileSync('./profiles/my-test.cpuprofile', result);
      profile.delete();
    });
  });

  it('runs expensive operation', async () => {
    // Your test code here
  });
});
```

Then view the profile:

```bash
# Using speedscope
speedscope profiles/my-test.cpuprofile

# Or using Chrome DevTools
# Open chrome://inspect and load the file
```

## Common Performance Patterns

### Identifying Hot Paths

Hot paths appear as wide boxes in flame graphs:

1. Look for the widest boxes (most CPU time)
2. Check if the function is:
   - Called frequently (optimization opportunity)
   - Doing redundant work (caching opportunity)
   - Using inefficient algorithms (refactoring opportunity)

### Database Query Performance

For eval tests hitting the database:

- Wide boxes in database client code → slow queries
- Many small boxes in query code → too many queries (N+1 problem)
- Look for queries in loops that could be batched

### Embedding/AI Performance

For tests using embeddings or AI:

- Wide boxes in `embeddingService` → slow embedding generation
- Multiple calls to OpenAI → could batch or cache
- Cross-encoder overhead → visible in `crossEncoder.ts`

### Search Performance

For RAG and search tests:

- Wide boxes in `bm25Search` → text processing bottleneck
- Vector similarity calculations → visible in `ragService`
- Reranking overhead → visible in fusion/diversity modules

## Output Files

Profiling generates `.cpuprofile` files in the `profiles/` directory with descriptive names:

```
profiles/
├── profile-eval-all-12345.cpuprofile          # All eval tests
├── profile-semanticSearchEval-12345.cpuprofile # Specific test
├── profile-minimalEval-12345.cpuprofile        # Specific test
└── profile-all-12345.cpuprofile                # All tests (no pattern)
```

**Naming Convention:**
- `profile-eval-all-${pid}.cpuprofile` - All eval tests (`npm run profile:eval`)
- `profile-<testname>-${pid}.cpuprofile` - Specific test file
- `profile-all-${pid}.cpuprofile` - All tests with no pattern specified

The `${pid}` is the process ID, ensuring unique filenames when running multiple profiles.

These files are standard V8 CPU profiles that can be opened with:
- **Speedscope**: `speedscope profiles/profile-*.cpuprofile`
- **Chrome DevTools**: chrome://inspect → Profiler → Load
- **VSCode**: Install "VS Code Flame Graph Viewer" extension

### Viewing Saved Reports

```bash
# Interactive web viewer (recommended)
speedscope profiles/profile-semanticSearchEval-12345.cpuprofile

# Or start speedscope and select file from UI
npm run profile:view

# WSL users: Get Windows paths
npm run profile:view:wsl
```

## Best Practices

### Before Profiling

1. **Close other applications** to reduce noise
2. **Run on realistic data** - use actual eval test data
3. **Disable unnecessary features** - already done with `CROSS_ENCODER_ENABLED=false`
4. **Run multiple times** - performance can vary

### During Analysis

1. **Start with Clinic Doctor** - it recommends which tool to use
2. **Focus on the widest boxes** - biggest impact
3. **Ignore Node.js internals** - focus on your code
4. **Look for patterns** - repeated issues are worth fixing

### After Optimization

1. **Profile again** - verify improvements
2. **Compare before/after** - save reports for comparison
3. **Check for regressions** - ensure you didn't slow other paths

## Troubleshooting

### Source Maps Not Working

If you see compiled code instead of TypeScript:

1. Check `jest.config.js` has source map config (already configured)
2. Verify `tsconfig.json` allows source maps
3. Ensure `.map` files are generated during test runs

### Profiles Too Large

If flame graphs are overwhelming:

1. Profile a single test instead of all tests
2. Use `--testNamePattern` to run specific test cases
3. Reduce test data size if possible

### Out of Memory

If profiling crashes:

1. Increase Node memory: `NODE_OPTIONS=--max-old-space-size=4096 npm run profile:eval`
2. Profile fewer tests at once
3. Reduce test iterations or data size

### WSL: Speedscope Doesn't Open Browser

If you're on WSL (Windows Subsystem for Linux) and speedscope doesn't open your browser automatically, use one of these methods:

**Option 1: Use Speedscope Web (Easiest)** ⭐
1. Open https://www.speedscope.app/ in your Windows browser
2. Open Windows Explorer and navigate to: `\\wsl$\Ubuntu\home\<your-username>\megasynapse\chat-claude-worktree\profiles\`
3. Drag and drop a `.cpuprofile` file onto the speedscope web page

**Option 2: Access via WSL network path**
```bash
# Get your current directory
pwd
# Example output: /home/username/megasynapse/chat-claude-worktree

# In Windows, open File Explorer and go to:
# \\wsl$\Ubuntu\home\username\megasynapse\chat-claude-worktree\profiles\
```
Then use Chrome DevTools or drag to speedscope.app

**Option 3: Use Chrome DevTools**
1. Open Chrome in Windows: `chrome://inspect`
2. Click "Open dedicated DevTools for Node"
3. Go to "Profiler" tab
4. Click "Load" and browse to: `\\wsl$\Ubuntu\home\...\profiles\`
5. Select the `.cpuprofile` file

**Option 4: Set up WSL browser integration**
```bash
# Add to ~/.bashrc or ~/.zshrc
export BROWSER="/mnt/c/Program Files/Google/Chrome/Application/chrome.exe"

# Reload shell
source ~/.bashrc
```

## Examples

### Example: Profile Semantic Search

```bash
# Profile semantic search eval
npm run profile:single -- server/__tests__/eval/semanticSearchEval.test.ts

# This generates: profile-semanticSearchEval-<pid>.cpuprofile

# View the profile
speedscope profiles/profile-semanticSearchEval-*.cpuprofile

# Look for:
# - Embedding generation time (embeddingService.ts)
# - Vector similarity calculations (ragService.ts)
# - BM25 scoring overhead (bm25Search.ts)
# - Reranking time (rrfFusion.ts, mmrDiversity.ts)
```

### Example: Profile All Eval Tests

```bash
# Profile all eval tests at once
npm run profile:eval

# This generates: profile-eval-all-<pid>.cpuprofile

# View it
npm run profile:view:wsl  # For WSL users
# or
speedscope profiles/profile-eval-all-*.cpuprofile
```

### Example: Compare Two Approaches

```bash
# Profile before optimization
npm run profile:single -- server/__tests__/eval/semanticSearchEval.test.ts
# Generates: profile-semanticSearchEval-12345.cpuprofile
cp profiles/profile-semanticSearchEval-*.cpuprofile profiles/before-optimization.cpuprofile

# Make your optimization changes

# Profile after optimization
npm run profile:single -- server/__tests__/eval/semanticSearchEval.test.ts
# Generates: profile-semanticSearchEval-67890.cpuprofile
cp profiles/profile-semanticSearchEval-*.cpuprofile profiles/after-optimization.cpuprofile

# View both profiles in speedscope to compare
speedscope profiles/before-optimization.cpuprofile profiles/after-optimization.cpuprofile
```

## Additional Resources

- [Node.js CPU Profiling](https://nodejs.org/en/docs/guides/simple-profiling/) - Official Node.js profiling guide
- [Speedscope](https://www.speedscope.app/) - Interactive flame graph viewer
- [Flame Graph Introduction](http://www.brendangregg.com/flamegraphs.html) - Brendan Gregg's flame graph guide
- [v8-profiler-next GitHub](https://github.com/hyj1991/v8-profiler-next) - Programmatic profiling library
- [Chrome DevTools Performance](https://developer.chrome.com/docs/devtools/performance/) - Alternative profile viewer

## Getting Help

If you have questions about profiling or need help interpreting results:

1. Check this documentation first
2. Look at the flame graph tooltips in speedscope for function timing details
3. Try Chrome DevTools for source-mapped views
4. Review the Node.js profiling documentation for advanced options
