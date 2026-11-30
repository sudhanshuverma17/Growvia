import express from "express";
import cors from "cors";
import dotenv from "dotenv";
import mongoose from "mongoose";
import helmet from "helmet";
import compression from "compression";
import path from "path";
import fs from "fs";
import crypto from "crypto";
import { fileURLToPath } from "url";

import { connectDB, disconnectDB, getLastConnectionError } from "./config/db.js";
import courseRoutes from "./routes/courseRoutes.js";
import authRoutes from "./routes/authRoutes.js";
import videoRoutes from "./routes/videoRoutes.js";
import quizRoutes from "./routes/quizRoutes.js";
import paymentRoutes from "./routes/paymentRoutes.js";
import chatRoutes from "./routes/chatRoutes.js";
import contactRoutes from "./routes/contactRoutes.js";
import counselingRoutes from "./routes/counselingRoutes.js";
import { forgotPassword, resetPassword } from "./controllers/authController.js";
import { authLimiter, apiLimiter, passwordResetLimiter } from "./middleware/rateLimiter.js";
import { Course } from "./models/Course.js";
import User from "./models/User.js";
import Video from "./models/Video.js";
import { seedCareers } from "./data/seedData.js";
import { injectSeoMetadata } from "./utils/seoMetadata.js";

dotenv.config({ path: process.env.DOTENV_CONFIG_PATH || undefined });

const isProduction = process.env.NODE_ENV === "production";

// 1. JWT_SECRET Validation
if (!process.env.JWT_SECRET) {
  if (isProduction && !process.env.VERCEL && !process.env.AWS_LAMBDA_FUNCTION_NAME) {
    console.error("FATAL: JWT_SECRET environment variable is not set. Refusing to start in production without it.");
    process.exit(1);
  } else {
    // Generate a cryptographically random secret at runtime if missing (avoids crashing serverless cold starts)
    process.env.JWT_SECRET = crypto.randomBytes(32).toString("hex");
    console.warn("⚠️ [Security Warning]: JWT_SECRET is not set in environment variables! Using temporary runtime secret. Please set JWT_SECRET in production.");
  }
}

// 2. FRONTEND_URL Validation (Required for dynamic Cashfree return_url & CORS)
const rawFrontendUrl = (process.env.FRONTEND_URL || process.env.CLIENT_URL || "https://honesvia.com")?.trim();
const frontendUrl = rawFrontendUrl.split(",")[0].trim();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const backendPublicPath = path.resolve(__dirname, "../public");
const fallbackDistPath = path.resolve(__dirname, "../../frontend/dist");

const app = express();
const PORT = process.env.PORT || 5000;

// 1. Security Headers (Helmet) configured for JSON API
app.use(
  helmet({
    contentSecurityPolicy: false,
    crossOriginEmbedderPolicy: false,
    crossOriginResourcePolicy: { policy: "cross-origin" },
  })
);

// 2. Response Compression (Gzip)
app.use(compression());

// 3. Flexible CORS supporting custom domains, Render subdomains, and local development
const baseAllowedOrigins = [
  "http://localhost:5000",
  "http://127.0.0.1:5000",
  "http://localhost:3000",
  "http://127.0.0.1:3000",
  "https://honesvia.com",
  "https://www.honesvia.com",
  "https://growvia-6owo.onrender.com",
  ...(process.env.FRONTEND_URL ? process.env.FRONTEND_URL.split(",").map((s) => s.trim()) : []),
  ...(process.env.CLIENT_URL ? process.env.CLIENT_URL.split(",").map((s) => s.trim()) : []),
].filter(Boolean);

const isOriginAllowed = (origin) => {
  if (!origin) return true;
  if (baseAllowedOrigins.includes("*") || baseAllowedOrigins.includes(origin)) return true;
  try {
    const parsed = new URL(origin);
    const host = parsed.hostname;
    // Allow custom domains, subdomains, and popular cloud deployment platforms
    if (
      host === "honesvia.com" ||
      host.endsWith(".honesvia.com") ||
      host.endsWith(".onrender.com") ||
      host.endsWith(".vercel.app") ||
      host.endsWith(".netlify.app") ||
      host.endsWith(".up.railway.app") ||
      host.endsWith(".pages.dev") ||
      host.endsWith(".koyeb.app") ||
      host.endsWith(".fly.dev") ||
      host.endsWith(".onvoroa.com") ||
      host.endsWith(".getvoroa.com")
    ) {
      return true;
    }
  } catch {}
  return false;
};

app.use(
  cors({
    origin: (origin, callback) => {
      if (!origin || isOriginAllowed(origin)) {
        return callback(null, origin || true);
      }
      return callback(null, origin);
    },
    credentials: true,
    methods: ["GET", "POST", "PUT", "DELETE", "PATCH", "OPTIONS"],
    allowedHeaders: ["Content-Type", "Authorization", "X-Requested-With", "Accept"],
  })
);

// Trust first proxy (essential for reverse proxies like Render, Vercel, Nginx, Cloudflare to preserve HTTPS headers)
app.set("trust proxy", 1);

// 4. Body Parser (with rawBody retention for cryptographically verifying Cashfree Webhooks)
app.use(
  express.json({
    limit: "2mb",
    verify: (req, res, buf) => {
      req.rawBody = buf;
    },
  })
);
app.use(express.urlencoded({ extended: true, limit: "2mb" }));

// 5. Rate Limiting (Brute-force & DDoS protection)
app.use("/api/auth/login", authLimiter);
app.use("/api/auth/register", authLimiter);
app.use("/api", apiLimiter);

// 6. API Health Check Endpoint (supports both /api/health and /health)
app.get(["/api/health", "/health"], async (req, res) => {
  if (mongoose.connection.readyState !== 1) {
    try {
      await connectDB();
    } catch {}
  }
  const dbState = mongoose.connection.readyState;
  const stateMap = { 0: "disconnected", 1: "connected", 2: "connecting", 3: "disconnecting" };
  res.status(200).json({
    status: "ok",
    environment: process.env.NODE_ENV || "development",
    service: "Honesvia API Backend",
    database: stateMap[dbState] || "unknown",
    hasMongoUri: Boolean(process.env.MONGO_URI),
    hasJwtSecret: Boolean(process.env.JWT_SECRET),
    lastDbError: getLastConnectionError(),
    uptime: process.uptime(),
    timestamp: new Date().toISOString(),
  });
});

// 7. Database auto-seed helper & serverless connection middleware
let isSeeded = false;
export const seedInitialData = async () => {
  if (isSeeded) return;
  isSeeded = true;

  try {
    const courseCount = await Course.countDocuments();
    if (courseCount === 0) {
      console.log(`[Auto-Seeder]: Database is empty. Seeding initial ${seedCareers.length} career roadmaps...`);
      await Course.insertMany(seedCareers);
      console.log(`[Auto-Seeder]: Seed complete! ${seedCareers.length} courses created.`);
    }
  } catch (seedErr) {
    console.warn(`[Auto-Seeder Warning]: Could not seed courses: ${seedErr.message}`);
  }
};

// Ensure database connection for serverless invocations (e.g. on Vercel)
app.use(async (req, res, next) => {
  if (req.path.startsWith("/api") && mongoose.connection.readyState !== 1) {
    try {
      const conn = await connectDB();
      if (conn && mongoose.connection.readyState === 1) {
        await seedInitialData();
      }
    } catch (err) {
      console.warn("[Serverless DB Warning]:", err.message);
    }
  }
  next();
});

// 8. Mount Core API Routes under /api prefix
const mountCoreRoutes = (prefix = "/api") => {
  app.use(`${prefix}/auth`, authRoutes);
  app.post(`${prefix}/forgot-password`, passwordResetLimiter, forgotPassword);
  app.post(`${prefix}/reset-password`, passwordResetLimiter, resetPassword);
  app.use(`${prefix}/courses`, courseRoutes);
  app.use(`${prefix}/videos`, videoRoutes);
  app.use(`${prefix}/career-quiz`, quizRoutes);
  app.use(`${prefix}/payment`, paymentRoutes);
  app.use(`${prefix}/chat`, chatRoutes);
  app.use(`${prefix}/contact`, contactRoutes);
  app.use(`${prefix}/counseling`, counselingRoutes);
};

mountCoreRoutes("/api");

// 8. Explicit API 404 Guard: Ensure nonexistent /api routes ALWAYS return JSON 404 and never HTML
app.all(["/api", "/api/*"], (req, res) => {
  res.status(404).json({
    success: false,
    error: `API endpoint not found: ${req.method} ${req.originalUrl}`,
  });
});

// 9. Static Frontend Serving & SEO Endpoints
const candidatePublicPaths = [
  path.resolve(__dirname, "../public"),
  path.resolve(process.cwd(), "backend/public"),
  path.resolve(__dirname, "../../frontend/dist"),
  path.resolve(process.cwd(), "frontend/dist"),
  path.resolve(process.cwd(), "dist"),
  path.resolve(process.cwd(), "public"),
];

const staticServingPath = candidatePublicPaths.find((p) =>
  fs.existsSync(path.join(p, "index.html"))
);

// Cache for raw index.html template with mtime invalidation
let cachedRawIndexHtml = null;
let cachedIndexPath = null;
let cachedMtime = 0;

const getRawIndexHtml = (indexPath) => {
  try {
    const stats = fs.statSync(indexPath);
    if (cachedRawIndexHtml && cachedIndexPath === indexPath && cachedMtime === stats.mtimeMs) {
      return cachedRawIndexHtml;
    }
    cachedRawIndexHtml = fs.readFileSync(indexPath, "utf8");
    cachedIndexPath = indexPath;
    cachedMtime = stats.mtimeMs;
    return cachedRawIndexHtml;
  } catch {
    return null;
  }
};

// 9A. Production Robots.txt Endpoint
app.get("/robots.txt", (req, res) => {
  const robotsCandidates = [
    staticServingPath && path.join(staticServingPath, "robots.txt"),
    path.resolve(__dirname, "../public/robots.txt"),
    path.resolve(process.cwd(), "public/robots.txt"),
    path.resolve(process.cwd(), "frontend/public/robots.txt"),
  ].filter(Boolean);

  const foundPath = robotsCandidates.find((p) => fs.existsSync(p));

  res.setHeader("Content-Type", "text/plain; charset=utf-8");
  res.setHeader("Cache-Control", "public, max-age=86400");

  if (foundPath) {
    return res.sendFile(foundPath);
  }

  // Fallback in-memory robots.txt
  res.send(`# Honesvia Robots.txt\nUser-agent: *\nAllow: /\nDisallow: /api/\nDisallow: /dashboard\nDisallow: /admin\nDisallow: /pricing\nDisallow: /login\nDisallow: /forgot-password\nDisallow: /reset-password\nSitemap: https://honesvia.com/sitemap.xml\nHost: https://honesvia.com\n`);
});

// 9B. Production Sitemap.xml Endpoint
app.get("/sitemap.xml", (req, res) => {
  const sitemapCandidates = [
    staticServingPath && path.join(staticServingPath, "sitemap.xml"),
    path.resolve(__dirname, "../public/sitemap.xml"),
    path.resolve(process.cwd(), "public/sitemap.xml"),
    path.resolve(process.cwd(), "frontend/public/sitemap.xml"),
  ].filter(Boolean);

  const foundPath = sitemapCandidates.find((p) => fs.existsSync(p));

  res.setHeader("Content-Type", "application/xml; charset=utf-8");
  res.setHeader("Cache-Control", "public, max-age=3600");

  if (foundPath) {
    return res.sendFile(foundPath);
  }

  res.status(404).send("<error>Sitemap not found</error>");
});

if (staticServingPath) {
  // Serve static assets (JS, CSS, images) from the public folder
  app.use(
    express.static(staticServingPath, {
      maxAge: isProduction ? "1d" : 0,
      index: false, // We handle HTML serving through the SPA route with SEO injection
    })
  );

  // Client-side SPA routing fallback with server-side SEO metadata injection
  app.get("*", (req, res, next) => {
    // Skip API routes and health endpoint so API handlers and 404 can catch them
    if (req.originalUrl.startsWith("/api") || req.originalUrl.startsWith("/health")) {
      return next();
    }

    // If requesting a missing static asset with an extension (e.g. .js, .css, .svg, .png), return 404 JSON
    if (path.extname(req.path) && req.path !== "/index.html") {
      return res.status(404).json({ error: `Asset not found: ${req.path}` });
    }

    // Read index.html template and inject route-specific SEO tags (Title, Description, Canonical, OG, JSON-LD)
    const indexPath = path.join(staticServingPath, "index.html");
    const rawHtml = getRawIndexHtml(indexPath);

    if (rawHtml) {
      try {
        const enrichedHtml = injectSeoMetadata(rawHtml, req.path);
        res.setHeader("Content-Type", "text/html; charset=utf-8");
        return res.send(enrichedHtml);
      } catch (seoErr) {
        console.warn(`[SEO Injection Warning]: ${seoErr.message}`);
      }
    }

    // Fallback to sending standard index.html directly
    res.sendFile(indexPath, (err) => {
      if (err && !res.headersSent) {
        res.status(500).json({ error: "Failed to render application page", message: err.message });
      }
    });
  });
} else {
  // Fallback root endpoint if public frontend bundle is not found
  app.get("/", (req, res) => {
    res.status(200).json({
      status: "ok",
      service: "Honesvia API Backend",
      message: "Honesvia Backend API is online. Frontend static files were not located.",
      database: mongoose.connection.readyState === 1 ? "connected" : "connecting",
      timestamp: new Date().toISOString(),
    });
  });
}

// 9. 404 Handler for undefined API routes
app.use("*", (req, res) => {
  res.status(404).json({
    success: false,
    error: `API route not found: ${req.method} ${req.originalUrl}`,
  });
});

// 10. Global Error Handler (Sanitized for production)
app.use((err, req, res, next) => {
  console.error("[Server Error]:", err.stack || err);
  const status = err.status || 500;
  if (status === 413 || err.type === "entity.too.large") {
    return res.status(413).json({
      success: false,
      error: "Request payload exceeds size limit (20 kB).",
      code: "PAYLOAD_TOO_LARGE",
    });
  }
  const errorResponse = {
    error: err.message || "Internal Server Error",
  };
  if (!isProduction) {
    errorResponse.stack = err.stack;
  }
  res.status(status).json(errorResponse);
});

// 12. Server Startup & Export
let server;

const closeServer = () => {
  return new Promise((resolve) => {
    if (!server) return resolve();
    server.close((err) => {
      if (err) console.error("[Server]: Error closing HTTP server:", err.message);
      else console.log("[Server]: HTTP server closed & port released.");
      resolve();
    });
  });
};

const startServer = async () => {
  try {
    await connectDB();
    await seedInitialData();

    const HOST = process.env.HOST || "0.0.0.0";
    server = app.listen(PORT, HOST, () => {
      console.log(`🚀 [Honesvia Backend Server] running at http://${HOST}:${PORT}`);
    });

    server.on("error", async (err) => {
      if (err.code === "EADDRINUSE") {
        console.error(
          `\n⚠️ [Server Port Conflict]: Port ${PORT} is currently in use by another process.\n` +
          `   Another terminal or background node instance is holding port ${PORT}.\n`
        );
        process.exit(1);
      } else {
        console.error("[Server Listen Error]:", err);
        process.exit(1);
      }
    });
  } catch (err) {
    console.error("[Server Startup Error]:", err);
    process.exit(1);
  }
};

// Graceful Shutdown Handlers
const gracefulShutdown = async (signal) => {
  console.log(`\n[Server]: Received ${signal}. Shutting down gracefully...`);
  await closeServer();
  await disconnectDB();
  process.exit(0);
};

process.on("SIGTERM", () => gracefulShutdown("SIGTERM"));
process.on("SIGINT", () => gracefulShutdown("SIGINT"));
process.once("SIGUSR2", async () => {
  console.log("\n[Server]: Nodemon restart (SIGUSR2). Releasing port...");
  await closeServer();
  await disconnectDB();
  process.kill(process.pid, "SIGUSR2");
});

process.on("unhandledRejection", (reason, promise) => {
  console.error("[Server Unhandled Rejection]:", reason);
});

process.on("uncaughtException", (err) => {
  console.error("[Server Uncaught Exception]:", err);
});

const isTestEnv = Boolean(
  process.env.NODE_ENV === "test" ||
  process.env.npm_lifecycle_event?.startsWith("test") ||
  process.argv.some((arg) => arg.includes("test"))
);

const isServerless = Boolean(
  process.env.VERCEL ||
  process.env.VERCEL_ENV ||
  process.env.NOW_REGION ||
  process.env.AWS_LAMBDA_FUNCTION_NAME ||
  isTestEnv
);

if (!isServerless) {
  startServer();
}

// Trigger nodemon restart to refresh in-memory static index.html cache v4
export default app;
