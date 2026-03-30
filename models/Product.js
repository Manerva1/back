
// models/Product.js
import mongoose from "mongoose";

const productSchema = new mongoose.Schema({
  title: String,
  price: Number,
  category: String,
  condition: String,
  university: String,
  faculty: String,
  grade: String,
   // imageUrls: [{ type: String }], // ✅ خليها مصفوفة
    imageUrls: { 
      type: [String], 
      validate: {
        validator: (arr) => arr.length <= 10,
        message: "You can upload a maximum of 10 images"
      }
    },
    description: String, // ✅ لازم يكون فيه كده

  type: { type: String, default: "swaphub" },
  seller: { type: mongoose.Schema.Types.ObjectId, ref: "User" }, // ✅ هنا بنربط الطالب
}, { timestamps: true });

export default mongoose.model("Product", productSchema);
