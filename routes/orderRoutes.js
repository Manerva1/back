
// models/User.js
import mongoose from "mongoose";

const userSchema = new mongoose.Schema(
  {
    userType: { 
      type: String, 
      enum: ["student", "store", "admin"], // ✅ أضفنا admin هنا
      required: true 
    },
    name: { type: String, required: true, trim: true },
    email: { 
      type: String, 
      required: true, 
      lowercase: true, 
      unique: true, 
      index: true 
    },
    password: { type: String, required: true },
    
    // 👨‍🎓 بيانات خاصة بالطلاب
    university: { type: String },
    faculty: { type: String },
    grade: { type: String },
profileImage: { type: String },

    // 🏪 بيانات خاصة بالمتاجر
    storeName: { type: String },

    // ❤️ المنتجات المعمولة لها لايك
    likedProducts: [
      {
        type: mongoose.Schema.Types.ObjectId,
        ref: "MarketplaceProduct",
      },
    ],
  },
  { timestamps: true }
);

export default mongoose.model("User", userSchema);
