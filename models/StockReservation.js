import mongoose from 'mongoose';

const stockReservationSchema = new mongoose.Schema({
  orderId: { type: mongoose.Schema.Types.ObjectId, ref: 'MarketplaceOrder', required: true },
  productId: { type: mongoose.Schema.Types.ObjectId, ref: 'MarketplaceProduct', required: true },
  variantId: { type: mongoose.Schema.Types.ObjectId, ref: 'ProductVariant', required: true },
  quantity: { type: Number, required: true, min: 1 },
  status: { type: String, enum: ['reserved', 'confirmed', 'released'], default: 'reserved' },
  expiresAt: { type: Date, required: true },
}, { timestamps: true });

export default mongoose.model('StockReservation', stockReservationSchema);
