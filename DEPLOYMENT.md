# Growvia Deployment Guide

This guide covers everything required to deploy the **Growvia** Career Guidance Platform into production on **Vercel, Render, Railway, Netlify, or Docker**.

---

## 🏗️ Architecture Overview

Growvia supports multiple deployment strategies out of the box:
1. **Full-Stack on Vercel (Serverless + Edge CDN)**: Vercel Edge CDN serves the static React frontend from `backend/public`, while `/api/*` and `/health` execute through the Express serverless function (`api/index.js`).
2. **Unified Node Service on Render / Railway / Fly.io / VPS**: A single Node process serves both the backend API and the compiled frontend SPA bundle on `http://0.0.0.0:PORT`.
3. **Split Deployment**: Frontend deployed statically on **Vercel / Netlify / Cloudflare Pages**, and Backend deployed on **Render / Railway / Fly.io / AWS**, connected to **MongoDB Atlas**.

---

## 🗄️ Database Setup (MongoDB Atlas)

1. Go to [MongoDB Atlas](https://www.mongodb.com/cloud/atlas) and create a free account.
2. Create a shared cluster (M0 sandbox).
3. Under **Database Access**: Create a database user (e.g. `growvia_admin`) with a secure password.
4. Under **Network Access**: Add IP Address `0.0.0.0/0` (Allow access from anywhere) so cloud platforms can connect.
5. Under **Clusters > Connect**: Select **Connect your application** (Drivers: Node.js) and copy the connection string:
   ```
   mongodb+srv://<username>:<password>@cluster0.xxxxx.mongodb.net/growvia?retryWrites=true&w=majority
   ```

---

## 🚀 Option 1: Full-Stack on Vercel (Recommended for Vercel)

The repository includes root and backend `vercel.json` configurations pre-tuned for Vercel:

### Deploying from Project Root (Simplest):
1. Import your **Growvia** repository in [Vercel](https://vercel.com).
2. Leave **Root Directory** as `./` (default).
3. Framework Preset: **Other**.
4. Build Command: `node scripts/build.js` (or leave default).
5. Output Directory: `backend/public`.
6. Add Environment Variables:
   | Key | Value | Description |
   |---|---|---|
   | `MONGO_URI` | `mongodb+srv://...` | MongoDB Atlas connection string |
   | `JWT_SECRET` | `your_32_char_secret` | JWT signing secret |
   | `NODE_ENV` | `production` | Production environment |
   | `FRONTEND_URL` | `https://your-app.vercel.app` | Allowed CORS origin |
7. Click **Deploy**.

### Deploying Backend Folder only:
1. Set **Root Directory** to `backend`.
2. Framework Preset: **Other**.
3. Build Command: `echo "Backend ready"`.
4. Output Directory: `public`.
5. Add `MONGO_URI`, `JWT_SECRET`, `NODE_ENV=production`.
6. Click **Deploy**.

---

## ☁️ Option 2: Long-Running Service on Render / Railway / VPS

Growvia includes a `Procfile` and binds to `0.0.0.0:${PORT}` for container platforms:

### On Voroa (getvoroa.com):
1. Sign in to your [Voroa Dashboard](https://getvoroa.com).
2. Click **New Web Service** and connect your **GitHub repository**.
3. Configure Service Settings:
   - **Environment / Runtime**: `Node.js` (Select Node 20)
   - **Root Directory**: `./` (leave empty / default)
   - **Build Command**: `npm run build`
   - **Start Command**: `npm start`
4. Add Environment Variables:
   - `MONGO_URI` = your MongoDB connection string
   - `JWT_SECRET` = your 32+ character secret
   - `NODE_ENV` = `production`
5. Click **Deploy**. Voroa will assign an `https://<your-app>.onvoroa.com` URL.

### On Railway:
1. Create a **New Project** > **Deploy from GitHub repo**.
2. Select your repository.
3. Railway automatically detects `Procfile` (`web: npm start`).
4. Set Environment Variables:
   - `MONGO_URI` = your MongoDB connection string
   - `JWT_SECRET` = your secret
   - `NODE_ENV` = `production`
5. Click **Deploy**.

### On Render:
1. Create a **New Web Service**.
2. Build Command: `npm run build`
3. Start Command: `npm start`
4. Set Environment Variables (`MONGO_URI`, `JWT_SECRET`, `NODE_ENV=production`).
5. Click **Deploy**.

---

## 🌐 Option 3: Split Deployment (Frontend on Vercel / Netlify + Backend on Render / Railway)

### Step A: Deploy Backend
1. Deploy `backend` to Render or Railway as a Web Service.
2. Note your backend URL (e.g. `https://growvia-backend.onrender.com`).

### Step B: Deploy Frontend
1. In Vercel or Netlify, select root directory `frontend`.
2. Build Command: `npm run build`
3. Output Directory: `dist`
4. Set Environment Variable:
   - `VITE_API_URL` = `https://growvia-backend.onrender.com`
5. `_redirects` and `vercel.json` are already included in `frontend/` to handle SPA routing automatically.

---

## 🐳 Option 4: Docker Container

```dockerfile
FROM node:20-alpine AS builder
WORKDIR /app
COPY package*.json ./
COPY frontend/package*.json ./frontend/
COPY backend/package*.json ./backend/
RUN npm install
COPY . .
RUN npm run build

FROM node:20-alpine AS runner
WORKDIR /app
ENV NODE_ENV=production
COPY --from=builder /app/package*.json ./
COPY --from=builder /app/backend ./backend
COPY --from=builder /app/dist ./dist
WORKDIR /app
EXPOSE 5000
CMD ["npm", "start"]
```

---

## 🧪 Verification Commands

```bash
# 1. Compile production frontend & SEO files
npm run build

# 2. Start backend server
npm start

# 3. Test API Health check
curl http://localhost:5000/api/health
```
