import express from "express";
import multer from "multer";
import Product from "../models/Product.js";
import { protect } from "../middleware/authMiddleware.js";

const router = express.Router();

const storage = multer.diskStorage({
  destination: (req, file, cb) => cb(null, "uploads/"),
  filename: (req, file, cb) => {
    const ext = file.originalname.substring(file.originalname.lastIndexOf('.'));
    cb(null, Date.now() + '-' + Math.random().toString(36).slice(2,9) + ext);
  }
});
const upload = multer({ storage });

// GET my swapHub products
router.get('/mine', protect, async (req, res) => {
  try {
    const products = await Product.find({ seller: req.user._id }).sort({ createdAt: -1 });
    res.json(products);
  } catch (err) {
    console.error(err);
    res.status(500).json({ message: 'Server error' });
  }
});

// Add a swapHub product
router.post('/add', protect, upload.array('imageFiles', 6), async (req, res) => {
  try {
    const { title, price, category, condition, university, faculty, grade, description } = req.body;
    const imageUrls = req.files ? req.files.map(f => `/uploads/${f.filename}`) : [];
    const product = new Product({
      title,
      price,
      category,
      condition,
      university,
      faculty,
      grade,
      description,
      imageUrls,
      seller: req.user._id,
    });
    await product.save();
    res.status(201).json(product);
  } catch (err) {
    console.error(err);
    res.status(500).json({ message: 'Server error' });
  }
});

// Update product (append images and fields)
router.post('/update/:id', protect, upload.array('imageFiles', 6), async (req, res) => {
  try {
    const product = await Product.findById(req.params.id);
    if (!product) return res.status(404).json({ message: 'Product not found' });
    if (String(product.seller) !== String(req.user._id)) return res.status(403).json({ message: 'Forbidden' });

    const { title, price, category, condition, university, faculty, grade, description } = req.body;
    if (title) product.title = title;
    if (price) product.price = price;
    if (category) product.category = category;
    if (condition) product.condition = condition;
    if (university) product.university = university;
    if (faculty) product.faculty = faculty;
    if (grade) product.grade = grade;
    if (description) product.description = description;

    if (req.files && req.files.length > 0) {
      const newUrls = req.files.map(f => `/uploads/${f.filename}`);
      product.imageUrls = [...(product.imageUrls || []), ...newUrls];
    }

    await product.save();
    res.json(product);
  } catch (err) {
    console.error(err);
    res.status(500).json({ message: 'Server error' });
  }
});

// DELETE product
router.delete('/:id', protect, async (req, res) => {
  try {
    const product = await Product.findById(req.params.id);
    if (!product) return res.status(404).json({ message: 'Product not found' });
    if (String(product.seller) !== String(req.user._id)) return res.status(403).json({ message: 'Forbidden' });
    await product.deleteOne();
    res.json({ message: 'Deleted' });
  } catch (err) {
    console.error(err);
    res.status(500).json({ message: 'Server error' });
  }
});

export default router;
