
// controllers/cartController.js
import Cart from "../models/Cart.js";
import ProductVariant from "../models/ProductVariant.js";
import MarketplaceProduct from "../models/MarketplaceProduct.js";

// ✅ Get my cart
export const getMyCart = async (req, res) => {
  try {
    let cart = await Cart.findOne({ userId: req.user._id }).populate("items.productId").populate("items.variantId");
    if (!cart) {
      cart = await Cart.create({ userId: req.user._id, items: [] });
    }
    res.json(cart);
  } catch (error) {
    res.status(500).json({ message: "Error fetching cart", error: error.message });
  }
};

// ✅ Add item to cart
export const addToCart = async (req, res) => {
  try {
    const { productId, variantId, variantLabel, selectedOptions, unitPrice } = req.body;
    let cart = await Cart.findOne({ userId: req.user._id });
    const product = await MarketplaceProduct.findById(productId);
    if (!product) return res.status(404).json({ message: "Product not found" });

    const allVariants = await ProductVariant.find({ product: productId });
    const requestedVariant = variantId
      ? allVariants.find((v) => String(v._id) === String(variantId))
      : allVariants.find((v) => {
          const attrs = v.attributes && typeof v.attributes === "object" ? Object.keys(v.attributes) : [];
          return attrs.length === 0;
        }) || allVariants[0];
    const effectiveVariantId = requestedVariant ? String(requestedVariant._id) : "";

    if (!requestedVariant) {
      return res.status(409).json({ message: "This product is not available in stock" });
    }

    if (variantId && !requestedVariant) {
      return res.status(404).json({ message: "Variant not found" });
    }

    const available = Math.max(0, (requestedVariant.stock_total || 0) - (requestedVariant.stock_reserved || 0));

    if (!cart) {
      if (available < 1) {
        return res.status(409).json({ message: "This product is out of stock" });
      }
      cart = new Cart({
        userId: req.user._id,
        items: [{ productId, variantId: requestedVariant._id, variantLabel: variantLabel || requestedVariant.label || "", selectedOptions: selectedOptions || requestedVariant.attributes || {}, unitPrice, quantity: 1 }]
      });
    } else {
      const item = cart.items.find((i) => {
        const sameProduct = i.productId.toString() === productId;
        const existingVariantId = i.variantId ? i.variantId.toString() : "";
        const incomingVariantId = effectiveVariantId;
        return sameProduct && existingVariantId === incomingVariantId;
      });
      const existingQty = item ? Number(item.quantity || 0) : 0;
      if (existingQty + 1 > available) {
        return res.status(409).json({ message: `Maximum available quantity is ${available}` });
      }
      if (item) {
        item.quantity += 1;
      } else {
        cart.items.push({
          productId,
          variantId: requestedVariant._id,
          variantLabel: variantLabel || requestedVariant.label || "",
          selectedOptions: selectedOptions || requestedVariant.attributes || {},
          unitPrice,
          quantity: 1
        });
      }
    }

    await cart.save();
    res.json(cart);
  } catch (error) {
    res.status(500).json({ message: "Error adding to cart", error: error.message });
  }
};

// ✅ Remove item from cart
export const removeFromCart = async (req, res) => {
  try {
    const { productId, variantId } = req.body;
    const cart = await Cart.findOne({ userId: req.user._id });
    if (!cart) return res.status(404).json({ message: "Cart not found" });

    const incomingVariantId = variantId ? String(variantId) : "";
    const item = incomingVariantId
      ? cart.items.find((i) => i.productId.toString() === productId && String(i.variantId || "") === incomingVariantId)
      : cart.items.find((i) => i.productId.toString() === productId);
    if (!item) return res.status(404).json({ message: "Item not found in cart" });

    if (item.quantity > 1) {
      item.quantity -= 1;
    } else {
      cart.items = cart.items.filter((i) => {
        const sameProduct = i.productId.toString() === productId;
        const existingVariantId = i.variantId ? i.variantId.toString() : "";
        if (!incomingVariantId) return !sameProduct;
        return !(sameProduct && existingVariantId === incomingVariantId);
      });
    }

    await cart.save();
    res.json(cart);
  } catch (error) {
    res.status(500).json({ message: "Error removing from cart", error: error.message });
  }
};

// ✅ Clear cart
export const clearCart = async (req, res) => {
  try {
    const cart = await Cart.findOne({ userId: req.user._id });
    if (cart) {
      cart.items = [];
      await cart.save();
    }
    res.json({ message: "Cart cleared" });
  } catch (error) {
    res.status(500).json({ message: "Error clearing cart", error: error.message });
  }
};


