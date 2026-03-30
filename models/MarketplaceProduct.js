
import mongoose from "mongoose";

const marketplaceProductSchema = new mongoose.Schema(
  {
    name: { 
      type: String, 
      required: [true, "Product name is required"], 
      trim: true 
    },
    price: { 
      type: Number, 
      required: [true, "Product price is required"], 
      min: [0, "Price cannot be negative"] 
    },
    originalPrice: {
      type: Number,
      min: [0, "Original price cannot be negative"],
    },
    offerPercent: {
      type: Number,
      min: [0, "Offer percent cannot be negative"],
      max: [100, "Offer percent cannot exceed 100"],
      default: 0,
    },
    description: { 
      type: String, 
      maxlength: [1000, "Description cannot exceed 1000 characters"] 
    },
    imageUrls: { 
      type: [String], 
      validate: {
        validator: (arr) => arr.length <= 10,
        message: "You can upload a maximum of 10 images"
      }
    },
    faculties: { type: [String] },
    category: { type: String, trim: true, default: "" },
    subcategory: { type: String, trim: true, default: "" },
    variantGroups: {
      type: [
        {
          name: { type: String, trim: true },
          options: [{ type: String, trim: true }],
        },
      ],
      default: [],
    },
    status: { 
      type: String, 
      enum: {
        values: ["active", "sold", "hidden"], 
        message: "Status must be either active, sold, or hidden"
      }, 
      default: "active" 
    },
    store: { type: String },   // ⬅️ حقل اسم المتجر
    seller: { 
      type: mongoose.Schema.Types.ObjectId, 
      ref: "User",
      required: [true, "Seller is required"]
    },
  },
  { timestamps: true }
);

export default mongoose.model("MarketplaceProduct", marketplaceProductSchema);
