import mongoose from 'mongoose';

const productVariantSchema = new mongoose.Schema({
  product: { type: mongoose.Schema.Types.ObjectId, ref: 'MarketplaceProduct', required: true },
  sku: { type: String, index: true },
  label: { type: String, trim: true },
  // attributes e.g. { size: 'M', color: 'red' }
  attributes: { type: Object },
  price: { type: Number, min: 0 },
  originalPrice: { type: Number, min: 0 },
  offerPercent: { type: Number, min: 0, max: 100, default: 0 },
  imageUrls: { type: [String], default: [] },
  stock_total: { type: Number, default: 0, min: 0 },
  stock_reserved: { type: Number, default: 0, min: 0 },
}, { timestamps: true });

// Virtual for stock_available
productVariantSchema.virtual('stock_available').get(function () {
  return (this.stock_total || 0) - (this.stock_reserved || 0);
});

productVariantSchema.set('toJSON', { virtuals: true });
productVariantSchema.set('toObject', { virtuals: true });

export default mongoose.model('ProductVariant', productVariantSchema);
