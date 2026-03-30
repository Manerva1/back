// routes/marketplaceCheckout.js
import express from "express";
import { protect } from "../middleware/authMiddleware.js";
import MarketplaceProduct from "../models/MarketplaceProduct.js";
import MarketplaceOrder from "../models/MarketplaceOrder.js";
import { io } from "../server.js";

const router = express.Router();

// إنشاء أوردر جديد
router.post("/create", protect, async (req, res) => {
  try {
    const { items, shippingAddress, phone, buyerName, paymentMethod } = req.body;

    if (!items || items.length === 0) {
      return res.status(400).json({ message: "Cart is empty" });
    }

    // نحسب الـ total
    let total = 0;
    const orderItems = [];

    for (const item of items) {
      const product = await MarketplaceProduct.findById(item.productId);
      if (!product) return res.status(404).json({ message: `Product ${item.productId} not found` });

        orderItems.push({
          product: product._id,
          quantity: item.quantity,
          price: product.price,
          seller: product.seller,
          seen: false,
        });

      total += product.price * item.quantity;
    }

    const newOrder = await MarketplaceOrder.create({
      buyer: req.user.id,
      products: orderItems,
      total,
      paymentMethod: paymentMethod || "cash",
      shippingAddress,
      phone,
      buyerName,
    });

    // 🔔 إشعار الـ Admin + البائع
    io.emit("admin:new-order", newOrder);

    res.status(201).json({ message: "Order created", order: newOrder });
  } catch (error) {
    console.error("Marketplace checkout error:", error);
    res.status(500).json({ message: "Server error" });
  }
});

export default router;
