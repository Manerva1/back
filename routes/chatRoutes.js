
// routes/chatRoutes.js
import express from "express";
import multer from "multer";
import path from "path";
import fs from "fs";
import Message from "../models/Message.js";
import authMiddleware from "../middleware/authMiddleware.js";

const router = express.Router();

/* ---------------------------------------------
   🟢 1. جلب الرسائل بين البائع والمشتري
--------------------------------------------- */
router.get("/messages/:productId/:buyerId", authMiddleware, async (req, res) => {
  const { productId, buyerId } = req.params;
  try {
    const msgs = await Message.find({ productId, buyerId })
      .sort({ timestamp: 1 })
      .populate("buyerId", "name profileImage")
      .populate("sellerId", "name profileImage");

    res.json(msgs);
  } catch (err) {
    console.error("❌ Error fetching messages:", err);
    res.status(500).json({ error: "Failed to fetch messages" });
  }
});

/* ---------------------------------------------
   🟢 2. رفع الصور أو الملفات (باستخدام multer)
--------------------------------------------- */

// 🟢 إنشاء مجلد لو مش موجود
const uploadDir = "uploads/chat";
if (!fs.existsSync(uploadDir)) fs.mkdirSync(uploadDir, { recursive: true });

// 🟢 إعداد multer
const storage = multer.diskStorage({
  destination: (req, file, cb) => cb(null, uploadDir),
  filename: (req, file, cb) => {
    const ext = path.extname(file.originalname);
    const uniqueName = Date.now() + "-" + Math.round(Math.random() * 1e9) + ext;
    cb(null, uniqueName);
  },
});

const upload = multer({ storage });

// 🟢 رفع الملف
router.post("/upload", authMiddleware, upload.single("file"), (req, res) => {
  try {
    if (!req.file) return res.status(400).json({ error: "No file uploaded" });

    const fileUrl = `/uploads/chat/${req.file.filename}`;
    const fileType = req.file.mimetype.startsWith("image") ? "image" : "file";

    res.json({ fileUrl, fileType });
  } catch (err) {
    console.error("❌ Upload error:", err);
    res.status(500).json({ error: "Upload failed" });
  }
});

export default router;
