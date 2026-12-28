import "dotenv/config";
import express from "express";
import cors from "cors";
import helmet from "helmet";
import { rateLimit } from "express-rate-limit";
import { connectDB } from "./config/db.js";
import { toNodeHandler } from "better-auth/node";
import { getAuth } from "./config/auth.js";
import { createIndexes } from "./config/indexes.js";
import categoriesRoutes from "./modules/categories/categories.routes.js";
import listingsRoutes from "./modules/listings/listings.routes.js";
import sellerApplicationsRoutes from "./modules/sellerApplications/sellerApplications.routes.js";
import ordersRoutes from "./modules/orders/orders.routes.js";
import paymentsRoutes from "./modules/payments/payments.routes.js";
import reviewsRoutes from "./modules/reviews/reviews.routes.js";
import analyticsRoutes from "./modules/analytics/analytics.routes.js";
import aiRoutes from "./modules/ai/ai.routes.js";

const app = express();
const PORT = process.env.PORT || 5000;

// 1. Security headers
app.use(helmet());

// 2. Strict CORS
app.use(
  cors({
    origin: process.env.CLIENT_URL,
    credentials: true,
  })
);

// 2a. Ensure MongoDB is connected before handling requests (Vercel serverless safe)
let dbReadyPromise = null;
app.use(async (req, res, next) => {
  try {
    if (!dbReadyPromise) {
      dbReadyPromise = (async () => {
        await connectDB();
        await createIndexes();
      })();
    }
    await dbReadyPromise;
    next();
  } catch (error) {
    dbReadyPromise = null;
    next(error);
  }
});

// 2b. Better Auth routes (must be before express.json)
app.all("/api/auth/*splat", (req, res) => {
  return toNodeHandler(getAuth())(req, res);
});

// 3. Body parser with size limit (prevents huge payload attacks)
app.use(express.json({ limit: "1mb" }));

// 4. Global rate limiter
const limiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 100,
  standardHeaders: true,
  legacyHeaders: false,
  message: { success: false, message: "Too many requests. Try again later." },
});
app.use("/api", limiter);

app.get("/", (req, res) => {
  res.status(200).json({
    success: true,
    message: "Bechedaw API is live",
  });
});


// 5. Health check route
app.get("/api/health", (req, res) => {
  res.status(200).json({
    success: true,
    message: "Bechedaw API is running",
    environment: process.env.NODE_ENV || "development",
  });
});

app.use("/api/categories", categoriesRoutes);
app.use("/api/listings", listingsRoutes);
app.use("/api/seller-applications", sellerApplicationsRoutes);
app.use("/api/orders", ordersRoutes);
app.use("/api/payments", paymentsRoutes);
app.use("/api/reviews", reviewsRoutes);
app.use("/api/analytics", analyticsRoutes);
app.use("/api/ai", aiRoutes);

// 6. 404 handler for unknown routes
app.use((req, res) => {
  res.status(404).json({ success: false, message: "Route not found" });
});

// 7. Global error handler (hides stack traces in production)
app.use((err, req, res, next) => {
  console.error("Server Error:", err.message);
  res.status(err.status || 500).json({
    success: false,
    message:
      process.env.NODE_ENV === "production"
        ? "Internal server error"
        : err.message,
  });
});

// 8. Local dev server only; Vercel imports the exported `app` directly
if (process.env.NODE_ENV !== "production") {
  connectDB()
    .then(() => createIndexes())
    .then(() => {
      app.listen(PORT, () => {
        console.log(`Server running on http://localhost:${PORT}`);
      });
    })
    .catch((error) => {
      console.error("Failed to start server:", error.message);
      process.exit(1);
    });
}

export default app;
