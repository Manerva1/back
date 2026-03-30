
// routes/cartRoutes.js
import express from "express";
import { protect } from "../middleware/authMiddleware.js";
import {
  getMyCart,
  addToCart,
  removeFromCart,
  clearCart,
} from "../controllers/cartController.js";

const router = express.Router();

// ✅ Get cart for logged-in user
router.get("/me", protect, getMyCart);

// ✅ Add item to cart
router.post("/add", protect, addToCart);

// ✅ Remove item from cart
router.post("/remove", protect, removeFromCart);

// ✅ Clear cart
router.delete("/clear", protect, clearCart);

export default router;
