import Product from "../models/Product.js";

export const getMyProducts = async (req, res) => {
  try {
    const products = await Product.find({ seller: req.user }).sort({ createdAt: -1 });
    res.json({ products });
  } catch (e) {
    res.status(500).json({ message: "Server error", error: e.message });
  }
};

export const getLikedProducts = async (req, res) => {
  try {
    const products = await Product.find({ likedBy: req.user }).sort({ createdAt: -1 });
    res.json({ products });
  } catch (e) {
    res.status(500).json({ message: "Server error", error: e.message });
  }
};

export const toggleLike = async (req, res) => {
  try {
    const { productId } = req.params;
    const product = await Product.findById(productId);
    if (!product) return res.status(404).json({ message: "Not found" });

    const idx = product.likedBy.findIndex((u) => String(u) === String(req.user));
    if (idx >= 0) {
      product.likedBy.splice(idx, 1);
    } else {
      product.likedBy.push(req.user);
    }
    await product.save();

    res.json({ liked: idx === -1 });
  } catch (e) {
    res.status(500).json({ message: "Server error", error: e.message });
  }
};
