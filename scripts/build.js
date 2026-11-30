import { execSync } from "node:child_process";
import fs from "node:fs";

console.log("🚀 [Growvia Build]: Preparing frontend build...");

// 1. Verify build tool availability (in case PaaS ran npm install --production)
let hasVite = false;
try {
  execSync("npx --no-install vite --version", { stdio: "ignore" });
  hasVite = true;
} catch {}

if (!hasVite) {
  console.log("📦 [Growvia Build]: Vite not found in PATH. Installing dev/build tools...");
  try {
    execSync("npm install --include=dev", { stdio: "inherit" });
  } catch (err) {
    console.warn("⚠️ Notice during npm install --include=dev:", err.message);
  }
}

// 2. Build the frontend bundle
console.log("🚀 [Growvia Build]: Compiling frontend with Vite into backend/public...");
try {
  execSync("npm run build --workspace=frontend", { stdio: "inherit" });
} catch (wsErr) {
  console.log("ℹ️ Workspace build fallback to prefix...");
  execSync("npm --prefix frontend run build", { stdio: "inherit" });
}

// 3. Generate SEO files
console.log("🔍 [Growvia Build]: Generating production sitemap.xml and robots.txt...");
try {
  execSync("node scripts/generateSeoFiles.js", { stdio: "inherit" });
} catch (seoErr) {
  console.warn("⚠️ Non-fatal SEO file generation notice:", seoErr.message);
}

// 4. Optional Favicons
if (process.env.GENERATE_FAVICONS === "true") {
  console.log("🎨 [Growvia Build]: Generating production favicons and shortcut tiles...");
  try {
    execSync("python scripts/generateFaviconAndTiles.py", { stdio: "inherit" });
  } catch (e) {
    console.warn("⚠️ Favicon generator script skipped or failed:", e.message);
  }
}

// 5. Sync to dist/ for static host compatibility
if (fs.existsSync("backend/public")) {
  console.log("📁 [Growvia Build]: Syncing compiled assets to dist/ for static hosts...");
  try {
    fs.cpSync("backend/public", "dist", { recursive: true, force: true });
  } catch (e) {
    console.warn("⚠️ [Growvia Build]: Non-fatal notice copying to dist/:", e.message);
  }
  console.log("✅ [Growvia Build]: Assets built and synced successfully. Ready for deployment!");
} else {
  console.error("❌ [Growvia Build Error]: backend/public was not created!");
  process.exit(1);
}
