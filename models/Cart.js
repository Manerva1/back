
import mongoose from "mongoose";

const CartSchema = new mongoose.Schema(
  {
    userId: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true, unique: true },
    items: [
      {
        productId: { type: mongoose.Schema.Types.ObjectId, ref: "MarketplaceProduct", required: true },
        variantId: { type: mongoose.Schema.Types.ObjectId, ref: "ProductVariant" },
        variantLabel: { type: String },
        selectedOptions: { type: Object, default: {} },
        unitPrice: { type: Number, min: 0 },
        quantity: { type: Number, default: 1 },
      },
    ],
  },
  { timestamps: true }
);

const Cart = mongoose.model("Cart", CartSchema);
export default Cart;
