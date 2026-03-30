
import express from "express";
import multer from "multer";
import path from "path";
import { auth } from "../middleware/auth.js"; // لازم يكون عندك ميدل وير auth

const router = express.Router();

// إعداد التخزين (Multer)
const storage = multer.diskStorage({
  destination(req, file, cb) {
    cb(null, "uploads/"); // مكان التخزين
  },
  filename(req, file, cb) {
    cb(null, Date.now() + "-" + file.originalname); // اسم الملف
  },
});

const upload = multer({ storage });

export default router;
