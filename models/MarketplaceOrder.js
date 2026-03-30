import mongoose from "mongoose";

const MarketplaceOrderSchema = new mongoose.Schema({
  buyer: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
  products: [
    {
      product: { type: mongoose.Schema.Types.ObjectId, ref: "MarketplaceProduct" },
      variantId: { type: mongoose.Schema.Types.ObjectId, ref: "ProductVariant" },
      variantLabel: String,
      selectedOptions: { type: Object, default: {} },
      quantity: Number,
      price: Number,
      seller: { type: mongoose.Schema.Types.ObjectId, ref: "User" },
      seen: { type: Boolean, default: false },
    }
  ],

  total: Number,
  discount: { type: Number, default: 0 },
  coupon: {
    code: String,
    discountType: String,
    discountValue: Number,
    discount: Number,
  },
  finalTotal: Number,
  name: String,
  phone: String,
  address: String,

  paymentMethod: { type: String, default: "Cash on Delivery" },
  paymentProvider: { type: String },
  paymentStatus: { type: String, enum: ["pending", "paid", "failed"], default: "pending" },
  paymentProviderOrderId: { type: String },
  paymentRedirectUrl: { type: String },

  status: {
    type: String,
    enum: ["pending", "accepted", "delivered", "cancelled"],
    default: "pending",
  },
  stockAdjusted: { type: Boolean, default: false },

  createdAt: { type: Date, default: Date.now }
});

export default mongoose.model("MarketplaceOrder", MarketplaceOrderSchema);
