import { execSync } from "node:child_process";
import fs from "node:fs";

console.log("🚀 [Growvia Build]: Compiling frontend with Vite into backend/public...");
execSync("npm --prefix frontend run build", { stdio: "inherit" });

console.log("🔍 [Growvia Build]: Generating production sitemap.xml and robots.txt...");
execSync("node scripts/generateSeoFiles.js", { stdio: "inherit" });

// Only run favicon generator if explicitly requested (avoids missing Python/PIL errors in Node cloud environments)
if (process.env.GENERATE_FAVICONS === "true") {
  console.log("🎨 [Growvia Build]: Generating production favicons and shortcut tiles...");
  try {
    execSync("python scripts/generateFaviconAndTiles.py", { stdio: "inherit" });
  } catch (e) {
    console.warn("⚠️ Favicon generator script skipped or failed:", e.message);
  }
}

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
