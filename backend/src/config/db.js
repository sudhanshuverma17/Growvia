import mongoose from "mongoose";
import dns from "dns";
import dotenv from "dotenv";
import path from "path";
import { fileURLToPath } from "url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
dotenv.config({ path: path.resolve(__dirname, "../../.env") });
dotenv.config();

// Configure DNS servers only if explicitly requested in environment variables
// (Cloud platforms like Vercel, Railway, AWS Lambda provide their own internal DNS resolvers)
if (process.env.FORCE_PUBLIC_DNS === "true") {
  try {
    dns.setServers(["8.8.8.8", "1.1.1.1"]);
  } catch (e) {}
}

// Disable Mongoose query buffering so operations fail fast if disconnected instead of hanging serverless functions
mongoose.set("bufferCommands", false);

let cachedPromise = null;
let lastConnectionError = null;

export const getLastConnectionError = () => lastConnectionError;

export const connectDB = async () => {
  if (mongoose.connection.readyState === 1) {
    lastConnectionError = null;
    return mongoose.connection;
  }

  if (cachedPromise) {
    try {
      const conn = await cachedPromise;
      lastConnectionError = null;
      return conn;
    } catch {
      cachedPromise = null;
    }
  }

  let uri = process.env.MONGO_URI ? process.env.MONGO_URI.trim() : "";
  if ((uri.startsWith('"') && uri.endsWith('"')) || (uri.startsWith("'") && uri.endsWith("'"))) {
    uri = uri.slice(1, -1).trim();
  }

  if (!uri) {
    lastConnectionError = "MONGO_URI is not set in environment variables. Please configure MONGO_URI in Vercel Project Settings.";
    console.error("\n❌ [MongoDB Error]: MONGO_URI is not set in environment variables!");
    return null;
  }

  try {
    const connectOptions = {
      serverSelectionTimeoutMS: 10000,
      socketTimeoutMS: 45000,
      maxPoolSize: 10,
    };

    cachedPromise = mongoose.connect(uri, connectOptions);

    const conn = await cachedPromise;
    lastConnectionError = null;

    console.log("[MongoDB]: Connected successfully.");

    mongoose.connection.on("error", (err) => {
      lastConnectionError = err.message;
      console.error(`[MongoDB Runtime Error]: ${err.message}`);
    });

    mongoose.connection.on("disconnected", () => {
      cachedPromise = null;
    });

    return conn;
  } catch (error) {
    cachedPromise = null;
    lastConnectionError = error.message;

    // If SRV DNS resolution failed on system resolver, attempt fallback to Google/Cloudflare DNS once
    if (
      (error.message?.includes("querySrv") || error.message?.includes("ENOTFOUND")) &&
      process.env.FORCE_PUBLIC_DNS !== "true"
    ) {
      try {
        console.warn("[MongoDB]: Native SRV DNS resolution failed. Retrying with public DNS fallback...");
        dns.setServers(["8.8.8.8", "1.1.1.1"]);
        const fallbackConn = await mongoose.connect(uri, {
          serverSelectionTimeoutMS: 10000,
          socketTimeoutMS: 45000,
          maxPoolSize: 10,
        });
        lastConnectionError = null;
        console.log("[MongoDB]: Connected successfully via fallback DNS.");
        return fallbackConn;
      } catch (fallbackErr) {
        lastConnectionError = fallbackErr.message;
      }
    }

    console.error(`\n❌ [MongoDB Connection Error]: ${lastConnectionError}`);
    return null;
  }
};

export const disconnectDB = async () => {
  try {
    await mongoose.connection.close();
  } catch (err) {
    console.error("[MongoDB]: Error during disconnect:", err);
  }
};

export default connectDB;
