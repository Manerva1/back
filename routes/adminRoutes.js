
import { Router } from "express";
import { protect, admin } from "../middleware/authMiddleware.js";
import User from "../models/User.js";
import Product from "../models/Product.js"; // SwapHub
import MarketplaceProduct from "../models/MarketplaceProduct.js"; // Marketplace
import ProductVariant from "../models/ProductVariant.js";
import Order from "../models/Order.js";
import MarketplaceOrder from "../models/MarketplaceOrder.js"; // ضيفيه
import Coupon from "../models/Coupon.js";
import { readSettings, writeSettings } from "../utils/settings.js";
const router = Router();

/**
 * 📊 Admin Stats
 */
router.get("/stats", protect, admin, async (req, res) => {
  try {
    const usersCount = await User.countDocuments();
    const storesCount = await User.countDocuments({ userType: "store" });
    const swapHubCount = await Product.countDocuments();
    const marketplaceCount = await MarketplaceProduct.countDocuments();
    const ordersCount = await Order.countDocuments();

    res.json({
      usersCount,
      storesCount,
      swapHubProductsCount: swapHubCount,
      marketplaceProductsCount: marketplaceCount,
      ordersCount,
    });
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

/**
 * 👥 Manage Users
 */
router.get("/users", protect, admin, async (req, res) => {
  try {
    const users = await User.find().select("-password");
    res.json(users);
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

/**
 * 🛒 Manage Stores (Users with role=store)
 */
router.get("/stores", protect, admin, async (req, res) => {
  try {
    const stores = await User.find({ userType: "store" }).select("-password");
    res.json(stores);
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

/**
 * 📦 Manage Products (SwapHub + Marketplace)
 */
router.get("/products", protect, admin, async (req, res) => {
  try {
    const swapHubProducts = await Product.find().populate("seller", "name email");

    // For marketplace products include aggregated variant stock info when available
    const marketplaceProductsRaw = await MarketplaceProduct.find().populate("seller", "name email").lean();
    const marketplaceProducts = await Promise.all(marketplaceProductsRaw.map(async (p) => {
      try {
        const variants = await ProductVariant.find({ product: p._id }).lean();
        if (variants && variants.length) {
          const stock_total = variants.reduce((s, v) => s + (v.stock_total || 0), 0);
          const stock_reserved = variants.reduce((s, v) => s + (v.stock_reserved || 0), 0);
          const stock_available = stock_total - stock_reserved;
          const variantsSummary = variants.map((v) => ({
            _id: v._id,
            label: v.label,
            stock_total: v.stock_total || 0,
            stock_reserved: v.stock_reserved || 0,
            stock_available: (v.stock_total || 0) - (v.stock_reserved || 0),
          }));
          return { ...p, variants: variantsSummary, stock_total, stock_reserved, stock_available };
        }
      } catch (e) {
        // ignore and return product as-is
      }
      return p;
    }));

    res.json({
      swapHub: swapHubProducts,
      marketplace: marketplaceProducts,
    });
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

/**
 * 📑 Manage Orders
 
router.get("/orders", protect, admin, async (req, res) => {
  try {
    const orders = await Order.find()
      .populate("buyer", "name email")
      .populate("seller", "name email")
      .populate("product", "name price");
    res.json(orders);
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});
 */
router.get("/orders", protect, admin, async (req, res) => {
  try {
    const orders = await Order.find()
      .populate("buyer", "name email")
      .populate("seller", "name email")
      .populate("product", "name price imageUrls");

    const marketplaceOrders = await MarketplaceOrder.find()
      .populate("buyer", "name phone address")
      .populate({
        path: "products.product",
        select: "name price seller imageUrls",
        populate: { path: "seller", select: "name" }
      })
      .populate({ path: "products.variantId", select: "label attributes price imageUrls" });

    res.json({
      swapHubOrders: orders,
      marketplaceOrders: marketplaceOrders,
    });

  } catch (err) {
    console.error(err);
    res.status(500).json({ message: "Error fetching orders" });
  }
});


/**
 * 🎫 Manage Coupons
 */
router.get("/coupons", protect, admin, async (req, res) => {
  try {
    const coupons = await Coupon.find().populate("createdBy", "name").sort({ createdAt: -1 });
    res.json(coupons);
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

router.post("/coupons", protect, admin, async (req, res) => {
  try {
    const couponData = {
      ...req.body,
      createdBy: req.user._id,
    };
    const coupon = new Coupon(couponData);
    await coupon.save();
    res.status(201).json(coupon);
  } catch (err) {
    if (err.code === 11000) {
      res.status(400).json({ message: "Coupon code already exists" });
    } else {
      res.status(500).json({ message: err.message });
    }
  }
});

router.put("/coupons/:id", protect, admin, async (req, res) => {
  try {
    const coupon = await Coupon.findByIdAndUpdate(req.params.id, req.body, { new: true });
    if (!coupon) {
      return res.status(404).json({ message: "Coupon not found" });
    }
    res.json(coupon);
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

router.delete("/coupons/:id", protect, admin, async (req, res) => {
  try {
    const coupon = await Coupon.findByIdAndDelete(req.params.id);
    if (!coupon) {
      return res.status(404).json({ message: "Coupon not found" });
    }
    res.json({ message: "Coupon deleted successfully" });
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});


/**
 * ❌ DELETE & PATCH routes
 */

// DELETE User
router.delete("/users/:id", protect, admin, async (req, res) => {
  try {
    const deletedUser = await User.findByIdAndDelete(req.params.id);
    if (!deletedUser) {
      return res.status(404).json({ message: "User not found" });
    }
    res.json({ message: "User deleted successfully" });
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

// DELETE Store
router.delete("/stores/:id", protect, admin, async (req, res) => {
  try {
    const deletedStore = await User.findOneAndDelete({
      _id: req.params.id,
      userType: "store",
    });
    if (!deletedStore) {
      return res.status(404).json({ message: "Store not found" });
    }
    res.json({ message: "Store deleted successfully" });
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

// DELETE SwapHub Product
router.delete("/products/swapHub/:id", protect, admin, async (req, res) => {
  try {
    const deletedProduct = await Product.findByIdAndDelete(req.params.id);
    if (!deletedProduct) {
      return res.status(404).json({ message: "SwapHub product not found" });
    }
    res.json({ message: "SwapHub product deleted successfully" });
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

// DELETE Marketplace Product
router.delete("/products/marketplace/:id", protect, admin, async (req, res) => {
  try {
    const deletedProduct = await MarketplaceProduct.findByIdAndDelete(req.params.id);
    if (!deletedProduct) {
      return res.status(404).json({ message: "Marketplace product not found" });
    }
    res.json({ message: "Marketplace product deleted successfully" });
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

// PATCH marketplace product variant stocks (admin)
router.patch("/products/marketplace/:id/variants-stock", protect, admin, async (req, res) => {
  try {
    const productId = req.params.id;
    const product = await MarketplaceProduct.findById(productId);
    if (!product) return res.status(404).json({ message: "Marketplace product not found" });

    const rows = Array.isArray(req.body?.variantStocks) ? req.body.variantStocks : [];
    if (!rows.length) return res.status(400).json({ message: "variantStocks is required" });

    for (const row of rows) {
      const variantId = row?.variantId;
      const nextTotal = Number(row?.stock_total);
      if (!variantId || Number.isNaN(nextTotal) || nextTotal < 0) continue;
      const variant = await ProductVariant.findOne({ _id: variantId, product: productId });
      if (!variant) continue;
      variant.stock_total = Math.max(0, nextTotal);
      if ((variant.stock_reserved || 0) > variant.stock_total) variant.stock_reserved = variant.stock_total;
      await variant.save();
    }

    const variants = await ProductVariant.find({ product: productId }).lean();
    const stockTotal = variants.reduce((s, v) => s + (v.stock_total || 0), 0);
    const stockReserved = variants.reduce((s, v) => s + (v.stock_reserved || 0), 0);
    const available = stockTotal - stockReserved;
    if (available <= 0 && product.status === "active") {
      product.status = "sold";
      await product.save();
    } else if (available > 0 && product.status === "sold") {
      product.status = "active";
      await product.save();
    }

    res.json({ message: "Variant stocks updated" });
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

// PATCH Order Status
router.patch("/orders/:id", protect, admin, async (req, res) => {
  try {
    const order = await Order.findByIdAndUpdate(
      req.params.id,
      { status: req.body.status },
      { new: true }
    );
    if (!order) {
      return res.status(404).json({ message: "Order not found" });
    }
    res.json(order);
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

// PATCH MarketplaceOrder Status (admin)
router.patch("/marketplace-orders/:id", protect, admin, async (req, res) => {
  try {
    const existingOrder = await MarketplaceOrder.findById(req.params.id);
    if (!existingOrder) {
      return res.status(404).json({ message: "Marketplace order not found" });
    }

    const prevStatus = existingOrder.status;
    const nextStatus = req.body.status;

    const mOrder = await MarketplaceOrder.findByIdAndUpdate(
      req.params.id,
      { status: nextStatus },
      { new: true }
    );

    const shouldDeduct = nextStatus === "delivered" && prevStatus !== "delivered";
    const shouldRestore = prevStatus === "delivered" && nextStatus !== "delivered";

    const syncProductStatusFromStock = async (productId) => {
      const variants = await ProductVariant.find({ product: productId }).lean();
      const stockTotal = variants.reduce((s, v) => s + (v.stock_total || 0), 0);
      const stockReserved = variants.reduce((s, v) => s + (v.stock_reserved || 0), 0);
      const available = stockTotal - stockReserved;
      const product = await MarketplaceProduct.findById(productId);
      if (!product) return;
      if (available <= 0 && product.status === "active") {
        await MarketplaceProduct.findByIdAndUpdate(productId, { status: "sold" });
      } else if (available > 0 && product.status === "sold") {
        await MarketplaceProduct.findByIdAndUpdate(productId, { status: "active" });
      }
    };

    if (shouldDeduct || shouldRestore) {
      const order = await MarketplaceOrder.findById(mOrder._id);
      if (order && order.products && order.products.length) {
        for (const item of order.products) {
          try {
            const productId = item.product;
            const qty = Math.max(0, Number(item.quantity || 1));
            if (!productId || !qty) continue;

            const variant = item.variantId
              ? await ProductVariant.findOne({ _id: item.variantId, product: productId })
              : await ProductVariant.findOne({ product: productId });

            if (!variant) {
              continue;
            }

            if (shouldDeduct) {
              const dec = Math.max(0, Math.min(qty, variant.stock_total || 0));
              await ProductVariant.findByIdAndUpdate(variant._id, { $inc: { stock_total: -dec } });
            } else if (shouldRestore) {
              await ProductVariant.findByIdAndUpdate(variant._id, { $inc: { stock_total: qty } });
            }

            await syncProductStatusFromStock(productId);
          } catch (e) {
            console.warn("Error while adjusting stock for item", e);
          }
        }
      }
    }

    res.json(mOrder);
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

export default router;

// Settings endpoints (persist admin dashboard settings server-side)
router.get('/settings', protect, admin, async (req, res) => {
  try {
    const s = await readSettings();
    res.json(s || {});
  } catch (e) {
    res.status(500).json({ message: 'Failed to read settings' });
  }
});

router.put('/settings', protect, admin, async (req, res) => {
  try {
    await writeSettings(req.body || {});
    res.json({ message: 'Settings saved' });
  } catch (e) {
    res.status(500).json({ message: 'Failed to save settings' });
  }
});
