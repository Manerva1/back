
import MarketplaceProduct from "../models/MarketplaceProduct.js";
import User from "../models/User.js";
import MarketplaceOrder from "../models/MarketplaceOrder.js";
import ProductVariant from "../models/ProductVariant.js";

const parseJsonMaybe = (value, fallback) => {
  if (typeof value === "undefined" || value === null || value === "") return fallback;
  if (typeof value === "object") return value;
  try {
    return JSON.parse(value);
  } catch (e) {
    return fallback;
  }
};

const calcOfferPercent = (originalPrice, currentPrice) => {
  const o = Number(originalPrice || 0);
  const c = Number(currentPrice || 0);
  if (!o || o <= 0 || c < 0 || c >= o) return 0;
  return Math.round(((o - c) / o) * 100);
};

const isConfigurableVariant = (v) => {
  const attrs = v?.attributes && typeof v.attributes === "object" ? Object.keys(v.attributes) : [];
  if (attrs.length > 0) return true;
  const label = String(v?.label || "").toLowerCase();
  return label && label !== "default";
};

const mapProductWithStockAndVariants = async (productDoc) => {
  const p = productDoc.toObject ? productDoc.toObject() : productDoc;
  const variants = await ProductVariant.find({ product: p._id }).lean();
  const stock_total = variants.reduce((s, v) => s + (v.stock_total || 0), 0);
  const stock_reserved = variants.reduce((s, v) => s + (v.stock_reserved || 0), 0);
  const stock_available = Math.max(0, stock_total - stock_reserved);
  const configurableVariants = variants.filter(isConfigurableVariant);
  return { ...p, variants, configurableVariants, stock_total, stock_reserved, stock_available };
};

const syncProductStatusFromStock = async (productId) => {
  const product = await MarketplaceProduct.findById(productId);
  if (!product) return;
  const variants = await ProductVariant.find({ product: productId }).lean();
  const stock_total = variants.reduce((s, v) => s + (v.stock_total || 0), 0);
  const stock_reserved = variants.reduce((s, v) => s + (v.stock_reserved || 0), 0);
  const stock_available = Math.max(0, stock_total - stock_reserved);
  if (stock_available <= 0 && product.status === "active") {
    product.status = "sold";
    await product.save();
    return;
  }
  if (stock_available > 0 && product.status === "sold") {
    product.status = "active";
    await product.save();
  }
};

const setProductTotalStock = async (productId, targetTotal) => {
  let safeTarget = Math.max(0, Number(targetTotal || 0));
  const variants = await ProductVariant.find({ product: productId }).sort({ createdAt: 1 });
  if (!variants.length) {
    const variant = new ProductVariant({
      product: productId,
      sku: `def-${String(productId).slice(-6)}`,
      label: "Default",
      attributes: {},
      stock_total: safeTarget,
      stock_reserved: 0,
    });
    await variant.save();
    return;
  }

  const totalReserved = variants.reduce((sum, v) => sum + (v.stock_reserved || 0), 0);
  if (safeTarget < totalReserved) safeTarget = totalReserved;

  const currentTotal = variants.reduce((sum, v) => sum + (v.stock_total || 0), 0);
  const delta = safeTarget - currentTotal;
  if (delta === 0) return;

  if (delta > 0) {
    const first = variants[0];
    first.stock_total = Math.max(0, (first.stock_total || 0) + delta);
    if ((first.stock_reserved || 0) > first.stock_total) first.stock_reserved = first.stock_total;
    await first.save();
    return;
  }

  // delta < 0 => decrease total stock across variants, not only the first one.
  let remainingToReduce = Math.abs(delta);
  const byLargestStock = [...variants].sort((a, b) => (b.stock_total || 0) - (a.stock_total || 0));
  for (const variant of byLargestStock) {
    if (remainingToReduce <= 0) break;
    const current = Number(variant.stock_total || 0);
    const reducible = Math.min(current, remainingToReduce);
    variant.stock_total = current - reducible;
    if ((variant.stock_reserved || 0) > variant.stock_total) variant.stock_reserved = variant.stock_total;
    remainingToReduce -= reducible;
    await variant.save();
  }
};

// -------------------------------
// Get all products of the logged-in seller
// -------------------------------
export const getMyMarketplaceProducts = async (req, res) => {
  try {
    const products = await MarketplaceProduct.find({ seller: req.user._id }).sort({ createdAt: -1 });
    const productsWithStock = await Promise.all(products.map((p) => mapProductWithStockAndVariants(p)));
    res.json(productsWithStock);
  } catch (err) {
    res.status(500).json({ message: "Server error", error: err.message });
  }
};

// -------------------------------
// Get all products for marketplace
// -------------------------------
export const getAllMarketplaceProducts = async (req, res) => {
  try {
    const products = await MarketplaceProduct.find().sort({ createdAt: -1 });
    const productsWithStock = await Promise.all(products.map((p) => mapProductWithStockAndVariants(p)));
    res.json(productsWithStock);
  } catch (err) {
    res.status(500).json({ message: "Server error", error: err.message });
  }
};

// -------------------------------
// Add a new product (with debug logs + store field)
// -------------------------------
export const addMarketplaceProduct = async (req, res) => {
  console.log("REQ.BODY:", req.body);
  console.log("REQ.FILES:", req.files);
  console.log("REQ.USER:", req.user);

  try {
  const { name, price, description, faculties, category, subcategory, stock, offerPercent, originalPrice, variantGroups, variants } = req.body;
    const imageUrls = req.files ? req.files.map((file) => `/uploads/${file.filename}`) : [];
    const parsedVariantGroups = parseJsonMaybe(variantGroups, []);
    const parsedVariants = parseJsonMaybe(variants, []);

    // 🟢 جلب اسم المتجر من المستخدم أو اسم الحساب كافتراضي
    const seller = await User.findById(req.user._id);
    const storeName = seller?.storeName || seller?.name || "Unnamed Store";

    const newProduct = new MarketplaceProduct({
      name,
      price,
      description,
      faculties,
      category: category || "",
      subcategory: subcategory || "",
      imageUrls,
      offerPercent: typeof offerPercent !== "undefined" ? Number(offerPercent || 0) : 0,
      originalPrice: typeof originalPrice !== "undefined" && originalPrice !== "" ? Number(originalPrice) : undefined,
      variantGroups: Array.isArray(parsedVariantGroups) ? parsedVariantGroups : [],
      seller: req.user._id,
      store: storeName, // ⬅️ إضافة اسم المتجر
    });

    await newProduct.save();
    if (newProduct.originalPrice && newProduct.price) {
      newProduct.offerPercent = calcOfferPercent(newProduct.originalPrice, newProduct.price);
      await newProduct.save();
    }

    // If variants were provided, create them; otherwise create/update default variant from stock.
    try {
      if (Array.isArray(parsedVariants) && parsedVariants.length > 0) {
        const toInsert = parsedVariants.map((v, idx) => ({
          product: newProduct._id,
          sku: v.sku || `var-${newProduct._id.toString().slice(-6)}-${idx + 1}`,
          label: v.label || "",
          attributes: v.attributes && typeof v.attributes === "object" ? v.attributes : {},
          price: typeof v.price !== "undefined" && v.price !== "" ? Number(v.price) : undefined,
          originalPrice: typeof v.originalPrice !== "undefined" && v.originalPrice !== "" ? Number(v.originalPrice) : undefined,
          offerPercent: typeof v.offerPercent !== "undefined" ? Number(v.offerPercent || 0) : calcOfferPercent(v.originalPrice, v.price),
          imageUrls: Array.isArray(v.imageUrls) ? v.imageUrls : [],
          stock_total: Math.max(0, Number(v.stock || v.stock_total || 0)),
          stock_reserved: Math.max(0, Number(v.stock_reserved || 0)),
        }));
        if (toInsert.length) await ProductVariant.insertMany(toInsert);
      } else {
        const stockNum = Number(stock || 0);
        if (!isNaN(stockNum) && stockNum >= 0) {
          const variant = new ProductVariant({
            product: newProduct._id,
            sku: `def-${newProduct._id.toString().slice(-6)}`,
            label: "Default",
            attributes: {},
            stock_total: stockNum,
            stock_reserved: 0,
          });
          await variant.save();
        }
      }
    } catch (e) {
      console.warn('Failed to create default variant', e.message || e);
    }

    await syncProductStatusFromStock(newProduct._id);

    res.status(201).json(newProduct);
  } catch (err) {
    console.error(err);
    res.status(500).json({ message: "Server error", error: err.message });
  }
};

// -------------------------------
// Delete a product
// -------------------------------
export const deleteMarketplaceProduct = async (req, res) => {
  try {
    const product = await MarketplaceProduct.findById(req.params.id);
    if (!product) return res.status(404).json({ message: "Product not found" });

    await product.deleteOne();
    res.json({ message: "Deleted successfully" });
  } catch (err) {
    res.status(500).json({ message: "Server error", error: err.message });
  }
};

// -------------------------------
// Update product (now updates store too)
// -------------------------------
export const updateMarketplaceProduct = async (req, res) => {
  console.log("REQ.BODY:", req.body);
  console.log("REQ.FILES:", req.files);

  try {
    const product = await MarketplaceProduct.findById(req.params.id);
    if (!product) return res.status(404).json({ message: "Product not found" });

  const { name, price, description, faculties, category, subcategory, stock, offerPercent, originalPrice, variantGroups, variants } = req.body;
    const parsedVariantGroups = parseJsonMaybe(variantGroups, undefined);
    const parsedVariants = parseJsonMaybe(variants, undefined);

    if (name) product.name = name;
    if (price) product.price = price;
    if (typeof offerPercent !== "undefined") product.offerPercent = Number(offerPercent || 0);
    if (typeof originalPrice !== "undefined") {
      product.originalPrice = originalPrice === "" ? undefined : Number(originalPrice || 0);
    }
    if (product.originalPrice && product.price) {
      product.offerPercent = calcOfferPercent(product.originalPrice, product.price);
    }
    if (description) product.description = description;
    if (faculties) product.faculties = Array.isArray(faculties) ? faculties : [faculties];
    if (typeof category !== "undefined") product.category = String(category || "");
    if (typeof subcategory !== "undefined") product.subcategory = String(subcategory || "");
    if (typeof parsedVariantGroups !== "undefined" && Array.isArray(parsedVariantGroups)) {
      product.variantGroups = parsedVariantGroups;
    }

    // 🟢 تحديث اسم المتجر من المستخدم إذا لم يكن محددًا بالفعل
    if (!product.store) {
      const seller = await User.findById(product.seller);
      product.store = seller?.storeName || seller?.name || "Unnamed Store";
    }

    const existingImageUrls = parseJsonMaybe(req.body.existingImageUrls, undefined);
    if (Array.isArray(existingImageUrls)) {
      product.imageUrls = existingImageUrls;
    }
    if (req.files && req.files.length > 0) {
      const newImageUrls = req.files.map((file) => `/uploads/${file.filename}`);
      product.imageUrls = [...(product.imageUrls || []), ...newImageUrls];
    }

    // If variants were provided, replace all variants (including empty array case).
    // Otherwise apply stock to default variant.
    try {
      if (typeof parsedVariants !== "undefined" && Array.isArray(parsedVariants)) {
        await ProductVariant.deleteMany({ product: product._id });
        const toInsert = parsedVariants.map((v, idx) => ({
          product: product._id,
          sku: v.sku || `var-${product._id.toString().slice(-6)}-${idx + 1}`,
          label: v.label || "",
          attributes: v.attributes && typeof v.attributes === "object" ? v.attributes : {},
          price: typeof v.price !== "undefined" && v.price !== "" ? Number(v.price) : undefined,
          originalPrice: typeof v.originalPrice !== "undefined" && v.originalPrice !== "" ? Number(v.originalPrice) : undefined,
          offerPercent: typeof v.offerPercent !== "undefined" ? Number(v.offerPercent || 0) : calcOfferPercent(v.originalPrice, v.price),
          imageUrls: Array.isArray(v.imageUrls) ? v.imageUrls : [],
          stock_total: Math.max(0, Number(v.stock || v.stock_total || 0)),
          stock_reserved: Math.max(0, Number(v.stock_reserved || 0)),
        }));
        if (toInsert.length) await ProductVariant.insertMany(toInsert);
      }
    } catch (e) {
      console.warn('Failed to update/create variant for stock:', e.message || e);
    }

    if (typeof stock !== "undefined") {
      const stockNum = Number(stock || 0);
      if (!isNaN(stockNum) && stockNum >= 0) {
        await setProductTotalStock(product._id, stockNum);
      }
    }

    await product.save();
    await syncProductStatusFromStock(product._id);
    res.json(product);
  } catch (err) {
    console.error(err);
    res.status(500).json({ message: "Server error", error: err.message });
  }
};

// -------------------------------
// Update product status (sold / hidden / active)
// -------------------------------
export const updateMarketplaceStatus = async (req, res) => {
  try {
    const product = await MarketplaceProduct.findById(req.params.id);
    if (!product) return res.status(404).json({ message: "Product not found" });

    const { status } = req.body;
    if (status) product.status = status;

    await product.save();
    res.json({ message: "Status updated", product });
  } catch (err) {
    res.status(500).json({ message: "Server error", error: err.message });
  }
};

// -------------------------------
// Get marketplace orders (placeholder)
// -------------------------------
export const getMarketplaceOrders = async (req, res) => {
  try {
    // Find orders that include products sold by the current user
    const sellerId = req.user && req.user._id;
    if (!sellerId) return res.json([]);

    const orders = await MarketplaceOrder.find({ 'products.seller': sellerId })
      .sort({ createdAt: -1 })
      .populate('buyer', 'name phone address')
      .populate({
        path: 'products.product',
        select: 'name price imageUrls',
        populate: { path: 'seller', select: 'name' }
      })
      .populate({ path: "products.variantId", select: "label attributes price imageUrls" })
      .populate({ path: 'products.seller', select: 'name' });

    res.json(Array.isArray(orders) ? orders : []);
  } catch (err) {
    res.status(500).json({ message: "Server error", error: err.message });
  }
};

// Mark all unseen products/orders for the logged-in seller as seen
export const markMarketplaceOrdersSeen = async (req, res) => {
  try {
    const sellerId = req.user && req.user._id;
    if (!sellerId) return res.status(400).json({ message: 'Invalid seller' });

    // Find orders that include products for this seller with seen=false
    const orders = await MarketplaceOrder.find({ 'products.seller': sellerId, 'products.seen': { $ne: true } });

    // Update each order's products for this seller to set seen=true
    for (const order of orders) {
      let changed = false;
      for (const p of order.products) {
        if (String(p.seller) === String(sellerId) && p.seen !== true) {
          p.seen = true;
          changed = true;
        }
      }
      if (changed) await order.save();
    }

    res.json({ message: 'Marked as seen' });
  } catch (err) {
    console.error('Error marking orders seen', err);
    res.status(500).json({ message: 'Server error', error: err.message });
  }
};

// Mark a single order's products for this seller as seen
export const markSingleOrderSeen = async (req, res) => {
  try {
    const sellerId = req.user && req.user._id;
    const { id } = req.params;
    if (!sellerId) return res.status(400).json({ message: 'Invalid seller' });
    if (!id) return res.status(400).json({ message: 'Order id required' });

    const order = await MarketplaceOrder.findById(id);
    if (!order) return res.status(404).json({ message: 'Order not found' });

    let changed = false;
    for (const p of order.products) {
      if (String(p.seller) === String(sellerId) && p.seen !== true) {
        p.seen = true;
        changed = true;
      }
    }
    if (changed) await order.save();

    res.json({ message: 'Order marked as seen' });
  } catch (err) {
    console.error('Error marking single order seen', err);
    res.status(500).json({ message: 'Server error', error: err.message });
  }
};

// -------------------------------
// Like a product
// -------------------------------
export const likeProduct = async (req, res) => {
  try {
    const user = await User.findById(req.user._id);

    if (!user.likedProducts.includes(req.params.id)) {
      user.likedProducts.push(req.params.id);
      await user.save();
    }

    res.json({ message: "Product liked" });
  } catch (err) {
    res.status(500).json({ message: "Server error", error: err.message });
  }
};

// -------------------------------
// Unlike a product
// -------------------------------
export const unlikeProduct = async (req, res) => {
  try {
    const user = await User.findById(req.user._id);

    user.likedProducts = user.likedProducts.filter(
      (p) => p.toString() !== req.params.id
    );
    await user.save();

    res.json({ message: "Product unliked" });
  } catch (err) {
    res.status(500).json({ message: "Server error", error: err.message });
  }
};


// -------------------------------
// Get single product by ID
// -------------------------------
export const getMarketplaceProduct = async (req, res) => {
  try {
    const product = await MarketplaceProduct.findById(req.params.id);

    if (!product) {
      return res.status(404).json({ message: "Product not found" });
    }

    const enriched = await mapProductWithStockAndVariants(product);
    res.json(enriched);
  } catch (err) {
    console.error("❌ Error fetching product:", err);
    res.status(500).json({ message: "Server error", error: err.message });
  }
};



// -------------------------------
// Get liked products
// -------------------------------
export const getLikedProducts = async (req, res) => {
  try {
    const user = await User.findById(req.user._id).populate("likedProducts");
    res.json(user.likedProducts);
  } catch (err) {
    res.status(500).json({ message: "Server error", error: err.message });
  }
};
