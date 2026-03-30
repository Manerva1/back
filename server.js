import express from "express";
import mongoose from "mongoose";
import dotenv from "dotenv";
import cors from "cors";
import helmet from "helmet";
import cookieParser from "cookie-parser";
import mongoSanitize from "express-mongo-sanitize";
import http from "http";
import { Server } from "socket.io";
import multer from "multer";
import path from "path";

import authRoutes from "./routes/authRoutes.js";
import marketplaceRoutes from "./routes/marketplaceRoutes.js";
import cartRoutes from "./routes/cartRoutes.js";
import adminRoutes from "./routes/adminRoutes.js";
import ordersRoutes from "./routes/orders.js";
import paymentsRoutes from "./routes/payments.js";
import stockRoutes from "./routes/stockRoutes.js";
import swaphubRoutes from "./routes/swaphubRoutes.js";
import { initOrderSocket } from "./socketOrders.js";
import StockReservation from "./models/StockReservation.js";
import ProductVariant from "./models/ProductVariant.js";
import { csrfOriginCheck, sanitizeInputs } from "./middleware/security.js";
import { errorHandler, notFoundHandler } from "./middleware/errorHandler.js";

dotenv.config();

const app = express();
const PORT = process.env.PORT || 8081;
const MONGO_URI = process.env.MONGO_URI;

const defaultDevOrigins = [
  "http://localhost:5173",
  "http://localhost:8081",
  "http://127.0.0.1:5173",
  "http://127.0.0.1:8081",
];

const allowedOrigins = (
  process.env.CORS_ORIGIN || defaultDevOrigins.join(",")
)
  .split(",")
  .map((origin) => origin.trim())
  .filter(Boolean);

const isLocalDevOrigin = (origin) =>
  /^http:\/\/(localhost|127\.0\.0\.1):\d+$/.test(origin);

app.disable("x-powered-by");
app.use(
  helmet({
    crossOriginResourcePolicy: { policy: "cross-origin" },
  })
);
app.use(
  cors({
    origin(origin, callback) {
      if (!origin) return callback(null, true);
      if (allowedOrigins.includes(origin)) return callback(null, true);
      if (process.env.NODE_ENV !== "production" && isLocalDevOrigin(origin)) {
        return callback(null, true);
      }
      return callback(new Error("CORS blocked"));
    },
    credentials: true,
    methods: ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
    allowedHeaders: ["Content-Type", "Authorization"],
  })
);
app.use(cookieParser());
app.use(express.json({ limit: "1mb" }));
app.use(express.urlencoded({ extended: true, limit: "1mb" }));
app.use(mongoSanitize());
app.use(sanitizeInputs);
app.use(csrfOriginCheck(allowedOrigins));

app.use("/uploads", express.static(path.join(process.cwd(), "uploads")));
app.get("/", (_req, res) => res.send("Welcome to RafeeKy backend!"));

app.use("/api/auth", authRoutes);
app.use("/api/marketplace", marketplaceRoutes);
app.use("/api/cart", cartRoutes);
app.use("/api/swaphub", swaphubRoutes);
app.use("/api/admin", adminRoutes);
app.use("/api/orders", ordersRoutes);
app.use("/api/payments", paymentsRoutes);
app.use("/api/stock", stockRoutes);

const storage = multer.diskStorage({
  destination: (_req, _file, cb) => cb(null, "uploads/"),
  filename: (_req, file, cb) => {
    const ext = path.extname(file.originalname);
    const name = Date.now() + "-" + Math.random().toString(36).slice(2, 9);
    cb(null, `${name}${ext}`);
  },
});
const upload = multer({
  storage,
  limits: { fileSize: 12 * 1024 * 1024 },
});
app.post("/api/upload", upload.single("file"), (req, res) => {
  if (!req.file) return res.status(400).json({ message: "No file uploaded" });
  return res.json({ file: `/uploads/${req.file.filename}` });
});

mongoose
  .connect(MONGO_URI)
  .then(() => console.log("MongoDB connected"))
  .catch((err) => console.error("MongoDB error:", err));

const RELEASE_INTERVAL_MS = 60 * 1000;
async function releaseExpiredReservations() {
  try {
    const now = new Date();
    const expired = await StockReservation.find({
      status: "reserved",
      expiresAt: { $lt: now },
    }).limit(200);
    if (!expired || expired.length === 0) return;

    const session = await mongoose.startSession();
    session.startTransaction();
    for (const reservation of expired) {
      const qty = reservation.quantity || 0;
      await ProductVariant.findOneAndUpdate(
        { _id: reservation.variantId },
        { $inc: { stock_reserved: -qty } },
        { session }
      );
      reservation.status = "released";
      await reservation.save({ session });
    }
    await session.commitTransaction();
    session.endSession();
    console.log(`Released ${expired.length} expired reservations`);
  } catch (err) {
    console.error("Error releasing expired reservations", err);
  }
}
setInterval(releaseExpiredReservations, RELEASE_INTERVAL_MS);

const server = http.createServer(app);
const io = new Server(server, {
  cors: {
    origin(origin, callback) {
      if (!origin) return callback(null, true);
      if (allowedOrigins.includes(origin)) return callback(null, true);
      if (process.env.NODE_ENV !== "production" && isLocalDevOrigin(origin)) {
        return callback(null, true);
      }
      return callback(new Error("Socket CORS blocked"));
    },
    methods: ["GET", "POST"],
  },
});
const onlineSockets = new Map();
export { io, onlineSockets };

io.on("connection", (socket) => {
  socket.on("register", (userId) => {
    onlineSockets.set(String(userId), socket.id);
  });

  socket.on("disconnect", () => {
    for (const [uid, sid] of onlineSockets.entries()) {
      if (sid === socket.id) onlineSockets.delete(uid);
    }
  });
});

initOrderSocket(io);

app.use("/api", notFoundHandler);
app.use(errorHandler);

server.listen(PORT, () => {
  console.log(`Server running on http://localhost:${PORT}`);
});
