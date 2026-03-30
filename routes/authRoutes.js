
import { Router } from "express";
import rateLimit from "express-rate-limit";
import {
  registerCustomer,
  registerStore,
  login,
  me,
  registerAdmin,
  verifyEmail,
  resendVerificationEmail,
  refreshAccessToken,
  logout,
} from "../controllers/authController.js";
import { protect } from "../middleware/authMiddleware.js";

// -----------------------------
// 📸 Upload Profile Image
// -----------------------------
import multer from "multer";
import path from "path";
import { uploadProfileImage } from "../controllers/uploadController.js";

const router = Router();
const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 10,
  standardHeaders: true,
  legacyHeaders: false,
  message: { message: "Too many requests, please try again later." },
});

// ✅ إعداد التخزين للصور
const storage = multer.diskStorage({
  destination: (req, file, cb) => {
    cb(null, "uploads/");
  },
  filename: (req, file, cb) => {
    cb(null, `${Date.now()}-${file.originalname}`);
  },
});
const upload = multer({ storage });

// ✅ راوت رفع صورة البروفايل
router.post("/upload-profile", upload.single("profileImage"), uploadProfileImage);

// -----------------------------
// 📌 Student / Store / Admin Routes
// -----------------------------
router.post("/register", registerCustomer);
router.post("/register/customer", registerCustomer);
router.post("/register/student", registerCustomer);
router.post("/register/store", registerStore);
router.post("/register/admin", registerAdmin); // ✅ Admin من الـ controller
router.post("/login", authLimiter, login);
router.post("/refresh", refreshAccessToken);
router.post("/logout", logout);
router.post("/resend-verification", authLimiter, resendVerificationEmail);
router.get("/me", protect, me);
router.get("/verify-email", verifyEmail);
router.get("/verify/:token", verifyEmail);

export default router;
