
// routes/marketplaceRoutes.js
import { Router } from "express";
import { protect } from "../middleware/authMiddleware.js";
import { upload } from "../middleware/upload.js";
import {
  getMyMarketplaceProducts,
  getAllMarketplaceProducts,
  addMarketplaceProduct,
  updateMarketplaceProduct,
  deleteMarketplaceProduct,
  updateMarketplaceStatus,
  getMarketplaceOrders,
  markMarketplaceOrdersSeen,
  markSingleOrderSeen,
   likeProduct,
  unlikeProduct,
  getLikedProducts,
   getMarketplaceProduct, // ⬅️ استيراد الدالة الجديدة
	} from "../controllers/marketplaceController.js";
import { readSettings } from "../utils/settings.js";
import Coupon from "../models/Coupon.js";



const router = Router();

// منتجاتي
router.get("/mine", protect, getMyMarketplaceProducts);

// كل المنتجات
router.get("/all", getAllMarketplaceProducts);

// Public marketplace config (categories + banners)
router.get("/config", async (req, res) => {
  try {
    const s = await readSettings();
    const taxonomy = Array.isArray(s?.marketplaceTaxonomy)
      ? s.marketplaceTaxonomy
          .filter((x) => x && typeof x.name === "string")
          .map((x) => ({
            name: x.name,
            subcategories: Array.isArray(x.subcategories) ? x.subcategories : [],
          }))
      : [];
    const fallbackCategories = Array.isArray(s?.marketplaceCategories) ? s.marketplaceCategories : [];
    const categories = taxonomy.length ? taxonomy.map((x) => x.name) : fallbackCategories;
    const now = new Date();
    const bannersRaw = Array.isArray(s?.marketplaceBanners) ? s.marketplaceBanners : [];
    const banners = bannersRaw
      .filter((b) => {
        if (!b || !b.imageUrl || b.enabled === false) return false;
        const startAt = b.startAt ? new Date(b.startAt) : null;
        const endAt = b.endAt ? new Date(b.endAt) : null;
        if (startAt && !Number.isNaN(startAt.getTime()) && now < startAt) return false;
        if (endAt && !Number.isNaN(endAt.getTime()) && now > endAt) return false;
        return true;
      })
      .sort((a, b) => Number(a.order || 0) - Number(b.order || 0));

    res.json({
      categories,
      taxonomy,
      banners,
    });
  } catch (e) {
    res.status(500).json({ message: "Failed to load marketplace config" });
  }
});

// إضافة منتج
router.post("/add", protect, upload.array("imageFiles", 5), addMarketplaceProduct);

// تحديث منتج
router.put("/update/:id", protect, upload.array("imageFiles", 5), updateMarketplaceProduct);

// تغيير الحالة (sold / hidden / active)
router.patch("/status/:id", protect, updateMarketplaceStatus);

// حذف منتج
router.delete("/delete/:id", protect, deleteMarketplaceProduct);

// الطلبات
router.get("/orders", protect, getMarketplaceOrders);
// mark seller's orders as seen
router.post("/orders/mark-seen", protect, markMarketplaceOrdersSeen);
// mark a single order as seen (for this seller)
router.post('/orders/:id/mark-seen', protect, markSingleOrderSeen);


// ❤️ لايك / أنلايك / المنتجات اللي المستخدم عملها لايك
router.post("/:id/like", protect, likeProduct);
router.post("/:id/unlike", protect, unlikeProduct);
router.get("/liked", protect, getLikedProducts);


router.get("/:id", getMarketplaceProduct);

// 🎫 Coupon validation
router.post("/validate-coupon", async (req, res) => {
  try {
    const { code, cartTotal, userId } = req.body;

    if (!code || !cartTotal) {
      return res.status(400).json({ message: "Code and cart total are required" });
    }

    const coupon = await Coupon.findOne({
      code: code.toUpperCase(),
      isActive: true,
    });

    if (!coupon) {
      return res.status(404).json({ message: "Invalid coupon code" });
    }

    // Check validity dates
    const now = new Date();
    if (coupon.validFrom && now < coupon.validFrom) {
      return res.status(400).json({ message: "Coupon not yet valid" });
    }
    if (coupon.validUntil && now > coupon.validUntil) {
      return res.status(400).json({ message: "Coupon has expired" });
    }

    // Check minimum purchase
    if (cartTotal < coupon.minimumPurchase) {
      return res.status(400).json({ message: `Minimum purchase of ${coupon.minimumPurchase} EGP required` });
    }

    // Check usage limit
    if (coupon.usageLimit && coupon.usageCount >= coupon.usageLimit) {
      return res.status(400).json({ message: "Coupon usage limit exceeded" });
    }

    // Check first time only (if user provided)
    if (coupon.firstTimeOnly && userId) {
      // You might want to check if user has used this coupon before
      // For now, we'll assume it's okay
    }

    // Calculate discount
    let discount = 0;
    if (coupon.discountType === "percentage") {
      discount = (cartTotal * coupon.discountValue) / 100;
      if (coupon.maximumDiscount && discount > coupon.maximumDiscount) {
        discount = coupon.maximumDiscount;
      }
    } else {
      discount = coupon.discountValue;
    }

    res.json({
      valid: true,
      coupon: {
        _id: coupon._id,
        code: coupon.code,
        discountType: coupon.discountType,
        discountValue: coupon.discountValue,
        discount: discount,
        description: coupon.description,
      },
    });
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

export default router;
